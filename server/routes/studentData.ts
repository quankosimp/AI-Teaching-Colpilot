import { Prisma } from "@prisma/client";
import { Router, type RequestHandler } from "express";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { asyncRoute, audit, db, fail, requireTeacher, type AppConfig, type TeacherActor } from "../context.js";
import { filterEligibleApprovedClaims } from "../eligibleClaims.js";
import { createOnce } from "../idempotency.js";
import { storage } from "./materials.js";

const id = z.uuid().transform((value) => value.toLowerCase());
const exportInput = z.object({ requestRef: id }).strict();
const exportReceipt = z.object({
  requestRef: id,
  files: z.record(id, z.number().int().positive()),
});
const exportAction = "student.data_export_prepared";
const fileAccessWindowMs = 10 * 60_000;

function individualSession(studentId: string, teacherId: string): Prisma.SessionWhereInput {
  return {
    teacherId,
    primaryStudentId: studentId,
    RoomMember_sessionId_items: {
      none: { studentId: { not: studentId } },
    },
  };
}

async function exportStudentData(tx: Prisma.TransactionClient, actor: TeacherActor, studentId: string) {
  const profile = await tx.student.findFirst({
    where: { id: studentId, teacherId: actor.id, teacherIdRef: { workspaceId: actor.workspaceId } },
    select: {
      id: true, name: true, grade: true, subject: true, goal: true, status: true,
      strengths: true, gaps: true, createdAt: true, archivedAt: true,
      aiConsentAt: true, aiConsentRevokedAt: true,
    },
  });
  if (!profile) return null;

  const session = individualSession(studentId, actor.id);
  const [sessions, assignments, submissions, claims] = await Promise.all([
    tx.session.findMany({
      where: session,
      select: { id: true, title: true, date: true, time: true, status: true },
      orderBy: [{ date: "asc" }, { id: "asc" }],
    }),
    tx.assignmentIntake.findMany({
      where: { studentId, session },
      select: { id: true, sessionId: true, title: true, closesAt: true, revokedAt: true, submissionId: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    tx.submission.findMany({
      where: { studentId, sessionIdRef: session },
      select: {
        id: true, sessionId: true, title: true, answer: true, status: true, finalFeedback: true,
        score: true, version: true, createdAt: true, fileName: true, mimeType: true,
        sizeBytes: true, storageKey: true,
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    tx.claim.findMany({
      where: { studentId, sessionIdRef: session, status: "approved" },
      select: { id: true, sessionId: true, studentId: true, status: true, evidenceIds: true, text: true, reviewedAt: true },
      orderBy: [{ reviewedAt: "asc" }, { id: "asc" }],
    }),
  ]);
  const currentClaims = await filterEligibleApprovedClaims(claims, actor.id, tx);
  return {
    profile,
    sessions,
    assignments,
    submissions: submissions.map(({ storageKey, fileName, mimeType, sizeBytes, ...submission }) => ({
      ...submission,
      attachment: storageKey?.startsWith(`${actor.id}/`) ? { fileName, mimeType, sizeBytes } : null,
    })),
    approvedClaims: currentClaims.map(({ id: claimId, sessionId, text, reviewedAt }) => ({
      id: claimId, sessionId, text, reviewedAt,
    })),
  };
}

export function studentDataRouter(config: AppConfig) {
  const router = Router();
  const enabled = process.env.ENABLE_STUDENT_DATA_EXPORT === "true" && config.mode !== "production";
  const guard = requireTeacher(config);
  const requireExportEnabled: RequestHandler = (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!enabled) return fail(res, 404, "NOT_FOUND", "Xuất dữ liệu chưa khả dụng");
    next();
  };
  router.post("/students/:studentId/data-export", requireExportEnabled, guard, asyncRoute(async (req, res) => {
    const student = id.safeParse(req.params.studentId);
    const input = exportInput.safeParse(req.body);
    if (!student.success || !input.success)
      return fail(res, 400, "VALIDATION_ERROR", "Cần ID hồ sơ và mã yêu cầu hợp lệ");

    const actor: TeacherActor = res.locals.actor;
    const data = await db.$transaction(
      (tx) => exportStudentData(tx, actor, student.data),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    if (!data) return fail(res, 404, "NOT_FOUND", "Không tìm thấy hồ sơ");

    const { requestRef } = input.data;
    const result = await createOnce(req, res, `/students/${student.data}/data-export`, async (tx) => {
      const files = Object.fromEntries(data.submissions
        .filter((submission) => submission.attachment)
        .map((submission) => [submission.id, submission.version]));
      const row = await tx.auditLog.create({ data: {
        workspaceId: actor.workspaceId, actorId: actor.id, actorRole: "teacher",
        action: exportAction, targetType: "student", targetId: student.data,
        requestId: res.locals.requestId, metadata: { requestRef, files },
      } });
      return row.id;
    });
    if (!result) return;

    const prepared = await db.auditLog.findUniqueOrThrow({ where: { id: result.resourceId } });
    const manifest = exportReceipt.parse(prepared.metadata);
    const filesExpireAt = new Date(prepared.createdAt.getTime() + fileAccessWindowMs);
    const filesCurrent = filesExpireAt.getTime() > Date.now();

    res.set("Content-Disposition", 'attachment; filename="student-data.json"');
    return res.json({
      schemaVersion: 1, requestRef, exportId: prepared.id, filesExpireAt, ...data,
      submissions: data.submissions.map((item) => ({
        ...item,
        attachment: filesCurrent && manifest.files[item.id] === item.version ? item.attachment : null,
      })),
    });
  }));

  router.get("/students/:studentId/data-export/files/:submissionId", requireExportEnabled, guard, asyncRoute(async (req, res) => {
    const student = id.safeParse(req.params.studentId);
    const submission = id.safeParse(req.params.submissionId);
    const reference = id.safeParse(req.get("X-Data-Request-Ref"));
    const exportId = id.safeParse(req.get("X-Data-Export-Id"));
    if (!student.success || !submission.success || !reference.success || !exportId.success)
      return fail(res, 400, "VALIDATION_ERROR", "Cần ID hồ sơ, ID bài nộp, mã lần xuất và mã yêu cầu hợp lệ");

    const actor: TeacherActor = res.locals.actor;
    const prepared = await db.auditLog.findUnique({
      where: {
        id: exportId.data,
        workspaceId: actor.workspaceId, actorId: actor.id, actorRole: "teacher",
        action: exportAction, targetType: "student", targetId: student.data,
        createdAt: { gt: new Date(Date.now() - fileAccessWindowMs) },
      },
      select: { metadata: true },
    });
    const manifest = exportReceipt.safeParse(prepared?.metadata);
    if (!manifest.success || manifest.data.requestRef !== reference.data)
      return fail(res, 404, "NOT_FOUND", "Không tìm thấy yêu cầu xuất dữ liệu");
    const fileVersion = manifest.data.files[submission.data];
    if (!fileVersion) return fail(res, 404, "NOT_FOUND", "Không tìm thấy tệp bài nộp trong lần xuất này");

    const file = await db.submission.findFirst({
      where: {
        id: submission.data, studentId: student.data,
        studentIdRef: { teacherId: actor.id, teacherIdRef: { workspaceId: actor.workspaceId } },
        sessionIdRef: individualSession(student.data, actor.id),
        version: fileVersion,
      },
      select: { storageKey: true },
    });
    if (!file?.storageKey?.startsWith(`${actor.id}/`))
      return fail(res, 404, "NOT_FOUND", "Không tìm thấy tệp bài nộp");

    // Audit records an authorized access attempt, even if the storage stream fails.
    await audit(actor, "student.data_export_file_requested", "student", student.data,
      res.locals.requestId, undefined, { requestRef: reference.data, exportId: exportId.data, submissionId: submission.data });
    const { client, bucket } = storage();
    const stream = await client.getObject(bucket, file.storageKey).catch((error: { code?: string }) => {
      if (error.code === "NoSuchKey" || error.code === "NotFound") return null;
      throw error;
    });
    if (!stream) return fail(res, 404, "NOT_FOUND", "Không tìm thấy tệp bài nộp trong kho");

    res.set({
      "Content-Type": "application/octet-stream",
      "Content-Disposition": 'attachment; filename="student-submission"',
      "X-Content-Type-Options": "nosniff",
    });
    await pipeline(stream, res).catch((error) => {
      if (!res.destroyed) throw error;
    });
  }));

  return router;
}
