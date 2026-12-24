import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "./onlineApi";
import { Status } from "./ui";
import { AssignmentReview } from "./AssignmentReview";
import { assignmentAction, assignmentStateLabel, assignmentStateTone, type Assignment } from "./assignmentReview";
import { copyText, errText } from "./classHome/ui";
import "./assignment-intake.css";

type Pupil = { id: string; name: string; grade?: string; status?: string };
const dateTime = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" });

export function AssignmentPanel({ sessionId, students, onOpenStudent }: {
  sessionId: string;
  students: Pupil[];
  onOpenStudent: (studentId: string) => void;
}) {
  const eligible = students.filter(student => student.status !== "archived");
  const [selected, setSelected] = useState("");
  const [title, setTitle] = useState("");
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [shownLink, setShownLink] = useState("");
  const [reviewing, setReviewing] = useState("");
  const [confirmClose, setConfirmClose] = useState("");
  const creationKey = useRef("");
  const inFlight = useRef(false);
  const studentId = eligible.some(student => student.id === selected) ? selected :
    eligible.length === 1 ? eligible[0].id : "";
  const path = `/sessions/${sessionId}/assignments`;
  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const result = await api<{ assignments: Assignment[] }>(path, { signal });
      if (!signal?.aborted) setAssignments(result.assignments);
    } catch (cause) {
      if (!signal?.aborted) setError(errText(cause));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const replace = (assignment: Assignment) => setAssignments(items => [
    assignment, ...items.filter(item => item.id !== assignment.id),
  ]);
  function pupilLabel(pupil: Pupil) {
    const duplicates = students.filter(item => item.name.trim().toLocaleLowerCase("vi") === pupil.name.trim().toLocaleLowerCase("vi"));
    return [pupil.name, pupil.grade, duplicates.length > 1 ? `Mã ${pupil.id.slice(-6)}` : ""].filter(Boolean).join(" · ");
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!studentId || !title.trim() || loading || inFlight.current) return;
    inFlight.current = true;
    setBusy("create");
    setError("");
    setMessage("");
    creationKey.current ||= crypto.randomUUID();
    try {
      const { assignment } = await api<{ assignment: Assignment }>(path, {
        method: "POST",
        headers: { "Idempotency-Key": creationKey.current },
        body: JSON.stringify({ studentId, title: title.trim() }),
      });
      replace(assignment);
      setShownLink(assignment.id);
      setTitle("");
      creationKey.current = "";
      setMessage("Đã tạo link nộp bài.");
    } catch (cause) {
      setError(errText(cause));
    } finally {
      inFlight.current = false;
      setBusy("");
    }
  }

  async function closeLink(id: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(id);
    setError("");
    setMessage("");
    try {
      const { assignment } = await api<{ assignment: Assignment }>(`/assignments/${id}/close`, { method: "POST", body: "{}" });
      replace(assignment);
      if (shownLink === id) setShownLink("");
      setConfirmClose("");
      setMessage("Đã đóng link nộp bài.");
    } catch (cause) {
      setError(errText(cause));
    } finally {
      inFlight.current = false;
      setBusy("");
    }
  }

  const link = assignments.find(item => item.id === shownLink)?.link;
  const reviewItem = assignments.find(item => item.id === reviewing);
  const reviewPupil = students.find(pupil => pupil.id === reviewItem?.studentId);
  return (
    <section className="card assignment-panel" aria-label="Thu bài ngoài phòng học">
      <div>
        <h2>Thu bài ngoài phòng học</h2>
        <p className="muted">Gửi link riêng để học sinh nộp một ảnh hoặc PDF. Link mở trong 7 ngày.</p>
      </div>
      {eligible.length ? (
        <form className="assignment-create" onSubmit={create}>
          <label>
            Học sinh nhận bài
            <select value={studentId} required disabled={!!busy} onChange={event => {
              setSelected(event.target.value);
              creationKey.current = "";
            }}>
              <option value="" disabled>Chọn học sinh</option>
              {eligible.map(pupil => <option key={pupil.id} value={pupil.id}>{pupilLabel(pupil)}</option>)}
            </select>
          </label>
          <label>
            Tên bài
            <input value={title} required maxLength={120} disabled={!!busy} onChange={event => {
              setTitle(event.target.value);
              creationKey.current = "";
            }} />
          </label>
          <button type="submit" className="button primary" disabled={!studentId || !title.trim() || loading || !!busy}>
            {busy === "create" ? "Đang tạo link…" : "Tạo link nộp bài"}
          </button>
        </form>
      ) : <p className="muted">Thêm học sinh vào buổi trước khi tạo link nộp bài.</p>}
      {link && <div className="assignment-link">
        <label>Link nộp bài<input readOnly value={link} onFocus={event => event.currentTarget.select()} /></label>
        <button type="button" className="button secondary" onClick={async () =>
          setMessage(await copyText(link) ? "Đã sao chép link." : "Chọn và sao chép link trong ô bên cạnh.")
        }>Sao chép link</button>
        <a className="button ghost" href={link} target="_blank" rel="noopener noreferrer">Mở trang nộp bài</a>
      </div>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert" className="lesson-error">{error}</p>}
      <div>
        <button type="button" className="button secondary small" disabled={loading || !!busy} onClick={() => void load()}>
          {loading ? "Đang tải bài nộp…" : "Làm mới bài nộp"}
        </button>
      </div>
      {!loading && !error && !assignments.length && <p className="muted">Buổi này chưa có link nộp bài.</p>}
      {!!assignments.length && (
        <ul className="assignment-list">
          {assignments.map(item => {
            const pupil = students.find(student => student.id === item.studentId);
            const label = pupil ? pupilLabel(pupil) : item.studentName;
            return <li className="assignment-row" key={item.id}>
              <div>
                <strong>{item.title}</strong>
                <p className="muted">{label}{item.link && ` · Hạn ${dateTime.format(new Date(item.closesAt))}`}</p>
                <div className="assignment-state"><Status tone={assignmentStateTone[item.state]}>{assignmentStateLabel[item.state]}</Status>
                  {item.reason === "source_changed" && <span>Cần duyệt lại</span>}
                </div>
              </div>
              <div className="assignment-row-actions">
                {item.link && <button type="button" className="button secondary small" onClick={() => setShownLink(item.id)}>Hiện link</button>}
                {item.link && confirmClose !== item.id && <button type="button" className="button ghost small" disabled={!!busy || loading} onClick={() => setConfirmClose(item.id)}>Đóng link</button>}
                {item.link && confirmClose === item.id && <>
                  <button type="button" className="button secondary small" disabled={!!busy} onClick={() => void closeLink(item.id)}>Xác nhận đóng link</button>
                  <button type="button" className="button ghost small" disabled={!!busy} onClick={() => setConfirmClose("")}>Hủy</button>
                </>}
                {item.submission && <button type="button" className="button secondary small" onClick={() => setReviewing(item.id)}>{assignmentAction(item)}</button>}
              </div>
            </li>;
          })}
        </ul>
      )}
      {reviewItem?.submission && (
        <AssignmentReview key={reviewItem.id} assignmentId={reviewItem.id} expectedStudentId={reviewItem.studentId}
          studentLabel={reviewPupil ? pupilLabel(reviewPupil) : undefined}
          onClose={() => { setReviewing(""); void load(); }} onChanged={replace}
          onOpenStudent={onOpenStudent} />
      )}
    </section>
  );
}
