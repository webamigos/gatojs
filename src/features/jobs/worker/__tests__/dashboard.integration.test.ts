import { randomUUID } from "node:crypto";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startWorkerHttp, type WorkerHttpServer } from "../http";
import type { WorkerDashboardOptions } from "../dashboard/options";

const redisUrl = process.env.INTEGRATION_REDIS_URL;

const ALPHA = "dash-test.alpha";
const BETA = "dash-test.beta";
const GAMMA = "dash-test.gamma";
const PASSWORD = "correct-horse-battery-staple";
const GOOD = `Basic ${Buffer.from(`admin:${PASSWORD}`).toString("base64")}`;
const WRONG = `Basic ${Buffer.from("admin:wrong-password-entirely").toString("base64")}`;

describe.skipIf(!redisUrl)("worker dashboard over HTTP on real Redis", () => {
  let prefix: string;
  let otherPrefix: string;
  let client: Redis;
  let queues: Queue[];
  let workers: Worker[];
  let server: WorkerHttpServer | undefined;

  function queueIn(name: string, queuePrefix = prefix): Queue {
    const created = new Queue(name, {
      connection: client,
      prefix: queuePrefix,
    });
    queues.push(created);
    return created;
  }

  async function failedJobIn(queue: Queue, jobId: string): Promise<void> {
    const worker = new Worker(queue.name, async () => undefined, {
      connection: client,
      prefix,
      autorun: false,
    });
    workers.push(worker);
    await queue.add("job", { n: 1 }, { jobId });
    const token = `token-${randomUUID()}`;
    const job = await worker.getNextJob(token);
    await job?.moveToFailed(new Error("boom"), token, false);
  }

  async function start(
    given: readonly Queue[],
    readOnly: boolean,
  ): Promise<WorkerHttpServer> {
    const dashboard: WorkerDashboardOptions = {
      user: "admin",
      password: PASSWORD,
      readOnly,
      queues: () => given,
    };
    server = await startWorkerHttp({ port: 0, host: "127.0.0.1", dashboard });
    return server;
  }

  function request(
    target: WorkerHttpServer,
    path: string,
    authorization?: string,
    method = "GET",
  ): Promise<Response> {
    return fetch(`http://127.0.0.1:${target.port}${path}`, {
      method,
      headers: authorization === undefined ? {} : { authorization },
    });
  }

  beforeEach(() => {
    prefix = `dash_${randomUUID().slice(0, 8)}_test`;
    otherPrefix = `dash_other_${randomUUID().slice(0, 8)}_test`;
    expect(prefix.endsWith("_test")).toBe(true);
    expect(otherPrefix.endsWith("_test")).toBe(true);
    client = new Redis(redisUrl ?? "", { maxRetriesPerRequest: null });
    queues = [];
    workers = [];
    server = undefined;
  });

  afterEach(async () => {
    await server?.close();
    await Promise.all(workers.map((worker) => worker.close(true)));
    for (const queue of queues) {
      await queue.obliterate({ force: true });
      await queue.close();
    }
    await client.quit();
  });

  describe("page", () => {
    it("answers 401 with the jobs realm challenge without credentials", async () => {
      const target = await start([queueIn(ALPHA)], true);

      const response = await request(target, "/admin/queues");

      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toBe(
        'Basic realm="jobs"',
      );
      expect(await response.text()).toBe("unauthorized");
    });

    it("answers 401 for wrong credentials", async () => {
      const target = await start([queueIn(ALPHA)], true);

      const response = await request(target, "/admin/queues", WRONG);

      expect(response.status).toBe(401);
    });

    it("serves the dashboard as HTML for the correct credentials", async () => {
      const target = await start([queueIn(ALPHA)], true);

      const response = await request(target, "/admin/queues", GOOD);

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toMatch(/^text\/html/);
    });

    it("embeds the /admin/queues base path and serves a static asset under it", async () => {
      const target = await start([queueIn(ALPHA)], true);

      const page = await request(target, "/admin/queues", GOOD);
      const html = await page.text();
      const assetPath = /<script defer src="(static\/[^"]+\.js)"/.exec(
        html,
      )?.[1];
      const asset = await request(target, `/admin/queues/${assetPath}`, GOOD);

      expect(html).toContain('<base href="/admin/queues/" />');
      expect(assetPath).toBeDefined();
      expect(asset.status).toBe(200);
      expect(asset.headers.get("content-type")).toMatch(/javascript/);
    });

    it("serves the dashboard for many authorized requests", async () => {
      const target = await start([queueIn(ALPHA)], true);

      const first = await request(target, "/admin/queues", GOOD);
      const second = await request(target, "/admin/queues", GOOD);

      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
    });

    it("answers 404 for a path that only starts with the prefix text", async () => {
      const target = await start([queueIn(ALPHA)], true);

      const response = await request(target, "/admin/queuesX", GOOD);

      expect(response.status).toBe(404);
      expect(await response.text()).toBe("not found");
    });

    it("answers /health 200 ok with no credentials while the dashboard runs", async () => {
      const target = await start([queueIn(ALPHA)], true);

      const response = await request(target, "/health");

      expect(response.status).toBe(200);
      expect(await response.text()).toBe("ok");
    });
  });

  describe("queue list", () => {
    it("lists exactly the two queues it was given", async () => {
      const target = await start([queueIn(ALPHA), queueIn(BETA)], true);

      const response = await request(target, "/admin/queues/api/queues", GOOD);
      const body = (await response.json()) as {
        queues: Array<{ name: string }>;
      };

      expect(response.status).toBe(200);
      expect(body.queues.map((entry) => entry.name).sort()).toStrictEqual([
        ALPHA,
        BETA,
      ]);
    });

    it("does not list a queue that was not given", async () => {
      queueIn(GAMMA);
      const target = await start([queueIn(ALPHA)], true);

      const response = await request(target, "/admin/queues/api/queues", GOOD);
      const body = (await response.json()) as {
        queues: Array<{ name: string }>;
      };

      expect(body.queues.map((entry) => entry.name)).toStrictEqual([ALPHA]);
    });

    it("does not list queues of another prefix", async () => {
      queueIn(GAMMA, otherPrefix);
      const target = await start([queueIn(ALPHA), queueIn(BETA)], true);

      const response = await request(target, "/admin/queues/api/queues", GOOD);
      const body = (await response.json()) as {
        queues: Array<{ name: string }>;
      };

      expect(body.queues.map((entry) => entry.name).sort()).toStrictEqual([
        ALPHA,
        BETA,
      ]);
    });

    it("requires credentials for the API", async () => {
      const target = await start([queueIn(ALPHA)], true);

      const response = await request(target, "/admin/queues/api/queues");

      expect(response.status).toBe(401);
    });
  });

  describe("retrying a failed job", () => {
    it("is refused with 405 read-only and leaves the job failed when the dashboard is read-only", async () => {
      const alpha = queueIn(ALPHA);
      await failedJobIn(alpha, "f-1");
      const target = await start([alpha], true);

      const response = await request(
        target,
        `/admin/queues/api/queues/${ALPHA}/f-1/retry`,
        GOOD,
        "PUT",
      );

      expect(response.status).toBe(405);
      expect(await response.json()).toMatchObject({
        error: { key: "ERRORS.QUEUE_READ_ONLY" },
      });
      expect(await alpha.getJobState("f-1")).toBe("failed");
      expect(await alpha.getFailedCount()).toBe(1);
    });

    it("moves the job back to waiting when the dashboard is not read-only", async () => {
      const alpha = queueIn(ALPHA);
      await failedJobIn(alpha, "f-1");
      const target = await start([alpha], false);

      const response = await request(
        target,
        `/admin/queues/api/queues/${ALPHA}/f-1/retry`,
        GOOD,
        "PUT",
      );

      expect(response.status).toBeGreaterThanOrEqual(200);
      expect(response.status).toBeLessThan(300);
      expect(await alpha.getJobState("f-1")).toBe("waiting");
      expect(await alpha.getFailedCount()).toBe(0);
    });

    it("is refused without credentials even when the dashboard is not read-only", async () => {
      const alpha = queueIn(ALPHA);
      await failedJobIn(alpha, "f-1");
      const target = await start([alpha], false);

      const response = await request(
        target,
        `/admin/queues/api/queues/${ALPHA}/f-1/retry`,
        undefined,
        "PUT",
      );

      expect(response.status).toBe(401);
      expect(await alpha.getJobState("f-1")).toBe("failed");
    });
  });
});
