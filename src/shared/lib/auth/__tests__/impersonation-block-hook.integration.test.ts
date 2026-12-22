import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

vi.mock("@/server-registry.generated", async () => {
  const { createAuthEndpoint } = await import("better-auth/api");
  const fakePlugin = {
    id: "fake-blocked-plugin",
    endpoints: {
      twoFactorEnable: createAuthEndpoint(
        "/two-factor/enable",
        { method: "POST" },
        async (ctx) => ctx.json({ reached: true }),
      ),
      twoFactorial: createAuthEndpoint(
        "/two-factorial",
        { method: "POST" },
        async (ctx) => ctx.json({ reached: true }),
      ),
      passkeyAdd: createAuthEndpoint(
        "/passkey/add",
        { method: "POST" },
        async (ctx) => ctx.json({ reached: true }),
      ),
      passkeys: createAuthEndpoint(
        "/passkeys",
        { method: "POST" },
        async (ctx) => ctx.json({ reached: true }),
      ),
    },
  };
  return {
    signupFieldDefinitions: [],
    signupHandlers: [],
    gatoConfig: {},
    env: (await import("@gatojs/env")).createEnv([]),
    authPlugins: [fakePlugin],
    auditSinks: [],
    moduleCommandHooks: [],
    moduleEvents: [],
    moduleSubscribers: [],
  };
});
vi.mock("@/shared/lib/mailer", () => ({
  sendOrganizationInvitationEmail: vi.fn(async () => undefined),
  sendPasswordResetEmail: vi.fn(async () => undefined),
}));

import { auth } from "@/shared/lib/auth";
import { withImpersonationStart } from "@/shared/lib/auth/impersonation-start-scope";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { testId } from "@/test/ids";

const ORIGIN = "http://localhost:3000";
const BLOCKED_MESSAGE =
  "This action is not available while you act as another user";

type Method = "GET" | "POST";

const EXACT_BLOCKED: [Method, string][] = [
  ["POST", "/change-password"],
  ["POST", "/change-email"],
  ["POST", "/delete-user"],
  ["GET", "/delete-user/callback"],
  ["POST", "/link-social"],
  ["POST", "/unlink-account"],
  ["POST", "/revoke-session"],
  ["POST", "/revoke-sessions"],
  ["POST", "/revoke-other-sessions"],
  ["GET", "/list-sessions"],
  ["POST", "/get-access-token"],
  ["POST", "/refresh-token"],
  ["POST", "/organization/delete"],
  ["POST", "/organization/leave"],
  ["POST", "/organization/update-member-role"],
  ["POST", "/organization/invite-member"],
  ["POST", "/verify-password"],
  ["POST", "/organization/accept-invitation"],
  ["POST", "/organization/create"],
];

const ADMIN_BLOCKED: [Method, string][] = [
  ["GET", "/admin/list-users"],
  ["POST", "/admin/set-role"],
  ["POST", "/admin/impersonate-user"],
  ["GET", "/admin/get-user"],
  ["POST", "/admin/has-permission"],
  ["POST", "/admin/ban-user"],
];

const PLUGIN_BLOCKED: [Method, string][] = [
  ["POST", "/two-factor/enable"],
  ["POST", "/passkey/add"],
];

const STAY_OPEN: [Method, string][] = [
  ["GET", "/get-session"],
  ["POST", "/sign-out"],
  ["POST", "/organization/set-active"],
  ["GET", "/organization/list"],
  ["POST", "/two-factorial"],
  ["POST", "/passkeys"],
];

let world: {
  superadmin: { id: string };
  target: { id: string };
  targetAdmin: { id: string };
  organizationId: string;
};

function cookieFor(token: string): Promise<string> {
  return serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  ).then((signed) => signed.split(";")[0] ?? "");
}

async function ownSessionCookie(userId: string): Promise<string> {
  const session = await createSession({
    userId,
    activeOrganizationId: world.organizationId,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  return cookieFor(token);
}

async function impersonatedSessionCookie(
  userId: string,
  actorId: string,
): Promise<string> {
  const token = `token-impersonated-${userId}`;
  await prisma.session.create({
    data: {
      userId,
      token,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      activeOrganizationId: world.organizationId,
      impersonatedBy: actorId,
    },
  });
  return cookieFor(token);
}

async function call(
  method: Method,
  path: string,
  cookie: string | null,
  body: unknown = {},
): Promise<Response> {
  const headers = new Headers({ origin: ORIGIN });
  if (cookie !== null) {
    headers.set("cookie", cookie);
  }
  if (method === "POST") {
    headers.set("content-type", "application/json");
  }
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method,
      headers,
      body: method === "POST" ? JSON.stringify(body) : undefined,
    }),
  );
}

async function isBlockedResponse(response: Response): Promise<boolean> {
  const text = await response.text();
  return response.status === 403 && text.includes("IMPERSONATION_BLOCKED");
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
}

beforeEach(async () => {
  await resetDatabase();
  const superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  const target = await createUser({ email: "target@a.example" });
  const targetAdmin = await createUser({
    email: "admin@a.example",
    role: "admin",
  });
  const org = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: targetAdmin.id, role: "owner" },
      { userId: target.id, role: "member" },
    ],
  });
  world = { superadmin, target, targetAdmin, organizationId: org.id };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("impersonated session on the real auth handler", () => {
  it.each(EXACT_BLOCKED)(
    "%s %s is refused with 403 IMPERSONATION_BLOCKED",
    async (method, path) => {
      const cookie = await impersonatedSessionCookie(
        world.target.id,
        world.superadmin.id,
      );

      const response = await call(method, path, cookie);

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        code: "IMPERSONATION_BLOCKED",
        message: BLOCKED_MESSAGE,
      });
    },
  );

  it.each(ADMIN_BLOCKED)(
    "%s %s is refused with 403 IMPERSONATION_BLOCKED",
    async (method, path) => {
      const cookie = await impersonatedSessionCookie(
        world.targetAdmin.id,
        world.superadmin.id,
      );

      const response = await call(method, path, cookie);

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        code: "IMPERSONATION_BLOCKED",
        message: BLOCKED_MESSAGE,
      });
    },
  );

  it.each(PLUGIN_BLOCKED)(
    "%s %s of a plugin is refused with 403 IMPERSONATION_BLOCKED",
    async (method, path) => {
      const cookie = await impersonatedSessionCookie(
        world.target.id,
        world.superadmin.id,
      );

      const response = await call(method, path, cookie);

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        code: "IMPERSONATION_BLOCKED",
      });
    },
  );

  it.each(STAY_OPEN)(
    "%s %s is not refused by the block",
    async (method, path) => {
      const cookie = await impersonatedSessionCookie(
        world.target.id,
        world.superadmin.id,
      );

      const response = await call(method, path, cookie, {
        organizationId: world.organizationId,
      });

      expect(await isBlockedResponse(response)).toBe(false);
      expect(response.status).toBeLessThan(500);
    },
  );

  it("the plugin path that only starts like a blocked prefix is reached", async () => {
    const cookie = await impersonatedSessionCookie(
      world.target.id,
      world.superadmin.id,
    );

    const response = await call("POST", "/two-factorial", cookie);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ reached: true });
  });

  it("a blocked request leaves the data untouched", async () => {
    const cookie = await impersonatedSessionCookie(
      world.targetAdmin.id,
      world.superadmin.id,
    );
    await ownSessionCookie(world.targetAdmin.id);

    await call("POST", "/organization/invite-member", cookie, {
      email: "new@a.example",
      role: "member",
      organizationId: world.organizationId,
    });
    await call("POST", "/revoke-other-sessions", cookie);

    expect(await prisma.invitation.count()).toBe(0);
    expect(
      await prisma.session.count({ where: { userId: world.targetAdmin.id } }),
    ).toBe(2);
  });

  it("a server-side auth.api call carrying the impersonated headers is refused too", async () => {
    const cookie = await impersonatedSessionCookie(
      world.targetAdmin.id,
      world.superadmin.id,
    );

    const error = await rejection(
      auth.api.listUsers({
        headers: new Headers({ cookie }),
        query: {},
      }),
    );

    expect(error).toMatchObject({
      status: "FORBIDDEN",
      statusCode: 403,
      body: { code: "IMPERSONATION_BLOCKED" },
    });
  });
});

describe("a session that is not impersonated", () => {
  it.each([...EXACT_BLOCKED, ...PLUGIN_BLOCKED])(
    "%s %s is not refused by the block",
    async (method, path) => {
      const cookie = await ownSessionCookie(world.target.id);

      const response = await call(method, path, cookie);

      expect(await isBlockedResponse(response)).toBe(false);
    },
  );

  it.each(ADMIN_BLOCKED)(
    "%s %s of an admin is not refused by the block",
    async (method, path) => {
      const cookie = await ownSessionCookie(world.targetAdmin.id);

      const response = await call(method, path, cookie);

      expect(await isBlockedResponse(response)).toBe(false);
    },
  );

  it("an admin listing users with their own session gets the list", async () => {
    const cookie = await ownSessionCookie(world.targetAdmin.id);

    const response = await call("GET", "/admin/list-users", cookie);

    expect(response.status).toBe(200);
  });

  it("a plugin path is reached", async () => {
    const cookie = await ownSessionCookie(world.target.id);

    const response = await call("POST", "/two-factor/enable", cookie);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ reached: true });
  });
});

describe("a blocked path with no session", () => {
  it.each(["/change-password", "/revoke-sessions", "/organization/leave"])(
    "%s gets the endpoint's own 401, not the impersonation refusal",
    async (path) => {
      const response = await call("POST", path, null, {
        currentPassword: "old-password-1",
        newPassword: "new-password-1",
        organizationId: testId("org-x"),
      });

      expect(response.status).toBe(401);
      expect(await response.text()).not.toContain("IMPERSONATION_BLOCKED");
    },
  );
});

async function updateUserOnServer(
  cookie: string,
  body: unknown,
): Promise<unknown> {
  return auth.api.updateUser({
    body: body as never,
    headers: new Headers({ cookie }),
  });
}

async function targetProfile() {
  return prisma.user.findUniqueOrThrow({
    where: { id: world.target.id },
    select: { name: true, image: true, email: true },
  });
}

describe("a server-side auth.api.updateUser while impersonating", () => {
  it.each([
    [{ name: "Renamed" }, { name: "Renamed", image: null }],
    [
      { image: "https://cdn.example/a.png" },
      { name: "target", image: "https://cdn.example/a.png" },
    ],
    [
      { name: "Renamed", image: "https://cdn.example/a.png" },
      { name: "Renamed", image: "https://cdn.example/a.png" },
    ],
  ])("with the profile body %j is accepted", async (body, stored) => {
    const cookie = await impersonatedSessionCookie(
      world.target.id,
      world.superadmin.id,
    );

    expect(await updateUserOnServer(cookie, body)).toEqual({ status: true });
    expect(await targetProfile()).toEqual({
      ...stored,
      email: "target@a.example",
    });
  });

  it("with a name in data is not refused by the block", async () => {
    const cookie = await impersonatedSessionCookie(
      world.target.id,
      world.superadmin.id,
    );

    const error = await rejection(
      updateUserOnServer(cookie, { data: { name: "New" } }),
    );

    expect((error as { body?: { code?: string } } | null)?.body?.code).not.toBe(
      "IMPERSONATION_BLOCKED",
    );
  });

  it.each([
    [{ email: "x@example.com" }],
    [{ data: { email: "x@example.com" } }],
    [{ name: "Renamed", email: "x@example.com" }],
    [{ name: "Renamed", locale: "pl" }],
    [{ name: "Renamed", data: { phone: "+48500100200" } }],
    [{ name: "Renamed", favouriteColour: "teal" }],
  ])(
    "with the body %j is refused with 403 IMPERSONATION_BLOCKED and the profile stays",
    async (body) => {
      const cookie = await impersonatedSessionCookie(
        world.target.id,
        world.superadmin.id,
      );

      const error = await rejection(updateUserOnServer(cookie, body));

      expect(error).toMatchObject({
        status: "FORBIDDEN",
        statusCode: 403,
        body: { code: "IMPERSONATION_BLOCKED", message: BLOCKED_MESSAGE },
      });
      expect(await targetProfile()).toEqual({
        name: "target",
        image: null,
        email: "target@a.example",
      });
    },
  );
});

describe("POST /update-user while impersonating", () => {
  it.each([[{ name: "Renamed" }], [{ email: "x@example.com" }]])(
    "with the body %j is refused with 403 ACCOUNT_PAGE_ONLY, before the impersonation rule",
    async (body) => {
      const cookie = await impersonatedSessionCookie(
        world.target.id,
        world.superadmin.id,
      );

      const response = await call("POST", "/update-user", cookie, body);

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        code: "ACCOUNT_PAGE_ONLY",
        message: "This change is only available on the account page",
      });
      expect(await targetProfile()).toEqual({
        name: "target",
        image: null,
        email: "target@a.example",
      });
    },
  );
});

describe("a server-side auth.api.updateUser in the user's own session", () => {
  it.each([
    [{ name: "Renamed", locale: "pl" }],
    [{ name: "Renamed", data: { phone: "+48500100200" } }],
    [{ name: "Renamed", favouriteColour: "teal" }],
  ])("with the body %j is not refused by the block", async (body) => {
    const cookie = await ownSessionCookie(world.target.id);

    expect(await updateUserOnServer(cookie, body)).toEqual({ status: true });
    expect(await targetProfile()).toEqual({
      name: "Renamed",
      image: null,
      email: "target@a.example",
    });
  });
});

describe("/admin/* while impersonating", () => {
  it("the block comes before the start rule: a second start inside the start scope is IMPERSONATION_BLOCKED", async () => {
    const cookie = await impersonatedSessionCookie(
      world.targetAdmin.id,
      world.superadmin.id,
    );

    const response = await withImpersonationStart("TICKET-2", () =>
      call("POST", "/admin/impersonate-user", cookie, {
        userId: world.target.id,
      }),
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "IMPERSONATION_BLOCKED",
      message: BLOCKED_MESSAGE,
    });
    expect(
      await prisma.session.count({ where: { userId: world.target.id } }),
    ).toBe(0);
  });

  it("a second start outside the start scope is IMPERSONATION_BLOCKED, not the panel-only refusal", async () => {
    const cookie = await impersonatedSessionCookie(
      world.targetAdmin.id,
      world.superadmin.id,
    );

    const response = await call("POST", "/admin/impersonate-user", cookie, {
      userId: world.target.id,
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "IMPERSONATION_BLOCKED",
    });
  });

  it("stop-impersonating works from the impersonated session and ends it", async () => {
    const started = await withImpersonationStart("TICKET-3", async () => {
      const superadminCookie = await ownSessionCookie(world.superadmin.id);
      return call("POST", "/admin/impersonate-user", superadminCookie, {
        userId: world.target.id,
      });
    });
    expect(started.status).toBe(200);
    const live = new Map<string, string>();
    for (const setCookie of started.headers.getSetCookie()) {
      const [pair = ""] = setCookie.split(";");
      const separator = pair.indexOf("=");
      const value = pair.slice(separator + 1);
      if (value === "") {
        live.delete(pair.slice(0, separator));
      } else {
        live.set(pair.slice(0, separator), value);
      }
    }
    const impersonatedCookie = [...live]
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");

    const stopped = await call(
      "POST",
      "/admin/stop-impersonating",
      impersonatedCookie,
    );

    expect(stopped.status).toBe(200);
    expect(await isBlockedResponse(stopped)).toBe(false);
  });
});

describe("a stale cookie cache", () => {
  it("is not trusted: the cache says not impersonating, the row says impersonated", async () => {
    const token = "token-stale-cache";
    await prisma.session.create({
      data: {
        userId: world.target.id,
        token,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        activeOrganizationId: world.organizationId,
      },
    });
    const tokenCookie = await cookieFor(token);
    const warm = await call("GET", "/get-session", tokenCookie);
    const dataCookie = warm.headers
      .getSetCookie()
      .map((entry) => entry.split(";")[0] ?? "")
      .find((entry) => entry.startsWith("better-auth.session_data="));
    expect(dataCookie).toBeDefined();
    await prisma.session.update({
      where: { token },
      data: { impersonatedBy: world.superadmin.id },
    });

    const response = await call(
      "POST",
      "/change-password",
      `${tokenCookie}; ${dataCookie}`,
      { currentPassword: "a", newPassword: "b" },
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "IMPERSONATION_BLOCKED",
    });
  });
});
