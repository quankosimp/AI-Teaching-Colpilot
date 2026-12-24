import { useCallback, useEffect, useState } from "react";
import { ClipboardCheck, RefreshCw } from "lucide-react";
import type { AssignmentWorkItem } from "../../../contracts/api";
import { api } from "../onlineApi";
import { AssignmentReview } from "../AssignmentReview";
import { assignmentAction, assignmentStateLabel, assignmentStateTone } from "../assignmentReview";
import { statusLabel } from "../statusLabels";
import { Status } from "../ui";
import { errText } from "./ui";

const dateTime = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" });
const statePriority: Record<AssignmentWorkItem["state"], number> = {
  needs_review: 0,
  waiting_submission: 1,
  reviewed: 2,
  closed_unsubmitted: 3,
};

export function AssignmentWorkQueue({ onOpenStudent }: { onOpenStudent: (id: string) => void }) {
  const [items, setItems] = useState<AssignmentWorkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<AssignmentWorkItem | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const result = await api<{ items: AssignmentWorkItem[] }>("/work-queue", { signal });
      if (!signal?.aborted) setItems(result.items);
    } catch (cause) {
      if (!signal?.aborted) setError(errText(cause));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  function studentLabel(item: AssignmentWorkItem) {
    return `${item.studentName} · Mã ${item.studentId.slice(-6)}`;
  }

  const needsReview = items.filter(item => item.state === "needs_review").length;
  const orderedItems = [...items].sort((a, b) => statePriority[a.state] - statePriority[b.state]);
  return <section className="cls-card dash-section assignment-work" aria-labelledby="assignment-work-title">
    <header className="assignment-work-heading">
      <h2 className="dash-section__h" id="assignment-work-title">
        <ClipboardCheck size={18} aria-hidden="true" /> Việc cần làm
        {needsReview > 0 && <span className="dash-badge dash-badge--warn">{needsReview} cần duyệt</span>}
      </h2>
      <button type="button" className="cls-btn cls-btn--sec cls-btn--sm" disabled={loading} onClick={() => void load()}>
        <RefreshCw size={14} aria-hidden="true" /> Làm mới việc cần làm
      </button>
    </header>
    {loading && <p className="cls-muted" role="status">Đang tải việc cần làm…</p>}
    {error && <p className="cls-alert" role="alert">{error}</p>}
    {!loading && !error && items.length === 0 && <p className="cls-muted">Chưa có bài giao ngoài phòng học.</p>}
    {items.length > 0 && <ul className="assignment-list" data-testid="assignment-work-queue">
      {orderedItems.map(item => <li key={item.assignmentId} className="assignment-row" data-testid="assignment-work-item"
        data-assignment-id={item.assignmentId}>
        <div id={`assignment-work-${item.assignmentId}`}>
          <strong>{item.title}</strong>
          <p className="cls-muted">{studentLabel(item)}</p>
          <p className="cls-muted">{item.sessionTitle} · {statusLabel(item.sessionStatus)}</p>
        </div>
        <div className="assignment-work-state">
          <Status tone={assignmentStateTone[item.state]}>{assignmentStateLabel[item.state]}</Status>
          {item.reason === "source_changed" && <span>Cần duyệt lại · Nguồn đã thay đổi</span>}
          {item.state === "waiting_submission" && <span className="cls-muted">Hạn {dateTime.format(new Date(item.closesAt))}</span>}
        </div>
        <button type="button" className="cls-btn cls-btn--sec cls-btn--sm" aria-describedby={`assignment-work-${item.assignmentId}`}
          onClick={() => setSelected(item)}>{assignmentAction(item)}</button>
      </li>)}
    </ul>}
    {selected && <AssignmentReview assignmentId={selected.assignmentId} expectedStudentId={selected.studentId}
      studentLabel={studentLabel(selected)} onOpenStudent={onOpenStudent}
      onClose={() => { setSelected(null); void load(); }}
      onChanged={assignment => setItems(current => current.map(item => item.assignmentId === assignment.id
        ? { ...item, state: assignment.state, reason: assignment.reason }
        : item))} />}
  </section>;
}
