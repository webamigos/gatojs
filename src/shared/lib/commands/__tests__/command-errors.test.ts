// @vitest-environment node
import { test as propertyTest } from "@fast-check/vitest";
import fc from "fast-check";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createIntlMock } from "./intl-fixture";

const { mockLogger, intl } = vi.hoisted(() => ({
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  intl: {
    locale: "en" as "en" | "pl",
    failTranslations: false,
    translationCalls: 0,
  },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("next-intl/server", () => createIntlMock(intl));

import { DomainError } from "@/shared/utils/error-handling";
import {
  codedError,
  failure,
  isDeclaredCodeShape,
  resolveCommandResult,
  translateActionResult,
} from "../command-errors";

beforeEach(() => {
  intl.locale = "en";
  intl.failTranslations = false;
  intl.translationCalls = 0;
});

describe("failure and codedError", () => {
  it("failure builds a failed result whose error is the code", () => {
    expect(failure("users.self")).toEqual({
      success: false,
      code: "users.self",
      error: "users.self",
    });
  });

  it("codedError builds a DomainError carrying the code as code and message", () => {
    const error = codedError("users.self");

    expect(error).toBeInstanceOf(DomainError);
    expect(error.code).toBe("users.self");
    expect(error.message).toBe("users.self");
  });
});

describe("isDeclaredCodeShape", () => {
  it.each([
    ["users.self", "users", true],
    ["users.ban-failed", "users", true],
    ["core.denied", "users", true],
    ["api-keys.limit-reached", "api-keys", true],
    ["organizations.accept-failed", "users", false],
    ["users.", "users", false],
    ["users", "users", false],
    ["billinga", "billing", false],
    ["coredenied", "users", false],
    ["users.Self", "users", false],
    ["users.two words", "users", false],
    ["users.self.deep", "users", false],
    ["usersx.self", "users", false],
    ["", "users", false],
  ])("%s for owner %s is %s", (value, owner, expected) => {
    expect(isDeclaredCodeShape(value, owner)).toBe(expected);
  });

  propertyTest.prop([
    fc.stringMatching(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/),
    fc.stringMatching(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/),
  ])("accepts the owner prefix and core with a kebab name", (owner, name) => {
    expect(isDeclaredCodeShape(`${owner}.${name}`, owner)).toBe(true);
    expect(isDeclaredCodeShape(`core.${name}`, owner)).toBe(true);
  });

  propertyTest.prop([
    fc.stringMatching(/^[a-z][a-z0-9]*$/),
    fc.stringMatching(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/),
  ])("rejects a foreign prefix", (owner, name) => {
    fc.pre(owner !== "core" && owner !== "zzforeign");
    expect(isDeclaredCodeShape(`zzforeign.${name}`, owner)).toBe(false);
  });
});

describe("resolveCommandResult", () => {
  it("translates a core code to English", async () => {
    const result = await resolveCommandResult({
      success: false,
      code: "core.denied",
      error: "core.denied",
    });

    expect(result).toEqual({
      success: false,
      code: "core.denied",
      error: "You do not have permission",
    });
  });

  it("translates a core code to Polish", async () => {
    intl.locale = "pl";

    const result = await resolveCommandResult({
      success: false,
      code: "core.denied",
      error: "core.denied",
    });

    expect(result).toEqual({
      success: false,
      code: "core.denied",
      error: "Brak uprawnień",
    });
  });

  it.each([
    ["en", "Invalid data"],
    ["pl", "Nieprawidłowe dane"],
  ] as const)("translates core.invalid-input in %s", async (locale, text) => {
    intl.locale = locale;

    const result = await resolveCommandResult({
      success: false,
      code: "core.invalid-input",
      error: "core.invalid-input",
    });

    expect(result.error).toBe(text);
  });

  it("translates a module code from the module namespace", async () => {
    intl.locale = "pl";

    const result = await resolveCommandResult({
      success: false,
      code: "organizations.timezone-invalid",
      error: "organizations.timezone-invalid",
    });

    expect(result).toEqual({
      success: false,
      code: "organizations.timezone-invalid",
      error: "Nieprawidłowa strefa czasowa",
    });
  });

  it("returns a result without a code unchanged and never asks for translations", async () => {
    const legacy = { success: false, error: "Nie udało się zapisać" };

    const result = await resolveCommandResult(legacy);

    expect(result).toEqual({
      success: false,
      error: "Nie udało się zapisać",
    });
    expect(intl.translationCalls).toBe(0);
  });

  it("returns a legacy result whose text is shaped like a code unchanged", async () => {
    const result = await resolveCommandResult({
      success: false,
      error: "core.denied",
    });

    expect(result).toEqual({ success: false, error: "core.denied" });
    expect(intl.translationCalls).toBe(0);
  });

  it("returns a successful result unchanged and never asks for translations", async () => {
    const result = await resolveCommandResult({ success: true, data: 1 });

    expect(result).toEqual({ success: true, data: 1 });
    expect(intl.translationCalls).toBe(0);
  });

  it("keeps the code as text and logs once when the message is missing", async () => {
    const result = await resolveCommandResult({
      success: false,
      code: "core.no-such-code",
      error: "core.no-such-code",
    });

    expect(result).toEqual({
      success: false,
      code: "core.no-such-code",
      error: "core.no-such-code",
    });
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mockLogger.error.mock.calls[0])).toContain(
      "core.no-such-code",
    );
  });

  it("keeps the code as text and logs once when translations throw", async () => {
    intl.failTranslations = true;

    const result = await resolveCommandResult({
      success: false,
      code: "core.denied",
      error: "core.denied",
    });

    expect(result).toEqual({
      success: false,
      code: "core.denied",
      error: "core.denied",
    });
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mockLogger.error.mock.calls[0])).toContain(
      "core.denied",
    );
  });

  it("sets error to the code when the message is missing and the result has no error", async () => {
    const result = await resolveCommandResult({
      success: false,
      code: "core.no-such-code",
    });

    expect(result).toEqual({
      success: false,
      code: "core.no-such-code",
      error: "core.no-such-code",
    });
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
  });

  it("sets error to the code when translations throw and the result has no error", async () => {
    intl.failTranslations = true;

    const result = await resolveCommandResult({
      success: false,
      code: "core.denied",
    });

    expect(result).toEqual({
      success: false,
      code: "core.denied",
      error: "core.denied",
    });
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
  });

  it("keeps an existing error text when the message is missing", async () => {
    const result = await resolveCommandResult({
      success: false,
      code: "core.no-such-code",
      error: "Custom text",
    });

    expect(result).toEqual({
      success: false,
      code: "core.no-such-code",
      error: "Custom text",
    });
  });

  it("keeps an existing error text when translations throw", async () => {
    intl.failTranslations = true;

    const result = await resolveCommandResult({
      success: false,
      code: "core.denied",
      error: "Custom text",
    });

    expect(result).toEqual({
      success: false,
      code: "core.denied",
      error: "Custom text",
    });
  });

  it("leaves a result without code and without error untouched", async () => {
    const result = await resolveCommandResult({ success: false });

    expect(result).toEqual({ success: false });
    expect(result).not.toHaveProperty("error");
  });

  it("does not log when the message exists", async () => {
    await resolveCommandResult({
      success: false,
      code: "core.denied",
      error: "core.denied",
    });

    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("keeps extra fields of the result", async () => {
    const result = await resolveCommandResult({
      success: false,
      code: "core.denied",
      error: "core.denied",
      data: { id: 7 },
    });

    expect(result).toEqual({
      success: false,
      code: "core.denied",
      error: "You do not have permission",
      data: { id: 7 },
    });
  });
});

describe("translateActionResult", () => {
  it.each([
    ["en", "Your session has expired. Sign in again."],
    ["pl", "Sesja wygasła. Zaloguj się ponownie."],
  ] as const)("translates core.session-expired in %s", async (locale, text) => {
    intl.locale = locale;

    const result = await translateActionResult({
      success: false,
      code: "core.session-expired",
      error: "core.session-expired",
    });

    expect(result).toEqual({
      success: false,
      code: "core.session-expired",
      error: text,
    });
  });

  it("leaves a legacy result unchanged", async () => {
    const result = await translateActionResult({
      success: false,
      error: "Sesja wygasła",
    });

    expect(result).toEqual({ success: false, error: "Sesja wygasła" });
  });
});
