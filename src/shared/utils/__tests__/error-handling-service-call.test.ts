// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { logged } = vi.hoisted(() => ({
  logged: [] as { level: string; message: string; attributes: unknown }[],
}));

vi.mock("@/shared/lib/logger", () => {
  const method = (level: string) => (message: string, attributes: unknown) => {
    logged.push({ level, message, attributes });
  };
  return {
    logger: {
      debug: method("debug"),
      info: method("info"),
      warn: method("warn"),
      error: method("error"),
    },
  };
});

import { ServiceCallError } from "@/shared/lib/external-services/service-call-error";
import { DomainError, handleCommandError } from "../error-handling";

beforeEach(() => {
  logged.length = 0;
});

describe("handleCommandError with a ServiceCallError", () => {
  it("returns the error's code instead of the fallback code", () => {
    const error = new ServiceCallError({
      service: "reports",
      code: "core.external-busy",
      retryable: true,
      status: 429,
    });

    expect(handleCommandError(error, { code: "reports.failed" })).toEqual({
      success: false,
      code: "core.external-busy",
      error: "core.external-busy",
    });
  });

  it("returns a module's own code", () => {
    const error = new ServiceCallError({
      service: "reports",
      code: "reports.quota-exceeded",
      retryable: false,
      status: 422,
    });

    expect(handleCommandError(error, { code: "reports.failed" })).toEqual({
      success: false,
      code: "reports.quota-exceeded",
      error: "reports.quota-exceeded",
    });
  });

  it("returns the error's code instead of a text fallback", () => {
    const error = new ServiceCallError({
      service: "reports",
      code: "core.external-not-found",
      retryable: false,
      status: 404,
    });

    expect(handleCommandError(error, "Could not load the report")).toEqual({
      success: false,
      code: "core.external-not-found",
      error: "core.external-not-found",
    });
  });

  it("logs once at info level under the fallback label", () => {
    const error = new ServiceCallError({
      service: "reports",
      code: "core.external-busy",
      retryable: true,
      status: 429,
    });

    handleCommandError(error, { code: "reports.failed" });

    expect(logged).toEqual([
      { level: "info", message: "reports.failed", attributes: { err: error } },
    ]);
  });
});

describe("handleCommandError with other errors", () => {
  it("returns the fallback for a plain Error and logs it at error level", () => {
    const error = new Error("boom");

    expect(handleCommandError(error, { code: "reports.failed" })).toEqual({
      success: false,
      code: "reports.failed",
      error: "reports.failed",
    });
    expect(logged).toEqual([
      { level: "error", message: "reports.failed", attributes: { err: error } },
    ]);
  });

  it("returns the fallback for a plain Error that happens to have a code", () => {
    const error = Object.assign(new Error("connect ECONNREFUSED"), {
      code: "ECONNREFUSED",
      retryable: true,
    });

    expect(handleCommandError(error, { code: "reports.failed" })).toEqual({
      success: false,
      code: "reports.failed",
      error: "reports.failed",
    });
  });

  it("returns the text of a DomainError without a code", () => {
    const result = handleCommandError(new DomainError("Report is locked"), {
      code: "reports.failed",
    });

    expect(result).toEqual({ success: false, error: "Report is locked" });
    expect(result).not.toHaveProperty("code");
  });

  it("returns the code of a coded DomainError", () => {
    expect(
      handleCommandError(
        new DomainError("reports.locked", { code: "reports.locked" }),
        { code: "reports.failed" },
      ),
    ).toEqual({
      success: false,
      code: "reports.locked",
      error: "reports.locked",
    });
  });
});
