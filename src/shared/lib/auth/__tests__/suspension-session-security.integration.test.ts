import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { headerStore } = vi.hoisted(() => ({
  headerStore: { current: new Headers() },
}));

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
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => headerStore.current),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getLocale: vi.fn(async () => "pl"),
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(({ href }: { href: string }) => {
    throw new Error(`NEXT_REDIRECT ${href}`);
  }),
}));
import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

afterAll(() => {
  mailCapture.restore();
});

import { auth } from "@/shared/lib/auth";
import { withImpersonationStart } from "@/shared/lib/auth/impersonation-start-scope";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { banUserCommand } from "@/features/users/services/commands/ban-user-command";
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
const PASSWORD = "correct-horse-battery-1";

let world: {
  a1: { id: string };
  s1: { id: string };
  u1: { id: string };
  org1: { id: string };
  a1Headers: Headers;
  s1Headers: Headers;
  u1Headers: Headers;
  u1Token: string;
};

async function sessionFor(userId: string, organizationId: string) {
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
  return {
    token,
    headers: new Headers({ cookie: cookie.split(";")[0] ?? "" }),
  };
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
}

async function postAdmin(path: string, headers: Headers, body: unknown) {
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

async function banU1AsAdmin() {
  headerStore.current = world.a1Headers;
  return banUserCommand({ userId: world.u1.id, reason: "abuse" });
}

beforeEach(async () => {
  await resetDatabase();
  const a1 = await createUser({ email: "a1@org1.example", role: "admin" });
  const s1 = await createUser({
    email: "s1@webamigos.example",
    role: "superadmin",
  });
  const u1 = await createUser({ email: "u1@org1.example" });
  const org1 = await createOrganization({
    name: "Org 1",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: a1.id, role: "member" },
      { userId: u1.id, role: "member" },
    ],
  });
  const context = await auth.$context;
  await prisma.account.create({
    data: {
      userId: u1.id,
      accountId: u1.id,
      providerId: "credential",
      password: await context.password.hash(PASSWORD),
    },
  });
  const a1Session = await sessionFor(a1.id, org1.id);
  const s1Session = await sessionFor(s1.id, org1.id);
  const u1Session = await sessionFor(u1.id, org1.id);
  world = {
    a1,
    s1,
    u1,
    org1,
    a1Headers: a1Session.headers,
    s1Headers: s1Session.headers,
    u1Headers: u1Session.headers,
    u1Token: u1Session.token,
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("after a ban the suspended user's old session is dead", () => {
  it("the old session token is gone and the cookie resolves to no session", async () => {
    const before = await auth.api.getSession({
      headers: world.u1Headers,
      query: { disableCookieCache: true },
    });
    expect(before?.user.id).toBe(world.u1.id);

    const result = await banU1AsAdmin();

    expect(result).toMatchObject({ success: true });
    expect(
      await prisma.session.count({ where: { token: world.u1Token } }),
    ).toBe(0);
    expect(
      await auth.api.getSession({
        headers: world.u1Headers,
        query: { disableCookieCache: true },
      }),
    ).toBeNull();
  });

  it("getOrgContext for the old cookie redirects to sign-in", async () => {
    await banU1AsAdmin();
    headerStore.current = world.u1Headers;

    await expect(getOrgContext()).rejects.toThrow("NEXT_REDIRECT /sign-in");
  });

  it("the suspended user cannot sign in and no session row is created", async () => {
    await banU1AsAdmin();

    const error = await rejection(
      auth.api.signInEmail({
        body: { email: "u1@org1.example", password: PASSWORD },
      }),
    );

    expect(error).toMatchObject({
      status: "FORBIDDEN",
      statusCode: 403,
      body: { code: "BANNED_USER" },
    });
    expect(await prisma.session.count({ where: { userId: world.u1.id } })).toBe(
      0,
    );
  });

  it("a superadmin cannot impersonate the suspended user and no session row is created", async () => {
    await banU1AsAdmin();

    const error = await rejection(
      withImpersonationStart("TICKET-1", () =>
        auth.api.impersonateUser({
          headers: world.s1Headers,
          body: { userId: world.u1.id },
        }),
      ),
    );

    expect(error).toMatchObject({
      status: "FORBIDDEN",
      body: { code: "BANNED_USER" },
    });
    expect(await prisma.session.count({ where: { userId: world.u1.id } })).toBe(
      0,
    );
  });
});

describe("direct admin endpoints", () => {
  it.each([
    ["a1", "/admin/unban-user"],
    ["a1", "/admin/revoke-user-sessions"],
    ["a1", "/admin/set-user-password"],
    ["s1", "/admin/ban-user"],
  ] as const)(
    "the %s POST to /api/auth%s is forbidden with the panel-only message",
    async (who, path) => {
      const headers = who === "a1" ? world.a1Headers : world.s1Headers;

      const response = await postAdmin(path, headers, {
        userId: world.u1.id,
        newPassword: "hijacked-password-1",
      });

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject(CLOSED_BODY);
      expect(
        await prisma.user.findUniqueOrThrow({
          where: { id: world.u1.id },
          select: { banned: true },
        }),
      ).toEqual({ banned: false });
      expect(
        await prisma.session.count({ where: { userId: world.u1.id } }),
      ).toBe(1);
    },
  );

  it("auth.api.setRole is closed for a1 and the role stays", async () => {
    const error = await rejection(
      auth.api.setRole({
        headers: world.a1Headers,
        body: { userId: world.u1.id, role: "admin" },
      }),
    );

    expect(error).toMatchObject({
      statusCode: 403,
      body: CLOSED_BODY,
    });
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: world.u1.id } }))
        .role,
    ).toBe("user");
  });

  it("auth.api.revokeUserSession still works for a1 on a user's session", async () => {
    await auth.api.revokeUserSession({
      headers: world.a1Headers,
      body: { sessionToken: world.u1Token },
    });

    expect(
      await prisma.session.count({ where: { token: world.u1Token } }),
    ).toBe(0);
  });
});
