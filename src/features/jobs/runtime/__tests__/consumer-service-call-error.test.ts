// @vitest-environment node
import { UnrecoverableError } from "bullmq";
import { describe, expect, it } from "vitest";
import { ServiceRequestError } from "@/shared/lib/external-services/request-target";
import { ServiceCallError } from "@/shared/lib/external-services/service-call-error";
import { DomainError } from "@/shared/utils/error-handling";
import { toProcessorError } from "../consumer";

describe("toProcessorError with a ServiceCallError", () => {
  it("makes a non-retryable error final with its message", () => {
    const mapped = toProcessorError(
      new ServiceCallError({
        service: "reports",
        code: "core.external-rejected",
        retryable: false,
        status: 422,
      }),
    );

    expect(mapped).toBeInstanceOf(UnrecoverableError);
    expect((mapped as Error).message).toBe("reports: core.external-rejected");
  });

  it("returns a retryable error unchanged so BullMQ retries it", () => {
    const error = new ServiceCallError({
      service: "reports",
      code: "core.external-busy",
      retryable: true,
      status: 429,
    });

    const mapped = toProcessorError(error);

    expect(mapped).toBe(error);
    expect(mapped).not.toBeInstanceOf(UnrecoverableError);
  });
});

describe("toProcessorError with a ServiceRequestError", () => {
  it("makes it final with its message, because it is a mistake in the code", () => {
    const mapped = toProcessorError(
      new ServiceRequestError(
        "timeoutMs must be a whole number from 1 to 2147483647",
      ),
    );

    expect(mapped).toBeInstanceOf(UnrecoverableError);
    expect((mapped as Error).message).toBe(
      "timeoutMs must be a whole number from 1 to 2147483647",
    );
  });
});

describe("toProcessorError with other errors", () => {
  it("returns a plain Error unchanged", () => {
    const error = new Error("boom");

    expect(toProcessorError(error)).toBe(error);
  });

  it("returns a plain Error with a retryable property unchanged", () => {
    const error = Object.assign(new Error("boom"), { retryable: false });

    expect(toProcessorError(error)).toBe(error);
  });

  it("makes a DomainError final with its message", () => {
    const mapped = toProcessorError(new DomainError("report is locked"));

    expect(mapped).toBeInstanceOf(UnrecoverableError);
    expect((mapped as Error).message).toBe("report is locked");
  });
});
