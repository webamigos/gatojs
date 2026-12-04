import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readWorkerHeartbeats } from "../worker-presence";

const redisUrl = process.env.INTEGRATION_REDIS_URL;

describe.skipIf(!redisUrl)("readWorkerHeartbeats on real Redis", () => {
  let client: Redis;
  let prefix: string;
  let otherPrefix: string;

  beforeEach(() => {
    const suffix = randomUUID().slice(0, 8);
    prefix = `jobs_presence_${suffix}_test`;
    otherPrefix = `jobs_presence_other_${suffix}_test`;
    client = new Redis(redisUrl ?? "", { maxRetriesPerRequest: null });
  });

  afterEach(async () => {
    const keys = [
      ...(await client.keys(`${prefix}*`)),
      ...(await client.keys(`${otherPrefix}*`)),
    ];
    if (keys.length > 0) {
      await client.del(...keys);
    }
    await client.quit();
  });

  it("returns the id and the epoch milliseconds of a numeric heartbeat and skips a non-numeric one", async () => {
    await client.set(`${prefix}:workers:h-1`, "1000");
    await client.set(`${prefix}:workers:h-2`, "abc");

    expect(await readWorkerHeartbeats(client, prefix)).toEqual([
      { id: "h-1", lastBeatAt: 1000 },
    ]);
  });

  it("returns every numeric heartbeat under the prefix", async () => {
    await client.set(`${prefix}:workers:web-1-11`, "2000");
    await client.set(`${prefix}:workers:web-2-22`, "3000");

    const beats = await readWorkerHeartbeats(client, prefix);

    expect(beats).toHaveLength(2);
    expect(beats).toEqual(
      expect.arrayContaining([
        { id: "web-1-11", lastBeatAt: 2000 },
        { id: "web-2-22", lastBeatAt: 3000 },
      ]),
    );
  });

  it("ignores heartbeats written under another prefix", async () => {
    await client.set(`${prefix}:workers:h-1`, "1000");
    await client.set(`${otherPrefix}:workers:h-3`, "5000");
    await client.set(`${prefix}x:workers:h-4`, "6000");

    expect(await readWorkerHeartbeats(client, prefix)).toEqual([
      { id: "h-1", lastBeatAt: 1000 },
    ]);
  });

  it("ignores other keys under the same prefix", async () => {
    await client.set(`${prefix}:workers:h-1`, "1000");
    await client.set(`${prefix}:something-else`, "7000");
    await client.set(`${prefix}:jobs.x:id`, "8000");

    expect(await readWorkerHeartbeats(client, prefix)).toEqual([
      { id: "h-1", lastBeatAt: 1000 },
    ]);
  });

  it("returns an empty list when no worker wrote a heartbeat", async () => {
    expect(await readWorkerHeartbeats(client, prefix)).toEqual([]);
  });

  it("skips an empty value", async () => {
    await client.set(`${prefix}:workers:h-1`, "");

    expect(await readWorkerHeartbeats(client, prefix)).toEqual([]);
  });

  it.each(["12abc", "abc12", "", "1.5", "-5", " 7", "1e3"])(
    "skips the non-digit value %j",
    async (value) => {
      await client.set(`${prefix}:workers:bad`, value);
      await client.set(`${prefix}:workers:good`, "4000");

      expect(await readWorkerHeartbeats(client, prefix)).toEqual([
        { id: "good", lastBeatAt: 4000 },
      ]);
    },
  );

  it("returns every heartbeat when the keys span several SCAN pages", async () => {
    const pipeline = client.pipeline();
    for (let index = 0; index < 350; index += 1) {
      pipeline.set(`${prefix}:workers:w-${index}`, String(10_000 + index));
    }
    await pipeline.exec();

    const beats = await readWorkerHeartbeats(client, prefix);

    expect(beats).toHaveLength(350);
    expect(new Set(beats.map((beat) => beat.id)).size).toBe(350);
    expect(beats).toContainEqual({ id: "w-0", lastBeatAt: 10_000 });
    expect(beats).toContainEqual({ id: "w-349", lastBeatAt: 10_349 });
  });
});
