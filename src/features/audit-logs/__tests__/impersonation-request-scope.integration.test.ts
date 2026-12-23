import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { serializeSignedCookie } from "better-call";

const { headerStore, registry } = vi.hoisted(() => {
  process.env.IMPERSONATION_NOTIFY = "true";
  return {
    headerStore: {
      current: undefined as
        import("node:async_hooks").AsyncLocalStorage<Headers> | undefined,
    },
    registry: {
      auditSinks: [] as unknown[],
      moduleSubscribers: [] as unknown[],
    },
  };
});

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  headerStore.current = new AsyncLocalStorage<Headers>();
  const { queuedProbeRegistry } =
    await import("@/shared/lib/events/__tests__/queued-probe-registry");
  const probe = queuedProbeRegistry({
    module: "users",
    declared: {},
    subscribedTo: ["users.impersonation-started"],
    subjectField: "targetUserId",
  });
  registry.moduleSubscribers.push(...probe.moduleSubscribers);
  return {
    ...probe,
    ...(await import("@/test/message-registry")).messageRegistry(),
    auditSinks: registry.auditSinks,
    moduleSubscribers: registry.moduleSubscribers,
  };
});
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => headerStore.current?.getStore() ?? new Headers()),
  cookies: vi.fn(async () => ({ set: vi.fn(), get: vi.fn(), delete: vi.fn() })),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getLocale: vi.fn(async () => "en"),
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import "@/shared/lib/audit";
import { startImpersonationCommand } from "@/features/users/services/commands/start-impersonation-command";
import { subscribers as usersSubscribers } from "@/features/users/subscribers";
import {
  clearOutbox,
  jobsInstalled,
  outboxRows,
} from "@/shared/lib/events/__tests__/queued-probe-registry";
import { recordImpersonation } from "@/shared/lib/auth/impersonation-emit";
import { prisma } from "@/shared/lib/prisma";
import {
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { captureLogs, type LogCapture } from "@/test/logs";
import { auditSink } from "../audit-sink";
import { subscribers as auditSubscribers } from "../subscribers";

const careless = { runs: false };

registry.auditSinks.push(auditSink);
registry.moduleSubscribers.push(
  { module: "audit-logs", value: auditSubscribers },
  { module: "users", value: usersSubscribers },
  {
    module: "project",
    value: {
      "users.impersonation-started": {
        id: "project.careless",
        run: async () => {
          if (careless.runs) {
            await prisma.auditLog.findMany({});
          }
        },
      },
    },
  },
);

type Ids = { id: string };

let world: {
  superadmin: Ids;
  target: Ids;
  orgA: Ids;
  orgB: Ids;
  headers: Headers;
};
let logs: LogCapture;

async function headersFor(userId: string, organizationId: string) {
  const { id } = await createSession({
    userId,
    activeOrganizationId: organizationId,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

function asSuperadmin<T>(run: () => Promise<T>): Promise<T> {
  const store = headerStore.current;
  if (store === undefined) {
    throw new Error("header store missing");
  }
  return store.run(world.headers, run);
}

function start() {
  return startImpersonationCommand(
    { userId: world.target.id, reason: "TICKET-42" },
    { serviceModeConfirmed: true, organizationId: world.orgB.id },
  );
}

function startInB() {
  return asSuperadmin(() =>
    runInRequestOrganization({ organizationId: world.orgB.id }, start),
  );
}

function auditRows() {
  return withoutTenantScope("test: audit rows of every organization", () =>
    prisma.auditLog.findMany({
      select: {
        organizationId: true,
        userId: true,
        action: true,
        entityId: true,
        serviceMode: true,
      },
    }),
  );
}

function errorLines() {
  return logs.records
    .filter(({ level }) => level === "error")
    .map(({ message, attributes }) => ({ message, attributes }));
}

beforeEach(async () => {
  careless.runs = false;
  mailCapture.clear();
  if (jobsInstalled) {
    await clearOutbox();
  }
  await resetDatabase();
  const superadmin = await createUser({
    email: "service@gatojs.example",
    role: "superadmin",
  });
  const target = await createUser({ email: "target@a.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: target.id, role: "member" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: superadmin.id, role: "owner" }],
  });
  world = {
    superadmin,
    target,
    orgA,
    orgB,
    headers: await headersFor(superadmin.id, orgB.id),
  };
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

afterAll(async () => {
  mailCapture.restore();
  if (jobsInstalled) {
    await clearOutbox();
  }
  await prisma.$disconnect();
});

describe.skipIf(!jobsInstalled)(
  "a superadmin of B who starts impersonating a member of A inside the request scope of B",
  () => {
    const startRow = () => ({
      organizationId: world.orgA.id,
      userId: world.superadmin.id,
      action: "impersonation.started",
      entityId: world.target.id,
      serviceMode: true,
    });

    it("leaves one audit row and one queued job, both of A, and no error in the log", async () => {
      const result = await startInB();

      expect(result).toEqual({
        success: true,
        data: { userId: world.target.id },
      });
      expect(await auditRows()).toEqual([startRow()]);
      expect(await outboxRows()).toEqual([
        {
          organizationId: world.orgA.id,
          payload: { subject: world.target.id },
          transaction: expect.stringMatching(/^[0-9]+$/),
        },
      ]);
      expect(errorLines()).toEqual([]);
    });

    it("leaves the same rows when nothing around the command opened a scope", async () => {
      const result = await asSuperadmin(start);

      expect(result).toEqual({
        success: true,
        data: { userId: world.target.id },
      });
      expect(await auditRows()).toEqual([startRow()]);
      expect(await outboxRows()).toEqual([
        {
          organizationId: world.orgA.id,
          payload: { subject: world.target.id },
          transaction: expect.stringMatching(/^[0-9]+$/),
        },
      ]);
      expect(errorLines()).toEqual([]);
    });

    it("leaves one audit row of A, and no error in the log, when it stops", async () => {
      await runInRequestOrganization({ organizationId: world.orgB.id }, () =>
        recordImpersonation("stopped", {
          id: "00000000-0000-4000-8000-000000000001",
          userId: world.target.id,
          impersonatedBy: world.superadmin.id,
          activeOrganizationId: world.orgA.id,
          createdAt: new Date("2026-12-22T10:00:00.000Z"),
          expiresAt: new Date("2026-12-22T11:00:00.000Z"),
        }),
      );

      expect(await auditRows()).toEqual([
        {
          organizationId: world.orgA.id,
          userId: world.superadmin.id,
          action: "impersonation.stopped",
          entityId: world.target.id,
          serviceMode: true,
        },
      ]);
      expect(errorLines()).toEqual([]);
    });

    it("sends the target one notice that names A", async () => {
      await startInB();

      expect(mailCapture.sent).toHaveLength(1);
      expect(mailCapture.sent[0]).toMatchObject({ to: "target@a.example" });
      expect(JSON.stringify(mailCapture.sent[0])).toContain("Org A");
      expect(JSON.stringify(mailCapture.sent[0])).not.toContain("Org B");
    });

    it("keeps the guard on for a subscriber that reads audit rows without a filter", async () => {
      careless.runs = true;

      const result = await startInB();

      expect(result.success).toBe(true);
      const errors = errorLines();
      expect(errors).toHaveLength(1);
      expect(errors[0]?.message).toBe("Event subscriber failed");
      expect(errors[0]?.attributes).toMatchObject({
        subscriber: "project.careless",
        "error.type": "TenantScopeError",
        "error.message":
          "Query AuditLog.findMany has no organizationId filter. Add an organization filter or use withoutTenantScope(reason, …).",
      });
      expect(await auditRows()).toEqual([startRow()]);
    });
  },
);
