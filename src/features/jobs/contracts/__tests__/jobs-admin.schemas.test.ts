import { describe, expect, it } from "vitest";
import { retryJobInputSchema, runNowInputSchema } from "../jobs-admin.schemas";

describe("retryJobInputSchema", () => {
  it("accepts a job name with a job id", () => {
    expect(
      retryJobInputSchema.safeParse({ job: "x.y", jobId: "5" }).success,
    ).toBe(true);
  });

  it("rejects an empty job name", () => {
    expect(retryJobInputSchema.safeParse({ job: "", jobId: "5" }).success).toBe(
      false,
    );
  });

  it("rejects an empty job id", () => {
    expect(
      retryJobInputSchema.safeParse({ job: "x.y", jobId: "" }).success,
    ).toBe(false);
  });

  it("rejects a missing job id", () => {
    expect(retryJobInputSchema.safeParse({ job: "x.y" }).success).toBe(false);
  });

  it("rejects a missing job name", () => {
    expect(retryJobInputSchema.safeParse({ jobId: "5" }).success).toBe(false);
  });

  it("rejects a non-string job id", () => {
    expect(
      retryJobInputSchema.safeParse({ job: "x.y", jobId: 5 }).success,
    ).toBe(false);
  });
});

describe("runNowInputSchema", () => {
  it("accepts a schedule id", () => {
    expect(
      runNowInputSchema.safeParse({ scheduleId: "jobs.outbox-prune-daily" })
        .success,
    ).toBe(true);
  });

  it("rejects an empty schedule id", () => {
    expect(runNowInputSchema.safeParse({ scheduleId: "" }).success).toBe(false);
  });

  it("rejects an empty object", () => {
    expect(runNowInputSchema.safeParse({}).success).toBe(false);
  });
});
