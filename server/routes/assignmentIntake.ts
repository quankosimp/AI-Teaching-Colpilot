import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Prisma, UploadIntent as UploadRow } from "@prisma/client";
import { Router, type Response } from "express";
import { CopyDestinationOptions, CopySourceOptions } from "minio";
import { z } from "zod";
import {
  AssignmentReviewInput,
  type AssignmentWorkItem,
  MAX_UPLOAD_BYTES,
  UploadIntent,
} from "../../contracts/api.js";
import { ApprovalContext } from "../../contracts/domain.js";
import {
  asyncRoute,
  db,
  fail,
  requireTeacher,
  type AppConfig,
  type TeacherActor,
} from "../context.js";
import { createOnce } from "../idempotency.js";
import { saveClaimRevision } from "../claimRevision.js";
import { filterEligibleApprovedClaims } from "../eligibleClaims.js";
import { appendOutboxEvent, triggerOutboxPublish } from "../realtime.js";
import { reviseSourceEvidence } from "../reviseSourceEvidence.js";
import { lockSession, SessionConflict } from "../sessionLock.js";
import { signature, storage } from "./materials.js";

const safeId = z.uuid();
const tokenSchema = z.string().min(1).max(128);
const assignmentInput = z.strictObject({
  studentId: safeId,
  title: z.string().trim().min(1).max(200),
  closesAt: z.iso.datetime({ offset: true }).optional(),
});
const uploadInput = UploadIntent.extend({
  token: tokenSchema,
  fileName: z.string().trim().min(1).max(255),
});
const submissionInput = z.strictObject({ token: tokenSchema, uploadId: safeId });
const dayMs = 86_400_000;
const uploadSeconds = 600;
const uploadPurpose = "assignment";
const alreadySubmitted = "Bài này đã có tệp nộp";
const invalidLink = "Link nộp bài đã hết hạn, đã đóng hoặc không hợp lệ";

const assignmentInclude = {
  roomMember: { select: { sessionId: true, studentId: true } },
  student: { select: { teacherId: true, status: true, name: true } },
  session: {
    select: {
      teacherId: true,
      title: true,
      status: true,
      teacherIdRef: { select: { workspaceId: true, status: true } },
    },
  },
  submission: {
    select: {
      id: true,
      sessionId: true,
      studentId: true,
      title: true,
      fileName: true,
      mimeType: true,
      sizeBytes: true,
      createdAt: true,
      status: true,
      version: true,
      finalFeedback: true,
      support: true,
    },
  },
  claim: {
    select: {
      id: true, sessionId: true, studentId: true, status: true, evidenceIds: true,
      revision: true, text: true, reviewedAt: true,
    },
  },
} satisfies Prisma.AssignmentIntakeInclude;
type Assignment = Prisma.AssignmentIntakeGetPayload<{ include: typeof assignmentInclude }>;

function linkSignature(config: AppConfig, id: string) {
  return createHmac("sha256", config.jwtSecret)
    .update(`assignment-intake:${id}`)
    .digest("base64url");
}

function assignmentIdFromToken(config: AppConfig, token: string) {
  const [id, value, extra] = token.split(".");
  if (!id || !value || extra !== undefined || !safeId.safeParse(id).success) return null;
  const expected = Buffer.from(linkSignature(config, id));
  const actual = Buffer.from(value);
  return actual.length === expected.length && timingSafeEqual(actual, expected) ? id : null;
}

function hasAssignedMember(assignment: Assignment) {
  return assignment.student.teacherId === assignment.session.teacherId &&
    assignment.roomMember?.studentId === assignment.studentId &&
    assignment.roomMember.sessionId === assignment.sessionId;
}

function linkIsActive(assignment: Assignment) {
  return !assignment.revokedAt && assignment.closesAt > new Date() &&
    hasAssignedMember(assignment) && assignment.student.status === "active" &&
    assignment.session.teacherIdRef.status === "active";
}

async function findPublicAssignment(config: AppConfig, token: string) {
  const id = assignmentIdFromToken(config, token);
  if (!id) return null;
  const assignment = await db.assignmentIntake.findUnique({
    where: { id },
    include: assignmentInclude,
  });
  return assignment && linkIsActive(assignment) ? assignment : null;
}

function assignmentReceipt(assignment: Assignment) {
  const submittedAt = assignment.submission?.createdAt;
  return submittedAt ? { submittedAt } : null;
}

function inAssignmentScope<T extends { sessionId: string; studentId: string }>(
  assignment: Assignment,
  item: T | null,
) {
  return item?.studentId === assignment.studentId && item.sessionId === assignment.sessionId
    ? item : null;
}

async function assignmentWork(
  assignments: Assignment[],
  teacherId: string,
  client: Prisma.TransactionClient = db,
) {
  const claims = assignments.flatMap((assignment) => {
    const claim = inAssignmentScope(assignment, assignment.claim);
    return claim ? [claim] : [];
  });
  const eligible = new Set((await filterEligibleApprovedClaims(claims, teacherId, client)).map(({ id }) => id));
  return assignments.map((assignment) => workItem(assignment, eligible));
}

function workItem(assignment: Assignment, eligible: Set<string>): AssignmentWorkItem {
  const submission = inAssignmentScope(assignment, assignment.submission);
  const claim = inAssignmentScope(assignment, assignment.claim);
  const reviewed = Boolean(submission?.status === "reviewed" && claim && eligible.has(claim.id));
  return {
    assignmentId: assignment.id,
    sessionId: assignment.sessionId,
    sessionTitle: assignment.session.title,
    sessionStatus: assignment.session.status,
    studentId: assignment.studentId,
    studentName: assignment.student.name,
    title: assignment.title,
    closesAt: assignment.closesAt.toISOString(),
    state: submission
      ? reviewed ? "reviewed" : "needs_review"
      : linkIsActive(assignment) && !assignment.submissionId
        ? "waiting_submission" : "closed_unsubmitted",
    reason: submission && !reviewed && claim ? "source_changed" : null,
    submissionId: submission?.id ?? null,
    submissionVersion: submission?.version ?? null,
    claimId: claim?.id ?? null,
    claimRevision: claim?.revision ?? null,
  };
}

function teacherView(config: AppConfig, assignment: Assignment, work: AssignmentWorkItem) {
  const { id, sessionId, studentId, title, closesAt, revokedAt } = assignment;
  const source = inAssignmentScope(assignment, assignment.submission);
  const submission = source
    ? {
        id: source.id, title: source.title, fileName: source.fileName, mimeType: source.mimeType,
        sizeBytes: source.sizeBytes, createdAt: source.createdAt, status: source.status,
        version: source.version, finalFeedback: source.finalFeedback, support: source.support,
      }
    : null;
  return {
    id, sessionId, studentId, title, closesAt, revokedAt, submission,
    studentName: work.studentName, state: work.state, reason: work.reason,
    claimId: work.claimId, claimRevision: work.claimRevision,
    link: linkIsActive(assignment) && !assignment.submissionId
      ? `${config.origin}/?assignment=${encodeURIComponent(`${id}.${linkSignature(config, id)}`)}`
      : null,
  };
}

async function currentTeacherView(config: AppConfig, assignment: Assignment) {
  const [work] = await assignmentWork([assignment], assignment.session.teacherId);
  return teacherView(config, assignment, work);
}

async function findOwnedAssignment(id: string, actor: TeacherActor, res: Response) {
  if (!safeId.safeParse(id).success) {
    fail(res, 400, "VALIDATION_ERROR", "ID bài giao không hợp lệ");
    return null;
  }
  const assignment = await db.assignmentIntake.findUnique({
    where: { id },
    include: assignmentInclude,
  });
  if (!assignment) {
    fail(res, 404, "NOT_FOUND", "Không tìm thấy bài giao");
    return null;
  }
  if (assignment.session.teacherId !== actor.id ||
    assignment.session.teacherIdRef.workspaceId !== actor.workspaceId ||
    assignment.student.teacherId !== actor.id) {
    fail(res, 403, "PERMISSION_DENIED", "Không có quyền xem bài giao");
    return null;
  }
  return assignment;
}

async function matchesUpload(
  client: ReturnType<typeof storage>["client"],
  bucket: string,
  key: string,
  intent: UploadRow,
) {
  const stat = await client.statObject(bucket, key);
  if (stat.size !== intent.sizeBytes || stat.size > MAX_UPLOAD_BYTES) return false;
  const stream = await client.getObject(bucket, key);
  const hash = createHash("sha256");
  let prefix = Buffer.alloc(0);
  let bytes = 0;
  for await (const chunk of stream) {
    const part = Buffer.from(chunk);
    bytes += part.length;
    if (bytes > MAX_UPLOAD_BYTES) {
      stream.destroy();
      return false;
    }
    if (prefix.length < 8) prefix = Buffer.concat([prefix, part]).subarray(0, 8);
    hash.update(part);
  }
  return bytes === intent.sizeBytes && hash.digest("hex") === intent.sha256 &&
    signature(intent.mimeType, prefix);
}

export function assignmentIntakeRouter(config: AppConfig) {
  const r = Router();
  const teacherOnly = requireTeacher(config);
  r.use(["/assignment-intake", "/assignments", "/sessions/:id/assignments", "/work-queue"], (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  r.get("/work-queue", teacherOnly, asyncRoute(async (_req, res) => {
    const actor = res.locals.actor as TeacherActor;
    const assignments = await db.assignmentIntake.findMany({
      where: {
        session: { teacherId: actor.id, teacherIdRef: { workspaceId: actor.workspaceId } },
        student: { teacherId: actor.id },
      },
      include: assignmentInclude,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    });
    return res.json({ items: await assignmentWork(assignments, actor.id) });
  }));

  r.get("/assignments/:id", teacherOnly, asyncRoute(async (req, res) => {
    const assignment = await findOwnedAssignment(req.params.id, res.locals.actor, res);
    if (!assignment) return;
    return res.json({ assignment: await currentTeacherView(config, assignment) });
  }));

  r.get("/sessions/:id/assignments", teacherOnly, asyncRoute(async (req, res) => {
    const sessionId = req.params.id;
    if (!safeId.safeParse(sessionId).success)
      return fail(res, 400, "VALIDATION_ERROR", "ID buổi học không hợp lệ");
    const actor = res.locals.actor as TeacherActor;
    const session = await db.session.findUnique({
      where: { id: sessionId },
      select: { teacherId: true, teacherIdRef: { select: { workspaceId: true } } },
    });
    if (!session) return fail(res, 404, "NOT_FOUND", "Không tìm thấy buổi học");
    if (session.teacherId !== actor.id || session.teacherIdRef.workspaceId !== actor.workspaceId)
      return fail(res, 403, "PERMISSION_DENIED", "Không có quyền xem bài giao");

    const assignments = await db.assignmentIntake.findMany({
      where: { sessionId, student: { teacherId: actor.id } },
      include: assignmentInclude,
      orderBy: { createdAt: "desc" },
    });
    const work = await assignmentWork(assignments, actor.id);
    return res.json({ assignments: assignments.map((item, index) => teacherView(config, item, work[index])) });
  }));

  r.post("/sessions/:id/assignments", teacherOnly, asyncRoute(async (req, res) => {
    const parsed = assignmentInput.safeParse(req.body);
    const sessionId = req.params.id;
    if (!safeId.safeParse(sessionId).success || !parsed.success)
      return fail(res, 400, "VALIDATION_ERROR", "Thông tin bài giao không hợp lệ");
    const { studentId, title, closesAt } = parsed.data;
    const actor = res.locals.actor as TeacherActor;
    const session = await db.session.findUnique({
      where: { id: sessionId },
      select: { teacherId: true },
    });
    if (!session) return fail(res, 404, "NOT_FOUND", "Không tìm thấy buổi học");
    if (session.teacherId !== actor.id)
      return fail(res, 403, "PERMISSION_DENIED", "Không có quyền giao bài trong buổi này");

    const result = await createOnce(req, res, `/sessions/${sessionId}/assignments`, async (tx) => {
      await lockSession(tx, sessionId);
      const roomMember = await tx.roomMember.findFirst({
        where: { sessionId, studentId, studentIdRef: { teacherId: actor.id, status: "active" } },
        select: { id: true },
      });
      if (!roomMember)
        throw new SessionConflict("PERMISSION_DENIED", "Học sinh không thuộc buổi học hoặc đã lưu trữ");
      const now = Date.now();
      const closes = closesAt ? new Date(closesAt) : new Date(now + 7 * dayMs);
      if (closes.getTime() <= now || closes.getTime() > now + 30 * dayMs)
        throw new SessionConflict("VALIDATION_ERROR", "Hạn nộp phải nằm trong 30 ngày tới");
      const assignment = await tx.assignmentIntake.create({
        data: { sessionId, studentId, title, roomMemberId: roomMember.id, closesAt: closes },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id, actorRole: "teacher", workspaceId: actor.workspaceId,
          action: "assignment.created", targetType: "assignment", targetId: assignment.id,
          sessionId, requestId: res.locals.requestId, metadata: {},
        },
      });
      return assignment.id;
    });
    if (!result) return;
    const assignment = await db.assignmentIntake.findUniqueOrThrow({
      where: { id: result.resourceId },
      include: assignmentInclude,
    });
    return res.status(201).json({ assignment: await currentTeacherView(config, assignment) });
  }));

  r.post("/assignments/:id/close", teacherOnly, asyncRoute(async (req, res) => {
    const actor = res.locals.actor as TeacherActor;
    const assignment = await findOwnedAssignment(req.params.id, actor, res);
    if (!assignment) return;
    const current = await db.$transaction(async (tx) => {
      await lockSession(tx, assignment.sessionId);
      const closed = await tx.assignmentIntake.updateMany({
        where: { id: assignment.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (closed.count) {
        await tx.auditLog.create({
          data: {
            actorId: actor.id, actorRole: "teacher", workspaceId: actor.workspaceId,
            action: "assignment.closed", targetType: "assignment", targetId: assignment.id,
            sessionId: assignment.sessionId, requestId: res.locals.requestId, metadata: {},
          },
        });
      }
      return tx.assignmentIntake.findUniqueOrThrow({
        where: { id: assignment.id },
        include: assignmentInclude,
      });
    });
    return res.json({ assignment: await currentTeacherView(config, current) });
  }));

  r.post("/assignment-intake/preview", asyncRoute(async (req, res) => {
    const parsed = z.strictObject({ token: tokenSchema }).safeParse(req.body);
    if (!parsed.success) return fail(res, 401, "INVITE_INVALID", invalidLink);
    const assignment = await findPublicAssignment(config, parsed.data.token);
    if (!assignment) return fail(res, 401, "INVITE_INVALID", invalidLink);
    return res.json({
      title: assignment.title,
      closesAt: assignment.closesAt,
      receipt: assignmentReceipt(assignment),
    });
  }));

  r.post("/assignment-intake/upload-intent", asyncRoute(async (req, res) => {
    const parsed = uploadInput.safeParse(req.body);
    if (!parsed.success)
      return fail(res, 400, "VALIDATION_ERROR", "Tệp bài nộp không hợp lệ hoặc vượt 10 MiB");
    const { token, ...file } = parsed.data;
    const assignment = await findPublicAssignment(config, token);
    if (!assignment) return fail(res, 401, "INVITE_INVALID", invalidLink);

    const { publicClient, bucket } = storage();
    const intent = await db.$transaction(async (tx) => {
      await lockSession(tx, assignment.sessionId);
      const current = await tx.assignmentIntake.findUnique({
        where: { id: assignment.id },
        include: assignmentInclude,
      });
      if (!current || !linkIsActive(current)) return null;
      if (current.submissionId) throw new SessionConflict("VERSION_CONFLICT", alreadySubmitted);
      const active = {
        assignmentId: current.id,
        purpose: uploadPurpose,
        expiresAt: { gt: new Date() },
        usedAt: null,
      };
      const existing = await tx.uploadIntent.findFirst({ where: { ...active, ...file } });
      if (existing) return existing;
      if (await tx.uploadIntent.count({ where: active }) >= 5)
        throw new SessionConflict("VERSION_CONFLICT", "Có nhiều tệp đang chờ. Em thử lại sau ít phút.");
      return tx.uploadIntent.create({
        data: {
          ...file,
          purpose: uploadPurpose,
          assignmentId: current.id,
          teacherId: current.session.teacherId,
          sessionId: current.sessionId,
          studentId: current.studentId,
          storageKey: `${current.session.teacherId}/assignment-staged/${randomUUID()}`,
          expiresAt: new Date(Math.min(current.closesAt.getTime(), Date.now() + uploadSeconds * 1000)),
        },
      });
    });
    if (!intent) return fail(res, 401, "INVITE_INVALID", invalidLink);
    const remaining = Math.floor((intent.expiresAt.getTime() - Date.now()) / 1000);
    if (remaining < 1)
      return fail(res, 409, "VERSION_CONFLICT", "Yêu cầu tải bài đã hết hạn. Em thử lại.");
    return res.status(201).json({
      uploadId: intent.id,
      uploadUrl: await publicClient.presignedPutObject(bucket, intent.storageKey, remaining),
      expiresAt: intent.expiresAt,
    });
  }));

  r.post("/assignment-intake/submit", asyncRoute(async (req, res) => {
    const parsed = submissionInput.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "VALIDATION_ERROR", "Dữ liệu bài nộp không hợp lệ");
    const { token, uploadId } = parsed.data;
    const assignment = await findPublicAssignment(config, token);
    if (!assignment) return fail(res, 401, "INVITE_INVALID", invalidLink);
    if (assignment.submittedUploadId === uploadId)
      return res.json({ receipt: assignmentReceipt(assignment) });
    if (assignment.submissionId) return fail(res, 409, "VERSION_CONFLICT", alreadySubmitted);

    const intent = await db.uploadIntent.findFirst({
      where: { id: uploadId, assignmentId: assignment.id, purpose: uploadPurpose },
    });
    if (!intent) return fail(res, 404, "NOT_FOUND", "Không tìm thấy tệp cho bài giao này");
    if (intent.usedAt) {
      const latest = await findPublicAssignment(config, token);
      if (!latest) return fail(res, 401, "INVITE_INVALID", invalidLink);
      if (latest.submittedUploadId === uploadId)
        return res.json({ receipt: assignmentReceipt(latest) });
    }
    if (intent.usedAt || intent.expiresAt <= new Date())
      return fail(res, 409, "VERSION_CONFLICT", "Yêu cầu tải bài đã hết hạn. Em thử lại.");

    // Only a server-owned copy may be linked to the submission. The signed PUT
    // can still replace the staged object until its request expires.
    const { client, bucket } = storage();
    const finalKey = `${assignment.session.teacherId}/assignment-verified/${randomUUID()}`;
    let committed = false;
    try {
      const staged = await client.statObject(bucket, intent.storageKey).catch(() => null);
      if (!staged) return fail(res, 409, "VERSION_CONFLICT", "Tệp bài nộp chưa được tải lên");
      if (staged.size !== intent.sizeBytes || staged.size > MAX_UPLOAD_BYTES)
        return fail(res, 400, "UPLOAD_FAILED", "Tệp bài nộp sai kích thước");
      try {
        await client.copyObject(
          new CopySourceOptions({ Bucket: bucket, Object: intent.storageKey, MatchETag: staged.etag }),
          new CopyDestinationOptions({
            Bucket: bucket, Object: finalKey, MetadataDirective: "REPLACE",
            Headers: { "Content-Type": intent.mimeType },
          }),
        );
      } catch {
        return fail(res, 409, "VERSION_CONFLICT", "Chưa xác nhận được tệp. Em thử lại.");
      }
      if (!await matchesUpload(client, bucket, finalKey, intent))
        return fail(res, 400, "UPLOAD_FAILED", "Nội dung tệp không khớp định dạng hoặc mã kiểm tra");

      const result = await db.$transaction(async (tx) => {
        await lockSession(tx, assignment.sessionId);
        const current = await tx.assignmentIntake.findUnique({
          where: { id: assignment.id },
          include: assignmentInclude,
        });
        if (!current || !linkIsActive(current)) return null;
        if (current.submittedUploadId === uploadId)
          return { receipt: assignmentReceipt(current), created: false };
        if (current.submissionId) throw new SessionConflict("VERSION_CONFLICT", alreadySubmitted);

        const claimed = await tx.uploadIntent.updateMany({
          where: {
            id: uploadId, assignmentId: current.id, purpose: uploadPurpose,
            usedAt: null, expiresAt: { gt: new Date() },
          },
          data: { usedAt: new Date() },
        });
        if (!claimed.count)
          throw new SessionConflict("VERSION_CONFLICT", "Yêu cầu tải bài đã hết hạn. Em thử lại.");
        const submission = await tx.submission.create({
          data: {
            sessionId: current.sessionId, studentId: current.studentId, title: current.title,
            answer: "", storageKey: finalKey, fileName: intent.fileName,
            mimeType: intent.mimeType, sizeBytes: intent.sizeBytes,
          },
        });
        await tx.assignmentIntake.update({
          where: { id: current.id },
          data: { submissionId: submission.id, submittedUploadId: uploadId },
        });
        await appendOutboxEvent(tx, {
          sessionId: current.sessionId, type: "submission.created", label: "Đã nhận bài qua link nộp",
          actorId: current.studentId, visibility: { scope: "teacher" }, resourceId: submission.id,
          version: submission.version,
        });
        await tx.auditLog.create({
          data: {
            actorId: current.studentId, actorRole: "student",
            workspaceId: current.session.teacherIdRef.workspaceId,
            action: "assignment.submitted", targetType: "submission", targetId: submission.id,
            sessionId: current.sessionId, requestId: res.locals.requestId, metadata: {},
          },
        });
        return { receipt: { submittedAt: submission.createdAt }, created: true };
      });
      if (!result) return fail(res, 401, "INVITE_INVALID", invalidLink);
      committed = result.created;
      // Let the upload sweeper remove staging after the signed URL expires.
      // A simultaneous retry may still be reading it before detecting the receipt.
      if (committed) triggerOutboxPublish(assignment.sessionId);
      return res.status(result.created ? 201 : 200).json({ receipt: result.receipt });
    } finally {
      if (!committed) await client.removeObject(bucket, finalKey).catch(() => {});
    }
  }));

  r.post("/assignments/:id/review", teacherOnly, asyncRoute(async (req, res) => {
    const parsed = AssignmentReviewInput.safeParse(req.body);
    if (!parsed.success)
      return fail(res, 400, "VALIDATION_ERROR", "Cần nhận định và phiên bản bài nộp đã xem");
    const { text, submissionVersion, claimRevision } = parsed.data;
    const actor = res.locals.actor as TeacherActor;
    const assignment = await findOwnedAssignment(req.params.id, actor, res);
    if (!assignment) return;

    const result = await createOnce(req, res, `/assignments/${assignment.id}/review`, async (tx) => {
      const session = await lockSession(tx, assignment.sessionId);
      const current = await tx.assignmentIntake.findUniqueOrThrow({
        where: { id: assignment.id },
        include: assignmentInclude,
      });
      if (session.teacherId !== actor.id || current.session.teacherIdRef.workspaceId !== actor.workspaceId ||
        current.student.teacherId !== actor.id)
        throw new SessionConflict("PERMISSION_DENIED", "Không có quyền duyệt bài giao");
      const submission = inAssignmentScope(current, current.submission);
      if (!hasAssignedMember(current) || !submission)
        throw new SessionConflict("VERSION_CONFLICT", "Bài nộp chưa có hoặc không còn thuộc học sinh được giao");
      const previousClaim = inAssignmentScope(current, current.claim);
      if ((current.claimId && !previousClaim) || submission.version !== submissionVersion ||
        (previousClaim?.revision ?? undefined) !== claimRevision)
        throw new SessionConflict(
          "VERSION_CONFLICT", "Bài nộp hoặc nhận định đã thay đổi. Hãy xem lại tệp gốc.",
          { submissionVersion: submission.version, claimRevision: previousClaim?.revision ?? null },
          submission.version,
        );
      const [work] = await assignmentWork([current], actor.id, tx);
      if (work.state === "reviewed")
        throw new SessionConflict("VERSION_CONFLICT", "Bài này đã có nhận định được lưu trong hồ sơ");
      const support = parsed.data.support ?? submission.support ?? "ChuaRo";

      const updated = await tx.submission.update({
        where: { id: submission.id },
        data: {
          finalFeedback: text, support, status: "reviewed", version: { increment: 1 },
        },
      });
      const observations = await tx.evidence.findMany({
        where: {
          sessionId: current.sessionId, studentId: current.studentId,
          sourceType: "submission", status: "active",
          OR: [{ submissionId: updated.id }, { sourceType: "submission", sourceId: updated.id }],
        },
        orderBy: { createdAt: "asc" },
      });
      const revised = await reviseSourceEvidence(tx, {
        rows: observations, sessionId: current.sessionId, sessionStatus: session.status,
        actorId: actor.id, workspaceId: actor.workspaceId, requestId: res.locals.requestId,
        detail: text, support, sourceVersion: updated.version, approvingClaimId: previousClaim?.id,
      });
      const evidence = revised ?? await tx.evidence.create({
        data: {
          sessionId: current.sessionId, studentId: current.studentId, activityId: updated.activityId,
          kind: "BaiLam", title: `Bài nộp: ${current.title}`, detail: text, support,
          sourceType: "submission", sourceId: updated.id, submissionId: updated.id,
          sourceVersion: updated.version, isObservation: true, isAuto: true, createdBy: actor.id,
        },
      });
      const approval = ApprovalContext.safeParse({
        teacherId: actor.id, sessionId: current.sessionId, studentId: current.studentId,
        evidenceIds: [evidence.id],
        evidence: [{
          id: evidence.id, teacherId: actor.id, sessionId: evidence.sessionId, studentId: evidence.studentId,
          kind: evidence.kind, status: evidence.status, isObservation: evidence.isObservation,
          version: evidence.version, currentEvidenceVersion: evidence.version,
          source: { type: evidence.sourceType, id: evidence.sourceId ?? evidence.submissionId, version: evidence.sourceVersion },
          currentSourceVersion: updated.version,
        }],
      });
      if (!approval.success)
        throw new SessionConflict("VERSION_CONFLICT", "Minh chứng bài nộp không còn hợp lệ");

      const approved = {
        text, evidenceIds: approval.data.evidenceIds, status: "approved" as const,
        reviewedBy: actor.id, reviewedAt: new Date(),
      };
      if (previousClaim) await saveClaimRevision(tx, previousClaim, actor.id, "assignment_reapproved");
      const claim = previousClaim
        ? await tx.claim.update({
            where: { id: previousClaim.id },
            data: { ...approved, staleReason: null, revision: { increment: 1 } },
          })
        : await tx.claim.create({
            data: { ...approved, sessionId: current.sessionId, studentId: current.studentId, kind: "review" },
          });
      if (!previousClaim)
        await tx.assignmentIntake.update({ where: { id: current.id }, data: { claimId: claim.id } });
      await saveClaimRevision(
        tx, claim, actor.id, previousClaim ? "assignment_reapproved" : "assignment_approved", approved.reviewedAt,
      );
      await appendOutboxEvent(tx, {
        sessionId: current.sessionId, type: "claim.reviewed", label: "Đã lưu nhận định từ bài nộp",
        actorId: actor.id, visibility: { scope: "teacher" }, sourceId: evidence.id,
        resourceId: claim.id, version: claim.revision,
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id, actorRole: "teacher", workspaceId: actor.workspaceId,
          action: "claim.reviewed", targetType: "claim", targetId: claim.id,
          sessionId: current.sessionId, requestId: res.locals.requestId,
          metadata: { previousStatus: previousClaim?.status ?? null, nextStatus: "approved", revision: claim.revision },
        },
      });
      return { resourceId: claim.id, version: claim.revision };
    });
    if (!result) return;
    if (!result.replay) triggerOutboxPublish(assignment.sessionId);
    const current = await db.assignmentIntake.findUniqueOrThrow({
      where: { id: assignment.id }, include: assignmentInclude,
    });
    let claim = current.claim;
    if (claim && result.version && claim.revision !== result.version) {
      const saved = await db.claimRevision.findUniqueOrThrow({
        where: { claimId_revision: { claimId: result.resourceId, revision: result.version } },
      });
      claim = {
        ...claim, text: saved.text, evidenceIds: saved.evidenceIds,
        status: saved.status, revision: saved.revision, reviewedAt: saved.createdAt,
      };
    }
    return res.json({ assignment: await currentTeacherView(config, current), claim });
  }));

  return r;
}
