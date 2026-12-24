import { useEffect, useRef, useState, type FormEvent } from "react";
import { CheckCircle2, Paperclip } from "lucide-react";
import "./student-link.css";
import "./assignment-intake.css";

const intakeUrl = new URL(location.href);
export const isAssignmentIntake = intakeUrl.searchParams.has("assignment");
const tokenKey = "assignment-intake-token";
const incomingToken = intakeUrl.searchParams.get("assignment") || "";
if (incomingToken) {
  sessionStorage.setItem(tokenKey, incomingToken);
  intakeUrl.searchParams.set("assignment", "");
  history.replaceState(null, "", intakeUrl);
}
const intakeToken = isAssignmentIntake ? sessionStorage.getItem(tokenKey) || "" : "";

type Receipt = { submittedAt: string };
type Preview = { title: string; closesAt: string; receipt: Receipt | null };
type Intent = { uploadId: string; uploadUrl: string; expiresAt: string };
type PendingUpload = { intent: Intent; uploaded: boolean };
const fileTypes = ["image/jpeg", "image/png", "application/pdf"];
const maxBytes = 10 * 1024 * 1024;
const dateTime = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" });

class IntakeError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function postIntake<T>(path: string, fields: object = {}, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/v1/assignment-intake/${path}`, {
    method: "POST",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: intakeToken, ...fields }),
    signal,
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new IntakeError(response.status, body?.error?.message || "Chưa thể nộp bài. Em thử lại nhé.");
  }
  return response.json();
}

function explain(error: unknown) {
  return error instanceof IntakeError ? error.message : "Mất kết nối. Em kiểm tra mạng rồi thử lại.";
}

export function AssignmentIntake() {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [imageUrl, setImageUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [linkError, setLinkError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const pending = useRef<PendingUpload | null>(null);
  const inFlight = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const receiptHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!intakeToken) return;
    const controller = new AbortController();
    void postIntake<Preview>("preview", {}, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setPreview(result);
      setReceipt(result.receipt);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setLinkError(explain(cause));
    });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    if (!file || !file.type.startsWith("image/")) { setImageUrl(""); return; }
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (receipt) receiptHeading.current?.focus();
  }, [receipt]);

  function choose(next: File | null) {
    if (!next) return;
    if (!fileTypes.includes(next.type) || next.size <= 0 || next.size > maxBytes) {
      setError("Em chọn ảnh JPG/PNG hoặc một tệp PDF tối đa 10 MB nhé.");
      return;
    }
    pending.current = null;
    setFile(next);
    setRetrying(false);
    setError("");
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!file || receipt || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      if (pending.current && Date.parse(pending.current.intent.expiresAt) <= Date.now()) {
        const latest = await postIntake<Preview>("preview");
        if (latest.receipt) { setReceipt(latest.receipt); return; }
        pending.current = null;
      }
      if (!pending.current) {
        const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
        const sha256 = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
        const intent = await postIntake<Intent>("upload-intent", {
          fileName: file.name, mimeType: file.type, sizeBytes: file.size, sha256,
        });
        pending.current = { intent, uploaded: false };
      }
      const upload = pending.current;
      if (!upload.uploaded) {
        const response = await fetch(upload.intent.uploadUrl, { method: "PUT", body: file });
        if (!response.ok) throw new IntakeError(response.status, "Chưa tải được tệp. Em kiểm tra mạng rồi thử lại.");
        upload.uploaded = true;
      }
      const result = await postIntake<{ receipt: Receipt }>("submit", { uploadId: upload.intent.uploadId });
      setReceipt(result.receipt);
    } catch (cause) {
      if (!(cause instanceof IntakeError) || cause.status === 409 || cause.status >= 500) {
        const latest = await postIntake<Preview>("preview").catch(() => null);
        if (latest?.receipt) { setReceipt(latest.receipt); return; }
      }
      setError(explain(cause));
      setRetrying(true);
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  const unavailable = !intakeToken || linkError;
  return (
    <div className="online-restored online-restored--student">
      <main className="sl-phone assignment-student">
        <header className="sl-ph-h">
          <span className="sl-who">Nộp bài cho thầy cô</span>
          <h1>{preview?.title || "Nộp bài"}</h1>
          {preview && <p className="sl-sub">Hạn nộp {dateTime.format(new Date(preview.closesAt))}</p>}
        </header>
        {unavailable ? (
          <div className="sl-ph-b">
            <p className="sl-err" role="alert">{linkError || "Link nộp bài không còn hiệu lực."}</p>
            <p>Em có thể xin link mới từ thầy cô nếu link đã hết hạn hoặc bị đóng.</p>
            {intakeToken && <button type="button" className="button primary" onClick={() => { setLinkError(""); setAttempt(value => value + 1); }}>Thử mở lại</button>}
          </div>
        ) : receipt ? (
          <section className="sl-ph-b assignment-receipt" role="status">
            <CheckCircle2 size={28} aria-hidden="true" />
            <h2 ref={receiptHeading} tabIndex={-1}>Đã nộp bài</h2>
            <p>Thầy cô đã nhận được bài của em.</p>
            <p className="sl-sub">Đã gửi lúc {dateTime.format(new Date(receipt.submittedAt))}</p>
          </section>
        ) : preview ? (
          <form className="assignment-student-form" onSubmit={send}>
            <div className="sl-ph-b">
              <div className="assignment-file-picker">
                <strong>Ảnh hoặc PDF bài làm</strong>
                <p className="sl-sub">Một tệp JPG, PNG hoặc PDF, tối đa 10 MB.</p>
                <button type="button" className="button secondary" disabled={busy} onClick={() => fileInput.current?.click()}>
                  <Paperclip size={17} aria-hidden="true" /> {file ? "Đổi tệp" : "Chọn tệp"}
                </button>
                <input ref={fileInput} hidden aria-label="Ảnh hoặc PDF bài làm" type="file" accept="image/jpeg,image/png,application/pdf" disabled={busy} onChange={event => {
                  choose(event.target.files?.[0] || null);
                  event.target.value = "";
                }} />
              </div>
              {file && <div className="assignment-file-preview">
                {imageUrl && <img src={imageUrl} alt="Xem trước ảnh bài làm đã chọn" />}
                <p>{file.name}</p>
                <button type="button" className="button ghost" disabled={busy} onClick={() => {
                  pending.current = null;
                  setFile(null);
                  setRetrying(false);
                  setError("");
                }}>Bỏ tệp</button>
              </div>}
              {error && <p className="sl-err" role="alert">{error}</p>}
            </div>
            <footer className="sl-ph-f">
              <button type="submit" className="button primary" disabled={busy || !file}>
                {busy ? "Đang nộp bài…" : retrying ? "Thử nộp lại" : "Nộp bài"}
              </button>
              {busy && <p className="sl-note" role="status">Em giữ trang này mở đến khi thấy xác nhận nhé.</p>}
            </footer>
          </form>
        ) : <p className="sl-ph-b" role="status">Đang mở bài tập…</p>}
      </main>
    </div>
  );
}
