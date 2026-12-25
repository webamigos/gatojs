import { randomUUID } from "node:crypto";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { EffectiveSchedule, RegisteredJob } from "@/shared/lib/jobs";
import { consumerConnection } from "../connection";
import {
  createJobProcessor,
  createJobWorkers,
  type JobWorker,
} from "../consumer";
import { queueNameFor } from "../queue-names";
import { reconcileSchedules } from "../schedules";

const JOB = "reports.build";
const SCHEDULE: EffectiveSchedule = {
  id: "reports.daily",
  module: "reports",
  job: JOB,
  scope: "system",
  cron: "0 3 * * *",
  timezone: "Asia/Tokyo",
  settings: {},
};
const WAIT = { timeout: 10_000, interval: 50 };
const redisUrl = process.env.INTEGRATION_REDIS_URL;

describe.skipIf(!redisUrl)("ctx.timezone of a scheduled job on Redis", () => {
  let prefix: string;
  let client: Redis;
  let queue: Queue;
  let workers: JobWorker[];
  let timezones: string[];

  const job: RegisteredJob = {
    name: JOB,
    module: "reports",
    definition: {
      scope: "system",
      payload: z.object({}),
      run: (_payload: unknown, ctx: { timezone: string }) => {
        timezones.push(ctx.timezone);
      },
    },
  };

  async function startWorker(): Promise<void> {
    workers = await createJobWorkers({
      jobs: [job],
      processor: createJobProcessor({
        registry: { job: (name) => (name === JOB ? job : undefined) },
        findOrganization: async () => null,
        enqueueJob: async () => ({ outboxId: "unused", duplicate: false }),
        appTimezone: "Europe/Warsaw",
        scheduleTimezone: (scheduleId) =>
          scheduleId === "reports.daily" ? "Asia/Tokyo" : undefined,
      }),
      connection: consumerConnection({
        REDIS_URL: redisUrl ?? "",
        REDIS_PASSWORD: undefined,
      }),
      prefix,
      concurrency: {},
    });
    workers.forEach((worker) => worker.run());
  }

  async function nextScheduledJob() {
    return vi.waitFor(async () => {
      const delayed = await queue.getDelayed();
      expect(delayed).toHaveLength(1);
      return delayed[0]!;
    }, WAIT);
  }

  beforeEach(async () => {
    prefix = `jobs_${randomUUID().slice(0, 8)}_test`;
    client = new Redis(redisUrl ?? "", { maxRetriesPerRequest: null });
    queue = new Queue(queueNameFor(JOB), { connection: client, prefix });
    workers = [];
    timezones = [];
    await reconcileSchedules({
      connection: client,
      prefix,
      schedules: [SCHEDULE],
    });
  });

  afterEach(async () => {
    await Promise.all(workers.map((worker) => worker.close(true)));
    await queue.removeJobScheduler("reports.daily");
    await queue.obliterate({ force: true });
    await queue.close();
    await client.quit();
  });

  it("the job a reconciled schedule created carries the schedule id as its repeat key", async () => {
    expect((await nextScheduledJob()).repeatJobKey).toBe("reports.daily");
  });

  it("the first and the following run of a schedule in Asia/Tokyo reach the handler with Asia/Tokyo", async () => {
    const first = await nextScheduledJob();
    await startWorker();

    await first.promote();
    await vi.waitFor(() => expect(timezones).toHaveLength(1), WAIT);
    const second = await nextScheduledJob();
    expect(second.id).not.toBe(first.id);
    await second.promote();
    await vi.waitFor(() => expect(timezones).toHaveLength(2), WAIT);

    expect(timezones).toStrictEqual(["Asia/Tokyo", "Asia/Tokyo"]);
  });

  it("a job added without a schedule reaches the handler with the app timezone", async () => {
    const scheduled = await nextScheduledJob();
    await startWorker();

    await queue.add(JOB, scheduled.data);
    await vi.waitFor(() => expect(timezones).toHaveLength(1), WAIT);

    expect(timezones).toStrictEqual(["Europe/Warsaw"]);
  });
});
