import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "./onlineApi";
import { Modal, Status } from "./ui";
import { errText } from "./classHome/ui";
import { assignmentStateLabel, assignmentStateTone, supportLevels, type Assignment, type Support } from "./assignmentReview";
import { statusLabel } from "./statusLabels";
import "./assignment-intake.css";

type Original = { readUrl: string; version: number; fileName: string; mimeType: string };

export function AssignmentReview({ assignmentId, expectedStudentId, studentLabel, onClose, onChanged, onOpenStudent }: {
  assignmentId: string;
  expectedStudentId: string;
  studentLabel?: string;
  onClose: () => void;
  onChanged: (assignment: Assignment) => void;
  onOpenStudent: (studentId: string) => void;
}) {
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [source, setSource] = useState<Original | null>(null);
  const [sourceError, setSourceError] = useState("");
  const [sourceAttempt, setSourceAttempt] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [text, setText] = useState("");
  // Chưa chọn thì theo mức đã lưu ở lần duyệt trước.
  const [pickedSupport, setPickedSupport] = useState<Support | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const request = useRef<{ body: string; key: string } | null>(null);
  const inFlight = useRef(false);
  const profileButton = useRef<HTMLButtonElement>(null);
  const [ownApproval, setOwnApproval] = useState(false);
  const submission = assignment?.submission;
  const reviewed = assignment?.state === "reviewed";
  const support = pickedSupport ?? submission?.support ?? "ChuaRo";
  const canApprove = assignment?.state === "needs_review" && !!submission && source?.version === submission.version;

  useEffect(() => {
    const controller = new AbortController();
    void api<{ assignment: Assignment }>(`/assignments/${assignmentId}`, { signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return;
        if (result.assignment.id !== assignmentId || result.assignment.studentId !== expectedStudentId) {
          setLoadError("Bài không khớp với học sinh đã chọn.");
          return;
        }
        setAssignment(result.assignment);
        setConflict(false);
        setError("");
      })
      .catch(cause => { if (!controller.signal.aborted) setLoadError(errText(cause)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [assignmentId, expectedStudentId, attempt]);

  const submissionId = submission?.id;
  const submissionVersion = submission?.version;
  useEffect(() => {
    if (!submissionId || loading) return;
    const controller = new AbortController();
    void api<Original>(`/submissions/${submissionId}/read-url`, { signal: controller.signal })
      .then(original => {
        if (controller.signal.aborted) return;
        if (original.version !== submissionVersion) setConflict(true);
        else setSource(original);
      })
      .catch(cause => {
        if (controller.signal.aborted) return;
        if (cause instanceof ApiError && cause.failure.code === "VERSION_CONFLICT") setConflict(true);
        else setSourceError(errText(cause));
      });
    return () => controller.abort();
  }, [submissionId, submissionVersion, loading, sourceAttempt]);

  useEffect(() => {
    if (ownApproval && reviewed) profileButton.current?.focus();
  }, [ownApproval, reviewed]);

  function reloadVersion() {
    setLoading(true);
    setLoadError("");
    setSource(null);
    setSourceError("");
    setAttempt(value => value + 1);
  }

  async function approve(event: FormEvent) {
    event.preventDefault();
    if (!canApprove || !assignment || !source || !text.trim() || conflict || loading || loadError || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    const body = JSON.stringify({
      text: text.trim(),
      support,
      submissionVersion: source.version,
      claimRevision: assignment.claimRevision ?? undefined,
    });
    if (request.current?.body !== body) request.current = { body, key: crypto.randomUUID() };
    try {
      const result = await api<{ assignment: Assignment }>(`/assignments/${assignmentId}/review`, {
        method: "POST",
        headers: { "Idempotency-Key": request.current.key },
        body,
      });
      if (result.assignment.submission?.version !== source.version) setSource(null);
      setAssignment(result.assignment);
      setOwnApproval(true);
      setText("");
      setPickedSupport(null);
      onChanged(result.assignment);
    } catch (cause) {
      if (cause instanceof ApiError && cause.failure.code === "VERSION_CONFLICT") setConflict(true);
      else setError(errText(cause));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <Modal title="Duyệt nhận định" onClose={() => { if (!busy) onClose(); }} wide>
    <form className="assignment-review" onSubmit={approve}>
      {loading && <p role="status">Đang tải bài nộp…</p>}
      {loadError && <p className="lesson-error" role="alert">{loadError}</p>}
      {!loading && (conflict || loadError) && <div className="assignment-review-warning">
        {conflict && <p role="alert">Phiên bản đã thay đổi. Tải bài gốc và nhận định mới nhất để kiểm tra. Nội dung bạn nhập vẫn được giữ.</p>}
        <button type="button" className="button secondary small" onClick={reloadVersion}>Tải phiên bản mới</button>
      </div>}
      {assignment && <>
        <header className="assignment-review-heading">
          <h3>{assignment.title}</h3>
          <p className="muted">{studentLabel || assignment.studentName}</p>
          <Status tone={assignmentStateTone[assignment.state]}>{assignmentStateLabel[assignment.state]}</Status>
        </header>
        {assignment.reason === "source_changed" && <p className="assignment-review-warning">Cần duyệt lại vì nguồn đã thay đổi.</p>}
        {submission && <div className="assignment-source">
          <p>Bài gốc · {submission.fileName}</p>
          <p className="muted">Bài nộp phiên bản {submission.version}
            {assignment.claimRevision != null && ` · Nhận định phiên bản ${assignment.claimRevision}`}
          </p>
          {source && !conflict && <>
            {source.mimeType.startsWith("image/") && <img src={source.readUrl} alt="Ảnh bài làm gốc" onError={() => {
              setSource(null);
              setSourceError("Chưa mở được ảnh bài gốc.");
            }} />}
            {source.mimeType === "application/pdf" && <iframe src={source.readUrl} tabIndex={-1} title="PDF bài làm gốc" />}
            <a href={source.readUrl} target="_blank" rel="noopener noreferrer">Mở bài gốc trong tab mới</a>
          </>}
          {sourceError ? <>
            <p role="alert">{sourceError}</p>
            <button type="button" className="button secondary small" onClick={() => {
              setSourceError("");
              setSourceAttempt(value => value + 1);
            }}>Tải lại bài gốc</button>
          </> : !source && !conflict && !loading && !loadError && <p role="status">Đang tải bài gốc…</p>}
        </div>}
        {reviewed && <p role="status"><strong>Đã duyệt nhận định</strong></p>}
        {submission?.finalFeedback && <div className="assignment-feedback">
          <strong>{reviewed ? "Nhận định đã duyệt" : "Nhận định lần trước"}</strong>
          <p>{submission.finalFeedback}</p>
          {submission.support && <p className="muted">Mức hỗ trợ · {statusLabel(submission.support)}</p>}
        </div>}
        {assignment.state === "needs_review" && <label>Nhận định có minh chứng
          <textarea required rows={4} maxLength={4000} value={text} disabled={busy} onChange={event => setText(event.target.value)} />
        </label>}
        {assignment.state === "needs_review" && <label>Mức hỗ trợ khi làm bài
          <select value={support} disabled={busy} onChange={event => setPickedSupport(event.target.value as Support)}>
            {supportLevels.map(level => <option key={level} value={level}>{statusLabel(level)}</option>)}
          </select>
        </label>}
        {assignment.state !== "needs_review" && text && <label>Nhận định có minh chứng
          <textarea rows={4} readOnly value={text} />
        </label>}
        {error && <p className="lesson-error" role="alert">{error}</p>}
        <div className="assignment-review-actions">
          <button ref={profileButton} type="button" className={reviewed ? "button primary" : "button secondary"}
            disabled={busy} onClick={() => onOpenStudent(assignment.studentId)}>Mở hồ sơ học sinh</button>
          {assignment.state === "needs_review" && <button type="submit" className="button primary"
            disabled={!canApprove || !text.trim() || busy || conflict || loading || !!loadError}>
            {busy ? "Đang duyệt…" : assignment.claimRevision != null ? "Duyệt lại nhận định" : "Duyệt nhận định"}
          </button>}
        </div>
      </>}
    </form>
  </Modal>;
}
