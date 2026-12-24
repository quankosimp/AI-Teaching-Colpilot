import type { AIRequest, Prisma } from "@prisma/client";
import type { Router } from "express";
import { z } from "zod";
import { AIPlanSources, AISessionSummaryInput } from "../../contracts/ai.js";
import { getAIAdapter, getCircuitStatus } from "../ai/index.js";
import { aiAllowed, lockAiConsent } from "../aiConsent.js";
import { asyncRoute, db, fail, type AppConfig, type TeacherActor } from "../context.js";
import { filterEligibleApprovedClaims } from "../eligibleClaims.js";
import { lockSession, SessionConflict } from "../sessionLock.js";

const approveInput = z.strictObject({
  studentId: z.uuid(),
  id: z.uuid(),
  action: z.literal("approve"),
});
const closed = (status: string) => status === "ended" || status === "reviewed";
const summaryView = (item: AIRequest) => ({
  id: item.id,
  sessionId: item.sessionId,
  studentId: item.studentId,
  summary: item.responseText,
  status: item.status === "used" ? "approved" : "draft",
  provider: item.provider,
  model: item.model,
});

async function currentClaims(
  teacherId: string,
  ids: string[],
  client: Prisma.TransactionClient = db,
) {
  const claims = await client.claim.findMany({
    where: { id: { in: ids }, sessionIdRef: { teacherId }, status: "approved" },
  });
  return new Map((await filterEligibleApprovedClaims(claims, teacherId, client)).map((claim) => [claim.id, claim]));
}

function hasCurrentSources(
  scope: { studentId: string; sessionId: string },
  rawRefs: unknown,
  claims: Awaited<ReturnType<typeof currentClaims>>,
) {
  const sources = AIPlanSources.safeParse(rawRefs);
  return sources.success && sources.data.every(({ claimId, revision, evidenceIds }) => {
    const claim = claims.get(claimId);
    return claim && claim.studentId === scope.studentId && claim.sessionId === scope.sessionId &&
      claim.revision === revision && evidenceIds.length === claim.evidenceIds.length &&
      evidenceIds.every((id) => claim.evidenceIds.includes(id));
  });
}

async function writeAudit(
  tx: Prisma.TransactionClient,
  actor: TeacherActor,
  item: AIRequest,
  requestId: string,
  action: string,
) {
  await tx.auditLog.create({
    data: {
      workspaceId: actor.workspaceId, actorId: actor.id, actorRole: "teacher",
      action, targetType: "ai_request", targetId: item.id, sessionId: item.sessionId,
      requestId, metadata: { studentId: item.studentId, provider: item.provider },
    },
  });
}

/** All routes are mounted after the teacher guard in the AI router. */
export function registerStudentSummaries(r: Router, config: AppConfig) {
  r.get("/students/:id/ai/summaries", asyncRoute(async (req, res) => {
    if (!z.uuid().safeParse(req.params.id).success)
      return fail(res, 400, "VALIDATION_ERROR", "ID học sinh không hợp lệ");
    const actor: TeacherActor = res.locals.actor;
    const student = await db.student.findFirst({ where: { id: req.params.id, teacherId: actor.id } });
    if (!student) return fail(res, 404, "NOT_FOUND", "Không tìm thấy học sinh");
    if (!aiAllowed(student) || !student.aiConsentAt) return res.json({ summaries: [] });
    const summaries = await db.aIRequest.findMany({
      where: {
        studentId: student.id,
        kind: "session_summary",
        status: { in: ["ready", "used"] },
        createdAt: { gte: student.aiConsentAt },
        sessionIdRef: {
          teacherId: actor.id,
          status: { in: ["ended", "reviewed"] },
          RoomMember_sessionId_items: { some: { studentId: student.id } },
        },
      },
      distinct: ["sessionId"],
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    const ids = summaries.flatMap((item) => {
      const refs = AIPlanSources.safeParse(item.sourceClaimRefs);
      return refs.success ? refs.data.map((ref) => ref.claimId) : [];
    });
    const claims = await currentClaims(actor.id, ids);
    return res.json({ summaries: summaries.filter((item) => hasCurrentSources(item, item.sourceClaimRefs, claims)).map(summaryView) });
  }));

  r.post("/sessions/:id/ai/summary", asyncRoute(async (req, res) => {
    const parsed = AISessionSummaryInput.safeParse(req.body);
    if (!z.uuid().safeParse(req.params.id).success || !parsed.success)
      return fail(res, 400, "VALIDATION_ERROR", "Cần chọn đúng buổi học và học sinh");
    const actor: TeacherActor = res.locals.actor;
    const { studentId, prompt } = parsed.data;
    const session = await db.session.findFirst({ where: { id: req.params.id, teacherId: actor.id } });
    if (!session) return fail(res, 404, "NOT_FOUND", "Không tìm thấy buổi học");
    if (!closed(session.status)) return fail(res, 409, "SESSION_STATE_INVALID", "Chỉ tổng kết buổi đã kết thúc");
    const memberKey = { sessionId: session.id, studentId };
    const member = await db.roomMember.findUnique({
      where: { sessionId_studentId: memberKey }, include: { studentIdRef: true },
    });
    if (!member || member.studentIdRef.teacherId !== actor.id || !aiAllowed(member.studentIdRef))
      return fail(res, 403, "PERMISSION_DENIED", "Học sinh chưa được phép sử dụng AI trong buổi này");

    const adapter = getAIAdapter();
    if (!adapter || getCircuitStatus().circuitOpen ||
      ((config.mode === "production" || config.mode === "staging") && adapter.getCircuitStatus().provider === "mock"))
      return fail(res, 503, "AI_UNAVAILABLE", "Dịch vụ AI tạm không khả dụng");

    const candidates = await db.claim.findMany({
      where: { ...memberKey, status: "approved" },
      orderBy: { createdAt: "asc" }, take: 20,
    });
    const claims = await filterEligibleApprovedClaims(candidates, actor.id);
    if (!claims.length) return fail(res, 400, "VALIDATION_ERROR", "Cần nhận định đã duyệt có minh chứng hợp lệ");
    const refs = claims.map(({ id, revision, evidenceIds }) => ({ claimId: id, revision, evidenceIds }));
    const names = await db.student.findMany({ where: { teacherId: actor.id }, select: { name: true } });
    const student = member.studentIdRef;
    let aiResult;
    try {
      aiResult = await adapter.generateSessionSummary({
        session: { title: session.title, date: session.date },
        student: { subject: student.subject, grade: student.grade, goal: student.goal },
        approvedClaims: claims.map((claim) => claim.text),
        prompt,
        studentNames: names.map(({ name }) => name.trim()).filter((name) => name.length > 1),
      });
    } catch {
      return fail(res, 503, "AI_UNAVAILABLE", "Chưa thể tạo tổng kết. Gia sư vẫn có thể duyệt nhận định thủ công.");
    }
    const summary = aiResult.summary.trim().slice(0, 8000);
    if (!summary) return fail(res, 503, "AI_UNAVAILABLE", "AI chưa trả về nội dung tổng kết");

    const item = await db.$transaction(async (tx) => {
      const current = await lockSession(tx, session.id);
      if (!closed(current.status)) throw new SessionConflict("SESSION_STATE_INVALID", "Trạng thái buổi học đã thay đổi");
      if (!(await tx.roomMember.findUnique({ where: { sessionId_studentId: memberKey } })))
        throw new SessionConflict("PERMISSION_DENIED", "Học sinh không còn thuộc buổi học");
      await lockAiConsent(tx, studentId, student.aiConsentAt);
      const live = await currentClaims(actor.id, refs.map(({ claimId }) => claimId), tx);
      if (!hasCurrentSources(memberKey, refs, live))
        throw new SessionConflict("VERSION_CONFLICT", "Nhận định hoặc minh chứng đã thay đổi. Hãy tạo lại tổng kết.");
      const created = await tx.aIRequest.create({
        data: {
          ...memberKey, kind: "session_summary", status: "ready",
          prompt: aiResult.promptUsed, promptVersion: aiResult.promptVersion,
          responseText: summary, contextSummary: aiResult.contextSummary, sourceClaimRefs: refs,
          provider: aiResult.provider, model: aiResult.model, modelVersion: aiResult.modelVersion,
          actorId: actor.id,
        },
      });
      await writeAudit(tx, actor, created, res.locals.requestId, "ai.session_summary_generated");
      return created;
    });
    return res.status(201).json({ result: summaryView(item) });
  }));

  r.patch("/sessions/:id/ai/summary", asyncRoute(async (req, res) => {
    const parsed = approveInput.safeParse(req.body);
    if (!z.uuid().safeParse(req.params.id).success || !parsed.success)
      return fail(res, 400, "VALIDATION_ERROR", "Yêu cầu duyệt tổng kết không hợp lệ");
    const actor: TeacherActor = res.locals.actor;
    const session = await db.session.findFirst({ where: { id: req.params.id, teacherId: actor.id } });
    if (!session) return fail(res, 404, "NOT_FOUND", "Không tìm thấy buổi học");
    const { studentId, id } = parsed.data;
    const memberKey = { sessionId: session.id, studentId };
    const item = await db.$transaction(async (tx) => {
      const current = await lockSession(tx, session.id);
      if (!closed(current.status)) throw new SessionConflict("SESSION_STATE_INVALID", "Buổi học chưa kết thúc");
      if (!(await tx.roomMember.findUnique({ where: { sessionId_studentId: memberKey } })))
        throw new SessionConflict("PERMISSION_DENIED", "Học sinh không thuộc buổi học");
      const grant = await lockAiConsent(tx, studentId);
      const draft = await tx.aIRequest.findFirst({
        where: { ...memberKey, kind: "session_summary", status: { in: ["ready", "used"] } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      if (!draft || draft.id !== id || (grant.aiConsentAt && draft.createdAt < grant.aiConsentAt))
        throw new SessionConflict("VERSION_CONFLICT", "Bản nháp đã thay đổi hoặc không còn hiệu lực");
      const refs = AIPlanSources.safeParse(draft.sourceClaimRefs);
      const claims = await currentClaims(actor.id, refs.success ? refs.data.map(({ claimId }) => claimId) : [], tx);
      if (!hasCurrentSources(memberKey, draft.sourceClaimRefs, claims))
        throw new SessionConflict("VERSION_CONFLICT", "Nhận định hoặc minh chứng đã thay đổi. Hãy tạo lại tổng kết.");
      if (draft.status === "used") return draft;
      const updated = await tx.aIRequest.update({ where: { id }, data: { status: "used" } });
      await writeAudit(tx, actor, updated, res.locals.requestId, "ai.session_summary_approved");
      return updated;
    });
    return res.json({ result: summaryView(item) });
  }));
}
