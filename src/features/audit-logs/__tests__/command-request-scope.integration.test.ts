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

const { currentSession } = vi.hoisted(() => ({
  currentSession: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string };
    },
  },
}));

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/modules.data.generated", async (importOriginal) => ({
  modules: [
    ...(await importOriginal<typeof import("@/modules.data.generated")>())
      .modules,
    {
      key: "probe",
      nav: [],
      routePrefixes: [],
      commands: ["probe.outer", "probe.inner"],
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

import {
  defineCommand,
  type CommandContext,
} from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { captureLogs, type LogCapture } from "@/test/logs";

type Ids = { id: string };
type ProbeRun = (context: CommandContext) => Promise<OperationResult<unknown>>;

const PROBE_FAILED = { success: false, error: "Probe failed" };
const outerRun = vi.fn<ProbeRun>();
const innerRun = vi.fn<ProbeRun>();

const outer = defineCommand({
  key: "probe.outer",
  module: "probe",
  access: "member",
  input: z.object({}),
  failureMessage: "Probe failed",
  run: (_input, context): Promise<OperationResult<unknown>> =>
    outerRun(context),
});

const inner = defineCommand({
  key: "probe.inner",
  module: "probe",
  access: "member",
  input: z.object({}),
  failureMessage: "Inner probe failed",
  run: (_input, context): Promise<OperationResult<unknown>> =>
    innerRun(context),
});

let alice: Ids;
let superadmin: Ids;
let orgA: Ids;
let orgB: Ids;
let rowOfB: Ids;
let logs: LogCapture;

function auditRow(organizationId: string, action: string): Promise<Ids> {
  return prisma.auditLog.create({
    data: { organizationId, action, entityType: "probe", entityId: "p-1" },
    select: { id: true },
  });
}

async function actionsOf(
  organizationId: string,
): Promise<OperationResult<unknown>> {
  const rows = await prisma.auditLog.findMany({
    where: { organizationId },
    select: { action: true },
  });
  return { success: true, data: rows };
}

async function signInToA(user: Ids, role: string): Promise<void> {
  const { id } = await createSession({
    userId: user.id,
    activeOrganizationId: orgA.id,
  });
  currentSession.value = {
    user: { id: user.id, role },
    session: { id, activeOrganizationId: orgA.id },
  };
}

function runOuter(confirmation?: unknown) {
  return runCommand(outer, {}, confirmation);
}

function loggedErrors(): unknown[] {
  return logs.records
    .filter(({ level }) => level === "error")
    .map(({ attributes }) => attributes["err.message"]);
}

beforeEach(async () => {
  await resetDatabase();
  outerRun.mockReset();
  innerRun.mockReset();
  alice = await createUser({ email: "alice@a.example" });
  superadmin = await createUser({
    email: "service@gatojs.example",
    role: "superadmin",
  });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: alice.id, role: "owner" }],
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [],
  });
  await auditRow(orgA.id, "probe.of-a");
  rowOfB = await auditRow(orgB.id, "probe.of-b");
  await signInToA(alice, "user");
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a command of a member of A", () => {
  it("reads the rows of A", async () => {
    outerRun.mockImplementation(({ organizationId }) =>
      actionsOf(organizationId),
    );

    expect(await runOuter()).toEqual({
      success: true,
      data: [{ action: "probe.of-a" }],
    });
  });

  it("fails when it reads the rows of B, and the log says why", async () => {
    outerRun.mockImplementation(() => actionsOf(orgB.id));

    expect(await runOuter()).toEqual(PROBE_FAILED);
    expect(loggedErrors()).toEqual([
      "auditLog.findMany is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).",
    ]);
  });

  it("fails when it changes a row of B, and the row stays as it was", async () => {
    outerRun.mockImplementation(async () => {
      await prisma.auditLog.update({
        where: { id: rowOfB.id, organizationId: orgB.id },
        data: { action: "probe.changed" },
      });
      return { success: true };
    });

    expect(await runOuter()).toEqual(PROBE_FAILED);
    expect(loggedErrors()).toEqual([
      "auditLog.update is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).",
    ]);
    expect(await actionsOf(orgB.id)).toEqual({
      success: true,
      data: [{ action: "probe.of-b" }],
    });
  });

  it("can call another command of A", async () => {
    innerRun.mockImplementation(({ organizationId }) =>
      actionsOf(organizationId),
    );
    outerRun.mockImplementation(() => runCommand(inner, {}, undefined));

    expect(await runOuter()).toEqual({
      success: true,
      data: [{ action: "probe.of-a" }],
    });
  });
});

describe("a command of a superadmin who entered A in service mode", () => {
  beforeEach(async () => {
    await signInToA(superadmin, "superadmin");
  });

  it("reads A and is refused B after the confirmation of A", async () => {
    const confirmation = {
      serviceModeConfirmed: true,
      organizationId: orgA.id,
    };
    outerRun.mockImplementationOnce(({ organizationId }) =>
      actionsOf(organizationId),
    );
    outerRun.mockImplementationOnce(() => actionsOf(orgB.id));

    expect(await runOuter(confirmation)).toEqual({
      success: true,
      data: [{ action: "probe.of-a" }],
    });
    expect(await runOuter(confirmation)).toEqual(PROBE_FAILED);
  });

  it("does not run without the confirmation", async () => {
    expect(await runOuter()).toMatchObject({
      success: false,
      error: "Confirm the change in service mode",
    });
    expect(outerRun).not.toHaveBeenCalled();
  });
});
