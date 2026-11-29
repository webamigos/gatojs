// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createEventBus } from "@/shared/lib/events/event-bus";
import { events, JOBS_FAILED_REASON_MAX_LENGTH } from "../events";

const schema = events["jobs.failed"];

const VALID = { job: "x.y", jobId: "job-1", attempts: 3, reason: "boom" };

describe("jobs.failed event schema", () => {
  it("caps the reason at 500 characters", () => {
    expect(JOBS_FAILED_REASON_MAX_LENGTH).toBe(500);
  });

  it("accepts a valid payload unchanged", () => {
    expect(schema.parse(VALID)).toStrictEqual({
      job: "x.y",
      jobId: "job-1",
      attempts: 3,
      reason: "boom",
    });
  });

  it("accepts zero attempts and an empty reason", () => {
    expect(
      schema.safeParse({ ...VALID, attempts: 0, reason: "" }).success,
    ).toBe(true);
  });

  it("accepts a reason of exactly 500 characters", () => {
    expect(
      schema.safeParse({ ...VALID, reason: "r".repeat(500) }).success,
    ).toBe(true);
  });

  it("rejects a reason of 501 characters", () => {
    expect(
      schema.safeParse({ ...VALID, reason: "r".repeat(501) }).success,
    ).toBe(false);
  });

  it("rejects negative attempts", () => {
    expect(schema.safeParse({ ...VALID, attempts: -1 }).success).toBe(false);
  });

  it("rejects non-integer attempts", () => {
    expect(schema.safeParse({ ...VALID, attempts: 1.5 }).success).toBe(false);
  });

  it("rejects a payload without jobId", () => {
    expect(
      schema.safeParse({ job: "x.y", attempts: 3, reason: "boom" }).success,
    ).toBe(false);
  });

  it("rejects a numeric job name", () => {
    expect(schema.safeParse({ ...VALID, job: 7 }).success).toBe(false);
  });

  it("strips an organizationId key, which emitEvent sets itself", () => {
    expect(schema.parse({ ...VALID, organizationId: "org-b" })).toStrictEqual(
      VALID,
    );
  });

  it("declares only jobs.failed, accepted by the event bus under the jobs module", () => {
    expect(Object.keys(events)).toStrictEqual(["jobs.failed"]);
    expect(() =>
      createEventBus({
        core: {},
        events: [{ module: "jobs", value: events }],
        subscribers: [],
      }),
    ).not.toThrow();
  });
});
