import { inspect } from "node:util";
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

const { settings, received } = vi.hoisted(() => ({
  settings: { auth: { twoFactor: true } },
  received: [] as { event: AnyDomainEvent; openSessions: number }[],
}));

vi.mock("@/shared/lib/prisma", async (importOriginal) => {
  const { databaseMomentExtension } =
    await import("@/test/integration/database-moment");
  const original = await importOriginal<typeof import("@/shared/lib/prisma")>();
  return {
    prisma: original.prisma.$extends(databaseMomentExtension("app")),
    authPrisma: original.authPrisma.$extends(databaseMomentExtension("auth")),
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
          "users.two-factor-reset": { id: "probe.reset", run },
        },
      },
    ],
  };
});

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { confirmFactorOrTurnOff } from "@/shared/lib/auth/two-factor-undo";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import { createSession, resetDatabase } from "@/test/integration/database";
import {
  atDatabaseMoment,
  clearDatabaseMoment,
  FACTOR_CONFIRMED,
  NEW_SESSION_STORED,
  type DatabaseMoment,
} from "@/test/integration/database-moment";
import { createPasswordUser } from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const PASSWORD = "Password-123";
const BASIA = "basia@example.com";
const CELINA = "celina@example.com";
const CODE_AT_NOW = "559145";

const FACTOR_ON = { twoFactorEnabled: true, twoFactor: { verified: true } };
const FACTOR_UNCONFIRMED = {
  twoFactorEnabled: false,
  twoFactor: { verified: false },
};
const FACTOR_GONE = { twoFactorEnabled: false, twoFactor: null };

const ROW_CONFIRMED: DatabaseMoment = { ...FACTOR_CONFIRMED, when: "after" };

const CONFIRMED_ROW_READ: DatabaseMoment = {
  when: "before",
  matches: ({ model, operation }) =>
    (model === "TwoFactor" || model === "User") &&
    /^(find|count|aggregate|groupBy)/.test(operation),
};

let basiaId: string;
let celinaId: string;
let celinaSessionId: string;

function failingRead() {
  return vi.fn(async () => {
    throw new Error("confirmed row unreadable");
  });
}

async function signedInBasia(): Promise<AuthBrowser> {
  const browser = openAuthBrowser(auth.handler);
  const response = await browser.post("/sign-in/email", {
    email: BASIA,
    password: PASSWORD,
  });
  expect(response.status).toBe(200);
  expect(await browser.signedInEmail()).toBe(BASIA);
  return browser;
}

function sendFirstCode(browser: AuthBrowser): Promise<Response> {
  return browser.post("/two-factor/verify-totp", { code: CODE_AT_NOW });
}

async function sessionIdsOf(userId: string): Promise<string[]> {
  const sessions = await prisma.session.findMany({
    where: { userId },
    select: { id: true },
  });
  return sessions.map(({ id }) => id);
}

function factorOf(userId: string) {
  return prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      twoFactorEnabled: true,
      twoFactor: { select: { verified: true } },
    },
  });
}

function expectNothingReported(): void {
  expect(received).toEqual([]);
  expect(mailCapture.sent).toEqual([]);
}

function silencedErrors() {
  return vi.spyOn(logger, "error").mockImplementation(() => undefined);
}

beforeEach(async () => {
  clearDatabaseMoment();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mailCapture.clear();
  await resetDatabase();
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

afterEach(() => {
  clearDatabaseMoment();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("the read that checks the confirmed row fails after a right first code", () => {
  async function sendFirstCodeWithFailingRead() {
    const browser = await signedInBasia();
    const [ownSession] = await sessionIdsOf(basiaId);
    const other = await createSession({
      userId: basiaId,
      activeOrganizationId: null,
    });
    const logged = silencedErrors();
    const readFailure = failingRead();
    atDatabaseMoment(ROW_CONFIRMED, async () =>
      atDatabaseMoment(CONFIRMED_ROW_READ, readFailure),
    );
    const response = await sendFirstCode(browser);
    expect(readFailure).toHaveBeenCalledTimes(1);
    return {
      browser,
      response,
      logged,
      endedSessions: [ownSession, other.id],
    };
  }

  it("answers 200 with one valid session, ends the others and keeps the factor on", async () => {
    const { browser, response, endedSessions } =
      await sendFirstCodeWithFailingRead();

    expect(response.status).toBe(200);
    const left = await sessionIdsOf(basiaId);
    expect(left).toHaveLength(1);
    expect(endedSessions).not.toContain(left[0]);
    expect(await browser.signedInEmail()).toBe(BASIA);
    expect(await factorOf(basiaId)).toEqual(FACTOR_ON);
    expect(await sessionIdsOf(celinaId)).toEqual([celinaSessionId]);
    expect(await factorOf(celinaId)).toEqual(FACTOR_ON);
  });

  it("is reported by one event, after the other sessions ended, and one mail", async () => {
    await sendFirstCodeWithFailingRead();

    expect(received).toEqual([
      {
        openSessions: 1,
        event: {
          id: EMITTED_EVENT_ID,
          occurredAt: EMITTED_OCCURRED_AT,
          name: "account.two-factor-enabled",
          scope: "user",
          organizationId: null,
          actorUserId: basiaId,
          serviceMode: false,
          impersonatedBy: null,
          payload: { userId: basiaId },
        },
      },
    ]);
    expect(
      mailCapture.sent.map(({ templateId, to }) => ({ templateId, to })),
    ).toEqual([{ templateId: "auth.two-factor-changed", to: BASIA }]);
  });

  it("logs the error of the read once", async () => {
    const { logged } = await sendFirstCodeWithFailingRead();

    expect(logged).toHaveBeenCalledTimes(1);
    expect(inspect(logged.mock.calls, { depth: 6 })).toContain(
      "confirmed row unreadable",
    );
  });
});

describe("the read finds no confirmed row after a right first code", () => {
  it.each([
    {
      row: "is gone",
      change: async () => {
        await prisma.twoFactor.delete({ where: { userId: basiaId } });
      },
      factor: FACTOR_GONE,
    },
    {
      row: "is not confirmed",
      change: async () => {
        await prisma.twoFactor.update({
          where: { userId: basiaId },
          data: { verified: false },
        });
      },
      factor: FACTOR_UNCONFIRMED,
    },
  ])(
    "the row $row: an error, no session, the flag is off and nothing is reported",
    async ({ change, factor }) => {
      const browser = await signedInBasia();
      const changed = vi.fn(change);
      atDatabaseMoment(ROW_CONFIRMED, changed);

      const response = await sendFirstCode(browser);

      expect(changed).toHaveBeenCalledTimes(1);
      expect(response.ok).toBe(false);
      expect(await factorOf(basiaId)).toEqual(factor);
      expect(await sessionIdsOf(basiaId)).toEqual([]);
      expect(await browser.signedInEmail()).toBeNull();
      expectNothingReported();
    },
  );
});

describe("the endpoint itself fails on a right first code", () => {
  it.each([
    ["while the new session is stored", NEW_SESSION_STORED],
    ["while the row is marked as confirmed", FACTOR_CONFIRMED],
  ])(
    "%s: the error is answered, the flag is off and nothing is reported",
    async (_moment, moment) => {
      silencedErrors();
      const browser = await signedInBasia();
      const failure = vi.fn(async () => {
        throw new Error("endpoint write refused");
      });
      atDatabaseMoment(moment, failure);

      const response = await sendFirstCode(browser);

      expect(failure).toHaveBeenCalledTimes(1);
      expect(response.status).toBe(500);
      expect(await factorOf(basiaId)).toEqual(FACTOR_UNCONFIRMED);
      expectNothingReported();
    },
  );
});

describe("confirmFactorOrTurnOff", () => {
  function refusal() {
    return vi.fn(async (): Promise<never> => {
      throw new Error("enrolment refused");
    });
  }

  async function storeFlag(verified: boolean): Promise<void> {
    await prisma.user.update({
      where: { id: basiaId },
      data: { twoFactorEnabled: true, twoFactor: { update: { verified } } },
    });
  }

  it("returns the endpoint's result without a refusal when the read fails", async () => {
    silencedErrors();
    await storeFlag(true);
    const result = { token: "fixture-token" };
    const refuse = refusal();
    const readFailure = failingRead();

    const answer = await confirmFactorOrTurnOff(
      basiaId,
      async () => {
        atDatabaseMoment(CONFIRMED_ROW_READ, readFailure);
        return result;
      },
      refuse,
    );

    expect(answer).toBe(result);
    expect(readFailure).toHaveBeenCalledTimes(1);
    expect(refuse).not.toHaveBeenCalled();
    expect(await factorOf(basiaId)).toEqual(FACTOR_ON);
  });

  it("passes the refusal on and turns the flag off when the row is not confirmed", async () => {
    await storeFlag(false);

    await expect(
      confirmFactorOrTurnOff(basiaId, async () => "answered", refusal()),
    ).rejects.toThrow("enrolment refused");

    expect(await factorOf(basiaId)).toEqual(FACTOR_UNCONFIRMED);
  });

  it("passes the endpoint's own error on unchanged and turns the unconfirmed flag off", async () => {
    await storeFlag(false);
    const endpointError = new Error("endpoint failed");
    const refuse = refusal();

    await expect(
      confirmFactorOrTurnOff(
        basiaId,
        async () => {
          throw endpointError;
        },
        refuse,
      ),
    ).rejects.toBe(endpointError);

    expect(refuse).not.toHaveBeenCalled();
    expect(await factorOf(basiaId)).toEqual(FACTOR_UNCONFIRMED);
  });
});
