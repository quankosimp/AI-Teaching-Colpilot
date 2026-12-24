const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { chromium, devices } = require("playwright-core");

const image = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/gkAAAAASUVORK5CYII=",
  "base64",
);

async function run() {
  assert.ok(process.env.BROWSER_BASE_URL, "Set BROWSER_BASE_URL to a disposable local stack");
  const base = new URL(process.env.BROWSER_BASE_URL);
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname), "Use a disposable loopback stack");
  const { origin } = base;
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER_CHROMIUM_EXECUTABLE || undefined,
  });

  try {
    const teacherContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const studentContext = await browser.newContext(devices["Pixel 7"]);
    const student = await studentContext.newPage();
    const teacher = await teacherContext.newPage();
    student.setDefaultTimeout(10_000);
    teacher.setDefaultTimeout(10_000);

    const login = await teacherContext.request.post(origin + "/api/v1/auth/mock", {
      headers: { Origin: origin },
      data: { account: "teacher-a" },
    });
    assert.equal(login.status(), 200, "Sign in with the fixture's demo teacher");
    const { accessToken } = await login.json();
    async function setup(path, data, status, method = "POST") {
      const response = await teacherContext.request.fetch(origin + "/api/v1/" + path, {
        method,
        headers: {
          Origin: origin,
          Authorization: `Bearer ${accessToken}`,
          "Idempotency-Key": randomUUID(),
        },
        data,
      });
      assert.equal(response.status(), status, `Prepare fixture: ${path}`);
      return response.json();
    }
    const label = randomUUID().slice(0, 8);
    const groupName = `Toán 9 · Sprint 1 ${label}`;
    const name = `Học sinh trùng tên ${label}`;
    const taskTitle = `Bài căn thức ${label}`;
    const originalName = `bai-lam-${label}.png`;
    const note = `Cần viết điều kiện xác định trước bước bình phương · ${label}`;
    async function createStudent(goal) {
      const result = await setup("students", {
        name,
        grade: "Lớp 9",
        subject: "Toán",
        goal,
        strengths: [],
        gaps: [],
        notes: "",
        status: "active",
      }, 201);
      return result.student;
    }
    const first = await createStudent("Ôn căn thức");
    const peer = await createStudent("Ôn hình tròn");
    assert.notEqual(first.id, peer.id);
    await setup(`students/${first.id}/ai-consent`, { granted: false }, 200, "PUT");
    await setup("groups", {
      name: groupName,
      subject: "Toán",
      grade: "Lớp 9",
      studentIds: [first.id, peer.id],
    }, 201);

    await teacher.goto(origin);
    await teacher.getByRole("button", { name: "Lớp", exact: true }).click();
    await teacher.getByRole("button", { name: new RegExp(groupName) }).click();
    await teacher.getByRole("button", { name: "Soạn giáo án AI", exact: true }).click();
    await teacher.getByRole("heading", { name: "Thu bài ngoài phòng học", exact: true }).waitFor();
    const target = teacher.getByRole("combobox", { name: /^Học sinh nhận bài/ });
    await target.selectOption(first.id);
    const optionLabels = await target.getByRole("option").allTextContents();
    assert.equal(optionLabels.filter((text) => text.startsWith(name)).length, 2);
    assert.equal(new Set(optionLabels.filter((text) => text.startsWith(name))).size, 2, "Same-name students have distinguishable labels");
    await teacher.getByLabel("Tên bài", { exact: true }).fill(taskTitle);
    await teacher.getByRole("button", { name: "Tạo link nộp bài", exact: true }).click();
    const link = await teacher.getByRole("textbox", { name: "Link nộp bài", exact: true }).inputValue();
    const studentLink = new URL(link, origin);
    assert.equal(studentLink.origin, origin, "Student link belongs to the disposable stack");
    assert.ok(studentLink.searchParams.has("assignment"), "Link opens standalone submission");

    await student.goto(studentLink.href);
    await student.getByText(taskTitle, { exact: true }).waitFor();
    await student.getByLabel(/^Ảnh hoặc PDF bài làm/).setInputFiles({
      name: originalName,
      mimeType: "image/png",
      buffer: image,
    });
    let interrupted = false;
    await student.route("**/*", async (route) => {
      if (!interrupted && route.request().method() === "PUT") {
        interrupted = true;
        await route.abort();
      } else {
        await route.continue();
      }
    });
    await student.getByRole("button", { name: "Nộp bài", exact: true }).click();
    const retry = student.getByRole("button", { name: "Thử nộp lại", exact: true });
    await retry.waitFor();
    assert.equal(interrupted, true, "Browser test interrupted the first upload");
    await retry.click();
    const receipt = student.getByRole("heading", { name: "Đã nộp bài", exact: true });
    await receipt.waitFor();
    await student.reload();
    await receipt.waitFor();
    console.log("PASS student uploads without a live room, retries after a transport error, and retains receipt after reload.");

    await teacher.getByRole("button", { name: "Làm mới bài nộp", exact: true }).click();
    await teacher.getByRole("button", { name: "Xem bài và duyệt", exact: true }).click();
    const dialog = teacher.getByRole("dialog", { name: "Duyệt nhận định", exact: true });
    await dialog.getByText(`Bài gốc · ${originalName}`, { exact: true }).waitFor();
    const original = dialog.getByRole("img", { name: "Ảnh bài làm gốc", exact: true });
    await original.waitFor();
    await teacher.waitForFunction((element) => element.complete && element.naturalWidth > 0, await original.elementHandle());
    await dialog.getByLabel("Nhận định có minh chứng", { exact: true }).fill(note);
    await dialog.getByRole("button", { name: "Duyệt nhận định", exact: true }).click();
    await teacher.getByText("Đã duyệt nhận định", { exact: true }).waitFor();
    const [history] = await Promise.all([
      teacher.waitForResponse((response) => (
        response.request().method() === "GET" &&
        new URL(response.url()).pathname === `/api/v1/students/${first.id}/history`
      )),
      teacher.getByRole("button", { name: "Mở hồ sơ học sinh", exact: true }).click(),
    ]);
    assert.equal(history.status(), 200);
    await teacher.getByText(note, { exact: true }).waitFor();
    console.log("PASS teacher previews the original image, approves a manual note with AI off, and opens the correct same-name profile.");
  } finally {
    await browser.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
