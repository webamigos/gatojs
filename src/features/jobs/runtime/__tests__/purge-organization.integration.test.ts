import { randomUUID } from "node:crypto";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JobEnvelope } from "@/shared/lib/jobs";
import { consumerConnection } from "../connection";
import { purgeOrganizationJobs } from "../purge-organization";
import { redisClientListFilter } from "@/test/integration/redis-url";

const redisUrl = process.env.INTEGRATION_REDIS_URL;

const ALPHA = "jobs-test.alpha";
const BETA = "jobs-test.beta";
const GAMMA = "jobs-test.gamma";
const FAR_FUTURE_MS = 3_600_000;

function envelope(
  organizationId: string | null,
  payload: Record<string, unknown> = { n: 1 },
): JobEnvelope {
  return {
    v: 1,
    organizationId,
    actorUserId: null,
    serviceMode: false,
    cause: null,
    trace: null,
    failedReportedAt: null,
    payload,
  };
}

describe.skipIf(!redisUrl)("purgeOrganizationJobs on real Redis", () => {
  let prefix: string;
  let client: Redis;
  let queues: Queue[];
  let workers: Worker[];

  function queueIn(name: string, queuePrefix: string = prefix): Queue {
    const created = new Queue(name, {
      connection: client,
      prefix: queuePrefix,
    });
    queues.push(created);
    return created;
  }

  async function purge(organizationId: string): Promise<void> {
    await purgeOrganizationJobs({
      connection: consumerConnection({
        REDIS_URL: redisUrl ?? "",
        REDIS_PASSWORD: undefined,
      }),
      prefix,
      organizationId,
    });
  }

  async function activate(queue: Queue): Promise<string> {
    const worker = new Worker(queue.name, async () => undefined, {
      connection: client,
      prefix: queue.opts.prefix,
      autorun: false,
    });
    workers.push(worker);
    const job = await worker.getNextJob(`token-${randomUUID()}`);
    expect(await job?.getState()).toBe("active");
    return job?.id ?? "";
  }

  async function stateOf(queue: Queue, jobId: string): Promise<string> {
    const job = await queue.getJob(jobId);
    return job === undefined ? "missing" : await job.getState();
  }

  beforeEach(() => {
    prefix = `jobs_${randomUUID().slice(0, 8)}_test`;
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

  it("removes the organization's waiting, delayed and prioritized jobs and keeps the other organization's", async () => {
    const alpha = queueIn(ALPHA);
    await alpha.add("job", envelope("org-a"), { jobId: "a-waiting" });
    await alpha.add("job", envelope("org-a"), {
      jobId: "a-delayed",
      delay: FAR_FUTURE_MS,
    });
    await alpha.add("job", envelope("org-a"), {
      jobId: "a-prioritized",
      priority: 3,
    });
    await alpha.add("job", envelope("org-b"), { jobId: "b-waiting" });
    await alpha.add("job", envelope("org-b"), {
      jobId: "b-delayed",
      delay: FAR_FUTURE_MS,
    });
    await alpha.add("job", envelope("org-b"), {
      jobId: "b-prioritized",
      priority: 3,
    });

    await purge("org-a");

    expect(await stateOf(alpha, "a-waiting")).toBe("missing");
    expect(await stateOf(alpha, "a-delayed")).toBe("missing");
    expect(await stateOf(alpha, "a-prioritized")).toBe("missing");
    expect(await stateOf(alpha, "b-waiting")).toBe("waiting");
    expect(await stateOf(alpha, "b-delayed")).toBe("delayed");
    expect(await stateOf(alpha, "b-prioritized")).toBe("prioritized");
  });

  it("purges every queue under the prefix", async () => {
    const queuesByName = [queueIn(ALPHA), queueIn(BETA), queueIn(GAMMA)];
    for (const queue of queuesByName) {
      await queue.add("job", envelope("org-a"), { jobId: "a-job" });
      await queue.add("job", envelope("org-b"), { jobId: "b-job" });
    }

    await purge("org-a");

    for (const queue of queuesByName) {
      expect(await stateOf(queue, "a-job")).toBe("missing");
      expect(await stateOf(queue, "b-job")).toBe("waiting");
    }
  });

  it("leaves the organization's active jobs running", async () => {
    const alpha = queueIn(ALPHA);
    await alpha.add("job", envelope("org-a"), { jobId: "a-active" });
    const activeId = await activate(alpha);
    await alpha.add("job", envelope("org-a"), { jobId: "a-waiting" });

    await purge("org-a");

    expect(activeId).toBe("a-active");
    expect(await stateOf(alpha, "a-active")).toBe("active");
    expect(await stateOf(alpha, "a-waiting")).toBe("missing");
  });

  it("leaves another organization's active jobs running", async () => {
    const alpha = queueIn(ALPHA);
    await alpha.add("job", envelope("org-b"), { jobId: "b-active" });
    await activate(alpha);
    await alpha.add("job", envelope("org-a"), { jobId: "a-waiting" });

    await purge("org-a");

    expect(await stateOf(alpha, "b-active")).toBe("active");
    expect(await stateOf(alpha, "a-waiting")).toBe("missing");
  });

  it("leaves system jobs, even one whose payload names the removed organization", async () => {
    const alpha = queueIn(ALPHA);
    await alpha.add("job", envelope(null, {}), { jobId: "system-plain" });
    await alpha.add("job", envelope(null, { removedOrganizationId: "org-a" }), {
      jobId: "system-purge",
    });
    await alpha.add("job", envelope("org-a"), { jobId: "a-waiting" });

    await purge("org-a");

    expect(await stateOf(alpha, "system-plain")).toBe("waiting");
    expect(await stateOf(alpha, "system-purge")).toBe("waiting");
    expect(await stateOf(alpha, "a-waiting")).toBe("missing");
  });

  it("does not touch queues under another prefix, including one that extends this prefix", async () => {
    const mine = queueIn(ALPHA);
    const extended = queueIn(ALPHA, `${prefix}x`);
    const unrelated = queueIn(ALPHA, `jobs_${randomUUID().slice(0, 8)}_test`);
    for (const queue of [mine, extended, unrelated]) {
      await queue.add("job", envelope("org-a"), { jobId: "a-waiting" });
    }

    await purge("org-a");

    expect(await stateOf(mine, "a-waiting")).toBe("missing");
    expect(await stateOf(extended, "a-waiting")).toBe("waiting");
    expect(await stateOf(unrelated, "a-waiting")).toBe("waiting");
  });

  it("removes every one of the organization's jobs in a large queue and none of the other's", async () => {
    const alpha = queueIn(ALPHA);
    const bulk = Array.from({ length: 1200 }, (_unused, index) => ({
      name: "job",
      data: envelope(index % 2 === 0 ? "org-a" : "org-b"),
      opts: { jobId: `job-${index}` },
    }));
    await alpha.addBulk(bulk);

    await purge("org-a");

    const counts = await alpha.getJobCounts("waiting");
    expect(counts.waiting).toBe(600);
    expect(await stateOf(alpha, "job-0")).toBe("missing");
    expect(await stateOf(alpha, "job-1198")).toBe("missing");
    expect(await stateOf(alpha, "job-1")).toBe("waiting");
    expect(await stateOf(alpha, "job-1199")).toBe("waiting");
  });

  it("keeps non-queue keys under the prefix such as worker heartbeats", async () => {
    const alpha = queueIn(ALPHA);
    await alpha.add("job", envelope("org-a"), { jobId: "a-waiting" });
    await client.set(`${prefix}:workers:host-1`, "alive");

    await purge("org-a");

    expect(await client.get(`${prefix}:workers:host-1`)).toBe("alive");
    await client.del(`${prefix}:workers:host-1`);
  });

  it("leaves the organization's completed, failed and lock-lost active jobs and the other organization's", async () => {
    const alpha = queueIn(ALPHA);
    const worker = new Worker(ALPHA, async () => undefined, {
      connection: client,
      prefix,
      autorun: false,
    });
    workers.push(worker);
    const settled = [
      ["a-completed", "org-a", "complete"],
      ["a-failed", "org-a", "fail"],
      ["b-completed", "org-b", "complete"],
      ["b-failed", "org-b", "fail"],
    ] as const;
    for (const [jobId, organizationId, outcome] of settled) {
      await alpha.add("job", envelope(organizationId), { jobId });
      const token = `token-${jobId}`;
      const job = await worker.getNextJob(token);
      if (outcome === "complete") {
        await job?.moveToCompleted(undefined, token, false);
      } else {
        await job?.moveToFailed(new Error("boom"), token, false);
      }
    }
    await alpha.add("job", envelope("org-a"), { jobId: "a-lost-lock" });
    const lostToken = "token-lost";
    await worker.getNextJob(lostToken);
    await client.del(`${prefix}:${ALPHA}:a-lost-lock:lock`);
    await alpha.add("job", envelope("org-a"), { jobId: "a-waiting" });

    await purge("org-a");

    expect(await stateOf(alpha, "a-completed")).toBe("completed");
    expect(await stateOf(alpha, "a-failed")).toBe("failed");
    expect(await stateOf(alpha, "a-lost-lock")).toBe("active");
    expect(await stateOf(alpha, "b-completed")).toBe("completed");
    expect(await stateOf(alpha, "b-failed")).toBe("failed");
    expect(await stateOf(alpha, "a-waiting")).toBe("missing");
  });

  it("releases the Redis connection it opened once the purge is done", async () => {
    const alpha = queueIn(ALPHA);
    await alpha.add("job", envelope("org-a"), { jobId: "a-waiting" });
    const connectedClients = async () => {
      const list = (await client.client("LIST")) as string;
      return list
        .split("\n")
        .filter((line) => line.includes(redisClientListFilter(redisUrl ?? "")))
        .length;
    };
    const before = await connectedClients();

    await purge("org-a");

    await vi.waitFor(
      async () => expect(await connectedClients()).toBe(before),
      { timeout: 2000, interval: 50 },
    );
  });

  it("resolves when the prefix has no queues", async () => {
    await expect(purge("org-a")).resolves.toBeUndefined();
  });

  it("is safe to run twice", async () => {
    const alpha = queueIn(ALPHA);
    await alpha.add("job", envelope("org-a"), { jobId: "a-waiting" });
    await alpha.add("job", envelope("org-b"), { jobId: "b-waiting" });

    await purge("org-a");
    await purge("org-a");

    expect(await stateOf(alpha, "a-waiting")).toBe("missing");
    expect(await stateOf(alpha, "b-waiting")).toBe("waiting");
  });
});
