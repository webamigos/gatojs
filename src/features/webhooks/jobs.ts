import { z } from "zod";
import { idSchema } from "@/shared/lib/ids";
import { defineJobs, defineSchedules } from "@/shared/lib/jobs";

const FAILED_FAN_OUT_KEPT_SECONDS = 1_209_600;

const pruneSettings = z.object({ days: z.number().int().min(1) });
const recoverSettings = z.object({
  stalledForMs: z.number().int().min(60_000),
});

// WHY: handlers load lazily; a static import makes the registry import @/env and the
// signing and mail code, which import the registry back (cycle).
export const jobs = defineJobs({
  "webhooks.fan-out": {
    scope: "organization",
    payload: z.object({
      eventId: idSchema,
      type: z.string(),
      occurredAt: z.string(),
      data: z.record(z.string(), z.unknown()).nullable(),
      dataBytes: z.number().int().optional(),
    }),
    attempts: 5,
    backoff: { type: "exponential", delayMs: 5_000 },
    retain: { failed: { ageSeconds: FAILED_FAN_OUT_KEPT_SECONDS } },
    run: async (payload, ctx) => {
      const { fanOutWebhookEvent } = await import("./services/fan-out");
      return fanOutWebhookEvent(payload, ctx);
    },
  },
  "webhooks.deliver": {
    scope: "organization",
    payload: z.object({
      deliveryId: idSchema,
      attempt: z.number().int().min(1),
    }),
    attempts: 1,
    timeoutMs: 30_000,
    concurrency: 20,
    // WHY: a delivery holds no connection during its HTTP call, only in two short transactions.
    dbConnections: 2,
    run: async (payload, ctx) => {
      const { deliverWebhook } = await import("./services/deliver");
      return deliverWebhook(payload, ctx);
    },
  },
  "webhooks.prune": {
    scope: "system",
    payload: pruneSettings,
    attempts: 3,
    globalConcurrency: 1,
    run: async (payload, ctx) => {
      const { pruneWebhookLog } = await import("./services/prune");
      return pruneWebhookLog(payload, ctx);
    },
  },
  "webhooks.recover": {
    scope: "system",
    payload: recoverSettings,
    attempts: 1,
    globalConcurrency: 1,
    run: async (payload, ctx) => {
      const { recoverStalledDeliveries } = await import("./services/recover");
      return recoverStalledDeliveries(payload, ctx);
    },
  },
});

export const schedules = defineSchedules({
  "webhooks.prune-daily": {
    job: "webhooks.prune",
    cron: "45 3 * * *",
    enabledByDefault: true,
    settings: pruneSettings,
    defaultSettings: { days: 30 },
  },
  "webhooks.recover-stalled": {
    job: "webhooks.recover",
    cron: "*/5 * * * *",
    enabledByDefault: true,
    settings: recoverSettings,
    defaultSettings: { stalledForMs: 600_000 },
  },
});
