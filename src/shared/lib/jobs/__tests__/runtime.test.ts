import { describe, expect, it } from "vitest";
import {
  JobFailure,
  JobOptionsError,
  JobPayloadError,
  JobsUnavailableError,
  JobTimeoutError,
} from "../runtime";

describe("błędy kontraktu jobów", () => {
  it("JobsUnavailableError ma nazwę i stały komunikat", () => {
    const error = new JobsUnavailableError();

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(JobsUnavailableError);
    expect(error.name).toBe("JobsUnavailableError");
    expect(error.message).toBe("jobs module is not installed or disabled");
  });

  it("JobPayloadError ma nazwę JobPayloadError i podany komunikat", () => {
    const error = new JobPayloadError("unknown job a.b");

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("JobPayloadError");
    expect(error.message).toBe("unknown job a.b");
  });

  it("JobOptionsError ma nazwę JobOptionsError", () => {
    const error = new JobOptionsError("bad options");

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("JobOptionsError");
    expect(error.message).toBe("bad options");
  });

  it("JobTimeoutError ma nazwę JobTimeoutError", () => {
    const error = new JobTimeoutError("timed out");

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("JobTimeoutError");
  });

  it("JobFailure z retryable false zachowuje komunikat i flagę", () => {
    const failure = new JobFailure("x", { retryable: false });

    expect(failure).toBeInstanceOf(Error);
    expect(failure.name).toBe("JobFailure");
    expect(failure.message).toBe("x");
    expect(failure.retryable).toBe(false);
  });

  it("JobFailure z retryable true ma flagę true", () => {
    expect(new JobFailure("y", { retryable: true }).retryable).toBe(true);
  });

  it("klasy błędów są rozłączne", () => {
    expect(new JobPayloadError("a")).not.toBeInstanceOf(JobOptionsError);
    expect(new JobOptionsError("a")).not.toBeInstanceOf(JobPayloadError);
    expect(new JobsUnavailableError()).not.toBeInstanceOf(JobPayloadError);
  });
});
