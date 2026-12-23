import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { envOverrides } = vi.hoisted(() => ({
  envOverrides: {} as Record<string, unknown>,
}));

vi.mock("@/gato.config", () => ({
  default: {
    auth: { magicLink: true },
    security: { requestTenantGuard: "error" },
  },
}));

vi.mock("@/server-registry.generated", async () => {
  const realEnv = (await import("@gatojs/env")).createEnv([]);
  const { signupFields } = await import("@/test/fixtures/signup-module/signup");
  const { signupHandler } =
    await import("@/test/fixtures/signup-module/signup.server");
  return {
    ...(await import("@/test/message-registry")).messageRegistry(),
    signupFieldDefinitions: [{ module: "fixture", value: signupFields }],
    signupHandlers: [{ module: "fixture", value: signupHandler }],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    moduleJobs: [],
    moduleSchedules: [],
    jobRuntimes: [],
    gatoConfig: { auth: { magicLink: true } },
    moduleEvents: [],
    moduleCommandHooks: [],
    env: new Proxy(
      {},
      {
        get: (_target, key) =>
          typeof key === "string" && key in envOverrides
            ? envOverrides[key]
            : Reflect.get(realEnv, key),
      },
    ),
    authPlugins: [],
    auditSinks: [],
    moduleSubscribers: [],
  };
});

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";
const NOW = new Date("2026-12-20T10:00:00.000Z");
const INV_A = "11111111-1111-4111-8111-111111111111";
const REQUIRED_FIELD_TOKEN = "fixture-token-required-field";
const REQUIRED_FIELD_IDENTIFIER =
  "magic-link:0Ri_ApOVreMRYR-gP5HpDfu3LWYut1emo3x6FRq-k2c";

function requestLink(email: string): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-in/magic-link`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        cookie: "NEXT_LOCALE=en",
      },
      body: JSON.stringify({ email, callbackURL: "/settings" }),
    }),
  );
}

function verify(token: string): Promise<Response> {
  return auth.handler(
    new Request(
      `${ORIGIN}/api/auth/magic-link/verify?token=${token}&callbackURL=%2Fen%2Fsettings&newUserCallbackURL=%2Fen%2Fdashboard&errorCallbackURL=%2Fen%2Fsign-in%3Fmethod%3Dmagic-link`,
      { method: "GET", headers: { cookie: "NEXT_LOCALE=en" } },
    ),
  );
}

function linkMailsTo(email: string) {
  return mailCapture.sent.filter(
    (entry) => entry.to === email && entry.templateId === "auth.magic-link",
  );
}

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 400));
}

beforeEach(async () => {
  for (const key of Object.keys(envOverrides)) {
    delete envOverrides[key];
  }
  envOverrides.AUTH_PUBLIC_SIGNUP = false;
  envOverrides.MULTI_ORG = false;
  mailCapture.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await resetDatabase();
  const owner = await createUser({ email: "owner@example.com" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  await createUser({ email: "known@example.com" });
  await prisma.invitation.create({
    data: {
      id: INV_A,
      organizationId: orgA.id,
      inviterId: owner.id,
      email: "invited@example.com",
      role: "member",
      status: "pending",
      expiresAt: new Date("2026-12-27T00:00:00.000Z"),
      createdAt: new Date("2026-12-10T00:00:00.000Z"),
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("magic link while a module declares a required sign-up field", () => {
  it("does not mail an invited address without a user, and answers the same", async () => {
    const response = await requestLink("invited@example.com");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: true });
    await settle();
    expect(linkMailsTo("invited@example.com")).toEqual([]);
  });

  it("still mails an existing user", async () => {
    await requestLink("known@example.com");

    await vi.waitFor(
      () => expect(linkMailsTo("known@example.com")).toHaveLength(1),
      { timeout: 4000 },
    );
    await settle();
    expect(linkMailsTo("known@example.com")).toHaveLength(1);
  });

  it("a token for an invited address creates no user and lands on SIGNUP_DISABLED", async () => {
    await prisma.verification.create({
      data: {
        identifier: REQUIRED_FIELD_IDENTIFIER,
        value: JSON.stringify({
          type: "magic-link",
          email: "invited@example.com",
          name: "invited",
        }),
        expiresAt: new Date("2026-12-20T10:15:00.000Z"),
      },
    });

    const response = await verify(REQUIRED_FIELD_TOKEN);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/en/sign-in?method=magic-link&error=SIGNUP_DISABLED&error_description=Sign-up+is+disabled",
    );
    expect(
      await prisma.user.count({ where: { email: "invited@example.com" } }),
    ).toBe(0);
  });
});
