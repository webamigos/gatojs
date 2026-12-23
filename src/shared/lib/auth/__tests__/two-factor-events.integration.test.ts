import { inspect } from "node:util";
import { serializeSignedCookie } from "better-call";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";

const { settings, received, failures } = vi.hoisted(() => ({
  settings: { auth: { twoFactor: true } },
  received: [] as { event: AnyDomainEvent; openSessions: number }[],
  failures: { bus: false, subscriber: false, decrypt: false },
}));

vi.mock("better-auth/crypto", async (importOriginal) => {
  const original = await importOriginal<typeof import("better-auth/crypto")>();
  return {
    ...original,
    symmetricDecrypt: (
      ...args: Parameters<typeof original.symmetricDecrypt>
    ) =>
      failures.decrypt
        ? Promise.reject(new Error("codes unreadable"))
        : original.symmetricDecrypt(...args),
  };
});
vi.mock("@/shared/lib/events/emit-event", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/shared/lib/events/emit-event")>();
  return {
    ...original,
    emitEvent: (...args: Parameters<typeof original.emitEvent>) =>
      failures.bus
        ? Promise.reject(new Error("bus down"))
        : original.emitEvent(...args),
  };
});
vi.mock("@/gato.config", () => ({
  default: { ...settings, security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const run = async (event: AnyDomainEvent) => {
    const { prisma } = await import("@/shared/lib/prisma");
    const { userId } = event.payload as { userId: string };
    received.push({
      event,
      openSessions: await prisma.session.count({ where: { userId } }),
    });
    if (failures.subscriber) {
      throw new Error("probe subscriber failed");
    }
  };
  return {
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
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "account.two-factor-enabled": { id: "probe.enabled", run },
          "account.two-factor-disabled": { id: "probe.disabled", run },
          "account.backup-codes-regenerated": { id: "probe.new-codes", run },
          "account.backup-code-used": { id: "probe.code-used", run },
          "users.two-factor-reset": { id: "probe.reset", run },
        },
      },
    ],
  };
});

import { captureMail, type MailCapture } from "@/shared/lib/mail/testing";
import { auth } from "@/shared/lib/auth";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import {
  createOrganization,
  createSession,
  resetDatabase,
} from "@/test/integration/database";
import {
  BACKUP_CODE_1,
  BACKUP_CODE_2,
  createPasswordUser,
  storeKnownSecret,
} from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const ANNA = "anna@example.com";
const BASIA = "basia@example.com";
const CELINA = "celina@example.com";
const PASSWORD = "Password-123";
const WRONG_PASSWORD = "Password-124";
const CODE_AT_NOW = "559145";
const NEXT_CODE = "160649";
const WRONG_CODE = "829898";
const FOOTER = "If this was not you, contact your administrator.";
const FOOTER_PL = "Jeśli to nie Ty, skontaktuj się z administratorem.";

let annaId: string;
let basiaId: string;
let celinaId: string;
let celinaSessionId: string;
let mails: MailCapture;

function openBrowser(locale: "en" | "pl" = "en"): AuthBrowser {
  const browser = openAuthBrowser(auth.handler);
  browser.setCookie("NEXT_LOCALE", locale);
  return browser;
}

function sendPassword(browser: AuthBrowser, email: string): Promise<Response> {
  return browser.post("/sign-in/email", { email, password: PASSWORD });
}

function sendCode(browser: AuthBrowser, code: string): Promise<Response> {
  return browser.post("/two-factor/verify-totp", { code });
}

function sendBackupCode(browser: AuthBrowser, code: string): Promise<Response> {
  return browser.post("/two-factor/verify-backup-code", { code });
}

function turnOff(browser: AuthBrowser, password = PASSWORD): Promise<Response> {
  return browser.post("/two-factor/disable", { password });
}

function createNewCodes(
  browser: AuthBrowser,
  password = PASSWORD,
): Promise<Response> {
  return browser.post("/two-factor/generate-backup-codes", { password });
}

async function basiaSignedIn(locale: "en" | "pl" = "en"): Promise<AuthBrowser> {
  const browser = openBrowser(locale);
  expect((await sendPassword(browser, BASIA)).status).toBe(200);
  expect(await browser.signedInEmail()).toBe(BASIA);
  return browser;
}

async function annaSignedIn(locale: "en" | "pl" = "en"): Promise<AuthBrowser> {
  const browser = openBrowser(locale);
  expect((await sendPassword(browser, ANNA)).status).toBe(200);
  expect((await sendCode(browser, CODE_AT_NOW)).status).toBe(200);
  expect(await browser.signedInEmail()).toBe(ANNA);
  return browser;
}

async function annaAtCodePage(
  locale: "en" | "pl" = "en",
): Promise<AuthBrowser> {
  const browser = openBrowser(locale);
  expect((await sendPassword(browser, ANNA)).status).toBe(200);
  return browser;
}

async function openTwoMoreSessions(userId: string): Promise<string[]> {
  const first = await createSession({ userId, activeOrganizationId: null });
  const second = await createSession({ userId, activeOrganizationId: null });
  return [first.id, second.id];
}

async function sessionIdsOf(userId: string): Promise<string[]> {
  const sessions = await prisma.session.findMany({
    where: { userId },
    select: { id: true },
  });
  return sessions.map(({ id }) => id);
}

async function factorOf(userId: string) {
  return prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      twoFactorEnabled: true,
      twoFactor: { select: { verified: true } },
    },
  });
}

const FACTOR_ON = { twoFactorEnabled: true, twoFactor: { verified: true } };
const FACTOR_OFF = { twoFactorEnabled: false, twoFactor: null };
const FACTOR_UNCONFIRMED = {
  twoFactorEnabled: false,
  twoFactor: { verified: false },
};

function events(): AnyDomainEvent[] {
  return received.map(({ event }) => event);
}

function ownEvent(name: string, userId: string, payload: object) {
  return {
    id: EMITTED_EVENT_ID,
    occurredAt: EMITTED_OCCURRED_AT,
    name,
    scope: "user",
    organizationId: null,
    actorUserId: userId,
    serviceMode: false,
    impersonatedBy: null,
    payload,
  };
}

function sentMails() {
  return mails.sent.map((mail) => ({
    templateId: mail.templateId,
    to: mail.to,
    locale: mail.locale,
    subject: mail.subject,
  }));
}

function mailText(): string {
  return (mails.sent[0]?.text ?? "").replace(/\s+/g, " ");
}

function changeMail(to: string) {
  return {
    templateId: "auth.two-factor-changed",
    to,
    locale: "en",
    subject: "A change in your account security",
  };
}

async function codeOf(response: Response): Promise<string | undefined> {
  return ((await response.json()) as { code?: string }).code;
}

function failMail(): void {
  mails.restore();
  mails = captureMail({ fail: "mail.provider-failed" });
}

function silencedErrors() {
  return vi.spyOn(logger, "error").mockImplementation(() => undefined);
}

function forgetSignIn(): void {
  received.length = 0;
  mails.clear();
}

function expectNothingReported(): void {
  expect(events()).toEqual([]);
  expect(mails.sent).toEqual([]);
}

async function refuseDeletingSession(sessionId: string): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION refuse_session_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'delete refused'; END $$`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER refuse_session_delete BEFORE DELETE ON sessions FOR EACH ROW WHEN (OLD.id = '${sessionId}') EXECUTE FUNCTION refuse_session_delete()`,
  );
}

async function recordFactorAtSessionDelete(): Promise<void> {
  await prisma.$executeRawUnsafe(
    "CREATE TABLE factor_at_session_delete (session_id uuid, flag boolean, confirmed boolean)",
  );
  await prisma.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION record_factor_at_session_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      INSERT INTO factor_at_session_delete
      SELECT OLD.id, u.two_factor_enabled, f.verified
      FROM users u LEFT JOIN two_factors f ON f.user_id = u.id
      WHERE u.id = OLD.user_id;
      RETURN OLD;
    END $$`,
  );
  await prisma.$executeRawUnsafe(
    "CREATE TRIGGER record_factor_at_session_delete BEFORE DELETE ON sessions FOR EACH ROW EXECUTE FUNCTION record_factor_at_session_delete()",
  );
}

async function factorAtDeleteOf(sessionIds: string[]) {
  const rows = await prisma.$queryRawUnsafe<
    { session_id: string; flag: boolean; confirmed: boolean | null }[]
  >("SELECT session_id::text, flag, confirmed FROM factor_at_session_delete");
  return rows
    .filter((row) => sessionIds.includes(row.session_id))
    .map(({ flag, confirmed }) => ({ flag, confirmed }));
}

async function removeDatabaseProbes(): Promise<void> {
  for (const probe of [
    "refuse_session_delete",
    "record_factor_at_session_delete",
  ]) {
    await prisma.$executeRawUnsafe(
      `DROP TRIGGER IF EXISTS ${probe} ON sessions`,
    );
    await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${probe}()`);
  }
  await prisma.$executeRawUnsafe(
    "DROP TABLE IF EXISTS factor_at_session_delete",
  );
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await removeDatabaseProbes();
  await resetDatabase();
  Object.assign(failures, { bus: false, subscriber: false, decrypt: false });
  mails = captureMail();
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
  celinaId = (
    await createPasswordUser({
      email: CELINA,
      password: PASSWORD,
      factor: "on",
    })
  ).id;
  celinaSessionId = (
    await createSession({ userId: celinaId, activeOrganizationId: null })
  ).id;
  received.length = 0;
});

afterEach(async () => {
  mails.restore();
  vi.restoreAllMocks();
  vi.useRealTimers();
  await removeDatabaseProbes();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("turning the factor on", () => {
  it("keeps only the current session and is reported once by event and mail", async () => {
    const browser = await basiaSignedIn();
    const others = await openTwoMoreSessions(basiaId);
    expect(await sessionIdsOf(basiaId)).toHaveLength(3);

    const response = await sendCode(browser, CODE_AT_NOW);

    expect(response.status).toBe(200);
    const left = await sessionIdsOf(basiaId);
    expect(left).toHaveLength(1);
    expect(others).not.toContain(left[0]);
    expect(await browser.signedInEmail()).toBe(BASIA);
    expect(await factorOf(basiaId)).toEqual(FACTOR_ON);
    expect(events()).toEqual([
      ownEvent("account.two-factor-enabled", basiaId, { userId: basiaId }),
    ]);
    expect(sentMails()).toEqual([changeMail(BASIA)]);
    expect(mailText()).toContain(
      "Two-factor authentication was turned on. Your other sessions were ended.",
    );
    expect(mailText()).toContain(FOOTER);
  });

  it("leaves the sessions of another user", async () => {
    const browser = await basiaSignedIn();
    await openTwoMoreSessions(basiaId);

    expect((await sendCode(browser, CODE_AT_NOW)).status).toBe(200);

    expect(await sessionIdsOf(basiaId)).toHaveLength(1);
    expect(await sessionIdsOf(celinaId)).toEqual([celinaSessionId]);
  });

  it("stores the confirmed factor before it ends the other sessions", async () => {
    const browser = await basiaSignedIn();
    const others = await openTwoMoreSessions(basiaId);
    await recordFactorAtSessionDelete();

    expect((await sendCode(browser, CODE_AT_NOW)).status).toBe(200);

    expect(await factorAtDeleteOf(others)).toEqual([
      { flag: true, confirmed: true },
      { flag: true, confirmed: true },
    ]);
  });

  it("ends the other sessions before the event", async () => {
    const browser = await basiaSignedIn();
    await openTwoMoreSessions(basiaId);

    await sendCode(browser, CODE_AT_NOW);

    expect(received.map(({ openSessions }) => openSessions)).toEqual([1]);
  });

  it("starting it and a wrong first code change nothing and report nothing", async () => {
    const browser = await basiaSignedIn();
    await openTwoMoreSessions(basiaId);

    const started = await browser.post("/two-factor/enable", {
      password: PASSWORD,
    });
    expect(started.status).toBe(200);
    const refused = await sendCode(browser, WRONG_CODE);

    expect(refused.status).toBe(401);
    expect(await codeOf(refused)).toBe("INVALID_CODE");
    expect(await sessionIdsOf(basiaId)).toHaveLength(3);
    expect(await factorOf(basiaId)).toEqual(FACTOR_UNCONFIRMED);
    expectNothingReported();
  });

  it("a second code after the first one is refused and not reported again", async () => {
    const browser = await basiaSignedIn();
    expect((await sendCode(browser, CODE_AT_NOW)).status).toBe(200);

    const again = await sendCode(browser, NEXT_CODE);

    expect(again.status).toBe(403);
    expect(events()).toHaveLength(1);
    expect(mails.sent).toHaveLength(1);
  });
});

describe("turning the factor off", () => {
  it("removes the factor, keeps only the current session and is reported once", async () => {
    const browser = await annaSignedIn();
    const others = await openTwoMoreSessions(annaId);
    forgetSignIn();

    const response = await turnOff(browser);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: true });
    expect(await factorOf(annaId)).toEqual(FACTOR_OFF);
    const left = await sessionIdsOf(annaId);
    expect(left).toHaveLength(1);
    expect(others).not.toContain(left[0]);
    expect(await browser.signedInEmail()).toBe(ANNA);
    expect(events()).toEqual([
      ownEvent("account.two-factor-disabled", annaId, { userId: annaId }),
    ]);
    expect(received.map(({ openSessions }) => openSessions)).toEqual([1]);
    expect(sentMails()).toEqual([changeMail(ANNA)]);
    expect(mailText()).toContain(
      "Two-factor authentication was turned off. Your other sessions were ended.",
    );
    expect(mailText()).toContain(FOOTER);
  });

  it("leaves the factor and the sessions of another user", async () => {
    const browser = await annaSignedIn();
    await openTwoMoreSessions(annaId);

    expect((await turnOff(browser)).status).toBe(200);

    expect(await sessionIdsOf(annaId)).toHaveLength(1);
    expect(await sessionIdsOf(celinaId)).toEqual([celinaSessionId]);
    expect(await factorOf(celinaId)).toEqual(FACTOR_ON);
  });

  it("removes the stored factor before it ends the other sessions", async () => {
    const browser = await annaSignedIn();
    const others = await openTwoMoreSessions(annaId);
    await recordFactorAtSessionDelete();

    expect((await turnOff(browser)).status).toBe(200);

    expect(await factorAtDeleteOf(others)).toEqual([
      { flag: false, confirmed: null },
      { flag: false, confirmed: null },
    ]);
  });

  it("with a wrong password changes nothing and reports nothing", async () => {
    const browser = await annaSignedIn();
    await openTwoMoreSessions(annaId);
    forgetSignIn();

    const response = await turnOff(browser, WRONG_PASSWORD);

    expect(response.status).toBe(400);
    expect(await codeOf(response)).toBe("INVALID_PASSWORD");
    expect(await factorOf(annaId)).toEqual(FACTOR_ON);
    expect(await sessionIdsOf(annaId)).toHaveLength(3);
    expectNothingReported();
  });

  it("by a user who never turned it on answers 200, leaves the other sessions and reports nothing", async () => {
    const browser = await basiaSignedIn();
    const others = await openTwoMoreSessions(basiaId);

    const response = await turnOff(browser);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: true });
    expect((await factorOf(basiaId)).twoFactorEnabled).toBe(false);
    expect(await browser.signedInEmail()).toBe(BASIA);
    const left = await sessionIdsOf(basiaId);
    expect(left).toHaveLength(3);
    expect(left).toEqual(expect.arrayContaining(others));
    expectNothingReported();
  });

  it("without a session changes nothing and reports nothing", async () => {
    const response = await turnOff(openBrowser());

    expect(response.status).toBe(401);
    expect(await factorOf(annaId)).toEqual(FACTOR_ON);
    expectNothingReported();
  });
});

describe("new backup codes", () => {
  it("replace the old ones, leave the other sessions and are reported once", async () => {
    const browser = await annaSignedIn();
    const others = await openTwoMoreSessions(annaId);
    forgetSignIn();

    const response = await createNewCodes(browser);

    expect(response.status).toBe(200);
    const { backupCodes } = (await response.json()) as {
      backupCodes: string[];
    };
    expect(new Set(backupCodes).size).toBe(10);
    expect(await sessionIdsOf(annaId)).toHaveLength(3);
    expect(await sessionIdsOf(annaId)).toEqual(expect.arrayContaining(others));
    expect(events()).toEqual([
      ownEvent("account.backup-codes-regenerated", annaId, { userId: annaId }),
    ]);
    expect(sentMails()).toEqual([changeMail(ANNA)]);
    expect(mailText()).toContain(
      "New backup codes were created. The previous ones no longer work.",
    );
    expect(mailText()).toContain(FOOTER);

    const oldCode = await sendBackupCode(await annaAtCodePage(), BACKUP_CODE_1);
    expect(oldCode.status).toBe(401);
    expect(await codeOf(oldCode)).toBe("INVALID_BACKUP_CODE");
  });

  it("asked for with a wrong password are not created and not reported", async () => {
    const browser = await annaSignedIn();
    forgetSignIn();

    const response = await createNewCodes(browser, WRONG_PASSWORD);

    expect(response.status).toBe(400);
    expect(await codeOf(response)).toBe("INVALID_PASSWORD");
    expectNothingReported();
    expect(
      (await sendBackupCode(await annaAtCodePage(), BACKUP_CODE_1)).status,
    ).toBe(200);
  });

  it("asked for by a user without the factor are not reported", async () => {
    const response = await createNewCodes(await basiaSignedIn());

    expect(response.status).toBe(400);
    expectNothingReported();
  });
});

describe("a sign-in with a backup code", () => {
  it("reports how many codes are left after this one", async () => {
    const [kept] = await openTwoMoreSessions(annaId);

    const response = await sendBackupCode(
      await annaAtCodePage(),
      BACKUP_CODE_1,
    );

    expect(response.status).toBe(200);
    expect(await sessionIdsOf(annaId)).toHaveLength(3);
    expect(await sessionIdsOf(annaId)).toContain(kept);
    expect(events()).toEqual([
      ownEvent("account.backup-code-used", annaId, {
        userId: annaId,
        remaining: 1,
      }),
    ]);
    expect(sentMails()).toEqual([changeMail(ANNA)]);
    expect(mailText()).toContain(
      "A backup code was used to sign in. Codes left: 1.",
    );
    expect(mailText()).toContain(FOOTER);
  });

  it("with the last code reports 0 codes left", async () => {
    await sendBackupCode(await annaAtCodePage(), BACKUP_CODE_1);
    forgetSignIn();

    await sendBackupCode(await annaAtCodePage(), BACKUP_CODE_2);

    expect(events().map(({ payload }) => payload)).toEqual([
      { userId: annaId, remaining: 0 },
    ]);
    expect(mailText()).toContain("Codes left: 0.");
  });

  it("a wrong code and a code used before are not reported", async () => {
    expect(
      (await sendBackupCode(await annaAtCodePage(), BACKUP_CODE_1)).status,
    ).toBe(200);
    forgetSignIn();
    const browser = await annaAtCodePage();

    expect((await sendBackupCode(browser, "zzzzz-zzzzz")).status).toBe(401);
    expect((await sendBackupCode(browser, BACKUP_CODE_1)).status).toBe(401);

    expectNothingReported();
  });

  it("that a suspended account does not finish is not reported", async () => {
    const browser = await annaAtCodePage();
    await prisma.user.update({
      where: { id: annaId },
      data: { banned: true },
    });

    const response = await sendBackupCode(browser, BACKUP_CODE_1);

    expect(response.status).toBe(403);
    expect(await sessionIdsOf(annaId)).toEqual([]);
    expectNothingReported();
  });

  it("a code sent by someone already signed in is not reported", async () => {
    const browser = await annaSignedIn();
    forgetSignIn();

    expect((await sendBackupCode(browser, BACKUP_CODE_1)).status).toBe(403);

    expectNothingReported();
  });

  it("works when the codes left cannot be counted, and only the log says so", async () => {
    const logged = silencedErrors();
    const browser = await annaAtCodePage();
    failures.decrypt = true;

    const response = await sendBackupCode(browser, BACKUP_CODE_1);

    expect(response.status).toBe(200);
    expect(await browser.signedInEmail()).toBe(ANNA);
    expect(logged.mock.calls).toEqual([
      [
        expect.stringMatching(/^\[AUTH\] \S/),
        {
          path: "/two-factor/verify-backup-code",
          userId: annaId,
          error: expect.objectContaining({ message: "codes unreadable" }),
        },
      ],
    ]);
    expectNothingReported();
  });
});

describe("a sign-in with the app", () => {
  it("is not reported and leaves the other sessions", async () => {
    await openTwoMoreSessions(annaId);

    await annaSignedIn();

    expect(await sessionIdsOf(annaId)).toHaveLength(3);
    expectNothingReported();
  });

  it("with the password alone is not reported", async () => {
    await basiaSignedIn();

    expectNothingReported();
  });
});

describe("the language of the mail", () => {
  it("is Polish for a backup code used with NEXT_LOCALE=pl", async () => {
    await sendBackupCode(await annaAtCodePage("pl"), BACKUP_CODE_1);

    expect(sentMails()).toEqual([
      {
        templateId: "auth.two-factor-changed",
        to: ANNA,
        locale: "pl",
        subject: "Zmiana w zabezpieczeniach konta",
      },
    ]);
    expect(mailText()).toContain(
      "Do zalogowania użyto kodu zapasowego. Pozostałe kody: 1.",
    );
    expect(mailText()).toContain(FOOTER_PL);
  });

  it("is Polish for a factor turned on with NEXT_LOCALE=pl", async () => {
    await sendCode(await basiaSignedIn("pl"), CODE_AT_NOW);

    expect(mailText()).toContain(
      "Uwierzytelnianie dwuskładnikowe zostało włączone. Pozostałe sesje zostały zakończone.",
    );
  });
});

describe("a failing step does not undo the change", () => {
  it("the mail server is down", async () => {
    const browser = await basiaSignedIn();
    await openTwoMoreSessions(basiaId);
    failMail();
    const logged = silencedErrors();

    const response = await sendCode(browser, CODE_AT_NOW);

    expect(response.status).toBe(200);
    expect(await factorOf(basiaId)).toEqual(FACTOR_ON);
    expect(await sessionIdsOf(basiaId)).toHaveLength(1);
    expect(await browser.signedInEmail()).toBe(BASIA);
    expect(events()).toHaveLength(1);
    expect(logged).toHaveBeenCalled();
  });

  it("the mail server is down at a sign-in with a backup code", async () => {
    const browser = await annaAtCodePage();
    failMail();
    const logged = silencedErrors();

    const response = await sendBackupCode(browser, BACKUP_CODE_1);

    expect(response.status).toBe(200);
    expect(await browser.signedInEmail()).toBe(ANNA);
    expect(events()).toHaveLength(1);
    expect(logged).toHaveBeenCalled();
  });

  it.each(["bus", "subscriber"] as const)(
    "the %s of the event throws",
    async (part) => {
      const browser = await basiaSignedIn();
      await openTwoMoreSessions(basiaId);
      failures[part] = true;
      const logged = silencedErrors();

      const response = await sendCode(browser, CODE_AT_NOW);

      expect(response.status).toBe(200);
      expect(await factorOf(basiaId)).toEqual(FACTOR_ON);
      expect(await sessionIdsOf(basiaId)).toHaveLength(1);
      expect(sentMails()).toEqual([changeMail(BASIA)]);
      expect(logged).toHaveBeenCalled();
    },
  );

  it("the other sessions cannot be deleted", async () => {
    const browser = await basiaSignedIn();
    const [stuck = ""] = await openTwoMoreSessions(basiaId);
    await refuseDeletingSession(stuck);
    const logged = silencedErrors();

    const response = await sendCode(browser, CODE_AT_NOW);

    expect(response.status).toBe(200);
    expect(await factorOf(basiaId)).toEqual(FACTOR_ON);
    expect(await browser.signedInEmail()).toBe(BASIA);
    expect(events().map(({ name }) => name)).toEqual([
      "account.two-factor-enabled",
    ]);
    expect(sentMails()).toEqual([changeMail(BASIA)]);
    expect(mailText()).toContain("Two-factor authentication was turned on.");
    expect(mailText()).not.toContain("Your other sessions were ended.");
    expect(mailText()).toContain(FOOTER);
    expect(logged.mock.calls).toEqual([
      [
        expect.stringMatching(/^\[AUTH\] \S/),
        {
          path: "/two-factor/verify-totp",
          userId: basiaId,
          error: expect.objectContaining({
            message: expect.stringContaining("delete refused"),
          }),
        },
      ],
    ]);
  });
});

describe("a user's active organization", () => {
  it.each([
    ["with", true],
    ["without", false],
  ])(
    "%s one the change is reported outside any organization",
    async (_case, isMember) => {
      const organization = await createOrganization({
        name: "Org A",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        members: [
          { userId: celinaId, role: "owner" },
          ...(isMember ? [{ userId: basiaId, role: "member" as const }] : []),
        ],
      });
      const browser = await basiaSignedIn();
      const active = await prisma.session.findMany({
        where: { userId: basiaId },
        select: { activeOrganizationId: true },
      });
      expect(active).toEqual([
        { activeOrganizationId: isMember ? organization.id : null },
      ]);
      await openTwoMoreSessions(basiaId);

      expect((await sendCode(browser, CODE_AT_NOW)).status).toBe(200);
      expect((await turnOff(browser)).status).toBe(200);

      expect(await sessionIdsOf(basiaId)).toHaveLength(1);
      expect(events()).toEqual([
        ownEvent("account.two-factor-enabled", basiaId, { userId: basiaId }),
        ownEvent("account.two-factor-disabled", basiaId, { userId: basiaId }),
      ]);
      expect(sentMails()).toEqual([changeMail(BASIA), changeMail(BASIA)]);
    },
  );
});

describe("secrets", () => {
  it("no event, mail or log line of the whole life of a factor carries a secret or a code", async () => {
    const dorota = await createPasswordUser({
      email: "dorota@example.com",
      password: PASSWORD,
      factor: "none",
    });
    const browser = openBrowser();
    await sendPassword(browser, "dorota@example.com");
    failMail();
    failures.subscriber = true;
    const logs = (["error", "warn", "info", "debug"] as const).map((level) =>
      vi.spyOn(logger, level).mockImplementation(() => undefined),
    );

    const enrolment = (await (
      await browser.post("/two-factor/enable", { password: PASSWORD })
    ).json()) as { totpURI: string; backupCodes: string[] };
    await storeKnownSecret(dorota.id);
    expect((await sendCode(browser, CODE_AT_NOW)).status).toBe(200);
    const { backupCodes } = (await (await createNewCodes(browser)).json()) as {
      backupCodes: string[];
    };
    await browser.post("/sign-out", {});
    await sendPassword(browser, "dorota@example.com");
    expect((await sendBackupCode(browser, backupCodes[0] ?? "")).status).toBe(
      200,
    );
    expect((await turnOff(browser)).status).toBe(200);

    expect(events().map(({ name, payload }) => [name, payload])).toEqual([
      ["account.two-factor-enabled", { userId: dorota.id }],
      ["account.backup-codes-regenerated", { userId: dorota.id }],
      ["account.backup-code-used", { userId: dorota.id, remaining: 9 }],
      ["account.two-factor-disabled", { userId: dorota.id }],
    ]);
    expect(mails.sent).toHaveLength(4);
    const lines = logs.flatMap((log) => log.mock.calls);
    expect(lines.length).toBeGreaterThanOrEqual(8);
    const written = inspect([events(), mails.sent, lines], {
      depth: null,
      maxArrayLength: null,
      maxStringLength: null,
      breakLength: Infinity,
    });
    const secrets = [
      "12345678901234567890",
      "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
      new URL(enrolment.totpURI).searchParams.get("secret") ?? "",
      CODE_AT_NOW,
      PASSWORD,
      ...enrolment.backupCodes,
      ...backupCodes,
    ];
    expect(secrets).toHaveLength(25);
    expect(secrets).not.toContain("");
    expect(secrets.filter((secret) => written.includes(secret))).toEqual([]);
  });
});

describe("an administrator who acts as the user", () => {
  async function impersonate(userId: string): Promise<AuthBrowser> {
    const admin = await prisma.user.create({
      data: {
        email: "serwis@webamigos.example",
        name: "Serwis",
        emailVerified: true,
        role: "superadmin",
      },
      select: { id: true },
    });
    const { id } = await createSession({ userId, activeOrganizationId: null });
    const { token } = await prisma.session.update({
      where: { id },
      data: { impersonatedBy: admin.id },
      select: { token: true },
    });
    const signed = await serializeSignedCookie(
      "better-auth.session_token",
      token,
      process.env.BETTER_AUTH_SECRET ?? "",
    );
    const browser = openBrowser();
    browser.setCookie(
      "better-auth.session_token",
      (signed.split(";")[0] ?? "").replace("better-auth.session_token=", ""),
    );
    return browser;
  }

  it.each([
    ["/two-factor/enable", { password: PASSWORD }],
    ["/two-factor/verify-totp", { code: CODE_AT_NOW }],
  ])("cannot turn the factor on through %s", async (path, body) => {
    const browser = await impersonate(basiaId);
    expect(await browser.signedInEmail()).toBe(BASIA);
    await openTwoMoreSessions(basiaId);

    const response = await browser.post(path, body);

    expect(response.status).toBe(403);
    expect(await codeOf(response)).toBe("IMPERSONATION_BLOCKED");
    expect(await factorOf(basiaId)).toEqual(FACTOR_UNCONFIRMED);
    expect(await sessionIdsOf(basiaId)).toHaveLength(3);
    expectNothingReported();
  });

  it.each([
    ["/two-factor/disable", { password: PASSWORD }],
    ["/two-factor/generate-backup-codes", { password: PASSWORD }],
    ["/two-factor/verify-backup-code", { code: BACKUP_CODE_1 }],
  ])("cannot change the factor through %s", async (path, body) => {
    const browser = await impersonate(annaId);
    expect(await browser.signedInEmail()).toBe(ANNA);
    await openTwoMoreSessions(annaId);
    const { backupCodes } = await prisma.twoFactor.findUniqueOrThrow({
      where: { userId: annaId },
      select: { backupCodes: true },
    });

    const response = await browser.post(path, body);

    expect(response.status).toBe(403);
    expect(await codeOf(response)).toBe("IMPERSONATION_BLOCKED");
    expect(await factorOf(annaId)).toEqual(FACTOR_ON);
    expect(
      await prisma.twoFactor.findUniqueOrThrow({
        where: { userId: annaId },
        select: { backupCodes: true },
      }),
    ).toEqual({ backupCodes });
    expect(await sessionIdsOf(annaId)).toHaveLength(3);
    expectNothingReported();
  });
});
