import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { AuditEvent } from "@/shared/lib/audit";

const { settings, recorded, stubProfile } = vi.hoisted(() => ({
  settings: { auth: { magicLink: true } },
  recorded: [] as AuditEvent[],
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
  ],
  auditSinks: [
    async (event: AuditEvent) => {
      recorded.push(event);
    },
  ],
  moduleSubscribers: [],
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import { createOrganization, resetDatabase } from "@/test/integration/database";
import { signInThroughStub } from "@/test/integration/stub-social-provider";
import { createPasswordUser } from "@/test/integration/two-factor-user";

const ANNA = "anna@example.com";
const PASSWORD = "Password-123";

let anna: { id: string; passwordAccountId: string };
let browser: AuthBrowser;

async function linkStub(): Promise<void> {
  await prisma.account.create({
    data: { userId: anna.id, providerId: "stub", accountId: "stub-anna" },
  });
}

function sessionsOf(userId: string): Promise<number> {
  return prisma.session.count({ where: { userId } });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-15T10:00:00.000Z"));
  await resetDatabase();
  recorded.length = 0;
  anna = await createPasswordUser({
    email: ANNA,
    password: PASSWORD,
    factor: "on",
  });
  browser = openAuthBrowser(auth.handler);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a stored factor after auth.twoFactor is removed", () => {
  it("the password alone signs in", async () => {
    const response = await browser.post("/sign-in/email", {
      email: ANNA,
      password: PASSWORD,
    });

    expect(response.status).toBe(200);
    expect(await sessionsOf(anna.id)).toBe(1);
    expect(await browser.signedInEmail()).toBe(ANNA);
  });

  it("a magic link signs in", async () => {
    await prisma.verification.create({
      data: {
        identifier: "magic-link:vuSGIHype4y-uIV3LS3vp4V7Qhm00tLKppYjJFzoIRM",
        value: JSON.stringify({ type: "magic-link", email: ANNA }),
        expiresAt: new Date("2027-01-15T10:15:00.000Z"),
      },
    });

    const response = await browser.get(
      "/magic-link/verify?token=fixture-token-anna&callbackURL=%2Fsettings",
      { "sec-fetch-site": "same-origin" },
    );

    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/settings",
    );
    expect(await browser.signedInEmail()).toBe(ANNA);
  });

  it("a social account signs in", async () => {
    await linkStub();

    const { callback } = await signInThroughStub(auth.handler, {
      provider: "stub",
    });

    expect(callback?.status).toBe(302);
    expect(callback?.headers.get("location")).not.toContain("error=");
    expect(await sessionsOf(anna.id)).toBe(1);
  });

  it("the password can be removed while another method is linked", async () => {
    await linkStub();
    await browser.post("/sign-in/email", { email: ANNA, password: PASSWORD });

    const response = await browser.post("/unlink-account", {
      accountId: anna.passwordAccountId,
    });

    expect(response.status).toBe(200);
  });

  it("a superadmin's password sign-in is still recorded as entering the organization", async () => {
    const boss = await createPasswordUser({
      email: "boss@example.com",
      password: PASSWORD,
      factor: "on",
      role: "superadmin",
    });
    const organization = await createOrganization({
      name: "Org A",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [{ userId: anna.id, role: "owner" }],
    });

    await browser.post("/sign-in/email", {
      email: "boss@example.com",
      password: PASSWORD,
    });

    expect(await browser.signedInEmail()).toBe("boss@example.com");
    expect(
      recorded.filter((event) => event.action === "organization.entered"),
    ).toEqual([
      expect.objectContaining({
        organizationId: organization.id,
        actorUserId: boss.id,
      }),
    ]);
  });
});
