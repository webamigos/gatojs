import { randomUUID } from "node:crypto";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EffectiveSchedule } from "@/shared/lib/jobs";
import { reconcileSchedules } from "../schedules";

const redisUrl = process.env.INTEGRATION_REDIS_URL;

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

describe.skipIf(!redisUrl)("reconcileSchedules (Redis)", () => {
  let client: Redis;
  let prefix: string;
  let otherPrefix: string;
  const queues: Queue[] = [];

  function queueIn(name: string, queuePrefix: string): Queue {
    const queue = new Queue(name, { connection: client, prefix: queuePrefix });
    queues.push(queue);
    return queue;
  }

  const extraPrefixes: string[] = [];

  function escapeGlobForCleanup(text: string): string {
    return text.replace(/[\\*?[\]]/g, "\\$&");
  }

  async function wipe(): Promise<void> {
    for (const keyPrefix of [prefix, otherPrefix, ...extraPrefixes]) {
      const keys = await client.keys(`${escapeGlobForCleanup(keyPrefix)}:*`);
      if (keys.length > 0) {
        await client.del(...keys);
      }
    }
  }

  beforeEach(() => {
    prefix = `jobs_${randomUUID().slice(0, 8)}_test`;
    otherPrefix = `jobs_${randomUUID().slice(0, 8)}_other_test`;
    expect(prefix.endsWith("_test")).toBe(true);
    client = new Redis(redisUrl ?? "", { maxRetriesPerRequest: null });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await wipe();
    extraPrefixes.length = 0;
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

  it("registers no BullMQ scheduler for an organization-timezone schedule", async () => {
    const changes = await reconcileSchedules({
      connection: client,
      prefix,
      schedules: [
        schedule({}),
        schedule({
          id: "invoices.daily-summary",
          module: "invoices",
          job: "invoices.summarize",
          scope: "organization",
          cron: "0 8 * * 1-5",
          timezone: "organization",
        }),
      ],
    });

    expect(changes.upsert).toEqual(["audit-logs.prune-daily"]);
    expect(await schedulerIds(client, prefix, "invoices.summarize")).toEqual(
      [],
    );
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

  it("stores the job name and a system envelope carrying the schedule settings", async () => {
    await reconcileSchedules({
      connection: client,
      prefix,
      schedules: [schedule({ settings: { olderThanDays: 90 } })],
    });

    const stored = await queueIn("audit-logs.prune", prefix).getJobScheduler(
      "audit-logs.prune-daily",
    );
    expect(stored?.name).toBe("audit-logs.prune");
    expect(stored?.template?.data).toEqual({
      v: 1,
      organizationId: null,
      actorUserId: null,
      serviceMode: false,
      cause: null,
      trace: null,
      failedReportedAt: null,
      payload: { olderThanDays: 90 },
    });
  });

  it.each([
    ["jobs_[ab]_test", "jobs_a_test"],
    ["jobs_?_test", "jobs_z_test"],
    ["jobs_*_test", "jobs_anything_test"],
  ])(
    "treats the prefix %s literally: removes its orphan and leaves %s alone",
    async (globPrefix, lookalike) => {
      extraPrefixes.push(globPrefix, lookalike);
      await queueIn("old.job", globPrefix).upsertJobScheduler(
        "old.gone",
        { pattern: "0 1 * * *", tz: "UTC" },
        { name: "old.job", data: {} },
      );
      await queueIn("old.job", lookalike).upsertJobScheduler(
        "lookalike.keep",
        { pattern: "0 1 * * *", tz: "UTC" },
        { name: "old.job", data: {} },
      );

      const changes = await reconcileSchedules({
        connection: client,
        prefix: globPrefix,
        schedules: [],
      });

      expect(changes.remove).toEqual(["old.gone"]);
      expect(await schedulerIds(client, globPrefix, "old.job")).toEqual([]);
      expect(await schedulerIds(client, lookalike, "old.job")).toEqual([
        "lookalike.keep",
      ]);
    },
  );

  it("removes every orphan across queues when thousands of unrelated keys span many SCAN pages", async () => {
    const names = ["q.a", "q.b", "q.c", "q.d", "q.e", "q.f"];
    for (const name of names) {
      await queueIn(name, prefix).upsertJobScheduler(
        `orphan.${name}`,
        { pattern: "0 1 * * *", tz: "UTC" },
        { name, data: {} },
      );
    }
    const pipeline = client.pipeline();
    for (let index = 0; index < 4000; index += 1) {
      pipeline.set(`${prefix}:filler${index}`, "x");
    }
    await pipeline.exec();

    const changes = await reconcileSchedules({
      connection: client,
      prefix,
      schedules: [],
    });

    expect([...changes.remove].sort()).toEqual([
      "orphan.q.a",
      "orphan.q.b",
      "orphan.q.c",
      "orphan.q.d",
      "orphan.q.e",
      "orphan.q.f",
    ]);
    for (const name of names) {
      expect(await schedulerIds(client, prefix, name)).toEqual([]);
    }
  });

  it("releases every queue it opened: error listeners on the shared client return to their count", async () => {
    await queueIn("old.job", prefix).upsertJobScheduler(
      "old.gone",
      { pattern: "0 1 * * *", tz: "UTC" },
      { name: "old.job", data: {} },
    );
    await Promise.all(queues.splice(0).map((queue) => queue.close()));
    const before = client.listenerCount("error");

    await reconcileSchedules({
      connection: client,
      prefix,
      schedules: [
        schedule({}),
        schedule({ id: "audit-logs.other", cron: "0 4 * * *" }),
        schedule({
          id: "uploads.orphans-daily",
          job: "uploads.orphans",
          module: "uploads",
        }),
      ],
    });

    expect(client.listenerCount("error")).toBe(before);
  });

  it("releases the queues it opened when an upsert fails midway", async () => {
    const before = client.listenerCount("error");
    vi.spyOn(Queue.prototype, "upsertJobScheduler").mockRejectedValue(
      new Error("redis went away"),
    );

    await expect(
      reconcileSchedules({
        connection: client,
        prefix,
        schedules: [schedule({})],
      }),
    ).rejects.toThrow("redis went away");

    expect(client.listenerCount("error")).toBe(before);
  });

  it("releases the queues it opened when removal fails midway", async () => {
    await queueIn("old.job", prefix).upsertJobScheduler(
      "old.gone",
      { pattern: "0 1 * * *", tz: "UTC" },
      { name: "old.job", data: {} },
    );
    await Promise.all(queues.splice(0).map((queue) => queue.close()));
    const before = client.listenerCount("error");
    vi.spyOn(Queue.prototype, "removeJobScheduler").mockRejectedValue(
      new Error("redis went away"),
    );

    await expect(
      reconcileSchedules({ connection: client, prefix, schedules: [] }),
    ).rejects.toThrow("redis went away");

    expect(client.listenerCount("error")).toBe(before);
  });
});
