import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  apiRequest,
  createSamplePng,
  loginTeacher,
  QA_BASE_URL,
  uid,
  uploadMinio,
  type ApiResponse,
} from "./helpers.js";

type Claim = {
  id: string;
  studentId: string;
  text: string;
  status: string;
  evidenceIds: string[];
};

type Assignment = {
  id: string;
  sessionId: string;
  studentId: string;
  link: string | null;
  submission: null | { id: string; fileName: string };
};

type Receipt = { submittedAt: string };
type AssignmentPreview = { title: string; closesAt: string; receipt: Receipt | null };
type Session = { id: string; status: string };
type Student = { id: string; name: string; aiConsentAt: string | null; aiConsentRevokedAt: string | null };
const skip = process.env.RUN_ASSIGNMENT_ACCEPTANCE !== "1" &&
  "Requires RUN_ASSIGNMENT_ACCEPTANCE=1 and QA_BASE_URL for a disposable local stack.";

function expectStatus<T>(response: ApiResponse<T>, status: number, step: string): T {
  assert.equal(response.status, status, step);
  return response.data;
}

function localBase() {
  const base = new URL(QA_BASE_URL);
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname), "Use a disposable loopback stack");
  return base;
}

async function addStudent(token: string, name: string, goal: string) {
  const response = await apiRequest<{ student: Student }>("/api/v1/students", {
    method: "POST",
    token,
    body: {
      name,
      grade: "Lớp 9",
      subject: "Toán",
      goal,
      strengths: [],
      gaps: [],
      notes: "",
      status: "active",
    },
  });
  return expectStatus(response, 201, "Create a student in the test workspace").student;
}

async function createDraft(token: string, studentIds: string[]) {
  const response = await apiRequest<{ session: Session }>("/api/v1/sessions", {
    method: "POST",
    token,
    body: {
      studentIds,
      title: uid("Ôn tập Toán Sprint 1"),
      goal: "Kiểm tra điều kiện căn bậc hai",
      sharedGoal: "Nộp bài ở nhà",
      date: new Date().toISOString().slice(0, 10),
      time: "19:00",
      duration: 45,
      tools: { board: true, upload: true, check: true, chat: true },
    },
  });
  const session = expectStatus(response, 201, "Create a session without starting it").session;
  assert.equal(session.status, "draft");
  return session;
}

test("Sprint 1: submit outside a room with AI off, review the original, and update the correct same-name profile", {
  skip,
  timeout: 45_000,
}, async (context) => {
  const base = localBase();
  const teacher = await loginTeacher("teacher-a");
  const otherTeacher = await loginTeacher("teacher-b");
  const name = uid("Học sinh trùng tên Sprint 1");
  const student = await addStudent(teacher.token, name, "Ôn căn bậc hai");
  const sameName = await addStudent(teacher.token, name, "Ôn đường tròn");
  assert.equal(student.name, sameName.name);
  assert.notEqual(student.id, sameName.id);

  const consent = await apiRequest<{ state: string }>(`/api/v1/students/${student.id}/ai-consent`, {
    method: "PUT",
    token: teacher.token,
    body: { granted: false },
  });
  assert.equal(expectStatus(consent, 200, "Switch off student AI consent").state, "revoked");
  const session = await createDraft(teacher.token, [student.id, sameName.id]);

  const assignmentPath = `/api/v1/sessions/${session.id}/assignments`;
  const title = uid("Câu 1 · Điều kiện căn thức");
  const createKey = randomUUID();
  function assign(studentId: string, taskTitle: string, key: string) {
    return apiRequest<{ assignment: Assignment }>(assignmentPath, {
      method: "POST",
      token: teacher.token,
      headers: { "Idempotency-Key": key },
      body: { studentId, title: taskTitle },
    });
  }
  const assigned = expectStatus(await assign(student.id, title, createKey), 201, "Create first assignment").assignment;
  const replayedCreation = await assign(student.id, title, createKey);
  assert.ok([200, 201].includes(replayedCreation.status), "Repeat creation returns the existing assignment");
  assert.equal(replayedCreation.data.assignment.id, assigned.id);
  const otherAssignment = expectStatus(
    await assign(sameName.id, "Ôn đường tròn", randomUUID()), 201, "Create separate assignment for same-name student",
  ).assignment;
  assert.notEqual(otherAssignment.id, assigned.id);
  assert.equal(assigned.studentId, student.id);
  assert.equal(otherAssignment.studentId, sameName.id);
  assert.equal(assigned.sessionId, session.id);

  function linkToken(assignment: Assignment) {
    assert.ok(assignment.link, "An open assignment has a student link");
    const token = new URL(assignment.link, base).searchParams.get("assignment");
    assert.ok(token, "Student link contains a submission token");
    return token;
  }
  const token = linkToken(assigned);
  const otherToken = linkToken(otherAssignment);
  assert.ok(token !== otherToken, "Same-name students receive independent links");

  function preview(link: string) {
    return apiRequest<AssignmentPreview>("/api/v1/assignment-intake/preview", {
      method: "POST",
      body: { token: link },
    });
  }
  const before = expectStatus(await preview(token), 200, "Open the link anonymously while the session is a draft");
  assert.equal(before.title, title);
  assert.equal(before.receipt, null);
  assert.ok(Date.parse(before.closesAt) > Date.now());
  assert.deepEqual(Object.keys(before).sort(), ["closesAt", "receipt", "title"], "Student preview has no private profile fields");

  const { buffer, ...imageMeta } = createSamplePng("bai-lam-toan-sprint-1");
  const intent = expectStatus(
    await apiRequest<{ uploadId: string; uploadUrl: string }>("/api/v1/assignment-intake/upload-intent", {
      method: "POST",
      body: { token, ...imageMeta },
    }),
    201,
    "Request a private upload target with only the assignment token",
  );
  const uploaded = await uploadMinio(intent.uploadUrl, buffer);
  assert.ok([200, 201, 204].includes(uploaded), "Upload the synthetic image to private storage");

  function submit() {
    return apiRequest<{ receipt: Receipt }>("/api/v1/assignment-intake/submit", {
      method: "POST",
      body: { token, uploadId: intent.uploadId },
    });
  }
  const submitted = await submit();
  assert.ok([200, 201].includes(submitted.status), "Submit without an active room or AI consent");
  assert.ok(Number.isFinite(Date.parse(submitted.data.receipt.submittedAt)));
  const repeated = await submit();
  assert.ok([200, 201].includes(repeated.status), "Retry an acknowledged submission");
  assert.deepEqual(repeated.data.receipt, submitted.data.receipt, "Retry keeps the original receipt timestamp");
  assert.deepEqual(expectStatus(await preview(token), 200, "Refresh in a new anonymous request").receipt, submitted.data.receipt);
  assert.equal(expectStatus(await preview(otherToken), 200, "Open the same-name peer's link").receipt, null);
  context.diagnostic("Independent upload, receipt after refresh, and stable retry verified.");

  function assignments(token: string) {
    return apiRequest<{ assignments: Assignment[] }>(assignmentPath, { token });
  }
  const listed = expectStatus(await assignments(teacher.token), 200, "Find the submission in the teacher workspace");
  const saved = listed.assignments.find((item) => item.id === assigned.id);
  assert.equal(listed.assignments.length, 2);
  assert.equal(saved?.studentId, student.id);
  assert.ok(saved?.submission);
  assert.equal(saved.submission.fileName, imageMeta.fileName);
  assert.equal(listed.assignments.find((item) => item.id === otherAssignment.id)?.submission, null);
  const denied = await assignments(otherTeacher.token);
  assert.ok([403, 404].includes(denied.status), "Another teacher cannot list these assignments");

  const readPath = `/api/v1/submissions/${saved.submission.id}/read-url`;
  const source = expectStatus(
    await apiRequest<{ readUrl: string; fileName: string; version: number }>(readPath, { token: teacher.token }),
    200,
    "Open the original source as the assigned teacher",
  );
  assert.equal(source.fileName, imageMeta.fileName);
  const original = await fetch(source.readUrl);
  assert.equal(original.status, 200);
  assert.deepEqual(Buffer.from(await original.arrayBuffer()), buffer);
  assert.equal((await apiRequest(readPath, { token: otherTeacher.token })).status, 403);

  function history(studentId: string) {
    return apiRequest<{ claims: Claim[] }>(`/api/v1/students/${studentId}/history`, { token: teacher.token });
  }
  assert.deepEqual(expectStatus(await history(student.id), 200, "Read profile before approval").claims, []);
  const text = "Cần viết điều kiện của căn thức trước khi bình phương.";
  const reviewPath = `/api/v1/assignments/${assigned.id}/review`;
  const reviewKey = randomUUID();
  function review() {
    return apiRequest<{ claim: Claim }>(reviewPath, {
      method: "POST",
      token: teacher.token,
      headers: { "Idempotency-Key": reviewKey },
      body: { text, support: "DocLap", submissionVersion: source.version },
    });
  }
  const approved = await review();
  assert.ok([200, 201].includes(approved.status), "Approve a source-bound manual note while AI is off");
  assert.equal(approved.data.claim.status, "approved");
  assert.equal(approved.data.claim.studentId, student.id);
  const reviewedAgain = await review();
  assert.ok([200, 201].includes(reviewedAgain.status), "Retry review without duplicating it");
  assert.equal(reviewedAgain.data.claim.id, approved.data.claim.id);

  const approvedHistory = expectStatus(await history(student.id), 200, "Reload the correct student profile");
  assert.equal(approvedHistory.claims.length, 1);
  assert.equal(approvedHistory.claims[0].text, text);
  assert.deepEqual(expectStatus(await history(sameName.id), 200, "Reload the same-name peer profile").claims, []);
  const [evidenceId] = approvedHistory.claims[0].evidenceIds;
  assert.ok(evidenceId);
  const evidence = expectStatus(
    await apiRequest<{ evidence: { kind: string; sourceType: string; sourceId: string; studentId: string } }>(
      `/api/v1/evidence/${evidenceId}`, { token: teacher.token },
    ),
    200,
    "Open the approved claim's evidence",
  ).evidence;
  assert.equal(evidence.kind, "BaiLam");
  assert.equal(evidence.sourceType, "submission");
  assert.equal(evidence.sourceId, saved.submission.id);
  assert.equal(evidence.studentId, student.id);
  context.diagnostic("Original source by bytes, manual consent-off approval, and isolation by student ID verified.");

  assert.equal((await apiRequest(`/api/v1/assignments/${otherAssignment.id}/close`, {
    method: "POST", token: teacher.token, body: {},
  })).status, 200);
  assert.equal((await preview(otherToken)).status, 401, "Revoked student links no longer allow preview");
  const stillDraft = await apiRequest<{ session: { status: string } }>(`/api/v1/sessions/${session.id}`, { token: teacher.token });
  assert.equal(expectStatus(stillDraft, 200, "Confirm independent workflow did not start the room").session.status, "draft");
});

test("Sprint 1: the fixed student link still joins an ordinary class without granting AI consent", {
  skip,
  timeout: 20_000,
}, async () => {
  const base = localBase();
  const teacher = await loginTeacher("teacher-a");
  const student = await addStudent(teacher.token, uid("Học sinh dùng link lớp"), "Vào lớp khi AI tắt");
  const session = await createDraft(teacher.token, [student.id]);
  const { url } = expectStatus(await apiRequest<{ url: string }>(
    `/api/v1/students/${student.id}/link`, { token: teacher.token },
  ), 200, "Read fixed link as teacher");
  const token = new URL(url, base).searchParams.get("link");
  assert.ok(token);

  const start = await apiRequest(`/api/v1/sessions/${session.id}/start`, {
    method: "POST", token: teacher.token, body: {},
  });
  assert.equal(start.status, 200, "Start the separate ordinary-class fixture");
  try {
    const joined = expectStatus(await apiRequest<{
      grant: { accessToken: string; memberState: string; studentId: string };
    }>("/api/v1/room/link-join", {
      method: "POST",
      body: { token, sessionId: session.id, mode: "join" },
    }), 200, "Join using fixed link without supplying any AI opt-in");
    assert.equal(joined.grant.memberState, "joined");
    assert.equal(joined.grant.studentId, student.id);
    const room = expectStatus(
      await apiRequest<{ session: Session }>("/api/v1/room/state", { token: joined.grant.accessToken }),
      200,
      "Read the room as an ordinary participant",
    );
    assert.equal(room.session.id, session.id);
    assert.equal(room.session.status, "live");
    const students = expectStatus(await apiRequest<{ students: Student[] }>(
      `/api/v1/students?q=${encodeURIComponent(student.name)}`, { token: teacher.token },
    ), 200, "Reload the student record after the join");
    const after = students.students.find(({ id }) => id === student.id);
    assert.ok(after);
    assert.equal(after.aiConsentAt, null, "Participating in class does not opt in to AI");
    assert.equal(after.aiConsentRevokedAt, null, "An unset AI decision stays unset");
  } finally {
    const end = await apiRequest(`/api/v1/sessions/${session.id}/end`, {
      method: "POST", token: teacher.token, body: {},
    });
    assert.equal(end.status, 200);
  }
});
