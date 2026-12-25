// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ServiceRequestError } from "@/shared/lib/external-services/request-target";
import { ServiceCallError } from "@/shared/lib/external-services/service-call-error";
import * as jobs from "@/shared/lib/jobs";
import { DomainError } from "@/shared/utils/error-handling";
import { JobPayloadMismatchError } from "../envelope";
import { isFinalJobError } from "../final-error";
import { JobFailure } from "../runtime";

describe("isFinalJobError", () => {
  it.each([
    ["a DomainError", new DomainError("report is locked")],
    ["a ServiceRequestError", new ServiceRequestError("bad path")],
    ["a JobPayloadMismatchError", new JobPayloadMismatchError("x.y")],
    [
      "a JobFailure that is not retryable",
      new JobFailure("x", { retryable: false }),
    ],
    [
      "a ServiceCallError that is not retryable",
      new ServiceCallError({
        service: "reports",
        code: "core.external-rejected",
        retryable: false,
        status: 422,
      }),
    ],
  ])("is true for %s", (_name, error) => {
    expect(isFinalJobError(error)).toBe(true);
  });

  it.each([
    ["a retryable JobFailure", new JobFailure("x", { retryable: true })],
    [
      "a retryable ServiceCallError",
      new ServiceCallError({
        service: "reports",
        code: "core.external-busy",
        retryable: true,
        status: 429,
      }),
    ],
    ["a plain Error", new Error("boom")],
    [
      "a plain Error with a retryable property",
      Object.assign(new Error("boom"), { retryable: false }),
    ],
    ["a string", "text"],
    ["null", null],
    ["undefined", undefined],
  ])("is false for %s", (_name, error) => {
    expect(isFinalJobError(error)).toBe(false);
  });

  it("is not part of the public jobs API", () => {
    expect("isFinalJobError" in jobs).toBe(false);
  });
});
