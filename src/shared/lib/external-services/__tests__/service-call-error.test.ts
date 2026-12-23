// @vitest-environment node
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  ServiceCallError,
  type ExternalErrorCode,
} from "@/shared/lib/external-services/service-call-error";

describe("ServiceCallError", () => {
  it("carries the service, code, retryable flag and status of the failed call", () => {
    const error = new ServiceCallError({
      service: "reports",
      code: "core.external-busy",
      retryable: true,
      status: 429,
    });

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("ServiceCallError");
    expect(error.message).toBe("reports: core.external-busy");
    expect(error.service).toBe("reports");
    expect(error.code).toBe("core.external-busy");
    expect(error.retryable).toBe(true);
    expect(error.status).toBe(429);
    expect(error.cause).toBeUndefined();
  });

  it("keeps a non-retryable flag", () => {
    const error = new ServiceCallError({
      service: "reports",
      code: "core.external-rejected",
      retryable: false,
      status: 422,
    });

    expect(error.retryable).toBe(false);
    expect(error.status).toBe(422);
  });

  it("has a null status when the service gave no response", () => {
    const error = new ServiceCallError({
      service: "reports",
      code: "core.external-timeout",
      retryable: true,
    });

    expect(error.status).toBeNull();
  });

  it("drops a cause passed by an untyped caller", () => {
    const input = {
      service: "reports",
      code: "core.external-unavailable",
      retryable: true,
      cause: new Error("connect ECONNREFUSED 10.0.0.5:8080"),
    };

    const error = new ServiceCallError(input);

    expect(error.cause).toBeUndefined();
    expect(error.message).toBe("reports: core.external-unavailable");
  });

  it("types exactly the seven external codes", () => {
    expectTypeOf<ExternalErrorCode>().toEqualTypeOf<
      | "core.external-unavailable"
      | "core.external-timeout"
      | "core.external-busy"
      | "core.external-not-found"
      | "core.external-conflict"
      | "core.external-rejected"
      | "core.external-bad-response"
    >();
  });
});
