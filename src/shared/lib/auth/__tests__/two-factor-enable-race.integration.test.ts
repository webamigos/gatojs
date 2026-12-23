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
  database: {
    beforeFactorUpdate: null as
      ((verified: unknown) => Promise<void> | undefined) | null,
  },
}));

vi.mock("@/shared/lib/prisma", async (importOriginal) => {
  const { Prisma } = await import("@/generated/prisma/client");
  const original = await importOriginal<typeof import("@/shared/lib/prisma")>();
  const barrier = Prisma.defineExtension({
    query: {
      twoFactor: {
        async $allOperations({ operation, args, query }) {
          if (operation.startsWith("update") && "data" in args) {
            const { verified } = args.data as { verified?: unknown };
            await database.beforeFactorUpdate?.(verified);
          }
          return query(args);
        },
      },
    },
  });
  return {
    prisma: original.prisma,
    authPrisma: original.authPrisma.$extends(barrier),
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

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import { resetDatabase } from "@/test/integration/database";
import { pause } from "@/test/integration/pause";
import {
  createPasswordUser,
  type FactorState,
} from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const BASIA = "basia@example.com";
const PASSWORD = "Password-123";
const CODE_AT_NOW = "559145";

async function createBasia(factor: FactorState, email = BASIA) {
  const { id } = await createPasswordUser({
    email,
    password: PASSWORD,
    factor,
  });
  return id;
}

async function signedIn(email = BASIA): Promise<AuthBrowser> {
  const browser = openAuthBrowser(auth.handler);
  await browser.post("/sign-in/email", { email, password: PASSWORD });
  expect(await browser.signedInEmail()).toBe(email);
  return browser;
}

function enable(browser: AuthBrowser): Promise<Response> {
  return browser.post("/two-factor/enable", { password: PASSWORD });
}

function sendFirstCode(browser: AuthBrowser): Promise<Response> {
  return browser.post("/two-factor/verify-totp", { code: CODE_AT_NOW });
}

function setFlag(userId: string): Promise<unknown> {
  return prisma.user.update({
    where: { id: userId },
    data: { twoFactorEnabled: true },
  });
}

function rowOf(userId: string) {
  return prisma.twoFactor.findUnique({ where: { userId } });
}

async function outcomeOf(userId: string, secretBefore: string | undefined) {
  const { twoFactorEnabled } = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { twoFactorEnabled: true },
  });
  if (twoFactorEnabled !== true) {
    return "off";
  }
  const row = await rowOf(userId);
  return {
    verified: row?.verified,
    confirmedSecretKept: row?.secret === secretBefore,
  };
}

const USABLE_OUTCOMES = ["off", { verified: true, confirmedSecretKept: true }];

function pauseFactorUpdate(verified: boolean) {
  const reached = Promise.withResolvers<void>();
  const resumed = Promise.withResolvers<void>();
  database.beforeFactorUpdate = (value) => {
    if (value !== verified) {
      return undefined;
    }
    database.beforeFactorUpdate = null;
    reached.resolve();
    return resumed.promise;
  };
  return { reached: reached.promise, resume: resumed.resolve };
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  database.beforeFactorUpdate = null;
  await resetDatabase();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("starting an enrolment while the factor is already on", () => {
  it.each([false, true])(
    "is refused and leaves the row as it was (verified: %s)",
    async (verified) => {
      const basiaId = await createBasia("unconfirmed");
      const browser = await signedIn();
      await setFlag(basiaId);
      await prisma.twoFactor.update({
        where: { userId: basiaId },
        data: { verified },
      });
      const before = await rowOf(basiaId);

      const response = await enable(browser);

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        code: "TOTP_ALREADY_ENABLED",
      });
      expect(await rowOf(basiaId)).toEqual(before);
    },
  );

  it("is refused when there is no row, and stores none", async () => {
    const basiaId = await createBasia("none");
    const browser = await signedIn();
    await setFlag(basiaId);

    const response = await enable(browser);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "TOTP_ALREADY_ENABLED",
    });
    expect(await rowOf(basiaId)).toBeNull();
  });
});

describe("starting an enrolment again during the first code", () => {
  it("never leaves the factor on but unusable when the first code overtakes the start", async () => {
    const basiaId = await createBasia("unconfirmed");
    const secret = (await rowOf(basiaId))?.secret;
    const enablingTab = await signedIn();
    const codeTab = await signedIn();
    const barrier = pauseFactorUpdate(false);
    const enabling = enable(enablingTab);
    let confirming: Promise<Response> | undefined;
    try {
      await Promise.race([barrier.reached, enabling]);
      confirming = sendFirstCode(codeTab);
      await Promise.race([confirming, pause(3_000)]);
    } finally {
      barrier.resume();
      await Promise.allSettled([enabling, confirming]);
    }

    expect(USABLE_OUTCOMES).toContainEqual(await outcomeOf(basiaId, secret));
  });

  it("never leaves the factor on but unusable when the start comes before the code is stored", async () => {
    const basiaId = await createBasia("unconfirmed");
    const secret = (await rowOf(basiaId))?.secret;
    const enablingTab = await signedIn();
    const codeTab = await signedIn();
    const barrier = pauseFactorUpdate(true);
    const confirming = sendFirstCode(codeTab);
    let enabling: Promise<Response> | undefined;
    try {
      await Promise.race([barrier.reached, confirming]);
      enabling = enable(enablingTab);
      await Promise.race([enabling, pause(3_000)]);
    } finally {
      barrier.resume();
      await Promise.allSettled([enabling, confirming]);
    }

    expect((await confirming).status).toBe(200);
    expect(await outcomeOf(basiaId, secret)).toEqual({
      verified: true,
      confirmedSecretKept: true,
    });
  });

  it.each([
    "round1@example.com",
    "round2@example.com",
    "round3@example.com",
    "round4@example.com",
    "round5@example.com",
    "round6@example.com",
  ])(
    "never leaves the factor on but unusable without a forced order (%s)",
    async (email) => {
      const userId = await createBasia("unconfirmed", email);
      const secret = (await rowOf(userId))?.secret;
      const enablingTab = await signedIn(email);
      const codeTab = await signedIn(email);

      await Promise.all([enable(enablingTab), sendFirstCode(codeTab)]);

      expect(USABLE_OUTCOMES).toContainEqual(await outcomeOf(userId, secret));
    },
  );
});
