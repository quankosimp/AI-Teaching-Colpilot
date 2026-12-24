import type { AssignmentWorkItem } from "../../contracts/api";

type AssignmentState = AssignmentWorkItem["state"];
export type AssignmentStatus = Pick<AssignmentWorkItem, "state" | "reason">;

export type Assignment = AssignmentStatus & {
  id: string;
  sessionId: string;
  studentId: string;
  studentName: string;
  title: string;
  closesAt: string;
  revokedAt: string | null;
  link: string | null;
  claimId: string | null;
  claimRevision: number | null;
  submission: {
    id: string;
    version: number;
    fileName: string;
    mimeType: string;
    finalFeedback?: string | null;
  } | null;
};

export const assignmentStateLabel: Record<AssignmentState, string> = {
  waiting_submission: "Chờ nộp",
  needs_review: "Cần duyệt",
  reviewed: "Đã duyệt",
  closed_unsubmitted: "Đóng chưa nộp",
};

export const assignmentStateTone: Record<AssignmentState, string> = {
  waiting_submission: "neutral",
  needs_review: "amber",
  reviewed: "green",
  closed_unsubmitted: "neutral",
};

export function assignmentAction({ state, reason }: AssignmentStatus) {
  if (state === "reviewed") return "Xem bài đã duyệt";
  if (state === "needs_review") return reason === "source_changed" ? "Xem và duyệt lại" : "Xem bài và duyệt";
  return "Xem bài";
}
