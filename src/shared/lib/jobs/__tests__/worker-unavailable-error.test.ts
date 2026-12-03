// @vitest-environment node
import { describe, expect, it } from "vitest";
import { WorkerUnavailableError } from "../worker-unavailable-error";

describe("WorkerUnavailableError", () => {
  it("names the facility that the worker cannot provide", () => {
    const error = new WorkerUnavailableError("next/headers");

    expect(error.message).toBe("next/headers is not available in the worker");
  });

  it("carries its own name as a string", () => {
    expect(new WorkerUnavailableError("next/cache").name).toBe(
      "WorkerUnavailableError",
    );
  });

  it("is an Error", () => {
    expect(new WorkerUnavailableError("@/i18n/routing")).toBeInstanceOf(Error);
  });
});
