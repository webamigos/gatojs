import { randomUUID } from "node:crypto";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { JobEnvelope } from "@/shared/lib/jobs";
import { consumerConnection } from "../connection";
import { listFailedJobs, queueCounts, retryFailedJob } from "../admin-queue";

const redisUrl = process.env.INTEGRATION_REDIS_URL;

const ALPHA = "jobs-admin-test.alpha";
const BETA = "jobs-admin-test.beta";
const GAMMA = "jobs-admin-test.gamma";
const FAR_FUTURE_MS = 3_600_000;
const FAILED_AT = "2026-01-01T00:00:00.000Z";

function envelope(
  organizationId: string | null,
  overrides: Partial<JobEnvelope> = {},
): JobEnvelope {
  return {
    v: 1,
    organizationId,
    actorUserId: null,
    serviceMode: false,
    cause: null,
    trace: null,
    failedReportedAt: null,
    payload: { n: 1 },
    ...overrides,
  };
}

describe.skipIf(!redisUrl)("admin queue seam on real Redis", () => {
  let prefix: string;
  let client: Redis;
  let queues: Queue[];
  let workers: Worker[];

  function options() {
    return {
      connection: consumerConnection({
        REDIS_URL: redisUrl ?? "",
        REDIS_PASSWORD: undefined,
      }),
      prefix,
    };
  }

  function queueIn(name: string): Queue {
    const created = new Queue(name, { connection: client, prefix });
    queues.push(created);
    return created;
  }

  function workerFor(queue: Queue): Worker {
    const worker = new Worker(queue.name, async () => undefined, {
      connection: client,
      prefix,
      autorun: false,
    });
    workers.push(worker);
    return worker;
  }

  async function addAndFail(
    queue: Queue,
    worker: Worker,
    jobId: string,
    data: JobEnvelope,
    reason = "boom",
  ): Promise<void> {
    await queue.add("job", data, { jobId });
    const token = `token-${randomUUID()}`;
    const job = await worker.getNextJob(token);
    await job?.moveToFailed(new Error(reason), token, false);
  }

  async function addAndComplete(
    queue: Queue,
    worker: Worker,
    jobId: string,
    data: JobEnvelope,
  ): Promise<void> {
    await queue.add("job", data, { jobId });
    const token = `token-${randomUUID()}`;
    const job = await worker.getNextJob(token);
    await job?.moveToCompleted("ok", token, false);
  }

  async function stateOf(queue: Queue, jobId: string): Promise<string> {
    const job = await queue.getJob(jobId);
    return job === undefined ? "missing" : await job.getState();
  }

  async function envelopeOf(queue: Queue, jobId: string): Promise<JobEnvelope> {
    const job = await queue.getJob(jobId);
    return job?.data as JobEnvelope;
  }

  beforeEach(() => {
    prefix = `jobs_admin_${randomUUID().slice(0, 8)}_test`;
    expect(prefix.endsWith("_test")).toBe(true);
    client = new Redis(redisUrl ?? "", { maxRetriesPerRequest: null });
    queues = [];
    workers = [];
  });

  afterEach(async () => {
    await Promise.all(workers.map((worker) => worker.close(true)));
    for (const queue of queues) {
      await queue.obliterate({ force: true });
      await queue.close();
    }
    await client.quit();
  });

  describe("retryFailedJob", () => {
    it("moves a failed job back to waiting and reports it as retried", async () => {
      const alpha = queueIn(ALPHA);
      await addAndFail(
        alpha,
        workerFor(alpha),
        "f-1",
        envelope("org-a", { failedReportedAt: FAILED_AT }),
      );
      expect(await stateOf(alpha, "f-1")).toBe("failed");

      const result = await retryFailedJob(options(), ALPHA, "f-1");

      expect(result).toEqual({ status: "retried" });
      expect(await stateOf(alpha, "f-1")).toBe("waiting");
    });

    it("clears failedReportedAt on the envelope and keeps the rest of it", async () => {
      const alpha = queueIn(ALPHA);
      await addAndFail(
        alpha,
        workerFor(alpha),
        "f-1",
        envelope("org-a", { failedReportedAt: FAILED_AT }),
      );
      expect((await envelopeOf(alpha, "f-1")).failedReportedAt).toBe(FAILED_AT);

      await retryFailedJob(options(), ALPHA, "f-1");

      expect(await envelopeOf(alpha, "f-1")).toEqual(envelope("org-a"));
    });

    it("refuses a completed job as not-failed and leaves it completed", async () => {
      const alpha = queueIn(ALPHA);
      await addAndComplete(
        alpha,
        workerFor(alpha),
        "c-1",
        envelope("org-a", { failedReportedAt: FAILED_AT }),
      );

      const result = await retryFailedJob(options(), ALPHA, "c-1");

      expect(result).toEqual({ status: "refused", code: "not-failed" });
      expect(await stateOf(alpha, "c-1")).toBe("completed");
      expect((await envelopeOf(alpha, "c-1")).failedReportedAt).toBe(FAILED_AT);
    });

    it("refuses a waiting job as not-failed", async () => {
      const alpha = queueIn(ALPHA);
      await alpha.add("job", envelope("org-a"), { jobId: "w-1" });

      const result = await retryFailedJob(options(), ALPHA, "w-1");

      expect(result).toEqual({ status: "refused", code: "not-failed" });
      expect(await stateOf(alpha, "w-1")).toBe("waiting");
    });

    it("refuses an id that does not exist as not-found", async () => {
      queueIn(ALPHA);

      const result = await retryFailedJob(options(), ALPHA, "ghost");

      expect(result).toEqual({ status: "refused", code: "not-found" });
    });

    it("refuses a job name with no queue as not-found", async () => {
      const result = await retryFailedJob(
        options(),
        "jobs-admin-test.none",
        "1",
      );

      expect(result).toEqual({ status: "refused", code: "not-found" });
    });

    it("retries only the named job's queue when two queues share a job id", async () => {
      const alpha = queueIn(ALPHA);
      const beta = queueIn(BETA);
      await addAndFail(alpha, workerFor(alpha), "same-id", envelope("org-a"));
      await addAndFail(beta, workerFor(beta), "same-id", envelope("org-b"));

      const result = await retryFailedJob(options(), BETA, "same-id");

      expect(result).toEqual({ status: "retried" });
      expect(await stateOf(beta, "same-id")).toBe("waiting");
      expect(await stateOf(alpha, "same-id")).toBe("failed");
    });
  });

  describe("listFailedJobs", () => {
    async function failSixty(): Promise<void> {
      const alpha = queueIn(ALPHA);
      const beta = queueIn(BETA);
      const alphaWorker = workerFor(alpha);
      const betaWorker = workerFor(beta);
      for (let index = 0; index < 60; index += 1) {
        const id = `j-${String(index).padStart(2, "0")}`;
        const even = index % 2 === 0;
        await addAndFail(
          even ? alpha : beta,
          even ? alphaWorker : betaWorker,
          id,
          envelope("org-a", { payload: { token: "secret" } }),
          `failed-${id}`,
        );
        await new Promise((resolve) => setTimeout(resolve, 3));
      }
    }

    it("returns the 50 newest failed jobs across queues, newest first, when 60 failed", async () => {
      await failSixty();

      const records = await listFailedJobs(options(), [ALPHA, BETA], 50);

      expect(records).toHaveLength(50);
      expect(records.slice(0, 3).map((record) => record.jobId)).toEqual([
        "j-59",
        "j-58",
        "j-57",
      ]);
      expect(records[49]?.jobId).toBe("j-10");
      expect(records.map((record) => record.jobId)).not.toContain("j-09");
      expect(records[0]).toMatchObject({
        job: BETA,
        jobId: "j-59",
        failedReason: "failed-j-59",
        organizationId: "org-a",
        attemptsMade: 1,
      });
      expect(records[1]?.job).toBe(ALPHA);
    });

    it("honours a smaller limit by keeping the newest", async () => {
      await failSixty();

      const records = await listFailedJobs(options(), [ALPHA, BETA], 3);

      expect(records.map((record) => record.jobId)).toEqual([
        "j-59",
        "j-58",
        "j-57",
      ]);
    });

    it("returns records with exactly the allowed keys and never the payload or the stack", async () => {
      await failSixty();

      const records = await listFailedJobs(options(), [ALPHA, BETA], 50);

      for (const record of records) {
        expect(Object.keys(record).sort()).toEqual([
          "attemptsMade",
          "failedReason",
          "finishedOn",
          "job",
          "jobId",
          "organizationId",
        ]);
      }
      expect(JSON.stringify(records)).not.toContain("secret");
      expect(JSON.stringify(records)).not.toContain("stack");
    });

    it("gives finishedOn as an epoch millisecond number", async () => {
      const alpha = queueIn(ALPHA);
      await addAndFail(alpha, workerFor(alpha), "f-1", envelope("org-a"));

      const [record] = await listFailedJobs(options(), [ALPHA], 10);

      expect(typeof record?.finishedOn).toBe("number");
      expect(record?.finishedOn).toBeGreaterThan(1_700_000_000_000);
    });

    it("gives a null organizationId for a system job", async () => {
      const alpha = queueIn(ALPHA);
      await addAndFail(alpha, workerFor(alpha), "f-1", envelope(null));

      const [record] = await listFailedJobs(options(), [ALPHA], 10);

      expect(record?.organizationId).toBeNull();
    });

    it("lists nothing for a job name with no queue content", async () => {
      expect(
        await listFailedJobs(options(), ["jobs-admin-test.none"], 50),
      ).toEqual([]);
    });

    it("does not list waiting or completed jobs", async () => {
      const alpha = queueIn(ALPHA);
      const worker = workerFor(alpha);
      await addAndComplete(alpha, worker, "c-1", envelope("org-a"));
      await alpha.add("job", envelope("org-a"), { jobId: "w-1" });

      expect(await listFailedJobs(options(), [ALPHA], 50)).toEqual([]);
    });
  });

  describe("queueCounts", () => {
    it("counts waiting and failed jobs of one name and zeroes a name with no content", async () => {
      const alpha = queueIn(ALPHA);
      await addAndFail(alpha, workerFor(alpha), "f-1", envelope("org-a"));
      await alpha.add("job", envelope("org-a"), { jobId: "w-1" });
      await alpha.add("job", envelope("org-a"), { jobId: "w-2" });

      const counts = await queueCounts(options(), [ALPHA, BETA]);

      expect(counts).toEqual({
        [ALPHA]: { waiting: 2, active: 0, delayed: 0, failed: 1, completed: 0 },
        [BETA]: { waiting: 0, active: 0, delayed: 0, failed: 0, completed: 0 },
      });
    });

    it("maps active, delayed and completed counts to their own fields", async () => {
      const gamma = queueIn(GAMMA);
      const worker = workerFor(gamma);
      await addAndComplete(gamma, worker, "c-1", envelope("org-a"));
      await addAndComplete(gamma, worker, "c-2", envelope("org-a"));
      await addAndComplete(gamma, worker, "c-3", envelope("org-a"));
      await gamma.add("job", envelope("org-a"), { jobId: "a-1" });
      await worker.getNextJob(`token-${randomUUID()}`);
      await gamma.add("job", envelope("org-a"), {
        jobId: "d-1",
        delay: FAR_FUTURE_MS,
      });
      await gamma.add("job", envelope("org-a"), {
        jobId: "d-2",
        delay: FAR_FUTURE_MS,
      });

      const counts = await queueCounts(options(), [GAMMA]);

      expect(counts).toEqual({
        [GAMMA]: { waiting: 0, active: 1, delayed: 2, failed: 0, completed: 3 },
      });
    });

    it("ignores queues under another prefix", async () => {
      const alpha = queueIn(ALPHA);
      await alpha.add("job", envelope("org-a"), { jobId: "w-1" });

      const counts = await queueCounts(
        { ...options(), prefix: `${prefix}_other` },
        [ALPHA],
      );

      expect(counts).toEqual({
        [ALPHA]: { waiting: 0, active: 0, delayed: 0, failed: 0, completed: 0 },
      });
    });
  });
});
