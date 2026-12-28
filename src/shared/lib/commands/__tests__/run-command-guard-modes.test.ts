// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { OperationResult } from "@/shared/types/common";
import { clearSharedStores } from "@/shared/lib/tenant-scope/__tests__/shared-stores.fixture";

interface Observed {
  at: string;
  scope: string | undefined;
  exit: string | undefined;
}

const {
  config,
  mockLogger,
  mockGetOrgContext,
  mockGetSession,
  hookStore,
  observed,
  observe,
  readers,
} = vi.hoisted(() => {
  const observations: Observed[] = [];
  const readers = {
    current: (): Omit<Observed, "at"> => ({
      scope: undefined,
      exit: undefined,
    }),
  };
  return {
    config: {} as { security?: { requestTenantGuard: string } },
    mockLogger: {
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    },
    mockGetOrgContext: vi.fn(),
    mockGetSession: vi.fn(),
    hookStore: { entries: [] as unknown[] },
    observed: observations,
    observe: async (at: string) => {
      observations.push({ at, ...readers.current() });
    },
    readers,
  };
});

vi.mock("@/gato.config", () => ({ default: config }));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", async () =>
  (await import("./intl-fixture")).createIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  }),
);
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));
vi.mock("@/shared/lib/jobs/enqueue-job", () => ({ enqueueJob: vi.fn() }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: () => mockGetSession() } },
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: hookStore.entries,
  moduleEvents: [],
  moduleSubscribers: [
    {
      module: "probe",
      value: {
        "organizations.timezone-changed": {
          id: "probe.timezone",
          run: () => observe("subscriber"),
        },
      },
    },
  ],
}));
vi.mock("@/modules.client.generated", () => ({
  authClientPlugins: [],
  gatoBranding: {},
  clientModules: [
    {
      key: "probe",
      nav: [],
      routePrefixes: [],
      commands: ["probe.outer", "probe.inner", "probe.self"],
    },
  ],
}));
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("@/modules.client.generated")).clientModules,
}));

import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import {
  runInOrganizationScope,
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import {
  currentRequestOrganization,
  registerRequestOrganizationReader,
} from "@/shared/lib/tenant-scope/request-organization";
import { currentTenantScopeBypass } from "@/shared/lib/tenant-scope/tenant-scope-bypass";
import { DomainError } from "@/shared/utils/error-handling";
import { defineCommand } from "../define-command";
import { runCommand } from "../run-command";

readers.current = () => ({
  scope: currentRequestOrganization(),
  exit: currentTenantScopeBypass()?.reason,
});

const EXIT_WARNING = [
  '[TENANT] Command called inside withoutTenantScope. With security.requestTenantGuard "error" the command ends this exit. Put withoutTenantScope(reason, …) around the query inside the command.',
  {
    code: "TENANT_GUARD_WARNING",
    command: "probe.outer",
    rule: "command-inside-exit",
  },
];
const switchWarningOf = (command: "probe.outer" | "probe.inner") => [
  '[TENANT] Command runs for another organization than the scope around it. With security.requestTenantGuard "error" it is refused. Call it outside that scope, or inside withoutTenantScope(reason, …).',
  {
    code: "TENANT_GUARD_WARNING",
    command,
    rule: "command-switches-organization",
  },
];
const SWITCH_REFUSED =
  "runInRequestOrganization cannot switch the organization. Use withoutTenantScope(reason, …) first.";
const FAILED = { success: false, error: "Probe failed" };

const outerRun = vi.fn<() => Promise<OperationResult<unknown>>>();
const selfRun = vi.fn<() => Promise<OperationResult>>();

const outerCommand = defineCommand({
  key: "probe.outer",
  module: "probe",
  access: "member",
  input: z.object({}),
  failureMessage: "Probe failed",
  events: ["organizations.timezone-changed"],
  run: (_input, _context, emit): Promise<OperationResult<unknown>> => {
    emit("organizations.timezone-changed", { previous: null, timezone: "UTC" });
    return outerRun();
  },
});

const innerCommand = defineCommand({
  key: "probe.inner",
  module: "probe",
  access: "member",
  input: z.object({}),
  failureMessage: "Inner probe failed",
  run: async (): Promise<OperationResult> => {
    await observe("inner run");
    return { success: true };
  },
});

const selfCommand = defineCommand({
  key: "probe.self",
  module: "probe",
  access: "self",
  blockedWhenImpersonating: false,
  input: z.object({}),
  failureMessage: "Self probe failed",
  run: (): Promise<OperationResult> => selfRun(),
});

function setMode(mode: string | undefined): void {
  config.security =
    mode === undefined ? undefined : { requestTenantGuard: mode };
}

function contextOf(organizationId: string): OrgContext {
  return {
    userId: "u-1",
    organizationId,
    orgRole: "owner",
    memberRole: "owner",
    userRole: "user",
    serviceMode: false,
    timezone: "UTC",
    impersonatedBy: null,
  };
}

function hookOnOuter(before: () => Promise<void>): void {
  hookStore.entries.push({
    module: "probe",
    command: "probe.outer",
    hook: { id: "probe.my-hook", before },
  });
}

const runOuter = () => runCommand(outerCommand, {}, undefined);
const runInner = () => runCommand(innerCommand, {}, undefined);

function inExit<T>(fn: () => Promise<T>): Promise<T> {
  return withoutTenantScope("nightly report", fn);
}

function inScopeOf<T>(organizationId: string, fn: () => Promise<T>) {
  return runInRequestOrganization({ organizationId }, fn);
}

function loggedMessages(): unknown[] {
  return mockLogger.error.mock.calls.map(
    ([, attributes]) => (attributes as { err: Error }).err.message,
  );
}

beforeEach(() => {
  clearSharedStores();
  hookStore.entries.length = 0;
  observed.length = 0;
  for (const log of Object.values(mockLogger)) {
    log.mockReset();
  }
  mockGetOrgContext.mockReset();
  mockGetOrgContext.mockImplementation(async () => contextOf("org-a"));
  mockGetSession.mockReset();
  mockGetSession.mockImplementation(async () => ({
    user: { id: "u-1", role: "user" },
    session: { activeOrganizationId: "org-a" },
  }));
  outerRun.mockReset();
  outerRun.mockImplementation(async () => {
    await observe("run");
    return { success: true };
  });
  selfRun.mockReset();
  selfRun.mockImplementation(async () => {
    await observe("self run");
    return { success: true };
  });
});

afterEach(() => {
  removeDevtoolsSink();
  clearSharedStores();
});

describe.each([
  ["warn", "warn"],
  ["no mode", undefined],
])("a command with the guard in %s", (_label, mode) => {
  beforeEach(() => setMode(mode));

  it("keeps the caller's exit in its hook, run and subscriber, and warns", async () => {
    hookOnOuter(() => observe("hook"));

    const result = await inExit(async () => {
      const inner = await runOuter();
      await observe("caller");
      return inner;
    });

    expect(result).toEqual({ success: true });
    expect(observed).toEqual([
      { at: "hook", scope: undefined, exit: "nightly report" },
      { at: "run", scope: undefined, exit: "nightly report" },
      { at: "subscriber", scope: undefined, exit: "nightly report" },
      { at: "caller", scope: undefined, exit: "nightly report" },
    ]);
    expect(mockLogger.warn.mock.calls).toEqual([EXIT_WARNING]);
  });

  it("runs in its own organization inside the scope of another command, and the outer scope holds after it", async () => {
    mockGetOrgContext
      .mockImplementationOnce(async () => contextOf("org-a"))
      .mockImplementationOnce(async () => contextOf("org-b"));
    outerRun.mockImplementation(async () => {
      const inner = await runInner();
      await observe("run");
      return inner;
    });

    expect(await runOuter()).toEqual({ success: true });
    expect(observed).toEqual([
      { at: "inner run", scope: "org-b", exit: undefined },
      { at: "run", scope: "org-a", exit: undefined },
      { at: "subscriber", scope: "org-a", exit: undefined },
    ]);
    expect(mockLogger.warn.mock.calls).toEqual([
      switchWarningOf("probe.inner"),
    ]);
  });

  it("runs in its own organization inside a page render of another one", async () => {
    registerRequestOrganizationReader(() => "org-b");

    expect(await runOuter()).toEqual({ success: true });
    await observe("page");

    expect(observed).toEqual([
      { at: "run", scope: "org-a", exit: undefined },
      { at: "subscriber", scope: "org-a", exit: undefined },
      { at: "page", scope: "org-b", exit: undefined },
    ]);
    expect(mockLogger.warn.mock.calls).toEqual([
      switchWarningOf("probe.outer"),
    ]);
  });

  it("warns once per command and reason, also from a second copy of the modules", async () => {
    await inExit(runOuter);
    await inExit(runOuter);
    expect(mockLogger.warn.mock.calls).toEqual([EXIT_WARNING]);

    await inScopeOf("org-b", runOuter);
    await inScopeOf("org-b", runOuter);
    await inScopeOf("org-b", runInner);
    const warnings = [
      EXIT_WARNING,
      switchWarningOf("probe.outer"),
      switchWarningOf("probe.inner"),
    ];
    expect(mockLogger.warn.mock.calls).toEqual(warnings);

    vi.resetModules();
    const copy = await import("../run-command");
    const scope = await import("@/shared/lib/tenant-scope");
    const result = await scope.withoutTenantScope("nightly report", () =>
      copy.runCommand(outerCommand, {}, undefined),
    );

    expect(result).toEqual({ success: true });
    expect(mockLogger.warn.mock.calls).toEqual(warnings);
  });

  it("warns only about the exit when the exit is inside the scope of another organization", async () => {
    await inScopeOf("org-b", () => inExit(runOuter));

    expect(observed[0]).toEqual({
      at: "run",
      scope: undefined,
      exit: "nightly report",
    });
    expect(mockLogger.warn.mock.calls).toEqual([EXIT_WARNING]);
  });

  it("does not warn without a scope, in the scope of its own organization or for a self command", async () => {
    await runOuter();
    await inScopeOf("org-a", runOuter);
    await inExit(() => runCommand(selfCommand, {}, undefined));

    expect(observed).toEqual([
      { at: "run", scope: "org-a", exit: undefined },
      { at: "subscriber", scope: "org-a", exit: undefined },
      { at: "run", scope: "org-a", exit: undefined },
      { at: "subscriber", scope: "org-a", exit: undefined },
      { at: "self run", scope: undefined, exit: "nightly report" },
    ]);
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });
});

describe.each([
  ["error", "error"],
  ["an unknown mode", "strict"],
])("a command with the guard in %s", (_label, mode) => {
  beforeEach(() => setMode(mode));

  it("ends the caller's exit and does not warn", async () => {
    expect(await inExit(runOuter)).toEqual({ success: true });

    expect(observed).toEqual([
      { at: "run", scope: "org-a", exit: undefined },
      { at: "subscriber", scope: "org-a", exit: undefined },
    ]);
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  it("is refused in the scope of another organization", async () => {
    expect(await inScopeOf("org-b", runOuter)).toEqual(FAILED);

    expect(outerRun).not.toHaveBeenCalled();
    expect(loggedMessages()).toEqual([SWITCH_REFUSED]);
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });
});

describe.each(["warn", "error"])("with the guard in %s", (mode) => {
  beforeEach(() => setMode(mode));

  it.each([
    ["a job", (fn: typeof runOuter) => runInOrganizationScope("org-b", fn)],
    [
      "a job that started inside an exit",
      (fn: typeof runOuter) =>
        inExit(() => runInOrganizationScope("org-b", fn)),
    ],
  ])("a command is refused in %s of another organization", async (_l, run) => {
    expect(await run(runOuter)).toEqual(FAILED);

    expect(outerRun).not.toHaveBeenCalled();
    expect(loggedMessages()).toEqual([SWITCH_REFUSED]);
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  it("runInRequestOrganization itself never switches without an exit", async () => {
    const fn = vi.fn(async () => undefined);

    await expect(
      inScopeOf("org-a", () => inScopeOf("org-b", fn)),
    ).rejects.toThrow(SWITCH_REFUSED);
    expect(fn).not.toHaveBeenCalled();
  });

  it("runInRequestOrganization inside an exit ends the exit and opens its own scope", async () => {
    await inScopeOf("org-a", () =>
      inExit(() => inScopeOf("org-b", () => observe("event"))),
    );

    expect(observed).toEqual([
      { at: "event", scope: "org-b", exit: undefined },
    ]);
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });
});

describe("the log of a command whose query was refused", () => {
  // WHY: production can load the guard twice, so the error of the other copy is recognized by its
  // name and not by its class.
  function refusedQuery(): Error {
    return Object.assign(new Error("member.findMany is refused"), {
      name: "TenantScopeError",
    });
  }

  beforeEach(() => setMode("error"));

  it("names the command and the hook", async () => {
    const err = refusedQuery();
    hookOnOuter(async () => {
      throw err;
    });

    expect(await runOuter()).toEqual(FAILED);
    expect(mockLogger.error.mock.calls).toEqual([
      [
        "Probe failed",
        { err, command: "probe.outer", step: "hook:probe.my-hook" },
      ],
    ]);
  });

  it("names the command and the step run", async () => {
    const err = refusedQuery();
    outerRun.mockRejectedValue(err);

    expect(await runOuter()).toEqual(FAILED);
    expect(mockLogger.error.mock.calls).toEqual([
      ["Probe failed", { err, command: "probe.outer", step: "run" }],
    ]);
  });

  it("names the command and the step also for a query that the archive filter refused", async () => {
    const err = Object.assign(new Error("Customer.deleteMany is refused"), {
      name: "ArchiveFilterError",
    });
    outerRun.mockRejectedValue(err);

    expect(await runOuter()).toEqual(FAILED);
    expect(mockLogger.error.mock.calls).toEqual([
      ["Probe failed", { err, command: "probe.outer", step: "run" }],
    ]);
  });

  it("names the command and the step also while the dev console records", async () => {
    const recorded: string[] = [];
    installDevtoolsSink(
      { record: (kind) => void recorded.push(kind) },
      vi.fn(),
    );
    const err = refusedQuery();
    hookOnOuter(async () => {
      throw err;
    });

    expect(await runOuter()).toEqual(FAILED);
    expect(recorded).toContain("command");
    expect(mockLogger.error.mock.calls).toEqual([
      [
        "Probe failed",
        { err, command: "probe.outer", step: "hook:probe.my-hook" },
      ],
    ]);
  });

  it("names a self command and its step", async () => {
    const err = refusedQuery();
    selfRun.mockRejectedValue(err);

    expect(await runCommand(selfCommand, {}, undefined)).toEqual({
      success: false,
      error: "Self probe failed",
    });
    expect(mockLogger.error.mock.calls).toEqual([
      ["Self probe failed", { err, command: "probe.self", step: "run" }],
    ]);
  });

  it("stays as it was for other errors", async () => {
    const unexpected = new Error("disk full");
    const domain = new DomainError("Name taken");
    outerRun.mockRejectedValueOnce(unexpected).mockRejectedValueOnce(domain);

    expect(await runOuter()).toEqual(FAILED);
    expect(await runOuter()).toEqual({ success: false, error: "Name taken" });
    expect(mockLogger.error.mock.calls).toEqual([
      ["Probe failed", { err: unexpected }],
    ]);
    expect(mockLogger.info.mock.calls).toEqual([
      ["Probe failed", { err: domain }],
    ]);
  });
});
