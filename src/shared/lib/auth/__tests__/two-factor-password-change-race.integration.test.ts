import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { settings, database } = vi.hoisted(() => ({
  settings: { auth: { twoFactor: true } },
  database: { beforeSessionInsert: null as (() => Promise<void>) | null },
}));

vi.mock("@/shared/lib/prisma", async (importOriginal) => {
  const { Prisma } = await import("@/generated/prisma/client");
  const original = await importOriginal<typeof import("@/shared/lib/prisma")>();
  const insertBarrier = Prisma.defineExtension({
    query: {
      session: {
        async create({ args, query }) {
          const change = database.beforeSessionInsert;
          database.beforeSessionInsert = null;
          await change?.();
          return query(args);
        },
      },
    },
  });
  return {
    ...original,
    authPrisma: original.authPrisma.$extends(insertBarrier),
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
  authPlugins: [],
  auditSinks: [],
  moduleSubscribers: [],
}));

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { applyTwoFactorReset } from "@/features/users/services/commands/account-write";
import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import { createSession, resetDatabase } from "@/test/integration/database";
import { createPasswordUser } from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const ANNA = "anna@example.com";
const BASIA = "basia@example.com";
const PASSWORD = "Password-123";
const NEW_PASSWORD = "New-password-456";
const CODE_AT_NOW = "559145";
const NEXT_CODE = "160649";

let annaId: string;
let basiaId: string;

async function signedIn(email: string, code?: string): Promise<AuthBrowser> {
  const browser = openAuthBrowser(auth.handler);
  await browser.post("/sign-in/email", { email, password: PASSWORD });
  if (code !== undefined) {
    await browser.post("/two-factor/verify-totp", { code });
  }
  expect(await browser.signedInEmail()).toBe(email);
  return browser;
}

function changePassword(browser: AuthBrowser): Promise<Response> {
  return browser.post("/change-password", {
    currentPassword: PASSWORD,
    newPassword: NEW_PASSWORD,
    revokeOtherSessions: true,
  });
}

async function atPasswordHash(change: () => Promise<void>): Promise<void> {
  const { password } = await auth.$context;
  const hash = password.hash;
  vi.spyOn(password, "hash").mockImplementationOnce(async (value) => {
    const hashed = await hash(value);
    await change();
    return hashed;
  });
}

async function atSessionInsert(change: () => Promise<void>): Promise<void> {
  database.beforeSessionInsert = change;
}

async function sessionIdsOf(userId: string): Promise<string[]> {
  const sessions = await prisma.session.findMany({
    where: { userId },
    select: { id: true },
  });
  return sessions.map(({ id }) => id);
}

async function factorOf(userId: string): Promise<boolean | null> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { twoFactorEnabled: true },
  });
  return user.twoFactorEnabled;
}

function sessionCookies(response: Response): string[] {
  return response.headers
    .getSetCookie()
    .filter((entry) => /^[^=]*session_(token|data)[^=]*=[^;]/.test(entry));
}

beforeEach(async () => {
  database.beforeSessionInsert = null;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mailCapture.clear();
  await resetDatabase();
  annaId = (
    await createPasswordUser({ email: ANNA, password: PASSWORD, factor: "on" })
  ).id;
  basiaId = (
    await createPasswordUser({
      email: BASIA,
      password: PASSWORD,
      factor: "unconfirmed",
    })
  ).id;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("the first valid code turns the factor on during a password change", () => {
  it("at the password hash: the change ends without a session and only the enrolled one may stay", async () => {
    const owner = await signedIn(BASIA);
    const other = await signedIn(BASIA);
    let codeStatus = 0;
    let enrolled: string[] = [];
    await atPasswordHash(async () => {
      codeStatus = (
        await owner.post("/two-factor/verify-totp", { code: CODE_AT_NOW })
      ).status;
      enrolled = await sessionIdsOf(basiaId);
    });

    const response = await changePassword(other);

    expect(codeStatus).toBe(200);
    expect(enrolled).toHaveLength(1);
    expect(await factorOf(basiaId)).toBe(true);
    expect(
      (await sessionIdsOf(basiaId)).filter((id) => !enrolled.includes(id)),
    ).toEqual([]);
    expect(await other.signedInEmail()).toBeNull();
    expect(sessionCookies(response)).toEqual([]);
    expect(response.ok).toBe(false);
  });

  it("just before the new session is stored: the change ends without a session", async () => {
    const other = await signedIn(BASIA);
    await atSessionInsert(async () => {
      await prisma.user.update({
        where: { id: basiaId },
        data: { twoFactorEnabled: true },
      });
      await prisma.session.deleteMany({ where: { userId: basiaId } });
    });

    const response = await changePassword(other);

    expect(await factorOf(basiaId)).toBe(true);
    expect(await sessionIdsOf(basiaId)).toEqual([]);
    expect(await other.signedInEmail()).toBeNull();
    expect(sessionCookies(response)).toEqual([]);
    expect(response.ok).toBe(false);
  });
});

describe("an admin resets the factor during a password change", () => {
  it.each([
    ["at the password hash", atPasswordHash],
    ["just before the new session is stored", atSessionInsert],
  ])("%s: no session is left", async (_moment, pauseAt) => {
    const browser = await signedIn(ANNA, CODE_AT_NOW);
    let outcome = "";
    await pauseAt(async () => {
      outcome = await applyTwoFactorReset({
        userId: annaId,
        actorIsSuperadmin: false,
      });
    });

    const response = await changePassword(browser);

    expect(outcome).toBe("applied");
    expect(await factorOf(annaId)).toBe(false);
    expect(await sessionIdsOf(annaId)).toEqual([]);
    expect(await browser.signedInEmail()).toBeNull();
    expect(sessionCookies(response)).toEqual([]);
    expect(response.ok).toBe(false);
  });
});

describe("a password change that nothing interrupts", () => {
  it.each([
    ["with the factor on", ANNA, CODE_AT_NOW, NEXT_CODE],
    ["without the factor", BASIA, undefined, undefined],
  ])(
    "%s replaces the session and ends the other ones of this user only",
    async (_case, email, code, otherCode) => {
      const [userId, bystanderId] =
        email === ANNA ? [annaId, basiaId] : [basiaId, annaId];
      const browser = await signedIn(email, code);
      const before = await sessionIdsOf(userId);
      const other = await signedIn(email, otherCode);
      const bystander = await createSession({
        userId: bystanderId,
        activeOrganizationId: null,
      });

      const response = await changePassword(browser);

      expect(response.status).toBe(200);
      const after = await sessionIdsOf(userId);
      expect(after).toHaveLength(1);
      expect(before).not.toContain(after[0]);
      expect(await browser.signedInEmail()).toBe(email);
      expect(await other.signedInEmail()).toBeNull();
      expect(await sessionIdsOf(bystanderId)).toEqual([bystander.id]);
    },
  );
});
