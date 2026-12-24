import type { TeachingRequestMode } from "../../contracts/ai.js";

export type { TeachingRequestMode };

export interface TeachingRequestInput {
  mode: TeachingRequestMode;
  prompt: string;
  student: {
    id: string;
    subject?: string;
    grade?: string;
    goal?: string;
  };
  activity: {
    id: string;
    title: string;
    description?: string;
    type?: string;
  };
  priorApprovedClaims?: string[];
  studentNames?: string[];
}

export interface TeachingSuggestionResult {
  text: string;
  provider: "openai" | "gemini" | "mock";
  model: string;
  modelVersion: string;
  contextSummary: string;
  promptUsed: string;
  promptVersion: string;
}

export interface ObservationEvidenceItem {
  id: string;
  studentId: string;
  title: string;
  detail: string;
  support: string;
  kind: string;
  sourceType: string;
  sourceVersion: number | null;
}

export interface ClaimDraftRequestInput {
  student: {
    id: string;
    subject?: string;
    grade?: string;
    goal?: string;
  };
  observations: ObservationEvidenceItem[];
  extraPrompt?: string;
  studentNames?: string[];
}

export interface ClaimDraftCandidate {
  text: string;
  evidenceIds: string[];
  reasoning?: string;
  /** review = cần ôn lại, good = làm tốt. Không có thì gia sư tự chọn. */
  kind?: "review" | "good";
}

export interface ClaimDraftResult {
  claims: ClaimDraftCandidate[];
  summary: string;
  provider: "openai" | "gemini" | "mock";
  model: string;
  modelVersion: string;
  contextSummary: string;
  promptUsed: string;
  promptVersion: string;
}

export interface PlanSuggestionInput {
  studentId: string;
  subject?: string;
  grade?: string;
  goal?: string;
  eligibleClaims: string[];
  studentNames?: string[];
}

export interface PlanSuggestionResult {
  text: string;
  provider: "openai" | "gemini" | "mock";
  model: string;
  modelVersion: string;
  contextSummary: string;
  promptUsed: string;
  promptVersion: string;
}

/** Input for generating exam/exercise/lesson_plan from material metadata. */
export interface LessonContentInput {
  material: {
    title: string;
    subject: string;
    grade: string;
    level: string;
    topic: string;
  };
  kind: "exam" | "exercise" | "lesson_plan";
  sessionGoal?: string;
  studentProfile?: { subject?: string; grade?: string; goal?: string };
  prompt?: string;
  studentNames?: string[];
}

export interface LessonContentResult {
  text: string;
  provider: "openai" | "gemini" | "mock";
  model: string;
  modelVersion: string;
  contextSummary: string;
  promptUsed: string;
  promptVersion: string;
}

/** Input for generating a short recap of a finished teaching session. */
export interface SessionSummaryInput {
  session: {
    title: string;
    goal?: string;
    date?: string;
  };
  student: { subject?: string; grade?: string; goal?: string };
  /** Approved claim texts recorded for this student in this session. */
  approvedClaims: string[];
  prompt?: string;
  studentNames?: string[];
}

export interface SessionSummaryResult {
  summary: string;
  provider: "openai" | "gemini" | "mock";
  model: string;
  modelVersion: string;
  contextSummary: string;
  promptUsed: string;
  promptVersion: string;
}

export interface CircuitStatus {
  enabled: boolean;
  configured: boolean;
  provider: "openai" | "gemini" | "mock";
  model: string;
  circuitOpen: boolean;
  consecutiveFailures: number;
}

export interface AIAdapter {
  generateTeachingSuggestion(input: TeachingRequestInput): Promise<TeachingSuggestionResult>;
  generateClaimDrafts(input: ClaimDraftRequestInput): Promise<ClaimDraftResult>;
  generatePlanSuggestion(input: PlanSuggestionInput): Promise<PlanSuggestionResult>;
  generateLessonContent(input: LessonContentInput): Promise<LessonContentResult>;
  generateSessionSummary(input: SessionSummaryInput): Promise<SessionSummaryResult>;
  getCircuitStatus(): CircuitStatus;
  recordSuccess(): void;
  recordFailure(): void;
}
