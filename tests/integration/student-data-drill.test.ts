import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { SignJWT } from "jose";
import { Client } from "minio";

const LOCAL_POSTGRES = "postgresql://copilot:copilot_local_only@127.0.0.1:55432/postgres";
const LOCAL_MINIO_PORT = "59000";
const expectedPdf = Buffer.from("%PDF-1.4\nSynthetic privacy drill A\n%%EOF\n");
const otherPdf = Buffer.from("%PDF-1.4\nSynthetic privacy drill B\n%%EOF\n");
const digest = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");

async function fixture(db: PrismaClient, teacherId: string, marker: string, pdf: Buffer) {
  const student = await db.student.create({ data: {
    teacherId, name: "Học sinh trùng tên", grade: "9", subject: "Toán", goal: marker,
    notes: "Private tutor note " + marker, strengths: [], gaps: [], initials: "HS", color: "violet",
  } });
  const session = await db.session.create({ data: {
    teacherId, primaryStudentId: student.id, title: marker, goal: "", sharedGoal: "", date: "2026-12-22",
    time: "10:00", duration: 45, status: "ended", tools: {}, completedActivityIds: [], dismissedSuggestionIds: [],
  } });
  const member = await db.roomMember.create({ data: { sessionId: session.id, studentId: student.id } });
  const storageKey = `${teacherId}/assignment-verified/${randomUUID()}`;
  const submission = await db.submission.create({ data: {
    sessionId: session.id, studentId: student.id, title: marker, answer: "", storageKey,
    fileName: "sample.pdf", mimeType: "application/pdf", sizeBytes: pdf.length,
    status: "reviewed", finalFeedback: "Final feedback " + marker,
  } });
  const evidence = await db.evidence.create({ data: {
    sessionId: session.id, studentId: student.id, kind: "GhiChu", title: marker, detail: "Source " + marker,
    support: "DocLap", sourceType: "note", sourceVersion: 1, createdBy: teacherId,
  } });
  await db.evidenceRevision.create({ data: {
    evidenceId: evidence.id, version: 1, detail: evidence.detail, support: evidence.support,
    studentId: student.id, sessionId: session.id, sourceType: "note", sourceVersion: 1,
    status: "active", changedBy: teacherId,
  } });
  const claim = await db.claim.create({ data: {
    sessionId: session.id, studentId: student.id, status: "approved", evidenceIds: [evidence.id],
    text: "Approved claim " + marker, reviewedAt: new Date(), reviewedBy: teacherId,
  } });
  await db.claimRevision.create({ data: {
    claimId: claim.id, revision: 1, text: claim.text, evidenceIds: claim.evidenceIds,
    status: claim.status, actorId: teacherId,
  } });
  const assignment = await db.assignmentIntake.create({ data: {
    sessionId: session.id, studentId: student.id, roomMemberId: member.id, title: marker,
    closesAt: new Date(Date.now() + 86_400_000),
  } });
  const staged = await db.uploadIntent.create({ data: {
    teacherId, studentId: student.id, sessionId: session.id, assignmentId: assignment.id,
    purpose: "assignment", storageKey: `${teacherId}/assignment-staged/${randomUUID()}`,
    fileName: "staged.pdf", mimeType: "application/pdf", sizeBytes: pdf.length, sha256: digest(pdf),
    expiresAt: new Date(Date.now() + 600_000),
  } });
  await db.assignmentIntake.update({ where: { id: assignment.id }, data: {
    submissionId: submission.id, submittedUploadId: staged.id, claimId: claim.id,
  } });
  await db.aIRequest.create({ data: {
    sessionId: session.id, studentId: student.id, kind: "session_summary", prompt: "Hidden prompt " + marker,
    promptVersion: "1", responseText: "Hidden AI response " + marker, contextSummary: "",
    provider: "mock", model: "fake", modelVersion: "1", status: "ready", actorId: teacherId,
  } });
  const invite = await db.invite.create({ data: {
    sessionId: session.id, studentId: student.id, tokenHash: digest(randomUUID()), maskedHint: "synthetic",
    expiresAt: new Date(Date.now() + 86_400_000), createdBy: teacherId,
  } });
  const grant = await db.studentRoomSession.create({ data: {
    teacherId, sessionId: session.id, studentId: student.id, memberId: member.id, inviteId: invite.id,
    displayName: student.name, refreshTokenHash: digest(randomUUID()), expiresAt: invite.expiresAt,
  } });
  return { student, session, member, submission, claim, evidence, assignment, staged, invite, grant, keys: [storageKey, staged.storageKey] };
}

// A fixture-only rehearsal, using rows and keys this test generated in isolated stores.
async function purgeFixtureRows(db: PrismaClient, target: Awaited<ReturnType<typeof fixture>>) {
  const studentId = target.student.id;
  const sessionId = target.session.id;
  await db.$transaction(async (tx) => {
    // Only the owner of these disposable databases performs this rehearsal.
    // Restore the revision protections atomically. The audit trigger stays active.
    await tx.$executeRaw`ALTER TABLE "ClaimRevision" DISABLE TRIGGER claim_revision_immutable`;
    await tx.$executeRaw`ALTER TABLE "EvidenceRevision" DISABLE TRIGGER evidence_revision_immutable`;
    await tx.studentRoomSession.deleteMany({ where: { id: target.grant.id, studentId, sessionId } });
    await tx.invite.deleteMany({ where: { id: target.invite.id, studentId, sessionId } });
    await tx.uploadIntent.deleteMany({ where: { id: target.staged.id, studentId, sessionId } });
    await tx.assignmentIntake.deleteMany({ where: { id: target.assignment.id, studentId, sessionId } });
    await tx.aIRequest.deleteMany({ where: { studentId, sessionId } });
    await tx.claimRevision.deleteMany({ where: { claimId: target.claim.id } });
    await tx.claim.deleteMany({ where: { id: target.claim.id, studentId, sessionId } });
    await tx.evidenceRevision.deleteMany({ where: { evidenceId: target.evidence.id, studentId, sessionId } });
    await tx.evidence.deleteMany({ where: { id: target.evidence.id, studentId, sessionId } });
    await tx.submission.deleteMany({ where: { id: target.submission.id, studentId, sessionId } });
    await tx.roomMember.deleteMany({ where: { id: target.member.id, studentId, sessionId } });
    await tx.session.deleteMany({ where: { id: sessionId, primaryStudentId: studentId, teacherId: target.student.teacherId } });
    await tx.student.deleteMany({ where: { id: studentId, teacherId: target.student.teacherId } });
    await tx.$executeRaw`ALTER TABLE "EvidenceRevision" ENABLE TRIGGER evidence_revision_immutable`;
    await tx.$executeRaw`ALTER TABLE "ClaimRevision" ENABLE TRIGGER claim_revision_immutable`;
  });
}

test("DATA 001 · isolated synthetic export, deletion retry, and pre-deletion backup replay", {
  skip: process.env.RUN_STUDENT_DATA_DRILL !== "1" && "Set RUN_STUDENT_DATA_DRILL=1 with local PostgreSQL and MinIO",
  timeout: 90_000,
}, async (t) => {
  const base = new URL(process.env.DATA_DRILL_DATABASE_URL || LOCAL_POSTGRES);
  assert.equal(base.protocol, "postgresql:");
  assert.equal(base.hostname, "127.0.0.1");
  assert.equal(base.pathname, "/postgres");
  assert.equal(base.search, "");
  const container = process.env.DATA_DRILL_POSTGRES_CONTAINER;
  assert.match(container ?? "", /^[a-zA-Z0-9][a-zA-Z0-9_.-]+$/);
  const postgresMapping = execFileSync("docker", ["port", container!, "5432/tcp"], { encoding: "utf8" }).trim();
  assert.equal(postgresMapping, `127.0.0.1:${base.port}`);

  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const activeDb = `copilot_data_drill_${suffix}`;
  const restoreDb = `copilot_data_restore_${suffix}`;
  const activeBucket = `copilot-data-drill-${suffix}`;
  const restoreBucket = `copilot-data-restore-${suffix}`;
  const minioPort = process.env.DATA_DRILL_MINIO_PORT || LOCAL_MINIO_PORT;
  const accessKey = process.env.DATA_DRILL_MINIO_ACCESS_KEY || "copilotlocal";
  const secretKey = process.env.DATA_DRILL_MINIO_SECRET_KEY || "copilot_local_only";
  const minio = new Client({ endPoint: "127.0.0.1", port: Number(minioPort), useSSL: false, accessKey, secretKey });

  const url = (database: string) => new URL(`/${database}`, base).toString();
  const admin = new PrismaClient({ datasourceUrl: base.toString() });
  t.after(() => admin.$disconnect());
  for (const database of [activeDb, restoreDb]) {
    await admin.$executeRawUnsafe(`CREATE DATABASE "${database}"`);
    t.after(async () => {
      const cleanup = new PrismaClient({ datasourceUrl: base.toString() });
      try { await cleanup.$executeRawUnsafe(`DROP DATABASE "${database}" WITH (FORCE)`); }
      finally { await cleanup.$disconnect(); }
    });
  }
  for (const bucket of [activeBucket, restoreBucket]) {
    await minio.makeBucket(bucket);
    t.after(async () => {
      for await (const object of minio.listObjects(bucket, "", true)) {
        assert.ok(object.name);
        await minio.removeObject(bucket, object.name);
      }
      await minio.removeBucket(bucket);
    });
  }
  Object.assign(process.env, {
    APP_MODE: "test", DATABASE_URL: url(activeDb), MINIO_ENDPOINT: "127.0.0.1", MINIO_PORT: minioPort,
    MINIO_PUBLIC_ENDPOINT: "127.0.0.1", MINIO_PUBLIC_PORT: minioPort, MINIO_PUBLIC_USE_SSL: "false",
    MINIO_USE_SSL: "false", MINIO_ACCESS_KEY: accessKey, MINIO_SECRET_KEY: secretKey, MINIO_BUCKET: activeBucket,
    ENABLE_STUDENT_DATA_EXPORT: "true",
  });
  execFileSync(process.execPath, [fileURLToPath(import.meta.resolve("prisma/build/index.js")), "migrate", "deploy"], { env: process.env });
  const { db } = await import("../../server/context.js");
  const { createApp } = await import("../../server/app.js");
  const { signStudentAccess } = await import("../../server/routes/classroom.js");
  t.after(() => db.$disconnect());

  async function teacher(account: string) {
    const created = await db.teacherOAuthIdentity.create({ data: {
      provider: "mock", providerSubject: account,
      teacherIdRef: { create: { email: `${account}@example.invalid`, name: account, workspaceId: randomUUID() } },
    }, include: { teacherIdRef: true } });
    return created.teacherIdRef;
  }
  const owner = await teacher("teacher-a");
  const otherTeacher = await teacher("teacher-b");
  const first = await fixture(db, owner.id, "Synthetic A", expectedPdf);
  const second = await fixture(db, owner.id, "Synthetic B", otherPdf);
  const third = await fixture(db, otherTeacher.id, "Synthetic C", otherPdf);
  for (const [data, bytes] of [[first, expectedPdf], [second, otherPdf], [third, otherPdf]] as const) {
    for (const key of data.keys) await minio.putObject(activeBucket, key, bytes);
  }

  const origin = "http://127.0.0.1";
  const config = { mode: "test" as const, origin, allowedOrigins: [origin], jwtSecret: new TextEncoder().encode(randomUUID()) };
  const server = createApp(config).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => { server.close(); await once(server, "close"); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}/api/v1`;
  async function request(path: string, options?: RequestInit, token?: string) {
    const headers = new Headers(options?.headers);
    headers.set("Origin", origin);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return fetch(`${baseUrl}${path}`, { ...options, headers });
  }
  async function login(account: string) {
    const response = await request("/auth/mock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ account }) });
    assert.equal(response.status, 200);
    return (await response.json()).accessToken as string;
  }
  const [ownerToken, otherToken] = await Promise.all([login("teacher-a"), login("teacher-b")]);
  const studentToken = await signStudentAccess(config, {
    teacherId: owner.id, sessionId: first.session.id, studentId: first.student.id,
    grantId: first.grant.id, memberId: first.member.id,
  });
  const supportToken = await new SignJWT({ sid: randomUUID() }).setProtectedHeader({ alg: "HS256" })
    .setIssuer("teaching-copilot").setAudience("support").setSubject(randomUUID()).setExpirationTime("5m").sign(config.jwtSecret);
  const requestRef = randomUUID();
  const idempotencyKey = randomUUID();
  let exportId: string = randomUUID();
  const exportPath = (studentId: string) => `/students/${studentId}/data-export`;
  const filePath = (studentId: string, fileId: string) => `${exportPath(studentId)}/files/${fileId}`;
  const firstExport = (token?: string, reference: string = requestRef, key = idempotencyKey) => request(exportPath(first.student.id), {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify({ requestRef: reference }),
  }, token);
  const file = (studentId: string, submissionId: string, token: string, reference = requestRef) => request(filePath(studentId, submissionId), {
    headers: { "X-Data-Request-Ref": reference, "X-Data-Export-Id": exportId },
  }, token);

  for (const actor of [undefined, studentToken, supportToken]) assert.equal((await firstExport(actor)).status, 401);
  assert.equal((await firstExport(otherToken)).status, 404);
  assert.equal((await firstExport(ownerToken, "invalid-reference")).status, 400);
  assert.equal((await file(first.student.id, first.submission.id, ownerToken)).status, 404);
  const exported = await firstExport(ownerToken);
  assert.equal(exported.status, 200, exported.status === 200 ? undefined : await exported.text());
  assert.equal(exported.headers.get("Cache-Control"), "no-store");
  const body = await exported.json();
  exportId = body.exportId;
  assert.equal(body.profile.id, first.student.id);
  assert.equal(body.profile.name, second.student.name);
  assert.deepEqual(body.sessions.map((row: { id: string }) => row.id), [first.session.id]);
  assert.deepEqual(body.assignments.map((row: { id: string }) => row.id), [first.assignment.id]);
  assert.deepEqual(body.submissions.map((row: { id: string }) => row.id), [first.submission.id]);
  assert.deepEqual(body.approvedClaims.map((row: { id: string }) => row.id), [first.claim.id]);
  assert.equal(body.submissions[0].attachment.fileName, "sample.pdf");
  for (const privateValue of [second.student.id, "Synthetic B", "Synthetic C", "Private tutor note", "Hidden prompt", "tokenHash", first.keys[0]]) {
    assert.ok(!JSON.stringify(body).includes(privateValue));
  }
  assert.equal((await firstExport(ownerToken)).status, 200);
  assert.equal((await firstExport(ownerToken, randomUUID())).status, 409);
  assert.equal(await db.auditLog.count({ where: { action: "student.data_export_prepared", targetId: first.student.id } }), 1);
  assert.equal((await file(first.student.id, first.submission.id, otherToken)).status, 404);
  assert.equal((await file(first.student.id, second.submission.id, ownerToken)).status, 404);
  assert.equal((await file(second.student.id, second.submission.id, ownerToken)).status, 404);
  assert.equal((await file(first.student.id, first.submission.id, ownerToken, randomUUID())).status, 404);
  const download = await file(first.student.id, first.submission.id, ownerToken);
  assert.equal(download.status, 200);
  assert.equal(download.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), expectedPdf);
  const currentExport = exportId;
  const expired = await db.auditLog.create({ data: {
    actorId: owner.id, actorRole: "teacher", workspaceId: owner.workspaceId, targetType: "student",
    targetId: first.student.id, requestId: randomUUID(), action: "student.data_export_prepared",
    createdAt: new Date(Date.now() - 11 * 60_000),
    metadata: { requestRef, files: { [first.submission.id]: first.submission.version } },
  } });
  exportId = expired.id;
  assert.equal((await file(first.student.id, first.submission.id, ownerToken)).status, 404);
  exportId = currentExport;
  await db.submission.update({ where: { id: first.submission.id }, data: { version: { increment: 1 } } });
  const replay = await (await firstExport(ownerToken)).json();
  assert.equal(replay.exportId, exportId);
  assert.equal(replay.submissions[0].attachment, null);
  assert.equal((await file(first.student.id, first.submission.id, ownerToken)).status, 404);
  exportId = (await (await firstExport(ownerToken, requestRef, randomUUID())).json()).exportId;
  assert.equal((await file(first.student.id, first.submission.id, ownerToken)).status, 200);
  const secondMember = await db.roomMember.create({ data: { sessionId: first.session.id, studentId: second.student.id } });
  const sharedExport = await (await firstExport(ownerToken, requestRef, randomUUID())).json();
  assert.deepEqual(sharedExport.sessions, []);
  assert.deepEqual(sharedExport.submissions, []);
  assert.equal((await file(first.student.id, first.submission.id, ownerToken)).status, 404);
  await db.roomMember.delete({ where: { id: secondMember.id } });
  t.diagnostic("Export and attachment matched one student UUID; unrelated tutor, unverified caller, student token, support token and same-name attachment were denied.");

  const archived = await request(`/students/${first.student.id}`, {
    method: "PATCH", headers: { "Content-Type": "application/json", "If-Match-Version": String(first.student.version) },
    body: JSON.stringify({ status: "archived" }),
  }, ownerToken);
  assert.equal(archived.status, 200);
  assert.equal((await (await firstExport(ownerToken)).json()).profile.status, "archived");
  const read = await request(`/submissions/${first.submission.id}/read-url`, undefined, ownerToken);
  assert.equal(read.status, 200);
  const signedReadUrl = (await read.json()).readUrl;
  assert.equal((await fetch(signedReadUrl)).status, 200);

  const databaseUser = decodeURIComponent(base.username);
  const backup = execFileSync("docker", ["exec", container!, "pg_dump", "-U", databaseUser, "--no-owner", "--no-privileges", activeDb]);
  const copiedObjects = new Map<string, Buffer>();
  for (const key of [...first.keys, ...second.keys, ...third.keys]) {
    const parts: Buffer[] = [];
    for await (const part of await minio.getObject(activeBucket, key)) parts.push(Buffer.from(part));
    copiedObjects.set(key, Buffer.concat(parts));
  }
  const missing = { code: "NotFound" };
  const drillAction = "student.data_delete_drill_completed";
  async function report() {
    await db.auditLog.create({ data: {
      actorId: owner.id, actorRole: "teacher", workspaceId: owner.workspaceId, targetType: "student",
      targetId: first.student.id, requestId: randomUUID(), action: drillAction,
      metadata: { requestRef, objectCount: first.keys.length },
    } });
  }
  await assert.rejects(db.claimRevision.deleteMany({ where: { claimId: first.claim.id } }), /immutable table: ClaimRevision/);
  await assert.rejects(db.evidenceRevision.deleteMany({ where: { evidenceId: first.evidence.id } }), /immutable table: EvidenceRevision/);
  await purgeFixtureRows(db, first);
  // The process stopped between DB commit and object cleanup. A protected inventory
  // makes the remaining object step repeatable without any DB lookup for deleted rows.
  assert.equal((await firstExport(ownerToken)).status, 404);
  assert.equal((await file(first.student.id, first.submission.id, ownerToken)).status, 404);
  assert.equal((await fetch(signedReadUrl)).status, 200);
  assert.equal(await db.auditLog.count({ where: { action: drillAction } }), 0);
  for (let pass = 0; pass < 2; pass++) {
    await purgeFixtureRows(db, first);
    for (const key of first.keys) {
      await minio.removeObject(activeBucket, key);
      await assert.rejects(minio.statObject(activeBucket, key), missing);
    }
  }
  await report();
  assert.equal((await fetch(signedReadUrl)).status, 404);
  assert.equal(await db.aIRequest.count({ where: { studentId: first.student.id } }), 0);
  assert.equal(await db.claimRevision.count({ where: { claimId: first.claim.id } }), 0);
  assert.equal(await db.evidenceRevision.count({ where: { evidenceId: first.evidence.id } }), 0);
  await assert.rejects(db.claimRevision.deleteMany({ where: { claimId: second.claim.id } }), /immutable table: ClaimRevision/);
  assert.equal(await db.studentRoomSession.count({ where: { id: first.grant.id } }), 0);
  assert.equal(await db.assignmentIntake.count({ where: { id: second.assignment.id } }), 1);
  assert.equal((await minio.statObject(activeBucket, second.keys[0])).size, otherPdf.length);
  assert.equal(await db.auditLog.count({ where: { action: drillAction } }), 1);
  t.diagnostic("Archive retained DB and signed file access. The DB-delete/MinIO interruption left the old signed URL usable. Idempotent object cleanup removed staged and verified bytes, then wrote a redacted completion receipt.");

  execFileSync("docker", ["exec", "-i", container!, "psql", "-v", "ON_ERROR_STOP=1", "-q", "-U", databaseUser, restoreDb], { input: backup });
  const restored = new PrismaClient({ datasourceUrl: url(restoreDb) });
  t.after(() => restored.$disconnect());
  for (const [key, bytes] of copiedObjects) await minio.putObject(restoreBucket, key, bytes);
  assert.equal(await restored.student.count({ where: { id: first.student.id } }), 1);
  assert.equal(await restored.claim.count({ where: { id: first.claim.id } }), 1);
  assert.equal((await minio.statObject(restoreBucket, first.keys[0])).size, expectedPdf.length);
  await purgeFixtureRows(restored, first);
  for (const key of first.keys) {
    await minio.removeObject(restoreBucket, key);
    await assert.rejects(minio.statObject(restoreBucket, key), missing);
  }
  assert.equal(await restored.student.count({ where: { id: first.student.id } }), 0);
  assert.equal(await restored.student.count({ where: { id: second.student.id } }), 1);
  assert.equal(await restored.student.count({ where: { id: third.student.id } }), 1);
  assert.equal((await minio.statObject(restoreBucket, second.keys[0])).size, otherPdf.length);
  assert.equal((await minio.statObject(restoreBucket, third.keys[0])).size, otherPdf.length);
  t.diagnostic("A pre-deletion pg_dump and object copy restored the removed student's data in quarantine. Replaying the fixture deletion removed it from this restored copy and preserved both survivor fixtures.");

  async function assertFeatureDisabled(mode: "production" | "test") {
    const disabled = createApp({ ...config, mode }).listen(0, "127.0.0.1");
    try {
      await once(disabled, "listening");
      const address = disabled.address();
      assert.ok(address && typeof address !== "string");
      const response = await fetch(`http://127.0.0.1:${address.port}/api/v1${exportPath(second.student.id)}`, {
        method: "POST", headers: { Origin: origin, Authorization: `Bearer ${ownerToken}` },
      });
      assert.equal(response.status, 404);
      assert.equal(response.headers.get("Cache-Control"), "no-store");
    } finally {
      disabled.close();
      await once(disabled, "close");
    }
  }
  await assertFeatureDisabled("production");
  delete process.env.ENABLE_STUDENT_DATA_EXPORT;
  await assertFeatureDisabled("test");
});
