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
import { holdFactorRow } from "@/test/integration/held-factor-row";
import { pause } from "@/test/integration/pause";
import {
  BACKUP_CODE_1,
  createPasswordUser,
} from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const FIVE_SECONDS_LATER = new Date("2027-01-15T10:00:05.000Z");
const THIRTY_ONE_SECONDS_LATER = new Date("2027-01-15T10:00:31.000Z");
const LOCK_END = new Date("2027-01-15T10:15:00.000Z");
const ANNA = "anna@example.com";
const CELINA = "celina@example.com";
const PASSWORD = "Password-123";
const CODE_AT_NOW = "559145";
const CODE_AT_10_00_31 = "160649";
const NO_ANSWER = "no answer while the first try is in progress" as const;
const TRY_AGAIN = { status: 429, code: "TWO_FACTOR_TRY_AGAIN" };
const LOCKED = { status: 429, code: "ACCOUNT_TEMPORARILY_LOCKED" };

interface CodeKind {
  name: string;
  path: string;
  right: string;
  refusal: { status: number; code: string };
  wrong: (index: number) => string;
}

const APP: CodeKind = {
  name: "app code",
  path: "/two-factor/verify-totp",
  right: CODE_AT_NOW,
  refusal: { status: 401, code: "INVALID_CODE" },
  wrong: (index) => String(index).padStart(6, "0"),
};
const BACKUP: CodeKind = {
  name: "backup code",
  path: "/two-factor/verify-backup-code",
  right: BACKUP_CODE_1,
  refusal: { status: 401, code: "INVALID_BACKUP_CODE" },
  wrong: (index) => `wrong-${String(index).padStart(5, "0")}`,
};

interface Answer {
  status: number;
  code: string | undefined;
}

interface Try {
  browser: AuthBrowser;
  code: string;
}

let annaId: string;

async function challenge(email = ANNA): Promise<AuthBrowser> {
  const browser = openAuthBrowser(auth.handler);
  const response = await browser.post("/sign-in/email", {
    email,
    password: PASSWORD,
  });
  expect(await response.json()).toMatchObject({ twoFactorRedirect: true });
  return browser;
}

function challenges(count: number): Promise<AuthBrowser[]> {
  return Promise.all(Array.from({ length: count }, () => challenge()));
}

async function send(
  browser: AuthBrowser,
  kind: CodeKind,
  code: string,
): Promise<Answer> {
  const response = await browser.post(kind.path, { code });
  const text = await response.text();
  const body = (text === "" ? {} : JSON.parse(text)) as { code?: string };
  return { status: response.status, code: body.code };
}

function sendAll(kind: CodeKind, tries: readonly Try[]): Promise<Answer[]> {
  return Promise.all(
    tries.map(({ browser, code }) => send(browser, kind, code)),
  );
}

function whileInProgress(
  call: Promise<Answer>,
): Promise<Answer | typeof NO_ANSWER> {
  return Promise.race([call, pause(3_000).then(() => NO_ANSWER)]);
}

function answeredWith(answers: readonly Answer[], code: string): Answer[] {
  return answers.filter((answer) => answer.code === code);
}

function countersOf(userId: string) {
  return prisma.twoFactor.findUniqueOrThrow({
    where: { userId },
    select: { failedVerificationCount: true, lockedUntil: true },
  });
}

async function recordNineFailures(): Promise<void> {
  await prisma.twoFactor.update({
    where: { userId: annaId },
    data: { failedVerificationCount: 9, lockedUntil: null },
  });
}

function sessionsOf(userId: string): Promise<number> {
  return prisma.session.count({ where: { userId } });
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

describe("sixty open challenges", () => {
  it("allow ten checked codes in total, then the factor is locked and the right code gives no session", async () => {
    const browsers = await challenges(60);
    const [rightBrowser, ...wrongBrowsers] = browsers;
    const [firstTry, ...otherTries] = wrongBrowsers.map((browser, index) => ({
      browser,
      code: APP.wrong(index + 1),
    }));
    const hold = await holdFactorRow(annaId);
    let first: Promise<Answer> | undefined;
    let others: Promise<Answer[]> | undefined;
    let right: Promise<Answer> | undefined;
    try {
      first = send(firstTry.browser, APP, firstTry.code);
      await hold.waitForBlocked(1);
      others = sendAll(APP, otherTries);
      right = send(rightBrowser, APP, CODE_AT_NOW);
      await Promise.race([Promise.allSettled([others, right]), pause(3_000)]);
    } finally {
      await hold.release();
      await Promise.allSettled([first, others, right]);
    }
    const answers = await others;
    let checked = answeredWith(
      [await first, ...answers],
      "INVALID_CODE",
    ).length;
    let refused = otherTries.filter(
      (_try, index) => answers[index].code === TRY_AGAIN.code,
    );
    expect(checked).toBeLessThanOrEqual(10);
    expect((await right).status).toBe(429);
    expect(await sessionsOf(annaId)).toBe(0);

    for (let wave = 0; wave < 20 && refused.length > 0; wave += 1) {
      const next = await sendAll(APP, refused);
      checked += answeredWith(next, "INVALID_CODE").length;
      refused = refused.filter(
        (_try, index) => next[index].code === TRY_AGAIN.code,
      );
    }

    expect(refused).toEqual([]);
    expect(checked).toBe(10);
    expect(await countersOf(annaId)).toEqual({
      failedVerificationCount: 10,
      lockedUntil: LOCK_END,
    });
    expect(await send(rightBrowser, APP, CODE_AT_NOW)).toEqual(LOCKED);
    expect(await rightBrowser.signedInEmail()).toBeNull();
    expect(await sessionsOf(annaId)).toBe(0);
  }, 120_000);
});

describe.each([APP, BACKUP])("nine recorded failures, $name", (kind) => {
  it("five overlapping wrong codes: one is checked and the count ends at ten", async () => {
    const [firstBrowser, ...otherBrowsers] = await challenges(5);
    await recordNineFailures();
    const hold = await holdFactorRow(annaId);
    let first: Promise<Answer> | undefined;
    let others: Promise<Answer[]> | undefined;
    try {
      first = send(firstBrowser, kind, kind.wrong(1));
      await hold.waitForBlocked(1);
      others = sendAll(
        kind,
        otherBrowsers.map((browser, index) => ({
          browser,
          code: kind.wrong(index + 2),
        })),
      );
      await Promise.race([others, pause(3_000)]);
    } finally {
      await hold.release();
      await Promise.allSettled([first, others]);
    }

    expect(await first).toEqual(kind.refusal);
    expect((await others).map(({ status }) => status)).toEqual([
      429, 429, 429, 429,
    ]);
    expect(await countersOf(annaId)).toEqual({
      failedVerificationCount: 10,
      lockedUntil: LOCK_END,
    });
    expect(await send(otherBrowsers[0], kind, kind.right)).toEqual(LOCKED);
    expect(await sessionsOf(annaId)).toBe(0);
  }, 60_000);

  it("five wrong codes sent at once, four rounds: each round checks exactly one", async () => {
    const browsers = await challenges(5);
    const rounds: { checked: number; busyOrLocked: number; count: unknown }[] =
      [];
    for (const start of [10, 20, 30, 40]) {
      await recordNineFailures();
      const answers = await sendAll(
        kind,
        browsers.map((browser, index) => ({
          browser,
          code: kind.wrong(start + index),
        })),
      );
      rounds.push({
        checked: answeredWith(answers, kind.refusal.code).length,
        busyOrLocked:
          answeredWith(answers, TRY_AGAIN.code).length +
          answeredWith(answers, LOCKED.code).length,
        count: (await countersOf(annaId)).failedVerificationCount,
      });
    }

    expect(rounds).toEqual([
      { checked: 1, busyOrLocked: 4, count: 10 },
      { checked: 1, busyOrLocked: 4, count: 10 },
      { checked: 1, busyOrLocked: 4, count: 10 },
      { checked: 1, busyOrLocked: 4, count: 10 },
    ]);
  }, 60_000);
});

describe("a try while another one of the same user is in progress", () => {
  it.each([
    ["app code", "app code", APP, APP],
    ["backup code", "app code", APP, BACKUP],
    ["app code", "backup code", BACKUP, APP],
    ["backup code", "backup code", BACKUP, BACKUP],
  ])(
    "%s during %s: told to try again, not counted, and works right after",
    async (_second, _first, firstKind, secondKind) => {
      const [firstBrowser, secondBrowser, thirdBrowser] = await challenges(3);
      const hold = await holdFactorRow(annaId);
      const calls: Promise<Answer>[] = [];
      const answers: (Answer | typeof NO_ANSWER)[] = [];
      try {
        calls.push(send(firstBrowser, firstKind, firstKind.wrong(1)));
        await hold.waitForBlocked(1);
        for (const browser of [secondBrowser, thirdBrowser]) {
          const call = send(browser, secondKind, secondKind.right);
          calls.push(call);
          answers.push(await whileInProgress(call));
        }
        vi.setSystemTime(FIVE_SECONDS_LATER);
        const later = send(secondBrowser, secondKind, secondKind.right);
        calls.push(later);
        answers.push(await whileInProgress(later));
      } finally {
        await hold.release();
        await Promise.allSettled(calls);
      }

      expect(answers).toEqual([TRY_AGAIN, TRY_AGAIN, TRY_AGAIN]);
      expect(await calls[0]).toEqual(firstKind.refusal);
      expect(await countersOf(annaId)).toEqual({
        failedVerificationCount: 1,
        lockedUntil: null,
      });
      expect(await sessionsOf(annaId)).toBe(0);

      expect(
        (await send(secondBrowser, secondKind, secondKind.right)).status,
      ).toBe(200);
      expect(await secondBrowser.signedInEmail()).toBe(ANNA);
      expect(await sessionsOf(annaId)).toBe(1);
    },
    60_000,
  );

  it("does not spend the challenge: after ten refusals the same challenge still signs in", async () => {
    const [firstBrowser, secondBrowser] = await challenges(2);
    const hold = await holdFactorRow(annaId);
    const calls: Promise<Answer>[] = [];
    const answers: (Answer | typeof NO_ANSWER)[] = [];
    try {
      calls.push(send(firstBrowser, APP, APP.wrong(1)));
      await hold.waitForBlocked(1);
      for (let index = 2; index < 12; index += 1) {
        const call = send(secondBrowser, APP, APP.wrong(index));
        calls.push(call);
        const answer = await whileInProgress(call);
        answers.push(answer);
        if (answer === NO_ANSWER) {
          break;
        }
      }
    } finally {
      await hold.release();
      await Promise.allSettled(calls);
    }

    expect(answers).toEqual([
      TRY_AGAIN,
      TRY_AGAIN,
      TRY_AGAIN,
      TRY_AGAIN,
      TRY_AGAIN,
      TRY_AGAIN,
      TRY_AGAIN,
      TRY_AGAIN,
      TRY_AGAIN,
      TRY_AGAIN,
    ]);
    expect((await send(secondBrowser, APP, CODE_AT_NOW)).status).toBe(200);
    expect(await secondBrowser.signedInEmail()).toBe(ANNA);
  }, 60_000);

  it("another user signs in meanwhile", async () => {
    const celina = await createPasswordUser({
      email: CELINA,
      password: PASSWORD,
      factor: "on",
    });
    const annaBrowser = await challenge();
    const celinaBrowser = await challenge(CELINA);
    const hold = await holdFactorRow(annaId);
    let annaCall: Promise<Answer> | undefined;
    let celinaAnswer: Answer | typeof NO_ANSWER;
    try {
      annaCall = send(annaBrowser, APP, CODE_AT_NOW);
      await hold.waitForBlocked(1);
      celinaAnswer = await whileInProgress(
        send(celinaBrowser, APP, CODE_AT_NOW),
      );
    } finally {
      await hold.release();
      await Promise.allSettled([annaCall]);
    }

    expect(celinaAnswer).toEqual({ status: 200, code: undefined });
    expect(await celinaBrowser.signedInEmail()).toBe(CELINA);
    expect(await sessionsOf(celina.id)).toBe(1);
    expect((await annaCall).status).toBe(200);
    expect(await sessionsOf(annaId)).toBe(1);
  }, 60_000);
});

describe("a try that did not end normally", () => {
  it.each([APP, BACKUP])(
    "$name without a code: 400, and the right one works right after",
    async (kind) => {
      const browser = await challenge();

      expect((await browser.post(kind.path, {})).status).toBe(400);
      expect((await send(browser, kind, kind.right)).status).toBe(200);
      expect(await browser.signedInEmail()).toBe(ANNA);
    },
  );

  it("a database error in the middle blocks for at most 30 seconds", async () => {
    const [failing, later] = await challenges(2);
    await refuseReservations();
    try {
      expect((await send(failing, APP, CODE_AT_NOW)).status).toBe(500);
    } finally {
      await allowReservations();
    }
    vi.setSystemTime(THIRTY_ONE_SECONDS_LATER);

    expect((await send(later, APP, CODE_AT_10_00_31)).status).toBe(200);
    expect(await later.signedInEmail()).toBe(ANNA);
    expect(await sessionsOf(annaId)).toBe(1);
  });

  it.each([APP, BACKUP])(
    "$name that never ends does not block a try 31 seconds later",
    async (kind) => {
      const [hanging, later] = await challenges(2);
      const hold = await holdFactorRow(annaId);
      const right = kind === APP ? CODE_AT_10_00_31 : BACKUP_CODE_1;
      const calls: Promise<Answer>[] = [];
      try {
        calls.push(send(hanging, kind, kind.wrong(1)));
        await hold.waitForBlocked(1);
        vi.setSystemTime(THIRTY_ONE_SECONDS_LATER);
        const second = send(later, kind, right);
        calls.push(second);
        await Promise.race([second, hold.waitForBlocked(2)]);
      } finally {
        await hold.release();
        await Promise.allSettled(calls);
      }

      expect(await calls[1]).toEqual({ status: 200, code: undefined });
      expect(await later.signedInEmail()).toBe(ANNA);
      expect(await sessionsOf(annaId)).toBe(1);
    },
    60_000,
  );
});
