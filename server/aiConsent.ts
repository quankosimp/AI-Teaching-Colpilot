import type { Prisma } from "@prisma/client";
import { SessionConflict } from "./sessionLock.js";

export const AI_CONSENT_POLICY = "learning-assistance-v1";

/** Trường đồng ý dùng AI ở mức học sinh (gia sư ghi nhận một lần, có thể thu hồi). */
export type StudentAiConsent = { aiConsentAt: Date | null; aiConsentRevokedAt: Date | null } | null | undefined;

/** Joining a classroom indicates participation only. AI requires a separate grant. */
export function aiAllowed(student: StudentAiConsent): boolean {
  return aiConsentState(student) === "granted";
}

export function aiConsentState(student: StudentAiConsent): "granted" | "revoked" | "unset" {
  if (student?.aiConsentRevokedAt && (!student.aiConsentAt || student.aiConsentRevokedAt >= student.aiConsentAt)) return "revoked";
  if (student?.aiConsentAt) return "granted";
  return "unset";
}

/** Serialize writing an AI result with any concurrent withdrawal of consent. */
export async function lockAiConsent(
  tx: Prisma.TransactionClient,
  studentId: string,
  originalGrant?: Date | null,
) {
  const [student] = await tx.$queryRaw<Exclude<StudentAiConsent, null | undefined>[]>`
    SELECT "aiConsentAt", "aiConsentRevokedAt" FROM "Student"
    WHERE id = ${studentId}::uuid FOR SHARE
  `;
  if (!aiAllowed(student) ||
    (originalGrant !== undefined && originalGrant?.getTime() !== student?.aiConsentAt?.getTime())) {
    throw new SessionConflict("PERMISSION_DENIED", "Quyền sử dụng AI của học sinh đã thay đổi hoặc chưa được ghi nhận");
  }
  return student;
}
