import assert from "node:assert/strict";
import { test } from "node:test";
import { apiRequest, loginTeacher, QA_BASE_URL, uid } from "./helpers.js";

test("Sprint 1: a recap is a scoped draft, with current consent and approved sources for that student", {
  skip: process.env.RUN_ASSIGNMENT_ACCEPTANCE !== "1",
}, async () => {
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(new URL(QA_BASE_URL).hostname));
  const teacher = await loginTeacher("teacher-a");
  const call = (path: string, method = "GET", body?: object) =>
    apiRequest("/api/v1" + path, { method, body, token: teacher.token });

  const name = uid("Học sinh lớp Toán");
  async function createStudent() {
    const result = await call("/students", "POST", {
      name, grade: "Lớp 9", subject: "Toán", goal: "", status: "active",
      strengths: [], gaps: [], notes: "",
    });
    assert.equal(result.status, 201, result.rawText);
    return result.data.student.id as string;
  }
  const [first, second] = await Promise.all([createStudent(), createStudent()]);
  const created = await call("/sessions", "POST", {
    studentIds: [first, second],
    title: uid("Buổi học kiểm tra tổng kết"),
    goal: "Đánh giá lời giải", sharedGoal: "Giải bài tập",
    date: "2026-12-22", time: "19:00", duration: 45,
    tools: { board: true, upload: true, check: true, chat: true },
  });
  assert.equal(created.status, 201, created.rawText);
  const session = "/sessions/" + created.data.session.id;
  assert.equal((await call(session + "/start", "POST", {})).status, 200);
  assert.equal((await call(session + "/end", "POST", {})).status, 200);

  async function addClaim(studentId: string, text: string) {
    const evidence = await call(session + "/evidence", "POST", {
      studentId, kind: "GhiChu", title: "Đối chiếu bài giải", detail: text, support: "DocLap",
    });
    assert.equal(evidence.status, 201, evidence.rawText);
    const evidenceIds = [evidence.data.evidence.id];
    const draft = await call(session + "/claims/draft", "POST", { studentId, text, evidenceIds });
    assert.equal(draft.status, 201, draft.rawText);
    const claim = draft.data.claim;
    const approved = await call("/claims/" + claim.id + "/review", "PATCH", { action: "approve", revision: claim.revision, evidenceIds });
    assert.equal(approved.status, 200, approved.rawText);
    return approved.data.claim;
  }
  const firstNote = "Đã đối chiếu điều kiện của căn thức";
  const secondNote = "Đã áp dụng định lý góc nội tiếp";
  await addClaim(first, firstNote);
  const secondClaim = await addClaim(second, secondNote);
  const url = session + "/ai/summary";
  assert.equal((await call(url, "POST", { studentId: second })).status, 403);
  assert.equal((await call("/students/" + second + "/ai-consent", "PUT", { granted: true })).status, 200);
  const generated = await call(url, "POST", { studentId: second });
  assert.equal(generated.status, 201, generated.rawText);
  const draft = generated.data.result;
  assert.equal(draft.studentId, second);
  assert.equal(draft.status, "draft");
  assert.ok(draft.summary.includes(secondNote));
  assert.ok(!draft.summary.includes(firstNote));
  assert.deepEqual((await call("/students/" + first + "/ai/summaries")).data.summaries, []);

  assert.equal((await call(url, "PATCH", { studentId: first, id: draft.id, action: "approve" })).status, 403);
  const approveBody = { studentId: second, id: draft.id, action: "approve" };
  const approved = await call(url, "PATCH", approveBody);
  assert.equal(approved.status, 200, approved.rawText);
  assert.equal(approved.data.result.status, "approved");
  assert.equal((await call("/students/" + second + "/ai/summaries")).data.summaries[0].id, draft.id);

  const rejected = await call("/claims/" + secondClaim.id + "/review", "PATCH", {
    action: "edit", revision: secondClaim.revision, text: "Cần xem lại giả thiết", evidenceIds: secondClaim.evidenceIds,
  });
  assert.equal(rejected.status, 200, rejected.rawText);
  assert.deepEqual((await call("/students/" + second + "/ai/summaries")).data.summaries, []);
  assert.equal((await call(url, "PATCH", approveBody)).status, 409);
  assert.equal((await call("/students/" + second + "/ai-consent", "PUT", { granted: false })).status, 200);
  assert.equal((await call(url, "POST", { studentId: second })).status, 403);
});
