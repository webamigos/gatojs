// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { EnqueueJob } from "@/shared/lib/jobs/enqueue";
import type { OperationResult } from "@/shared/types/common";
import type { RegisteredCommandHook } from "../define-command";
import { createIntlMock } from "./intl-fixture";

interface ObservedScope {
  at: string;
  scope: string | undefined;
}

const {
  mockLogger,
  mockGetOrgContext,
  mockGetSession,
  enqueueJob,
  hookStore,
  observed,
  subscriber,
  observe,
} = vi.hoisted(() => {
  const observations: ObservedScope[] = [];
  return {
    mockLogger: {
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    },
    mockGetOrgContext: vi.fn(),
    mockGetSession: vi.fn(),
    enqueueJob: vi.fn<EnqueueJob>(),
    hookStore: { entries: [] as unknown[] },
    observed: observations,
    subscriber: { fails: false },
    observe: async (at: string) => {
      const { currentRequestOrganization } =
        await import("@/shared/lib/tenant-scope/request-organization");
      observations.push({ at, scope: currentRequestOrganization() });
    },
  };
});

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () =>
  createIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  }),
);
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));
vi.mock("@/shared/lib/jobs/enqueue-job", () => ({
  enqueueJob: (...args: Parameters<EnqueueJob>) => enqueueJob(...args),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: () => mockGetSession() } },
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/server-registry.generated", () => {
  const delivered = (id: string) => ({
    id,
    run: async (event: { name: string }) => {
      await observe(`subscriber of ${event.name}`);
      if (subscriber.fails) {
        throw new Error("the subscriber failed");
      }
    },
  });
  return {
    gatoConfig: {},
    auditSinks: [],
    moduleCommandHooks: hookStore.entries,
    moduleEvents: [],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "organizations.timezone-changed": [
            delivered("probe.a-timezone"),
            {
              id: "probe.b-timezone-queued",
              queued: { job: "probe.timezone", payload: () => ({}) },
            },
          ],
          "account.profile-updated": delivered("probe.profile"),
        },
      },
    ],
  };
});
vi.mock("@/modules.client.generated", () => ({
  authClientPlugins: [],
  gatoBranding: {},
  clientModules: [
    {
      key: "probe",
      nav: [],
      routePrefixes: [],
      commands: ["probe.outer", "probe.inner", "probe.self"],
      permissions: {
        "probe.manage": { defaultRoles: ["owner"], labelKey: "manage" },
      },
    },
  ],
}));
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("@/modules.client.generated")).clientModules,
}));

import {
  runInOrganizationScope,
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import { currentRequestOrganization } from "@/shared/lib/tenant-scope/request-organization";
import { defineCommand, type CommandEmit } from "../define-command";
import { runCommand } from "../run-command";

type ProbeRun = (
  emit: CommandEmit<"organizations.timezone-changed">,
) => Promise<OperationResult<unknown>>;

const ORG_A = { organizationId: "org-a" };
const ZONE = { previous: null, timezone: "Europe/Warsaw" };
const FAILED = { success: false, error: "Probe failed" };
const INNER_FAILED = { success: false, error: "Inner probe failed" };

const outerRun = vi.fn<ProbeRun>();
const innerRun = vi.fn<() => Promise<OperationResult<unknown>>>();
const parserScopes: (string | undefined)[] = [];

const observedInput = z.object({
  id: z.string().refine(() => {
    parserScopes.push(currentRequestOrganization());
    return true;
  }),
});

const outerCommand = defineCommand({
  key: "probe.outer",
  module: "probe",
  access: "member",
  input: observedInput,
  permission: "probe.manage",
  failureMessage: "Probe failed",
  events: ["organizations.timezone-changed"],
  run: (_input, _context, emit): Promise<OperationResult<unknown>> =>
    outerRun(emit),
});

const innerCommand = defineCommand({
  key: "probe.inner",
  module: "probe",
  access: "member",
  input: z.object({}),
  failureMessage: "Inner probe failed",
  run: (): Promise<OperationResult<unknown>> => innerRun(),
});

const selfCommand = defineCommand({
  key: "probe.self",
  module: "probe",
  access: "self",
  blockedWhenImpersonating: false,
  input: z.object({}),
  failureMessage: "Self probe failed",
  events: ["account.profile-updated"],
  run: async (_input, { userId }, emit): Promise<OperationResult> => {
    await observe("self run");
    emit("account.profile-updated", { userId, fields: ["name"] });
    return { success: true };
  },
});

function contextOf(
  organizationId: string,
  overrides: Partial<OrgContext> = {},
): OrgContext {
  return {
    userId: "u-1",
    organizationId,
    orgRole: "owner",
    memberRole: "owner",
    userRole: "user",
    serviceMode: false,
    timezone: "UTC",
    impersonatedBy: null,
    ...overrides,
  };
}

function hookOn(command: string, before: () => Promise<void>): void {
  const entry = {
    module: "probe",
    command,
    hook: { id: `${command}-hook`, before },
  } satisfies { module: string; command: string; hook: unknown };
  hookStore.entries.push(entry as unknown as RegisteredCommandHook);
}

function runOuter(confirmation?: unknown) {
  return runCommand(outerCommand, { id: "1" }, confirmation);
}

function scopesAt(at: string): (string | undefined)[] {
  return observed.filter((entry) => entry.at === at).map(({ scope }) => scope);
}

function loggedErrorMessages(): unknown[] {
  return mockLogger.error.mock.calls.flatMap(([, attributes]) => {
    const { err } = (attributes ?? {}) as { err?: unknown };
    return err instanceof Error ? [err.message] : [];
  });
}

beforeEach(() => {
  hookStore.entries.length = 0;
  observed.length = 0;
  parserScopes.length = 0;
  subscriber.fails = false;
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
  enqueueJob.mockReset();
  enqueueJob.mockImplementation(async () => {
    await observe("enqueue");
    return { outboxId: "outbox-1", duplicate: false };
  });
  outerRun.mockReset();
  outerRun.mockImplementation(async () => {
    await observe("run");
    return { success: true };
  });
  innerRun.mockReset();
  innerRun.mockImplementation(async () => {
    await observe("inner run");
    return { success: true };
  });
});

describe("the request scope of an organization command", () => {
  it("covers the before hook and run", async () => {
    hookOn("probe.outer", () => observe("hook"));

    const result = await runOuter();

    expect(result).toEqual({ success: true });
    expect(observed).toEqual([
      { at: "hook", scope: "org-a" },
      { at: "run", scope: "org-a" },
    ]);
  });

  it("covers the subscribers of an event emitted without a transaction", async () => {
    outerRun.mockImplementation(async (emit) => {
      emit("organizations.timezone-changed", ZONE);
      return { success: true };
    });

    await runOuter();

    expect(observed).toContainEqual({
      at: "subscriber of organizations.timezone-changed",
      scope: "org-a",
    });
    expect(observed).toContainEqual({ at: "enqueue", scope: "org-a" });
    expect(observed).toHaveLength(2);
  });

  it("covers the enqueue inside a transaction and the delivery after its commit", async () => {
    outerRun.mockImplementation(async (emit) => {
      await emit("organizations.timezone-changed", ZONE, { tx: "tx-1" });
      await observe("after the transaction");
      return { success: true };
    });

    await runOuter();

    expect(observed).toEqual([
      { at: "enqueue", scope: "org-a" },
      { at: "after the transaction", scope: "org-a" },
      { at: "subscriber of organizations.timezone-changed", scope: "org-a" },
    ]);
  });

  it("starts after the caller's input is parsed and covers the second parse, after the hooks", async () => {
    await runOuter();

    expect(parserScopes).toEqual([undefined, "org-a"]);
  });

  it("is not open while the permission is checked", async () => {
    const readsOfRole: (string | undefined)[] = [];
    mockGetOrgContext.mockImplementation(async () =>
      Object.defineProperty(contextOf("org-a"), "orgRole", {
        enumerable: true,
        get: () => {
          readsOfRole.push(currentRequestOrganization());
          return "member";
        },
      }),
    );

    const result = await runOuter();

    expect(result).toEqual(FAILED);
    expect(outerRun).not.toHaveBeenCalled();
    expect(readsOfRole.length).toBeGreaterThan(0);
    expect(new Set(readsOfRole)).toEqual(new Set([undefined]));
  });

  it("keeps two commands of different organizations apart when they run at the same time", async () => {
    mockGetOrgContext
      .mockImplementationOnce(async () => contextOf("org-a"))
      .mockImplementationOnce(async () => contextOf("org-b"));
    outerRun.mockImplementation(async () => {
      const before = currentRequestOrganization();
      await new Promise((resolve) => setTimeout(resolve, 5));
      return {
        success: true,
        data: [before, currentRequestOrganization()],
      };
    });

    const results = await Promise.all([runOuter(), runOuter()]);

    expect(results).toEqual([
      { success: true, data: ["org-a", "org-a"] },
      { success: true, data: ["org-b", "org-b"] },
    ]);
  });
});

describe("the end of the request scope", () => {
  it("leaves no scope after a command that succeeds", async () => {
    await runOuter();

    expect(scopesAt("run")).toEqual(["org-a"]);
    expect(currentRequestOrganization()).toBeUndefined();
  });

  it("leaves no scope after run throws", async () => {
    outerRun.mockImplementation(async () => {
      await observe("run");
      throw new Error("run failed");
    });

    expect(await runOuter()).toEqual(FAILED);
    expect(scopesAt("run")).toEqual(["org-a"]);
    expect(currentRequestOrganization()).toBeUndefined();
  });

  it("leaves no scope after a before hook throws", async () => {
    hookOn("probe.outer", async () => {
      await observe("hook");
      throw new Error("the hook failed");
    });

    expect(await runOuter()).toEqual(FAILED);
    expect(observed).toEqual([{ at: "hook", scope: "org-a" }]);
    expect(outerRun).not.toHaveBeenCalled();
    expect(currentRequestOrganization()).toBeUndefined();
  });

  it("leaves no scope after a subscriber throws", async () => {
    subscriber.fails = true;
    outerRun.mockImplementation(async (emit) => {
      emit("organizations.timezone-changed", ZONE);
      return { success: true };
    });

    expect(await runOuter()).toEqual({ success: true });
    expect(scopesAt("subscriber of organizations.timezone-changed")).toEqual([
      "org-a",
    ]);
    expect(currentRequestOrganization()).toBeUndefined();
  });

  it("gives back the scope the caller already had", async () => {
    await runInRequestOrganization(ORG_A, async () => {
      expect(await runOuter()).toEqual({ success: true });
      expect(currentRequestOrganization()).toBe("org-a");
    });
  });
});

describe("a self command", () => {
  it("has no scope in its hook, in run or in a subscriber, also when an organization is active", async () => {
    hookStore.entries.push({
      module: "probe",
      command: "probe.self",
      hook: {
        id: "probe.self-hook",
        scope: "self",
        before: () => observe("self hook"),
      },
    });

    const result = await runCommand(selfCommand, {}, undefined);

    expect(result).toEqual({ success: true });
    expect(observed).toEqual([
      { at: "self hook", scope: undefined },
      { at: "self run", scope: undefined },
      { at: "subscriber of account.profile-updated", scope: undefined },
    ]);
  });
});

describe("a command in service mode", () => {
  beforeEach(() => {
    mockGetOrgContext.mockImplementation(async () =>
      contextOf("org-a", { userRole: "superadmin", serviceMode: true }),
    );
  });

  it("runs in the scope of the organization the superadmin entered and confirmed", async () => {
    const result = await runOuter({
      serviceModeConfirmed: true,
      organizationId: "org-a",
    });

    expect(result).toEqual({ success: true });
    expect(observed).toEqual([{ at: "run", scope: "org-a" }]);
  });

  it.each([
    ["no confirmation", undefined],
    [
      "a confirmation of another organization",
      { serviceModeConfirmed: true, organizationId: "org-b" },
    ],
  ])("refuses %s before run", async (_label, confirmation) => {
    const result = await runOuter(confirmation);

    expect(result).toMatchObject({
      success: false,
      error: "Confirm the change in service mode",
    });
    expect(outerRun).not.toHaveBeenCalled();
    expect(observed).toEqual([]);
  });
});

describe("a command inside another organization scope", () => {
  const SWITCH_REFUSED =
    "runInRequestOrganization cannot switch the organization. Use withoutTenantScope(reason, …) first.";

  function callInner() {
    outerRun.mockImplementation(() => runCommand(innerCommand, {}, undefined));
  }

  function innerContextOf(organizationId: string) {
    mockGetOrgContext
      .mockImplementationOnce(async () => contextOf("org-a"))
      .mockImplementationOnce(async () => contextOf(organizationId));
  }

  it("runs when it belongs to the same organization", async () => {
    innerContextOf("org-a");
    callInner();

    expect(await runOuter()).toEqual({ success: true });
    expect(observed).toEqual([{ at: "inner run", scope: "org-a" }]);
  });

  it("is refused before its hooks and run when it belongs to another organization", async () => {
    innerContextOf("org-b");
    hookOn("probe.inner", () => observe("inner hook"));
    callInner();

    expect(await runOuter()).toEqual(INNER_FAILED);
    expect(innerRun).not.toHaveBeenCalled();
    expect(observed).toEqual([]);
    expect(loggedErrorMessages()).toEqual([SWITCH_REFUSED]);
  });

  it("runs for another organization inside an exit, and the scope of the outer command holds after it", async () => {
    innerContextOf("org-b");
    outerRun.mockImplementation(async () => {
      const inner = await withoutTenantScope(
        "test: a command of another organization",
        () => runCommand(innerCommand, {}, undefined),
      );
      await observe("outer run");
      return inner;
    });

    expect(await runOuter()).toEqual({ success: true });
    expect(observed).toEqual([
      { at: "inner run", scope: "org-b" },
      { at: "outer run", scope: "org-a" },
    ]);
  });

  it.each([
    [
      "a request",
      <T>(fn: () => Promise<T>) =>
        runInRequestOrganization({ organizationId: "org-b" }, fn),
    ],
    ["a job", <T>(fn: () => Promise<T>) => runInOrganizationScope("org-b", fn)],
  ])("is refused in the scope of %s of org-b", async (_label, inOrgB) => {
    const result = await inOrgB(() => runOuter());

    expect(result).toEqual(FAILED);
    expect(outerRun).not.toHaveBeenCalled();
    expect(loggedErrorMessages()).toEqual([SWITCH_REFUSED]);
  });
});
