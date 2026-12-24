import { useEffect, useRef, useState } from "react";
import type { AISuggestionItem, AISuggestionResponse, AIClaimsDraftResponse } from "../../contracts/ai";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;

function useCommandKey() {
  const receipt = useRef({ signature: "", key: "" });
  const key = (body: unknown) => {
    const signature = JSON.stringify(body);
    if (receipt.current.signature !== signature) receipt.current = { signature, key: crypto.randomUUID() };
    return receipt.current.key;
  };
  return [key, () => { receipt.current.signature = ""; }] as const;
}
function message(error: unknown) {
  return error instanceof Error ? error.message : "Không thể xử lý. Thử lại hoặc tiếp tục dạy.";
}

const QUICK_PROMPTS = ["Câu hỏi dẫn dắt", "Giải thích khác", "Ví dụ tương tự", "Điều chỉnh độ khó"];

export function AITeachingPanel({ sessionId, studentId, activityId, active, request, reload, injectedText }: {
  sessionId: string; studentId: string; activityId: string | null; active: boolean; request: Request; reload: () => Promise<unknown>; injectedText?: string;
}) {
  const [prompt, setPrompt] = useState("");
  const [items, setItems] = useState<AISuggestionItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadSeq, setLoadSeq] = useState(0);
  const mounted = useRef(true);
  const messagesEnd = useRef<HTMLDivElement>(null);
  const prevInjected = useRef("");
  const [commandKey, completeCommand] = useCommandKey();

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  // Load history
  useEffect(() => {
    let current = true;
    void request<{ suggestions: AISuggestionItem[] }>(`/sessions/${sessionId}/ai/suggestions`)
      .then(data => { if (current) setItems(data.suggestions.filter(item => item.studentId === studentId && item.activityId === activityId).slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt))); })
      .catch(err => { if (current) setError(message(err)); });
    return () => { current = false; };
  }, [sessionId, studentId, activityId, request, loadSeq]);

  // Pre-fill from right-click injection
  useEffect(() => {
    if (injectedText && injectedText !== prevInjected.current) {
      prevInjected.current = injectedText;
      setPrompt(injectedText);
    }
  }, [injectedText]);

  // Auto-scroll to bottom on new messages
  useEffect(() => { messagesEnd.current?.scrollIntoView({ behavior: "smooth" }); }, [items.length, busy]);

  const ask = async (text: string) => {
    if (!text.trim() || !activityId || busy) return;
    const body = { studentId, activityId, kind: "explain" as const, prompt: text };
    setBusy(true); setError("");
    try {
      const data = await request<AISuggestionResponse>(`/sessions/${sessionId}/ai/suggestions`, {
        method: "POST", headers: { "Idempotency-Key": commandKey(body) }, body: JSON.stringify(body),
      });
      if (mounted.current) {
        setItems(old => [...old.filter(item => item.id !== data.suggestion.id), data.suggestion]);
        completeCommand();
      }
    } catch (err) { if (mounted.current) setError(message(err)); }
    finally { if (mounted.current) setBusy(false); }
  };

  const history = items;

  return <section className="ai-panel ai-chatbot" aria-label="AI Hỏi đáp giảng dạy">
    <div className="ai-panel__head">
      <h3>AI Hỏi đáp</h3>
      <span className="ai-panel__badge">AI Copilot</span>
    </div>

    <div className="ai-chatbot__messages" aria-live="polite">
      {history.length === 0 && !busy && (
        <p className="ai-panel__desc">Hỏi AI về đề bài hoặc học sinh. Chuột phải vùng đề để gửi câu hỏi nhanh.</p>
      )}
      {history.map(item => (
        <div key={item.id} className="ai-chatbot__turn">
          <div className="ai-chatbot__q">
            <small>Giáo viên</small>
            <p>{item.prompt}</p>
          </div>
          <div className="ai-chatbot__a">
            <small>✦ AI · {item.provider === "mock" ? "mô phỏng" : item.provider}</small>
            <p>{item.editedText || item.responseText}</p>
          </div>
        </div>
      ))}
      {busy && (
        <div className="ai-chatbot__loading">
          <span className="ai-chatbot__dot" /><span className="ai-chatbot__dot" /><span className="ai-chatbot__dot" />
        </div>
      )}
      {error && (
        <div role="alert" className="ai-panel__error">
          <p>{error}</p>
          <button className="button ghost small" onClick={() => setLoadSeq(n => n + 1)}>Tải lại</button>
        </div>
      )}
      <div ref={messagesEnd} />
    </div>

    <div className="ai-chatbot__quick">
      {QUICK_PROMPTS.map(p => (
        <button key={p} className="ai-chatbot__chip" disabled={busy || !active || !activityId} onClick={() => ask(p)}>{p}</button>
      ))}
    </div>

    <form className="ai-chatbot__compose" onSubmit={event => { event.preventDefault(); const q = prompt.trim(); if (q) { void ask(q); setPrompt(""); } }}>
      <input
        aria-label="Hỏi AI về đề hoặc học sinh"
        placeholder={!active ? "Khả dụng khi buổi đang diễn ra" : !activityId ? "Chọn hoạt động trước" : "Hỏi AI…"}
        value={prompt}
        maxLength={4000}
        onChange={event => setPrompt(event.target.value)}
        disabled={busy || !active || !activityId}
      />
      <button type="submit" className="button primary small" disabled={busy || !active || !activityId || !prompt.trim()}>
        {busy ? "…" : "Gửi"}
      </button>
    </form>
  </section>;
}

export function AIClaimDraftPanel({ sessionId, studentId, request, reload }: {
  sessionId: string; studentId: string; request: Request; reload: () => Promise<unknown>;
}) {
  const [prompt, setPrompt] = useState("");
  const [summary, setSummary] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  const [commandKey] = useCommandKey();
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const generate = async () => {
    if (busy) return;
    setBusy(true); setError("");
    const body = { studentId, prompt };
    try {
      const data = await request<AIClaimsDraftResponse>(`/sessions/${sessionId}/ai/claims-draft`, {
        method: "POST", headers: { "Idempotency-Key": commandKey(body) }, body: JSON.stringify(body),
      });
      if (mounted.current) setSummary(data.claims.length ? `Đã tạo ${data.claims.length} nhận định chờ duyệt. Kiểm tra từng nguồn bên dưới trước khi duyệt.` : data.summary);
      await reload();
    } catch (error) { if (mounted.current) setError(message(error)); }
    finally { if (mounted.current) setBusy(false); }
  };
  return <section className="ai-panel" aria-label="Copilot dự thảo nhận định">
    <div className="ai-panel__head">
      <h3>Dự thảo từ minh chứng</h3>
      <span className="ai-panel__badge">AI Copilot</span>
    </div>
    <p className="ai-panel__desc">Copilot chỉ đề xuất nhận định chờ duyệt từ quan sát hiện hành của học sinh được chọn. Gợi ý giảng dạy không được dùng làm quan sát năng lực.</p>
    <form className="ai-panel__form" onSubmit={event => { event.preventDefault(); void generate(); }}>
      <label>Lưu ý khi dự thảo<textarea placeholder="Nhập trọng tâm cần Copilot tổng hợp từ minh chứng…" value={prompt} maxLength={2000} onChange={event => setPrompt(event.target.value)} disabled={busy} /></label>
      <button className="button primary small" disabled={busy || !studentId}>{busy ? "Đang dự thảo…" : "Dự thảo nhận định bằng Copilot"}</button>
    </form>
    {busy && <p role="status">Đang đối chiếu minh chứng; chưa có nhận định nào được tự động duyệt.</p>}
    {error && <p role="alert">{error} Nội dung đang soạn vẫn được giữ; có thể thử lại hoặc tạo nhận định thủ công.</p>}
    {summary && <p role="status" className="ai-panel__status">{summary}</p>}
  </section>;
}
