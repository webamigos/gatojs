import { describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/server-registry.generated", async () => {
  const { deliveryRegistry, setUnitEnv } =
    await import("@/features/webhooks/__tests__/delivery-registry-fixture");
  setUnitEnv();
  return deliveryRegistry();
});

import { createJobRegistry } from "@/shared/lib/jobs";
import { jobs, schedules } from "../jobs";

const ID = "0190a000-0000-7000-8000-000000000001";
const FAN_OUT = {
  eventId: ID,
  type: "uploads.deleted",
  occurredAt: "2026-12-19T10:00:00.000Z",
  data: { uploadId: "up-1" },
};

describe("webhooks jobs", () => {
  it("retries the fan-out five times and keeps a failed one for 14 days", () => {
    expect(jobs["webhooks.fan-out"]).toMatchObject({
      scope: "organization",
      attempts: 5,
      backoff: { type: "exponential" },
      retain: { failed: { ageSeconds: 1_209_600 } },
    });
  });

  it("makes one attempt per delivery job, for at most 30 seconds, twenty at a time", () => {
    expect(jobs["webhooks.deliver"]).toMatchObject({
      scope: "organization",
      attempts: 1,
      timeoutMs: 30_000,
      concurrency: 20,
    });
  });

  it("counts two database connections for its twenty delivery slots", () => {
    expect(jobs["webhooks.deliver"]).toMatchObject({ dbConnections: 2 });
  });

  it.each(["webhooks.prune", "webhooks.recover"] as const)(
    "%s is a system job",
    (name) => {
      expect(jobs[name].scope).toBe("system");
    },
  );

  it.each([
    ["webhooks.fan-out", FAN_OUT],
    ["webhooks.fan-out", { ...FAN_OUT, data: null, dataBytes: 60_011 }],
    ["webhooks.deliver", { deliveryId: ID, attempt: 1 }],
    ["webhooks.prune", { days: 1 }],
    ["webhooks.recover", { stalledForMs: 60_000 }],
  ] as const)("%s takes %j", (name, payload) => {
    expect(jobs[name].payload.parse(payload)).toEqual(payload);
  });

  it.each([
    ["webhooks.fan-out", { ...FAN_OUT, eventId: "event-1" }],
    ["webhooks.fan-out", { ...FAN_OUT, data: undefined }],
    ["webhooks.fan-out", { ...FAN_OUT, data: "text" }],
    ["webhooks.deliver", { deliveryId: "d-1", attempt: 1 }],
    ["webhooks.deliver", { deliveryId: ID, attempt: 0 }],
    ["webhooks.deliver", { deliveryId: ID, attempt: 1.5 }],
    ["webhooks.prune", { days: 0 }],
    ["webhooks.recover", { stalledForMs: 59_999 }],
  ] as const)("%s refuses %j", (name, payload) => {
    expect(jobs[name].payload.safeParse(payload).success).toBe(false);
  });
});

describe("webhooks schedules", () => {
  it("prune the log every day at 03:45 and recover deliveries every 5 minutes", () => {
    expect(
      createJobRegistry({
        jobs: [{ module: "webhooks", value: jobs }],
        schedules: [{ module: "webhooks", value: schedules }],
        config: {},
      }).effectiveSchedules(["webhooks"]),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "webhooks.prune-daily",
          job: "webhooks.prune",
          cron: "45 3 * * *",
          settings: { days: 30 },
        }),
        expect.objectContaining({
          id: "webhooks.recover-stalled",
          job: "webhooks.recover",
          cron: "*/5 * * * *",
          settings: { stalledForMs: 600_000 },
        }),
      ]),
    );
  });
});
