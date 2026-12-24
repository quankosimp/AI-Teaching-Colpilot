// Kiểm nghiệm thu độc lập Sprint 2: các tiêu chí SRS v0.2 chưa có ca tự động khác.
// Chạy qua scripts/acceptance-sprint2.sh, cwd là checkout ứng viên. Mọi kiểm tra
// đều chạy hết; kết quả nằm ở acceptance-checks.json cạnh thư mục ảnh.
const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const { createRequire } = require("node:module");
const { mkdir, writeFile } = require("node:fs/promises");
const { join, dirname } = require("node:path");
const { chromium, devices } = require("playwright-core");
const { PrismaClient } = createRequire(join(process.cwd(), "package.json"))("@prisma/client");

const origin = new URL(process.env.BROWSER_BASE_URL).origin;
assert.ok(["127.0.0.1", "localhost"].includes(new URL(origin).hostname), "Chỉ dùng stack loopback");
const dbUrl = new URL(process.env.DATABASE_URL);
assert.ok(["127.0.0.1", "localhost"].includes(dbUrl.hostname) && /_test$|_accept_/.test(dbUrl.pathname), "Chỉ dùng DB kiểm thử");
const shots = process.env.BROWSER_EVIDENCE_DIR;
const db = new PrismaClient({ datasourceUrl: dbUrl.href });
const checks = [];
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

// advisory: không phải tiêu chí bắt buộc của SRS, ghi "warn" và không làm hỏng lượt chạy.
async function check(id, srs, title, run, advisory = false) {
  try {
    const detail = await run();
    checks.push({ id, srs, title, status: "pass", ...(detail && { detail }) });
    console.log(`ĐẠT  ${id} ${title}${detail ? " · " + JSON.stringify(detail) : ""}`);
  } catch (error) {
    const detail = String(error.message).split("\n").slice(0, 3).join(" ");
    checks.push({ id, srs, title, status: advisory ? "warn" : "fail", detail });
    console.log(`${advisory ? "NÊN SỬA" : "LỖI "} ${id} ${title} · ${detail}`);
  }
}
async function call(token, path, { method = "GET", body, headers = {}, status } = {}) {
  const response = await fetch(origin + "/api/v1" + path, {
    method,
    headers: { Origin: origin, "Content-Type": "application/json", "Idempotency-Key": randomUUID(), ...(token && { Authorization: `Bearer ${token}` }), ...headers },
    body: body && JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (status) assert.equal(response.status, status, `${method} ${path}: ${response.status} ${JSON.stringify(data).slice(0, 200)}`);
  return { status: response.status, data };
}
const login = async (account) => (await call("", "/auth/mock", { method: "POST", body: { account }, status: 200 })).data.accessToken;
const newStudent = async (token, name) => (await call(token, "/students", { method: "POST", status: 201, body: { name, grade: "Lớp 9", subject: "Toán", goal: "", strengths: [], gaps: [], notes: "", status: "active" } })).data.student;
const newSession = async (token, ids) => (await call(token, "/sessions", { method: "POST", status: 201, body: {
  studentIds: ids, title: "Buổi nghiệm thu " + randomUUID().slice(0, 6), goal: "", sharedGoal: "Ôn tập", date: "2027-01-05", time: "19:00", duration: 45,
  tools: { board: true, upload: true, check: true, chat: true } } })).data.session;
async function assign(token, session, student, title = "Bài nghiệm thu " + randomUUID().slice(0, 6)) {
  const { assignment } = (await call(token, `/sessions/${session.id}/assignments`, { method: "POST", status: 201, body: { studentId: student.id, title } })).data;
  return { ...assignment, token: new URL(assignment.link).searchParams.get("assignment") };
}
async function stage(link, buffer, mimeType, fileName) {
  const intent = await call("", "/assignment-intake/upload-intent", { method: "POST", body: {
    token: link, fileName, mimeType, sizeBytes: buffer.length, sha256: createHash("sha256").update(buffer).digest("hex") } });
  if (intent.status !== 201) return intent;
  assert.ok((await fetch(intent.data.uploadUrl, { method: "PUT", body: buffer })).ok, "PUT tệp");
  return call("", "/assignment-intake/submit", { method: "POST", body: { token: link, uploadId: intent.data.uploadId } });
}
async function submitted(token, session, student, buffer = png, mime = "image/png", name = "bai.png") {
  const item = await assign(token, session, student);
  assert.equal((await stage(item.token, buffer, mime, name)).status, 201);
  return { ...item, ...(await call(token, `/assignments/${item.id}`, { status: 200 })).data.assignment, token: item.token };
}
const review = (token, item, extra = {}, headers) => call(token, `/assignments/${item.id}/review`, { method: "POST", headers, body: {
  text: "Nhận định nghiệm thu", support: "DocLap", submissionVersion: item.submission.version, claimRevision: item.claimRevision ?? undefined, ...extra } });
async function correct(token, claim) {
  const { evidence } = (await call(token, `/evidence/${claim.evidenceIds[0]}`, { status: 200 })).data;
  await call(token, `/evidence/${evidence.id}`, { method: "PATCH", status: 200, headers: { "If-Match-Version": String(evidence.version) }, body: { status: "corrected", detail: "Sửa nguồn khi nghiệm thu" } });
}
const p95 = (values) => +values.sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1].toFixed(1);
function samplePdf(padding) {
  const stream = "BT /F1 24 Tf 60 700 Td (Bai lam mau: x = 3) Tj ET";
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${padding} >>\nstream\n${"0".repeat(padding)}\nendstream`];
  let pdf = "%PDF-1.4\n"; const at = [];
  objects.forEach((o, i) => { at.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  return Buffer.from(pdf + `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + at.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("") +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

(async () => {
  const a = await login("teacher-a"), b = await login("teacher-b");
  // ACC_PART=functional | performance để đo tốc độ khi không có việc khác chạy cùng.
  const part = process.env.ACC_PART;
  const tag = randomUUID().slice(0, 6);
  const an = await newStudent(a, `An ${tag}`), binh = await newStudent(a, `Bình ${tag}`);
  const session = await newSession(a, [an.id, binh.id]);

  if (part !== "performance") {
  // ---- INTAKE 001 ----
  await check("ACC-INT-01", "INTAKE 001", "Nhận PDF sát ngưỡng 10 MiB", async () => {
    const pdf = samplePdf(10 * 1024 * 1024 - 2000);
    assert.ok(pdf.length > 10 * 1024 * 1024 - 2000 && pdf.length <= 10 * 1024 * 1024);
    const start = performance.now();
    await submitted(a, session, an, pdf, "application/pdf", "bai-lon.pdf");
    return { bytes: pdf.length, uploadMs: Math.round(performance.now() - start) };
  });
  await check("ACC-INT-02", "INTAKE 001", "Từ chối HTML giả làm PNG khi chốt tệp", async () => {
    const item = await assign(a, session, an);
    assert.equal((await stage(item.token, Buffer.from("<html><script>1</script></html>"), "image/png", "x.png")).status, 400);
  });
  await check("ACC-INT-03", "INTAKE 001", "Từ chối hạn nộp quá 30 ngày; lưu trữ học sinh làm link ngừng nhận bài", async () => {
    await call(a, `/sessions/${session.id}/assignments`, { method: "POST", status: 400, body: { studentId: an.id, title: "Quá hạn", closesAt: new Date(Date.now() + 31 * 864e5).toISOString() } });
    const temp = await newStudent(a, `Tạm ${tag}`), item = await assign(a, await newSession(a, [temp.id]), temp);
    await call(a, `/students/${temp.id}`, { method: "PATCH", status: 200, headers: { "If-Match-Version": String(temp.version) }, body: { status: "archived" } });
    assert.equal((await call("", "/assignment-intake/preview", { method: "POST", body: { token: item.token } })).status, 401);
  });

  // ---- REV 007 ----
  await check("ACC-REV-01", "REV 007", "Lỗi giữa giao dịch duyệt không để lại trạng thái một phần, thử lại được", async () => {
    const item = await submitted(a, session, an), key = randomUUID();
    const state = async () => ({
      submission: await db.submission.findUnique({ where: { id: item.submission.id }, select: { version: true, status: true, finalFeedback: true } }),
      evidence: await db.evidence.count({ where: { submissionId: item.submission.id } }),
      claims: await db.claim.count({ where: { AssignmentIntake: { id: item.id } } }),
      totalClaims: await db.claim.count(), revisions: await db.claimRevision.count(), keys: await db.idempotencyRecord.count({ where: { key } }),
    });
    const before = await state();
    // Audit là bước ghi cuối trong giao dịch duyệt.
    await db.$executeRawUnsafe(`CREATE FUNCTION acc_fault() RETURNS trigger AS $$ BEGIN IF NEW.action='claim.reviewed' THEN RAISE EXCEPTION 'acceptance fault'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
    await db.$executeRawUnsafe(`CREATE TRIGGER acc_fault BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION acc_fault()`);
    let failed;
    try { failed = await review(a, item, {}, { "Idempotency-Key": key }); } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER acc_fault ON "AuditLog"`);
      await db.$executeRawUnsafe(`DROP FUNCTION acc_fault()`);
    }
    assert.equal(failed.status, 500);
    assert.deepEqual(await state(), before);
    assert.equal((await review(a, item, {}, { "Idempotency-Key": key })).status, 200);
  });
  await check("ACC-REV-02", "REV 007", "Giao nhầm: đóng link cũ, giữ lịch sử, giao link mới cho đúng em", async () => {
    const wrong = await submitted(a, session, an);
    await call(a, `/assignments/${wrong.id}/close`, { method: "POST", status: 200, body: {} });
    const right = await assign(a, session, binh, wrong.title);
    const old = (await call(a, `/assignments/${wrong.id}`, { status: 200 })).data.assignment;
    assert.equal(old.studentId, an.id); assert.ok(old.submission); assert.equal(old.link, null); assert.equal(right.studentId, binh.id);
  });
  await check("ACC-REV-03", "REV 007", "Gia sư khác và người ẩn danh không mở được tệp gốc", async () => {
    const item = await submitted(a, session, an);
    assert.equal((await call(b, `/submissions/${item.submission.id}/read-url`)).status, 403);
    assert.equal((await call("", `/submissions/${item.submission.id}/read-url`)).status, 401);
    const { readUrl } = (await call(a, `/submissions/${item.submission.id}/read-url`, { status: 200 })).data;
    assert.equal((await fetch(readUrl.split("?")[0])).status, 403);
  });

  // ---- PLAN 006 ----
  const plan = async (student, claim) => (await call(a, `/students/${student.id}/next-session`, { method: "POST", status: 201, body: { title: "Buổi riêng " + tag, claimRefs: [{ claimId: claim.id, revision: claim.revision }] } })).data.session;
  await check("ACC-PLAN-01", "PLAN 006", "Nguồn lỗi thời không thể được tính đã thực hiện qua API sửa buổi", async () => {
    const { claim } = (await review(a, await submitted(a, session, an))).data;
    const next = await plan(an, claim), [activity] = next.Activity_sessionId_items;
    await correct(a, claim);
    assert.equal((await call(a, `/sessions/${next.id}/activities/${activity.id}/complete`, { method: "POST", body: { version: next.version } })).status, 409, "endpoint hoàn tất phải chặn");
    const bypass = await call(a, `/sessions/${next.id}`, { method: "PATCH", headers: { "If-Match-Version": String(next.version) }, body: { completedActivityIds: [activity.id] } });
    const saved = (await call(a, `/sessions/${next.id}`, { status: 200 })).data.session;
    const audits = await db.auditLog.count({ where: { sessionId: next.id, action: "activity.completed" } });
    assert.deepEqual(saved.completedActivityIds, [], `PATCH /sessions/:id trả ${bypass.status}, hoạt động nguồn cũ thành đã thực hiện, audit activity.completed = ${audits}`);
  });
  await check("ACC-PLAN-02", "PLAN 006", "Lưu trữ học sinh sau khi có kế hoạch vẫn đọc được lịch sử", async () => {
    const temp = await newStudent(a, `Lưu trữ ${tag}`);
    const { claim } = (await review(a, await submitted(a, await newSession(a, [temp.id]), temp))).data;
    const next = await plan(temp, claim);
    const fresh = (await call(a, "/students", { status: 200 })).data.students.find((s) => s.id === temp.id);
    await call(a, `/students/${temp.id}`, { method: "PATCH", status: 200, headers: { "If-Match-Version": String(fresh.version) }, body: { status: "archived" } });
    await call(a, `/sessions/${next.id}`, { status: 200 });
    assert.equal((await call(a, `/students/${temp.id}/history`, { status: 200 })).data.claims.length, 1);
    assert.equal((await call(a, `/students/${temp.id}/next-session`, { method: "POST", body: { claimRefs: [] } })).status, 403);
  });

  // ---- DATA 001 (phần phần mềm) ----
  await check("ACC-DATA-01", "DATA 001", "Đổi consent ghi audit có người, thời điểm và phiên bản thông báo", async () => {
    for (const granted of [true, false]) await call(a, `/students/${an.id}/ai-consent`, { method: "PUT", status: 200, body: { granted } });
    const rows = await db.auditLog.findMany({ where: { targetId: an.id, action: { startsWith: "student.ai_consent" } } });
    assert.equal(rows.length, 2);
    assert.ok(rows.every((r) => r.actorId && r.metadata.policy && r.metadata.recordedAt));
    return { policy: rows[0].metadata.policy };
  });

  // ---- UI ----
  const browser = await chromium.launch();
  const shot = async (page, name) => { if (shots) { await mkdir(shots, { recursive: true }); await page.screenshot({ path: join(shots, `acc-${name}.png`), animations: "disabled" }); } };
  const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const open = async (options) => {
    const context = await browser.newContext({ locale: "vi-VN", timezoneId: "Asia/Ho_Chi_Minh", ...options });
    assert.equal((await context.request.post(origin + "/api/v1/auth/mock", { headers: { Origin: origin }, data: { account: "teacher-a" } })).status(), 200);
    const page = await context.newPage(); page.setDefaultTimeout(10_000);
    const errors = []; page.on("pageerror", (e) => errors.push(e.message)); page.errors = errors;
    await page.goto(origin); await page.getByRole("heading", { name: /^Việc cần làm/ }).waitFor();
    return page;
  };
  const row = (page, id) => page.locator(`[data-assignment-id="${id}"]`);
  const dialogOf = (page) => page.getByRole("dialog", { name: "Duyệt nhận định", exact: true });
  const noteOf = (page) => dialogOf(page).getByRole("textbox", { name: /^Nhận định có minh chứng/ });
  try {
    await check("ACC-UI-01", "REV 007 / TOOL 007", "Duyệt lại trên UI giữ mức hỗ trợ gia sư đã ghi", async () => {
      const item = await submitted(a, session, an);
      const { claim } = (await review(a, item, { support: "DocLap" })).data;
      await correct(a, claim);
      const page = await open({ viewport: { width: 1440, height: 900 } });
      await row(page, item.id).getByRole("button").click();
      await dialogOf(page).getByRole("img", { name: "Ảnh bài làm gốc" }).waitFor();
      const picker = await dialogOf(page).getByRole("combobox").count() + await dialogOf(page).getByRole("radio").count();
      await noteOf(page).fill("Duyệt lại trên giao diện");
      await dialogOf(page).getByRole("button", { name: "Duyệt lại nhận định", exact: true }).click();
      await dialogOf(page).getByText("Đã duyệt nhận định", { exact: true }).waitFor();
      const support = (await db.submission.findUnique({ where: { id: item.submission.id } })).support;
      await page.context().close();
      assert.equal(support, "DocLap", `mức hỗ trợ thành ${support}; số control chọn mức trên hộp thoại = ${picker}`);
    });
    await check("ACC-UI-08", "REV 007 / TOOL 007", "Gia sư chọn mức hỗ trợ khi duyệt lần đầu", async () => {
      const item = await submitted(a, session, an), page = await open({ viewport: { width: 1440, height: 900 } });
      await row(page, item.id).getByRole("button").click(); await dialogOf(page).getByRole("img", { name: "Ảnh bài làm gốc" }).waitFor();
      await noteOf(page).fill("Cần gợi ý ở bước đặt điều kiện");
      await dialogOf(page).getByRole("combobox", { name: /Mức hỗ trợ/ }).selectOption({ label: "Có gợi ý" });
      await dialogOf(page).getByRole("button", { name: "Duyệt nhận định", exact: true }).click();
      await dialogOf(page).getByText("Mức hỗ trợ · Có gợi ý", { exact: true }).waitFor();
      assert.equal((await db.submission.findUnique({ where: { id: item.submission.id } })).support, "CoGoiY"); await page.context().close();
    });
    await check("ACC-UI-02", "S2-UI", "Duyệt xong bằng bàn phím; tiêu điểm ở trong hộp thoại và về đúng nút khi đóng", async () => {
      const item = await submitted(a, session, an), page = await open({ viewport: { width: 1440, height: 900 } });
      await row(page, item.id).getByRole("button").focus(); await page.keyboard.press("Enter");
      await dialogOf(page).getByRole("img", { name: "Ảnh bài làm gốc" }).waitFor();
      const reach = async (locator) => { for (let i = 0; i < 12; i++) { if (await locator.evaluate((e) => e === document.activeElement)) return; await page.keyboard.press("Tab");
        assert.ok(await dialogOf(page).evaluate((d) => d.contains(document.activeElement)), "tiêu điểm thoát khỏi hộp thoại"); } assert.fail("không tới được control bằng Tab"); };
      await reach(noteOf(page)); await page.keyboard.type("Duyệt bằng bàn phím");
      await reach(dialogOf(page).getByRole("button", { name: "Duyệt nhận định", exact: true })); await page.keyboard.press("Enter");
      await dialogOf(page).getByText("Đã duyệt nhận định", { exact: true }).waitFor();
      await page.keyboard.press("Escape"); await dialogOf(page).waitFor({ state: "detached" });
      assert.ok(await row(page, item.id).getByRole("button").evaluate((e) => e === document.activeElement), "tiêu điểm không về nút đã mở");
      await page.context().close();
    });
    await check("ACC-UI-03", "REV 007", "Đóng hộp thoại khi đang nhập không làm mất nhận định mà không báo", async () => {
      const item = await submitted(a, session, an), page = await open({ viewport: { width: 1440, height: 900 } });
      let asked = false; page.on("dialog", (d) => { asked = true; void d.dismiss(); });
      await row(page, item.id).getByRole("button").click();
      await noteOf(page).fill("Nội dung đang soạn"); await page.keyboard.press("Escape"); await page.waitForTimeout(300);
      let kept = asked || await dialogOf(page).isVisible();
      if (!kept) { await row(page, item.id).getByRole("button").click(); kept = await noteOf(page).inputValue() === "Nội dung đang soạn"; }
      await page.context().close();
      assert.ok(kept, "Escape đóng ngay, mở lại thì ô nhận định trống");
    }, true);
    await check("ACC-UI-04", "STU 002 (VAL-STU-01)", "Hồ sơ đã mở trước hiện nhận định vừa duyệt, không cần tải lại trang", async () => {
      const pupil = await newStudent(a, `Hồ sơ ${tag}`), item = await submitted(a, await newSession(a, [pupil.id]), pupil);
      const page = await open({ viewport: { width: 1440, height: 900 } });
      const openProfile = async () => { await row(page, item.id).getByRole("button").click(); await dialogOf(page).getByRole("button", { name: "Mở hồ sơ học sinh" }).click(); await page.getByRole("tab", { name: "Lộ trình", exact: true }).waitFor(); };
      await openProfile(); await page.getByRole("button", { name: "Trang chủ", exact: true }).click();
      await row(page, item.id).getByRole("button").click(); await noteOf(page).fill(`Nhận định mới ${tag}`);
      await dialogOf(page).getByRole("button", { name: "Duyệt nhận định", exact: true }).click();
      await dialogOf(page).getByRole("button", { name: "Mở hồ sơ học sinh" }).click();
      await page.getByText(`Nhận định mới ${tag}`, { exact: true }).first().waitFor(); await page.context().close();
    });
    // Hai ca đi qua giao diện sau khi nguồn của kế hoạch đã đổi.
    const stalePlan = async (label) => {
      const pupil = await newStudent(a, `${label} ${tag}`), source = await newSession(a, [pupil.id]);
      const item = await submitted(a, source, pupil), { claim } = (await review(a, item)).data;
      const next = await plan(pupil, claim); await correct(a, claim);
      const page = await open({ viewport: { width: 1440, height: 900 } });
      const openPlan = async () => {
        await page.getByRole("button", { name: "Trang chủ", exact: true }).click(); await row(page, item.id).getByRole("button").click();
        await dialogOf(page).getByRole("button", { name: "Mở hồ sơ học sinh" }).click(); await page.getByRole("tab", { name: "Lộ trình", exact: true }).click();
        await page.locator(`[data-session-id="${next.id}"]`).getByRole("button", { name: "Xem lại buổi học", exact: true }).click();
      };
      return { pupil, item, next, page, openPlan, activity: next.Activity_sessionId_items[0] };
    };
    await check("ACC-PLAN-03", "PLAN 006", "Sau khi duyệt lại, gia sư gắn lại nguồn và đánh dấu được trên màn kế hoạch", async () => {
      const { item, page, openPlan, activity, next } = await stalePlan("Gắn lại");
      const current = (await call(a, `/assignments/${item.id}`, { status: 200 })).data.assignment;
      const again = await review(a, current, { text: `Nhận định gắn lại ${tag}` }); assert.equal(again.status, 200);
      await openPlan(); const line = page.locator(`[data-activity-id="${activity.id}"]`);
      await line.getByText("Nguồn đã thay đổi. Cần kiểm tra lại.").waitFor();
      assert.ok(await line.getByRole("button", { name: "Đánh dấu đã thực hiện" }).isDisabled());
      await line.getByRole("button", { name: /^Tùy chọn/ }).click(); await shot(page, "plan-stale-options");
      await line.getByRole("button", { name: `Gắn nguồn · Nhận định gắn lại ${tag}` }).click();
      const list = page.locator(".lesson-items li").first(); await list.getByText("Nguồn đã thay đổi").waitFor({ state: "detached" });
      await list.getByRole("button", { name: "Đánh dấu đã thực hiện" }).click(); await list.getByText("Đã thực hiện", { exact: true }).waitFor();
      assert.equal(await db.auditLog.count({ where: { sessionId: next.id, action: "activity.completed" } }), 1); await page.context().close();
    });
    await check("ACC-PLAN-04", "PLAN 006", "Phòng dạy cảnh báo hoặc chặn khi đánh dấu xong hoạt động có nguồn cũ", async () => {
      const { page, openPlan, activity, next } = await stalePlan("Phòng");
      await openPlan(); await page.getByRole("button", { name: "Mở phòng dạy", exact: true }).click();
      const start = page.getByRole("button", { name: /Bắt đầu/ }).first(), tab = page.getByRole("tab", { name: activity.title, exact: true });
      await start.or(tab).first().waitFor(); if (await start.isVisible()) await start.click();
      await tab.click();
      const warned = await page.getByRole("status").filter({ hasText: /Nguồn .*đã thay đổi/ }).first().waitFor({ timeout: 4000 }).then(() => true, () => false);
      await shot(page, "room-stale-warning");
      await page.getByRole("button", { name: "Xong trang này", exact: true }).click(); await page.waitForTimeout(800); await shot(page, "room-stale-complete");
      const saved = await db.session.findUnique({ where: { id: next.id } }); await page.context().close();
      assert.equal(await db.auditLog.count({ where: { sessionId: next.id, action: "activity.completed" } }), 0, "nguồn cũ bị tính là dùng lại");
      assert.ok(warned || !saved.completedActivityIds.length, `đã ghi hoàn thành (trạng thái ${saved.status}), không có cảnh báo nguồn cũ trên màn hình`);
    });
    for (const [name, viewport, dark] of [["375-light", { width: 375, height: 812 }, false], ["375-dark", { width: 375, height: 812 }, true], ["1440-dark", { width: 1440, height: 900 }, true]])
      await check(`ACC-UI-05-${name}`, "S2-UI", `Hàng chờ, duyệt và buổi riêng ở ${name}: không tràn ngang, chữ đủ tương phản`, async () => {
        const item = await submitted(a, session, an), page = await open({ viewport });
        if (dark) { await page.getByRole("button", { name: "Đổi giao diện", exact: true }).first().click(); await page.waitForTimeout(400); assert.ok(await page.evaluate(() => document.body.classList.contains("dark"))); }
        const seen = [];
        const inspect = async (label, selector) => {
          const wide = await overflow(page); if (wide > 0) seen.push(`${label} tràn ${wide}px`);
          const weak = await page.evaluate((selector) => {
            const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number);
            const lum = ([r, g, b]) => [r, g, b].map((v) => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
            const out = [];
            for (const el of document.querySelector(selector)?.querySelectorAll("*") ?? []) {
              if (![...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) || !el.getClientRects().length || el.closest(":disabled")) continue;
              const style = getComputedStyle(el); let bg, node = el;
              while (node && !bg) { const s = getComputedStyle(node), c = rgb(s.backgroundColor); if (s.backgroundImage !== "none") { bg = null; break; } if ((c[3] ?? 1) > .95 && c.length) bg = c; node = node.parentElement; }
              if (!bg || !/^rgb/.test(style.color)) continue;
              const [x, y] = [lum(rgb(style.color)), lum(bg)].sort((m, n) => n - m), ratio = (x + .05) / (y + .05);
              if (ratio < 4.5) out.push(`"${el.textContent.trim().slice(0, 30)}" ${ratio.toFixed(1)}:1`);
            }
            return [...new Set(out)].slice(0, 4);
          }, selector);
          if (weak.length) seen.push(`${label}: ${weak.join(", ")}`);
        };
        await row(page, item.id).scrollIntoViewIfNeeded(); await inspect("hàng chờ", ".assignment-work"); await shot(page, `queue-${name}`);
        await row(page, item.id).getByRole("button").click(); await dialogOf(page).getByRole("img", { name: "Ảnh bài làm gốc" }).waitFor();
        await noteOf(page).fill("Kiểm hiển thị"); await inspect("duyệt", ".assignment-review"); await shot(page, `review-${name}`);
        await dialogOf(page).getByRole("button", { name: "Mở hồ sơ học sinh" }).click();
        await page.getByRole("tab", { name: "Lộ trình", exact: true }).click(); await page.getByRole("button", { name: "Tạo buổi riêng", exact: true }).click();
        await page.locator(".next-individual-claim").first().waitFor(); await inspect("buổi riêng", ".next-individual-form"); await shot(page, `plan-${name}`);
        const errors = page.errors; await page.context().close();
        assert.ok(!errors.length && !seen.length, [...errors, ...seen].join(" / "));
      }, dark);
    await check("ACC-UI-06", "INTAKE 001", "Điện thoại: link đã đóng báo xin link mới; tệp sai loại bị báo lỗi rõ", async () => {
      const closed = await assign(a, session, an), live = await assign(a, session, an);
      await call(a, `/assignments/${closed.id}/close`, { method: "POST", status: 200, body: {} });
      const context = await browser.newContext({ ...devices["Pixel 7"], locale: "vi-VN" }), page = await context.newPage(); page.setDefaultTimeout(10_000);
      await page.goto(`${origin}/?assignment=${encodeURIComponent(closed.token)}`); await page.getByText(/xin link mới/).waitFor(); await shot(page, "mobile-closed");
      await page.goto(`${origin}/?assignment=${encodeURIComponent(live.token)}`); await page.getByRole("heading", { name: live.title }).waitFor();
      assert.ok(!page.url().includes(live.token), "token còn trên thanh địa chỉ");
      await page.getByLabel(/^Ảnh hoặc PDF bài làm/).setInputFiles({ name: "bai.docx", mimeType: "application/msword", buffer: Buffer.from("x") });
      await page.getByRole("alert").waitFor(); assert.equal(await overflow(page), 0); await shot(page, "mobile-wrong-file"); await context.close();
    });
    await check("ACC-UI-07", "REV 007", "Bài PDF có lối mở bản gốc trong hộp thoại duyệt", async () => {
      const item = await submitted(a, session, an, samplePdf(10), "application/pdf", "bai.pdf"), page = await open({ viewport: { width: 1440, height: 900 } });
      await row(page, item.id).getByRole("button").click(); await dialogOf(page).locator('iframe[title="PDF bài làm gốc"]').waitFor();
      const href = await dialogOf(page).getByRole("link", { name: "Mở bài gốc trong tab mới" }).getAttribute("href");
      const file = await fetch(href); assert.equal(file.status, 200); assert.match(file.headers.get("content-type"), /application\/pdf/);
      await page.context().close();
    });
  } finally { await browser.close(); }

  }
  if (part !== "functional") {
  // ---- OPS 006 (đo local, không thay phép đo staging) ----
  await check("ACC-OPS-01", "OPS 006 (local)", "API thường p95 < 500 ms khi gia sư có 200 bài đã duyệt", async () => {
    const pupil = await newStudent(b, `Tải ${tag}`), room = await newSession(b, [pupil.id]), result = {};
    let count = 0;
    for (const target of [50, 200]) {
      for (; count < target; count += 10) await Promise.all(Array.from({ length: 10 }, async () => { const r = await review(b, await submitted(b, room, pupil)); assert.equal(r.status, 200); }));
      for (const path of ["/work-queue", `/students/${pupil.id}/history`, "/students", "/sessions"]) {
        const times = [];
        for (let i = 0; i < 30; i++) { const start = performance.now(); await call(b, path, { status: 200 }); times.push(performance.now() - start); }
        result[`${path.replace(pupil.id, ":id")}@${target}`] = p95(times);
      }
    }
    checks.push({ id: "ACC-OPS-01-data", srs: "OPS 006 (local)", title: "Số đo p95 (ms), 30 mẫu tuần tự", status: "info", detail: result }); console.log(result);
    assert.ok(Object.values(result).every((v) => v < 500), "p95 vượt 500 ms: " + JSON.stringify(result));
  });

  }
  if (shots) await writeFile(join(dirname(shots), `acceptance-checks${part ? "-" + part : ""}.json`), JSON.stringify(checks, null, 2));
  const failed = checks.filter((c) => c.status === "fail").length;
  const count = (status) => checks.filter((c) => c.status === status).length;
  console.log(`${count("pass")} đạt, ${failed} lỗi, ${count("warn")} nên sửa`);
  process.exitCode = failed ? 1 : 0;
})().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
