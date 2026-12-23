import { Client } from "pg";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { settings } = vi.hoisted(() => ({
  settings: { auth: { twoFactor: true } },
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
  authPlugins: [],
  auditSinks: [],
  moduleSubscribers: [],
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import { resetDatabase } from "@/test/integration/database";
import {
  BACKUP_CODE_1,
  BACKUP_CODE_2,
  createPasswordUser,
} from "@/test/integration/two-factor-user";

const ORIGIN = "http://localhost:3000";
const NOW = new Date("2027-01-15T10:00:00.000Z");
const ANNA = "anna@example.com";
const PASSWORD = "Password-123";
const PREVIOUS_CODE = "446498";
const CODE_AT_NOW = "559145";
const NEXT_CODE = "160649";
const CODE_TOO_EARLY = "829898";
const CODE_AT_10_10_01 = "580591";
const CODE_AT_10_15_01 = "466574";

let annaId: string;

function openBrowser(): AuthBrowser {
  return openAuthBrowser(auth.handler);
}

async function sendPassword(
  browser: AuthBrowser,
  email = ANNA,
): Promise<string> {
  const response = await browser.post("/sign-in/email", {
    email,
    password: PASSWORD,
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ twoFactorRedirect: true });
  return (
    response.headers
      .getSetCookie()
      .map((entry) => entry.split(";")[0] ?? "")
      .find((entry) => /^[^=]*two_factor=./.test(entry)) ?? ""
  );
}

async function browserWithChallenge(email = ANNA): Promise<AuthBrowser> {
  const browser = openBrowser();
  await sendPassword(browser, email);
  return browser;
}

function sendCode(browser: AuthBrowser, code: string): Promise<Response> {
  return browser.post("/two-factor/verify-totp", { code });
}

function sendCodeWithCookie(cookie: string, code: string): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth/two-factor/verify-totp`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify({ code }),
    }),
  );
}

async function answer(
  response: Response,
): Promise<{ status: number; code: string | undefined }> {
  const text = await response.text();
  const body = (text === "" ? {} : JSON.parse(text)) as { code?: string };
  return { status: response.status, code: body.code };
}

function sessionsOf(userId: string): Promise<number> {
  return prisma.session.count({ where: { userId } });
}

function reservedCodes(): Promise<number> {
  return prisma.verification.count({
    where: { identifier: { startsWith: "two-factor-code:" } },
  });
}

function countersOf(userId: string) {
  return prisma.twoFactor.findUniqueOrThrow({
    where: { userId },
    select: { failedVerificationCount: true, lockedUntil: true },
  });
}

async function refuseReservations(): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION refuse_code_reservation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'reservation refused'; END $$`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER refuse_code_reservation BEFORE INSERT ON verifications FOR EACH ROW WHEN (NEW.identifier LIKE 'two-factor-code:%') EXECUTE FUNCTION refuse_code_reservation()`,
  );
}

async function allowReservations(): Promise<void> {
  await prisma.$executeRawUnsafe(
    "DROP TRIGGER IF EXISTS refuse_code_reservation ON verifications",
  );
  await prisma.$executeRawUnsafe(
    "DROP FUNCTION IF EXISTS refuse_code_reservation()",
  );
}

async function waitForBlockedOrAnswered(
  client: Client,
  answered: () => number,
): Promise<void> {
  await vi.waitFor(
    async () => {
      const { rows } = await client.query(
        "SELECT count(*)::int AS waiting FROM pg_locks WHERE relation = 'verifications'::regclass AND database = (SELECT oid FROM pg_database WHERE datname = current_database()) AND NOT granted",
      );
      expect(rows[0].waiting + answered()).toBe(2);
    },
    { timeout: 10_000, interval: 50 },
  );
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await resetDatabase();
  const anna = await createPasswordUser({
    email: ANNA,
    password: PASSWORD,
    factor: "on",
  });
  annaId = anna.id;
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("an app code works once", () => {
  it("is refused in a second sign-in without counting as a failure, and the next code works", async () => {
    const first = await browserWithChallenge();
    expect((await sendCode(first, CODE_AT_NOW)).status).toBe(200);
    expect(await first.signedInEmail()).toBe(ANNA);
    const second = await browserWithChallenge();

    expect(await answer(await sendCode(second, CODE_AT_NOW))).toEqual({
      status: 401,
      code: "INVALID_CODE",
    });
    expect(await sessionsOf(annaId)).toBe(1);
    expect(await second.signedInEmail()).toBeNull();
    expect(await countersOf(annaId)).toEqual({
      failedVerificationCount: 0,
      lockedUntil: null,
    });

    expect((await sendCode(second, NEXT_CODE)).status).toBe(200);
    expect(await second.signedInEmail()).toBe(ANNA);
    expect(await sessionsOf(annaId)).toBe(2);
  });

  it("is still refused 60 seconds later, while the app code itself is valid", async () => {
    expect(
      (await sendCode(await browserWithChallenge(), NEXT_CODE)).status,
    ).toBe(200);
    vi.setSystemTime(new Date("2027-01-15T10:01:00.000Z"));

    expect(
      await answer(await sendCode(await browserWithChallenge(), NEXT_CODE)),
    ).toEqual({ status: 401, code: "INVALID_CODE" });
    expect(await sessionsOf(annaId)).toBe(1);
  });

  it("sent at the same time in two challenges gives exactly one session", async () => {
    const first = await browserWithChallenge();
    const second = await browserWithChallenge();
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    let calls: Promise<Response[]> | undefined;
    let answered = 0;
    const sendAndCount = (browser: AuthBrowser) =>
      sendCode(browser, CODE_AT_NOW).finally(() => {
        answered += 1;
      });
    try {
      await client.query("BEGIN");
      // WHY: both requests reach their first write and wait there, so the race happens on every run.
      await client.query("LOCK TABLE verifications IN SHARE MODE");
      calls = Promise.all([sendAndCount(first), sendAndCount(second)]);
      await waitForBlockedOrAnswered(client, () => answered);
      await client.query("COMMIT");
      const statuses = (await calls).map((response) => response.status);
      const [accepted, refused] = statuses.toSorted((a, b) => a - b);

      expect(accepted).toBe(200);
      expect([401, 429]).toContain(refused);
      expect(await sessionsOf(annaId)).toBe(1);
    } finally {
      await client.end();
      await calls;
    }
  });

  it("of one user does not block the same code of another user", async () => {
    const celina = await createPasswordUser({
      email: "celina@example.com",
      password: PASSWORD,
      factor: "on",
    });
    await sendCode(await browserWithChallenge(), CODE_AT_NOW);
    const browser = await browserWithChallenge("celina@example.com");

    expect((await sendCode(browser, CODE_AT_NOW)).status).toBe(200);
    expect(await browser.signedInEmail()).toBe("celina@example.com");
    expect(await sessionsOf(celina.id)).toBe(1);
  });

  it("that turned the factor on is refused in the first sign-in", async () => {
    const dorota = await createPasswordUser({
      email: "dorota@example.com",
      password: PASSWORD,
      factor: "unconfirmed",
    });
    const enrolling = openBrowser();
    await enrolling.post("/sign-in/email", {
      email: "dorota@example.com",
      password: PASSWORD,
    });
    expect((await sendCode(enrolling, CODE_AT_NOW)).status).toBe(200);
    const browser = await browserWithChallenge("dorota@example.com");

    expect(await answer(await sendCode(browser, CODE_AT_NOW))).toEqual({
      status: 401,
      code: "INVALID_CODE",
    });
    expect(await browser.signedInEmail()).toBeNull();
    expect(await sessionsOf(dorota.id)).toBe(1);
    expect((await sendCode(browser, NEXT_CODE)).status).toBe(200);
  });

  it("gives no session when the reservation cannot be written", async () => {
    const browser = await browserWithChallenge();
    await refuseReservations();
    try {
      const response = await sendCode(browser, CODE_AT_NOW);

      expect(response.status).toBe(500);
      expect(await sessionsOf(annaId)).toBe(0);
      expect(await browser.signedInEmail()).toBeNull();
    } finally {
      await allowReservations();
    }
  });
});

describe("wrong codes", () => {
  it("a code outside its time counts as one failure, the previous code still works", async () => {
    const browser = await browserWithChallenge();

    expect(await answer(await sendCode(browser, CODE_TOO_EARLY))).toEqual({
      status: 401,
      code: "INVALID_CODE",
    });
    expect((await countersOf(annaId)).failedVerificationCount).toBe(1);

    expect((await sendCode(browser, PREVIOUS_CODE)).status).toBe(200);
    expect(await browser.signedInEmail()).toBe(ANNA);
    expect((await countersOf(annaId)).failedVerificationCount).toBe(0);
  });

  it.each([" 559145", "559145\n", "5591450", "55914", "55914a", ""])(
    "%j goes to the plugin, counts as a failure and is not reserved",
    async (code) => {
      const browser = await browserWithChallenge();

      expect(await answer(await sendCode(browser, code))).toEqual({
        status: 401,
        code: "INVALID_CODE",
      });
      expect((await countersOf(annaId)).failedVerificationCount).toBe(1);
      expect(await reservedCodes()).toBe(0);
      expect(await sessionsOf(annaId)).toBe(0);
    },
  );

  it.each([
    ["no code", {}],
    ["a number", { code: 559145 }],
    ["null", { code: null }],
    ["a list", { code: ["559145"] }],
  ])("%s answers 400 and leaves no session", async (_case, body) => {
    const browser = await browserWithChallenge();

    const response = await browser.post("/two-factor/verify-totp", body);

    expect(response.status).toBe(400);
    expect(await reservedCodes()).toBe(0);
    expect(await sessionsOf(annaId)).toBe(0);
  });

  it("the sixth in one challenge ends the challenge", async () => {
    const browser = openBrowser();
    const challenge = await sendPassword(browser);
    const statuses: number[] = [];
    for (const code of ["000001", "000002", "000003", "000004", "000005"]) {
      statuses.push((await sendCode(browser, code)).status);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401]);

    expect(await answer(await sendCode(browser, "000006"))).toEqual({
      status: 400,
      code: "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE",
    });
    expect(challenge).not.toBe("");
    expect(
      await answer(await sendCodeWithCookie(challenge, CODE_AT_NOW)),
    ).toEqual({ status: 401, code: "INVALID_TWO_FACTOR_COOKIE" });
    expect(await sessionsOf(annaId)).toBe(0);
  });

  it("ten in two challenges lock the account for 15 minutes", async () => {
    const first = await browserWithChallenge();
    for (const code of ["000001", "000002", "000003", "000004", "000005"]) {
      expect((await sendCode(first, code)).status).toBe(401);
    }
    expect((await countersOf(annaId)).lockedUntil).toBeNull();
    const second = await browserWithChallenge();
    for (const code of ["000006", "000007", "000008", "000009", "000010"]) {
      expect((await sendCode(second, code)).status).toBe(401);
    }

    expect(await countersOf(annaId)).toEqual({
      failedVerificationCount: 10,
      lockedUntil: new Date("2027-01-15T10:15:00.000Z"),
    });
    expect(await answer(await sendCode(second, CODE_AT_NOW))).toEqual({
      status: 429,
      code: "ACCOUNT_TEMPORARILY_LOCKED",
    });
    expect(await sessionsOf(annaId)).toBe(0);

    vi.setSystemTime(new Date("2027-01-15T10:15:01.000Z"));
    const later = await browserWithChallenge();
    expect((await sendCode(later, CODE_AT_10_15_01)).status).toBe(200);
    expect(await later.signedInEmail()).toBe(ANNA);
    expect(await countersOf(annaId)).toEqual({
      failedVerificationCount: 0,
      lockedUntil: null,
    });
  });
});

describe("a device is never trusted", () => {
  it.each([
    ["/two-factor/verify-totp", CODE_AT_NOW],
    ["/two-factor/verify-backup-code", BACKUP_CODE_1],
  ])(
    "%s with trustDevice signs in and the next password asks for a code",
    async (path, code) => {
      const browser = await browserWithChallenge();

      const response = await browser.post(path, { code, trustDevice: true });

      expect(response.status).toBe(200);
      expect(await browser.signedInEmail()).toBe(ANNA);
      expect(
        response.headers
          .getSetCookie()
          .filter((entry) => entry.includes("trust_device")),
      ).toEqual([]);
      expect(
        await prisma.verification.count({
          where: { identifier: { startsWith: "trust-device-" } },
        }),
      ).toBe(0);

      const again = await browser.post("/sign-in/email", {
        email: ANNA,
        password: PASSWORD,
      });
      expect(await again.json()).toEqual({
        twoFactorRedirect: true,
        twoFactorMethods: ["totp"],
      });
      expect(await browser.signedInEmail()).toBeNull();
    },
  );
});

describe("backup codes", () => {
  it("each works once", async () => {
    const first = await browserWithChallenge();
    const used = await first.post("/two-factor/verify-backup-code", {
      code: BACKUP_CODE_1,
    });
    expect(used.status).toBe(200);
    expect(await first.signedInEmail()).toBe(ANNA);
    const second = await browserWithChallenge();

    const response = await second.post("/two-factor/verify-backup-code", {
      code: BACKUP_CODE_1,
    });

    expect(await answer(response)).toEqual({
      status: 401,
      code: "INVALID_BACKUP_CODE",
    });
    expect(await second.signedInEmail()).toBeNull();
    expect(await sessionsOf(annaId)).toBe(1);
  });

  it("disableSession cannot spend one without signing in", async () => {
    const browser = await browserWithChallenge();

    const response = await browser.post("/two-factor/verify-backup-code", {
      code: BACKUP_CODE_2,
      disableSession: true,
    });

    expect(response.status).toBe(200);
    expect(await sessionsOf(annaId)).toBe(1);
    expect(await browser.signedInEmail()).toBe(ANNA);
  });
});

describe("a signed-in user cannot test codes", () => {
  it("an app code answers 403 and stays usable for a sign-in", async () => {
    const signedIn = await browserWithChallenge();
    await sendCode(signedIn, CODE_AT_NOW);
    expect(await signedIn.signedInEmail()).toBe(ANNA);

    expect(await answer(await sendCode(signedIn, NEXT_CODE))).toEqual({
      status: 403,
      code: "TWO_FACTOR_NOT_PENDING",
    });
    expect(await signedIn.signedInEmail()).toBe(ANNA);
    expect(
      (await sendCode(await browserWithChallenge(), NEXT_CODE)).status,
    ).toBe(200);
  });

  it("a wrong app code gets the same answer as a right one", async () => {
    const signedIn = await browserWithChallenge();
    await sendCode(signedIn, CODE_AT_NOW);

    expect(await answer(await sendCode(signedIn, CODE_TOO_EARLY))).toEqual({
      status: 403,
      code: "TWO_FACTOR_NOT_PENDING",
    });
  });

  it("a backup code answers 403 and is not used up", async () => {
    const signedIn = await browserWithChallenge();
    await sendCode(signedIn, CODE_AT_NOW);

    const refused = await signedIn.post("/two-factor/verify-backup-code", {
      code: BACKUP_CODE_1,
    });

    expect(await answer(refused)).toEqual({
      status: 403,
      code: "TWO_FACTOR_NOT_PENDING",
    });
    const other = await browserWithChallenge();
    const accepted = await other.post("/two-factor/verify-backup-code", {
      code: BACKUP_CODE_1,
    });
    expect(accepted.status).toBe(200);
  });

  it("a session older than the factor is refused too", async () => {
    const dorota = await createPasswordUser({
      email: "dorota@example.com",
      password: PASSWORD,
      factor: "unconfirmed",
    });
    const browser = openBrowser();
    await browser.post("/sign-in/email", {
      email: "dorota@example.com",
      password: PASSWORD,
    });
    await prisma.twoFactor.update({
      where: { userId: dorota.id },
      data: { verified: true, user: { update: { twoFactorEnabled: true } } },
    });

    expect(await answer(await sendCode(browser, CODE_AT_NOW))).toEqual({
      status: 403,
      code: "TWO_FACTOR_NOT_PENDING",
    });
  });

  it("a backup code cannot confirm an enrolment", async () => {
    const dorota = await createPasswordUser({
      email: "dorota@example.com",
      password: PASSWORD,
      factor: "unconfirmed",
    });
    const browser = openBrowser();
    await browser.post("/sign-in/email", {
      email: "dorota@example.com",
      password: PASSWORD,
    });

    const response = await browser.post("/two-factor/verify-backup-code", {
      code: BACKUP_CODE_1,
    });

    expect(await answer(response)).toEqual({
      status: 403,
      code: "TWO_FACTOR_NOT_PENDING",
    });
    expect(
      await prisma.user.findUniqueOrThrow({
        where: { id: dorota.id },
        select: { twoFactorEnabled: true },
      }),
    ).toEqual({ twoFactorEnabled: false });
  });
});

describe("a challenge that cannot be used", () => {
  it("10 minutes and 1 second old answers 401 INVALID_TWO_FACTOR_COOKIE", async () => {
    const challenge = await sendPassword(openBrowser());
    expect(challenge).not.toBe("");
    vi.setSystemTime(new Date("2027-01-15T10:10:01.000Z"));

    expect(
      await answer(await sendCodeWithCookie(challenge, CODE_AT_10_10_01)),
    ).toEqual({ status: 401, code: "INVALID_TWO_FACTOR_COOKIE" });
    expect(await sessionsOf(annaId)).toBe(0);
  });

  it("with a changed signature answers the same and reserves nothing", async () => {
    const challenge = await sendPassword(openBrowser());
    const signature = challenge.lastIndexOf(".") + 1;
    const replacement = challenge[signature] === "A" ? "B" : "A";
    const forged = `${challenge.slice(0, signature)}${replacement}${challenge.slice(signature + 1)}`;

    expect(await answer(await sendCodeWithCookie(forged, CODE_AT_NOW))).toEqual(
      { status: 401, code: "INVALID_TWO_FACTOR_COOKIE" },
    );
    expect(await reservedCodes()).toBe(0);
    expect((await sendCodeWithCookie(challenge, CODE_AT_NOW)).status).toBe(200);
  });
});
