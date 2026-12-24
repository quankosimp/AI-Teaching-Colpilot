import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { test, type TestContext } from "node:test";
import type { Prisma } from "@prisma/client";
import {
  LoginTicket,
  OAuth2Client,
  type GetTokenOptions,
  type TokenPayload,
  type VerifyIdTokenOptions,
} from "google-auth-library";
import { jwtVerify } from "jose";
import { createApp } from "../../server/app.js";
import { db, type AppConfig } from "../../server/context.js";

const origin = "https://tutors.example.test";
const config: AppConfig = {
  mode: "staging",
  origin,
  allowedOrigins: [origin],
  jwtSecret: new TextEncoder().encode("local-oauth-test-signing-secret-only"),
  googleClientId: "local-test.apps.googleusercontent.com",
  googleClientSecret: "local-test-placeholder",
  googleRedirectUri: `${origin}/`,
  googlePilotAllowedEmails: new Set(["tutor@gmail.com", "workspace@example.test"]),
};

async function listen(t: TestContext, overrides: Partial<AppConfig> = {}) {
  const server = createApp({ ...config, ...overrides }).listen(0, "127.0.0.1");
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return (path: string, init?: RequestInit) =>
    fetch(`http://127.0.0.1:${address.port}/api/v1/auth${path}`, init);
}

type CallAuth = Awaited<ReturnType<typeof listen>>;

async function begin(call: CallAuth) {
  const response = await call("/google/start");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const header = response.headers.get("set-cookie");
  assert.ok(header);
  assert.match(header, /; Max-Age=600;/);
  assert.match(header, /; HttpOnly; Secure; SameSite=Lax$/);
  const url = new URL((await response.json()).url);
  return { url, cookie: header.split(";", 1)[0] };
}

function callback(call: CallAuth, cookie: string, state: string, refererOrigin = origin) {
  return call("/google/callback", {
    method: "POST",
    headers: { Origin: refererOrigin, Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ code: "local-provider-code", state }),
  });
}

test("OAuth start fails closed without staging invitations or the canonical HTTPS origin", async (t) => {
  for (const overrides of [
    { googlePilotAllowedEmails: undefined },
    { googleClientSecret: undefined },
    { googleRedirectUri: "https://different.example.test/" },
  ]) {
    const call = await listen(t, overrides);
    const response = await call("/google/start");
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, "AUTH_UNAVAILABLE");
    assert.equal(response.headers.has("set-cookie"), false);
  }
});

test("Auth capabilities hide demo outside local mode, and staging rejects mock sign-in", async (t) => {
  const staging = await listen(t);
  const capabilities = await staging("/capabilities");
  assert.equal(capabilities.headers.get("cache-control"), "no-store");
  assert.deepEqual(await capabilities.json(), { pilot: true, demoAvailable: false });
  const mock = await staging("/mock", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ account: "teacher-a" }),
  });
  assert.equal(mock.status, 404);
  assert.equal(mock.headers.has("set-cookie"), false);

  const local = await listen(t, { mode: "local_mock" });
  assert.deepEqual(await (await local("/capabilities")).json(), { pilot: false, demoAvailable: true });
  const production = await listen(t, { mode: "production", googlePilotAllowedEmails: undefined });
  assert.deepEqual(await (await production("/capabilities")).json(), { pilot: false, demoAvailable: false });
  assert.equal((await production("/google/start")).status, 200);
});

test("Google OAuth callback binds PKCE, signed state, nonce, and invited identity (local provider stubs)", async (t) => {
  const call = await listen(t);
  const { url, cookie } = await begin(call);
  const params = url.searchParams;
  const state = params.get("state");
  const nonce = params.get("nonce");
  assert.ok(state && nonce);
  assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(params.get("client_id"), config.googleClientId);
  assert.equal(params.get("redirect_uri"), config.googleRedirectUri);
  assert.equal(params.get("response_type"), "code");
  assert.equal(params.get("access_type"), "online");
  assert.equal(params.get("scope"), "openid email profile");
  assert.equal(params.get("code_challenge_method"), "S256");
  assert.equal(params.has("client_secret"), false);

  let tokenExchangeError = false;
  const tokenExchange = t.mock.method(OAuth2Client.prototype, "getToken", async ({ code, codeVerifier }: GetTokenOptions) => {
    assert.equal(code, "local-provider-code");
    assert.ok(codeVerifier);
    assert.equal(createHash("sha256").update(codeVerifier).digest("base64url"), params.get("code_challenge"));
    if (tokenExchangeError) throw new Error("local-provider-private-error");
    return { tokens: { id_token: "local-provider-identity-token" }, res: null };
  });
  let claims: Partial<TokenPayload> = {};
  const verify = t.mock.method(OAuth2Client.prototype, "verifyIdToken", async (input: VerifyIdTokenOptions) => {
    assert.deepEqual(input, { audience: config.googleClientId, idToken: "local-provider-identity-token" });
    return new LoginTicket(undefined, {
      nonce,
      iss: "https://accounts.google.com",
      aud: config.googleClientId!,
      sub: "local-provider-subject",
      email: "Tutor@gmail.com",
      email_verified: true,
      name: "Invited tutor",
      iat: 0,
      exp: 0,
      ...claims,
    });
  });

  let teacherStatus: "active" | "disabled" = "active";
  const identity = t.mock.fn(async ({ where, create }: Prisma.TeacherOAuthIdentityUpsertArgs) => {
    assert.deepEqual(where.provider_providerSubject, {
      provider: "google",
      providerSubject: "local-provider-subject",
    });
    const teacher = create.teacherIdRef?.create;
    assert.ok(teacher);
    assert.equal(teacher.email, "Tutor@gmail.com");
    assert.equal(teacher.name, "Invited tutor");
    assert.match(teacher.workspaceId, /^[\da-f-]{36}$/);
    return { teacherId: "pilot-teacher-id", teacherIdRef: { status: teacherStatus } };
  });
  const session = t.mock.fn(async ({ data }: Prisma.TeacherAuthSessionCreateArgs) => {
    assert.equal(data.teacherId, "pilot-teacher-id");
    assert.match(data.refreshTokenHash, /^[a-f0-9]{64}$/);
    return { id: "pilot-session-id" };
  });
  // Prisma exposes model operations through dynamic delegates.
  const originalUpsert = db.teacherOAuthIdentity.upsert;
  const originalCreate = db.teacherAuthSession.create;
  Reflect.set(db.teacherOAuthIdentity, "upsert", identity);
  Reflect.set(db.teacherAuthSession, "create", session);
  t.after(() => {
    Reflect.set(db.teacherOAuthIdentity, "upsert", originalUpsert);
    Reflect.set(db.teacherAuthSession, "create", originalCreate);
  });

  assert.equal((await callback(call, "", state)).status, 400);
  assert.equal((await callback(call, `${cookie}tampered`, state)).status, 400);
  assert.equal((await callback(call, cookie, "A".repeat(43))).status, 400);
  assert.equal((await callback(call, cookie, state, "https://wrong.example.test")).status, 403);
  const now = Date.now();
  const clock = t.mock.method(Date, "now", () => now + 11 * 60_000);
  assert.equal((await callback(call, cookie, state)).status, 400);
  clock.mock.restore();
  assert.equal(tokenExchange.mock.callCount(), 0);

  tokenExchangeError = true;
  const failed = await callback(call, cookie, state);
  assert.equal(failed.status, 401);
  assert.doesNotMatch(await failed.text(), /local-provider-private-error/);
  tokenExchangeError = false;

  for (const [invalidClaims, status] of [
    [{ nonce: "another-attempt" }, 401],
    [{ email_verified: false }, 401],
    [{ email: "outside-cohort@gmail.com" }, 403],
    [{ email: "workspace@example.test" }, 403],
  ] as const) {
    claims = invalidClaims;
    const result = await callback(call, cookie, state);
    assert.equal(result.status, status);
    assert.equal(result.headers.getSetCookie().some((value) => value.startsWith("copilot_refresh=")), false);
  }
  assert.equal(identity.mock.callCount(), 0);
  assert.equal(session.mock.callCount(), 0);

  claims = {};
  teacherStatus = "disabled";
  assert.equal((await callback(call, cookie, state)).status, 403);
  assert.equal(session.mock.callCount(), 0);

  teacherStatus = "active";
  const signedIn = await callback(call, cookie, state);
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.headers.get("cache-control"), "no-store");
  const [clearState, refreshCookie] = signedIn.headers.getSetCookie();
  assert.match(clearState, /^oauth_state=; .*HttpOnly; Secure; SameSite=Lax$/);
  assert.match(refreshCookie, /^copilot_refresh=.+; .*HttpOnly; Secure; SameSite=Strict$/);
  const { accessToken } = await signedIn.json();
  const { payload } = await jwtVerify(accessToken, config.jwtSecret, {
    issuer: "teaching-copilot",
    audience: "teacher",
  });
  assert.equal(payload.sub, "pilot-teacher-id");
  assert.equal(payload.sid, "pilot-session-id");
  assert.equal(session.mock.callCount(), 1);
  assert.equal(verify.mock.callCount(), 6);
});
