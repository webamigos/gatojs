import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { serializeSignedCookie } from "better-call";

const { headerStore, envOverrides, registry } = vi.hoisted(() => ({
  headerStore: {
    current: undefined as
      import("node:async_hooks").AsyncLocalStorage<Headers> | undefined,
  },
  envOverrides: { ADMIN_IMPERSONATION: true } as Record<string, unknown>,
  registry: {
    auditSinks: [] as unknown[],
    moduleSubscribers: [] as unknown[],
  },
}));

vi.mock("@/server-registry.generated", async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  headerStore.current = new AsyncLocalStorage<Headers>();
  const realEnv = (await import("@gatojs/env")).createEnv([]);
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
    auditSinks: registry.auditSinks,
    moduleCommandHooks: [],
    moduleEvents: [],
    moduleSubscribers: registry.moduleSubscribers,
  };
});
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => headerStore.current?.getStore() ?? new Headers()),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/mailer", () => ({
  sendOrganizationInvitationEmail: vi.fn(async () => undefined),
  sendPasswordResetEmail: vi.fn(async () => undefined),
}));

import { auth } from "@/shared/lib/auth";
import { withImpersonationStart } from "@/shared/lib/auth/impersonation-start-scope";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { auditActor, trackAudit } from "@/shared/lib/audit";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { auditSink } from "../audit-sink";
import { subscribers } from "../subscribers";
import { listAuditLogsQuery } from "../services/queries/audit-log-queries";
import { getEntityAuditTrailQuery } from "../services/queries/audit-trail-query";

type Ids = { id: string };

let world: {
  superadmin: Ids;
  admin: Ids;
  ownerB: Ids;
  target: Ids;
  targetB: Ids;
  orgA: Ids;
  orgB: Ids;
  superadminHeaders: Headers;
  adminHeaders: Headers;
  ownerBHeaders: Headers;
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

function as<T>(headers: Headers, work: () => Promise<T>): Promise<T> {
  const store = headerStore.current;
  if (store === undefined) {
    throw new Error("header store missing");
  }
  return store.run(headers, work);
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

async function rowsIn(organizationId: string) {
  return prisma.auditLog.findMany({
    where: { organizationId },
    orderBy: { createdAt: "asc" },
    select: {
      userId: true,
      action: true,
      entityType: true,
      entityId: true,
      newData: true,
      serviceMode: true,
      impersonatedBy: true,
    },
  });
}

beforeAll(() => {
  registry.auditSinks.push(auditSink);
  registry.moduleSubscribers.push({ module: "audit-logs", value: subscribers });
});

beforeEach(async () => {
  await resetDatabase();
  const superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  const admin = await createUser({ email: "admin@a.example", role: "admin" });
  const ownerB = await createUser({ email: "owner@b.example", role: "admin" });
  const target = await createUser({ email: "target@a.example" });
  const targetB = await createUser({ email: "targetb@b.example" });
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
    members: [
      { userId: ownerB.id, role: "owner" },
      { userId: targetB.id, role: "member" },
    ],
  });
  world = {
    superadmin,
    admin,
    ownerB,
    target,
    targetB,
    orgA,
    orgB,
    superadminHeaders: await headersFor(superadmin.id, orgB.id),
    adminHeaders: await headersFor(admin.id, orgA.id),
    ownerBHeaders: await headersFor(ownerB.id, orgB.id),
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("impersonation start and stop audit rows on a real database", () => {
  it("a start files one impersonation.started row in the target's organization naming the superadmin as the user", async () => {
    const response = await startAs(world.superadminHeaders, world.target.id);

    expect(response.status).toBe(200);
    const session = await prisma.session.findFirstOrThrow({
      where: { userId: world.target.id, impersonatedBy: { not: null } },
      select: { expiresAt: true },
    });
    expect(await rowsIn(world.orgA.id)).toEqual([
      {
        userId: world.superadmin.id,
        action: "impersonation.started",
        entityType: "user",
        entityId: world.target.id,
        newData: {
          targetUserId: world.target.id,
          reason: "TICKET-42",
          expiresAt: session.expiresAt.toISOString(),
        },
        serviceMode: true,
        impersonatedBy: null,
      },
    ]);
  });

  it("a start in organization A leaves organization B without any row", async () => {
    await startAs(world.superadminHeaders, world.target.id);

    expect(await rowsIn(world.orgB.id)).toEqual([]);
    expect(await rowsIn(world.orgA.id)).toHaveLength(1);
  });

  it("a start in organization B files its row only in organization B", async () => {
    await startAs(world.superadminHeaders, world.targetB.id, "TICKET-B");

    expect(await rowsIn(world.orgA.id)).toEqual([]);
    expect((await rowsIn(world.orgB.id)).map((row) => row.entityId)).toEqual([
      world.targetB.id,
    ]);
  });

  it("a stop 120 seconds after the start files impersonation.stopped with the duration and no reason", async () => {
    const started = await startAs(world.superadminHeaders, world.target.id);
    await prisma.session.updateMany({
      where: { userId: world.target.id, impersonatedBy: { not: null } },
      data: { createdAt: new Date(Date.now() - 120 * 1000) },
    });

    const stopped = await post(
      "/admin/stop-impersonating",
      cookieHeaderFrom(started),
      {},
    );

    expect(stopped.status).toBe(200);
    const rows = await rowsIn(world.orgA.id);
    expect(rows.map((row) => row.action)).toEqual([
      "impersonation.started",
      "impersonation.stopped",
    ]);
    expect(rows[1]).toEqual({
      userId: world.superadmin.id,
      action: "impersonation.stopped",
      entityType: "user",
      entityId: world.target.id,
      newData: { targetUserId: world.target.id, durationSeconds: 120 },
      serviceMode: true,
      impersonatedBy: null,
    });
    expect(await rowsIn(world.orgB.id)).toEqual([]);
  });

  it("an admin who is a member of the organization files the row without service mode", async () => {
    await startAs(world.adminHeaders, world.target.id);

    const rows = await rowsIn(world.orgA.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: world.admin.id,
      action: "impersonation.started",
      serviceMode: false,
      impersonatedBy: null,
    });
  });

  it("a refused direct start and a refused start on a superadmin write no row", async () => {
    const otherSuperadmin = await createUser({
      email: "serwis2@webamigos.example",
      role: "superadmin",
    });

    const direct = await post(
      "/admin/impersonate-user",
      world.superadminHeaders,
      { userId: world.target.id },
    );
    const refused = await startAs(world.superadminHeaders, otherSuperadmin.id);

    expect(direct.status).toBe(403);
    expect(refused.status).toBe(403);
    expect(await rowsIn(world.orgA.id)).toEqual([]);
    expect(await rowsIn(world.orgB.id)).toEqual([]);
  });

  it("a failing audit sink does not break the start", async () => {
    registry.auditSinks.unshift(async () => {
      throw new Error("sink down");
    });
    try {
      const response = await startAs(world.superadminHeaders, world.target.id);

      expect(response.status).toBe(200);
      expect(
        await prisma.session.count({
          where: { userId: world.target.id, impersonatedBy: { not: null } },
        }),
      ).toBe(1);
    } finally {
      registry.auditSinks.shift();
    }
  });
});

describe("impersonation rows in the audit log view", () => {
  it("organization A's owner sees the start row with no impersonator and organization B's owner sees nothing", async () => {
    await startAs(world.superadminHeaders, world.target.id);

    const viewA = await as(world.adminHeaders, () => listAuditLogsQuery({}));
    const viewB = await as(world.ownerBHeaders, () => listAuditLogsQuery({}));

    expect(viewA.totalItems).toBe(1);
    expect(viewA.items[0]).toMatchObject({
      action: "impersonation.started",
      actor: { id: world.superadmin.id, name: "serwis" },
      impersonatedBy: null,
    });
    expect(viewB.items).toEqual([]);
    expect(viewB.totalItems).toBe(0);
  });

  it("a row written by the impersonated session names the target as actor and the superadmin as impersonatedBy", async () => {
    const started = await startAs(world.superadminHeaders, world.target.id);
    const targetHeaders = cookieHeaderFrom(started);

    await as(targetHeaders, async () => {
      const context = await getOrgContext();
      await trackAudit({
        ...auditActor(context),
        action: "member.invited",
        entityType: "invitation",
        entityId: "inv-1",
      });
    });

    const viewA = await as(world.adminHeaders, () => listAuditLogsQuery({}));
    const invited = viewA.items.find(
      (item) => item.action === "member.invited",
    );
    expect(invited).toMatchObject({
      actor: { id: world.target.id, name: "target" },
      impersonatedBy: { id: world.superadmin.id, name: "serwis" },
    });
    const startRow = viewA.items.find(
      (item) => item.action === "impersonation.started",
    );
    expect(startRow?.impersonatedBy).toBeNull();
    expect(
      (await as(world.ownerBHeaders, () => listAuditLogsQuery({}))).items,
    ).toEqual([]);
  });

  it("resolves impersonator names with one user lookup over only the page's impersonator ids", async () => {
    const started = await startAs(world.superadminHeaders, world.target.id);
    await as(cookieHeaderFrom(started), async () => {
      const context = await getOrgContext();
      await trackAudit({
        ...auditActor(context),
        action: "member.invited",
        entityType: "invitation",
        entityId: "inv-1",
      });
    });
    const findMany = vi.spyOn(prisma.user, "findMany");

    await as(world.adminHeaders, () => listAuditLogsQuery({}));

    const idLookups = findMany.mock.calls.filter((call) => {
      const where = (call[0] as { where?: { id?: { in?: string[] } } })?.where;
      return where?.id?.in !== undefined;
    });
    expect(idLookups).toHaveLength(1);
    expect(
      (idLookups[0]?.[0] as { where: { id: { in: string[] } } }).where.id.in,
    ).toEqual([world.superadmin.id]);
    findMany.mockRestore();
  });

  it("makes no user lookup for a page without impersonated rows", async () => {
    await startAs(world.superadminHeaders, world.target.id);
    const findMany = vi.spyOn(prisma.user, "findMany");

    const view = await as(world.adminHeaders, () => listAuditLogsQuery({}));

    expect(view.items.map((item) => item.impersonatedBy)).toEqual([null]);
    expect(findMany).not.toHaveBeenCalled();
    findMany.mockRestore();
  });
});

describe.each([["owner"], ["admin"]] as const)(
  "the impersonation reason when the target is an organization %s",
  (role) => {
    let privileged: Ids;
    let privilegedHeaders: Headers;
    let expiresAt: string;

    beforeEach(async () => {
      privileged = await createUser({ email: `${role}-target@a.example` });
      await prisma.member.create({
        data: {
          organizationId: world.orgA.id,
          userId: privileged.id,
          role,
        },
      });
      privilegedHeaders = await headersFor(privileged.id, world.orgA.id);
      await startAs(world.superadminHeaders, privileged.id, "SECRET-REASON");
      const session = await prisma.session.findFirstOrThrow({
        where: { userId: privileged.id, impersonatedBy: { not: null } },
        select: { expiresAt: true },
      });
      expiresAt = session.expiresAt.toISOString();
    });

    it("hides the reason from the target in the audit log list and keeps the other fields", async () => {
      const view = await as(privilegedHeaders, () => listAuditLogsQuery({}));

      expect(view.items).toHaveLength(1);
      expect(view.items[0]?.action).toBe("impersonation.started");
      expect(view.items[0]?.newData).toEqual({
        targetUserId: privileged.id,
        expiresAt,
      });
      expect(JSON.stringify(view)).not.toContain("SECRET-REASON");
    });

    it("hides the reason from the target in the entity audit trail and keeps the other fields", async () => {
      const trail = await as(privilegedHeaders, () =>
        getEntityAuditTrailQuery("user", privileged.id),
      );

      expect(trail).toHaveLength(1);
      expect(trail?.[0]?.newData).toEqual({
        targetUserId: privileged.id,
        expiresAt,
      });
      expect(JSON.stringify(trail)).not.toContain("SECRET-REASON");
    });

    it("shows the reason to another owner of the organization in the list and in the trail", async () => {
      const view = await as(world.adminHeaders, () => listAuditLogsQuery({}));
      const trail = await as(world.adminHeaders, () =>
        getEntityAuditTrailQuery("user", privileged.id),
      );

      expect(view.items[0]?.newData).toEqual({
        targetUserId: privileged.id,
        reason: "SECRET-REASON",
        expiresAt,
      });
      expect(trail?.[0]?.newData).toEqual({
        targetUserId: privileged.id,
        reason: "SECRET-REASON",
        expiresAt,
      });
    });

    it("keeps the reason on rows about other users when the target views the list", async () => {
      await startAs(world.superadminHeaders, world.target.id, "OTHER-REASON");

      const view = await as(privilegedHeaders, () => listAuditLogsQuery({}));

      const byEntity = Object.fromEntries(
        view.items.map((item) => [item.entityId, item.newData]),
      );
      expect(byEntity[world.target.id]).toEqual({
        targetUserId: world.target.id,
        reason: "OTHER-REASON",
        expiresAt: expect.any(String),
      });
      expect(byEntity[privileged.id]).toEqual({
        targetUserId: privileged.id,
        expiresAt,
      });
    });

    it("leaves organization B's owner with nothing in the list and in the trail", async () => {
      const view = await as(world.ownerBHeaders, () => listAuditLogsQuery({}));
      const trail = await as(world.ownerBHeaders, () =>
        getEntityAuditTrailQuery("user", privileged.id),
      );

      expect(view.items).toEqual([]);
      expect(trail).toEqual([]);
    });
  },
);
