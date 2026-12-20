// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { OperationResult } from "@/shared/types/common";
import type * as CommandErrorsModule from "../command-errors";
import type * as DefineCommandModule from "../define-command";
import type * as RunCommandModule from "../run-command";
import type { CommandSchema } from "../define-command";
import { createIntlMock } from "./intl-fixture";

const { mockGetOrgContext, mockGetAdminUser, mockLogger, intl } = vi.hoisted(
  () => ({
    mockGetOrgContext: vi.fn(),
    mockGetAdminUser: vi.fn(),
    mockLogger: {
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    },
    intl: {
      locale: "en" as "en" | "pl",
      failTranslations: false,
      translationCalls: 0,
    },
  }),
);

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
  getAdminUserOrNull: () => mockGetAdminUser(),
}));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: vi.fn(),
}));
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));
vi.mock("@/modules.client.generated", () => ({
  authClientPlugins: [],
  gatoBranding: {},
  clientModules: [
    {
      key: "users",
      nav: [],
      routePrefixes: [],
      commands: [
        "users.act",
        "users.denied",
        "users.invalid",
        "users.throws",
        "users.legacy",
        "users.legacy-domain",
        "users.shaped-domain",
        "users.shaped-message",
        "users.translate",
        "users.redirect",
        "users.worker",
        "users.callback",
        "users.callback-garbage",
        "users.callback-logged",
        "users.missing-message",
        "users.legacy-invalid",
        "users.coded-denied",
        "users.coded-admin",
      ],
      permissions: {
        "users.manage": { defaultRoles: ["owner"], labelKey: "manage" },
      },
    },
    {
      key: "organizations",
      nav: [],
      routePrefixes: [],
      commands: ["organizations.set-timezone"],
    },
  ],
}));
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("@/modules.client.generated")).clientModules,
}));

let CommandError: typeof DefineCommandModule.CommandError;
let defineCommand: typeof DefineCommandModule.defineCommand;
let runCommand: typeof RunCommandModule.runCommand;
let codedError: typeof CommandErrorsModule.codedError;
let DomainError: typeof import("@/shared/utils/error-handling").DomainError;
let ServiceModeConfirmationError: typeof import("@/shared/lib/auth/service-mode").ServiceModeConfirmationError;
let WorkerUnavailableError: typeof import("@/shared/lib/jobs/worker-unavailable-error").WorkerUnavailableError;

const ID = "11111111-1111-4111-8111-111111111111";
const INPUT: CommandSchema = z.object({ id: z.uuid() });
const runSpy = vi.fn<() => Promise<OperationResult<unknown>>>();

function memberContext(overrides: Partial<OrgContext> = {}): OrgContext {
  return {
    userId: "user-1",
    organizationId: "org-a",
    orgRole: "member",
    memberRole: "member",
    userRole: "user",
    serviceMode: false,
    timezone: "UTC",
    impersonatedBy: null,
    ...overrides,
  };
}

function serviceContext(): OrgContext {
  return memberContext({
    userId: "super-1",
    orgRole: "owner",
    memberRole: "owner",
    userRole: "superadmin",
    serviceMode: true,
  });
}

function coded(key: string, extra: Record<string, unknown> = {}) {
  return defineCommand({
    key,
    module: "users",
    access: "member",
    input: INPUT,
    failureCode: "users.ban-failed",
    run: () => runSpy(),
    ...extra,
  });
}

beforeEach(async () => {
  vi.resetModules();
  ({ CommandError, defineCommand } = await import("../define-command"));
  ({ runCommand } = await import("../run-command"));
  ({ codedError } = await import("../command-errors"));
  ({ DomainError } = await import("@/shared/utils/error-handling"));
  ({ ServiceModeConfirmationError } =
    await import("@/shared/lib/auth/service-mode"));
  ({ WorkerUnavailableError } =
    await import("@/shared/lib/jobs/worker-unavailable-error"));
  intl.locale = "en";
  intl.failTranslations = false;
  intl.translationCalls = 0;
  mockGetOrgContext.mockReset();
  mockGetOrgContext.mockImplementation(async () => memberContext());
  mockGetAdminUser.mockReset();
  mockGetAdminUser.mockResolvedValue(null);
  runSpy.mockReset();
  runSpy.mockResolvedValue({ success: true });
});

describe("defineCommand error codes", () => {
  it("rejects a failureCode owned by another module", () => {
    expect(() =>
      defineCommand({
        key: "users.act",
        module: "users",
        access: "member",
        input: INPUT,
        failureCode: "organizations.accept-failed",
        run: () => runSpy(),
      }),
    ).toThrow(CommandError);
    expect(() =>
      defineCommand({
        key: "users.act",
        module: "users",
        access: "member",
        input: INPUT,
        failureCode: "organizations.accept-failed",
        run: () => runSpy(),
      }),
    ).toThrow(/not owned by module users/);
  });

  it("rejects a deniedCode owned by another module", () => {
    expect(() =>
      coded("users.act", { deniedCode: "organizations.accept-failed" }),
    ).toThrow(CommandError);
  });

  it("accepts a core failureCode for any module", () => {
    expect(() =>
      coded("users.act", { failureCode: "core.invalid-input" }),
    ).not.toThrow();
  });

  it("accepts the module's own failureCode", () => {
    expect(() => coded("users.act")).not.toThrow();
  });

  it("rejects a code that is not shaped like <owner>.<kebab-name>", () => {
    expect(() => coded("users.act", { failureCode: "users." })).toThrow(
      CommandError,
    );
    expect(() => coded("users.act", { failureCode: "Nie udało się" })).toThrow(
      CommandError,
    );
  });

  it("rejects a command with neither failureCode nor failureMessage", () => {
    expect(() =>
      defineCommand({
        key: "users.act",
        module: "users",
        access: "member",
        input: INPUT,
        run: () => runSpy(),
      } as never),
    ).toThrow(CommandError);
  });

  it("names the command in the missing failure message error", () => {
    expect(() =>
      defineCommand({
        key: "users.act",
        module: "users",
        access: "member",
        input: INPUT,
        run: () => runSpy(),
      } as never),
    ).toThrow("command users.act needs failureCode or failureMessage");
  });

  it("still accepts a legacy command with only failureMessage", () => {
    expect(() =>
      defineCommand({
        key: "users.act",
        module: "users",
        access: "member",
        input: INPUT,
        failureMessage: "Nie udało się",
        run: () => runSpy(),
      }),
    ).not.toThrow();
  });
});

describe("runCommand error codes", () => {
  it("invalid input uses invalidInputCode and translates it to English", async () => {
    const command = defineCommand({
      key: "organizations.set-timezone",
      module: "organizations",
      access: "member",
      input: INPUT,
      failureCode: "organizations.accept-failed",
      invalidInputCode: () => "organizations.timezone-invalid",
      run: () => runSpy(),
    });

    const result = await runCommand(command, { id: "not-a-uuid" }, undefined);

    expect(result).toEqual({
      success: false,
      code: "organizations.timezone-invalid",
      error: "Invalid time zone",
    });
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("invalid input uses invalidInputCode and translates it to Polish", async () => {
    intl.locale = "pl";
    const command = defineCommand({
      key: "organizations.set-timezone",
      module: "organizations",
      access: "member",
      input: INPUT,
      failureCode: "organizations.accept-failed",
      invalidInputCode: () => "organizations.timezone-invalid",
      run: () => runSpy(),
    });

    const result = await runCommand(command, { id: "x" }, undefined);

    expect(result).toEqual({
      success: false,
      code: "organizations.timezone-invalid",
      error: "Nieprawidłowa strefa czasowa",
    });
  });

  it("invalid input without invalidInputCode falls back to failureCode", async () => {
    const result = await runCommand(
      coded("users.invalid"),
      { id: "x" },
      undefined,
    );

    expect(result).toEqual({
      success: false,
      code: "users.ban-failed",
      error: "Could not suspend the account",
    });
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("invalid input of a legacy command without invalidInputMessage returns its failureMessage without logging an error", async () => {
    const command = defineCommand({
      key: "users.legacy-invalid",
      module: "users",
      access: "member",
      input: INPUT,
      failureMessage: "Nie udało się",
      run: () => runSpy(),
    });

    const result = await runCommand(command, { id: "x" }, undefined);

    expect(result).toEqual({ success: false, error: "Nie udało się" });
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("a missing permission without deniedCode falls back to the coded failureCode", async () => {
    const command = coded("users.coded-denied", {
      permission: "users.manage",
    });

    const result = await runCommand(command, { id: ID }, undefined);

    expect(result).toEqual({
      success: false,
      code: "users.ban-failed",
      error: "Could not suspend the account",
    });
  });

  it("a global-admin command refused for a non-admin falls back to the coded failureCode", async () => {
    const command = coded("users.coded-admin", { access: "global-admin" });

    const result = await runCommand(command, { id: ID }, undefined);

    expect(result).toEqual({
      success: false,
      code: "users.ban-failed",
      error: "Could not suspend the account",
    });
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("a command that throws codedError returns that code translated", async () => {
    runSpy.mockRejectedValue(codedError("core.denied"));

    const result = await runCommand(
      coded("users.throws"),
      { id: ID },
      undefined,
    );

    expect(result).toEqual({
      success: false,
      code: "core.denied",
      error: "You do not have permission",
    });
  });

  it("an unexpected error returns the translated failureCode", async () => {
    runSpy.mockRejectedValue(new Error("boom"));

    const result = await runCommand(
      coded("users.throws"),
      { id: ID },
      undefined,
    );

    expect(result).toEqual({
      success: false,
      code: "users.ban-failed",
      error: "Could not suspend the account",
    });
  });

  it("a missing permission returns the translated deniedCode", async () => {
    const command = coded("users.denied", {
      permission: "users.manage",
      deniedCode: "core.denied",
    });

    const result = await runCommand(command, { id: ID }, undefined);

    expect(result).toEqual({
      success: false,
      code: "core.denied",
      error: "You do not have permission",
    });
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("a legacy command keeps its failureMessage and gets no code", async () => {
    runSpy.mockRejectedValue(new Error("boom"));
    const command = defineCommand({
      key: "users.legacy",
      module: "users",
      access: "member",
      input: INPUT,
      failureMessage: "Nie udało się",
      run: () => runSpy(),
    });

    const result = await runCommand(command, { id: ID }, undefined);

    expect(result).toEqual({ success: false, error: "Nie udało się" });
    expect(result).not.toHaveProperty("code");
  });

  it("a legacy DomainError keeps its text without a code", async () => {
    runSpy.mockRejectedValue(new DomainError("Brak dostępu"));
    const command = defineCommand({
      key: "users.legacy-domain",
      module: "users",
      access: "member",
      input: INPUT,
      failureMessage: "Nie udało się",
      run: () => runSpy(),
    });

    const result = await runCommand(command, { id: ID }, undefined);

    expect(result).toEqual({ success: false, error: "Brak dostępu" });
    expect(result).not.toHaveProperty("code");
  });

  it("a legacy DomainError shaped like a code is neither coded nor translated", async () => {
    runSpy.mockRejectedValue(new DomainError("users.self"));
    const command = defineCommand({
      key: "users.shaped-domain",
      module: "users",
      access: "member",
      input: INPUT,
      failureMessage: "Nie udało się",
      run: () => runSpy(),
    });

    const result = await runCommand(command, { id: ID }, undefined);

    expect(result).toEqual({ success: false, error: "users.self" });
    expect(result).not.toHaveProperty("code");
    expect(intl.translationCalls).toBe(0);
  });

  it("a legacy failureMessage shaped like a code is neither coded nor translated", async () => {
    runSpy.mockRejectedValue(new Error("boom"));
    const command = defineCommand({
      key: "users.shaped-message",
      module: "users",
      access: "member",
      input: INPUT,
      failureMessage: "users.ban",
      run: () => runSpy(),
    });

    const result = await runCommand(command, { id: ID }, undefined);

    expect(result).toEqual({ success: false, error: "users.ban" });
    expect(result).not.toHaveProperty("code");
    expect(intl.translationCalls).toBe(0);
  });

  it("translateResult runs after the default resolver and its output is returned", async () => {
    runSpy.mockRejectedValue(codedError("core.denied"));
    const seen: unknown[] = [];
    const command = coded("users.translate", {
      translateResult: async <T extends OperationResult<unknown>>(
        result: T,
      ) => {
        seen.push(result);
        return { ...result, error: `[${result.error}]` };
      },
    });

    const result = await runCommand(command, { id: ID }, undefined);

    expect(seen).toEqual([
      {
        success: false,
        code: "core.denied",
        error: "You do not have permission",
      },
    ]);
    expect(result).toEqual({
      success: false,
      code: "core.denied",
      error: "[You do not have permission]",
    });
  });

  it("rethrows a NEXT_REDIRECT error", async () => {
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });
    runSpy.mockRejectedValue(redirect);

    await expect(
      runCommand(coded("users.redirect"), { id: ID }, undefined),
    ).rejects.toBe(redirect);
  });

  it("rethrows WorkerUnavailableError", async () => {
    const unavailable = new WorkerUnavailableError("next");
    runSpy.mockRejectedValue(unavailable);

    await expect(
      runCommand(coded("users.worker"), { id: ID }, undefined),
    ).rejects.toBe(unavailable);
  });

  it("logs an error once and keeps the code as text when the message is missing", async () => {
    const command = coded("users.missing-message", {
      failureCode: "users.no-such-message",
    });
    runSpy.mockResolvedValue({
      success: false,
      code: "users.no-such-message",
      error: "users.no-such-message",
    });

    const result = await runCommand(command, { id: ID }, undefined);

    expect(result).toEqual({
      success: false,
      code: "users.no-such-message",
      error: "users.no-such-message",
    });
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mockLogger.error.mock.calls[0])).toContain(
      "users.no-such-message",
    );
  });
});

describe("runCommand callback codes", () => {
  it("a callback code of another module is replaced by failureCode and logged once", async () => {
    const command = coded("users.callback", {
      invalidInputCode: () => "organizations.timezone-invalid",
    });

    const result = await runCommand(command, { id: "x" }, undefined);

    expect(result).toEqual({
      success: false,
      code: "users.ban-failed",
      error: "Could not suspend the account",
    });
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
  });

  it("a callback code with a wrong shape is replaced by failureCode and logged once", async () => {
    const command = coded("users.callback-garbage", {
      invalidInputCode: () => "Nieprawidłowe dane",
    });

    const result = await runCommand(command, { id: "x" }, undefined);

    expect(result).toEqual({
      success: false,
      code: "users.ban-failed",
      error: "Could not suspend the account",
    });
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
  });

  it("a rejected callback code is logged with the command key and the code as context", async () => {
    const command = coded("users.callback-logged", {
      invalidInputCode: () => "Nieprawidłowe dane",
    });

    await runCommand(command, { id: "x" }, undefined);

    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "invalid input code rejected for users.callback-logged: Nieprawidłowe dane",
      { code: "Nieprawidłowe dane" },
    );
  });

  it("a valid callback code does not log", async () => {
    const command = coded("users.callback", {
      invalidInputCode: () => "core.invalid-input",
    });

    const result = await runCommand(command, { id: "x" }, undefined);

    expect(result).toEqual({
      success: false,
      code: "core.invalid-input",
      error: "Invalid data",
    });
    expect(mockLogger.error).not.toHaveBeenCalled();
  });
});

describe("runCommand service mode codes", () => {
  it("the error class carries the core code", () => {
    expect(new ServiceModeConfirmationError().code).toBe(
      "core.service-mode-confirmation-required",
    );
  });

  it("service mode without a confirmation returns the English message and never runs", async () => {
    mockGetOrgContext.mockImplementation(async () => serviceContext());

    const result = await runCommand(coded("users.act"), { id: ID }, undefined);

    expect(result).toEqual({
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Confirm the change in service mode",
    });
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("service mode without a confirmation returns the Polish message", async () => {
    intl.locale = "pl";
    mockGetOrgContext.mockImplementation(async () => serviceContext());

    const result = await runCommand(coded("users.act"), { id: ID }, undefined);

    expect(result).toEqual({
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Potwierdź zmianę w trybie serwisowym",
    });
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("a confirmation for another organization gets the same result", async () => {
    mockGetOrgContext.mockImplementation(async () => serviceContext());

    const result = await runCommand(
      coded("users.act"),
      { id: ID },
      { serviceModeConfirmed: true, organizationId: "org-b" },
    );

    expect(result).toEqual({
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Confirm the change in service mode",
    });
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("a stale confirmation outside service mode is refused with the same code", async () => {
    const result = await runCommand(
      coded("users.act"),
      { id: ID },
      { serviceModeConfirmed: true, organizationId: "org-b" },
    );

    expect(result).toEqual({
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Confirm the change in service mode",
    });
    expect(runSpy).not.toHaveBeenCalled();
  });

  it("the active organization's confirmation runs the command", async () => {
    mockGetOrgContext.mockImplementation(async () => serviceContext());

    const result = await runCommand(
      coded("users.act"),
      { id: ID },
      { serviceModeConfirmed: true, organizationId: "org-a" },
    );

    expect(result).toEqual({ success: true });
    expect(runSpy).toHaveBeenCalledTimes(1);
  });
});
