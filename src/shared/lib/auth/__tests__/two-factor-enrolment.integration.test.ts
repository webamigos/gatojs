import { hashPassword } from "better-auth/crypto";
import { Client } from "pg";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { settings } = vi.hoisted(() => ({
  settings: { auth: { twoFactor: true } },
}));

vi.mock("@/shared/config/project", async (importOriginal) => {
  const { project } =
    await importOriginal<typeof import("@/shared/config/project")>();
  return { project: { ...project, name: "Gato Project" } };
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

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { createUser, resetDatabase } from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";
const PASSWORD = "Password-123";

function post(
  path: string,
  body: Record<string, unknown>,
  cookie = "",
): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify(body),
    }),
  );
}

async function createPerson(email: string, password: string): Promise<string> {
  const { id } = await createUser({ email });
  await prisma.account.create({
    data: {
      userId: id,
      accountId: id,
      providerId: "credential",
      password: await hashPassword(password),
    },
  });
  return id;
}

async function signedInCookie(
  email: string,
  password: string,
): Promise<string> {
  const response = await post("/sign-in/email", { email, password });
  expect(response.status).toBe(200);
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

interface Enrolment {
  totpURI: string;
  backupCodes: string[];
}

let basiaId: string;
let cookie: string;

async function enrol(): Promise<Enrolment> {
  const response = await post(
    "/two-factor/enable",
    { password: PASSWORD },
    cookie,
  );
  expect(response.status).toBe(200);
  return (await response.json()) as Enrolment;
}

async function factorIsOn(userId: string): Promise<boolean | null> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { twoFactorEnabled: true },
  });
  return user.twoFactorEnabled;
}

beforeEach(async () => {
  await resetDatabase();
  basiaId = await createPerson("basia@example.com", PASSWORD);
  cookie = await signedInCookie("basia@example.com", PASSWORD);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("starting the enrolment", () => {
  it("answers the address for the app and ten different backup codes", async () => {
    const { totpURI, backupCodes } = await enrol();

    expect(totpURI).toMatch(
      /^otpauth:\/\/totp\/Gato%20Project:basia%40example\.com\?/,
    );
    expect(backupCodes).toHaveLength(10);
    expect(new Set(backupCodes).size).toBe(10);
    expect(
      backupCodes.filter(
        (code) => !/^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/.test(code),
      ),
    ).toEqual([]);
  });

  it("stores an unconfirmed row and leaves the factor off", async () => {
    await enrol();

    expect(
      await prisma.twoFactor.findMany({
        select: {
          userId: true,
          verified: true,
          failedVerificationCount: true,
          lockedUntil: true,
        },
      }),
    ).toEqual([
      {
        userId: basiaId,
        verified: false,
        failedVerificationCount: 0,
        lockedUntil: null,
      },
    ]);
    expect(await factorIsOn(basiaId)).toBe(false);
  });

  it("still lets her sign out and in with the password alone", async () => {
    await enrol();
    expect((await post("/sign-out", {}, cookie)).status).toBe(200);
    expect(await prisma.session.count({ where: { userId: basiaId } })).toBe(0);

    const response = await post("/sign-in/email", {
      email: "basia@example.com",
      password: PASSWORD,
    });

    expect(response.status).toBe(200);
    expect(await response.json()).not.toHaveProperty("twoFactorRedirect");
    expect(await prisma.session.count({ where: { userId: basiaId } })).toBe(1);
  });

  it("stores neither the key nor a backup code in clear text", async () => {
    const { totpURI, backupCodes } = await enrol();
    const key = new URL(totpURI).searchParams.get("secret") ?? "";
    const row = await prisma.twoFactor.findUniqueOrThrow({
      where: { userId: basiaId },
      select: { secret: true, backupCodes: true },
    });

    expect(key).toMatch(/^[A-Z2-7]{32,}$/);
    expect(row.secret).not.toContain(key);
    expect(row.secret).not.toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(row.backupCodes).not.toBe("");
    expect(
      backupCodes.filter(
        (code) =>
          row.backupCodes.includes(code) ||
          row.backupCodes.includes(code.replace("-", "")),
      ),
    ).toEqual([]);
  });

  it("can start again before the first code and keeps one row with new values", async () => {
    await enrol();
    const before = await prisma.twoFactor.findUniqueOrThrow({
      where: { userId: basiaId },
      select: { secret: true },
    });

    await enrol();

    const rows = await prisma.twoFactor.findMany({
      select: { userId: true, secret: true, verified: true },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: basiaId, verified: false });
    expect(rows[0]?.secret).not.toBe(before.secret);
  });
});

describe("refused enrolments", () => {
  it("a wrong password answers 400 INVALID_PASSWORD and stores nothing", async () => {
    const response = await post(
      "/two-factor/enable",
      { password: "Wrong-password-1" },
      cookie,
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_PASSWORD" });
    expect(await prisma.twoFactor.count()).toBe(0);
  });

  it("the password of another user answers 400 INVALID_PASSWORD and stores nothing", async () => {
    await createPerson("celina@example.com", "Celina-password-1");

    const response = await post(
      "/two-factor/enable",
      { password: "Celina-password-1" },
      cookie,
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_PASSWORD" });
    expect(await prisma.twoFactor.count()).toBe(0);
  });

  it.each([
    ["no password", {}],
    ["an empty password", { password: "" }],
    ["a password that is not a string", { password: 12345678 }],
  ])("%s answers 400 and stores nothing", async (_case, body) => {
    const response = await post("/two-factor/enable", body, cookie);

    expect(response.status).toBe(400);
    expect(await prisma.twoFactor.count()).toBe(0);
  });

  it("a user without a password cannot enrol without one", async () => {
    await prisma.account.deleteMany({ where: { userId: basiaId } });

    const response = await post("/two-factor/enable", {}, cookie);

    expect(response.status).toBe(400);
    expect(await prisma.twoFactor.count()).toBe(0);
  });

  it("no session answers 401 and stores nothing", async () => {
    const response = await post("/two-factor/enable", { password: PASSWORD });

    expect(response.status).toBe(401);
    expect(await prisma.twoFactor.count()).toBe(0);
  });

  it("the cookies of an ended session answer 401 and store nothing", async () => {
    await prisma.session.deleteMany({ where: { userId: basiaId } });

    const response = await post(
      "/two-factor/enable",
      { password: PASSWORD },
      cookie,
    );

    expect(response.status).toBe(401);
    expect(await prisma.twoFactor.count()).toBe(0);
  });

  it("codes by email cannot turn the factor on", async () => {
    const response = await post(
      "/two-factor/enable",
      { password: PASSWORD, method: "otp" },
      cookie,
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "OTP_NOT_CONFIGURED" });
    expect(await factorIsOn(basiaId)).toBe(false);
  });
});

describe("closed endpoints with the setting on", () => {
  it.each([
    "/two-factor/get-totp-uri",
    "/two-factor/send-otp",
    "/two-factor/verify-otp",
    "/two-factor/get-totp-uri/",
  ])("POST %s by an enrolled user answers 404", async (path) => {
    await enrol();

    const response = await post(
      path,
      { password: PASSWORD, code: "287082" },
      cookie,
    );

    expect(response.status).toBe(404);
  });
});

async function waitForBlockedOrAnswered(
  client: Client,
  answered: () => number,
): Promise<void> {
  await vi.waitFor(
    async () => {
      const { rows } = await client.query(
        "SELECT count(*)::int AS waiting FROM pg_locks WHERE relation = 'two_factors'::regclass AND database = (SELECT oid FROM pg_database WHERE datname = current_database()) AND NOT granted",
      );
      expect(rows[0].waiting + answered()).toBe(2);
    },
    { timeout: 10_000, interval: 50 },
  );
}

describe("one enrolment per user", () => {
  it("two parallel calls leave one row", async () => {
    let answered = 0;
    const enable = () =>
      post("/two-factor/enable", { password: PASSWORD }, cookie).finally(() => {
        answered += 1;
      });
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    let calls: Promise<PromiseSettledResult<Response>[]> | undefined;
    try {
      await client.query("BEGIN");
      // WHY: every call that is not refused reads "no row yet" and then waits to insert, so the
      // race happens on every run.
      await client.query("LOCK TABLE two_factors IN SHARE MODE");
      calls = Promise.allSettled([enable(), enable()]);
      await waitForBlockedOrAnswered(client, () => answered);
      await client.query("COMMIT");
      const settled = await calls;

      expect(
        settled.filter(
          (result) =>
            result.status === "fulfilled" && result.value.status === 200,
        ),
      ).toHaveLength(1);
      expect(await prisma.twoFactor.count({ where: { userId: basiaId } })).toBe(
        1,
      );
    } finally {
      await client.end();
      await calls;
    }
  });

  it("the database refuses a second row for the same user", async () => {
    const data = { userId: basiaId, secret: "x", backupCodes: "y" };
    await prisma.twoFactor.create({ data });

    await expect(prisma.twoFactor.create({ data })).rejects.toMatchObject({
      code: "P2002",
    });
  });

  it("deleting the user deletes only their row", async () => {
    const annaId = await createPerson("anna@example.com", PASSWORD);
    await prisma.twoFactor.createMany({
      data: [
        { userId: basiaId, secret: "x", backupCodes: "y" },
        { userId: annaId, secret: "x", backupCodes: "y" },
      ],
    });

    await prisma.user.delete({ where: { id: basiaId } });

    expect(
      await prisma.twoFactor.findMany({ select: { userId: true } }),
    ).toEqual([{ userId: annaId }]);
  });
});
