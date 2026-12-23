import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { z } from "zod";

const { currentSession, guard } = vi.hoisted(() => ({
  guard: { security: { requestTenantGuard: "" } },
  currentSession: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string };
    },
  },
}));

vi.mock("@/gato.config", () => ({
  default: Object.assign(guard, { security: { requestTenantGuard: "error" } }),
}));
vi.mock("@/modules.data.generated", async (importOriginal) => ({
  modules: [
    ...(await importOriginal<typeof import("@/modules.data.generated")>())
      .modules,
    {
      key: "probe",
      nav: [],
      routePrefixes: [],
      commands: ["probe.count-all", "probe.switch", "probe.read-active"],
    },
  ],
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: async () => currentSession.value } },
}));

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { currentRequestOrganization } from "@/shared/lib/tenant-scope/request-organization";
import type { OperationResult } from "@/shared/types/common";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { captureLogs, type LogCapture } from "@/test/logs";

let orgA: { id: string };
let orgB: { id: string };
let logs: LogCapture;
let scopeAfterInner: string | undefined;

const countAll = defineCommand({
  key: "probe.count-all",
  module: "probe",
  access: "member",
  input: z.object({}),
  failureMessage: "Count failed",
  run: async (): Promise<OperationResult<number>> => ({
    success: true,
    data: await prisma.auditLog.count(),
  }),
});

const readActive = defineCommand({
  key: "probe.read-active",
  module: "probe",
  access: "member",
  input: z.object({}),
  failureMessage: "Read failed",
  run: async (
    _input,
    { organizationId },
  ): Promise<OperationResult<unknown>> => ({
    success: true,
    data: await prisma.auditLog.findMany({
      where: { organizationId },
      select: { action: true },
    }),
  }),
});

const switchOrganization = defineCommand({
  key: "probe.switch",
  module: "probe",
  access: "member",
  input: z.object({}),
  failureMessage: "Switch failed",
  run: async (): Promise<OperationResult<unknown>> => {
    if (currentSession.value !== null) {
      currentSession.value.session.activeOrganizationId = orgB.id;
    }
    const result = await runCommand(readActive, {}, undefined);
    scopeAfterInner = currentRequestOrganization();
    return result;
  },
});

function commandLogs(level: "warn" | "error") {
  return logs.records
    .filter(
      ({ level: logged, attributes }) =>
        logged === level && attributes.command !== undefined,
    )
    .map(({ attributes }) => attributes);
}

function countInExit() {
  return withoutTenantScope("nightly report", () =>
    runCommand(countAll, {}, undefined),
  );
}

beforeEach(async () => {
  scopeAfterInner = undefined;
  await resetDatabase();
  const alice = await createUser({ email: "alice@both.example" });
  const members = [{ userId: alice.id, role: "owner" as const }];
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members,
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members,
  });
  await prisma.auditLog.createMany({
    data: [
      { organizationId: orgA.id, action: "probe.of-a", entityType: "probe" },
      { organizationId: orgB.id, action: "probe.of-b", entityType: "probe" },
    ],
  });
  const { id } = await createSession({
    userId: alice.id,
    activeOrganizationId: orgA.id,
  });
  currentSession.value = {
    user: { id: alice.id, role: "user" },
    session: { id, activeOrganizationId: orgA.id },
  };
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("commands of a project with the guard in warn", () => {
  beforeEach(() => {
    guard.security.requestTenantGuard = "warn";
  });

  it("a command inside an exit of its caller counts the rows of every organization", async () => {
    expect(await countInExit()).toEqual({ success: true, data: 2 });

    expect(commandLogs("warn")).toEqual([
      {
        code: "TENANT_GUARD_WARNING",
        command: "probe.count-all",
        rule: "command-inside-exit",
      },
    ]);
  });

  it("a command called after a switch to B reads B, and the scope of A holds after it", async () => {
    expect(await runCommand(switchOrganization, {}, undefined)).toEqual({
      success: true,
      data: [{ action: "probe.of-b" }],
    });

    expect(scopeAfterInner).toBe(orgA.id);
    expect(commandLogs("warn")).toEqual([
      {
        code: "TENANT_GUARD_WARNING",
        command: "probe.read-active",
        rule: "command-switches-organization",
      },
    ]);
  });
});

describe("commands of a project with the guard in error", () => {
  beforeEach(() => {
    guard.security.requestTenantGuard = "error";
  });

  it("a command inside an exit of its caller is refused a query without a filter", async () => {
    expect(await countInExit()).toEqual({
      success: false,
      error: "Count failed",
    });

    expect(commandLogs("error")).toEqual([
      expect.objectContaining({
        command: "probe.count-all",
        step: "run",
        "err.type": "TenantScopeError",
        "err.message":
          "Query AuditLog.count has no organizationId filter. Add an organization filter or use withoutTenantScope(reason, …).",
      }),
    ]);
  });

  it("a command called after a switch to B is refused while it reads its session", async () => {
    expect(await runCommand(switchOrganization, {}, undefined)).toEqual({
      success: false,
      error: "Read failed",
    });

    expect(scopeAfterInner).toBe(orgA.id);
    expect(commandLogs("error")).toEqual([
      expect.objectContaining({
        command: "probe.read-active",
        step: "session",
        "err.type": "TenantScopeError",
      }),
    ]);
  });
});
