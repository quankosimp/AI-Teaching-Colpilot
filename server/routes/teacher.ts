import { lockSession, SessionConflict } from "../sessionLock.js";
import { lessonMaterialActivity } from "../lessonMaterials.js";
import { aiConsentState } from "../aiConsent.js";
import { seedDemoMaterials } from "../demoSeed.js";
import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import {
  ActivityInput,
  AnnotationInput,
  ClassroomStatePatch,
  CompleteActivityInput,
  IndividualNextSessionInput,
  LessonMaterialRef,
  SessionCreate,
  StudentInput,
} from "../../contracts/api.js";
import {
  asyncRoute,
  audit,
  db,
  fail,
  requireTeacher,
  type AppConfig,
  type TeacherActor,
} from "../context.js";
import { createOnce } from "../idempotency.js";
import { filterEligibleApprovedClaims } from "../eligibleClaims.js";
import { appendOutboxEvent, triggerOutboxPublish } from "../realtime.js";
import { ClaimRef, Tools } from "../../contracts/domain.js";
import type { Request, Response } from "express";

async function ownedStudent(id: string, actor: TeacherActor, res: Response) {
  const item = await db.student.findUnique({ where: { id } });
  if (item && item.teacherId !== actor.id) {
    await audit(actor, "security.denied", "student", id, res.locals.requestId);
    fail(res, 403, "PERMISSION_DENIED", "Không có quyền truy cập");
    return null;
  }
  if (!item) {
    fail(res, 404, "NOT_FOUND", "Không tìm thấy học sinh");
    return null;
  }
  return item;
}
async function ownedSession(id: string, actor: TeacherActor, res: Response) {
  const item = await db.session.findUnique({ where: { id } });
  if (item && item.teacherId !== actor.id) {
    await audit(actor, "security.denied", "session", id, res.locals.requestId);
    fail(res, 403, "PERMISSION_DENIED", "Không có quyền truy cập");
    return null;
  }
  if (!item) {
    fail(res, 404, "NOT_FOUND", "Không tìm thấy buổi học");
    return null;
  }
  return item;
}
const version = (req: Request) => {
  const value = Number(req.get("If-Match-Version"));
  return Number.isInteger(value) && value > 0 ? value : null;
};
const safeId = z.uuid();
type SessionDetails = Prisma.SessionGetPayload<{
  include: { Activity_sessionId_items: true; RoomMember_sessionId_items: true };
}>;
type PlanClaimRef = z.infer<typeof ClaimRef>;
type PlanClaim = { id: string; studentId: string; revision: number; evidenceIds: string[] };
const planClaimRefs = z.array(ClaimRef.extend({ claimId: safeId }));
const sessionDetails = {
  Activity_sessionId_items: { orderBy: { order: "asc" } },
  RoomMember_sessionId_items: true,
} as const;

function hasCurrentPlanSources(
  refs: PlanClaimRef[],
  evidenceIds: string[],
  eligibleClaims: PlanClaim[],
  studentIds: readonly string[],
) {
  const selected = refs.flatMap((ref) => eligibleClaims.filter(
    (claim) => claim.id === ref.claimId && claim.revision === ref.revision &&
      studentIds.includes(claim.studentId) &&
      claim.evidenceIds.some((id) => evidenceIds.includes(id)),
  ));
  return selected.length === refs.length && evidenceIds.every(
    (id) => selected.some((claim) => claim.evidenceIds.includes(id)),
  );
}

async function lockPlanSources(
  tx: Prisma.TransactionClient,
  refs: PlanClaimRef[],
  actor: TeacherActor,
  targetSessionId?: string,
) {
  const where = {
    id: { in: refs.map((ref) => ref.claimId) },
    sessionIdRef: {
      teacherId: actor.id,
      teacherIdRef: { workspaceId: actor.workspaceId },
    },
  };
  const sources = refs.length ? await tx.claim.findMany({
    where,
    select: { sessionId: true },
  }) : [];
  const ids = new Set(sources.map((claim) => claim.sessionId));
  if (targetSessionId) ids.add(targetSessionId);
  for (const id of [...ids].sort()) await lockSession(tx, id);
  return refs.length ? tx.claim.findMany({ where }) : [];
}

async function markStale(sessions: SessionDetails[], teacherId: string) {
  const activities = sessions.flatMap(
    (session) => session.Activity_sessionId_items,
  );
  const claimIds = activities.flatMap((activity) => {
    const result = planClaimRefs.safeParse(activity.sourceClaimRefs);
    return result.success ? result.data.map((ref) => ref.claimId) : [];
  });
  const evidenceIds = activities.flatMap((activity) =>
    activity.sourceEvidenceIds.filter((id) => safeId.safeParse(id).success),
  );
  const studentIds = [...new Set(sessions.flatMap((session) =>
    session.RoomMember_sessionId_items.map((item) => item.studentId)))];
  const [claims, evidence, students] = await Promise.all([
    db.claim.findMany({
      where: { id: { in: claimIds }, sessionIdRef: { teacherId } },
      select: { id: true, status: true, revision: true, studentId: true, sessionId: true, evidenceIds: true },
    }),
    db.evidence.findMany({
      where: { id: { in: evidenceIds }, sessionIdRef: { teacherId } },
      select: { id: true, status: true },
    }),
    db.student.findMany({
      where: { teacherId, id: { in: studentIds } },
      select: { id: true, aiConsentAt: true, aiConsentRevokedAt: true },
    }),
  ]);
  const eligible = await filterEligibleApprovedClaims(claims, teacherId);
  const consent = new Map(students.map((student) => [student.id, aiConsentState(student)]));
  return sessions.map((session) => ({
    ...session,
    RoomMember_sessionId_items: session.RoomMember_sessionId_items.map((member) => ({
      ...member,
      aiConsent: consent.get(member.studentId) ?? "unset",
    })),
    Activity_sessionId_items: session.Activity_sessionId_items.map(
      (activity) => {
        const refs = planClaimRefs.safeParse(activity.sourceClaimRefs);
        return {
          ...activity,
          isSourceStale:
            !refs.success ||
            activity.sourceEvidenceIds.some(
              (id) =>
                !evidence.some(
                  (item) => item.id === id && item.status === "active",
                ),
            ) ||
            (refs.data.length > 0 && !hasCurrentPlanSources(
              refs.data, activity.sourceEvidenceIds, eligible,
              session.RoomMember_sessionId_items.map((member) => member.studentId),
            )),
        };
      },
    ),
  }));
}

async function sessionPlan(id: string, teacherId: string) {
  const session = await db.session.findUniqueOrThrow({ where: { id }, include: sessionDetails });
  return (await markStale([session], teacherId))[0];
}
const studentCreate = StudentInput.extend({
  initials: z.string().min(1).max(6).optional(),
  color: z.string().max(40).optional(),
});
export function teacherRouter(config: AppConfig) {
  const r = Router();
  r.use(requireTeacher(config));
  r.post(
    "/demo-seed",
    asyncRoute(async (_req, res) => {
      if (config.mode !== "local_mock" && config.mode !== "test") {
        return fail(res, 404, "NOT_FOUND", "Không khả dụng ngoài môi trường demo");
      }
      const materials = await seedDemoMaterials(res.locals.actor.id);
      return res.json({ ok: true, materialsCount: materials.size });
    }),
  );
  r.get(
    "/students",
    asyncRoute(async (req, res) => {
      const rawStatus =
        typeof req.query.status === "string" ? req.query.status.trim() : "";
      const status: "active" | "archived" | undefined =
        rawStatus === "active" || rawStatus === "archived"
          ? rawStatus
          : undefined;
      const grade =
        typeof req.query.grade === "string" ? req.query.grade.trim() : "";
      const subject =
        typeof req.query.subject === "string" ? req.query.subject.trim() : "";
      const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
      const hasLimit =
        typeof req.query.limit === "string" && req.query.limit.trim() !== "";
      const limit = hasLimit
        ? Math.min(100, Math.max(1, Number(req.query.limit) || 20))
        : undefined;
      const offset =
        typeof req.query.offset === "string"
          ? Math.max(0, Number(req.query.offset) || 0)
          : 0;

      const where = {
        teacherId: res.locals.actor.id,
        ...(status ? { status } : {}),
        ...(grade
          ? { grade: { contains: grade, mode: "insensitive" as const } }
          : {}),
        ...(subject
          ? { subject: { contains: subject, mode: "insensitive" as const } }
          : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" as const } },
                { grade: { contains: q, mode: "insensitive" as const } },
                { subject: { contains: q, mode: "insensitive" as const } },
                { goal: { contains: q, mode: "insensitive" as const } },
              ],
            }
          : {}),
      };

      const [students, total] = await Promise.all([
        db.student.findMany({
          where,
          orderBy: { createdAt: "asc" },
          ...(limit !== undefined ? { take: limit, skip: offset } : {}),
        }),
        db.student.count({ where }),
      ]);

      return res.json({
        students,
        total,
        limit: limit ?? total,
        offset: limit !== undefined ? offset : 0,
      });
    }),
  );
  r.post(
    "/students",
    asyncRoute(async (req, res) => {
      const parsed = studentCreate.safeParse(req.body);
      if (!parsed.success)
        return fail(
          res,
          400,
          "VALIDATION_ERROR",
          "Dữ liệu học sinh không hợp lệ",
        );
      const result = await createOnce(req, res, "/students", async (tx) => {
        const student = await tx.student.create({
          data: {
            ...parsed.data,
            initials:
              parsed.data.initials ||
              parsed.data.name
                .trim()
                .split(/\s+/)
                .slice(-2)
                .map((part) => part[0])
                .join("")
                .toUpperCase(),
            color: parsed.data.color || "violet",
            teacherId: res.locals.actor.id,
            archivedAt: parsed.data.status === "archived" ? new Date() : null,
          },
        });
        await tx.auditLog.create({
          data: {
            workspaceId: res.locals.actor.workspaceId,
            actorId: res.locals.actor.id,
            actorRole: "teacher",
            action: "student.created",
            targetType: "student",
            targetId: student.id,
            requestId: res.locals.requestId,
            metadata: {},
          },
        });
        return student.id;
      });
      if (!result) return;
      return res.status(201).json({
        student: await db.student.findUniqueOrThrow({
          where: { id: result.resourceId },
        }),
      });
    }),
  );
  r.patch(
    "/students/:id",
    asyncRoute(async (req, res) => {
      if (!safeId.safeParse(req.params.id).success)
        return fail(res, 400, "VALIDATION_ERROR", "ID không hợp lệ");
      const old = await ownedStudent(req.params.id, res.locals.actor, res);
      if (!old) return;
      const parsed = studentCreate.partial().strict().safeParse(req.body);
      const expected = version(req);
      if (!parsed.success || !expected)
        return fail(
          res,
          400,
          "VALIDATION_ERROR",
          "Dữ liệu hoặc phiên bản không hợp lệ",
        );
      const changed = await db.$transaction(async (tx) => {
        const result = await tx.student.updateMany({
          where: {
            id: old.id,
            teacherId: res.locals.actor.id,
            version: expected,
          },
          data: {
            ...parsed.data,
            ...(parsed.data.status
              ? {
                  archivedAt:
                    parsed.data.status === "archived" ? new Date() : null,
                }
              : {}),
            version: { increment: 1 },
          },
        });
        if (result.count)
          await tx.auditLog.create({
            data: {
              workspaceId: res.locals.actor.workspaceId,
              actorId: res.locals.actor.id,
              actorRole: "teacher",
              action: "student.updated",
              targetType: "student",
              targetId: old.id,
              requestId: res.locals.requestId,
              metadata: {},
            },
          });
        return result;
      });
      if (!changed.count)
        return fail(res, 409, "VERSION_CONFLICT", "Hồ sơ đã thay đổi");
      return res.json({
        student: await db.student.findUniqueOrThrow({ where: { id: old.id } }),
      });
    }),
  );
  r.get(
    "/students/:id/history",
    asyncRoute(async (req, res) => {
      if (!safeId.safeParse(req.params.id).success)
        return fail(res, 400, "VALIDATION_ERROR", "ID không hợp lệ");
      const student = await ownedStudent(req.params.id, res.locals.actor, res);
      if (!student) return;
      const claims = await db.claim.findMany({
        where: {
          studentId: student.id,
          sessionIdRef: { teacherId: res.locals.actor.id },
          status: "approved",
        },
        select: {
          id: true,
          sessionId: true,
          studentId: true,
          text: true,
          evidenceIds: true,
          revision: true,
          reviewedAt: true,
          status: true,
        },
        orderBy: { updatedAt: "desc" },
      });
      const eligible = await filterEligibleApprovedClaims(
        claims,
        res.locals.actor.id,
      );
      const observations = await db.evidence.findMany({
        where: {
          id: { in: eligible.flatMap((claim) => claim.evidenceIds) },
          status: "active",
          isObservation: true,
          kind: { not: "GoiYGiangDay" },
          sourceType: { not: "ai_suggestion" },
          sessionIdRef: { teacherId: res.locals.actor.id },
        },
        select: { id: true, sessionId: true, studentId: true },
      });
      return res.json({
        claims: eligible.map((claim) => ({
          ...claim,
          observationEvidenceIds: claim.evidenceIds.filter((id) =>
            observations.some(
              (item) =>
                item.id === id &&
                item.sessionId === claim.sessionId &&
                item.studentId === claim.studentId,
            ),
          ),
        })),
      });
    }),
  );
  r.get(
    "/evidence/:id",
    asyncRoute(async (req, res) => {
      if (!safeId.safeParse(req.params.id).success)
        return fail(res, 400, "VALIDATION_ERROR", "ID không hợp lệ");
      const evidence = await db.evidence.findUnique({
        where: { id: req.params.id },
        include: { sessionIdRef: { select: { teacherId: true } } },
      });
      if (!evidence)
        return fail(res, 404, "NOT_FOUND", "Không tìm thấy minh chứng");
      if (evidence.sessionIdRef.teacherId !== res.locals.actor.id) {
        await audit(
          res.locals.actor,
          "security.denied",
          "evidence",
          evidence.id,
          res.locals.requestId,
        );
        return fail(res, 403, "PERMISSION_DENIED", "Không có quyền truy cập");
      }
      const sourceId = evidence.sourceId ?? evidence.submissionId;
      let source: unknown = null;
      if (sourceId && safeId.safeParse(sourceId).success) {
        if (evidence.sourceType === "submission")
          source = await db.submission.findFirst({
            where: {
              id: sourceId,
              sessionId: evidence.sessionId,
              studentId: evidence.studentId,
            },
            select: {
              id: true,
              title: true,
              answer: true,
              fileName: true,
              version: true,
            },
          });
        if (evidence.sourceType === "board_attempt")
          source = await db.boardAttempt.findFirst({
            where: {
              id: sourceId,
              sessionId: evidence.sessionId,
              studentId: evidence.studentId,
            },
          });
        if (evidence.sourceType === "check_response")
          source = await db.checkResponse.findFirst({
            where: {
              id: sourceId,
              sessionId: evidence.sessionId,
              studentId: evidence.studentId,
            },
          });
        if (evidence.sourceType === "annotation")
          source = await db.annotation.findFirst({
            where: {
              id: sourceId,
              sessionId: evidence.sessionId,
              studentId: evidence.studentId,
            },
          });
      }
      const { sessionIdRef: _owner, ...item } = evidence;
      return res.json({ evidence: item, source });
    }),
  );
  r.get(
    "/sessions",
    asyncRoute(async (_req, res) => {
      const sessions = await db.session.findMany({
        where: { teacherId: res.locals.actor.id },
        include: {
          Activity_sessionId_items: { orderBy: { order: "asc" } },
          RoomMember_sessionId_items: true,
        },
        orderBy: { createdAt: "desc" },
      });
      return res.json({
        sessions: await markStale(sessions, res.locals.actor.id),
      });
    }),
  );
  r.get(
    "/sessions/:id",
    asyncRoute(async (req, res) => {
      if (!safeId.safeParse(req.params.id).success)
        return fail(res, 400, "VALIDATION_ERROR", "ID không hợp lệ");
      const session = await ownedSession(req.params.id, res.locals.actor, res);
      if (!session) return;
      return res.json({ session: await sessionPlan(session.id, res.locals.actor.id) });
    }),
  );
  r.post(
    "/students/:id/next-session",
    asyncRoute(async (req, res) => {
      const input = IndividualNextSessionInput.safeParse(req.body);
      if (!safeId.safeParse(req.params.id).success || !input.success)
        return fail(res, 400, "VALIDATION_ERROR", "Thông tin buổi riêng hoặc nhận định không hợp lệ");
      const actor = res.locals.actor as TeacherActor;
      const student = await ownedStudent(req.params.id, actor, res);
      if (!student) return;
      const { title, content, claimRefs } = input.data;
      const result = await createOnce(req, res, `/students/${student.id}/next-session`, async (tx) => {
        const claims = await lockPlanSources(tx, claimRefs, actor);
        // Serialize the active-student check with archival.
        await tx.$queryRaw`SELECT id FROM "Student" WHERE id = ${student.id}::uuid FOR UPDATE`;
        const currentStudent = await tx.student.findFirst({
          where: { id: student.id, teacherId: actor.id, teacherIdRef: { workspaceId: actor.workspaceId }, status: "active" },
        });
        if (!currentStudent)
          throw new SessionConflict("PERMISSION_DENIED", "Học sinh đã lưu trữ hoặc không thuộc quyền quản lý");
        const eligible = await filterEligibleApprovedClaims(
          claims.filter((claim) => claim.studentId === currentStudent.id), actor.id, tx,
        );
        const selected = claimRefs.map((ref) => eligible.find(
          (claim) => claim.id === ref.claimId && claim.revision === ref.revision,
        ));
        if (selected.some((claim) => !claim))
          throw new SessionConflict("VERSION_CONFLICT", "Nhận định đã thay đổi hoặc không còn sử dụng được");

        const sourceSessions = [...new Set(claims.map(({ sessionId }) => sessionId))];
        if (sourceSessions.length && await tx.roomMember.count({
          where: { studentId: student.id, sessionId: { in: sourceSessions } },
        }) !== sourceSessions.length)
          throw new SessionConflict("PERMISSION_DENIED", "Nhận định không thuộc buổi học của học sinh");
        const observations = await tx.evidence.findMany({
          where: {
            id: { in: claims.flatMap((claim) => claim.evidenceIds) },
            status: "active", isObservation: true,
            kind: { not: "GoiYGiangDay" }, sourceType: { not: "ai_suggestion" },
          },
          select: { id: true },
        });
        const observationIds = new Set(observations.map(({ id }) => id));
        const activities: Prisma.ActivityCreateWithoutSessionIdRefInput[] = selected.flatMap((claim, order) => claim ? [{
          order,
          title: `Hoạt động củng cố ${order + 1}`,
          description: "Luyện tập tiếp nối nhận định đã duyệt.",
          teacherNotes: claim.text,
          duration: 20,
          type: "LuyenTap",
          sourceEvidenceIds: claim.evidenceIds.filter((id) => observationIds.has(id)),
          sourceClaimRefs: [{ claimId: claim.id, revision: claim.revision }],
        }] : []);
        if (content) activities.push({
          order: activities.length, title: "Hoạt động soạn tay", description: content,
          type: "LuyenTap", sourceEvidenceIds: [], sourceClaimRefs: [],
        });
        const session = await tx.session.create({
          data: {
            teacherId: actor.id,
            primaryStudentId: currentStudent.id,
            title: title ?? `Buổi riêng · ${currentStudent.name}`,
            goal: currentStudent.goal,
            sharedGoal: "",
            date: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
            time: "18:00",
            duration: 60,
            status: "draft",
            tools: { board: true, upload: true, check: true, chat: true },
            completedActivityIds: [],
            dismissedSuggestionIds: [],
            RoomMember_sessionId_items: { create: { studentId: currentStudent.id } },
            Activity_sessionId_items: { create: activities },
          },
        });
        await tx.auditLog.create({
          data: {
            workspaceId: actor.workspaceId, actorId: actor.id, actorRole: "teacher",
            action: "session.next_created", targetType: "session", targetId: session.id,
            sessionId: session.id, requestId: res.locals.requestId,
            metadata: { studentId: currentStudent.id, claimRefs, nextStatus: "draft" },
          },
        });
        return session.id;
      });
      if (!result) return;
      return res.status(201).json({ session: await sessionPlan(result.resourceId, actor.id) });
    }),
  );
  r.post(
    "/sessions",
    asyncRoute(async (req, res) => {
      const parsed = SessionCreate.safeParse(req.body);
      if (!parsed.success)
        return fail(res, 400, "VALIDATION_ERROR", "Kế hoạch không hợp lệ");
      const { studentIds, initialMaterial, ...data } = parsed.data;
      if (!studentIds.every((id) => safeId.safeParse(id).success))
        return fail(res, 400, "VALIDATION_ERROR", "ID học sinh không hợp lệ");
      const count = await db.student.count({
        where: {
          id: { in: studentIds },
          teacherId: res.locals.actor.id,
          status: "active",
        },
      });
      if (count !== studentIds.length)
        return fail(
          res,
          400,
          "VALIDATION_ERROR",
          "Học sinh không hợp lệ hoặc đã lưu trữ",
        );
      const result = await createOnce(req, res, "/sessions", async (tx) => {
        const teacherId = res.locals.actor.id;
        const session = await tx.session.create({
          data: {
            ...data,
            teacherId,
            primaryStudentId: studentIds[0],
            completedActivityIds: [],
            dismissedSuggestionIds: [],
            RoomMember_sessionId_items: {
              create: studentIds.map((studentId) => ({ studentId })),
            },
            ...(initialMaterial && {
              Activity_sessionId_items: {
                create: await lessonMaterialActivity(tx, teacherId, initialMaterial, 0),
              },
            }),
          },
        });
        await tx.auditLog.create({
          data: {
            workspaceId: res.locals.actor.workspaceId,
            actorId: res.locals.actor.id,
            actorRole: "teacher",
            action: "session.created",
            targetType: "session",
            targetId: session.id,
            requestId: res.locals.requestId,
            metadata: {},
          },
        });
        return session.id;
      });
      if (!result) return;
      return res.status(201).json({
        session: await db.session.findUniqueOrThrow({
          where: { id: result.resourceId },
          include: {
            Activity_sessionId_items: { orderBy: { order: "asc" } },
            RoomMember_sessionId_items: true,
          },
        }),
      });
    }),
  );
  r.patch(
    "/sessions/:id",
    asyncRoute(async (req, res) => {
      if (!safeId.safeParse(req.params.id).success)
        return fail(res, 400, "VALIDATION_ERROR", "ID không hợp lệ");
      const session = await ownedSession(req.params.id, res.locals.actor, res);
      if (!session) return;
      if (!["draft", "scheduled", "live"].includes(session.status))
        return fail(
          res,
          409,
          "SESSION_STATE_INVALID",
          "Không thể sửa buổi này",
        );
      const patchSchema = SessionCreate.omit({ studentIds: true, initialMaterial: true })
        .partial()
        .extend({
          status: z.enum(["draft", "scheduled"]).optional(),
          currentActivityId: z.string().uuid().nullable().optional(),
          completedActivityIds: z.array(z.string().uuid()).optional(),
          sharedView: z.enum(["document", "board", "check"]).optional(),
          sharedBoardOwnerId: z.string().min(1).max(256).optional(),
          materialPage: z.number().int().nonnegative().optional(),
          tools: Tools.partial().optional(),
        })
        .strict();
      const patch = patchSchema.safeParse(req.body);
      const expected = version(req);
      if (!patch.success || !expected)
        return fail(
          res,
          400,
          "VALIDATION_ERROR",
          "Dữ liệu hoặc phiên bản không hợp lệ",
        );
      const planOnlyKeys = [
        "title",
        "goal",
        "sharedGoal",
        "date",
        "time",
        "duration",
        "status",
      ] as const;
      if (
        session.status === "live" &&
        planOnlyKeys.some((k) => patch.data[k] !== undefined)
      )
        return fail(
          res,
          409,
          "SESSION_STATE_INVALID",
          "Không thể sửa thông tin kế hoạch khi buổi học đang diễn ra",
        );
      if (
        patch.data.currentActivityId !== undefined ||
        patch.data.completedActivityIds !== undefined
      ) {
        const acts = await db.activity.findMany({
          where: { sessionId: session.id },
          select: { id: true },
        });
        const validIds = new Set(acts.map((a) => a.id));
        if (
          (patch.data.currentActivityId &&
            !validIds.has(patch.data.currentActivityId)) ||
          (patch.data.completedActivityIds &&
            patch.data.completedActivityIds.some((id) => !validIds.has(id)))
        )
          return fail(
            res,
            400,
            "VALIDATION_ERROR",
            "Hoạt động không thuộc buổi học",
          );
      }
      let nextSharedOwner = patch.data.sharedBoardOwnerId;
      if (nextSharedOwner && nextSharedOwner !== "common") {
        const activeActId =
          patch.data.currentActivityId !== undefined
            ? patch.data.currentActivityId
            : session.currentActivityId;
        const member = await db.roomMember.findUnique({
          where: {
            sessionId_studentId: {
              sessionId: session.id,
              studentId: nextSharedOwner,
            },
          },
        });
        const board = activeActId
          ? await db.board.findUnique({
              where: {
                id: `${session.id}:${activeActId}:${nextSharedOwner}`,
              },
            })
          : null;
        if (!member || member.state !== "joined" || !board?.shared) {
          nextSharedOwner = "common";
        }
      }
      const existingTools = Tools.safeParse(session.tools).success
        ? Tools.parse(session.tools)
        : { board: true, upload: true, check: true, chat: true };
      const mergedTools = patch.data.tools
        ? { ...existingTools, ...patch.data.tools }
        : undefined;
      const {
        tools: _tools,
        sharedBoardOwnerId: _sbo,
        ...restPatch
      } = patch.data;
      const changed = await db.$transaction(async (tx) => {
        const result = await tx.session.updateMany({
          where: {
            id: session.id,
            teacherId: res.locals.actor.id,
            version: expected,
            status: { in: ["draft", "scheduled", "live"] },
          },
          data: {
            ...restPatch,
            ...(nextSharedOwner !== undefined
              ? { sharedBoardOwnerId: nextSharedOwner }
              : {}),
            ...(mergedTools ? { tools: mergedTools } : {}),
            version: { increment: 1 },
          },
        });
        if (result.count) {
          await tx.auditLog.create({
            data: {
              workspaceId: res.locals.actor.workspaceId,
              actorId: res.locals.actor.id,
              actorRole: "teacher",
              action: "session.updated",
              targetType: "session",
              targetId: session.id,
              sessionId: session.id,
              requestId: res.locals.requestId,
              metadata: {},
            },
          });
          if (
            ClassroomStatePatch.safeParse({
              currentActivityId: patch.data.currentActivityId,
              completedActivityIds: patch.data.completedActivityIds,
              sharedView: patch.data.sharedView,
              sharedBoardOwnerId: nextSharedOwner,
              materialPage: patch.data.materialPage,
              tools: patch.data.tools,
            }).success
          ) {
            await appendOutboxEvent(tx, {
              sessionId: session.id,
              type: "activity.changed",
              label: "Cập nhật trạng thái lớp học",
              actorId: res.locals.actor.id,
              visibility: { scope: "public" },
              activityId:
                patch.data.currentActivityId !== undefined
                  ? patch.data.currentActivityId
                  : session.currentActivityId,
              page: patch.data.materialPage ?? session.materialPage,
              resourceId: session.id,
              version: expected + 1,
            });
          }
        }
        return result;
      });
      if (!changed.count)
        return fail(res, 409, "VERSION_CONFLICT", "Buổi học đã thay đổi");
      triggerOutboxPublish(session.id);
      return res.json({
        session: await db.session.findUniqueOrThrow({
          where: { id: session.id },
        }),
      });
    }),
  );
  r.delete(
    "/sessions/:id/members/:studentId",
    asyncRoute(async (req, res) => {
      if (
        !safeId.safeParse(req.params.id).success ||
        !safeId.safeParse(req.params.studentId).success
      )
        return fail(res, 400, "VALIDATION_ERROR", "ID không hợp lệ");
      const session = await ownedSession(req.params.id, res.locals.actor, res);
      if (!session) return;
      if (session.status !== "draft")
        return fail(
          res,
          409,
          "SESSION_STATE_INVALID",
          "Chỉ sửa thành viên của bản nháp",
        );
      const expected = version(req);
      if (!expected)
        return fail(res, 400, "VALIDATION_ERROR", "Cần phiên bản buổi học");
      const members = await db.roomMember.findMany({
        where: { sessionId: session.id },
      });
      if (!members.some((m) => m.studentId === req.params.studentId))
        return fail(res, 404, "NOT_FOUND", "Thành viên không tồn tại");
      const remaining = members.filter(
        (m) => m.studentId !== req.params.studentId,
      );
      if (!remaining.length)
        return fail(
          res,
          400,
          "VALIDATION_ERROR",
          "Buổi học cần ít nhất một học sinh",
        );
      const updated = await db.$transaction(async (tx) => {
        const changed = await tx.session.updateMany({
          where: {
            id: session.id,
            teacherId: res.locals.actor.id,
            version: expected,
            status: "draft",
          },
          data: {
            primaryStudentId:
              session.primaryStudentId === req.params.studentId
                ? remaining[0].studentId
                : session.primaryStudentId,
            version: { increment: 1 },
          },
        });
        if (!changed.count) return false;
        await tx.roomMember.deleteMany({
          where: { sessionId: session.id, studentId: req.params.studentId },
        });
        await tx.auditLog.create({
          data: {
            workspaceId: res.locals.actor.workspaceId,
            actorId: res.locals.actor.id,
            actorRole: "teacher",
            action: "session.member_removed",
            targetType: "session",
            targetId: session.id,
            sessionId: session.id,
            requestId: res.locals.requestId,
            metadata: {},
          },
        });
        return true;
      });
      if (!updated)
        return fail(res, 409, "VERSION_CONFLICT", "Buổi học đã thay đổi");
      return res.status(204).end();
    }),
  );
  r.get(
    "/sessions/:id/annotations",
    asyncRoute(async (req, res) => {
      if (!safeId.safeParse(req.params.id).success)
        return fail(res, 400, "VALIDATION_ERROR", "ID không hợp lệ");
      const session = await ownedSession(req.params.id, res.locals.actor, res);
      if (!session) return;
      const annotations = await db.annotation.findMany({
        where: { sessionId: session.id },
        orderBy: { createdAt: "asc" },
      });
      return res.json({ annotations });
    }),
  );
  r.post(
    "/sessions/:id/annotations",
    asyncRoute(async (req, res) => {
      if (!safeId.safeParse(req.params.id).success)
        return fail(res, 400, "VALIDATION_ERROR", "ID không hợp lệ");
      const session = await ownedSession(req.params.id, res.locals.actor, res);
      if (!session) return;
      const parsed = AnnotationInput.safeParse(req.body);
      if (
        !parsed.success ||
        ![
          parsed.data.activityId,
          parsed.data.materialId,
          ...(parsed.data.studentId ? [parsed.data.studentId] : []),
        ].every((id) => safeId.safeParse(id).success)
      )
        return fail(res, 400, "VALIDATION_ERROR", "Chú thích không hợp lệ");
      const input = parsed.data;
      const activity = await db.activity.findFirst({
        where: {
          id: input.activityId,
          sessionId: session.id,
          materialId: input.materialId,
          materialVersion: input.materialVersion,
        },
      });
      const material = await db.materialVersion.findFirst({
        where: {
          materialId: input.materialId,
          version: input.materialVersion,
          uploadStatus: "ready",
          materialIdRef: { teacherId: res.locals.actor.id },
        },
      });
      const member =
        input.studentId &&
        (await db.roomMember.findUnique({
          where: {
            sessionId_studentId: {
              sessionId: session.id,
              studentId: input.studentId,
            },
          },
        }));
      if (!activity || !material || (input.studentId && !member))
        return fail(
          res,
          403,
          "PERMISSION_DENIED",
          "Nguồn hoặc học sinh không thuộc buổi học",
        );
      const result = await createOnce(
        req,
        res,
        `/sessions/${session.id}/annotations`,
        async (tx) => {
          await lockSession(tx, session.id);
          const annotation = await tx.annotation.create({
            data: {
              sessionId: session.id,
              activityId: input.activityId,
              materialId: input.materialId,
              materialVersion: input.materialVersion,
              page: input.page,
              x: input.x,
              y: input.y,
              text: input.text,
              authorId: res.locals.actor.id,
              studentId: input.studentId ?? null,
              sharedWithClass: Boolean(input.sharedWithClass),
            },
          });
          if (input.studentId) {
            const ev = await tx.evidence.create({
              data: {
                sessionId: session.id,
                activityId: input.activityId,
                studentId: input.studentId,
                kind: "ChuThichDe",
                title: "Chú thích đề",
                detail: input.text,
                support: "ChuaRo",
                sourceType: "annotation",
                sourceId: annotation.id,
                sourceVersion: 1,
                isObservation: true,
                isAuto: false,
                createdBy: res.locals.actor.id,
              },
            });
            await appendOutboxEvent(tx, {
              sessionId: session.id,
              type: "evidence.created",
              label: "Thêm minh chứng chú thích đề",
              actorId: res.locals.actor.id,
              visibility: { scope: "teacher" },
              activityId: input.activityId,
              sourceId: ev.id,
              resourceId: ev.id,
              version: 1,
            });
          }
          await appendOutboxEvent(tx, {
            sessionId: session.id,
            type: "annotation.created",
            label: "Thêm chú thích tài liệu",
            actorId: res.locals.actor.id,
            visibility: { scope: "public" },
            activityId: input.activityId,
            materialId: input.materialId,
            page: input.page,
            sourceId: annotation.id,
            resourceId: annotation.id,
            version: 1,
          });
          await tx.auditLog.create({
            data: {
              workspaceId: res.locals.actor.workspaceId,
              actorId: res.locals.actor.id,
              actorRole: "teacher",
              action: "annotation.created",
              targetType: "annotation",
              targetId: annotation.id,
              requestId: res.locals.requestId,
              metadata: {},
            },
          });
          return annotation.id;
        },
      );
      if (!result) return;
      triggerOutboxPublish(session.id);
      return res.status(201).json({
        annotation: await db.annotation.findUniqueOrThrow({
          where: { id: result.resourceId },
        }),
      });
    }),
  );
  r.post(
    "/sessions/:id/materials",
    asyncRoute(async (req, res) => {
      if (!safeId.safeParse(req.params.id).success)
        return fail(res, 400, "VALIDATION_ERROR", "ID buổi học không hợp lệ");
      const session = await ownedSession(req.params.id, res.locals.actor, res);
      if (!session) return;
      const input = LessonMaterialRef.safeParse(req.body);
      const expected = version(req);
      if (!input.success || !expected)
        return fail(res, 400, "VALIDATION_ERROR", "Tài liệu hoặc phiên bản không hợp lệ");
      const teacherId = res.locals.actor.id;
      const result = await createOnce(req, res, `/sessions/${session.id}/materials`, async (tx) => {
        const current = await lockSession(tx, session.id);
        if (!["draft", "scheduled"].includes(current.status))
          throw new SessionConflict("SESSION_STATE_INVALID", "Chỉ có thể thêm tài liệu trước buổi dạy.");
        if (current.version !== expected)
          throw new SessionConflict("VERSION_CONFLICT", "Buổi học vừa thay đổi. Kiểm tra lại trước khi thêm tài liệu.");
        const activities = await tx.activity.findMany({
          where: { sessionId: session.id },
          select: { order: true, materialId: true, materialVersion: true },
        });
        if (activities.some(a => a.materialId === input.data.materialId && a.materialVersion === input.data.version))
          throw new SessionConflict("VALIDATION_ERROR", "Tài liệu này đã có trong buổi học.");
        if (activities.length >= 50)
          throw new SessionConflict("VALIDATION_ERROR", "Buổi học đã có tối đa 50 mục nội dung.");
        const order = Math.max(-1, ...activities.map(a => a.order)) + 1;
        const data = await lessonMaterialActivity(tx, teacherId, input.data, order);
        await tx.activity.create({ data: { ...data, sessionId: session.id } });
        await tx.session.update({ where: { id: session.id }, data: { version: { increment: 1 } } });
        await tx.auditLog.create({
          data: {
            workspaceId: res.locals.actor.workspaceId,
            actorId: teacherId,
            actorRole: "teacher",
            action: "session.activities_updated",
            targetType: "session",
            targetId: session.id,
            sessionId: session.id,
            requestId: res.locals.requestId,
            metadata: {},
          },
        });
        return session.id;
      });
      if (!result) return;
      const updated = await db.session.findUniqueOrThrow({
        where: { id: result.resourceId },
        include: {
          Activity_sessionId_items: { orderBy: { order: "asc" } },
          RoomMember_sessionId_items: true,
        },
      });
      return res.status(201).json({ session: (await markStale([updated], teacherId))[0] });
    }),
  );
  r.post(
    "/sessions/:id/activities/:activityId/complete",
    asyncRoute(async (req, res) => {
      const { id, activityId } = req.params;
      const parsed = CompleteActivityInput.safeParse(req.body);
      if (!safeId.safeParse(id).success || !safeId.safeParse(activityId).success || !parsed.success)
        return fail(res, 400, "VALIDATION_ERROR", "Hoạt động hoặc phiên bản buổi học không hợp lệ");
      const actor = res.locals.actor as TeacherActor;
      const session = await ownedSession(id, actor, res);
      if (!session) return;
      const activity = await db.activity.findFirst({ where: { id: activityId, sessionId: id } });
      if (!activity)
        return fail(res, 404, "NOT_FOUND", "Không tìm thấy hoạt động trong buổi học");
      const result = await createOnce(req, res, `/sessions/${id}/activities/${activityId}/complete`, async (tx) => {
        const refs = planClaimRefs.safeParse(activity.sourceClaimRefs);
        const claims = await lockPlanSources(tx, refs.success ? refs.data : [], actor, id);
        const current = await tx.session.findUniqueOrThrow({
          where: { id },
          include: { teacherIdRef: { select: { workspaceId: true } }, RoomMember_sessionId_items: true },
        });
        const members = current.RoomMember_sessionId_items;
        if (current.teacherId !== actor.id || current.teacherIdRef.workspaceId !== actor.workspaceId)
          throw new SessionConflict("PERMISSION_DENIED", "Không có quyền cập nhật buổi học");
        if (current.status === "live" || current.groupId || members.length !== 1 ||
          members[0].studentId !== current.primaryStudentId)
          throw new SessionConflict("SESSION_STATE_INVALID", "Chỉ có thể đánh dấu hoạt động của buổi riêng ngoài phòng");
        if (current.completedActivityIds.includes(activityId)) return id;
        if (current.version !== parsed.data.version)
          throw new SessionConflict("VERSION_CONFLICT", "Buổi học vừa thay đổi. Hãy tải lại kế hoạch.", undefined, current.version);
        const fresh = await tx.activity.findFirst({ where: { id: activityId, sessionId: id } });
        if (!fresh)
          throw new SessionConflict("VERSION_CONFLICT", "Hoạt động không còn trong buổi học");
        const eligible = await filterEligibleApprovedClaims(claims, actor.id, tx);
        if (!refs.success || !hasCurrentPlanSources(
          refs.data, fresh.sourceEvidenceIds, eligible, [current.primaryStudentId],
        ))
          throw new SessionConflict("VERSION_CONFLICT", "Nguồn của hoạt động đã thay đổi. Hãy xem lại nguồn trước khi đánh dấu.", {
            reason: "source_changed",
          }, current.version);
        await tx.session.update({
          where: { id },
          data: { completedActivityIds: { push: activityId }, version: { increment: 1 } },
        });
        const completionAudit = {
          workspaceId: actor.workspaceId,
          action: "activity.completed",
          targetType: "activity",
          targetId: activityId,
          sessionId: id,
        };
        if (!await tx.auditLog.findFirst({ where: completionAudit, select: { id: true } }))
          await tx.auditLog.create({
            data: {
              ...completionAudit,
              actorId: actor.id, actorRole: "teacher", requestId: res.locals.requestId,
              metadata: { studentId: current.primaryStudentId, claimRefs: refs.data },
            },
          });
        return id;
      });
      if (!result) return;
      return res.json({ session: await sessionPlan(result.resourceId, actor.id) });
    }),
  );
  r.put(
    "/sessions/:id/activities",
    asyncRoute(async (req, res) => {
      if (!safeId.safeParse(req.params.id).success)
        return fail(res, 400, "VALIDATION_ERROR", "ID không hợp lệ");
      const session = await ownedSession(req.params.id, res.locals.actor, res);
      if (!session) return;
      if (!["draft", "scheduled"].includes(session.status))
        return fail(
          res,
          409,
          "SESSION_STATE_INVALID",
          "Không thể sửa buổi này",
        );
      const parsed = z.array(ActivityInput).max(50).safeParse(req.body);
      const expected = version(req);
      if (!parsed.success || !expected)
        return fail(res, 400, "VALIDATION_ERROR", "Hoạt động không hợp lệ");
      const materialIds = parsed.data.flatMap((a) =>
        a.materialId ? [a.materialId] : [],
      );
      const sourceIds = parsed.data.flatMap((a) => a.sourceEvidenceIds);
      const claimRefs = parsed.data.flatMap((a) => a.sourceClaimRefs);
      if (
        [...materialIds, ...sourceIds, ...claimRefs.map((r) => r.claimId)].some(
          (id) => !safeId.safeParse(id).success,
        )
      )
        return fail(res, 400, "VALIDATION_ERROR", "Nguồn không hợp lệ");
      const [materials, sources, claims, members] = await Promise.all([
        db.material.findMany({
          where: { id: { in: materialIds }, teacherId: res.locals.actor.id },
          include: {
            MaterialVersion_materialId_items: {
              where: { uploadStatus: "ready" },
            },
          },
        }),
        db.evidence.findMany({
          where: {
            id: { in: sourceIds },
            status: "active",
            sessionIdRef: { teacherId: res.locals.actor.id },
          },
        }),
        db.claim.findMany({
          where: {
            id: { in: claimRefs.map((r) => r.claimId) },
            status: "approved",
            sessionIdRef: { teacherId: res.locals.actor.id },
          },
        }),
        db.roomMember.findMany({
          where: { sessionId: session.id },
          select: { studentId: true },
        }),
      ]);
      const eligible = await filterEligibleApprovedClaims(
        claims,
        res.locals.actor.id,
      );
      const isObservation = (source: (typeof sources)[number]) =>
        source.isObservation &&
        source.kind !== "GoiYGiangDay" &&
        source.sourceType !== "ai_suggestion";
      const invalid = parsed.data.some((item) => {
        if (
          item.materialId
            ? !materials.some(
                (m) =>
                  m.id === item.materialId &&
                  m.MaterialVersion_materialId_items.some(
                    (v) => v.version === item.materialVersion,
                  ),
              )
            : item.materialVersion != null || item.materialStartPage !== 0
        )
          return true;
        if (
          (item.sourceEvidenceIds.length === 0) !==
          (item.sourceClaimRefs.length === 0)
        )
          return true;
        return (
          item.sourceEvidenceIds.some(
            (id) =>
              !sources.some(
                (source) =>
                  source.id === id &&
                  isObservation(source) &&
                  members.some(
                    (member) => member.studentId === source.studentId,
                  ) &&
                  eligible.some(
                    (claim) =>
                      claim.studentId === source.studentId &&
                      claim.sessionId === source.sessionId &&
                      claim.evidenceIds.includes(id) &&
                      item.sourceClaimRefs.some(
                        (ref) =>
                          ref.claimId === claim.id &&
                          ref.revision === claim.revision,
                      ),
                  ),
              ),
          ) ||
          item.sourceClaimRefs.some(
            (ref) =>
              !eligible.some(
                (claim) =>
                  claim.id === ref.claimId &&
                  claim.revision === ref.revision &&
                  members.some(
                    (member) => member.studentId === claim.studentId,
                  ) &&
                  item.sourceEvidenceIds.some((id) =>
                    claim.evidenceIds.includes(id),
                  ),
              ),
          )
        );
      });
      if (invalid)
        return fail(res, 403, "PERMISSION_DENIED", "Nguồn không khả dụng");
      try {
        const result = await db.$transaction(async (tx) => {
          const changed = await tx.session.updateMany({
            where: {
              id: session.id,
              teacherId: res.locals.actor.id,
              version: expected,
              status: { in: ["draft", "scheduled"] },
            },
            data: { version: { increment: 1 } },
          });
          if (!changed.count) return null;
          const existing = await tx.activity.findMany({
            where: { sessionId: session.id },
            select: { id: true },
          });
          const incoming = parsed.data.flatMap((a) => (a.id ? [a.id] : []));
          if (
            incoming.some((id) => !existing.some((a) => a.id === id)) ||
            new Set(incoming).size !== incoming.length
          )
            throw new Error("INVALID_ACTIVITY");
          await tx.activity.deleteMany({
            where: { sessionId: session.id, id: { notIn: incoming } },
          });
          for (const [order, item] of parsed.data.entries()) {
            const { id, ...rest } = item;
            const data = {
              ...rest,
              order,
              sourceClaimRefs: rest.sourceClaimRefs as Prisma.InputJsonValue,
            };
            if (id) await tx.activity.update({ where: { id }, data });
            else
              await tx.activity.create({
                data: { ...data, sessionId: session.id },
              });
          }
          await tx.auditLog.create({
            data: {
              workspaceId: res.locals.actor.workspaceId,
              actorId: res.locals.actor.id,
              actorRole: "teacher",
              action: "session.activities_updated",
              targetType: "session",
              targetId: session.id,
              sessionId: session.id,
              requestId: res.locals.requestId,
              metadata: {},
            },
          });
          return tx.session.findUniqueOrThrow({
            where: { id: session.id },
            include: {
              Activity_sessionId_items: { orderBy: { order: "asc" } },
            },
          });
        });
        if (!result)
          return fail(res, 409, "VERSION_CONFLICT", "Buổi học đã thay đổi");
        return res.json({
          session: result,
          durationExceeded:
            parsed.data.reduce((sum, item) => sum + (item.duration ?? 0), 0) >
            result.duration,
        });
      } catch {
        return fail(
          res,
          409,
          "VALIDATION_ERROR",
          "Hoạt động không thể cập nhật",
        );
      }
    }),
  );
  return r;
}
