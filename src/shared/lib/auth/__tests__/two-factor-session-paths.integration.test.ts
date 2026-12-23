import {
  createAuthEndpoint,
  createEmailVerificationToken,
} from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { z } from "zod";

const { settings, stubProfile } = vi.hoisted(() => ({
  settings: { auth: { twoFactor: true, magicLink: true } },
  stubProfile: {
    id: "stub-anna",
    email: "anna@example.com",
    name: "Anna",
    emailVerified: true,
  },
}));

vi.mock("@/gato.config", () => ({
  default: { ...settings, security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  gatoConfig: settings,
  moduleEvents: [],
  moduleCommandHooks: [],
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [
    (
      await import("@/test/integration/stub-social-provider")
    ).stubSocialProvider({
      id: "stub",
      profile: stubProfile,
    }),
    {
      id: "project-sign-in",
      endpoints: {
        projectSignIn: createAuthEndpoint(
          "/test/sign-in",
          { method: "POST", body: z.object({ userId: z.string() }) },
          async (ctx) => {
            const { internalAdapter } = ctx.context;
            const user = await internalAdapter.findUserById(ctx.body.userId);
            const session = await internalAdapter.createSession(
              ctx.body.userId,
            );
            if (user === null) {
              throw new Error("the probe needs an existing user");
            }
            await setSessionCookie(ctx, { session, user });
            return ctx.json({ status: true });
          },
        ),
      },
    },
  ],
  auditSinks: [],
  moduleSubscribers: [],
}));

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { withImpersonationStart } from "@/shared/lib/auth/impersonation-start-scope";
import { prisma } from "@/shared/lib/prisma";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import { resetDatabase } from "@/test/integration/database";
import { signInThroughStub } from "@/test/integration/stub-social-provider";
import {
  BACKUP_CODE_1,
  createPasswordUser,
} from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const IN_FIFTEEN_MINUTES = new Date("2027-01-15T10:15:00.000Z");
const ANNA = "anna@example.com";
const BASIA = "basia@example.com";
const PASSWORD = "Password-123";
const NEW_PASSWORD = "New-password-456";
const CODE_AT_NOW = "559145";
const NEXT_CODE = "160649";

const TOKENS = {
  anna: {
    token: "fixture-token-anna",
    identifier: "magic-link:vuSGIHype4y-uIV3LS3vp4V7Qhm00tLKppYjJFzoIRM",
  },
  basia: {
    token: "fixture-token-basia",
    identifier: "magic-link:NsFXlFaka91RZ3Ao_Q9UM82R43cKiAT8vkWly863VJc",
  },
};

const REFUSED_LINK =
  "http://localhost:3000/sign-in?method=magic-link&error=SECOND_FACTOR_REQUIRED";
const FROM_LANDING = { "sec-fetch-site": "same-origin" };

let anna: { id: string; passwordAccountId: string };
let basia: { id: string; passwordAccountId: string };
let browser: AuthBrowser;

async function storeMagicLink(
  { identifier }: { identifier: string },
  email: string,
): Promise<void> {
  await prisma.verification.create({
    data: {
      identifier,
      value: JSON.stringify({ type: "magic-link", email }),
      expiresAt: IN_FIFTEEN_MINUTES,
    },
  });
}

function openMagicLink(
  { token }: { token: string },
  options: { errorCallbackURL?: string; headers?: Record<string, string> } = {},
): Promise<Response> {
  const query = new URLSearchParams({
    token,
    callbackURL: "/settings",
    errorCallbackURL: options.errorCallbackURL ?? "/sign-in?method=magic-link",
  });
  return browser.get(`/magic-link/verify?${query.toString()}`, options.headers);
}

function signIn(email: string, password = PASSWORD): Promise<Response> {
  return browser.post("/sign-in/email", { email, password });
}

async function signInWithCode(code = CODE_AT_NOW): Promise<void> {
  expect((await signIn(ANNA)).status).toBe(200);
  expect((await browser.post("/two-factor/verify-totp", { code })).status).toBe(
    200,
  );
}

function sessionsOf(userId: string): Promise<number> {
  return prisma.session.count({ where: { userId } });
}

function tokenRows(identifier: string): Promise<number> {
  return prisma.verification.count({ where: { identifier } });
}

async function accountOf(userId: string) {
  return prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      emailVerified: true,
      twoFactorEnabled: true,
      accounts: { select: { providerId: true } },
    },
  });
}

async function linkStub(userId: string): Promise<void> {
  await prisma.account.create({
    data: { userId, providerId: "stub", accountId: stubProfile.id },
  });
}

function landing(response: Response | null) {
  const location = new URL(
    response?.headers.get("location") ?? "",
    "http://localhost:3000",
  );
  return {
    status: response?.status,
    page: `${location.origin}${location.pathname}`,
    error: location.searchParams.get("error"),
  };
}

function sessionCookies(response: Response): string[] {
  return response.headers
    .getSetCookie()
    .filter((entry) => /^[^=]*session_(token|data)[^=]*=[^;]/.test(entry));
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mailCapture.clear();
  Object.assign(stubProfile, { id: "stub-anna", email: ANNA });
  await resetDatabase();
  anna = await createPasswordUser({
    email: ANNA,
    password: PASSWORD,
    factor: "on",
  });
  basia = await createPasswordUser({
    email: BASIA,
    password: PASSWORD,
    factor: "none",
  });
  browser = openAuthBrowser(auth.handler);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("password sign-in with the factor on", () => {
  it("asks for a code and leaves no session", async () => {
    const response = await signIn(ANNA);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      twoFactorRedirect: true,
      twoFactorMethods: ["totp"],
    });
    expect(sessionCookies(response)).toEqual([]);
    expect(await sessionsOf(anna.id)).toBe(0);
    expect(await browser.signedInEmail()).toBeNull();
  });

  it("the app code finishes it with one session", async () => {
    await signIn(ANNA);

    const response = await browser.post("/two-factor/verify-totp", {
      code: CODE_AT_NOW,
    });

    expect(response.status).toBe(200);
    expect(await sessionsOf(anna.id)).toBe(1);
    expect(await browser.signedInEmail()).toBe(ANNA);
  });

  it("a backup code finishes it with one session", async () => {
    await signIn(ANNA);

    const response = await browser.post("/two-factor/verify-backup-code", {
      code: BACKUP_CODE_1,
    });

    expect(response.status).toBe(200);
    expect(await sessionsOf(anna.id)).toBe(1);
    expect(await browser.signedInEmail()).toBe(ANNA);
  });

  it("a code outside its time gives no session", async () => {
    await signIn(ANNA);

    const response = await browser.post("/two-factor/verify-totp", {
      code: "829898",
    });

    expect(response.status).toBe(401);
    expect(await sessionsOf(anna.id)).toBe(0);
  });

  it("a code without the password step gives no session", async () => {
    const response = await browser.post("/two-factor/verify-totp", {
      code: CODE_AT_NOW,
    });

    expect(response.status).toBe(401);
    expect(await sessionsOf(anna.id)).toBe(0);
  });

  it("a user suspended before the code gets 403 BANNED_USER and no session", async () => {
    await signIn(ANNA);
    await prisma.user.update({
      where: { id: anna.id },
      data: { banned: true },
    });

    const response = await browser.post("/two-factor/verify-totp", {
      code: CODE_AT_NOW,
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "BANNED_USER" });
    expect(await sessionsOf(anna.id)).toBe(0);
    expect(await browser.signedInEmail()).toBeNull();
  });

  it("a factor turned on while the password is being checked asks for a code and leaves no session", async () => {
    const { password } = await auth.$context;
    const verify = password.verify;
    vi.spyOn(password, "verify").mockImplementation(async (input) => {
      const valid = await verify(input);
      await prisma.user.update({
        where: { id: basia.id },
        data: { twoFactorEnabled: true },
      });
      return valid;
    });

    const response = await signIn(BASIA);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ twoFactorRedirect: true });
    expect(sessionCookies(response)).toEqual([]);
    expect(await sessionsOf(basia.id)).toBe(0);
    expect(await browser.signedInEmail()).toBeNull();
  });
});

describe("a magic link of a user with the factor on", () => {
  it("opened from the landing page goes to the sign-in page and is not used up", async () => {
    await storeMagicLink(TOKENS.anna, ANNA);

    const response = await openMagicLink(TOKENS.anna, {
      headers: FROM_LANDING,
    });

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(REFUSED_LINK);
    expect(sessionCookies(response)).toEqual([]);
    expect(await sessionsOf(anna.id)).toBe(0);
    expect(await tokenRows(TOKENS.anna.identifier)).toBe(1);
  });

  it.each([ANNA, "Anna@Example.COM"])(
    "for an unverified %s, opened without Sec-Fetch-Site, keeps the password",
    async (email) => {
      await prisma.user.update({
        where: { id: anna.id },
        data: { emailVerified: false },
      });
      await storeMagicLink(TOKENS.anna, email);

      const response = await openMagicLink(TOKENS.anna);

      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(REFUSED_LINK);
      expect(await sessionsOf(anna.id)).toBe(0);
      expect(await tokenRows(TOKENS.anna.identifier)).toBe(1);
      expect(await accountOf(anna.id)).toEqual({
        emailVerified: false,
        twoFactorEnabled: true,
        accounts: [{ providerId: "credential" }],
      });
      expect(await (await signIn(ANNA)).json()).toEqual({
        twoFactorRedirect: true,
        twoFactorMethods: ["totp"],
      });
    },
  );

  it("does not replace the session she already has", async () => {
    await signInWithCode();
    await prisma.user.update({
      where: { id: anna.id },
      data: { emailVerified: false },
    });
    const before = await prisma.session.findMany({
      where: { userId: anna.id },
      select: { id: true },
    });
    await storeMagicLink(TOKENS.anna, ANNA);

    await openMagicLink(TOKENS.anna, { headers: FROM_LANDING });

    expect(before).toHaveLength(1);
    expect(
      await prisma.session.findMany({
        where: { userId: anna.id },
        select: { id: true },
      }),
    ).toEqual(before);
    expect(await browser.signedInEmail()).toBe(ANNA);
  });

  it("with its own error address in the app goes there with the error", async () => {
    await storeMagicLink(TOKENS.anna, ANNA);

    const response = await openMagicLink(TOKENS.anna, {
      headers: FROM_LANDING,
      errorCallbackURL: "/en/welcome?from=mail",
    });

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/en/welcome?from=mail&error=SECOND_FACTOR_REQUIRED",
    );
    expect(await sessionsOf(anna.id)).toBe(0);
    expect(await tokenRows(TOKENS.anna.identifier)).toBe(1);
  });

  it("with a foreign error address stays in the app", async () => {
    await storeMagicLink(TOKENS.anna, ANNA);

    const response = await openMagicLink(TOKENS.anna, {
      headers: FROM_LANDING,
      errorCallbackURL: "https://evil.example/x",
    });

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(REFUSED_LINK);
    expect(await sessionsOf(anna.id)).toBe(0);
  });

  it("followed from another site still goes to the landing page first", async () => {
    await storeMagicLink(TOKENS.anna, ANNA);

    const response = await openMagicLink(TOKENS.anna, {
      headers: { "sec-fetch-site": "cross-site" },
    });

    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/magic-link?token=fixture-token-anna&next=%2Fsettings",
    );
    expect(await sessionsOf(anna.id)).toBe(0);
  });
});

describe("social sign-in of a user with the factor on", () => {
  it("through a linked account lands on the sign-in page without a session", async () => {
    await linkStub(anna.id);

    const { callback } = await signInThroughStub(auth.handler, {
      provider: "stub",
    });

    expect(landing(callback)).toEqual({
      status: 302,
      page: "http://localhost:3000/sign-in",
      error: "SECOND_FACTOR_REQUIRED",
    });
    expect(callback === null ? null : sessionCookies(callback)).toEqual([]);
    expect(await sessionsOf(anna.id)).toBe(0);
  });

  it("through an account linked by the same email in this very sign-in is refused too", async () => {
    const { callback } = await signInThroughStub(auth.handler, {
      provider: "stub",
    });

    expect(landing(callback)).toEqual({
      status: 302,
      page: "http://localhost:3000/sign-in",
      error: "SECOND_FACTOR_REQUIRED",
    });
    expect(await sessionsOf(anna.id)).toBe(0);
  });

  it("with an id token in the body is refused as for everyone", async () => {
    await linkStub(anna.id);

    const response = await browser.post("/sign-in/social", {
      provider: "stub",
      idToken: { token: "stub-id-token" },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "SOCIAL_ID_TOKEN_NOT_SUPPORTED",
    });
    expect(await sessionsOf(anna.id)).toBe(0);
  });
});

describe("a user without the factor signs in as before", () => {
  it("with the password", async () => {
    const response = await signIn(BASIA);

    expect(response.status).toBe(200);
    expect(await sessionsOf(basia.id)).toBe(1);
    expect(await browser.signedInEmail()).toBe(BASIA);
  });

  it("with a magic link", async () => {
    await storeMagicLink(TOKENS.basia, BASIA);

    const response = await openMagicLink(TOKENS.basia, {
      headers: FROM_LANDING,
    });

    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/settings",
    );
    expect(await sessionsOf(basia.id)).toBe(1);
    expect(await browser.signedInEmail()).toBe(BASIA);
  });

  it("with a social account", async () => {
    Object.assign(stubProfile, { id: "stub-basia", email: BASIA });
    await linkStub(basia.id);

    const { callback } = await signInThroughStub(auth.handler, {
      provider: "stub",
    });

    expect(landing(callback).error).toBeNull();
    expect(await sessionsOf(basia.id)).toBe(1);
  });
});

describe("a sign-in method nobody listed", () => {
  it("of a project's own plugin answers 403 and creates no session", async () => {
    const response = await browser.post("/test/sign-in", { userId: anna.id });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "SECOND_FACTOR_REQUIRED",
    });
    expect(sessionCookies(response)).toEqual([]);
    expect(await sessionsOf(anna.id)).toBe(0);
  });

  it("of a project's own plugin works without the factor", async () => {
    const response = await browser.post("/test/sign-in", { userId: basia.id });

    expect(response.status).toBe(200);
    expect(await browser.signedInEmail()).toBe(BASIA);
  });

  it("outside any endpoint is refused", async () => {
    const { internalAdapter } = await auth.$context;

    await expect(internalAdapter.createSession(anna.id)).rejects.toMatchObject({
      status: "FORBIDDEN",
      body: { code: "SECOND_FACTOR_REQUIRED" },
    });
    expect(await sessionsOf(anna.id)).toBe(0);
  });

  it("the link that verifies an email signs nobody in", async () => {
    await prisma.user.update({
      where: { id: anna.id },
      data: { emailVerified: false },
    });
    const { secret } = await auth.$context;
    const token = await createEmailVerificationToken(secret, ANNA);

    const response = await browser.get(`/verify-email?token=${token}`);

    expect(response.status).toBe(200);
    expect((await accountOf(anna.id)).emailVerified).toBe(true);
    expect(await sessionsOf(anna.id)).toBe(0);
    expect(await browser.signedInEmail()).toBeNull();
  });
});

describe("the password of a user with the factor on", () => {
  it("can be changed: the new password, one new session, the factor still on", async () => {
    await signInWithCode();
    const before = await prisma.session.findFirstOrThrow({
      where: { userId: anna.id },
      select: { id: true },
    });

    const response = await browser.post("/change-password", {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
      revokeOtherSessions: true,
    });

    expect(response.status).toBe(200);
    const after = await prisma.session.findMany({
      where: { userId: anna.id },
      select: { id: true },
    });
    expect(after).toHaveLength(1);
    expect(after[0]?.id).not.toBe(before.id);
    expect(await browser.signedInEmail()).toBe(ANNA);
    expect((await accountOf(anna.id)).twoFactorEnabled).toBe(true);
    browser = openAuthBrowser(auth.handler);
    expect((await signIn(ANNA)).status).toBe(401);
    expect(await (await signIn(ANNA, NEW_PASSWORD)).json()).toMatchObject({
      twoFactorRedirect: true,
    });
  });

  it("cannot be changed between the password and the code", async () => {
    await signIn(ANNA);

    const response = await browser.post("/change-password", {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
      revokeOtherSessions: true,
    });

    expect(response.status).toBe(401);
    expect(await sessionsOf(anna.id)).toBe(0);
    expect((await signIn(ANNA)).status).toBe(200);
  });

  it("reset by mail leaves the factor on and signs nobody in", async () => {
    await browser.post("/request-password-reset", {
      email: ANNA,
      redirectTo: "http://localhost:3000/reset-password",
    });
    const { identifier } = await prisma.verification.findFirstOrThrow({
      where: { identifier: { startsWith: "reset-password:" } },
      select: { identifier: true },
    });

    const response = await browser.post("/reset-password", {
      token: identifier.slice("reset-password:".length),
      newPassword: NEW_PASSWORD,
    });

    expect(response.status).toBe(200);
    expect(await sessionsOf(anna.id)).toBe(0);
    expect((await accountOf(anna.id)).twoFactorEnabled).toBe(true);
    expect(await (await signIn(ANNA, NEW_PASSWORD)).json()).toEqual({
      twoFactorRedirect: true,
      twoFactorMethods: ["totp"],
    });
    expect(await sessionsOf(anna.id)).toBe(0);
  });
});

describe("impersonating a user with the factor on", () => {
  it("needs no code, cannot turn the factor off and ends in the admin's own session", async () => {
    const boss = await createPasswordUser({
      email: "boss@example.com",
      password: PASSWORD,
      factor: "none",
      role: "superadmin",
    });
    await signIn("boss@example.com");

    const started = await withImpersonationStart("TICKET-42", () =>
      browser.post("/admin/impersonate-user", { userId: anna.id }),
    );

    expect(started.status).toBe(200);
    expect(
      await prisma.session.findMany({
        where: { userId: anna.id },
        select: { impersonatedBy: true },
      }),
    ).toEqual([{ impersonatedBy: boss.id }]);
    expect(await browser.signedInEmail()).toBe(ANNA);

    const disabled = await browser.post("/two-factor/disable", {
      password: PASSWORD,
    });

    expect(disabled.status).toBe(403);
    expect(await disabled.json()).toMatchObject({
      code: "IMPERSONATION_BLOCKED",
    });
    expect((await accountOf(anna.id)).twoFactorEnabled).toBe(true);

    const stopped = await browser.post("/admin/stop-impersonating", {});

    expect(stopped.status).toBe(200);
    expect(await browser.signedInEmail()).toBe("boss@example.com");
    expect(await sessionsOf(anna.id)).toBe(0);
  });

  it("without the start of the users panel gives no session", async () => {
    await createPasswordUser({
      email: "boss@example.com",
      password: PASSWORD,
      factor: "none",
      role: "superadmin",
    });
    await signIn("boss@example.com");

    const response = await browser.post("/admin/impersonate-user", {
      userId: anna.id,
    });

    expect(response.status).toBe(403);
    expect(await sessionsOf(anna.id)).toBe(0);
  });
});

describe("the factor cannot be switched off by editing the user", () => {
  it("an admin's /admin/update-user answers 403 ADMIN_PANEL_ONLY", async () => {
    await createPasswordUser({
      email: "admin@example.com",
      password: PASSWORD,
      factor: "none",
      role: "admin",
    });
    await signIn("admin@example.com");

    const response = await browser.post("/admin/update-user", {
      userId: anna.id,
      data: { twoFactorEnabled: false },
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "ADMIN_PANEL_ONLY" });
    expect((await accountOf(anna.id)).twoFactorEnabled).toBe(true);
  });

  it("her own /update-user is refused", async () => {
    await signInWithCode(NEXT_CODE);

    const response = await browser.post("/update-user", {
      twoFactorEnabled: false,
    });

    expect(response.ok).toBe(false);
    expect((await accountOf(anna.id)).twoFactorEnabled).toBe(true);
  });
});
