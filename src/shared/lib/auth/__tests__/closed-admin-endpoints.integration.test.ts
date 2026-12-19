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
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const CLOSED_BODY = {
  code: "ADMIN_PANEL_ONLY",
  message: "This action is only available in the users panel",
};

type Ids = { id: string };

let world: {
  admin: Ids;
  superadmin: Ids;
  target: Ids;
  adminHeaders: Headers;
  superadminHeaders: Headers;
};

async function headersFor(userId: string, organizationId: string) {
  const session = await createSession({
    userId,
    activeOrganizationId: organizationId,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
}

async function post(path: string, headers: Headers, body: unknown) {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("content-type", "application/json");
  requestHeaders.set("origin", "http://localhost:3000");
  return auth.handler(
    new Request(`http://localhost:3000/api/auth${path}`, {
      method: "POST",
      headers: requestHeaders,
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(async () => {
  await resetDatabase();
  const admin = await createUser({ email: "admin@a.example", role: "admin" });
  const superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  const target = await createUser({ email: "target@a.example" });
  const org = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: admin.id, role: "owner" },
      { userId: target.id, role: "member" },
    ],
  });
  await createSession({ userId: target.id, activeOrganizationId: org.id });
  world = {
    admin,
    superadmin,
    target,
    adminHeaders: await headersFor(admin.id, org.id),
    superadminHeaders: await headersFor(superadmin.id, org.id),
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function expectTargetUntouched() {
  const row = await prisma.user.findUniqueOrThrow({
    where: { id: world.target.id },
    select: { banned: true, banReason: true, banExpires: true },
  });
  expect(row).toEqual({ banned: false, banReason: null, banExpires: null });
  expect(
    await prisma.session.count({ where: { userId: world.target.id } }),
  ).toBe(1);
  expect(
    await prisma.account.count({ where: { userId: world.target.id } }),
  ).toBe(0);
}

describe("closed admin endpoints on the real auth", () => {
  it.each(["adminHeaders", "superadminHeaders"] as const)(
    "auth.api.banUser with the %s is forbidden and bans nobody",
    async (who) => {
      const error = await rejection(
        auth.api.banUser({
          headers: world[who],
          body: { userId: world.target.id, banReason: "direct" },
        }),
      );

      expect(error).toMatchObject({
        status: "FORBIDDEN",
        statusCode: 403,
        body: CLOSED_BODY,
      });
      await expectTargetUntouched();
    },
  );

  it.each(["adminHeaders", "superadminHeaders"] as const)(
    "auth.api.unbanUser with the %s is forbidden",
    async (who) => {
      const error = await rejection(
        auth.api.unbanUser({
          headers: world[who],
          body: { userId: world.target.id },
        }),
      );

      expect(error).toMatchObject({ status: "FORBIDDEN", statusCode: 403 });
    },
  );

  it.each(["adminHeaders", "superadminHeaders"] as const)(
    "auth.api.revokeUserSessions with the %s is forbidden and keeps the sessions",
    async (who) => {
      const error = await rejection(
        auth.api.revokeUserSessions({
          headers: world[who],
          body: { userId: world.target.id },
        }),
      );

      expect(error).toMatchObject({ status: "FORBIDDEN", statusCode: 403 });
      await expectTargetUntouched();
    },
  );

  it.each(["adminHeaders", "superadminHeaders"] as const)(
    "auth.api.setUserPassword with the %s is forbidden and creates no credentials",
    async (who) => {
      const error = await rejection(
        auth.api.setUserPassword({
          headers: world[who],
          body: { userId: world.target.id, newPassword: "hijacked-password-1" },
        }),
      );

      expect(error).toMatchObject({ status: "FORBIDDEN", statusCode: 403 });
      await expectTargetUntouched();
    },
  );

  it.each([
    ["adminHeaders", "/admin/ban-user"],
    ["superadminHeaders", "/admin/ban-user"],
    ["superadminHeaders", "/admin/unban-user"],
    ["superadminHeaders", "/admin/revoke-user-sessions"],
    ["superadminHeaders", "/admin/set-user-password"],
  ] as const)(
    "the %s POST to /api/auth%s is rejected with 403",
    async (who, path) => {
      const response = await post(path, world[who], {
        userId: world.target.id,
        newPassword: "hijacked-password-1",
      });

      expect(response.status).toBe(403);
      await expectTargetUntouched();
    },
  );

  it.each(["adminHeaders", "superadminHeaders"] as const)(
    "the %s POST to /api/auth/admin/update-user changing only the name is rejected with the users panel code and renames nobody",
    async (who) => {
      const response = await post("/admin/update-user", world[who], {
        userId: world.target.id,
        data: { name: "Hijacked" },
      });

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: "ADMIN_PANEL_ONLY" });
      const row = await prisma.user.findUniqueOrThrow({
        where: { id: world.target.id },
        select: { name: true, email: true },
      });
      expect(row).toEqual({ name: "target", email: "target@a.example" });
      await expectTargetUntouched();
    },
  );

  it.each(["adminHeaders", "superadminHeaders"] as const)(
    "auth.api.adminUpdateUser with the %s changing the email is forbidden with the users panel message",
    async (who) => {
      const error = await rejection(
        auth.api.adminUpdateUser({
          headers: world[who],
          body: {
            userId: world.target.id,
            data: { email: "hijacked@a.example" },
          },
        }),
      );

      expect(error).toMatchObject({
        status: "FORBIDDEN",
        statusCode: 403,
        body: CLOSED_BODY,
      });
      const row = await prisma.user.findUniqueOrThrow({
        where: { id: world.target.id },
        select: { email: true },
      });
      expect(row).toEqual({ email: "target@a.example" });
    },
  );

  it("an endpoint outside the closed list still works for an admin", async () => {
    const response = await auth.api.listUserSessions({
      headers: world.adminHeaders,
      body: { userId: world.target.id },
    });

    expect(response.sessions).toHaveLength(1);
  });

  it("the admin plugin carries the neutral English banned user message", () => {
    const adminPlugin = auth.options.plugins?.find(
      (plugin) => plugin.id === "admin",
    ) as { options: { bannedUserMessage: string } } | undefined;

    expect(adminPlugin?.options.bannedUserMessage).toBe(
      "This account is suspended. Contact the administrator.",
    );
  });
});
