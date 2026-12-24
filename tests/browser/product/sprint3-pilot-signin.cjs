const assert = require("node:assert/strict");
const { mkdir } = require("node:fs/promises");
const { join } = require("node:path");
const { chromium } = require("playwright-core");

async function run() {
  const base = new URL(process.env.BROWSER_BASE_URL || "");
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(base.hostname), "Use isolated local data");
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER_CHROMIUM_EXECUTABLE || undefined,
  });
  try {
    const context = await browser.newContext({
      colorScheme: "light",
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    let mockCalls = 0;
    await page.route("**/api/v1/auth/capabilities", route => route.fulfill({
      json: { pilot: true, demoAvailable: false },
    }));
    await page.route("**/api/v1/auth/mock", async route => {
      mockCalls++;
      await route.fulfill({ status: 404 });
    });
    await page.route("**/api/v1/auth/google/start", route => route.fulfill({
      status: 503,
      json: { error: {
        code: "AUTH_UNAVAILABLE",
        message: "Google chưa được cấu hình",
        requestId: "fixture",
      } },
    }));
    const callback = new URL("/", base);
    callback.search = new URLSearchParams({
      error: "access_denied",
      error_description: "synthetic Google response",
      state: "synthetic-callback",
      ref: "pilot",
    });
    await page.goto(callback.href);
    await page.getByRole("heading", { name: "Đăng nhập pilot gia sư 1:1" }).waitFor();
    await page.getByRole("alert").filter({ hasText: "Bạn đã dừng đăng nhập bằng Google" }).waitFor();
    const cleaned = new URL(page.url());
    assert.equal(cleaned.search, "?ref=pilot");
    assert.equal(await page.getByRole("button", { name: /Demo Hoàng Nam/ }).count(), 0);
    const directory = process.env.BROWSER_EVIDENCE_DIR;
    if (directory) {
      await mkdir(directory, { recursive: true });
      await page.screenshot({ path: join(directory, "after-pilot-sign-in.png"), animations: "disabled" });
    }
    await page.getByRole("button", { name: "Đăng nhập bằng Google" }).click();
    await page.getByRole("alert").filter({ hasText: "Google chưa được cấu hình" }).waitFor();
    assert.equal(mockCalls, 0, "Pilot never attempts a demo login when Google is unavailable");
    console.log("PASS pilot login UI with stubbed capabilities: cancelled consent, clean URL, and no demo fallback.");
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
