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

const { settings, recorded } = vi.hoisted(() => ({
  settings: { auth: { twoFactor: true, magicLink: true } },
  recorded: [] as AuditEvent[],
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
import {
  createPasswordUser,
  type FactorState,
} from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const BOSS = "boss@example.com";
const PASSWORD = "Password-123";
const LINK_TOKEN = "fixture-token-boss";
const LINK_IDENTIFIER =
  "magic-link:ftXeD3G9a-IFLtzGBf4YxmWdPO6DtrLOkie4fvwKFBo";

let orgA: string;
let orgB: string;
let bossId: string;
let browser: AuthBrowser;

function entries(): AuditEvent[] {
  return recorded.filter((event) => event.action === "organization.entered");
}

async function createBoss(factor: FactorState): Promise<void> {
  const boss = await createPasswordUser({
    email: BOSS,
    password: PASSWORD,
    factor,
    role: "superadmin",
  });
  bossId = boss.id;
}

async function sendPassword(): Promise<void> {
  const response = await browser.post("/sign-in/email", {
    email: BOSS,
    password: PASSWORD,
  });
  expect(response.status).toBe(200);
}

async function sendCode(code: string): Promise<void> {
  const response = await browser.post("/two-factor/verify-totp", { code });
  expect(response.status).toBe(200);
}

async function workInOrganizationB(): Promise<void> {
  await prisma.session.updateMany({
    where: { userId: bossId },
    data: { activeOrganizationId: orgB },
  });
  recorded.length = 0;
}

async function activeOrganizations(): Promise<(string | null)[]> {
  const sessions = await prisma.session.findMany({
    where: { userId: bossId },
    select: { activeOrganizationId: true },
  });
  return sessions.map((session) => session.activeOrganizationId);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await resetDatabase();
  const owner = await createPasswordUser({
    email: "owner@example.com",
    password: PASSWORD,
    factor: "none",
  });
  const members = [{ userId: owner.id, role: "owner" as const }];
  orgA = (
    await createOrganization({
      name: "Org A",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members,
    })
  ).id;
  orgB = (
    await createOrganization({
      name: "Org B",
      createdAt: new Date("2026-02-01T00:00:00.000Z"),
      members,
    })
  ).id;
  browser = openAuthBrowser(auth.handler);
  recorded.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a superadmin with the factor enters the default organization", () => {
  it("only after the code, and exactly once", async () => {
    await createBoss("on");

    await sendPassword();

    expect(entries()).toEqual([]);

    await sendCode("559145");

    expect(entries()).toEqual([
      expect.objectContaining({
        action: "organization.entered",
        organizationId: orgA,
        actorUserId: bossId,
        serviceMode: true,
      }),
    ]);
  });

  it("never when the code is wrong", async () => {
    await createBoss("on");
    await sendPassword();

    const response = await browser.post("/two-factor/verify-totp", {
      code: "829898",
    });

    expect(response.status).toBe(401);
    expect(entries()).toEqual([]);
  });
});

describe("a superadmin who works in organization B", () => {
  it("stays there after turning the factor off, without entering again", async () => {
    await createBoss("on");
    await sendPassword();
    await sendCode("559145");
    await workInOrganizationB();

    const response = await browser.post("/two-factor/disable", {
      password: PASSWORD,
    });

    expect(response.status).toBe(200);
    expect(await browser.signedInEmail()).toBe(BOSS);
    expect(await activeOrganizations()).toEqual([orgB]);
    expect(entries()).toEqual([]);
  });

  it("stays there after turning the factor on, without entering again", async () => {
    await createBoss("unconfirmed");
    await sendPassword();
    await workInOrganizationB();

    await sendCode("559145");

    expect(
      await prisma.user.findUniqueOrThrow({
        where: { id: bossId },
        select: { twoFactorEnabled: true },
      }),
    ).toEqual({ twoFactorEnabled: true });
    expect(await browser.signedInEmail()).toBe(BOSS);
    expect(await activeOrganizations()).toEqual([orgB]);
    expect(entries()).toEqual([]);
  });
});

describe("a session that really moves a superadmin to another organization is still recorded", () => {
  it.each(["on", "none"] as const)(
    "changing the password with the factor %s goes back to the default organization",
    async (factor) => {
      await createBoss(factor);
      await sendPassword();
      if (factor === "on") {
        await sendCode("559145");
      }
      await workInOrganizationB();

      const response = await browser.post("/change-password", {
        currentPassword: PASSWORD,
        newPassword: "New-password-456",
        revokeOtherSessions: true,
      });

      expect(response.status).toBe(200);
      expect(await activeOrganizations()).toEqual([orgA]);
      expect(entries()).toEqual([
        expect.objectContaining({
          organizationId: orgA,
          actorUserId: bossId,
        }),
      ]);
    },
  );

  it("a magic link opened in a browser that is already signed in", async () => {
    await createBoss("none");
    await sendPassword();
    await workInOrganizationB();
    await prisma.verification.create({
      data: {
        identifier: LINK_IDENTIFIER,
        value: JSON.stringify({ type: "magic-link", email: BOSS }),
        expiresAt: new Date("2027-01-15T10:15:00.000Z"),
      },
    });

    const response = await browser.get(
      `/magic-link/verify?token=${LINK_TOKEN}&callbackURL=%2Fsettings`,
      { "sec-fetch-site": "same-origin" },
    );

    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/settings",
    );
    expect(entries()).toEqual([
      expect.objectContaining({ organizationId: orgA, actorUserId: bossId }),
    ]);
  });
});
