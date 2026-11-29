import { randomUUID } from "node:crypto";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { EffectiveSchedule } from "@/shared/lib/jobs";
import { reconcileSchedules } from "../schedules";

const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";

function schedule(overrides: Partial<EffectiveSchedule>): EffectiveSchedule {
  return {
    id: "audit-logs.prune-daily",
    module: "audit-logs",
    job: "audit-logs.prune",
    scope: "system",
    cron: "0 3 * * *",
    timezone: "UTC",
    settings: {},
    ...overrides,
  };
}

async function schedulerIds(
  client: Redis,
  prefix: string,
  queueName: string,
): Promise<string[]> {
  const queue = new Queue(queueName, { connection: client, prefix });
  const found = await queue.getJobSchedulers();
  return found.map((entry) => entry.key).sort();
}

describe("reconcileSchedules (Redis)", () => {
  let client: Redis;
  let prefix: string;
  let otherPrefix: string;
  const queues: Queue[] = [];

  function queueIn(name: string, queuePrefix: string): Queue {
    const queue = new Queue(name, { connection: client, prefix: queuePrefix });
    queues.push(queue);
    return queue;
  }

  async function wipe(): Promise<void> {
    for (const keyPrefix of [prefix, otherPrefix]) {
      const keys = await client.keys(`${keyPrefix}:*`);
      if (keys.length > 0) {
        await client.del(...keys);
      }
    }
  }

  beforeEach(() => {
    prefix = `jobs_${randomUUID().slice(0, 8)}_test`;
    otherPrefix = `jobs_${randomUUID().slice(0, 8)}_other_test`;
    expect(prefix.endsWith("_test")).toBe(true);
    client = new Redis(redisUrl, { maxRetriesPerRequest: null });
  });

  afterEach(async () => {
    await wipe();
    await Promise.all(queues.splice(0).map((queue) => queue.close()));
    await client.quit();
  });

  it("leaves exactly one scheduler after two boots", async () => {
    const schedules = [schedule({})];
    await reconcileSchedules({ connection: client, prefix, schedules });
    await reconcileSchedules({ connection: client, prefix, schedules });

    expect(await schedulerIds(client, prefix, "audit-logs.prune")).toEqual([
      "audit-logs.prune-daily",
    ]);
  });

  it("removes a schedule that an override disabled at the next boot", async () => {
    await reconcileSchedules({
      connection: client,
      prefix,
      schedules: [schedule({})],
    });
    expect(await schedulerIds(client, prefix, "audit-logs.prune")).toEqual([
      "audit-logs.prune-daily",
    ]);

    await reconcileSchedules({ connection: client, prefix, schedules: [] });

    expect(await schedulerIds(client, prefix, "audit-logs.prune")).toEqual([]);
  });

  it("removes a scheduler whose job no longer exists in the effective set", async () => {
    await queueIn("old.job", prefix).upsertJobScheduler(
      "old.gone",
      { pattern: "0 1 * * *", tz: "UTC" },
      { name: "old.job", data: {} },
    );

    const changes = await reconcileSchedules({
      connection: client,
      prefix,
      schedules: [schedule({})],
    });

    expect(changes).toEqual({
      upsert: ["audit-logs.prune-daily"],
      remove: ["old.gone"],
    });
    expect(await schedulerIds(client, prefix, "old.job")).toEqual([]);
    expect(await schedulerIds(client, prefix, "audit-logs.prune")).toEqual([
      "audit-logs.prune-daily",
    ]);
  });

  it("never lists or removes schedulers under another prefix", async () => {
    await queueIn("audit-logs.prune", otherPrefix).upsertJobScheduler(
      "foreign.keep",
      { pattern: "0 1 * * *", tz: "UTC" },
      { name: "audit-logs.prune", data: {} },
    );
    await queueIn("other.job", otherPrefix).upsertJobScheduler(
      "foreign.other",
      { pattern: "0 2 * * *", tz: "UTC" },
      { name: "other.job", data: {} },
    );

    const changes = await reconcileSchedules({
      connection: client,
      prefix,
      schedules: [schedule({})],
    });

    expect(changes.remove).toEqual([]);
    expect(await schedulerIds(client, otherPrefix, "audit-logs.prune")).toEqual(
      ["foreign.keep"],
    );
    expect(await schedulerIds(client, otherPrefix, "other.job")).toEqual([
      "foreign.other",
    ]);
  });

  it("does not touch another prefix whose name starts with this prefix", async () => {
    const longer = `${prefix}x`;
    await queueIn("audit-logs.prune", longer).upsertJobScheduler(
      "neighbour.keep",
      { pattern: "0 1 * * *", tz: "UTC" },
      { name: "audit-logs.prune", data: {} },
    );

    await reconcileSchedules({ connection: client, prefix, schedules: [] });

    expect(await schedulerIds(client, longer, "audit-logs.prune")).toEqual([
      "neighbour.keep",
    ]);
    const keys = await client.keys(`${longer}:*`);
    await client.del(...keys);
  });

  it("stores an explicit UTC timezone", async () => {
    await reconcileSchedules({
      connection: client,
      prefix,
      schedules: [schedule({ timezone: "UTC" })],
    });

    const stored = await queueIn("audit-logs.prune", prefix).getJobScheduler(
      "audit-logs.prune-daily",
    );
    expect(stored?.tz).toBe("UTC");
    expect(stored?.pattern).toBe("0 3 * * *");
  });

  it("falls back to UTC when the schedule carries an empty timezone", async () => {
    await reconcileSchedules({
      connection: client,
      prefix,
      schedules: [schedule({ timezone: "" })],
    });

    const stored = await queueIn("audit-logs.prune", prefix).getJobScheduler(
      "audit-logs.prune-daily",
    );
    expect(stored?.tz).toBe("UTC");
  });

  it("applies a timezone-only change at the next boot", async () => {
    await reconcileSchedules({
      connection: client,
      prefix,
      schedules: [schedule({ timezone: "UTC" })],
    });
    await reconcileSchedules({
      connection: client,
      prefix,
      schedules: [schedule({ timezone: "Europe/Warsaw" })],
    });

    const stored = await queueIn("audit-logs.prune", prefix).getJobScheduler(
      "audit-logs.prune-daily",
    );
    expect(stored?.tz).toBe("Europe/Warsaw");
    expect(await schedulerIds(client, prefix, "audit-logs.prune")).toEqual([
      "audit-logs.prune-daily",
    ]);
  });

  it("applies a cron-only change at the next boot", async () => {
    await reconcileSchedules({
      connection: client,
      prefix,
      schedules: [schedule({ cron: "0 3 * * *" })],
    });
    await reconcileSchedules({
      connection: client,
      prefix,
      schedules: [schedule({ cron: "30 5 * * 1" })],
    });

    const stored = await queueIn("audit-logs.prune", prefix).getJobScheduler(
      "audit-logs.prune-daily",
    );
    expect(stored?.pattern).toBe("30 5 * * 1");
  });

  it("gives a Europe/Warsaw 0 3 * * * schedule its next run at 03:00 Warsaw time under TZ=America/New_York", async () => {
    const originalZone = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      await reconcileSchedules({
        connection: client,
        prefix,
        schedules: [schedule({ timezone: "Europe/Warsaw" })],
      });
      const stored = await queueIn("audit-logs.prune", prefix).getJobScheduler(
        "audit-logs.prune-daily",
      );

      expect(stored?.next).toBeTypeOf("number");
      const next = new Date(stored?.next ?? 0);
      const hourIn = (timeZone: string) =>
        new Intl.DateTimeFormat("en-GB", {
          timeZone,
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        }).format(next);
      expect(hourIn("Europe/Warsaw")).toBe("03:00");
      expect(hourIn("America/New_York")).not.toBe("03:00");
    } finally {
      if (originalZone === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = originalZone;
      }
    }
  });
});
