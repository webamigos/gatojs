// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { OperationResult } from "@/shared/types/common";
import type * as DefineCommandModule from "../define-command";
import type * as RunCommandModule from "../run-command";
import { createIntlMock } from "./intl-fixture";
import type {
  CommandAccess,
  CommandHook,
  CommandSchema,
  RegisteredCommandHook,
} from "../define-command";

const {
  mockGetOrgContext,
  mockGetAdminUserOrNull,
  mockRequireModuleAccess,
  mockLogger,
  mockEmitEvent,
  intl,
  hookStore,
} = vi.hoisted(() => ({
  mockGetOrgContext: vi.fn(),
  mockGetAdminUserOrNull: vi.fn(),
  mockRequireModuleAccess: vi.fn(),
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  mockEmitEvent: vi.fn(),
  intl: {
    locale: "en" as "en" | "pl",
    failTranslations: false,
    translationCalls: 0,
  },
  hookStore: { entries: [] as RegisteredCommandHook[] },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("next-intl/server", () => createIntlMock(intl));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getAdminUserOrNull: () => mockGetAdminUserOrNull(),
}));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: (key: string) => mockRequireModuleAccess(key),
}));
vi.mock("@/shared/lib/events", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/events")>()),
  emitEvent: (...args: unknown[]) => mockEmitEvent(...args),
}));
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: hookStore.entries,
  moduleEvents: [],
  moduleSubscribers: [],
}));
vi.mock("@/modules.client.generated", () => ({
  authClientPlugins: [],
  gatoBranding: {},
  clientModules: [
    {
      key: "probe",
      nav: [],
      routePrefixes: [],
      commands: ["probe.flagged", "probe.plain", "probe.explicit-off"],
      permissions: {
        "probe.manage": {
          defaultRoles: ["owner"],
          labelKey: "permission-manage",
        },
      },
    },
  ],
}));
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("@/modules.client.generated")).clientModules,
}));

let defineCommand: typeof DefineCommandModule.defineCommand;
let runCommand: typeof RunCommandModule.runCommand;

async function loadModules(): Promise<void> {
  vi.resetModules();
  ({ defineCommand } = await import("../define-command"));
  ({ runCommand } = await import("../run-command"));
}

const ID = "11111111-1111-4111-8111-111111111111";
const INPUT: CommandSchema = z.object({ id: z.uuid() });
const EN_TEXT =
  "This action is not available while you act as another user. Return to your own account first.";
const PL_TEXT =
  "Ta czynność jest niedostępna, gdy działasz jako inny użytkownik. Wróć najpierw do własnego konta.";
const BLOCKED_EN = {
  success: false,
  code: "core.impersonation-blocked",
  error: EN_TEXT,
};

const runSpy = vi.fn<() => Promise<OperationResult<unknown>>>();

type FlagOptions = {
  key?: string;
  access?: Exclude<CommandAccess, "self">;
  permission?: string;
  blockedWhenImpersonating?: boolean;
};

function flaggedCommand(options: FlagOptions = {}) {
  return defineCommand({
    key: "probe.flagged",
    module: "probe",
    access: "member",
    input: INPUT,
    failureMessage: "Probe failed",
    blockedWhenImpersonating: true,
    run: () => runSpy(),
    ...options,
  });
}

function plainCommand() {
  return defineCommand({
    key: "probe.plain",
    module: "probe",
    access: "member",
    input: INPUT,
    failureMessage: "Probe failed",
    run: () => runSpy(),
  });
}

function context(overrides: Partial<OrgContext> = {}): OrgContext {
  return {
    userId: "target-1",
    organizationId: "org-a",
    orgRole: "owner",
    memberRole: "owner",
    userRole: "admin",
    serviceMode: false,
    timezone: "UTC",
    impersonatedBy: null,
    ...overrides,
  };
}

function impersonated(overrides: Partial<OrgContext> = {}): OrgContext {
  return context({ impersonatedBy: "u-super", ...overrides });
}

function spyHook(command: string) {
  const before = vi.fn<CommandHook["before"]>(() => undefined);
  hookStore.entries.push({
    module: "probe",
    command,
    hook: { id: "probe.spy", before },
  });
  return before;
}

beforeEach(async () => {
  await loadModules();
  hookStore.entries.length = 0;
  intl.locale = "en";
  mockGetOrgContext.mockReset();
  mockGetOrgContext.mockImplementation(async () => impersonated());
  mockGetAdminUserOrNull.mockReset();
  mockGetAdminUserOrNull.mockResolvedValue({ id: "target-1", role: "admin" });
  mockRequireModuleAccess.mockReset();
  mockRequireModuleAccess.mockImplementation(async () => impersonated());
  mockEmitEvent.mockReset();
  runSpy.mockReset();
  runSpy.mockResolvedValue({ success: true });
});

describe("a flagged command while impersonating", () => {
  it("returns the coded failure with the English text and never runs", async () => {
    const before = spyHook("probe.flagged");

    const result = await runCommand(flaggedCommand(), { id: ID }, undefined);

    expect(result).toEqual(BLOCKED_EN);
    expect(runSpy).not.toHaveBeenCalled();
    expect(before).not.toHaveBeenCalled();
    expect(mockEmitEvent).not.toHaveBeenCalled();
  });

  it("returns the Polish text under the pl locale", async () => {
    intl.locale = "pl";

    const result = await runCommand(flaggedCommand(), { id: ID }, undefined);

    expect(result).toEqual({
      success: false,
      code: "core.impersonation-blocked",
      error: PL_TEXT,
    });
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("is blocked for access module", async () => {
    const result = await runCommand(
      flaggedCommand({ access: "module" }),
      { id: ID },
      undefined,
    );

    expect(result).toEqual(BLOCKED_EN);
    expect(mockRequireModuleAccess).toHaveBeenCalledWith("probe");
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("is blocked for access global-admin", async () => {
    const result = await runCommand(
      flaggedCommand({ access: "global-admin" }),
      { id: ID },
      undefined,
    );

    expect(result).toEqual(BLOCKED_EN);
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("is blocked even for a superadmin in service mode with a valid confirmation", async () => {
    mockGetOrgContext.mockImplementation(async () =>
      impersonated({ userRole: "superadmin", serviceMode: true }),
    );

    const result = await runCommand(
      flaggedCommand(),
      { id: ID },
      { serviceModeConfirmed: true, organizationId: "org-a" },
    );

    expect(result).toEqual(BLOCKED_EN);
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("reads the session once and trusts that read", async () => {
    mockGetOrgContext
      .mockImplementationOnce(async () => impersonated())
      .mockImplementation(async () => context());

    const result = await runCommand(flaggedCommand(), { id: ID }, undefined);

    expect(result).toEqual(BLOCKED_EN);
    expect(mockGetOrgContext).toHaveBeenCalledTimes(1);
  });

  it("fails closed when the session context has no impersonatedBy key at all", async () => {
    const { impersonatedBy: _omitted, ...withoutKey } = impersonated();
    mockGetOrgContext.mockImplementation(
      async () => withoutKey as unknown as OrgContext,
    );

    const result = await runCommand(flaggedCommand(), { id: ID }, undefined);

    expect(result).toEqual(BLOCKED_EN);
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("does not swallow a failing session read: the redirect is rethrown", async () => {
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });
    mockGetOrgContext.mockRejectedValue(redirect);

    await expect(
      runCommand(flaggedCommand(), { id: ID }, undefined),
    ).rejects.toBe(redirect);
    expect(runSpy).not.toHaveBeenCalled();
  });
});

describe("the order of the guards", () => {
  it("blocks before the service mode confirmation check", async () => {
    mockGetOrgContext.mockImplementation(async () =>
      impersonated({ userRole: "superadmin", serviceMode: true }),
    );

    const result = await runCommand(flaggedCommand(), { id: ID }, undefined);

    expect(result).toEqual(BLOCKED_EN);
  });

  it("blocks before the service mode confirmation of another organization", async () => {
    mockGetOrgContext.mockImplementation(async () =>
      impersonated({ userRole: "superadmin", serviceMode: true }),
    );

    const result = await runCommand(
      flaggedCommand(),
      { id: ID },
      { serviceModeConfirmed: true, organizationId: "org-b" },
    );

    expect(result).toEqual(BLOCKED_EN);
  });

  it("blocks before input parsing: invalid input yields the block, not the input failure", async () => {
    const result = await runCommand(
      flaggedCommand(),
      { id: "not-a-uuid" },
      undefined,
    );

    expect(result).toEqual(BLOCKED_EN);
  });

  it("blocks before the permission check", async () => {
    mockGetOrgContext.mockImplementation(async () =>
      impersonated({ orgRole: "member", userRole: "user" }),
    );

    const result = await runCommand(
      flaggedCommand({ permission: "probe.manage" }),
      { id: ID },
      undefined,
    );

    expect(result).toEqual(BLOCKED_EN);
  });

  it("without impersonation, invalid input still gets the input failure", async () => {
    mockGetOrgContext.mockImplementation(async () => context());

    const result = await runCommand(
      flaggedCommand(),
      { id: "not-a-uuid" },
      undefined,
    );

    expect(result).toEqual({ success: false, error: "Probe failed" });
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("without impersonation, service mode without confirmation still gets the confirmation error", async () => {
    mockGetOrgContext.mockImplementation(async () =>
      context({ userRole: "superadmin", serviceMode: true }),
    );

    const result = await runCommand(flaggedCommand(), { id: ID }, undefined);

    expect(result).toEqual({
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Confirm the change in service mode",
    });
  });
});

describe("a command that is not blocked", () => {
  it("a flagged command with impersonatedBy null runs normally", async () => {
    mockGetOrgContext.mockImplementation(async () => context());
    runSpy.mockResolvedValue({ success: true, data: { done: 1 } });

    const result = await runCommand(flaggedCommand(), { id: ID }, undefined);

    expect(result).toEqual({ success: true, data: { done: 1 } });
    expect(runSpy).toHaveBeenCalledTimes(1);
  });

  it("an unflagged command runs while impersonating", async () => {
    runSpy.mockResolvedValue({ success: true, data: { done: 2 } });

    const result = await runCommand(plainCommand(), { id: ID }, undefined);

    expect(result).toEqual({ success: true, data: { done: 2 } });
    expect(runSpy).toHaveBeenCalledTimes(1);
  });

  it("a command with the flag set to false runs while impersonating", async () => {
    const result = await runCommand(
      flaggedCommand({
        key: "probe.explicit-off",
        blockedWhenImpersonating: false,
      }),
      { id: ID },
      undefined,
    );

    expect(result).toEqual({ success: true });
    expect(runSpy).toHaveBeenCalledTimes(1);
  });

  it("an unflagged command still sees the impersonation in its context", async () => {
    let seen: unknown = null;
    const command = defineCommand({
      key: "probe.plain",
      module: "probe",
      access: "member",
      input: INPUT,
      failureMessage: "Probe failed",
      run: async (_input, runContext) => {
        seen = runContext.impersonatedBy;
        return { success: true };
      },
    });

    await runCommand(command, { id: ID }, undefined);

    expect(seen).toBe("u-super");
  });
});

describe("defineCommand and blockedWhenImpersonating", () => {
  it("keeps the flag on the defined command", () => {
    expect(flaggedCommand().blockedWhenImpersonating).toBe(true);
  });

  it("leaves the flag off by default", () => {
    expect(plainCommand().blockedWhenImpersonating).not.toBe(true);
  });
});
