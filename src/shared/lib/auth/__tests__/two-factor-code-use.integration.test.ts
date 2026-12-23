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
import { resetDatabase } from "@/test/integration/database";
import { reserveTotpCode } from "../two-factor-code-use";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const ANNA_ID = "11111111-1111-4111-8111-111111111111";
const BASIA_ID = "22222222-2222-4222-8222-222222222222";

async function reserve(input: {
  userId?: string;
  code?: string;
  now: Date;
}): Promise<boolean> {
  vi.setSystemTime(input.now);
  const { internalAdapter } = await auth.$context;
  return reserveTotpCode(internalAdapter, {
    userId: ANNA_ID,
    code: "559145",
    ...input,
  });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await resetDatabase();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("reserving a code in the database", () => {
  it("stores one row that ends at 10:02:00", async () => {
    expect(await reserve({ now: NOW })).toBe(true);

    expect(
      await prisma.verification.findMany({
        select: { identifier: true, expiresAt: true },
      }),
    ).toEqual([
      {
        identifier:
          "two-factor-code:d1c126ed6a8d7aa1672f032608c9a4796a14ef2a3f85370ce843d0ae62b6dd48",
        expiresAt: new Date("2027-01-15T10:02:00.000Z"),
      },
    ]);
  });

  it.each(["2027-01-15T10:00:00.000Z", "2027-01-15T10:01:59.000Z"])(
    "refuses the same code of the same user at %s",
    async (time) => {
      await reserve({ now: NOW });

      expect(await reserve({ now: new Date(time) })).toBe(false);
      expect(await prisma.verification.count()).toBe(1);
    },
  );

  it("accepts the same input again 121 seconds later", async () => {
    await reserve({ now: NOW });

    expect(await reserve({ now: new Date("2027-01-15T10:02:01.000Z") })).toBe(
      true,
    );
    expect(
      await prisma.verification.findMany({ select: { expiresAt: true } }),
    ).toEqual([{ expiresAt: new Date("2027-01-15T10:04:01.000Z") }]);
  });

  it("accepts the same code of another user and another code of the same user", async () => {
    await reserve({ now: NOW });

    expect(await reserve({ userId: BASIA_ID, now: NOW })).toBe(true);
    expect(await reserve({ code: "160649", now: NOW })).toBe(true);
  });

  it("lets exactly one of five parallel calls through", async () => {
    const results = await Promise.all([
      reserve({ now: NOW }),
      reserve({ now: NOW }),
      reserve({ now: NOW }),
      reserve({ now: NOW }),
      reserve({ now: NOW }),
    ]);

    expect(results.filter((reserved) => reserved)).toEqual([true]);
  });
});
