import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { ClaimRef } from "../contracts/domain.js";
import { db, type TeacherActor } from "./context.js";
import { filterEligibleApprovedClaims } from "./eligibleClaims.js";
import { lockSession, SessionConflict } from "./sessionLock.js";

const safeId = z.uuid();
export const planClaimRefs = z.array(ClaimRef.extend({ claimId: safeId }));
export type PlanClaimRef = z.infer<typeof ClaimRef>;
type PlanClaim = { id: string; studentId: string; revision: number; evidenceIds: string[] };
type PlanSession = {
  Activity_sessionId_items: { id: string; sourceClaimRefs: Prisma.JsonValue; sourceEvidenceIds: string[] }[];
  RoomMember_sessionId_items: { studentId: string }[];
};

export function hasCurrentPlanSources(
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

/** Lock the plan and the sessions its claims come from, in a stable order. */
export async function lockPlanSources(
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

/** IDs of activities whose selected claims or evidence are no longer current. */
export async function staleActivityIds(
  sessions: PlanSession[],
  teacherId: string,
  client: Prisma.TransactionClient = db,
) {
  const activities = sessions.flatMap((session) => session.Activity_sessionId_items);
  const claimIds = activities.flatMap((activity) => {
    const result = planClaimRefs.safeParse(activity.sourceClaimRefs);
    return result.success ? result.data.map((ref) => ref.claimId) : [];
  });
  const evidenceIds = activities.flatMap((activity) =>
    activity.sourceEvidenceIds.filter((id) => safeId.safeParse(id).success),
  );
  const claims = claimIds.length ? await client.claim.findMany({
    where: { id: { in: claimIds }, sessionIdRef: { teacherId } },
    select: { id: true, status: true, revision: true, studentId: true, sessionId: true, evidenceIds: true },
  }) : [];
  const evidence = evidenceIds.length ? await client.evidence.findMany({
    where: { id: { in: evidenceIds }, sessionIdRef: { teacherId }, status: "active" },
    select: { id: true },
  }) : [];
  const eligible = await filterEligibleApprovedClaims(claims, teacherId, client);
  const activeEvidence = new Set(evidence.map(({ id }) => id));
  return new Set(sessions.flatMap((session) => {
    const studentIds = session.RoomMember_sessionId_items.map((member) => member.studentId);
    return session.Activity_sessionId_items.filter((activity) => {
      const refs = planClaimRefs.safeParse(activity.sourceClaimRefs);
      return !refs.success ||
        activity.sourceEvidenceIds.some((id) => !activeEvidence.has(id)) ||
        (refs.data.length > 0 && !hasCurrentPlanSources(
          refs.data, activity.sourceEvidenceIds, eligible, studentIds,
        ));
    }).map(({ id }) => id);
  }));
}

/** One audit row per activity is what counts as reusing an approved claim. */
export async function auditActivityCompletion(
  tx: Prisma.TransactionClient,
  input: { actor: TeacherActor; requestId: string; sessionId: string; studentId: string; activityId: string; refs: PlanClaimRef[] },
) {
  const completion = {
    workspaceId: input.actor.workspaceId,
    action: "activity.completed",
    targetType: "activity",
    targetId: input.activityId,
    sessionId: input.sessionId,
  };
  if (await tx.auditLog.findFirst({ where: completion, select: { id: true } })) return;
  await tx.auditLog.create({
    data: {
      ...completion,
      actorId: input.actor.id, actorRole: "teacher", requestId: input.requestId,
      metadata: { studentId: input.studentId, claimRefs: input.refs },
    },
  });
}

/**
 * Check activities newly marked done through a session patch. Teaching in the room
 * continues when a source is stale, but that activity is not counted as reuse.
 * Outside a live session the source must be handled first. Call the returned
 * function after the session update succeeds.
 */
export async function preparePatchedCompletions(
  tx: Prisma.TransactionClient,
  input: { actor: TeacherActor; requestId: string; sessionId: string; completedActivityIds?: string[] },
): Promise<() => Promise<void>> {
  if (!input.completedActivityIds) return async () => {};
  const planned = await tx.activity.findMany({
    where: { sessionId: input.sessionId, id: { in: input.completedActivityIds } },
    select: { sourceClaimRefs: true },
  });
  await lockPlanSources(tx, planned.flatMap((activity) => {
    const refs = planClaimRefs.safeParse(activity.sourceClaimRefs);
    return refs.success ? refs.data : [];
  }), input.actor, input.sessionId);
  const session = await tx.session.findUniqueOrThrow({
    where: { id: input.sessionId },
    include: { Activity_sessionId_items: true, RoomMember_sessionId_items: true },
  });
  const added = session.Activity_sessionId_items.filter(({ id }) =>
    input.completedActivityIds!.includes(id) && !session.completedActivityIds.includes(id));
  const members = session.RoomMember_sessionId_items;
  const stale = await staleActivityIds([{
    Activity_sessionId_items: added, RoomMember_sessionId_items: members,
  }], input.actor.id, tx);
  if (stale.size && session.status !== "live")
    throw new SessionConflict("VERSION_CONFLICT", "Nguồn của hoạt động đã thay đổi. Hãy xem lại nguồn trước khi đánh dấu.", {
      reason: "source_changed",
    }, session.version);
  const individual = !session.groupId && members.length === 1 && members[0].studentId === session.primaryStudentId;
  return async () => {
    if (!individual) return;
    for (const activity of added) {
      if (stale.has(activity.id)) continue;
      await auditActivityCompletion(tx, {
        actor: input.actor, requestId: input.requestId, sessionId: session.id,
        studentId: session.primaryStudentId, activityId: activity.id,
        refs: planClaimRefs.parse(activity.sourceClaimRefs),
      });
    }
  };
}
