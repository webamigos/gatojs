import { randomUUID } from "node:crypto";
import os from "node:os";
import { Redis } from "ioredis";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startHeartbeat } from "../heartbeat";

const redisUrl = process.env.INTEGRATION_REDIS_URL;

describe.skipIf(!redisUrl)("heartbeat (Redis)", () => {
  let client: Redis;
  let prefix: string;

  beforeEach(() => {
    prefix = `t9a_heartbeat_${randomUUID().slice(0, 8)}_test`;
    expect(prefix.endsWith("_test")).toBe(true);
    client = new Redis(redisUrl ?? "", { maxRetriesPerRequest: null });
  });

  afterEach(async () => {
    const keys = await client.keys(`${prefix}:*`);
    if (keys.length > 0) {
      await client.del(...keys);
    }
    await client.quit();
  });

  it("writes <prefix>:workers:<host>-<pid> with a TTL between 1 and 30 s", async () => {
    const key = `${prefix}:workers:${os.hostname()}-${process.pid}`;

    const heartbeat = await startHeartbeat({ client, prefix });
    const ttl = await client.ttl(key);
    await heartbeat.stop();

    expect(ttl).toBeGreaterThanOrEqual(1);
    expect(ttl).toBeLessThanOrEqual(30);
  });

  it("writes exactly one key under the prefix", async () => {
    const heartbeat = await startHeartbeat({
      client,
      prefix,
      host: "worker-a",
      pid: 7,
    });
    const keys = await client.keys(`${prefix}:*`);
    await heartbeat.stop();

    expect(keys).toStrictEqual([`${prefix}:workers:worker-a-7`]);
  });

  it("removes the key on stop", async () => {
    const heartbeat = await startHeartbeat({
      client,
      prefix,
      host: "worker-a",
      pid: 7,
    });

    await heartbeat.stop();

    expect(await client.exists(`${prefix}:workers:worker-a-7`)).toBe(0);
  });
});
