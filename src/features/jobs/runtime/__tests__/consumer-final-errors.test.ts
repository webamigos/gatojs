// @vitest-environment node
import { UnrecoverableError } from "bullmq";
import { describe, expect, it } from "vitest";
import { ServiceRequestError } from "@/shared/lib/external-services/request-target";
import { ServiceCallError } from "@/shared/lib/external-services/service-call-error";
import { JobFailure, JobPayloadMismatchError } from "@/shared/lib/jobs";
import { DomainError } from "@/shared/utils/error-handling";
import { toProcessorError } from "../consumer";

describe("toProcessorError", () => {
  it.each([
    ["a DomainError", new DomainError("report is locked"), "report is locked"],
    ["a ServiceRequestError", new ServiceRequestError("bad path"), "bad path"],
    [
      "a JobPayloadMismatchError",
      new JobPayloadMismatchError("x.y"),
      "payload does not match x.y v1",
    ],
    [
      "a JobFailure that is not retryable",
      new JobFailure("no such invoice", { retryable: false }),
      "no such invoice",
    ],
    [
      "a ServiceCallError that is not retryable",
      new ServiceCallError({
        service: "reports",
        code: "core.external-rejected",
        retryable: false,
        status: 422,
      }),
      "reports: core.external-rejected",
    ],
  ])("makes %s final with its message", (_name, error, message) => {
    const mapped = toProcessorError(error);

    expect(mapped).toBeInstanceOf(UnrecoverableError);
    expect((mapped as Error).message).toBe(message);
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
  ])("returns %s unchanged", (_name, error) => {
    expect(toProcessorError(error)).toBe(error);
  });
});
