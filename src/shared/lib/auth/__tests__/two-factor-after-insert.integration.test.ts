import { createAuthEndpoint } from "better-auth/api";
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
import type { AuditEvent } from "@/shared/lib/audit";

const { settings, stubProfile, recorded, database } = vi.hoisted(() => ({
  settings: {
    auth: { twoFactor: true, magicLink: true, socialSignInForSuperadmin: true },
  },
  stubProfile: {
    id: "stub-basia",
    email: "basia@example.com",
    name: "Basia",
    emailVerified: true,
  },
  recorded: [] as AuditEvent[],
  database: {
    beforeSessionInsert: null as (() => Promise<void>) | null,
    failReadAfterInsert: false,
    failNextUserRead: false,
    failSessionDeletes: false,
  },
}));

vi.mock("@/shared/lib/prisma", async (importOriginal) => {
  const { Prisma } = await import("@/generated/prisma/client");
  const original = await importOriginal<typeof import("@/shared/lib/prisma")>();
  const faults = Prisma.defineExtension({
    query: {
      user: {
        async $allOperations({ operation, args, query }) {
          if (database.failNextUserRead && operation.startsWith("find")) {
            database.failNextUserRead = false;
            throw new Error("database down");
          }
          return query(args);
        },
      },
      session: {
        async $allOperations({ operation, args, query }) {
          if (database.failSessionDeletes && operation.startsWith("delete")) {
            throw new Error("delete refused");
          }
          return query(args);
        },
      },
    },
  });
  const insertBarrier = Prisma.defineExtension({
    query: {
      session: {
        async create({ args, query }) {
          const change = database.beforeSessionInsert;
          database.beforeSessionInsert = null;
          await change?.();
          const session = await query(args);
          if (database.failReadAfterInsert) {
            database.failReadAfterInsert = false;
            database.failNextUserRead = true;
          }
          return session;
        },
      },
    },
  });
  return {
    prisma: original.prisma.$extends(faults),
    authPrisma: original.authPrisma.$extends(faults).$extends(insertBarrier),
  };
});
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
  auditSinks: [
    async (event: AuditEvent) => {
      recorded.push(event);
    },
  ],
  moduleSubscribers: [],
}));

import { auth } from "@/shared/lib/auth";
import { withImpersonationStart } from "@/shared/lib/auth/impersonation-start-scope";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import {
  createOrganization,
  createSession,
  resetDatabase,
} from "@/test/integration/database";
import { signInThroughStub } from "@/test/integration/stub-social-provider";
import { createPasswordUser } from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const BASIA = "basia@example.com";
const CELINA = "celina@example.com";
const PASSWORD = "Password-123";
const LINK_TOKEN = "fixture-token-basia";
const LINK_IDENTIFIER =
  "magic-link:NsFXlFaka91RZ3Ao_Q9UM82R43cKiAT8vkWly863VJc";

let basiaId: string;
let celinaId: string;
let organizationId: string;
let browser: AuthBrowser;

async function createBasia(): Promise<void> {
  const basia = await createPasswordUser({
    email: BASIA,
    password: PASSWORD,
    factor: "none",
  });
  basiaId = basia.id;
  await prisma.account.create({
    data: { userId: basiaId, providerId: "stub", accountId: "stub-basia" },
  });
}

async function turnFactorOnAndEndSessions(): Promise<void> {
  await prisma.user.update({
    where: { id: basiaId },
    data: { twoFactorEnabled: true },
  });
  await prisma.session.deleteMany({ where: { userId: basiaId } });
}

async function openMagicLink(): Promise<Response> {
  await prisma.verification.create({
    data: {
      identifier: LINK_IDENTIFIER,
      value: JSON.stringify({ type: "magic-link", email: BASIA }),
      expiresAt: new Date("2027-01-15T10:15:00.000Z"),
    },
  });
  const query = new URLSearchParams({
    token: LINK_TOKEN,
    callbackURL: "/settings",
    errorCallbackURL: "/sign-in?method=magic-link",
  });
  return browser.get(`/magic-link/verify?${query.toString()}`, {
    "sec-fetch-site": "same-origin",
  });
}

async function signInWithProvider(): Promise<Response> {
  const { callback } = await signInThroughStub(auth.handler, {
    provider: "stub",
  });
  if (callback === null) {
    throw new Error("the stub provider never called back");
  }
  return callback;
}

function signInWithPlugin(): Promise<Response> {
  return browser.post("/test/sign-in", { userId: basiaId });
}

function signInWithPassword(): Promise<Response> {
  return browser.post("/sign-in/email", { email: BASIA, password: PASSWORD });
}

async function sessionIdsOf(userId: string): Promise<string[]> {
  const sessions = await prisma.session.findMany({
    where: { userId },
    select: { id: true },
  });
  return sessions.map((session) => session.id);
}

async function factorOf(userId: string): Promise<boolean | null> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { twoFactorEnabled: true },
  });
  return user.twoFactorEnabled;
}

function landing(response: Response) {
  const location = new URL(
    response.headers.get("location") ?? "",
    "http://localhost:3000",
  );
  return {
    status: response.status,
    page: `${location.origin}${location.pathname}`,
    error: location.searchParams.get("error"),
  };
}

function sessionCookies(response: Response): string[] {
  return response.headers
    .getSetCookie()
    .filter((entry) => /^[^=]*session_(token|data)[^=]*=[^;]/.test(entry));
}

function entries(): AuditEvent[] {
  return recorded.filter((event) => event.action === "organization.entered");
}

function resetFaults(): void {
  Object.assign(database, {
    beforeSessionInsert: null,
    failReadAfterInsert: false,
    failNextUserRead: false,
    failSessionDeletes: false,
  });
}

beforeEach(async () => {
  resetFaults();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await resetDatabase();
  const celina = await createPasswordUser({
    email: CELINA,
    password: PASSWORD,
    factor: "none",
  });
  celinaId = celina.id;
  organizationId = (
    await createOrganization({
      name: "Org A",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [{ userId: celinaId, role: "owner" }],
    })
  ).id;
  await createBasia();
  browser = openAuthBrowser(auth.handler);
  recorded.length = 0;
});

afterEach(() => {
  resetFaults();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the factor is turned on between the first check and the session insert", () => {
  it("a magic link lands on the sign-in page and leaves no session", async () => {
    database.beforeSessionInsert = turnFactorOnAndEndSessions;

    const response = await openMagicLink();

    expect(await factorOf(basiaId)).toBe(true);
    expect(landing(response)).toEqual({
      status: 302,
      page: "http://localhost:3000/sign-in",
      error: "SECOND_FACTOR_REQUIRED",
    });
    expect(sessionCookies(response)).toEqual([]);
    expect(await sessionIdsOf(basiaId)).toEqual([]);
    expect(await browser.signedInEmail()).toBeNull();
  });

  it("a social sign-in lands on the sign-in page and leaves no session", async () => {
    database.beforeSessionInsert = turnFactorOnAndEndSessions;

    const response = await signInWithProvider();

    expect(await factorOf(basiaId)).toBe(true);
    expect(landing(response)).toEqual({
      status: 302,
      page: "http://localhost:3000/sign-in",
      error: "SECOND_FACTOR_REQUIRED",
    });
    expect(sessionCookies(response)).toEqual([]);
    expect(await sessionIdsOf(basiaId)).toEqual([]);
  });

  it("a project's own plugin answers 403 and leaves no session", async () => {
    database.beforeSessionInsert = turnFactorOnAndEndSessions;

    const response = await signInWithPlugin();

    expect(await factorOf(basiaId)).toBe(true);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "SECOND_FACTOR_REQUIRED",
    });
    expect(sessionCookies(response)).toEqual([]);
    expect(await sessionIdsOf(basiaId)).toEqual([]);
  });

  it("a session created outside any endpoint is refused and not kept", async () => {
    database.beforeSessionInsert = turnFactorOnAndEndSessions;
    const { internalAdapter } = await auth.$context;

    await expect(internalAdapter.createSession(basiaId)).rejects.toMatchObject({
      status: "FORBIDDEN",
      body: { code: "SECOND_FACTOR_REQUIRED" },
    });
    expect(await sessionIdsOf(basiaId)).toEqual([]);
  });

  it("only the refused session is removed", async () => {
    const celinaSession = await createSession({
      userId: celinaId,
      activeOrganizationId: null,
    });
    let sessionWithCode = "";
    database.beforeSessionInsert = async () => {
      await turnFactorOnAndEndSessions();
      const session = await createSession({
        userId: basiaId,
        activeOrganizationId: null,
      });
      sessionWithCode = session.id;
    };

    const response = await signInWithPlugin();

    expect(response.status).toBe(403);
    expect(await sessionIdsOf(basiaId)).toEqual([sessionWithCode]);
    expect(await sessionIdsOf(celinaId)).toEqual([celinaSession.id]);
  });
});

describe("the factor cannot be read after the session insert", () => {
  it("the password sign-in fails without a session and the next one works", async () => {
    database.failReadAfterInsert = true;

    const failed = await signInWithPassword();

    expect(failed.status).toBe(500);
    expect(sessionCookies(failed)).toEqual([]);
    expect(await sessionIdsOf(basiaId)).toEqual([]);
    expect(await browser.signedInEmail()).toBeNull();

    const next = await signInWithPassword();

    expect(next.status).toBe(200);
    expect(await sessionIdsOf(basiaId)).toHaveLength(1);
    expect(await browser.signedInEmail()).toBe(BASIA);
  });

  it("sessions the user already had stay", async () => {
    const older = await createSession({
      userId: basiaId,
      activeOrganizationId: null,
    });
    database.failReadAfterInsert = true;

    const failed = await signInWithPassword();

    expect(failed.status).toBe(500);
    expect(await sessionIdsOf(basiaId)).toEqual([older.id]);
  });

  it("the caller gets the read error when the session cannot be removed either", async () => {
    const logged = vi
      .spyOn(logger, "error")
      .mockImplementation(() => undefined);
    database.failReadAfterInsert = true;
    database.failSessionDeletes = true;
    const { internalAdapter } = await auth.$context;

    await expect(internalAdapter.createSession(basiaId)).rejects.toThrow(
      "database down",
    );
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it("an impersonation leaves no session and is not reported as started", async () => {
    await createPasswordUser({
      email: "boss@example.com",
      password: PASSWORD,
      factor: "none",
      role: "superadmin",
    });
    await browser.post("/sign-in/email", {
      email: "boss@example.com",
      password: PASSWORD,
    });
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);
    database.failReadAfterInsert = true;

    const response = await withImpersonationStart("TICKET-42", () =>
      browser.post("/admin/impersonate-user", { userId: basiaId }),
    );

    expect(response.status).toBe(500);
    expect(await sessionIdsOf(basiaId)).toEqual([]);
    expect(info.mock.calls.map(([message]) => message)).not.toContain(
      "[AUTH] impersonation started",
    );
  });
});

describe("a superadmin whose new session is refused after the insert", () => {
  beforeEach(async () => {
    await prisma.user.update({
      where: { id: basiaId },
      data: { role: "superadmin" },
    });
  });

  it("enters the organization when the session is kept", async () => {
    const response = await signInWithPlugin();

    expect(response.status).toBe(200);
    expect(entries()).toEqual([
      expect.objectContaining({ organizationId, actorUserId: basiaId }),
    ]);
  });

  it.each([
    ["a magic link", openMagicLink],
    ["a social sign-in", signInWithProvider],
    ["a project's own plugin", signInWithPlugin],
    ["the password, which still asks for a code", signInWithPassword],
  ])(
    "never enters the organization through %s when the factor was just turned on",
    async (_way, signIn) => {
      database.beforeSessionInsert = turnFactorOnAndEndSessions;

      await signIn();

      expect(await factorOf(basiaId)).toBe(true);
      expect(entries()).toEqual([]);
      expect(await sessionIdsOf(basiaId)).toEqual([]);
    },
  );

  it("never enters the organization when the factor cannot be read", async () => {
    database.failReadAfterInsert = true;

    const response = await signInWithPassword();

    expect(response.status).toBe(500);
    expect(entries()).toEqual([]);
    expect(await sessionIdsOf(basiaId)).toEqual([]);
  });
});
