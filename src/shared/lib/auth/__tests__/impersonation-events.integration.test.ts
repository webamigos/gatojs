import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";
import type { DomainEvent } from "@/shared/lib/events";

const { received, envOverrides } = vi.hoisted(() => ({
  received: [] as DomainEvent[],
  envOverrides: { ADMIN_IMPERSONATION: true } as Record<string, unknown>,
}));

vi.mock("@/server-registry.generated", async () => {
  const realEnv = (await import("@gatojs/env")).createEnv([]);
  const record = (event: DomainEvent) => {
    received.push(event);
  };
  return {
    signupFieldDefinitions: [],
    signupHandlers: [],
    gatoConfig: {},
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
    moduleCommandHooks: [],
    moduleEvents: [],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "users.impersonation-started": {
            id: "probe.impersonation-started",
            run: record,
          },
          "users.impersonation-stopped": {
            id: "probe.impersonation-stopped",
            run: record,
          },
        },
      },
    ],
  };
});
vi.mock("@/shared/lib/mailer", () => ({
  sendOrganizationInvitationEmail: vi.fn(async () => undefined),
  sendPasswordResetEmail: vi.fn(async () => undefined),
}));

import { auth } from "@/shared/lib/auth";
import { withImpersonationStart } from "@/shared/lib/auth/impersonation-start-scope";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { testId } from "@/test/ids";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

type Ids = { id: string };

let world: {
  superadmin: Ids;
  otherSuperadmin: Ids;
  admin: Ids;
  target: Ids;
  targetB: Ids;
  orgA: Ids;
  orgB: Ids;
  superadminHeaders: Headers;
  adminHeaders: Headers;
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

async function startAs(
  headers: Headers,
  targetId: string,
  reason = "TICKET-42",
) {
  return withImpersonationStart(reason, () =>
    post("/admin/impersonate-user", headers, { userId: targetId }),
  );
}

async function impersonationSessionOf(userId: string) {
  return prisma.session.findFirstOrThrow({
    where: { userId, impersonatedBy: { not: null } },
    select: { id: true, expiresAt: true, createdAt: true },
  });
}

function infoLines(spy: { mock: { calls: unknown[][] } }, message: string) {
  return spy.mock.calls.filter((call) => call[0] === message);
}

beforeEach(async () => {
  received.length = 0;
  vi.restoreAllMocks();
  await resetDatabase();
  const superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  const otherSuperadmin = await createUser({
    email: "serwis2@webamigos.example",
    role: "superadmin",
  });
  const admin = await createUser({ email: "admin@a.example", role: "admin" });
  const target = await createUser({ email: "target@a.example" });
  const targetB = await createUser({ email: "target@b.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: admin.id, role: "owner" },
      { userId: target.id, role: "member" },
    ],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: targetB.id, role: "member" }],
  });
  world = {
    superadmin,
    otherSuperadmin,
    admin,
    target,
    targetB,
    orgA,
    orgB,
    superadminHeaders: await headersFor(superadmin.id, orgB.id),
    adminHeaders: await headersFor(admin.id, orgA.id),
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("impersonation start on the real auth, audit-logs disabled", () => {
  it("emits exactly one users.impersonation-started in the target's organization with the superadmin as actor in service mode", async () => {
    const response = await startAs(world.superadminHeaders, world.target.id);

    expect(response.status).toBe(200);
    const session = await impersonationSessionOf(world.target.id);
    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.impersonation-started",
        scope: "organization",
        organizationId: world.orgA.id,
        actorUserId: world.superadmin.id,
        serviceMode: true,
        impersonatedBy: null,
        payload: {
          targetUserId: world.target.id,
          reason: "TICKET-42",
          sessionId: session.id,
          expiresAt: session.expiresAt.toISOString(),
        },
      },
    ]);
  });

  it("an admin who is a member of the organization starts without service mode", async () => {
    const response = await startAs(world.adminHeaders, world.target.id);

    expect(response.status).toBe(200);
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      name: "users.impersonation-started",
      organizationId: world.orgA.id,
      actorUserId: world.admin.id,
      serviceMode: false,
    });
  });

  it("the [AUTH] impersonation started line does not carry the reason", async () => {
    const info = vi.spyOn(logger, "info");

    await startAs(world.superadminHeaders, world.target.id);

    const lines = infoLines(info, "[AUTH] impersonation started");
    expect(lines).toHaveLength(1);
    expect(lines[0]?.[1]).toEqual({
      actorUserId: world.superadmin.id,
      targetUserId: world.target.id,
      organizationId: world.orgA.id,
    });
    expect(JSON.stringify(info.mock.calls)).not.toContain("TICKET-42");
  });

  it("later requests of the impersonation session do not emit again", async () => {
    const response = await startAs(world.superadminHeaders, world.target.id);
    const targetHeaders = cookieHeaderFrom(response);

    await auth.api.getSession({ headers: targetHeaders });
    await auth.api.getSession({ headers: targetHeaders });

    expect(received).toHaveLength(1);
  });

  it("a start in organization B is filed only in organization B", async () => {
    await startAs(world.superadminHeaders, world.targetB.id, "TICKET-B");

    expect(received.map((event) => event.organizationId)).toEqual([
      world.orgB.id,
    ]);
    expect(
      received.filter((event) => event.organizationId === world.orgA.id),
    ).toEqual([]);
  });

  it("a direct start without the scope is refused and emits nothing", async () => {
    const info = vi.spyOn(logger, "info");

    const response = await post(
      "/admin/impersonate-user",
      world.superadminHeaders,
      { userId: world.target.id },
    );

    expect(response.status).toBe(403);
    expect(received).toEqual([]);
    expect(infoLines(info, "[AUTH] impersonation started")).toHaveLength(0);
    expect(
      await prisma.session.count({ where: { userId: world.target.id } }),
    ).toBe(0);
  });

  it.each([
    ["another superadmin", () => world.otherSuperadmin.id],
    ["an unknown user", () => testId("u-does-not-exist")],
  ])(
    "a start refused for %s emits nothing and creates no session",
    async (_label, targetId) => {
      const response = await startAs(world.superadminHeaders, targetId());

      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(received).toEqual([]);
      expect(
        await prisma.session.count({
          where: { impersonatedBy: { not: null } },
        }),
      ).toBe(0);
    },
  );

  it("an ordinary sign-in session emits nothing", async () => {
    const context = await auth.$context;

    await context.internalAdapter.createSession(world.target.id);

    expect(received).toEqual([]);
  });
});

describe("impersonation stop on the real auth, audit-logs disabled", () => {
  async function startAndBackdate(seconds: number) {
    const response = await startAs(world.superadminHeaders, world.target.id);
    await prisma.session.updateMany({
      where: { userId: world.target.id, impersonatedBy: { not: null } },
      data: { createdAt: new Date(Date.now() - seconds * 1000) },
    });
    received.length = 0;
    return cookieHeaderFrom(response);
  }

  it("emits one users.impersonation-stopped with durationSeconds 120 for a session created 120 seconds earlier", async () => {
    const targetHeaders = await startAndBackdate(120);
    const session = await impersonationSessionOf(world.target.id);

    const stopped = await post("/admin/stop-impersonating", targetHeaders, {});

    expect(stopped.status).toBe(200);
    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.impersonation-stopped",
        scope: "organization",
        organizationId: world.orgA.id,
        actorUserId: world.superadmin.id,
        serviceMode: true,
        impersonatedBy: null,
        payload: {
          targetUserId: world.target.id,
          sessionId: session.id,
          durationSeconds: 120,
          endedBy: "actor",
        },
      },
    ]);
  });

  it("writes the [AUTH] impersonation stopped line with the duration", async () => {
    const targetHeaders = await startAndBackdate(120);
    const info = vi.spyOn(logger, "info");

    await post("/admin/stop-impersonating", targetHeaders, {});

    const lines = infoLines(info, "[AUTH] impersonation stopped");
    expect(lines).toHaveLength(1);
    expect(lines[0]?.[1]).toMatchObject({
      actorUserId: world.superadmin.id,
      targetUserId: world.target.id,
      organizationId: world.orgA.id,
      durationSeconds: 120,
    });
  });

  it("stopping with a normal session is better-auth's 400 and emits nothing", async () => {
    const response = await post(
      "/admin/stop-impersonating",
      world.superadminHeaders,
      {},
    );

    expect(response.status).toBe(400);
    expect(received).toEqual([]);
  });

  it("stopping twice emits one stopped event", async () => {
    const targetHeaders = await startAndBackdate(30);

    await post("/admin/stop-impersonating", targetHeaders, {});
    await post("/admin/stop-impersonating", targetHeaders, {});

    expect(
      received.filter((event) => event.name === "users.impersonation-stopped"),
    ).toHaveLength(1);
  });
});
