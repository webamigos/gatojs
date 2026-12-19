import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));
import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

afterAll(() => {
  mailCapture.restore();
});

import { auth } from "@/shared/lib/auth";
import { createPasswordResetUrl } from "@/shared/lib/auth/password-reset-url";
import { createWelcomeSetPasswordUrl } from "@/shared/lib/auth/welcome-set-password";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const NEW_PASSWORD = "brand-new-password-1";

let world: {
  victim: { id: string; email: string };
  bystander: { id: string; email: string };
  victimSessionIds: string[];
  victimHeaders: Headers;
  bystanderSessionId: string;
};

async function cookieHeadersFor(sessionId: string): Promise<Headers> {
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: sessionId },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

async function post(path: string, body: unknown) {
  return auth.handler(
    new Request(`http://localhost:3000/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify(body),
    }),
  );
}

function tokenFromUrl(url: string): string {
  const match = /\/reset-password\/([^?]+)\?/.exec(url);
  return match?.[1] ?? "";
}

async function requestResetTokenByMail(email: string): Promise<string> {
  const response = await post("/request-password-reset", {
    email,
    redirectTo: "http://localhost:3000/reset-password",
  });
  expect(response.status).toBe(200);
  const row = await prisma.verification.findFirstOrThrow({
    where: { identifier: { startsWith: "reset-password:" } },
    select: { identifier: true },
  });
  return row.identifier.slice("reset-password:".length);
}

async function sessionCounts() {
  return {
    victim: await prisma.session.count({ where: { userId: world.victim.id } }),
    bystander: await prisma.session.count({
      where: { userId: world.bystander.id },
    }),
  };
}

beforeEach(async () => {
  await resetDatabase();
  mailCapture.clear();
  const victim = await createUser({ email: "victim@a.example" });
  const bystander = await createUser({ email: "bystander@a.example" });
  const org = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: victim.id, role: "member" },
      { userId: bystander.id, role: "owner" },
    ],
  });
  const first = await createSession({
    userId: victim.id,
    activeOrganizationId: org.id,
  });
  const second = await createSession({
    userId: victim.id,
    activeOrganizationId: null,
  });
  const bystanderSession = await createSession({
    userId: bystander.id,
    activeOrganizationId: org.id,
  });
  world = {
    victim,
    bystander,
    victimSessionIds: [first.id, second.id],
    victimHeaders: await cookieHeadersFor(first.id),
    bystanderSessionId: bystanderSession.id,
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("password reset revokes the user's sessions", () => {
  it("a reset with the mailed token deletes every session of the user and keeps another user's session", async () => {
    const token = await requestResetTokenByMail("victim@a.example");

    const response = await post("/reset-password", {
      newPassword: NEW_PASSWORD,
      token,
    });

    expect(response.status).toBe(200);
    expect(await sessionCounts()).toEqual({ victim: 0, bystander: 1 });
    expect(
      await prisma.session.findUnique({
        where: { id: world.bystanderSessionId },
        select: { userId: true },
      }),
    ).toEqual({ userId: world.bystander.id });
  });

  it("a session cookie held before the reset no longer authenticates after it", async () => {
    const token = await requestResetTokenByMail("victim@a.example");
    const before = await auth.api.getSession({ headers: world.victimHeaders });
    expect(before?.user.email).toBe("victim@a.example");

    await post("/reset-password", { newPassword: NEW_PASSWORD, token });

    expect(await auth.api.getSession({ headers: world.victimHeaders })).toBe(
      null,
    );
  });

  it("the user can sign in with the new password after the reset", async () => {
    const token = await requestResetTokenByMail("victim@a.example");
    await post("/reset-password", { newPassword: NEW_PASSWORD, token });

    const response = await post("/sign-in/email", {
      email: "victim@a.example",
      password: NEW_PASSWORD,
    });

    expect(response.status).toBe(200);
    expect(await sessionCounts()).toEqual({ victim: 1, bystander: 1 });
  });

  it("a reset through the admin-issued reset link deletes every session of the user", async () => {
    const token = tokenFromUrl(await createPasswordResetUrl(world.victim.id));

    const response = await post("/reset-password", {
      newPassword: NEW_PASSWORD,
      token,
    });

    expect(response.status).toBe(200);
    expect(await sessionCounts()).toEqual({ victim: 0, bystander: 1 });
  });

  it("setting the first password through the welcome link deletes every session of the user", async () => {
    const token = tokenFromUrl(
      await createWelcomeSetPasswordUrl(world.victim.id),
    );

    const response = await post("/reset-password", {
      newPassword: NEW_PASSWORD,
      token,
    });

    expect(response.status).toBe(200);
    expect(await sessionCounts()).toEqual({ victim: 0, bystander: 1 });
  });

  it("a reset with an unknown token is rejected with 400 and deletes no session", async () => {
    await requestResetTokenByMail("victim@a.example");

    const response = await post("/reset-password", {
      newPassword: NEW_PASSWORD,
      token: "not-a-real-token-000000",
    });

    expect(response.status).toBe(400);
    expect(await sessionCounts()).toEqual({ victim: 2, bystander: 1 });
    expect(
      await auth.api.getSession({ headers: world.victimHeaders }),
    ).not.toBe(null);
  });

  it("a reset with an expired token is rejected with 400 and deletes no session", async () => {
    await prisma.verification.create({
      data: {
        identifier: "reset-password:expired-token-0000000000",
        value: world.victim.id,
        expiresAt: new Date(Date.now() - 60 * 1000),
      },
    });

    const response = await post("/reset-password", {
      newPassword: NEW_PASSWORD,
      token: "expired-token-0000000000",
    });

    expect(response.status).toBe(400);
    expect(await sessionCounts()).toEqual({ victim: 2, bystander: 1 });
  });

  it("reusing a spent token is rejected with 400 and leaves the session created after the first reset", async () => {
    const token = await requestResetTokenByMail("victim@a.example");
    await post("/reset-password", { newPassword: NEW_PASSWORD, token });
    await post("/sign-in/email", {
      email: "victim@a.example",
      password: NEW_PASSWORD,
    });

    const response = await post("/reset-password", {
      newPassword: "another-password-22",
      token,
    });

    expect(response.status).toBe(400);
    expect(await sessionCounts()).toEqual({ victim: 1, bystander: 1 });
  });
});
