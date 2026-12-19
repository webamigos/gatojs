import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";
import { APIError } from "better-auth/api";

vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  gatoConfig: {},
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));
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

const PANEL_ONLY_BODY = {
  code: "ADMIN_PANEL_ONLY",
  message: "This action is only available in the users panel",
};
const NO_IMPERSONATION_BODY = {
  code: "IMPERSONATION_FORBIDDEN",
  message: "You cannot impersonate this user",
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

function cookieHeaderFrom(response: Response): Headers {
  const live = new Map<string, string>();
  for (const setCookie of response.headers.getSetCookie()) {
    const [pair = ""] = setCookie.split(";");
    const separator = pair.indexOf("=");
    const name = pair.slice(0, separator);
    const value = pair.slice(separator + 1);
    if (value === "") {
      live.delete(name);
    } else {
      live.set(name, value);
    }
  }
  const header = [...live].map(([name, value]) => `${name}=${value}`);
  return new Headers({ cookie: header.join("; ") });
}

async function targetSessionRows() {
  return prisma.session.findMany({
    where: { userId: world.target.id },
    select: { impersonatedBy: true, impersonationReason: true },
  });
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

describe("POST /admin/impersonate-user on the real auth", () => {
  it("a direct POST of a superadmin with no scope is 403 with the panel-only message and creates no session", async () => {
    const response = await post(
      "/admin/impersonate-user",
      world.superadminHeaders,
      {
        userId: world.target.id,
      },
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      ...PANEL_ONLY_BODY,
    });
    expect(await targetSessionRows()).toEqual([]);
  });

  it("auth.api.impersonateUser with headers and no scope is forbidden and creates no session", async () => {
    const error = await rejection(
      auth.api.impersonateUser({
        headers: world.superadminHeaders,
        body: { userId: world.target.id },
      }),
    );

    expect(error).toMatchObject({
      status: "FORBIDDEN",
      statusCode: 403,
      body: PANEL_ONLY_BODY,
    });
    expect(await targetSessionRows()).toEqual([]);
  });

  it("a direct POST of an admin with no scope gets the panel-only message too", async () => {
    const response = await post("/admin/impersonate-user", world.adminHeaders, {
      userId: world.target.id,
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      ...PANEL_ONLY_BODY,
    });
    expect(await targetSessionRows()).toEqual([]);
  });

  it("inside withImpersonationStart the superadmin call passes and the session row carries the reason and the actor", async () => {
    await withImpersonationStart("TICKET-42", () =>
      auth.api.impersonateUser({
        headers: world.superadminHeaders,
        body: { userId: world.target.id },
      }),
    );

    expect(await targetSessionRows()).toEqual([
      { impersonatedBy: world.superadmin.id, impersonationReason: "TICKET-42" },
    ]);
  });

  it("inside withImpersonationStart a POST through the auth handler passes with 200", async () => {
    const response = await withImpersonationStart("TICKET-43", () =>
      post("/admin/impersonate-user", world.superadminHeaders, {
        userId: world.target.id,
      }),
    );

    expect(response.status).toBe(200);
    expect(await targetSessionRows()).toEqual([
      { impersonatedBy: world.superadmin.id, impersonationReason: "TICKET-43" },
    ]);
  });

  it("inside the scope an admin without ADMIN_IMPERSONATION still gets the impersonation rule message and creates no session", async () => {
    const error = await rejection(
      withImpersonationStart("TICKET-44", () =>
        auth.api.impersonateUser({
          headers: world.adminHeaders,
          body: { userId: world.target.id },
        }),
      ),
    );

    expect(error).toMatchObject({
      status: "FORBIDDEN",
      statusCode: 403,
      body: NO_IMPERSONATION_BODY,
    });
    expect(await targetSessionRows()).toEqual([]);
  });

  it("inside the scope a superadmin still cannot impersonate another superadmin", async () => {
    const other = await createUser({
      email: "serwis2@webamigos.example",
      role: "superadmin",
    });

    const error = await rejection(
      withImpersonationStart("TICKET-45", () =>
        auth.api.impersonateUser({
          headers: world.superadminHeaders,
          body: { userId: other.id },
        }),
      ),
    );

    expect(error).toMatchObject({ status: "FORBIDDEN", statusCode: 403 });
    expect(await prisma.session.count({ where: { userId: other.id } })).toBe(0);
  });

  it("the scope is closed again after the call, so a later direct call is refused", async () => {
    await withImpersonationStart("TICKET-46", () =>
      auth.api.impersonateUser({
        headers: world.superadminHeaders,
        body: { userId: world.target.id },
      }),
    );

    const error = await rejection(
      auth.api.impersonateUser({
        headers: world.superadminHeaders,
        body: { userId: world.target.id },
      }),
    );

    expect(error).toMatchObject({
      status: "FORBIDDEN",
      body: PANEL_ONLY_BODY,
    });
    expect(await targetSessionRows()).toHaveLength(1);
  });

  it("/admin/stop-impersonating is reachable without any scope", async () => {
    const started = await withImpersonationStart("TICKET-47", () =>
      post("/admin/impersonate-user", world.superadminHeaders, {
        userId: world.target.id,
      }),
    );
    expect(started.status).toBe(200);

    const stopped = await post(
      "/admin/stop-impersonating",
      cookieHeaderFrom(started),
      {},
    );

    expect(stopped.status).toBe(200);
  });

  it("a start leaves the actor's own session without an impersonation reason", async () => {
    await withImpersonationStart("TICKET-48", () =>
      auth.api.impersonateUser({
        headers: world.superadminHeaders,
        body: { userId: world.target.id },
      }),
    );

    const rows = await prisma.session.findMany({
      where: { userId: world.superadmin.id },
      select: { impersonatedBy: true, impersonationReason: true },
    });
    expect(rows).toEqual([{ impersonatedBy: null, impersonationReason: null }]);
  });
});

async function get(path: string, headers: Headers) {
  return auth.handler(
    new Request(`http://localhost:3000/api/auth${path}`, {
      method: "GET",
      headers,
    }),
  );
}

function setCookieValue(response: Response, name: string): string {
  const matching = response.headers
    .getSetCookie()
    .filter((setCookie) => setCookie.startsWith(`${name}=`))
    .map((setCookie) => setCookie.slice(name.length + 1).split(";")[0] ?? "");
  return decodeURIComponent(matching.at(-1) ?? "");
}

describe("the impersonation reason stays server-side", () => {
  async function startAndTargetHeaders() {
    const started = await withImpersonationStart("TICKET-SECRET", () =>
      post("/admin/impersonate-user", world.superadminHeaders, {
        userId: world.target.id,
      }),
    );
    const org = await prisma.organization.findFirstOrThrow({
      select: { id: true },
    });
    const targetOwnHeaders = await headersFor(world.target.id, org.id);
    return { started, targetOwnHeaders };
  }

  it("the target's own session listing carries no impersonationReason on any session", async () => {
    const { started, targetOwnHeaders } = await startAndTargetHeaders();
    expect(started.status).toBe(200);

    const response = await get("/list-sessions", targetOwnHeaders);

    expect(response.status).toBe(200);
    const sessions = (await response.json()) as Record<string, unknown>[];
    expect(sessions.length).toBeGreaterThan(0);
    expect(JSON.stringify(sessions)).not.toContain("TICKET-SECRET");
    for (const session of sessions) {
      expect(session).not.toHaveProperty("impersonationReason");
    }
  });

  it("the impersonation session's own get-session response carries no impersonationReason", async () => {
    const { started } = await startAndTargetHeaders();

    const response = await get("/get-session", cookieHeaderFrom(started));

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      session: Record<string, unknown>;
    };
    expect(body.session.impersonatedBy).toBe(world.superadmin.id);
    expect(body.session).not.toHaveProperty("impersonationReason");
  });

  it("the start response body and the session_data cookie carry no impersonationReason", async () => {
    const { started } = await startAndTargetHeaders();

    const body = (await started.clone().json()) as {
      session: Record<string, unknown>;
      user: Record<string, unknown>;
    };
    expect(JSON.stringify(body)).not.toContain("impersonationReason");
    expect(body.user.id).toBe(world.target.id);
    expect(body.session.impersonatedBy).toBe(world.superadmin.id);
    const sessionData = setCookieValue(started, "better-auth.session_data");
    expect(sessionData).not.toBe("");
    expect(
      Buffer.from(sessionData, "base64url").toString("utf8"),
    ).not.toContain("impersonationReason");
    expect(JSON.stringify(started.headers.getSetCookie())).not.toContain(
      "TICKET-SECRET",
    );
  });

  it("the reason is still stored on the database row", async () => {
    await startAndTargetHeaders();

    expect(await targetSessionRows()).toContainEqual({
      impersonatedBy: world.superadmin.id,
      impersonationReason: "TICKET-SECRET",
    });
  });
});

describe("a start from an already impersonated session is refused by the hook", () => {
  it("inside the scope, a superadmin session carrying impersonatedBy gets 403 and creates no session", async () => {
    const org = await prisma.organization.findFirstOrThrow({
      select: { id: true },
    });
    const forged = await prisma.session.create({
      data: {
        userId: world.superadmin.id,
        token: "token-forged-impersonated-superadmin",
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        activeOrganizationId: org.id,
        impersonatedBy: world.admin.id,
      },
      select: { token: true },
    });
    const cookie = await serializeSignedCookie(
      "better-auth.session_token",
      forged.token,
      process.env.BETTER_AUTH_SECRET ?? "",
    );
    const headers = new Headers({ cookie: cookie.split(";")[0] ?? "" });

    const error = await rejection(
      withImpersonationStart("TICKET-1", () =>
        auth.api.impersonateUser({
          headers,
          body: { userId: world.target.id },
        }),
      ),
    );

    expect(error).toMatchObject({ status: "FORBIDDEN", statusCode: 403 });
    expect(await targetSessionRows()).toEqual([]);
  });
});

describe("impersonateUser with an unknown user inside the scope", () => {
  it("rejects with an APIError 403 from the before hook, not a TypeError", async () => {
    const error = await rejection(
      withImpersonationStart("TICKET-1", () =>
        auth.api.impersonateUser({
          headers: world.superadminHeaders,
          body: { userId: testId("no-such-user") },
        }),
      ),
    );

    expect(error).not.toBeInstanceOf(TypeError);
    expect(error).toBeInstanceOf(APIError);
    expect(error).toMatchObject({
      statusCode: 403,
      body: NO_IMPERSONATION_BODY,
    });
  });
});
