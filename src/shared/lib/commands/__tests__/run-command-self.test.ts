// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type * as EmitEventModule from "@/shared/lib/events/emit-event";
import type { EnqueueJob } from "@/shared/lib/jobs/enqueue";
import type { OperationResult } from "@/shared/types/common";
import { createIntlMock } from "./intl-fixture";

interface StoredSession {
  user: { id: string; role: string };
  session: { activeOrganizationId: string | null; impersonatedBy?: string };
}

const {
  mockLogger,
  mockGetSession,
  enqueueJob,
  intl,
  state,
  hookStore,
  origins,
  received,
  timeline,
} = vi.hoisted(() => ({
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  mockGetSession: vi.fn(),
  enqueueJob: vi.fn<EnqueueJob>(),
  intl: {
    locale: "en" as "en" | "pl",
    failTranslations: false,
    translationCalls: 0,
  },
  state: {
    session: null as unknown,
    member: null as unknown,
    orgContextReads: 0,
  },
  hookStore: { entries: [] as unknown[] },
  origins: [] as unknown[],
  received: [] as unknown[],
  timeline: [] as string[],
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () => createIntlMock(intl));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: { findFirst: async () => state.member },
    organization: { findUnique: async () => ({ timezone: null }) },
  },
}));
vi.mock("@/shared/lib/jobs/enqueue-job", () => ({
  enqueueJob: (...args: Parameters<EnqueueJob>) => enqueueJob(...args),
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/shared/lib/auth/org-context")>();
  return {
    ...original,
    getOrgContext: () => {
      state.orgContextReads += 1;
      return original.getOrgContext();
    },
  };
});
vi.mock("@/shared/lib/events/emit-event", async (importOriginal) => {
  const original = await importOriginal<typeof EmitEventModule>();
  return {
    ...original,
    emitEvent: (...args: Parameters<typeof original.emitEvent>) => {
      origins.push(args[0]);
      return original.emitEvent(...args);
    },
  };
});
vi.mock("@/server-registry.generated", () => {
  const record = (event: { name: string }) => {
    received.push(event);
    timeline.push(`plain ${event.name}`);
  };
  return {
    gatoConfig: {},
    auditSinks: [],
    moduleCommandHooks: hookStore.entries,
    moduleEvents: [],
    moduleSubscribers: [
      {
        module: "legal",
        value: {
          "account.profile-updated": [
            { id: "legal.a-profile", run: record },
            {
              id: "legal.b-profile-queued",
              queued: {
                job: "legal.profile",
                payload: (event: { payload: { userId: string } }) => ({
                  subject: event.payload.userId,
                }),
                jobKey: () => "profile-u-1",
              },
            },
          ],
          "organizations.timezone-changed": [
            { id: "legal.a-timezone", run: record },
            {
              id: "legal.b-timezone-queued",
              queued: { job: "legal.timezone", payload: () => ({}) },
            },
          ],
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
      key: "account",
      nav: [],
      routePrefixes: [],
      commands: ["account.x", "account.blocked", "account.mixed"],
    },
    { key: "legal", nav: [], routePrefixes: [] },
    {
      key: "users",
      nav: [],
      routePrefixes: [],
      commands: ["users.ban", "users.suspend", "users.remove"],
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
import { JobPayloadError } from "@/shared/lib/jobs";
import { codedError, failure } from "../command-errors";
import { defineCommand } from "../define-command";
import { runCommand } from "../run-command";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

type LooseEmit = (
  name: string,
  payload: unknown,
  options?: { tx: unknown },
) => void | Promise<void>;
type SelfRun = (
  input: { name: string },
  context: unknown,
  emit: LooseEmit,
) => Promise<OperationResult<unknown>>;
type LooseBefore = (input: unknown, context: unknown) => unknown;

const runSpy = vi.fn<SelfRun>();

const NAME_INPUT = z.object({ name: z.string().trim().min(1) });

const selfCommand = defineCommand({
  key: "account.x",
  module: "account",
  access: "self",
  blockedWhenImpersonating: false,
  input: NAME_INPUT,
  failureCode: "account.name-save-failed",
  invalidInputCode: () => "account.name-invalid",
  events: ["account.profile-updated"],
  run: (input, context, emit) =>
    runSpy(input, context, emit as unknown as LooseEmit),
});

const blockedCommand = defineCommand({
  key: "account.blocked",
  module: "account",
  access: "self",
  blockedWhenImpersonating: true,
  input: NAME_INPUT,
  failureCode: "account.name-save-failed",
  invalidInputCode: () => "account.name-invalid",
  run: (input, context, emit) =>
    runSpy(input, context, emit as unknown as LooseEmit),
});

const mixedCommand = defineCommand({
  key: "account.mixed",
  module: "account",
  access: "self",
  blockedWhenImpersonating: false,
  input: NAME_INPUT,
  failureCode: "account.name-save-failed",
  events: [
    "account.profile-updated",
    "organizations.timezone-changed",
  ] as never,
  run: (input, context, emit) =>
    runSpy(input, context, emit as unknown as LooseEmit),
});

const undeclaredCommand = defineCommand({
  key: "account.undeclared",
  module: "account",
  access: "self",
  blockedWhenImpersonating: false,
  input: NAME_INPUT,
  failureCode: "account.name-save-failed",
  run: (input, context, emit) =>
    runSpy(input, context, emit as unknown as LooseEmit),
});

const disabledModuleCommand = defineCommand({
  key: "invoices.x",
  module: "invoices",
  access: "self",
  blockedWhenImpersonating: false,
  input: NAME_INPUT,
  failureMessage: "Invoice failed",
  run: (input, context, emit) =>
    runSpy(input, context, emit as unknown as LooseEmit),
});

function organizationCommand(
  key: string,
  access: "member" | "module" | "global-admin",
) {
  return defineCommand({
    key,
    module: "users",
    access,
    input: NAME_INPUT,
    failureCode: "users.ban-failed",
    run: (input, context, emit) =>
      runSpy(input, context, emit as unknown as LooseEmit),
  });
}

const SAVE_FAILED = {
  success: false,
  code: "account.name-save-failed",
  error: "Could not save your name.",
};
const SESSION_EXPIRED = {
  success: false,
  code: "core.session-expired",
  error: "Your session has expired. Sign in again.",
};
const PROFILE = { userId: "u-1", fields: ["name"] };
const USER_CONTEXT = {
  scope: "self",
  userId: "u-1",
  userRole: "user",
  impersonatedBy: null,
};
const PROFILE_EVENT = {
  id: EMITTED_EVENT_ID,
  occurredAt: EMITTED_OCCURRED_AT,
  name: "account.profile-updated",
  scope: "user",
  organizationId: null,
  actorUserId: "u-1",
  serviceMode: false,
  impersonatedBy: null,
  payload: { userId: "u-1", fields: ["name"] },
};

const USER_SESSION: StoredSession = {
  user: { id: "u-1", role: "user" },
  session: { activeOrganizationId: null },
};
const IMPERSONATED_SESSION: StoredSession = {
  user: { id: "u-1", role: "user" },
  session: { activeOrganizationId: null, impersonatedBy: "a-1" },
};
const CACHED_SESSION: StoredSession = {
  user: { id: "u-cached", role: "admin" },
  session: { activeOrganizationId: "org-cached" },
};

function register(
  command: string,
  module: string,
  hook: { id: string; scope?: "self"; before: LooseBefore },
): void {
  hookStore.entries.push({ module, command, hook });
}

function loggedErrors(): unknown[] {
  return mockLogger.error.mock.calls.map(([label, data]) => [
    label,
    data.err.name,
    data.err.message,
  ]);
}

function runInputs(): unknown[] {
  return runSpy.mock.calls.map(([input]) => input);
}

function runContexts(): unknown[] {
  return runSpy.mock.calls.map(([, context]) => context);
}

beforeEach(() => {
  for (const log of Object.values(mockLogger)) {
    log.mockReset();
  }
  state.session = USER_SESSION;
  state.member = null;
  state.orgContextReads = 0;
  hookStore.entries.length = 0;
  origins.length = 0;
  received.length = 0;
  timeline.length = 0;
  mockGetSession.mockReset();
  mockGetSession.mockImplementation(
    async (args: { query?: { disableCookieCache?: boolean } }) =>
      args.query?.disableCookieCache === true ? state.session : CACHED_SESSION,
  );
  enqueueJob.mockReset();
  enqueueJob.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    timeline.push("enqueued");
    return { outboxId: "outbox-1", duplicate: false };
  });
  runSpy.mockReset();
  runSpy.mockResolvedValue({ success: true });
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("runCommand on a self command: the context", () => {
  it("a user without an active organization runs it with a frozen self context", async () => {
    const result = await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(result).toEqual({ success: true });
    expect(runInputs()).toStrictEqual([{ name: "Ann" }]);
    expect(runContexts()).toStrictEqual([USER_CONTEXT]);
    expect(Object.isFrozen(runContexts()[0])).toBe(true);
  });

  it("a member of an active organization gets the same context and the organization is never resolved", async () => {
    state.session = {
      user: { id: "u-1", role: "user" },
      session: { activeOrganizationId: "org-1" },
    };
    state.member = { role: "owner", organization: { timezone: null } };

    const result = await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(result).toEqual({ success: true });
    expect(runContexts()).toStrictEqual([USER_CONTEXT]);
    expect(state.orgContextReads).toBe(0);
  });

  it("no session returns core.session-expired and runs neither hooks nor run", async () => {
    state.session = null;
    const before = vi.fn<LooseBefore>();
    register("account.x", "legal", {
      id: "legal.reserved-names",
      scope: "self",
      before,
    });

    const result = await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(result).toEqual(SESSION_EXPIRED);
    expect(before).not.toHaveBeenCalled();
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("no session is reported before an invalid input", async () => {
    state.session = null;

    const result = await runCommand(selfCommand, { name: "" }, undefined);

    expect(result).toEqual(SESSION_EXPIRED);
  });

  it("a second call after sign-out is refused", async () => {
    const first = await runCommand(selfCommand, { name: "Ann" }, undefined);
    state.session = null;
    const second = await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(first).toEqual({ success: true });
    expect(second).toEqual(SESSION_EXPIRED);
    expect(runSpy).toHaveBeenCalledTimes(1);
  });

  it("a failing session read returns the failure code and never runs", async () => {
    mockGetSession.mockRejectedValue(new Error("database unavailable"));

    const result = await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(result).toEqual(SAVE_FAILED);
    expect(loggedErrors()).toEqual([
      ["account.name-save-failed", "Error", "database unavailable"],
    ]);
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("an invalid input returns the invalid input code and runs neither hooks nor run", async () => {
    const before = vi.fn<LooseBefore>();
    register("account.x", "legal", {
      id: "legal.reserved-names",
      scope: "self",
      before,
    });

    const result = await runCommand(selfCommand, { name: "  " }, undefined);

    expect(result).toEqual({
      success: false,
      code: "account.name-invalid",
      error: "Enter your full name (1 to 100 characters).",
    });
    expect(before).not.toHaveBeenCalled();
    expect(runSpy).not.toHaveBeenCalled();
  });
});

describe("runCommand on a self command: service mode", () => {
  beforeEach(() => {
    state.session = {
      user: { id: "sa-1", role: "superadmin" },
      session: { activeOrganizationId: "org-B" },
    };
  });

  it.each([
    ["no confirmation", undefined],
    [
      "a stale confirmation of another organization",
      { serviceModeConfirmed: true, organizationId: "org-X" },
    ],
    [
      "a confirmation of the entered organization",
      { serviceModeConfirmed: true, organizationId: "org-B" },
    ],
    ["a null confirmation", null],
  ])(
    "a superadmin inside org-B runs it with %s",
    async (_case, confirmation) => {
      const result = await runCommand(
        selfCommand,
        { name: "Ann" },
        confirmation,
      );

      expect(result).toEqual({ success: true });
      expect(runContexts()).toStrictEqual([
        {
          scope: "self",
          userId: "sa-1",
          userRole: "superadmin",
          impersonatedBy: null,
        },
      ]);
    },
  );
});

describe("runCommand on a self command: impersonation", () => {
  beforeEach(() => {
    state.session = IMPERSONATED_SESSION;
  });

  it("a blocked command returns core.impersonation-blocked and runs neither hooks nor run", async () => {
    const before = vi.fn<LooseBefore>();
    register("account.blocked", "legal", {
      id: "legal.blocked",
      scope: "self",
      before,
    });

    const result = await runCommand(blockedCommand, { name: "Ann" }, undefined);

    expect(result).toEqual({
      success: false,
      code: "core.impersonation-blocked",
      error:
        "This action is not available while you act as another user. Return to your own account first.",
    });
    expect(before).not.toHaveBeenCalled();
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("the impersonation block comes before the input check", async () => {
    const result = await runCommand(blockedCommand, { name: "" }, undefined);

    expect(result).toMatchObject({ code: "core.impersonation-blocked" });
  });

  it("a blocked command runs for the user themselves", async () => {
    state.session = USER_SESSION;

    const result = await runCommand(blockedCommand, { name: "Ann" }, undefined);

    expect(result).toEqual({ success: true });
    expect(runContexts()).toStrictEqual([USER_CONTEXT]);
  });

  it("an allowed command runs with the impersonator in the context", async () => {
    const result = await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(result).toEqual({ success: true });
    expect(runContexts()).toStrictEqual([
      {
        scope: "self",
        userId: "u-1",
        userRole: "user",
        impersonatedBy: "a-1",
      },
    ]);
  });
});

describe("runCommand on a self command: module checks come before the session", () => {
  it("a disabled module is refused with a warning and no session read", async () => {
    const result = await runCommand(
      disabledModuleCommand,
      { name: "Ann" },
      undefined,
    );

    expect(result).toEqual({ success: false, error: "Invoice failed" });
    expect(mockLogger.warn).toHaveBeenCalledWith("Invoice failed", {
      err: expect.objectContaining({ name: "ModuleDisabledError" }),
    });
    expect(mockGetSession).not.toHaveBeenCalled();
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("a command its module does not declare is refused without a session read", async () => {
    const result = await runCommand(
      undeclaredCommand,
      { name: "Ann" },
      undefined,
    );

    expect(result).toEqual(SAVE_FAILED);
    expect(loggedErrors()).toEqual([
      [
        "account.name-save-failed",
        "CommandError",
        "command not declared by module account: account.undeclared",
      ],
    ]);
    expect(mockGetSession).not.toHaveBeenCalled();
    expect(runSpy).not.toHaveBeenCalled();
  });
});

describe("runCommand on a self command: before hooks", () => {
  function selfHook(before: LooseBefore, id = "legal.reserved-names"): void {
    register("account.x", "legal", { id, scope: "self", before });
  }

  it("a self hook gets the parsed input and the frozen self context, and its input reaches run", async () => {
    const before = vi.fn<LooseBefore>(() => ({ name: "Ann B." }));
    selfHook(before);

    const result = await runCommand(selfCommand, { name: " Ann " }, undefined);

    expect(result).toEqual({ success: true });
    expect(before.mock.calls).toStrictEqual([[{ name: "Ann" }, USER_CONTEXT]]);
    expect(Object.isFrozen(before.mock.calls[0]?.[1])).toBe(true);
    expect(runInputs()).toStrictEqual([{ name: "Ann B." }]);
  });

  it("run gets the re-parsed output of the hook, not its raw input", async () => {
    selfHook(() => ({ name: "  Ann B.  " }));

    await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(runInputs()).toStrictEqual([{ name: "Ann B." }]);
  });

  it("a hook that returns nothing keeps the input for the next hook", async () => {
    const second = vi.fn<LooseBefore>(() => ({ name: "Ann C." }));
    selfHook(() => undefined, "legal.a-watch");
    selfHook(second, "legal.b-rename");

    await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(second.mock.calls[0]?.[0]).toStrictEqual({ name: "Ann" });
    expect(runInputs()).toStrictEqual([{ name: "Ann C." }]);
  });

  it("a hook that throws a coded error refuses the command with its code", async () => {
    selfHook(() => {
      throw codedError("legal.name-reserved");
    });

    const result = await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(result).toMatchObject({
      success: false,
      code: "legal.name-reserved",
    });
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("a hook that returns invalid input fails the command and never reaches run", async () => {
    selfHook(() => ({ name: "" }));

    const result = await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(result).toEqual(SAVE_FAILED);
    expect(loggedErrors()).toEqual([
      [
        "account.name-save-failed",
        "CommandError",
        "before hooks returned invalid input for account.x",
      ],
    ]);
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("a self hook of a disabled module is skipped and an enabled one still runs", async () => {
    const skipped = vi.fn<LooseBefore>(() => ({ name: "Ghost" }));
    register("account.x", "ghost", {
      id: "ghost.rename",
      scope: "self",
      before: skipped,
    });
    selfHook((input) => ({ name: `${(input as { name: string }).name} B.` }));

    const result = await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(result).toEqual({ success: true });
    expect(skipped).not.toHaveBeenCalled();
    expect(runInputs()).toStrictEqual([{ name: "Ann B." }]);
  });

  it("an organization hook of a disabled module is skipped too and does not fail the command", async () => {
    const skipped = vi.fn<LooseBefore>();
    register("account.x", "ghost", { id: "ghost.x", before: skipped });

    const result = await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(result).toEqual({ success: true });
    expect(skipped).not.toHaveBeenCalled();
  });
});

describe("runCommand: a hook whose scope does not match the command", () => {
  it.each([
    ["alone", false],
    ["next to a matching self hook", true],
  ])(
    "an organization hook on a self command, %s, fails the command",
    async (_case, withSelfHook) => {
      const before = vi.fn<LooseBefore>();
      const matching = vi.fn<LooseBefore>();
      if (withSelfHook) {
        register("account.x", "legal", {
          id: "legal.a-self",
          scope: "self",
          before: matching,
        });
      }
      register("account.x", "legal", { id: "legal.x", before });

      const result = await runCommand(selfCommand, { name: "Ann" }, undefined);

      expect(result).toEqual(SAVE_FAILED);
      expect(loggedErrors()).toEqual([
        [
          "account.name-save-failed",
          "CommandError",
          "command hook legal.x is an organization hook; account.x is a self command",
        ],
      ]);
      expect(matching).not.toHaveBeenCalled();
      expect(before).not.toHaveBeenCalled();
      expect(runSpy).not.toHaveBeenCalled();
    },
  );

  it.each([
    [
      "member" as const,
      "users.ban",
      "command hook legal.y is a self hook; users.ban is not a self command",
    ],
    [
      "module" as const,
      "users.suspend",
      "command hook legal.y is a self hook; users.suspend is not a self command",
    ],
    [
      "global-admin" as const,
      "users.remove",
      "command hook legal.y is a self hook; users.remove is not a self command",
    ],
  ])(
    "a self hook on a %s command fails the command",
    async (access, key, message) => {
      state.session = {
        user: { id: "a-9", role: "admin" },
        session: { activeOrganizationId: "org-1" },
      };
      state.member = { role: "owner", organization: { timezone: null } };
      const before = vi.fn<LooseBefore>();
      register(key, "legal", { id: "legal.y", scope: "self", before });

      const result = await runCommand(
        organizationCommand(key, access),
        { name: "Ann" },
        undefined,
      );

      expect(result).toEqual({
        success: false,
        code: "users.ban-failed",
        error: "Could not suspend the account",
      });
      expect(loggedErrors()).toEqual([
        ["users.ban-failed", "CommandError", message],
      ]);
      expect(before).not.toHaveBeenCalled();
      expect(runSpy).not.toHaveBeenCalled();
    },
  );
});

describe("runCommand on a self command: events", () => {
  it("a recorded user event is emitted with the user origin after success", async () => {
    runSpy.mockImplementation(async (_input, _context, emit) => {
      emit("account.profile-updated", PROFILE);
      timeline.push("run returns");
      return { success: true };
    });

    const result = await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(result).toEqual({ success: true });
    expect(origins).toStrictEqual([
      { organizationId: null, actorUserId: "u-1", impersonatedBy: null },
    ]);
    expect(received).toStrictEqual([PROFILE_EVENT]);
    expect(timeline).toEqual([
      "run returns",
      "plain account.profile-updated",
      "enqueued",
    ]);
    expect(enqueueJob.mock.calls[0]?.[3]?.tx).toBeUndefined();
  });

  it("an event recorded while impersonating names the impersonator", async () => {
    state.session = IMPERSONATED_SESSION;
    runSpy.mockImplementation(async (_input, _context, emit) => {
      emit("account.profile-updated", PROFILE);
      return { success: true };
    });

    await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(origins).toStrictEqual([
      { organizationId: null, actorUserId: "u-1", impersonatedBy: "a-1" },
    ]);
  });

  it.each([
    ["without tx", undefined],
    ["with tx", { tx: "tx-1" }],
  ])(
    "an organization event recorded %s is refused and nothing is emitted",
    async (_case, options) => {
      let seen: unknown;
      runSpy.mockImplementation(async (_input, _context, emit) => {
        emit("account.profile-updated", PROFILE);
        try {
          await emit(
            "organizations.timezone-changed",
            { previous: null, timezone: "Europe/Warsaw" },
            options,
          );
        } catch (error) {
          seen = error;
          throw error;
        }
        return { success: true };
      });

      const result = await runCommand(mixedCommand, { name: "Ann" }, undefined);

      expect(seen).toMatchObject({
        name: "CommandError",
        message:
          "self command account.mixed may emit only user events: organizations.timezone-changed",
      });
      expect(result).toEqual(SAVE_FAILED);
      expect(origins).toEqual([]);
      expect(received).toEqual([]);
      expect(enqueueJob).not.toHaveBeenCalled();
    },
  );

  describe.each([
    ["another user", USER_SESSION, { userId: "u-2", fields: ["name"] }],
    [
      "the impersonator",
      IMPERSONATED_SESSION,
      { userId: "a-1", fields: ["name"] },
    ],
    ["no user", USER_SESSION, { fields: ["name"] }],
  ])("a user event about %s", (_subject, session, payload) => {
    const REFUSAL = {
      name: "CommandError",
      message:
        "self command account.x cannot emit account.profile-updated about another user",
    };

    beforeEach(() => {
      state.session = session;
    });

    it("is refused at the emit and the events recorded before it are dropped", async () => {
      let seen: unknown;
      runSpy.mockImplementation(async (_input, _context, emit) => {
        emit("account.profile-updated", PROFILE);
        try {
          void emit("account.profile-updated", payload);
        } catch (error) {
          seen = error;
          throw error;
        }
        return { success: true };
      });

      const result = await runCommand(selfCommand, { name: "Ann" }, undefined);

      expect(seen).toMatchObject(REFUSAL);
      expect(result).toEqual(SAVE_FAILED);
      expect(origins).toEqual([]);
      expect(received).toEqual([]);
      expect(enqueueJob).not.toHaveBeenCalled();
    });

    it("is refused at the emit with tx before anything is enqueued", async () => {
      let seen: unknown;
      runSpy.mockImplementation(async (_input, _context, emit) => {
        try {
          await emit("account.profile-updated", payload, { tx: "tx-1" });
        } catch (error) {
          seen = error;
          throw error;
        }
        return { success: true };
      });

      const result = await runCommand(selfCommand, { name: "Ann" }, undefined);

      expect(seen).toMatchObject(REFUSAL);
      expect(result).toEqual(SAVE_FAILED);
      expect(origins).toEqual([]);
      expect(received).toEqual([]);
      expect(enqueueJob).not.toHaveBeenCalled();
    });
  });

  it("a user event the command does not declare is refused", async () => {
    runSpy.mockImplementation(async (_input, _context, emit) => {
      emit("account.password-changed", {
        userId: "u-1",
        method: "change",
        otherSessionsRevoked: true,
      });
      return { success: true };
    });

    const result = await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(result).toEqual(SAVE_FAILED);
    expect(loggedErrors()).toEqual([
      [
        "account.name-save-failed",
        "CommandError",
        "command account.x does not declare event account.password-changed",
      ],
    ]);
    expect(origins).toEqual([]);
  });

  it("a run that returns a failure emits nothing", async () => {
    runSpy.mockImplementation(async (_input, _context, emit) => {
      emit("account.profile-updated", PROFILE);
      return failure("account.name-save-failed");
    });

    const result = await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(runSpy).toHaveBeenCalledTimes(1);
    expect(result).toEqual(SAVE_FAILED);
    expect(origins).toEqual([]);
    expect(received).toEqual([]);
  });

  it("a run that throws emits nothing", async () => {
    runSpy.mockImplementation(async (_input, _context, emit) => {
      emit("account.profile-updated", PROFILE);
      throw new Error("write failed");
    });

    const result = await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(runSpy).toHaveBeenCalledTimes(1);
    expect(result).toEqual(SAVE_FAILED);
    expect(origins).toEqual([]);
    expect(received).toEqual([]);
  });
});

describe("runCommand on a self command: emit with tx", () => {
  function emitInTransaction(result: OperationResult<unknown>): void {
    runSpy.mockImplementation(async (_input, _context, emit) => {
      await emit("account.profile-updated", PROFILE, { tx: "tx-1" });
      timeline.push("run returns");
      return result;
    });
  }

  it("enqueues through the transaction before run returns and runs the plain subscriber once after success", async () => {
    emitInTransaction({ success: true });

    const result = await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(result).toEqual({ success: true });
    expect(origins).toStrictEqual([
      { organizationId: null, actorUserId: "u-1", impersonatedBy: null },
    ]);
    expect(enqueueJob.mock.calls).toStrictEqual([
      [
        { organizationId: null, actorUserId: "u-1", serviceMode: false },
        "legal.profile",
        { subject: "u-1" },
        { tx: "tx-1", jobKey: "profile-u-1" },
      ],
    ]);
    expect(received).toStrictEqual([PROFILE_EVENT]);
    expect(timeline).toEqual([
      "enqueued",
      "run returns",
      "plain account.profile-updated",
    ]);
  });

  it("a failure returned after the emit runs no plain subscriber", async () => {
    emitInTransaction(failure("account.name-save-failed"));

    const result = await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(result).toEqual(SAVE_FAILED);
    expect(timeline).toEqual(["enqueued", "run returns"]);
  });

  it("a failing enqueue rejects the emit and fails the command", async () => {
    const rejection = new JobPayloadError("payload does not match");
    enqueueJob.mockRejectedValue(rejection);
    let seen: unknown;
    runSpy.mockImplementation(async (_input, _context, emit) => {
      try {
        await emit("account.profile-updated", PROFILE, { tx: "tx-1" });
      } catch (error) {
        seen = error;
        throw error;
      }
      return { success: true };
    });

    const result = await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(seen).toBe(rejection);
    expect(result).toEqual(SAVE_FAILED);
    expect(received).toEqual([]);
  });
});

describe("runCommand on a self command: the dev console trace", () => {
  interface CommandRecord {
    steps: { name: string; changed?: boolean }[];
    [field: string]: unknown;
  }

  const records: CommandRecord[] = [];

  beforeEach(() => {
    records.length = 0;
    installDevtoolsSink(
      {
        record: (kind, data) => {
          if (kind === "command") {
            records.push(data as CommandRecord);
          }
        },
      },
      () => undefined,
    );
  });

  it("records the self steps without confirmation, permission and organization", async () => {
    state.session = {
      user: { id: "sa-1", role: "superadmin" },
      session: { activeOrganizationId: "org-B" },
    };
    register("account.x", "legal", {
      id: "legal.reserved-names",
      scope: "self",
      before: () => ({ name: "Ann B." }),
    });
    runSpy.mockImplementation(async (_input, _context, emit) => {
      emit("account.profile-updated", {
        userId: "sa-1",
        fields: ["name"],
      });
      return { success: true };
    });

    await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(records).toHaveLength(1);
    expect(records[0]?.steps.map(({ name }) => name)).toEqual([
      "module-enabled",
      "declared",
      "session",
      "parse",
      "hook:legal.reserved-names",
      "reparse",
      "run",
      "event:account.profile-updated",
    ]);
    expect(records[0]).toMatchObject({
      key: "account.x",
      input: { name: "Ann" },
      permission: null,
      serviceMode: false,
      organizationId: null,
      userId: "sa-1",
      success: true,
      failedAt: null,
    });
  });

  it.each([
    ["no confirmation", undefined],
    [
      "a confirmation of the entered organization",
      { serviceModeConfirmed: true, organizationId: "org-B" },
    ],
  ])(
    "a success with %s is recorded as self access without a passed confirmation",
    async (_case, confirmation) => {
      state.session = {
        user: { id: "sa-1", role: "superadmin" },
        session: { activeOrganizationId: "org-B" },
      };

      await runCommand(selfCommand, { name: "Ann" }, confirmation);

      expect(records).toHaveLength(1);
      expect(records[0]).toMatchObject({
        access: "self",
        confirmationPassed: false,
        success: true,
      });
    },
  );

  it("a missing session is recorded as the failing step", async () => {
    state.session = null;

    await runCommand(selfCommand, { name: "Ann" }, undefined);

    expect(records[0]?.steps.map(({ name }) => name)).toEqual([
      "module-enabled",
      "declared",
      "session",
    ]);
    expect(records[0]).toMatchObject({
      failedAt: "session",
      success: false,
      code: "core.session-expired",
      organizationId: null,
      userId: null,
    });
  });
});
