import { serializeSignedCookie } from "better-call";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { envOverrides } = vi.hoisted(() => ({
  envOverrides: {} as Record<string, unknown>,
}));

vi.mock("@/server-registry.generated", async () => {
  const realEnv = (await import("@gatojs/env")).createEnv([]);
  return {
    ...(await import("@/test/message-registry")).messageRegistry(),
    signupFieldDefinitions: [],
    signupHandlers: [],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    moduleJobs: [],
    moduleSchedules: [],
    jobRuntimes: [],
    gatoConfig: {},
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
const ATTACKER_PASSWORD = "attacker-password-1";
const HELPER_PASSWORD = "helper-password-1";
const VICTIM_PASSWORD = "victim-new-password-1";

function cookiesFrom(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0] ?? "")
    .filter((entry) => entry !== "")
    .join("; ");
}

function post(path: string, body: unknown, cookie = ""): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        ...(cookie === "" ? {} : { cookie }),
      },
      body: JSON.stringify(body),
    }),
  );
}

function verificationMails() {
  return mailCapture.sent.filter(
    (entry) => entry.templateId === "auth.email-verification",
  );
}

async function sessionsOf(email: string): Promise<number> {
  return prisma.session.count({ where: { user: { email } } });
}

async function headersForSessionOf(email: string): Promise<Headers> {
  const { token } = await prisma.session.findFirstOrThrow({
    where: { user: { email } },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

beforeEach(async () => {
  for (const key of Object.keys(envOverrides)) {
    delete envOverrides[key];
  }
  envOverrides.AUTH_PUBLIC_SIGNUP = true;
  envOverrides.MULTI_ORG = false;
  mailCapture.clear();
  await resetDatabase();
  const owner = await createUser({ email: "owner@example.com", role: "admin" });
  await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("email verification off (default)", () => {
  it("signs up and then signs in without any verification mail", async () => {
    const signedUp = await post("/sign-up/email", {
      name: "Ada",
      email: "ada@example.com",
      password: "ada-password-123",
    });
    const signedIn = await post("/sign-in/email", {
      email: "ada@example.com",
      password: "ada-password-123",
    });

    expect(signedUp.status).toBe(200);
    expect(signedIn.status).toBe(200);
    expect(await sessionsOf("ada@example.com")).toBe(1);
    expect(verificationMails()).toEqual([]);
    expect(mailCapture.sent).toEqual([]);
  });

  it("keeps the new user unverified", async () => {
    await post("/sign-up/email", {
      name: "Ada",
      email: "ada@example.com",
      password: "ada-password-123",
    });

    const user = await prisma.user.findUniqueOrThrow({
      where: { email: "ada@example.com" },
      select: { emailVerified: true },
    });
    expect(user.emailVerified).toBe(false);
  });

  it("sends no verification mail when asked to send the link again", async () => {
    await post("/sign-up/email", {
      name: "Ada",
      email: "ada@example.com",
      password: "ada-password-123",
    });

    await post("/send-verification-email", { email: "ada@example.com" });

    expect(verificationMails()).toEqual([]);
  });
});

describe("the residual multi-org case with verification off (recorded, not fixed)", () => {
  beforeEach(() => {
    envOverrides.MULTI_ORG = true;
  });

  it("after the victim resets the password the attacker's sessions are gone but the helper's membership survives", async () => {
    const attackerSignUp = await post("/sign-up/email", {
      name: "Mallory",
      email: "victim@example.com",
      password: ATTACKER_PASSWORD,
    });
    expect(attackerSignUp.status).toBe(200);
    const attackerSignIn = await post("/sign-in/email", {
      email: "victim@example.com",
      password: ATTACKER_PASSWORD,
    });
    expect(attackerSignIn.status).toBe(200);
    const attackerCookie = cookiesFrom(attackerSignIn);
    const attackerHeaders = await headersForSessionOf("victim@example.com");
    const { organizationId } = await prisma.member.findFirstOrThrow({
      where: { user: { email: "victim@example.com" }, role: "owner" },
      select: { organizationId: true },
    });

    const invited = await post(
      "/organization/invite-member",
      { email: "helper@example.com", role: "member", organizationId },
      attackerCookie,
    );
    expect(invited.status).toBe(200);
    const { acceptUrl } = mailCapture.sent.find(
      (entry) =>
        entry.templateId === "organizations.invitation" &&
        entry.to === "helper@example.com",
    )?.props as { acceptUrl: string };
    const invitationId = acceptUrl.split("/accept-invitation/")[1];
    const helperSignUp = await post("/sign-up/email", {
      name: "Helper",
      email: "helper@example.com",
      password: HELPER_PASSWORD,
      invitationId,
    });
    expect(helperSignUp.status).toBe(200);
    expect(
      await prisma.member.count({
        where: { organizationId, user: { email: "helper@example.com" } },
      }),
    ).toBe(1);

    const requested = await post("/request-password-reset", {
      email: "victim@example.com",
      redirectTo: `${ORIGIN}/reset-password`,
    });
    expect(requested.status).toBe(200);
    const { identifier } = await prisma.verification.findFirstOrThrow({
      where: { identifier: { startsWith: "reset-password:" } },
      select: { identifier: true },
    });
    const reset = await post("/reset-password", {
      newPassword: VICTIM_PASSWORD,
      token: identifier.slice("reset-password:".length),
    });
    expect(reset.status).toBe(200);

    expect(await sessionsOf("victim@example.com")).toBe(0);
    expect(await auth.api.getSession({ headers: attackerHeaders })).toBeNull();
    expect(
      await prisma.member.findMany({
        where: { organizationId, user: { email: "helper@example.com" } },
        select: { role: true },
      }),
    ).toEqual([{ role: "member" }]);
  });
});
