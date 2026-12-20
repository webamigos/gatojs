// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { OperationResult } from "@/shared/types/common";
import type * as ErrorHandlingModule from "@/shared/utils/error-handling";
import type * as CommandErrorsModule from "../command-errors";
import type * as DefineCommandModule from "../define-command";
import type * as RunCommandModule from "../run-command";
import type * as ProbeModule from "@/shared/lib/devtools/probe";
import type { CommandHook, RegisteredCommandHook } from "../define-command";

const {
  mockGetOrgContext,
  mockGetAdminUser,
  mockRequireModuleAccess,
  mockLogger,
  hookStore,
} = vi.hoisted(() => ({
  mockGetOrgContext: vi.fn(),
  mockGetAdminUser: vi.fn(),
  mockRequireModuleAccess: vi.fn(),
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  hookStore: { entries: [] as RegisteredCommandHook[] },
}));

const MESSAGES: Record<string, Record<string, string>> = {
  acme: {
    "errors.rename-failed": "Rename failed",
    "errors.not-allowed": "Not allowed",
  },
  core: {
    "errors.service-mode-confirmation-required":
      "Confirm the change in service mode",
  },
};

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("next-intl/server", () => ({
  getLocale: async () => "en",
  getTranslations: async (namespace: string) => {
    const table = MESSAGES[namespace] ?? {};
    return Object.assign((key: string) => table[key] ?? key, {
      has: (key: string) => key in table,
    });
  },
}));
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
  getAdminUserOrNull: () => mockGetAdminUser(),
}));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: (key: string) => mockRequireModuleAccess(key),
  checkModuleAccess: vi.fn(),
}));
vi.mock("@/server-registry.generated", async () => {
  const { z: zod } = await import("zod");
  return {
    gatoConfig: {},
    auditSinks: [],
    moduleCommandHooks: hookStore.entries,
    moduleEvents: [
      {
        module: "acme",
        value: { "acme.renamed": zod.object({ id: zod.string() }) },
      },
    ],
    moduleSubscribers: [],
  };
});
vi.mock("@/modules.client.generated", () => ({
  authClientPlugins: [],
  gatoBranding: {},
  clientModules: [
    {
      key: "acme",
      nav: [],
      routePrefixes: [],
      commands: [
        "acme.rename",
        "acme.legacy",
        "acme.silent",
        "acme.denied",
        "acme.failing",
        "acme.module-cmd",
        "acme.admin-cmd",
      ],
      permissions: {
        "acme.manage": { defaultRoles: ["owner"], labelKey: "manage" },
      },
    },
  ],
}));
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("@/modules.client.generated")).clientModules,
}));

let DomainError: typeof ErrorHandlingModule.DomainError;
let defineCommand: typeof DefineCommandModule.defineCommand;
let runCommand: typeof RunCommandModule.runCommand;
let codedError: typeof CommandErrorsModule.codedError;
let installDevtoolsSink: typeof ProbeModule.installDevtoolsSink;
let removeDevtoolsSink: typeof ProbeModule.removeDevtoolsSink;

interface Recorded {
  kind: string;
  data: unknown;
}

const recorded: Recorded[] = [];
const onSinkError = vi.fn<(kind: string) => void>();

const INPUT = z.object({ id: z.string(), name: z.string() });
const RUN_INPUT = { id: "1", name: "Old" };
const SUCCESS = { success: true, data: { id: "1" } };

function ownerContext(overrides: Partial<OrgContext> = {}): OrgContext {
  return {
    userId: "user-1",
    organizationId: "org-a",
    orgRole: "owner",
    memberRole: "owner",
    userRole: "user",
    serviceMode: false,
    timezone: "UTC",
    impersonatedBy: null,
    ...overrides,
  };
}

function installCapturingSink(): void {
  installDevtoolsSink(
    {
      record: (kind, data) => {
        recorded.push({ kind, data });
      },
    },
    onSinkError,
  );
}

function commandEntries(): unknown[] {
  return recorded.filter((entry) => entry.kind === "command");
}

function registerRenameHook(before: CommandHook["before"]): void {
  hookStore.entries.push({
    module: "acme",
    command: "acme.rename",
    hook: { id: "acme.rename", before },
  });
}

function renameCommand(extra: Record<string, unknown> = {}) {
  const events = (extra.events as string[] | undefined) ?? ["acme.renamed"];
  return defineCommand({
    key: "acme.rename",
    module: "acme",
    access: "member",
    input: INPUT,
    permission: "acme.manage",
    failureMessage: "Rename failed legacy",
    events: events as never,
    run: async (_input, _context, emit) => {
      if (events.length > 0) {
        (emit as unknown as (name: string, payload: unknown) => void)(
          "acme.renamed",
          { id: "1" },
        );
      }
      return SUCCESS as OperationResult<unknown>;
    },
    ...extra,
  });
}

function accessCommand(key: string, access: "module" | "global-admin") {
  return defineCommand({
    key,
    module: "acme",
    access,
    input: INPUT,
    failureMessage: "Access failed",
    run: async () => SUCCESS as OperationResult<unknown>,
  });
}

beforeEach(async () => {
  vi.resetModules();
  ({ defineCommand } = await import("../define-command"));
  ({ runCommand } = await import("../run-command"));
  ({ codedError } = await import("../command-errors"));
  ({ DomainError } = await import("@/shared/utils/error-handling"));
  ({ installDevtoolsSink, removeDevtoolsSink } =
    await import("@/shared/lib/devtools/probe"));
  removeDevtoolsSink();
  hookStore.entries.length = 0;
  recorded.length = 0;
  onSinkError.mockReset();
  mockGetOrgContext.mockReset();
  mockGetOrgContext.mockImplementation(async () => ownerContext());
  mockGetAdminUser.mockReset();
  mockGetAdminUser.mockResolvedValue({ id: "user-1", role: "admin" });
  mockRequireModuleAccess.mockReset();
  mockRequireModuleAccess.mockImplementation(async () => ownerContext());
});

afterEach(() => {
  vi.useRealTimers();
  removeDevtoolsSink();
});

describe("runCommand probe: a successful command with a hook", () => {
  it("records one command entry with the ordered steps, the first parse result and the hook marked changed", async () => {
    registerRenameHook((input) => ({ ...input, name: "Renamed" }));
    installCapturingSink();

    const result = await runCommand(renameCommand(), RUN_INPUT, undefined);

    expect(result).toEqual({ success: true, data: { id: "1" } });
    expect(commandEntries()).toEqual([
      {
        kind: "command",
        data: {
          key: "acme.rename",
          module: "acme",
          access: "session",
          permission: "acme.manage",
          input: { id: "1", name: "Old" },
          confirmationPassed: true,
          serviceMode: false,
          steps: [
            { name: "module-enabled", durationMs: expect.any(Number) },
            { name: "declared", durationMs: expect.any(Number) },
            { name: "session", durationMs: expect.any(Number) },
            { name: "confirmation", durationMs: expect.any(Number) },
            { name: "parse", durationMs: expect.any(Number) },
            { name: "permission", durationMs: expect.any(Number) },
            {
              name: "hook:acme.rename",
              durationMs: expect.any(Number),
              changed: true,
            },
            { name: "reparse", durationMs: expect.any(Number) },
            { name: "organization", durationMs: expect.any(Number) },
            { name: "run", durationMs: expect.any(Number) },
            { name: "event:acme.renamed", durationMs: expect.any(Number) },
          ],
          success: true,
          code: null,
          error: null,
          thrown: null,
          failedAt: null,
          organizationId: "org-a",
          userId: "user-1",
        },
      },
    ]);
  });

  it("marks a hook that returns nothing as unchanged", async () => {
    registerRenameHook(() => undefined);
    installCapturingSink();

    await runCommand(renameCommand(), RUN_INPUT, undefined);

    const [entry] = commandEntries() as { data: { steps: unknown[] } }[];
    expect(entry.data.steps).toContainEqual({
      name: "hook:acme.rename",
      durationMs: expect.any(Number),
      changed: false,
    });
  });

  it("returns the same result without a sink and with one", async () => {
    registerRenameHook((input) => ({ ...input, name: "Renamed" }));
    const command = renameCommand();

    const withoutSink = await runCommand(command, RUN_INPUT, undefined);
    installCapturingSink();
    const withSink = await runCommand(command, RUN_INPUT, undefined);

    expect(withoutSink).toEqual({ success: true, data: { id: "1" } });
    expect(withSink).toEqual({ success: true, data: { id: "1" } });
  });

  it("passes the hooked input, not the recorded copy, to run", async () => {
    registerRenameHook((input) => ({ ...input, name: "Renamed" }));
    installCapturingSink();
    const run = vi.fn<(input: unknown) => Promise<OperationResult<unknown>>>(
      async () => SUCCESS as OperationResult<unknown>,
    );

    await runCommand(renameCommand({ run, events: [] }), RUN_INPUT, undefined);

    expect(run.mock.calls[0][0]).toEqual({ id: "1", name: "Renamed" });
  });

  it("records no entry and builds nothing without a sink", async () => {
    const result = await runCommand(renameCommand(), RUN_INPUT, undefined);
    installCapturingSink();

    expect(result).toEqual({ success: true, data: { id: "1" } });
    expect(recorded).toEqual([]);
  });

  it("a hostile input getter is never read by the probe when no sink is installed", async () => {
    let reads = 0;
    const input = {
      id: "1",
      name: "Old",
      get extra() {
        reads += 1;
        return "x";
      },
    };

    await runCommand(renameCommand({ events: [] }), input, undefined);

    expect(reads).toBe(0);
  });
});

describe("runCommand probe: failures", () => {
  it("a hook throwing DomainError records failedAt the hook and the thrown error, and the result is unchanged", async () => {
    registerRenameHook(() => {
      throw new DomainError("Nope");
    });
    const run = vi.fn(async () => SUCCESS as OperationResult<unknown>);
    installCapturingSink();

    const result = await runCommand(
      renameCommand({ run, events: [] }),
      RUN_INPUT,
      undefined,
    );

    expect(result).toEqual({ success: false, error: "Nope" });
    expect(run).not.toHaveBeenCalled();
    const [entry] = commandEntries() as {
      data: { steps: { name: string }[] };
    }[];
    expect(entry.data).toMatchObject({
      failedAt: "hook:acme.rename",
      success: false,
      error: "Nope",
      code: null,
      thrown: { name: "DomainError", message: "Nope" },
    });
    const names = entry.data.steps.map((step) => step.name);
    expect(names).toEqual([
      "module-enabled",
      "declared",
      "session",
      "confirmation",
      "parse",
      "permission",
      "hook:acme.rename",
    ]);
  });

  it("run throwing an unexpected error records failedAt run with the thrown error", async () => {
    installCapturingSink();
    const command = renameCommand({
      events: [],
      run: async () => {
        throw new Error("boom");
      },
    });

    const result = await runCommand(command, RUN_INPUT, undefined);

    expect(result).toEqual({ success: false, error: "Rename failed legacy" });
    expect(commandEntries()).toHaveLength(1);
    expect(commandEntries()[0]).toMatchObject({
      data: {
        failedAt: "run",
        success: false,
        error: "Rename failed legacy",
        code: null,
        thrown: { name: "Error", message: "boom" },
      },
    });
  });

  it("run returning a failure result records success false and no event step", async () => {
    installCapturingSink();
    const command = renameCommand({
      run: async () => ({ success: false, error: "Taken" }),
    });

    const result = await runCommand(command, RUN_INPUT, undefined);

    expect(result).toEqual({ success: false, error: "Taken" });
    const [entry] = commandEntries() as {
      data: { steps: { name: string }[] };
    }[];
    expect(entry.data).toMatchObject({
      success: false,
      error: "Taken",
      thrown: null,
    });
    expect(entry.data.steps.map((step) => step.name)).not.toContain(
      "event:acme.renamed",
    );
    expect(recorded.filter((item) => item.kind === "event")).toEqual([]);
  });

  it("an invalid input records failedAt parse with the invalid-input message", async () => {
    installCapturingSink();
    const run = vi.fn(async () => SUCCESS as OperationResult<unknown>);
    const command = renameCommand({
      run,
      events: [],
      invalidInputMessage: () => "Bad rename input",
    });

    const result = await runCommand(command, { id: 5 }, undefined);

    expect(result).toEqual({ success: false, error: "Bad rename input" });
    expect(run).not.toHaveBeenCalled();
    expect(commandEntries()[0]).toMatchObject({
      data: {
        failedAt: "parse",
        success: false,
        error: "Bad rename input",
        code: null,
      },
    });
  });

  it("a service-mode call without confirmation records failedAt confirmation and confirmationPassed false", async () => {
    mockGetOrgContext.mockImplementation(async () =>
      ownerContext({
        userId: "super-1",
        userRole: "superadmin",
        serviceMode: true,
      }),
    );
    installCapturingSink();
    const run = vi.fn(async () => SUCCESS as OperationResult<unknown>);

    const result = await runCommand(
      renameCommand({ run, events: [] }),
      RUN_INPUT,
      undefined,
    );

    expect(result).toEqual({
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Confirm the change in service mode",
    });
    expect(run).not.toHaveBeenCalled();
    expect(commandEntries()[0]).toMatchObject({
      data: {
        failedAt: "confirmation",
        serviceMode: true,
        confirmationPassed: false,
        success: false,
        userId: "super-1",
      },
    });
  });

  it("a service-mode call with the right confirmation records confirmationPassed true", async () => {
    mockGetOrgContext.mockImplementation(async () =>
      ownerContext({
        userId: "super-1",
        userRole: "superadmin",
        serviceMode: true,
      }),
    );
    installCapturingSink();

    const result = await runCommand(renameCommand({ events: [] }), RUN_INPUT, {
      serviceModeConfirmed: true,
      organizationId: "org-a",
    });

    expect(result).toEqual({ success: true, data: { id: "1" } });
    expect(commandEntries()[0]).toMatchObject({
      data: { serviceMode: true, confirmationPassed: true, success: true },
    });
  });

  it("a missing session records failedAt session", async () => {
    mockGetOrgContext.mockRejectedValue(new Error("no session"));
    installCapturingSink();
    const run = vi.fn(async () => SUCCESS as OperationResult<unknown>);

    const result = await runCommand(
      renameCommand({ run, events: [] }),
      RUN_INPUT,
      undefined,
    );

    expect(result).toEqual({ success: false, error: "Rename failed legacy" });
    expect(run).not.toHaveBeenCalled();
    expect(commandEntries()[0]).toMatchObject({
      data: {
        failedAt: "session",
        serviceMode: false,
        confirmationPassed: false,
        success: false,
        thrown: { name: "Error", message: "no session" },
        organizationId: null,
        userId: null,
      },
    });
  });

  it("a disabled module records failedAt module-enabled", async () => {
    installCapturingSink();
    const command = defineCommand({
      key: "invoices.rename",
      module: "invoices",
      access: "member",
      input: INPUT,
      failureMessage: "Invoice failed",
      run: async () => SUCCESS as OperationResult<unknown>,
    });

    const result = await runCommand(command, RUN_INPUT, undefined);

    expect(result).toEqual({ success: false, error: "Invoice failed" });
    expect(commandEntries()[0]).toMatchObject({
      data: {
        failedAt: "module-enabled",
        success: false,
        thrown: { name: "ModuleDisabledError" },
      },
    });
  });
});

describe("runCommand probe: error codes", () => {
  it("a coded domain error from run records the code and the resolved English text", async () => {
    installCapturingSink();
    const command = renameCommand({
      events: [],
      failureMessage: undefined,
      failureCode: "acme.rename-failed",
      run: async () => {
        throw codedError("acme.rename-failed");
      },
    });

    const result = await runCommand(command, RUN_INPUT, undefined);

    expect(result).toEqual({
      success: false,
      code: "acme.rename-failed",
      error: "Rename failed",
    });
    expect(commandEntries()[0]).toMatchObject({
      data: {
        failedAt: "run",
        success: false,
        code: "acme.rename-failed",
        error: "Rename failed",
        thrown: { name: "DomainError" },
      },
    });
  });

  it("an unexpected error falls back to the declared failureCode", async () => {
    installCapturingSink();
    const command = renameCommand({
      events: [],
      failureMessage: undefined,
      failureCode: "acme.rename-failed",
      run: async () => {
        throw new Error("boom");
      },
    });

    const result = await runCommand(command, RUN_INPUT, undefined);

    expect(result).toEqual({
      success: false,
      code: "acme.rename-failed",
      error: "Rename failed",
    });
    expect(commandEntries()[0]).toMatchObject({
      data: {
        code: "acme.rename-failed",
        error: "Rename failed",
        thrown: { name: "Error", message: "boom" },
      },
    });
  });

  it("a denial through deniedCode records failedAt permission with that code", async () => {
    mockGetOrgContext.mockImplementation(async () =>
      ownerContext({ orgRole: "member" }),
    );
    installCapturingSink();
    const run = vi.fn(async () => SUCCESS as OperationResult<unknown>);
    const command = renameCommand({
      run,
      events: [],
      failureMessage: undefined,
      failureCode: "acme.rename-failed",
      deniedCode: "acme.not-allowed",
    });

    const result = await runCommand(command, RUN_INPUT, undefined);

    expect(result).toEqual({
      success: false,
      code: "acme.not-allowed",
      error: "Not allowed",
    });
    expect(run).not.toHaveBeenCalled();
    expect(commandEntries()[0]).toMatchObject({
      data: {
        failedAt: "permission",
        success: false,
        code: "acme.not-allowed",
        error: "Not allowed",
      },
    });
  });

  it("a legacy failureMessage command records code null and the message", async () => {
    installCapturingSink();
    const command = renameCommand({
      events: [],
      run: async () => {
        throw new Error("boom");
      },
    });

    await runCommand(command, RUN_INPUT, undefined);

    expect(commandEntries()[0]).toMatchObject({
      data: { code: null, error: "Rename failed legacy" },
    });
  });
});

describe("runCommand probe: a failing sink", () => {
  it("never changes the result and reports the failure once per kind", async () => {
    installDevtoolsSink(
      {
        record: () => {
          throw new Error("sink down");
        },
      },
      onSinkError,
    );
    const command = renameCommand({ events: [] });

    const first = await runCommand(command, RUN_INPUT, undefined);
    const second = await runCommand(command, RUN_INPUT, undefined);

    expect(first).toEqual({ success: true, data: { id: "1" } });
    expect(second).toEqual({ success: true, data: { id: "1" } });
    expect(onSinkError).toHaveBeenCalledTimes(2);
    expect(onSinkError.mock.calls.map(([kind]) => kind).sort()).toEqual([
      "command",
      "permission",
    ]);
  });

  it("does not turn a failed command into a thrown error", async () => {
    installDevtoolsSink(
      {
        record: () => {
          throw new Error("sink down");
        },
      },
      onSinkError,
    );
    const command = renameCommand({
      events: [],
      run: async () => {
        throw new Error("boom");
      },
    });

    await expect(runCommand(command, RUN_INPUT, undefined)).resolves.toEqual({
      success: false,
      error: "Rename failed legacy",
    });
  });
});

describe("runCommand probe: durations", () => {
  it("a hook that takes 25 ms is recorded with a 25 ms step and the others take 0", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    registerRenameHook((input) => {
      vi.advanceTimersByTime(25);
      return { ...input, name: "Renamed" };
    });
    installCapturingSink();

    await runCommand(renameCommand({ events: [] }), RUN_INPUT, undefined);

    const [entry] = commandEntries() as {
      data: { steps: { name: string; durationMs: number }[] };
    }[];
    expect(
      entry.data.steps.map((step) => [step.name, step.durationMs]),
    ).toEqual([
      ["module-enabled", 0],
      ["declared", 0],
      ["session", 0],
      ["confirmation", 0],
      ["parse", 0],
      ["permission", 0],
      ["hook:acme.rename", 25],
      ["reparse", 0],
      ["organization", 0],
      ["run", 0],
    ]);
  });

  it("a run that takes 40 ms is recorded as a 40 ms run step, also when it throws", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    installCapturingSink();
    const command = renameCommand({
      events: [],
      run: async () => {
        vi.advanceTimersByTime(40);
        throw new Error("boom");
      },
    });

    await runCommand(command, RUN_INPUT, undefined);

    const [entry] = commandEntries() as {
      data: { steps: { name: string; durationMs: number }[] };
    }[];
    expect(entry.data.steps.at(-1)).toEqual({
      name: "run",
      durationMs: 40,
      changed: undefined,
    });
  });
});

describe("runCommand probe: non-error throws and a late clock", () => {
  it("a run that throws a string is recorded as an Error with that message", async () => {
    installCapturingSink();
    const command = renameCommand({
      events: [],
      run: async () => {
        throw "boom";
      },
    });

    const result = await runCommand(command, RUN_INPUT, undefined);

    expect(result).toEqual({ success: false, error: "Rename failed legacy" });
    expect(commandEntries()[0]).toMatchObject({
      data: {
        failedAt: "run",
        thrown: { name: "Error", message: "boom" },
      },
    });
  });

  it("step durations are measured from the step start when the clock is already at 1000", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    vi.advanceTimersByTime(1000);
    registerRenameHook((input) => {
      vi.advanceTimersByTime(25);
      return input;
    });
    installCapturingSink();

    await runCommand(
      renameCommand({
        events: [],
        run: async () => {
          vi.advanceTimersByTime(40);
          throw new Error("boom");
        },
      }),
      RUN_INPUT,
      undefined,
    );

    const [entry] = commandEntries() as {
      data: { steps: { name: string; durationMs: number }[] };
    }[];
    expect(
      entry.data.steps.map((step) => [step.name, step.durationMs]),
    ).toEqual([
      ["module-enabled", 0],
      ["declared", 0],
      ["session", 0],
      ["confirmation", 0],
      ["parse", 0],
      ["permission", 0],
      ["hook:acme.rename", 25],
      ["reparse", 0],
      ["organization", 0],
      ["run", 40],
    ]);
  });
});

describe("runCommand probe: access mapping", () => {
  it("a member command is recorded with access session", async () => {
    installCapturingSink();

    await runCommand(renameCommand({ events: [] }), RUN_INPUT, undefined);

    expect(commandEntries()[0]).toMatchObject({ data: { access: "session" } });
  });

  it("a module command is recorded with access module", async () => {
    installCapturingSink();

    const result = await runCommand(
      accessCommand("acme.module-cmd", "module"),
      RUN_INPUT,
      undefined,
    );

    expect(result).toEqual({ success: true, data: { id: "1" } });
    expect(mockRequireModuleAccess).toHaveBeenCalledWith("acme");
    expect(commandEntries()[0]).toMatchObject({
      data: { access: "module", key: "acme.module-cmd", success: true },
    });
  });

  it("a global-admin command is recorded with access global-admin", async () => {
    installCapturingSink();

    const result = await runCommand(
      accessCommand("acme.admin-cmd", "global-admin"),
      RUN_INPUT,
      undefined,
    );

    expect(result).toEqual({ success: true, data: { id: "1" } });
    expect(commandEntries()[0]).toMatchObject({
      data: { access: "global-admin", key: "acme.admin-cmd", success: true },
    });
  });

  it("a global-admin command called by a non-admin is recorded as failed at session", async () => {
    mockGetAdminUser.mockResolvedValue(null);
    installCapturingSink();

    const result = await runCommand(
      accessCommand("acme.admin-cmd", "global-admin"),
      RUN_INPUT,
      undefined,
    );

    expect(result).toEqual({ success: false, error: "Access failed" });
    expect(commandEntries()[0]).toMatchObject({
      data: { access: "global-admin", failedAt: "session", success: false },
    });
  });
});

describe("runCommand probe: review findings", () => {
  it("a run that throws an object without a prototype still returns the declared failure with a sink", async () => {
    installCapturingSink();
    const command = renameCommand({
      events: [],
      run: async () => {
        throw Object.create(null);
      },
    });

    const result = await runCommand(command, RUN_INPUT, undefined);

    expect(result).toEqual({ success: false, error: "Rename failed legacy" });
    expect(commandEntries()).toHaveLength(1);
    expect(commandEntries()[0]).toMatchObject({
      data: { failedAt: "run", success: false, thrown: { name: "Error" } },
    });
  });

  it("a run that throws an object without a prototype still returns the declared failure without a sink", async () => {
    const command = renameCommand({
      events: [],
      run: async () => {
        throw Object.create(null);
      },
    });

    const result = await runCommand(command, RUN_INPUT, undefined);

    expect(result).toEqual({ success: false, error: "Rename failed legacy" });
  });

  it("records the first parse result even when a hook mutates a nested field in place and returns nothing", async () => {
    const nestedInput = z.object({
      id: z.string(),
      name: z.string(),
      tags: z.object({ label: z.string() }),
    });
    registerRenameHook((input) => {
      (input.tags as { label: string }).label = "mutated";
    });
    installCapturingSink();

    await runCommand(
      renameCommand({ events: [], input: nestedInput }),
      { id: "1", name: "Old", tags: { label: "original" } },
      undefined,
    );

    expect(commandEntries()[0]).toMatchObject({
      data: {
        input: { id: "1", name: "Old", tags: { label: "original" } },
        success: true,
      },
    });
  });

  it("a rethrown redirect records one command entry and is rethrown unchanged", async () => {
    installCapturingSink();
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });
    const command = renameCommand({
      events: [],
      run: async () => {
        throw redirect;
      },
    });

    const failure = await runCommand(command, RUN_INPUT, undefined).catch(
      (error: unknown) => error,
    );

    expect(failure).toBe(redirect);
    expect(commandEntries()).toHaveLength(1);
    expect(commandEntries()[0]).toMatchObject({
      data: {
        failedAt: "run",
        success: false,
        thrown: { name: "Error", message: "NEXT_REDIRECT" },
      },
    });
  });

  it("a rethrown WorkerUnavailableError records one command entry and is rethrown unchanged", async () => {
    installCapturingSink();
    const { WorkerUnavailableError } =
      await import("@/shared/lib/jobs/worker-unavailable-error");
    const unavailable = new WorkerUnavailableError("queue");
    const command = renameCommand({
      events: [],
      run: async () => {
        throw unavailable;
      },
    });

    const failure = await runCommand(command, RUN_INPUT, undefined).catch(
      (error: unknown) => error,
    );

    expect(failure).toBe(unavailable);
    expect(commandEntries()).toHaveLength(1);
    expect(commandEntries()[0]).toMatchObject({
      data: {
        failedAt: "run",
        success: false,
        thrown: {
          name: "WorkerUnavailableError",
          message: "queue is not available in the worker",
        },
      },
    });
  });
});

describe("runCommand probe: safe-copy fallbacks", () => {
  it("records the uncopyable marker as the input when the input holds a function", async () => {
    const callbackInput = z.object({
      id: z.string(),
      name: z.string(),
      callback: z.any(),
    });
    installCapturingSink();

    const result = await runCommand(
      renameCommand({ events: [], input: callbackInput }),
      { id: "1", name: "Old", callback: () => undefined },
      undefined,
    );

    expect(result).toEqual({ success: true, data: { id: "1" } });
    expect(commandEntries()[0]).toMatchObject({
      data: { input: "[uncopyable]", success: true },
    });
  });

  it("records the unreadable marker when a run throws an object without a prototype", async () => {
    installCapturingSink();
    const command = renameCommand({
      events: [],
      run: async () => {
        throw Object.create(null);
      },
    });

    await runCommand(command, RUN_INPUT, undefined);

    expect(commandEntries()[0]).toMatchObject({
      data: {
        thrown: { name: "Error", message: "[unreadable thrown value]" },
      },
    });
  });
});
