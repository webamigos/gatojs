// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { codedError } from "@/shared/lib/commands/command-errors";
import { DomainError, handleCommandError } from "../error-handling";

vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

describe("DomainError code", () => {
  it("a one-argument DomainError has no code", () => {
    expect(new DomainError("users.self").code).toBeUndefined();
  });

  it("carries the code given in options", () => {
    const error = new DomainError("users.self", { code: "users.self" });

    expect(error.code).toBe("users.self");
    expect(error.message).toBe("users.self");
  });
});

describe("handleCommandError with codes", () => {
  it("an unexpected error with a code fallback returns the code as code and error", () => {
    expect(
      handleCommandError(new Error("boom"), { code: "users.ban-failed" }),
    ).toEqual({
      success: false,
      code: "users.ban-failed",
      error: "users.ban-failed",
    });
  });

  it("a string fallback shaped like a code stays legacy text without a code", () => {
    const result = handleCommandError(new Error("boom"), "users.ban-failed");

    expect(result).toEqual({ success: false, error: "users.ban-failed" });
    expect(result).not.toHaveProperty("code");
  });

  it("a coded DomainError returns its code ignoring the fallback", () => {
    expect(
      handleCommandError(codedError("users.self"), "Nie udało się"),
    ).toEqual({ success: false, code: "users.self", error: "users.self" });
  });

  it("a coded DomainError wins over a code fallback", () => {
    expect(
      handleCommandError(codedError("users.self"), {
        code: "users.ban-failed",
      }),
    ).toEqual({ success: false, code: "users.self", error: "users.self" });
  });

  it("a legacy DomainError returns its message without a code", () => {
    const result = handleCommandError(
      new DomainError("Brak dostępu"),
      "Nie udało się",
    );

    expect(result).toEqual({ success: false, error: "Brak dostępu" });
    expect(result).not.toHaveProperty("code");
  });

  it("a legacy DomainError whose text looks like a code stays text without a code", () => {
    const result = handleCommandError(
      new DomainError("users.self"),
      "Nie udało się",
    );

    expect(result).toEqual({ success: false, error: "users.self" });
    expect(result).not.toHaveProperty("code");
  });

  it("a legacy DomainError with a code fallback still returns its text without a code", () => {
    const result = handleCommandError(new DomainError("Brak dostępu"), {
      code: "users.ban-failed",
    });

    expect(result).toEqual({ success: false, error: "Brak dostępu" });
  });
});
