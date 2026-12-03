import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { purgeJobKeys, runPurgeCli } from "../purge";

const redisUrl = process.env.INTEGRATION_REDIS_URL;
const MANY_KEYS = 250;
const PAGED_KEYS = 1200;
const TSX = path.join(process.cwd(), "node_modules", ".bin", "tsx");
const PURGE_CLI = path.join(
  process.cwd(),
  "src/features/jobs/worker/purge-cli.ts",
);

function silentIo() {
  return { info: () => undefined, error: () => undefined };
}

describe.skipIf(!redisUrl)("jobs:purge (Redis)", () => {
  let client: Redis;
  let prefix: string;
  let lookalikePrefix: string;
  let otherPrefix: string;

  async function keysUnder(keyPrefix: string): Promise<string[]> {
    return (await client.keys(`${keyPrefix}:*`)).sort();
  }

  async function seed(): Promise<void> {
    const queue = new Queue("fixture.send", { connection: client, prefix });
    await queue.add("fixture.send", { n: 1 });
    await queue.upsertJobScheduler("fixture.daily", { pattern: "0 3 * * *" });
    await queue.close();
    const pipeline = client.pipeline();
    for (let index = 0; index < MANY_KEYS; index += 1) {
      pipeline.set(`${prefix}:bulk:${index}`, "1");
    }
    pipeline.set(`${prefix}:workers:host-1`, "1", "EX", 30);
    pipeline.set(`${lookalikePrefix}:fixture.send:id`, "1");
    pipeline.set(`${otherPrefix}:fixture.send:id`, "1");
    await pipeline.exec();
  }

  function env(nodeEnv: string): Record<string, string | undefined> {
    return { REDIS_URL: redisUrl, JOBS_PREFIX: prefix, NODE_ENV: nodeEnv };
  }

  beforeEach(async () => {
    const id = randomUUID().slice(0, 8);
    prefix = `t9a_purge_${id}_test`;
    lookalikePrefix = `${prefix}2`;
    otherPrefix = `t9a_other_${id}_test`;
    expect(prefix.endsWith("_test")).toBe(true);
    client = new Redis(redisUrl ?? "", { maxRetriesPerRequest: null });
    await seed();
    expect((await keysUnder(prefix)).length).toBeGreaterThan(MANY_KEYS);
  });

  afterEach(async () => {
    for (const keyPrefix of [prefix, lookalikePrefix, otherPrefix]) {
      const keys = await client.keys(`${keyPrefix}:*`);
      if (keys.length > 0) {
        await client.del(...keys);
      }
    }
    await client.quit();
  });

  it("purgeJobKeys deletes every key under <prefix>: and no other prefix", async () => {
    await purgeJobKeys({ client, prefix });

    expect(await keysUnder(prefix)).toStrictEqual([]);
    expect(await keysUnder(lookalikePrefix)).toStrictEqual([
      `${lookalikePrefix}:fixture.send:id`,
    ]);
    expect(await keysUnder(otherPrefix)).toStrictEqual([
      `${otherPrefix}:fixture.send:id`,
    ]);
  });

  it("removes queues, schedulers and heartbeats under the prefix", async () => {
    await purgeJobKeys({ client, prefix });

    const queue = new Queue("fixture.send", { connection: client, prefix });
    const schedulers = await queue.getJobSchedulers();
    const counts = await queue.getJobCounts();
    await queue.close();
    expect(schedulers).toStrictEqual([]);
    expect(Object.values(counts).every((count) => count === 0)).toBe(true);
    expect(await client.exists(`${prefix}:workers:host-1`)).toBe(0);
  });

  it("runPurgeCli --yes purges and exits 0", async () => {
    const code = await runPurgeCli({
      argv: ["--yes"],
      env: env("development"),
      io: silentIo(),
    });

    expect(code).toBe(0);
    expect(await keysUnder(prefix)).toStrictEqual([]);
    expect(await keysUnder(lookalikePrefix)).toHaveLength(1);
    expect(await keysUnder(otherPrefix)).toHaveLength(1);
  });

  it("runPurgeCli without --yes exits 1 and deletes nothing", async () => {
    const before = await keysUnder(prefix);

    const code = await runPurgeCli({
      argv: [],
      env: env("development"),
      io: silentIo(),
    });

    expect(code).toBe(1);
    expect(await keysUnder(prefix)).toStrictEqual(before);
  });

  it("runPurgeCli in production without --force exits 1 and deletes nothing", async () => {
    const before = await keysUnder(prefix);

    const code = await runPurgeCli({
      argv: ["--yes"],
      env: env("production"),
      io: silentIo(),
    });

    expect(code).toBe(1);
    expect(await keysUnder(prefix)).toStrictEqual(before);
  });

  it("runPurgeCli in production with --force purges", async () => {
    const code = await runPurgeCli({
      argv: ["--yes", "--force"],
      env: env("production"),
      io: silentIo(),
    });

    expect(code).toBe(0);
    expect(await keysUnder(prefix)).toStrictEqual([]);
    expect(await keysUnder(otherPrefix)).toHaveLength(1);
  });

  it("the purge-cli script purges with --yes and exits 0", async () => {
    const result = spawnSync(TSX, [PURGE_CLI, "--yes"], {
      env: { ...process.env, ...env("development") },
      encoding: "utf8",
      timeout: 60_000,
    });

    expect(result.status).toBe(0);
    expect(await keysUnder(prefix)).toStrictEqual([]);
    expect(await keysUnder(otherPrefix)).toHaveLength(1);
  }, 70_000);

  it("the purge-cli script refuses in production without --force", async () => {
    const result = spawnSync(TSX, [PURGE_CLI, "--yes"], {
      env: { ...process.env, ...env("production") },
      encoding: "utf8",
      timeout: 60_000,
    });

    expect(result.status).toBe(1);
    expect((await keysUnder(prefix)).length).toBeGreaterThan(MANY_KEYS);
  }, 70_000);

  it("purgeJobKeys returns the number of keys it deleted across several SCAN pages", async () => {
    const pagedPrefix = `${prefix}_paged`;
    const pipeline = client.pipeline();
    for (let index = 0; index < PAGED_KEYS; index += 1) {
      pipeline.set(`${pagedPrefix}:k:${index}`, "1");
    }
    await pipeline.exec();

    const deleted = await purgeJobKeys({ client, prefix: pagedPrefix });

    expect(deleted).toBe(1200);
    expect(await keysUnder(pagedPrefix)).toStrictEqual([]);
  });

  it("purgeJobKeys returns 0 when nothing lives under the prefix", async () => {
    expect(await purgeJobKeys({ client, prefix: `${prefix}_empty` })).toBe(0);
  });

  it("runPurgeCli refuses TARGET_ENV=production in development without --force", async () => {
    const before = await keysUnder(prefix);
    const errors: string[] = [];

    const code = await runPurgeCli({
      argv: ["--yes"],
      env: { ...env("development"), TARGET_ENV: "production" },
      io: { info: () => undefined, error: (message) => errors.push(message) },
    });

    expect(code).toBe(1);
    expect(errors).toStrictEqual([
      "jobs:purge refuses to run with NODE_ENV=production; pass --force as well",
    ]);
    expect(await keysUnder(prefix)).toStrictEqual(before);
  });

  it("runPurgeCli refuses NODE_ENV=production with TARGET_ENV=staging without --force", async () => {
    const before = await keysUnder(prefix);

    const code = await runPurgeCli({
      argv: ["--yes"],
      env: { ...env("production"), TARGET_ENV: "staging" },
      io: silentIo(),
    });

    expect(code).toBe(1);
    expect(await keysUnder(prefix)).toStrictEqual(before);
  });

  it("runPurgeCli reports how many keys it deleted and disconnects its client", async () => {
    const countedPrefix = `${prefix}_counted`;
    await client.mset(
      `${countedPrefix}:a`,
      "1",
      `${countedPrefix}:b`,
      "1",
      `${countedPrefix}:c`,
      "1",
    );
    const disconnect = vi.spyOn(Redis.prototype, "disconnect");
    const messages: string[] = [];

    const code = await runPurgeCli({
      argv: ["--yes"],
      env: { ...env("development"), JOBS_PREFIX: countedPrefix },
      io: { info: (message) => messages.push(message), error: () => undefined },
    });

    expect(code).toBe(0);
    expect(messages).toStrictEqual([
      `jobs:purge deleted 3 keys under ${countedPrefix}:`,
    ]);
    expect(disconnect).toHaveBeenCalledTimes(1);
    disconnect.mockRestore();
  });
});
