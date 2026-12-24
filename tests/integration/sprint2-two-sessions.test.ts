import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { PrismaClient } from "@prisma/client";
import { apiRequest, createSamplePng, loginTeacher, QA_BASE_URL, uid, uploadMinio } from "./helpers.js";

const options = {
  skip: process.env.RUN_ASSIGNMENT_ACCEPTANCE !== "1" &&
    "Requires RUN_ASSIGNMENT_ACCEPTANCE=1 and a disposable loopback QA stack.",
  timeout: 45_000,
};

type Student = { id: string; name: string; version: number };
type ClaimRef = { claimId: string; revision: number };
type Activity = { id: string; description: string; sourceClaimRefs: ClaimRef[]; isSourceStale: boolean };
type Session = {
  id: string;
  status: string;
  version: number;
  primaryStudentId: string;
  completedActivityIds: string[];
  Activity_sessionId_items: Activity[];
  RoomMember_sessionId_items: { studentId: string }[];
};
type Receipt = { submittedAt: string };
type Submission = { id: string; version: number; fileName: string };
type Assignment = {
  id: string;
  studentId: string;
  sessionId: string;
  link: string | null;
  closesAt: string;
  submission: Submission | null;
  claimRevision: number | null;
};
type WorkItem = {
  assignmentId: string;
  sessionId: string;
  sessionStatus: string;
  studentId: string;
  studentName: string;
  state: "waiting_submission" | "needs_review" | "reviewed" | "closed_unsubmitted";
  reason: "source_changed" | null;
  submissionId: string | null;
  submissionVersion: number | null;
  claimId: string | null;
  claimRevision: number | null;
};
type Claim = {
  id: string;
  studentId: string;
  sessionId: string;
  revision: number;
  status: string;
  text: string;
  evidenceIds: string[];
};
type ReviewInput = { text: string; support: string; submissionVersion: number; claimRevision?: number };

function call<T>(path: string, method = "GET", body?: object, token?: string, headers?: Record<string, string>) {
  return apiRequest<T>("/api/v1" + path, { method, body, token, headers });
}

function client(token: string) {
  return <T>(path: string, method = "GET", body?: object, headers?: Record<string, string>) =>
    call<T>(path, method, body, token, headers);
}

type Teacher = ReturnType<typeof client>;

function expect<T>(response: { status: number; data: T; rawText: string }, status: number, step: string): T {
  assert.equal(response.status, status, `${step}: ${response.rawText}`);
  return response.data;
}

function assertConflict(response: Awaited<ReturnType<typeof call>>, step: string) {
  const body = expect(response, 409, step) as { error: { code: string } };
  assert.equal(body.error.code, "VERSION_CONFLICT", step);
}

function assertLocal(base: URL) {
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname), "Use a disposable loopback stack");
}

async function teachers() {
  assertLocal(new URL(QA_BASE_URL));
  const [a, b] = await Promise.all([loginTeacher("teacher-a"), loginTeacher("teacher-b")]);
  return [client(a.token), client(b.token)] as const;
}

async function createStudent(teacher: Teacher, name: string, goal: string, status = "active") {
  return expect(await teacher<{ student: Student }>("/students", "POST", {
    name, goal, status, grade: "Lớp 9", subject: "Toán", strengths: [], gaps: [], notes: "",
  }), 201, "Create a synthetic pupil").student;
}

async function fixture(teacher: Teacher, withPeer = true) {
  const name = uid("Học sinh trùng tên Sprint 2");
  const student = await createStudent(teacher, name, "Ôn căn thức");
  const peer = withPeer ? await createStudent(teacher, name, "Ôn đường tròn") : null;
  if (peer) {
    assert.notEqual(student.id, peer.id);
    assert.equal(student.name, peer.name);
  }
  const consent = await teacher<{ state: string }>(`/students/${student.id}/ai-consent`, "PUT", { granted: false });
  assert.equal(expect(consent, 200, "Disable AI for this fixture").state, "revoked");
  const session = expect(await teacher<{ session: Session }>("/sessions", "POST", {
    studentIds: peer ? [student.id, peer.id] : [student.id],
    title: uid("Buổi nguồn Sprint 2"),
    goal: "Kiểm tra điều kiện căn bậc hai", sharedGoal: "Nộp bài từ nhà",
    date: new Date().toISOString().slice(0, 10), time: "19:00", duration: 45,
    tools: { board: true, upload: true, check: true, chat: true },
  }), 201, "Create a draft source session").session;
  assert.equal(session.status, "draft");
  return { student, peer, session };
}

async function assign(teacher: Teacher, session: Session, student: Student, closesAt?: string) {
  const assignment = expect(await teacher<{ assignment: Assignment }>(`/sessions/${session.id}/assignments`, "POST", {
    studentId: student.id, title: uid("Bài tập Sprint 2"), closesAt,
  }), 201, "Issue the assignment link").assignment;
  assert.ok(assignment.link);
  const token = new URL(assignment.link, QA_BASE_URL).searchParams.get("assignment");
  assert.ok(token);
  return { assignment, token };
}

function preview(token: string) {
  return call<{ receipt: Receipt | null }>("/assignment-intake/preview", "POST", { token });
}

async function stage(token: string) {
  const { buffer, ...file } = createSamplePng(uid("bai-lam-sprint-2"));
  const intent = expect(await call<{ uploadId: string; uploadUrl: string }>(
    "/assignment-intake/upload-intent", "POST", { token, ...file },
  ), 201, "Request an upload URL");
  assert.ok([200, 201, 204].includes(await uploadMinio(intent.uploadUrl, buffer)), "Stage the sample image");
  return { ...intent, buffer, file };
}

function submit(token: string, uploadId: string) {
  return call<{ receipt: Receipt }>("/assignment-intake/submit", "POST", { token, uploadId });
}

async function getAssignment(teacher: Teacher, id: string) {
  return expect(await teacher<{ assignment: Assignment }>(`/assignments/${id}`), 200, "Read the assignment").assignment;
}

async function submittedAssignment(teacher: Teacher, session: Session, student: Student) {
  const { assignment, token } = await assign(teacher, session, student);
  const { uploadId } = await stage(token);
  expect(await submit(token, uploadId), 201, "Finalize the pupil's file");
  const saved = await getAssignment(teacher, assignment.id);
  assert.ok(saved.submission);
  return { ...saved, submission: saved.submission };
}

function sendReview(teacher: Teacher, id: string, body: ReviewInput, key = randomUUID()) {
  return teacher<{ assignment: Assignment; claim: Claim }>(`/assignments/${id}/review`, "POST", body, {
    "Idempotency-Key": key,
  });
}

async function approve(teacher: Teacher, assignment: Assignment, text = "Cần viết điều kiện trước bước bình phương."): Promise<Claim> {
  assert.ok(assignment.submission);
  const response = await sendReview(teacher, assignment.id, {
    text, support: "DocLap", submissionVersion: assignment.submission.version,
    claimRevision: assignment.claimRevision ?? undefined,
  });
  assert.ok([200, 201].includes(response.status), response.rawText);
  assert.equal(response.data.claim.status, "approved");
  return response.data.claim;
}

async function changeEvidence(teacher: Teacher, claim: Claim) {
  const path = `/evidence/${claim.evidenceIds[0]}`;
  const { evidence } = expect(await teacher<{ evidence: { version: number } }>(path), 200, "Read evidence version");
  expect(await teacher(path, "PATCH", {
    status: "corrected", detail: uid("Kiểm tra: cần đối chiếu nguồn lại"),
  }, { "If-Match-Version": String(evidence.version) }), 200, "Correct the source observation");
}

async function queue(teacher: Teacher, id: string) {
  const { items } = expect(await teacher<{ items: WorkItem[] }>("/work-queue"), 200, "Read teacher work queue");
  const item = items.find((item) => item.assignmentId === id);
  assert.ok(item, `Assignment ${id} appears in the correct work queue`);
  return item;
}

async function history(teacher: Teacher, id: string) {
  return expect(await teacher<{ claims: Claim[] }>(`/students/${id}/history`), 200, "Read pupil profile").claims;
}

function ref(claim: Claim): ClaimRef {
  return { claimId: claim.id, revision: claim.revision };
}

function next(teacher: Teacher, student: Student, claimRefs: ClaimRef[], content = "Giải một ví dụ tương tự.") {
  return teacher<{ session: Session }>(`/students/${student.id}/next-session`, "POST", {
    title: uid("Buổi riêng Sprint 2"), claimRefs, content,
  });
}

function complete(teacher: Teacher, session: Session, activity: Activity, key = randomUUID()) {
  return teacher<{ session: Session }>(`/sessions/${session.id}/activities/${activity.id}/complete`, "POST", {
    version: session.version,
  }, { "Idempotency-Key": key });
}

test("T-INTAKE-001-POS: concurrent finalization and retry return the same receipt with AI off", options, async () => {
  const [teacher] = await teachers();
  const { student, session } = await fixture(teacher, false);
  const { assignment, token } = await assign(teacher, session, student);
  const { uploadId, buffer, file } = await stage(token);
  const attempts = await Promise.all([submit(token, uploadId), submit(token, uploadId)]);
  assert.deepEqual(attempts.map((result) => result.status).sort(), [200, 201]);
  const { receipt } = attempts[0].data;
  assert.ok(Number.isFinite(Date.parse(receipt.submittedAt)));
  assert.deepEqual(attempts[1].data.receipt, receipt);
  assert.deepEqual(expect(await submit(token, uploadId), 200, "Retry finalization").receipt, receipt);
  assert.deepEqual(expect(await preview(token), 200, "Reload the anonymous link").receipt, receipt);

  const saved = await getAssignment(teacher, assignment.id);
  const room = expect(await teacher<{ submissions: Submission[] }>(`/room/state?sessionId=${session.id}`), 200, "Read the source room's file list");
  assert.equal(room.submissions.length, 1);
  assert.equal(room.submissions[0].id, saved.submission?.id);
  assert.equal(room.submissions[0].fileName, file.fileName);
  const { readUrl } = expect(await teacher<{ readUrl: string }>(`/submissions/${room.submissions[0].id}/read-url`), 200, "Open original file");
  const original = await fetch(readUrl);
  assert.equal(original.status, 200);
  assert.deepEqual(Buffer.from(await original.arrayBuffer()), buffer);

  const late = await assign(teacher, session, student);
  const link = expect(await teacher<{ url: string }>(`/students/${student.id}/link`), 200, "Read the ordinary room link");
  const roomToken = new URL(link.url, QA_BASE_URL).searchParams.get("link");
  assert.ok(roomToken);
  expect(await teacher(`/sessions/${session.id}/start`, "POST", {}), 200, "Start the ordinary room");
  const { grant } = expect(await call<{ grant: { accessToken: string } }>("/room/link-join", "POST", {
    token: roomToken, sessionId: session.id, mode: "join",
  }), 200, "Join the ordinary room");
  expect(await teacher(`/sessions/${session.id}/end`, "POST", {}), 200, "End the ordinary room");
  const closedRoomWrite = await call(`/sessions/${session.id}/submissions`, "POST", {
    title: "Bài từ phòng đã đóng", answer: "Nộp sau khi phòng đóng",
  }, grant.accessToken);
  assert.ok([403, 409].includes(closedRoomWrite.status), "LIVE 005: a student cannot submit through a closed room");
  const lateUpload = await stage(late.token);
  expect(await submit(late.token, lateUpload.uploadId), 201, "The separate assignment link still takes submissions after the room ends");
});

test("T-INTAKE-001-NEG: revoked and expired links reject finalization and a link cannot submit a peer's staged file", options, async () => {
  const [teacher] = await teachers();
  const { student, peer, session } = await fixture(teacher);
  assert.ok(peer);
  const first = await assign(teacher, session, student);
  const sibling = await assign(teacher, session, peer);
  const staged = await stage(first.token);
  expect(await submit(sibling.token, staged.uploadId), 404, "A pupil cannot finish another assignment's upload");
  expect(await call("/assignment-intake/upload-intent", "POST", {
    ...staged.file, token: first.token, mimeType: "text/html",
  }), 400, "Reject unsupported file type");
  expect(await call("/assignment-intake/upload-intent", "POST", {
    ...staged.file, token: first.token, sizeBytes: 10 * 1024 * 1024 + 1,
  }), 400, "Reject oversized file");
  expect(await teacher(`/assignments/${first.assignment.id}/close`, "POST", {}), 200, "Close the link between upload and finalization");
  expect(await submit(first.token, staged.uploadId), 401, "Reject staged file after link is closed");
  expect(await preview(first.token), 401, "Reject closed links");
  expect(await preview("invalid-assignment-link"), 401, "Reject invalid links");
  assert.equal((await getAssignment(teacher, first.assignment.id)).submission, null);
  assert.equal((await getAssignment(teacher, sibling.assignment.id)).submission, null);

  const expiring = await assign(teacher, session, student, new Date(Date.now() + 5000).toISOString());
  const expiringUpload = await stage(expiring.token);
  await setTimeout(Math.max(0, Date.parse(expiring.assignment.closesAt) - Date.now() + 50));
  expect(await preview(expiring.token), 401, "Reject expired links");
  expect(await submit(expiring.token, expiringUpload.uploadId), 401, "Reject staged file after link expiry");
  assert.equal((await getAssignment(teacher, expiring.assignment.id)).submission, null);
});

test("T-WORK-001-POS: draft work remains reviewable after closing the link and returns to review when the source changes", options, async () => {
  const [teacher] = await teachers();
  const { student, session } = await fixture(teacher);
  const { assignment, token } = await assign(teacher, session, student);
  assert.equal((await queue(teacher, assignment.id)).state, "waiting_submission");
  const staged = await stage(token);
  expect(await submit(token, staged.uploadId), 201, "Submit while the source session is a draft");
  const incoming = await queue(teacher, assignment.id);
  assert.deepEqual([incoming.state, incoming.sessionStatus, incoming.studentId, incoming.studentName], [
    "needs_review", "draft", student.id, student.name,
  ]);
  assert.equal(incoming.sessionId, session.id);
  assert.ok(incoming.submissionId);
  expect(await teacher(`/assignments/${assignment.id}/close`, "POST", {}), 200, "Close the submitted link");
  assert.equal((await queue(teacher, assignment.id)).state, "needs_review", "A closed link keeps its submitted file reviewable");
  const claim = await approve(teacher, await getAssignment(teacher, assignment.id));
  const reviewed = await queue(teacher, assignment.id);
  assert.equal(reviewed.state, "reviewed");
  assert.equal(reviewed.claimId, claim.id);
  assert.equal(reviewed.claimRevision, claim.revision);
  await changeEvidence(teacher, claim);
  const reopened = await queue(teacher, assignment.id);
  assert.equal(reopened.state, "needs_review");
  assert.equal(reopened.reason, "source_changed");
});

test("T-WORK-001-NEG: closed unsubmitted rows are distinct and another workspace cannot open the item", options, async () => {
  const [teacher, other] = await teachers();
  const { student, session } = await fixture(teacher, false);
  const { assignment } = await assign(teacher, session, student);
  expect(await teacher(`/assignments/${assignment.id}/close`, "POST", {}), 200, "Close an unused link");
  const item = await queue(teacher, assignment.id);
  assert.equal(item.state, "closed_unsubmitted");
  assert.equal(item.submissionId, null);
  assert.equal(item.claimId, null);
  const { items } = expect(await other<{ items: WorkItem[] }>("/work-queue"), 200, "Read the other teacher's queue");
  assert.ok(items.every((item) => item.assignmentId !== assignment.id), "No queue item leaks to another workspace");
  expect(await other(`/assignments/${assignment.id}`), 403, "Deny a direct assignment request from another workspace");
});

test("T-REV-007-POS: re-review retains the claim and an idempotent retry writes one new revision for the correct pupil", options, async () => {
  const [teacher] = await teachers();
  const { student, peer, session } = await fixture(teacher);
  assert.ok(peer);
  const assignment = await submittedAssignment(teacher, session, student);
  const claim = await approve(teacher, assignment);
  await changeEvidence(teacher, claim);
  const latest = await getAssignment(teacher, assignment.id);
  assert.ok(latest.submission);
  assert.ok(latest.claimRevision && latest.claimRevision > claim.revision);
  const body = {
    text: "Kiểm lại bài gốc: học sinh đã nêu điều kiện sau khi được gợi ý.",
    support: "CoGoiY", submissionVersion: latest.submission.version, claimRevision: latest.claimRevision,
  };
  const key = randomUUID();
  const first = await sendReview(teacher, assignment.id, body, key);
  assert.ok([200, 201].includes(first.status), first.rawText);
  const repeat = await sendReview(teacher, assignment.id, body, key);
  assert.ok([200, 201].includes(repeat.status), repeat.rawText);
  assert.equal(first.data.claim.id, claim.id);
  assert.equal(first.data.claim.revision, latest.claimRevision + 1);
  assert.deepEqual(repeat.data.claim, first.data.claim);
  const { claims } = expect(await teacher<{
    claims: (Claim & { ClaimRevision_claimId_items: { revision: number }[] })[];
  }>(`/sessions/${session.id}/claims`), 200, "Inspect revision history");
  assert.equal(claims.length, 1);
  assert.equal(claims[0].ClaimRevision_claimId_items.filter(({ revision }) => revision === first.data.claim.revision).length, 1);
  assert.deepEqual((await history(teacher, student.id)).map(({ id, text }) => ({ id, text })), [{ id: claim.id, text: body.text }]);
  assert.deepEqual(await history(teacher, peer.id), []);
});

test("T-REV-007-NEG: stale tabs and source revisions cannot overwrite an approval or reassign a private submission", options, async () => {
  const [teacher, other] = await teachers();
  const { student, peer, session } = await fixture(teacher);
  assert.ok(peer);
  const assignment = await submittedAssignment(teacher, session, student);
  const base = { support: "DocLap", submissionVersion: assignment.submission.version };
  expect(await sendReview(other, assignment.id, { ...base, text: "Another workspace" }), 403, "Deny review by another teacher");
  const results = await Promise.all([
    sendReview(teacher, assignment.id, { ...base, text: "Nhận định tab 1" }),
    sendReview(teacher, assignment.id, { ...base, text: "Nhận định tab 2" }),
  ]);
  const winner = results.find(({ status }) => [200, 201].includes(status));
  const loser = results.find(({ status }) => status === 409);
  assert.ok(winner && loser, results.map(({ rawText }) => rawText).join("\n"));
  assertConflict(loser, "Only one of two tabs can review the same submission version");
  assert.equal((await history(teacher, student.id))[0]?.text, winner.data.claim.text);
  const current = await getAssignment(teacher, assignment.id);
  assert.ok(current.submission);
  expect(await teacher(`/submissions/${current.submission.id}/relabel`, "PATCH", {
    studentId: peer.id, sessionId: session.id, activityId: null,
  }, { "If-Match-Version": String(current.submission.version) }), 409, "A private link cannot be reassigned to the same-name pupil");
  assert.equal((await getAssignment(teacher, assignment.id)).studentId, student.id);
  assert.deepEqual(await history(teacher, peer.id), []);
  await changeEvidence(teacher, winner.data.claim);
  const latest = await getAssignment(teacher, assignment.id);
  assert.ok(latest.submission);
  assertConflict(await sendReview(teacher, assignment.id, {
    ...base, text: "Bản cũ", claimRevision: latest.claimRevision ?? undefined,
  }), "Reject a stale submission version even with a current claim revision");
  assertConflict(await sendReview(teacher, assignment.id, {
    ...base, submissionVersion: latest.submission.version, text: "Bản cũ", claimRevision: winner.data.claim.revision,
  }), "Reject a stale claim revision even with a current submission version");
  assert.ok(latest.claimRevision);
  await changeEvidence(teacher, winner.data.claim);
  assertConflict(await sendReview(teacher, assignment.id, {
    ...base, submissionVersion: latest.submission.version, text: "Đang duyệt lại", claimRevision: latest.claimRevision,
  }), "A second evidence correction invalidates a pending re-review");
  assert.deepEqual(await history(teacher, student.id), [], "The corrected source still requires re-review after both rejects");
});

test("T-PLAN-006-POS: an approved draft source yields a one-pupil plan and one completed reuse audit", options, async () => {
  const [teacher] = await teachers();
  const { student, peer, session } = await fixture(teacher);
  assert.ok(peer);
  const approved = await approve(teacher, await submittedAssignment(teacher, session, student));
  const plan = expect(await next(teacher, student, [ref(approved)]), 201, "Create a private plan using the current approved revision").session;
  assert.equal(plan.status, "draft");
  assert.equal(plan.primaryStudentId, student.id);
  assert.deepEqual(plan.RoomMember_sessionId_items.map(({ studentId }) => studentId), [student.id]);
  const [activity] = plan.Activity_sessionId_items;
  assert.deepEqual(activity.sourceClaimRefs, [ref(approved)]);
  assert.equal(activity.isSourceStale, false);
  const sourceSession = expect(await teacher<{ session: Session }>(`/sessions/${approved.sessionId}`), 200, "Confirm source session remains a draft").session;
  assert.equal(sourceSession.status, "draft");
  const completeKey = randomUUID();
  const first = expect(await complete(teacher, plan, activity, completeKey), 200, "Complete outside the teaching room").session;
  const retry = expect(await complete(teacher, plan, activity, completeKey), 200, "Retry after a missing response").session;
  const repeated = expect(await complete(teacher, first, activity), 200, "Repeat completion with the latest version").session;
  assert.deepEqual(first.completedActivityIds, [activity.id]);
  assert.deepEqual(retry.completedActivityIds, first.completedActivityIds);
  assert.deepEqual(repeated.completedActivityIds, first.completedActivityIds);
  assert.equal(repeated.version, first.version, "Duplicate completion does not update the session");

  const dbUrl = new URL(process.env.DATABASE_URL ?? "");
  assertLocal(dbUrl);
  assert.match(dbUrl.pathname, /(?:_|-)test$/, "Audit inspection requires the disposable test database");
  const prisma = new PrismaClient({ datasourceUrl: dbUrl.href });
  try {
    const audits = await prisma.auditLog.findMany({ where: { sessionId: plan.id, action: "activity.completed" } });
    assert.equal(audits.length, 1);
    const metadata = audits[0].metadata as { studentId: string; claimRefs: ClaimRef[] };
    assert.equal(metadata.studentId, student.id);
    assert.deepEqual(metadata.claimRefs, [ref(approved)]);
  } finally {
    await prisma.$disconnect();
  }

  const content = "Hoạt động soạn tay cho học sinh chưa có nhận định.";
  const manual = expect(await next(teacher, peer, [], content), 201, "Create a manual plan without selecting claims").session;
  assert.deepEqual(manual.RoomMember_sessionId_items.map(({ studentId }) => studentId), [peer.id]);
  assert.deepEqual(manual.Activity_sessionId_items[0].sourceClaimRefs, []);
  assert.equal(manual.Activity_sessionId_items[0].description, content);
});

test("T-PLAN-006-NEG: plans reject wrong pupil, workspace, stale revision and stale completion", options, async () => {
  const [teacher, other] = await teachers();
  const { student, peer, session } = await fixture(teacher);
  assert.ok(peer);
  const approval = await approve(teacher, await submittedAssignment(teacher, session, student));
  const approvedRef = ref(approval);
  const foreign = await fixture(other, false);
  const foreignClaim = await approve(other, await submittedAssignment(other, foreign.session, foreign.student));
  const archived = await createStudent(teacher, uid("Học sinh đã lưu trữ"), "", "archived");

  expect(await next(other, student, []), 403, "Another workspace cannot create the pupil's session");
  assertConflict(await next(teacher, student, [ref(foreignClaim)]), "Reject references from another workspace");
  assertConflict(await next(teacher, peer, [approvedRef]), "Reject another pupil's recognition despite identical names");
  expect(await next(teacher, archived, []), 403, "Reject an archived pupil");
  assertConflict(await next(teacher, student, [{ ...approvedRef, revision: approvedRef.revision + 1 }]), "Reject a wrong revision");

  const plan = expect(await next(teacher, student, [approvedRef]), 201, "Create a plan before its source changes").session;
  const [activity] = plan.Activity_sessionId_items;
  expect(await complete(other, plan, activity), 403, "Another workspace cannot complete the activity");
  const unrelated = expect(await next(teacher, peer, []), 201, "Create a separate private plan").session;
  expect(await complete(teacher, plan, unrelated.Activity_sessionId_items[0]), 404, "The activity must belong to the requested session");
  const updated = expect(await teacher<{ session: Session }>(`/sessions/${plan.id}`, "PATCH", {
    title: uid("Buổi riêng cập nhật"),
  }, { "If-Match-Version": String(plan.version) }), 200, "Update the plan in another tab").session;
  assert.ok(updated.version > plan.version);
  assertConflict(await complete(teacher, plan, activity), "Reject the old plan version before completion");
  await changeEvidence(teacher, approval);
  const refreshed = expect(await teacher<{ session: Session }>(`/sessions/${plan.id}`), 200, "Reload the plan after source correction").session;
  assert.equal(refreshed.Activity_sessionId_items[0].isSourceStale, true);
  assertConflict(await next(teacher, student, [{ ...approvedRef, revision: approvedRef.revision + 1 }]), "Reject a pending claim at its current revision");
  assertConflict(await complete(teacher, refreshed, activity), "Refuse reuse when source was corrected after preparation");
  const saved = expect(await teacher<{ session: Session }>(`/sessions/${plan.id}`), 200, "Reload after the rejected completion").session;
  assert.deepEqual(saved.completedActivityIds, []);
});

test("T-PLAN-006-ROOM: teaching continues with a stale source, and only a current source counts as reuse", options, async () => {
  const [teacher] = await teachers();
  const { student, session } = await fixture(teacher, false);
  const dbUrl = new URL(process.env.DATABASE_URL ?? "");
  assertLocal(dbUrl);
  const prisma = new PrismaClient({ datasourceUrl: dbUrl.href });
  const reuse = (id: string) => prisma.auditLog.count({ where: { sessionId: id, action: "activity.completed" } });
  const load = async (id: string) => expect(await teacher<{ session: Session }>(`/sessions/${id}`), 200, "Read the plan").session;
  const mark = async (id: string, route: "" | "/classroom", completedActivityIds: string[]) =>
    teacher(`/sessions/${id}${route}`, "PATCH", { completedActivityIds }, { "If-Match-Version": String((await load(id)).version) });
  try {
    const claim = await approve(teacher, await submittedAssignment(teacher, session, student));
    const current = expect(await next(teacher, student, [ref(claim)]), 201, "Plan taught before the source changes").session;
    const stale = expect(await next(teacher, student, [ref(claim)]), 201, "Plan whose source changes").session;
    const [currentActivity] = current.Activity_sessionId_items;
    const [staleActivity] = stale.Activity_sessionId_items;

    expect(await teacher(`/sessions/${current.id}/start`, "POST", {}), 200, "Teach the first plan");
    expect(await mark(current.id, "/classroom", [currentActivity.id]), 200, "Mark a current activity in the room");
    expect(await mark(current.id, "/classroom", []), 200, "Undo the mark");
    expect(await mark(current.id, "", [currentActivity.id]), 200, "Mark it again");
    assert.equal(await reuse(current.id), 1, "Repeated marks count one reuse");
    expect(await teacher(`/sessions/${current.id}/end`, "POST", {}), 200, "End the first plan");

    await changeEvidence(teacher, claim);
    for (const route of ["", "/classroom"] as const)
      assertConflict(await mark(stale.id, route, [staleActivity.id]), `Outside a live session, PATCH${route} requires the source to be handled`);
    assert.deepEqual((await load(stale.id)).completedActivityIds, []);

    expect(await teacher(`/sessions/${stale.id}/start`, "POST", {}), 200, "Teach the second plan");
    const room = expect(await teacher<{ session: Session }>(`/room/state?sessionId=${stale.id}`), 200, "Read the room").session;
    assert.equal(room.Activity_sessionId_items[0].isSourceStale, true, "The room can warn the tutor");
    expect(await mark(stale.id, "/classroom", [staleActivity.id]), 200, "Teaching is not interrupted");
    assert.deepEqual((await load(stale.id)).completedActivityIds, [staleActivity.id]);
    assert.equal(await reuse(stale.id), 0, "A stale source is not counted as reuse");
    expect(await teacher(`/sessions/${stale.id}/end`, "POST", {}), 200, "End the second plan");
  } finally {
    await prisma.$disconnect();
  }
});

test("T-REV-007-SUPPORT: re-review keeps the recorded support level unless the tutor changes it", options, async () => {
  const [teacher] = await teachers();
  const { student, session } = await fixture(teacher, false);
  type Reviewed = Assignment & { submission: Submission & { support: string } };
  const review = async (id: string, support?: string) => {
    const { submission, claimRevision } = await getAssignment(teacher, id);
    assert.ok(submission);
    const result = expect(await teacher<{ assignment: Reviewed; claim: Claim }>(`/assignments/${id}/review`, "POST", {
      text: uid("Nhận định"), support, submissionVersion: submission.version, claimRevision: claimRevision ?? undefined,
    }), 200, "Review the submission");
    return { support: result.assignment.submission.support, claim: result.claim };
  };
  const { id } = await submittedAssignment(teacher, session, student);
  const first = await review(id, "CoGoiY");
  assert.equal(first.support, "CoGoiY");
  await changeEvidence(teacher, first.claim);
  const kept = await review(id);
  assert.equal(kept.support, "CoGoiY");
  await changeEvidence(teacher, kept.claim);
  assert.equal((await review(id, "DocLap")).support, "DocLap");
  const fresh = await submittedAssignment(teacher, session, student);
  assert.equal((await review(fresh.id)).support, "ChuaRo", "A first review without a choice is recorded as unclear");
});
