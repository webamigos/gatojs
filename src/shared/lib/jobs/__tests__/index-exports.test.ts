// @vitest-environment node
import { describe, expect, it } from "vitest";
import * as jobs from "@/shared/lib/jobs";

describe("publiczne API @/shared/lib/jobs", () => {
  it("eksportuje pochodzenie, kopertę, id, przyczynę, enqueuer i błędy", () => {
    expect(
      [
        "jobOrigin",
        "systemOrigin",
        "envelopeSchema",
        "buildEnvelope",
        "parseEnvelope",
        "JobPayloadMismatchError",
        "jobKeyHash",
        "runAsJobsFailedDelivery",
        "currentJobCause",
        "createJobEnqueuer",
        "JobsUnavailableError",
        "JobPayloadError",
        "JobOptionsError",
        "JobFailure",
        "JobTimeoutError",
      ].filter((name) => !(name in jobs)),
    ).toStrictEqual([]);
  });

  it("nie eksportuje narzędzi testowych", () => {
    expect("createMemoryJobRuntime" in jobs).toBe(false);
    expect("createTestJobContext" in jobs).toBe(false);
  });
});
