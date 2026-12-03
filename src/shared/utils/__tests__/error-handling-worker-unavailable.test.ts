// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));

import { WorkerUnavailableError } from "@/shared/lib/jobs/worker-unavailable-error";
import { DomainError, handleCommandError } from "@/shared/utils/error-handling";

beforeEach(() => {
  mockLogger.warn.mockReset();
  mockLogger.error.mockReset();
});

describe("handleCommandError with a WorkerUnavailableError", () => {
  it("rethrows the same error instance instead of returning a failure", () => {
    const error = new WorkerUnavailableError("next/headers");

    expect(() => handleCommandError(error, "x")).toThrow(error);
  });

  it("rethrows with the stub's message, not the default message", () => {
    expect(() =>
      handleCommandError(new WorkerUnavailableError("next/headers"), "x"),
    ).toThrow("next/headers is not available in the worker");
  });

  it("still returns the message of a DomainError", () => {
    expect(handleCommandError(new DomainError("Brak miejsca"), "x")).toEqual({
      success: false,
      error: "Brak miejsca",
    });
  });

  it("still returns the default message for a plain Error", () => {
    expect(handleCommandError(new Error("boom"), "Nie udało się")).toEqual({
      success: false,
      error: "Nie udało się",
    });
  });

  it("does not treat a plain Error with the same message as a worker error", () => {
    expect(
      handleCommandError(
        new Error("next/headers is not available in the worker"),
        "Nie udało się",
      ),
    ).toEqual({ success: false, error: "Nie udało się" });
  });
});
