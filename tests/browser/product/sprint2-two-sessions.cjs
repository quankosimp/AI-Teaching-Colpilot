const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { mkdir } = require("node:fs/promises");
const { join } = require("node:path");
const { chromium, devices } = require("playwright-core");

const sessionPath = (id) => `/api/v1/sessions/${id}`;
const assignmentPath = (id) => `/api/v1/assignments/${id}`;

async function sampleWorksheet(browser) {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  try {
    await page.setContent(`<!doctype html><html lang="vi"><meta charset="utf-8">
      <title>Bài làm mẫu Toán 9</title><style>
        body{margin:0;padding:34px 44px;background:#fffdf6;color:#182f52;font:24px/1.6 sans-serif}
        h1{margin:0 0 16px;font-size:28px}p{margin:8px 0}hr{border:0;border-top:2px solid #d1d8e0}
      </style><h1>Toán 9 · Bài làm mẫu</h1>
      <p>Giải phương trình √(x + 1) = x − 1</p><hr>
      <p>Bình phương hai vế</p><p>x + 1 = (x − 1)²</p>
      <p>x² − 3x = 0</p><p>x = 0 hoặc x = 3</p></html>`);
    return await page.screenshot({ type: "png" });
  } finally {
    await page.close();
  }
}

async function capture(page, name) {
  const directory = process.env.BROWSER_EVIDENCE_DIR;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: join(directory, name + ".png"), animations: "disabled" });
}

async function run() {
  assert.ok(process.env.BROWSER_BASE_URL, "Set BROWSER_BASE_URL to a disposable local stack");
  const { origin, hostname, protocol } = new URL(process.env.BROWSER_BASE_URL);
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(hostname), "Use a disposable loopback stack");
  const baseline = process.env.SPRINT2_BROWSER_BASELINE === "1";
  const localTlsPin = process.env.BROWSER_LOCAL_TLS_SPKI;
  if (localTlsPin) {
    assert.equal(protocol, "https:", "A local TLS pin requires HTTPS");
    assert.match(localTlsPin, /^[A-Za-z0-9+/]{43}=$/);
  }
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER_CHROMIUM_EXECUTABLE || undefined,
    args: localTlsPin ? [`--ignore-certificate-errors-spki-list=${localTlsPin}`] : [],
  });
  try {
    const image = await sampleWorksheet(browser);
    const teacherContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
    const studentContext = await browser.newContext({ ...devices["Pixel 7"], colorScheme: "light" });
    const apiContext = await browser.newContext();
    const student = await studentContext.newPage();
    const teacher = await teacherContext.newPage();
    student.setDefaultTimeout(12_000);
    teacher.setDefaultTimeout(12_000);

    const health = await teacherContext.request.get(origin + "/api/v1/health");
    assert.equal(health.status(), 200);
    assert.equal((await health.json()).dependencies.ai.enabled, false, "Run the two-session browser demo with the API AI flag off");
    const credentials = { headers: { Origin: origin }, data: { account: "teacher-a" } };
    const login = await apiContext.request.post(origin + "/api/v1/auth/mock", credentials);
    const browserLogin = await teacherContext.request.post(origin + "/api/v1/auth/mock", credentials);
    assert.equal(login.status(), 200, "Sign in with the synthetic teacher");
    assert.equal(browserLogin.status(), 200, "Sign in the browser independently of fixture API requests");
    const { accessToken } = await login.json();
    async function api(path, data, status, method = "POST", extraHeaders = {}) {
      const response = await apiContext.request.fetch(origin + path, {
        method,
        headers: {
          Origin: origin, Authorization: `Bearer ${accessToken}`,
          "Idempotency-Key": randomUUID(), ...extraHeaders,
        },
        data,
      });
      assert.equal(response.status(), status, `${method} ${path}`);
      return response.json();
    }

    const label = process.env.SPRINT2_FIXTURE_TAG || randomUUID().slice(0, 8);
    const groupName = `Toán 9 · Sprint 2 ${label}`;
    const name = `Học sinh trùng tên ${label}`;
    const taskTitle = `Bài căn thức ${label}`;
    const originalName = `bai-lam-${label}.png`;
    const firstNote = "Cần viết điều kiện xác định trước bước bình phương.";
    const secondNote = "Đã đối chiếu ảnh: cần nhắc điều kiện trước bước bình phương.";
    const planTitle = `Buổi riêng · Ôn căn thức ${label}`;
    const content = "Viết điều kiện rồi giải một ví dụ tương tự.";
    async function createStudent(goal) {
      return (await api("/api/v1/students", {
        name, goal, grade: "Lớp 9", subject: "Toán", strengths: [], gaps: [], notes: "", status: "active",
      }, 201)).student;
    }
    const first = await createStudent("Ôn căn thức");
    const peer = await createStudent("Ôn đường tròn");
    assert.equal(first.name, peer.name);
    assert.notEqual(first.id, peer.id);
    const consent = await api(`/api/v1/students/${first.id}/ai-consent`, { granted: false }, 200, "PUT");
    assert.equal(consent.state, "revoked");
    const { group } = await api("/api/v1/groups", {
      name: groupName, subject: "Toán", grade: "Lớp 9", studentIds: [first.id, peer.id],
    }, 201);
    const { session: sourceSession } = await api(`/api/v1/groups/${group.id}/sessions`, {
      title: `Buổi nguồn · Ôn căn thức ${label}`, status: "draft", studentIds: [first.id, peer.id],
      date: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10), time: "19:00", duration: 45,
    }, 201);

    const home = teacher.getByRole("button", { name: "Trang chủ", exact: true });
    const classes = teacher.getByRole("button", { name: "Lớp", exact: true });
    async function openGroup() {
      await classes.click();
      await teacher.getByRole("button", { name: new RegExp(groupName) }).click();
      await teacher.getByRole("button", { name: "Soạn giáo án AI", exact: true }).click();
      await teacher.getByRole("heading", { name: "Thu bài ngoài phòng học", exact: true }).waitFor();
    }
    await teacher.goto(origin);
    await openGroup();
    const pupil = teacher.getByRole("combobox", { name: /^Học sinh nhận bài/ });
    await pupil.selectOption(first.id);
    const optionLabels = (await pupil.getByRole("option").allTextContents()).filter((value) => value.startsWith(name));
    assert.equal(optionLabels.length, 2);
    assert.equal(new Set(optionLabels).size, 2, "The tutor can distinguish pupils with the same displayed name");
    await teacher.getByLabel("Tên bài", { exact: true }).fill(taskTitle);
    const [created] = await Promise.all([
      teacher.waitForResponse((response) => (
        response.request().method() === "POST" && /\/sessions\/[^/]+\/assignments$/.test(new URL(response.url()).pathname)
      )),
      teacher.getByRole("button", { name: "Tạo link nộp bài", exact: true }).click(),
    ]);
    assert.equal(created.status(), 201);
    const { assignment } = await created.json();
    assert.equal(assignment.studentId, first.id);
    assert.equal(assignment.sessionId, sourceSession.id);
    assert.equal((await api(sessionPath(assignment.sessionId), undefined, 200, "GET")).session.status, "draft");
    const link = await teacher.getByRole("textbox", { name: "Link nộp bài", exact: true }).inputValue();
    const studentLink = new URL(link, origin);
    assert.equal(studentLink.origin, origin, "Only open the disposable loopback stack");
    assert.ok(studentLink.searchParams.has("assignment"));

    await student.goto(studentLink.href);
    await student.getByRole("heading", { name: taskTitle, exact: true }).waitFor();
    await student.getByLabel(/^Ảnh hoặc PDF bài làm/).setInputFiles({ name: originalName, mimeType: "image/png", buffer: image });
    let committedReceipt;
    let firstUploadId;
    await student.route("**/api/v1/assignment-intake/submit", async (route) => {
      if (firstUploadId || baseline) return route.continue();
      firstUploadId = route.request().postDataJSON().uploadId;
      const upstream = await route.fetch();
      assert.equal(upstream.status(), 201, "The server saved the first attempt before the response was dropped");
      committedReceipt = (await upstream.json()).receipt;
      await route.abort("internetdisconnected");
    });
    // Drop the automatic receipt lookup once too, so the explicit retry is exercised.
    let interruptedLookup = false;
    await student.route("**/api/v1/assignment-intake/preview", async (route) => {
      if (committedReceipt && !interruptedLookup) {
        interruptedLookup = true;
        return route.abort("internetdisconnected");
      }
      return route.continue();
    });
    await student.getByRole("button", { name: "Nộp bài", exact: true }).click();
    if (!baseline) {
      const retry = student.getByRole("button", { name: "Thử nộp lại", exact: true });
      await retry.waitFor();
      assert.ok(committedReceipt, "A receipt exists despite the lost connection");
      const [retried] = await Promise.all([
        student.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/assignment-intake/submit"),
        retry.click(),
      ]);
      assert.equal(retried.status(), 200);
      assert.equal(retried.request().postDataJSON().uploadId, firstUploadId, "Retry reused the same upload");
      assert.deepEqual((await retried.json()).receipt, committedReceipt);
    }
    const receipt = student.getByRole("heading", { name: "Đã nộp bài", exact: true });
    await receipt.waitFor();
    const receiptText = await student.getByRole("status").filter({ has: receipt }).innerText();
    await student.reload();
    await receipt.waitFor();
    assert.equal(await student.getByRole("status").filter({ has: receipt }).innerText(), receiptText);
    await capture(student, "01-mobile-receipt");

    await home.click();
    const row = teacher.getByTestId("assignment-work-item").and(teacher.locator(`[data-assignment-id="${assignment.id}"]`));
    if (baseline) {
      await teacher.getByRole("heading", { name: /Tổng quan|Trang chủ/ }).first().waitFor();
      await capture(teacher, "02-home");
      await openGroup();
      await teacher.getByRole("button", { name: "Làm mới bài nộp", exact: true }).click();
      await teacher.getByRole("button", { name: "Xem bài và duyệt", exact: true }).click();
    } else {
      const region = teacher.getByRole("region", { name: /^Việc cần làm/ });
      await row.getByText(taskTitle, { exact: true }).waitFor();
      await row.getByText("Cần duyệt", { exact: true }).waitFor();
      await row.getByText(/Nháp/i).waitFor();
      await capture(teacher, "02-home");
      await region.scrollIntoViewIfNeeded();
      await capture(teacher, "02b-work-queue");
      const review = row.getByRole("button", { name: "Xem bài và duyệt", exact: true });
      await review.focus();
      await teacher.keyboard.press("Enter");
    }

    const dialog = teacher.getByRole("dialog", { name: "Duyệt nhận định", exact: true });
    const note = dialog.getByRole("textbox", { name: /^Nhận định có minh chứng/ });
    async function waitForOriginal() {
      await dialog.getByText(`Bài gốc · ${originalName}`, { exact: true }).waitFor();
      const original = dialog.getByRole("img", { name: "Ảnh bài làm gốc", exact: true });
      await original.waitFor();
      await teacher.waitForFunction((element) => element.complete && element.naturalWidth > 0, await original.elementHandle());
    }
    await waitForOriginal();
    await note.fill(firstNote);
    await capture(teacher, "03-review");
    async function approve(button) {
      const [response] = await Promise.all([
        teacher.waitForResponse((result) => new URL(result.url()).pathname === assignmentPath(assignment.id) + "/review"),
        dialog.getByRole("button", { name: button, exact: true }).click(),
      ]);
      return response;
    }
    const initialReview = await approve("Duyệt nhận định");
    assert.ok([200, 201].includes(initialReview.status()));
    const { claim: approved } = await initialReview.json();
    assert.equal(approved.studentId, first.id);
    await teacher.getByText("Đã duyệt nhận định", { exact: true }).waitFor();

    async function openProfile() {
      const [history] = await Promise.all([
        teacher.waitForResponse((response) => (
          response.request().method() === "GET" && new URL(response.url()).pathname === `/api/v1/students/${first.id}/history`
        )),
        teacher.getByRole("button", { name: "Mở hồ sơ học sinh", exact: true }).click(),
      ]);
      assert.equal(history.status(), 200, "Review opens the profile of the exact pupil ID");
      assert.deepEqual((await api(`/api/v1/students/${peer.id}/history`, undefined, 200, "GET")).claims, []);
    }
    await openProfile();
    await teacher.getByText(firstNote, { exact: true }).waitFor();
    await capture(teacher, "04-profile");
    if (baseline) {
      console.log("PASS baseline evidence for mobile receipt, home, review, and pupil profile.");
      return;
    }

    async function changeEvidence(claim, detail) {
      const path = `/api/v1/evidence/${claim.evidenceIds[0]}`;
      const { evidence } = await api(path, undefined, 200, "GET");
      await api(path, { status: "corrected", detail }, 200, "PATCH", { "If-Match-Version": String(evidence.version) });
    }
    await changeEvidence(approved, "Cần xem lại điều kiện trong nhận định đã duyệt.");
    await home.click();
    await row.getByText("Cần duyệt lại · Nguồn đã thay đổi", { exact: true }).waitFor();
    await row.getByRole("button", { name: "Xem và duyệt lại", exact: true }).click();
    await waitForOriginal();
    await note.fill(secondNote);
    await changeEvidence(approved, "Đối chiếu thêm bước biến đổi trên ảnh trước khi duyệt.");
    const stale = await approve("Duyệt lại nhận định");
    assert.equal(stale.status(), 409);
    await dialog.getByRole("alert").filter({ hasText: /^Phiên bản đã thay đổi/ }).waitFor();
    await capture(teacher, "05-review-conflict");
    assert.equal(await note.inputValue(), secondNote);
    await dialog.getByRole("button", { name: "Tải phiên bản mới", exact: true }).click();
    await waitForOriginal();
    assert.equal(await note.inputValue(), secondNote, "Loading the new source preserves the tutor's draft");
    const reviewed = await approve("Duyệt lại nhận định");
    assert.ok([200, 201].includes(reviewed.status()));
    const { claim: current } = await reviewed.json();
    assert.equal(current.id, approved.id);
    assert.ok(current.revision > approved.revision);
    await dialog.getByText("Đã duyệt nhận định", { exact: true }).waitFor();
    await openProfile();
    await teacher.getByText(secondNote, { exact: true }).waitFor();

    // Candidate-only planning flow follows the profile's current approved revision.
    await teacher.getByRole("tab", { name: "Lộ trình", exact: true }).click();
    await teacher.getByRole("button", { name: "Tạo buổi riêng", exact: true }).click();
    const create = teacher.getByRole("dialog", { name: /buổi riêng/i });
    await create.getByLabel("Tên buổi", { exact: true }).fill(planTitle);
    await create.getByLabel("Nội dung soạn tay", { exact: true }).fill(content);
    await create.getByRole("checkbox", { name: new RegExp(secondNote) }).check();
    await capture(teacher, "06-next-session");
    const [planned] = await Promise.all([
      teacher.waitForResponse((response) => new URL(response.url()).pathname === `/api/v1/students/${first.id}/next-session`),
      create.getByRole("button", { name: "Tạo buổi riêng", exact: true }).click(),
    ]);
    assert.equal(planned.status(), 201);
    const { session } = await planned.json();
    assert.equal(session.primaryStudentId, first.id);
    assert.equal(session.status, "draft");
    assert.deepEqual(session.RoomMember_sessionId_items.map(({ studentId }) => studentId), [first.id]);
    const [activity] = session.Activity_sessionId_items;
    assert.deepEqual(activity.sourceClaimRefs, [{ claimId: current.id, revision: current.revision }]);
    const activityRow = teacher.locator(`[data-activity-id="${activity.id}"]`);
    const [completed] = await Promise.all([
      teacher.waitForResponse((response) => new URL(response.url()).pathname === sessionPath(session.id) + `/activities/${activity.id}/complete`),
      activityRow.getByRole("button", { name: "Đánh dấu đã thực hiện", exact: true }).click(),
    ]);
    assert.equal(completed.status(), 200);
    const result = (await completed.json()).session;
    assert.deepEqual(result.completedActivityIds, [activity.id]);
    await activityRow.getByText("Đã thực hiện", { exact: true }).waitFor();
    await capture(teacher, "07-activity-completed");
    await changeEvidence(current, "Phiên bản nguồn cập nhật sau buổi dạy riêng.");
    await home.click();
    await row.getByText("Cần duyệt lại · Nguồn đã thay đổi", { exact: true }).waitFor();
    await row.getByRole("button", { name: "Xem và duyệt lại", exact: true }).click();
    await waitForOriginal();
    await openProfile();
    await teacher.getByRole("tab", { name: "Lộ trình", exact: true }).click();
    const historyRow = teacher.locator(`[data-session-id="${session.id}"]`);
    await historyRow.getByRole("button", { name: "Xem lại buổi học", exact: true }).click();
    await teacher.getByText("Nguồn đã thay đổi. Cần kiểm tra lại.", { exact: true }).waitFor();
    await capture(teacher, "08-stale-plan");
    console.log("PASS two sessions with AI off: mobile lost-response retry, correct draft queue and pupil, conflict recovery, plan and stale-source alert.");
  } finally {
    await browser.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
