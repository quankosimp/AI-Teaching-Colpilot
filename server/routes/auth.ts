import { Router } from "express";
import { isAIConfigured } from "../ai/index.js";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { SignJWT } from "jose";
import {
  CodeChallengeMethod,
  OAuth2Client,
  type TokenPayload,
} from "google-auth-library";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { AuthMockInput } from "../../contracts/api.js";
import {
  asyncRoute,
  db,
  fail,
  requireTeacher,
  type AppConfig,
} from "../context.js";
import { disconnectTeacherSockets } from "../realtime.js";
import type { Response } from "express";

const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const random = () => randomBytes(32).toString("base64url");
const googleFlowMaxAge = 10 * 60_000;
const googleCallbackInput = z.strictObject({
  code: z.string().min(1),
  state: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
const cookieOptions = (config: AppConfig) => ({
  httpOnly: true,
  secure: config.mode === "production" || config.mode === "staging",
  sameSite: "strict" as const,
  path: "/api/v1/auth",
  maxAge: 7 * 86400_000,
});
const clearCookieOptions = (config: AppConfig) => {
  const { maxAge: _maxAge, ...options } = cookieOptions(config);
  return options;
};
async function access(config: AppConfig, teacherId: string, sessionId: string) {
  return new SignJWT({ sid: sessionId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("teaching-copilot")
    .setAudience("teacher")
    .setSubject(teacherId)
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(config.jwtSecret);
}
async function issue(config: AppConfig, res: Response, teacherId: string) {
  const token = random();
  const session = await db.teacherAuthSession.create({
    data: {
      teacherId,
      refreshTokenHash: digest(token),
      expiresAt: new Date(Date.now() + 7 * 86400_000),
    },
  });
  res.cookie("copilot_refresh", token, cookieOptions(config));
  return res.json({ accessToken: await access(config, teacherId, session.id) });
}

function setupGoogle(config: AppConfig) {
  const { googleClientId, googleClientSecret, googleRedirectUri } = config;
  if (
    !googleClientId ||
    !googleClientSecret ||
    !googleRedirectUri ||
    (config.mode === "staging" && !config.googlePilotAllowedEmails?.size)
  )
    return null;

  const redirect = URL.parse(googleRedirectUri);
  if (
    !redirect ||
    !["http:", "https:"].includes(redirect.protocol) ||
    redirect.origin !== config.origin ||
    redirect.username ||
    redirect.password ||
    redirect.search ||
    redirect.hash
  )
    return null;

  return {
    audience: googleClientId,
    client: new OAuth2Client(googleClientId, googleClientSecret, googleRedirectUri),
  };
}

async function findOrCreateGoogleTeacher(
  subject: string,
  email: string,
  name: string,
) {
  const where = {
    provider_providerSubject: {
      provider: "google" as const,
      providerSubject: subject,
    },
  };
  const include = { teacherIdRef: { select: { status: true } } };
  try {
    return await db.teacherOAuthIdentity.upsert({
      where,
      include,
      update: {},
      create: {
        provider: "google",
        providerSubject: subject,
        teacherIdRef: { create: { email, name, workspaceId: randomUUID() } },
      },
    });
  } catch (error) {
    // Two first-time sign-ins can race on the unique Google subject.
    if (
      !(error instanceof Prisma.PrismaClientKnownRequestError) ||
      error.code !== "P2002"
    )
      throw error;
    return db.teacherOAuthIdentity.findUniqueOrThrow({ where, include });
  }
}

export function authRouter(config: AppConfig) {
  const r = Router();
  const google = setupGoogle(config);
  const demoAvailable = config.mode === "local_mock" || config.mode === "test";
  r.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  r.get("/capabilities", (_req, res) => {
    res.json({ pilot: config.mode === "staging", demoAvailable });
  });
  r.post(
    "/mock",
    asyncRoute(async (req, res) => {
      if (!demoAvailable)
        return fail(res, 404, "NOT_FOUND", "Không khả dụng");
      const parsed = AuthMockInput.safeParse(req.body);
      if (!parsed.success)
        return fail(res, 400, "VALIDATION_ERROR", "Tài khoản không hợp lệ");
      const identity = await db.teacherOAuthIdentity.findUnique({
        where: {
          provider_providerSubject: {
            provider: "mock",
            providerSubject: parsed.data.account,
          },
        },
        include: { teacherIdRef: true },
      });
      if (!identity || identity.teacherIdRef.status !== "active")
        return fail(res, 401, "UNAUTHORIZED", "Tài khoản demo chưa được tạo");
      return issue(config, res, identity.teacherId);
    }),
  );
  r.post(
    "/refresh",
    asyncRoute(async (req, res) => {
      const raw = req.cookies?.copilot_refresh;
      if (typeof raw !== "string")
        return fail(res, 401, "UNAUTHORIZED", "Cần đăng nhập");
      const old = await db.teacherAuthSession.findUnique({
        where: { refreshTokenHash: digest(raw) },
        include: { teacherIdRef: true },
      });
      if (
        !old ||
        old.revokedAt ||
        old.expiresAt <= new Date() ||
        old.teacherIdRef.status !== "active"
      )
        return fail(res, 401, "UNAUTHORIZED", "Phiên đã hết hạn");
      const nextToken = random();
      const next = await db.$transaction(async (tx) => {
        const changed = await tx.teacherAuthSession.updateMany({
          where: { id: old.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        if (changed.count !== 1) return null;
        return tx.teacherAuthSession.create({
          data: {
            teacherId: old.teacherId,
            refreshTokenHash: digest(nextToken),
            expiresAt: new Date(Date.now() + 7 * 86400_000),
          },
        });
      });
      if (!next) return fail(res, 401, "UNAUTHORIZED", "Phiên đã thu hồi");
      res.cookie("copilot_refresh", nextToken, cookieOptions(config));
      return res.json({
        accessToken: await access(config, old.teacherId, next.id),
      });
    }),
  );
  r.post(
    "/logout",
    requireTeacher(config),
    asyncRoute(async (req, res) => {
      const raw = req.cookies?.copilot_refresh;
      const cookieSession =
        typeof raw === "string"
          ? await db.teacherAuthSession.findUnique({
              where: { refreshTokenHash: digest(raw) },
              select: { teacherId: true },
            })
          : null;
      const match =
        typeof raw === "string" &&
        cookieSession?.teacherId === res.locals.actor.id
          ? [{ refreshTokenHash: digest(raw) }]
          : [];
      const toRevoke = await db.teacherAuthSession.findMany({
        where: {
          teacherId: res.locals.actor.id,
          revokedAt: null,
          OR: [{ id: res.locals.actor.sessionId }, ...match],
        },
        select: { id: true },
      });
      await db.teacherAuthSession.updateMany({
        where: {
          teacherId: res.locals.actor.id,
          revokedAt: null,
          OR: [{ id: res.locals.actor.sessionId }, ...match],
        },
        data: { revokedAt: new Date() },
      });
      disconnectTeacherSockets(
        res.locals.actor.id,
        toRevoke.map((item) => item.id),
      );
      if (!cookieSession || cookieSession.teacherId === res.locals.actor.id)
        res.clearCookie("copilot_refresh", clearCookieOptions(config));
      return res.status(204).end();
    }),
  );
  r.get(
    "/me",
    requireTeacher(config),
    asyncRoute(async (_req, res) => {
      const teacher = await db.teacher.findUniqueOrThrow({
        where: { id: res.locals.actor.id },
        select: { id: true, name: true, email: true, workspaceId: true },
      });
      return res.json({
        teacher,
        featureFlags: {
          ai: process.env.ENABLE_AI === "true" && isAIConfigured(),
          recording: false,
        },
      });
    }),
  );
  r.get(
    "/google/start",
    asyncRoute(async (_req, res) => {
      if (!google)
        return fail(res, 503, "AUTH_UNAVAILABLE", "Google chưa được cấu hình");
      const state = random();
      const verifier = random();
      const nonce = random();
      const expiresAt = Date.now() + googleFlowMaxAge;
      res.cookie("oauth_state", `${state}.${verifier}.${nonce}.${expiresAt}`, {
        ...cookieOptions(config),
        sameSite: "lax",
        signed: true,
        maxAge: googleFlowMaxAge,
      });
      const challenge = createHash("sha256")
        .update(verifier)
        .digest("base64url");
      return res.json({
        url: google.client.generateAuthUrl({
          scope: ["openid", "email", "profile"],
          state,
          nonce,
          access_type: "online",
          prompt: "select_account",
          code_challenge: challenge,
          code_challenge_method: CodeChallengeMethod.S256,
        }),
      });
    }),
  );
  r.post(
    "/google/callback",
    asyncRoute(async (req, res) => {
      if (!google)
        return fail(res, 503, "AUTH_UNAVAILABLE", "Google chưa được cấu hình");
      const body = googleCallbackInput.safeParse(req.body);
      const stored = req.signedCookies?.oauth_state;
      if (!body.success || typeof stored !== "string")
        return fail(res, 400, "VALIDATION_ERROR", "OAuth state không hợp lệ");
      const [state, verifier, nonce, expiry] = stored.split(".");
      const expiresAt = Number(expiry);
      const a = Buffer.from(state || "");
      const b = Buffer.from(body.data.state);
      if (
        !verifier ||
        !nonce ||
        !Number.isSafeInteger(expiresAt) ||
        expiresAt <= Date.now() ||
        a.length !== b.length ||
        !timingSafeEqual(a, b)
      )
        return fail(res, 400, "VALIDATION_ERROR", "OAuth state không hợp lệ");
      res.clearCookie("oauth_state", {
        ...clearCookieOptions(config),
        sameSite: "lax",
      });
      let p: TokenPayload | undefined;
      try {
        const { tokens } = await google.client.getToken({
          code: body.data.code,
          codeVerifier: verifier,
        });
        if (tokens.id_token) {
          const ticket = await google.client.verifyIdToken({
            idToken: tokens.id_token,
            audience: google.audience,
          });
          p = ticket.getPayload();
        }
      } catch {
        return fail(
          res,
          401,
          "UNAUTHORIZED",
          "Không thể xác minh đăng nhập Google",
        );
      }
      if (
        !p?.sub ||
        !p.email ||
        p.email_verified !== true ||
        p.nonce !== nonce ||
        !["accounts.google.com", "https://accounts.google.com"].includes(
          p.iss || "",
        )
      )
        return fail(res, 401, "UNAUTHORIZED", "Google identity không hợp lệ");
      const email = p.email.toLowerCase();
      const allowlist = config.googlePilotAllowedEmails;
      // Google is authoritative for Gmail and hosted Workspace addresses.
      if (
        allowlist &&
        (!allowlist.has(email) || (!email.endsWith("@gmail.com") && !p.hd))
      )
        return fail(
          res,
          403,
          "PERMISSION_DENIED",
          "Tài khoản Google chưa được mời tham gia",
        );

      const identity = await findOrCreateGoogleTeacher(
        p.sub,
        p.email,
        p.name || p.email,
      );
      if (identity.teacherIdRef.status !== "active")
        return fail(
          res,
          403,
          "PERMISSION_DENIED",
          "Tài khoản giáo viên đã bị vô hiệu hóa",
        );
      return issue(config, res, identity.teacherId);
    }),
  );
  return r;
}
