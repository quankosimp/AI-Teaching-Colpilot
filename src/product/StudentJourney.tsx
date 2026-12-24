import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileText,
  History,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { Status } from "./ui";
import { api, ApiError } from "./onlineApi";
import { NextIndividualSession } from "./NextIndividualSession";
import {
  lessonHeading,
  lessonToday,
  lessonWhen,
  type LessonClaim,
  type LessonSession,
} from "./lessonPlanning";

/** Minimal student shape the learning-path tab needs (compatible with OnlineApp's Student). */
export type JourneyStudent = {
  id: string;
  name: string;
  grade: string;
  subject: string;
  goal: string;
  strengths: string[];
  gaps: string[];
  status: "active" | "archived";
};

/** Sessions this student actually attended/was a member of, newest first. */
function studentSessions(sessions: LessonSession[], studentId: string) {
  return sessions
    .filter((s) =>
      s.RoomMember_sessionId_items.some((m) => m.studentId === studentId),
    )
    .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
}

const DONE_STATUSES = ["ended", "reviewed"];
type Recap = { id: string; sessionId: string; studentId: string; summary: string; status: "draft" | "approved" };

export function StudentJourney({
  student,
  sessions,
  students,
  studentHistory,
  onOpenSession,
  onOpenNext,
  onIndividualSessionCreated,
}: {
  student: JourneyStudent;
  sessions: LessonSession[];
  students: { id: string; name: string }[];
  studentHistory: LessonClaim[];
  onOpenSession: (id: string) => void;
  onOpenNext: () => void;
  onIndividualSessionCreated: (session: LessonSession) => void;
}) {
  const mine = useMemo(
    () => studentSessions(sessions, student.id),
    [sessions, student.id],
  );
  const doneCount = mine.filter((s) => DONE_STATUSES.includes(s.status)).length;
  const today = lessonToday();
  // A live session, shown separately (does not block composing the next session).
  const live = mine.find((s) => s.status === "live");
  // The earliest upcoming draft/scheduled session AI can draft content into.
  const composeTarget = useMemo(
    () =>
      mine
        .filter(
          (s) =>
            (s.status === "draft" || s.status === "scheduled") && s.date >= today,
        )
        .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))[0] ??
      null,
    [mine, today],
  );
  const canUseAI = (session: LessonSession) =>
    session.RoomMember_sessionId_items.find(member => member.studentId === student.id)?.aiConsent === "granted";

  const [busyId, setBusyId] = useState<string | null>(null);
  const [creatingIndividual, setCreatingIndividual] = useState(false);
  const [composing, setComposing] = useState(false);
  const [aiDraft, setAiDraft] = useState<{ sessionId: string; text: string } | null>(null);
  const [error, setError] = useState("");
  const [summaries, setSummaries] = useState<Record<string, Recap>>({});
  const [loadingSummaries, setLoadingSummaries] = useState(true);
  const [summaryError, setSummaryError] = useState("");
  const [summaryAttempt, setSummaryAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void api<{ summaries: Recap[] }>(`/students/${student.id}/ai/summaries`, { signal: controller.signal })
      .then(({ summaries: items }) => {
        if (controller.signal.aborted) return;
        setSummaries(Object.fromEntries(items.filter(item => item.studentId === student.id).map(item => [item.sessionId, item])));
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setSummaryError(cause instanceof ApiError ? cause.message : "Chưa tải được tổng kết.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingSummaries(false);
      });
    return () => controller.abort();
  }, [student.id, summaryAttempt]);

  async function saveSummary(sessionId: string, recap?: Recap) {
    if (busyId) return;
    setBusyId(sessionId);
    setError("");
    try {
      const { result } = await api<{ result: Recap }>(`/sessions/${sessionId}/ai/summary`, {
        method: recap ? "PATCH" : "POST",
        body: JSON.stringify({ studentId: student.id, ...(recap ? { id: recap.id, action: "approve" } : {}) }),
      });
      if (result.studentId !== student.id || result.sessionId !== sessionId) {
        setError("Tổng kết không khớp với học sinh và buổi đang xem.");
        return;
      }
      setSummaries(items => ({ ...items, [sessionId]: result }));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.failure.message
          : "Không thể lưu tổng kết. Vui lòng thử lại.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function composeNext(target: LessonSession) {
    setComposing(true);
    setError("");
    try {
      const { suggestion } = await api<{ suggestion: { id: string; text: string } }>(
        `/sessions/${target.id}/ai/plan-suggestions`,
        { method: "POST", body: JSON.stringify({ studentId: student.id }) },
      );
      setAiDraft({ sessionId: target.id, text: suggestion.text });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.failure.message
          : "Không thể soạn nội dung bằng AI. Vui lòng thử lại.",
      );
    } finally {
      setComposing(false);
    }
  }

  return (
    <div className="student-journey">
      {/* Progress ribbon — real, derivable numbers only */}
      <section className="card">
        <div className="section-head">
          <div>
            <h2>Tiến độ tích luỹ</h2>
            <p>Lộ trình học của {student.name} qua từng buổi.</p>
          </div>
          <History size={20} />
        </div>
        <div className="profile-metrics journey-metrics">
          <div className="metric-card">
            <span>Buổi đã học</span>
            <strong>{doneCount}</strong>
          </div>
          <div className="metric-card">
            <span>Tổng số buổi</span>
            <strong>{mine.length}</strong>
          </div>
          <div className="metric-card">
            <span>Nhận định đã duyệt</span>
            <strong>{studentHistory.length}</strong>
          </div>
          <div className="metric-card">
            <span>Điểm mạnh ghi nhận</span>
            <strong>{student.strengths.length}</strong>
          </div>
        </div>
      </section>

      <section className="card journey-next">
        <div className="section-head">
          <div>
            <h2>Soạn buổi dạy tiếp theo</h2>
            <p>
              Soạn tay hoặc chọn nhận định đã duyệt của {student.name}.
            </p>
          </div>
          {student.status === "active" && <button type="button" className="button primary" onClick={() => setCreatingIndividual(true)}>
            Tạo buổi riêng <ArrowRight size={14} aria-hidden="true" />
          </button>}
        </div>
        {live && (
          <div className="journey-next-row journey-next-live">
            <div>
              <strong>Buổi đang học: {lessonHeading(live, students)}</strong>
              <p className="muted">{lessonWhen(live)}</p>
            </div>
            <button type="button" className="button" onClick={onOpenNext}>
              Mở buổi <ArrowRight size={14} />
            </button>
          </div>
        )}
        {composeTarget && (
          <>
            <div className="journey-next-row">
              <div>
                <strong>Buổi tiếp theo: {composeTarget.title}</strong>
                <p className="muted">{lessonWhen(composeTarget)}</p>
              </div>
              <div className="journey-next-actions">
                <button
                  type="button"
                  className="button"
                  onClick={() => onOpenSession(composeTarget.id)}
                >
                  Mở buổi
                </button>
                {canUseAI(composeTarget) && <button
                  type="button"
                  className="button primary"
                  disabled={composing}
                  onClick={() => composeNext(composeTarget)}
                >
                  {composing ? (
                    "Đang soạn…"
                  ) : (
                    <>
                      <Sparkles size={14} /> Soạn nội dung bằng AI
                    </>
                  )}
                </button>}
              </div>
            </div>
            {canUseAI(composeTarget) && aiDraft?.sessionId === composeTarget.id && (
              <div className="journey-ai-draft">
                <div className="journey-ai-draft-head">
                  <Sparkles size={15} /> Nội dung AI đề xuất cho buổi tới
                </div>
                <p>{aiDraft.text}</p>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => onOpenSession(composeTarget.id)}
                >
                  <ArrowRight size={14} /> Mở buổi để thêm vào giáo án
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {error && (
        <div className="journey-error" role="alert">
          <AlertTriangle size={16} /> {error}
        </div>
      )}

      {/* Timeline with per-session AI summaries */}
      <section className="card">
        <div className="section-head">
          <div>
            <h2>Lịch sử buổi học</h2>
            <p>Tổng kết từng buổi do AI tạo từ nhận định đã duyệt.</p>
          </div>
          <span className="muted">{doneCount} buổi đã diễn ra</span>
        </div>
        {loadingSummaries && <p className="muted" role="status">Đang tải tổng kết…</p>}
        {summaryError && <p role="alert">{summaryError}{" "}
          <button type="button" className="text-button" onClick={() => {
            setSummaryError("");
            setLoadingSummaries(true);
            setSummaryAttempt(attempt => attempt + 1);
          }}>Tải lại tổng kết</button>
        </p>}
        {mine.length ? (
          <ol className="journey-timeline">
            {mine.map((s, index) => {
              const n = mine.length - index;
              const done = DONE_STATUSES.includes(s.status);
              const recap = summaries[s.id];
              const aiGranted = canUseAI(s);
              return (
                <li className="journey-item" key={s.id} data-session-id={s.id}>
                  <span
                    className={`journey-node${done ? " is-done" : ""}`}
                    aria-hidden
                  >
                    {n}
                  </span>
                  <div className="journey-card">
                    <div className="journey-card-head">
                      <span className="muted">
                        {s.date} · {s.time}
                      </span>
                      <Status
                        tone={
                          s.status === "reviewed"
                            ? "green"
                            : s.status === "live"
                              ? "amber"
                              : "neutral"
                        }
                      >
                        {s.status === "reviewed"
                          ? "Đã duyệt nhận định"
                          : s.status === "live"
                            ? "Đang diễn ra"
                            : done
                              ? "Đã kết thúc"
                              : "Sắp diễn ra"}
                      </Status>
                    </div>
                    <h3>{s.title}</h3>
                    {s.goal && <p className="journey-goal">{s.goal}</p>}
                    {recap?.studentId === student.id ? (
                      <>
                        <Status tone={recap.status === "approved" ? "green" : "amber"}>{recap.status === "approved" ? "Tổng kết đã duyệt" : "Bản nháp AI"}</Status>
                        <p className="journey-summary">{recap.summary}</p>
                      </>
                    ) : done && !loadingSummaries && !summaryError && (
                      <p className="journey-summary is-empty">
                        Chưa có tổng kết cho buổi này.
                      </p>
                    )}
                    <div className="journey-card-foot">
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => onOpenSession(s.id)}
                      >
                        <FileText size={14} /> Xem lại buổi học
                      </button>
                      {done && aiGranted && (
                        <button
                          type="button"
                          className="text-button"
                          disabled={!!busyId || loadingSummaries || !!summaryError}
                          onClick={() => void saveSummary(s.id)}
                        >
                          {busyId === s.id ? (
                            <>
                              <Clock size={14} /> Đang tổng kết…
                            </>
                          ) : recap ? (
                            <>
                              <RefreshCw size={14} /> Tạo lại tổng kết
                            </>
                          ) : (
                            <>
                              <Sparkles size={14} /> Tổng kết bằng AI
                            </>
                          )}
                        </button>
                      )}
                      {done && aiGranted && recap?.status === "draft" && (
                        <button type="button" className="text-button" disabled={!!busyId} onClick={() => void saveSummary(s.id, recap)}>
                          <CheckCircle2 size={14} /> Duyệt tổng kết
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          <div className="restored-empty">
            <CheckCircle2 size={28} />
            <p>Học sinh chưa có buổi học nào.</p>
          </div>
        )}
      </section>
      {creatingIndividual && <NextIndividualSession student={student} sessions={mine} onClose={() => setCreatingIndividual(false)}
        onCreated={onIndividualSessionCreated} />}
    </div>
  );
}
