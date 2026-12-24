import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "./onlineApi";
import { lessonError, type LessonClaim, type LessonSession } from "./lessonPlanning";
import { Modal } from "./ui";
import type { JourneyStudent } from "./StudentJourney";
import "./assignment-intake.css";

type ClaimRef = { claimId: string; revision: number };
const claimLimit = 20;

export function NextIndividualSession({ student, sessions, onClose, onCreated }: {
  student: JourneyStudent;
  sessions: LessonSession[];
  onClose: () => void;
  onCreated: (session: LessonSession) => void;
}) {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [claims, setClaims] = useState<LessonClaim[]>([]);
  const [refs, setRefs] = useState<ClaimRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const savedRequest = useRef<{ body: string; key: string } | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    void api<{ claims: LessonClaim[] }>(`/students/${student.id}/history`, { signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return;
        const eligible = result.claims.filter(claim => claim.studentId === student.id);
        setClaims(eligible);
        setRefs(current => current.filter(ref => eligible.some(claim => claim.id === ref.claimId && claim.revision === ref.revision)));
        setConflict(false);
      })
      .catch(cause => { if (!controller.signal.aborted) setLoadError(lessonError(cause)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [student.id, attempt]);

  function reloadClaims() {
    setLoading(true);
    setLoadError("");
    setAttempt(value => value + 1);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (student.status !== "active" || inFlight.current || (refs.length > 0 && (loading || conflict || loadError))) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    const body = JSON.stringify({ claimRefs: refs, title: title.trim() || undefined, content: content.trim() || undefined });
    if (savedRequest.current?.body !== body) savedRequest.current = { body, key: crypto.randomUUID() };
    try {
      const { session } = await api<{ session: LessonSession }>(`/students/${student.id}/next-session`, {
        method: "POST",
        headers: { "Idempotency-Key": savedRequest.current.key },
        body,
      });
      onCreated(session);
    } catch (cause) {
      if (cause instanceof ApiError && cause.failure.code === "VERSION_CONFLICT") setConflict(true);
      else setError(lessonError(cause));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <Modal title="Tạo buổi riêng" onClose={() => { if (!busy) onClose(); }} wide>
    <form className="next-individual-form" onSubmit={save}>
      <p><strong>{student.name}</strong> · {student.grade} · Mã {student.id.slice(-6)}</p>
      <label>Tên buổi<input maxLength={200} value={title} disabled={busy} onChange={event => setTitle(event.target.value)} /></label>
      <label>Nội dung soạn tay<textarea rows={4} maxLength={4000} value={content} disabled={busy} onChange={event => setContent(event.target.value)} /></label>
      <fieldset className="next-individual-claims" disabled={busy || loading}>
        <legend>Nhận định đã duyệt</legend>
        {loading && <p className="muted" role="status">Đang tải nhận định…</p>}
        {conflict && <p className="assignment-review-warning" role="alert">Nguồn nhận định đã thay đổi. Tải danh sách mới để chọn lại. Nội dung soạn tay vẫn được giữ.</p>}
        {loadError && <p className="lesson-error" role="alert">{loadError}</p>}
        {(conflict || loadError) && <button type="button" className="button secondary small" onClick={reloadClaims}>Tải lại nhận định</button>}
        {!loading && !loadError && !conflict && (claims.length === 0
          ? <p className="muted">Chưa có nhận định đủ điều kiện. Bạn vẫn có thể soạn buổi riêng.</p>
          : <>
            {claims.map(claim => {
              const checked = refs.some(ref => ref.claimId === claim.id && ref.revision === claim.revision);
              const sourceSession = sessions.find(session => session.id === claim.sessionId);
              return <label className="next-individual-claim" key={claim.id}>
                <input type="checkbox" checked={checked} disabled={!checked && refs.length >= claimLimit} onChange={event => {
                  const include = event.target.checked;
                  setRefs(current => include ? [...current, { claimId: claim.id, revision: claim.revision }] : current.filter(ref => ref.claimId !== claim.id));
                }} />
                <span>{claim.text}<small className="muted">{sourceSession && `${sourceSession.title} · `}Phiên bản {claim.revision}</small></span>
              </label>;
            })}
            {refs.length === claimLimit && <p className="muted" role="status">Đã chọn tối đa {claimLimit} nhận định.</p>}
          </>)}
      </fieldset>
      {error && <p className="lesson-error" role="alert">{error}</p>}
      <div className="assignment-review-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={onClose}>Hủy</button>
        <button type="submit" className="button primary" disabled={busy || (refs.length > 0 && (loading || conflict || !!loadError))}>
          {busy ? "Đang tạo…" : "Tạo buổi riêng"}
        </button>
      </div>
    </form>
  </Modal>;
}
