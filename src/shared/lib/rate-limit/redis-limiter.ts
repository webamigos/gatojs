import { stateBeforeNextCall, stateOfCountedCall } from "./limit-state";
import type { RateLimiter, RateLimitRule } from "./types";

const CONSUME_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {count, ttl}
`;

const PEEK_SCRIPT = `
local count = tonumber(redis.call('GET', KEYS[1]) or 0)
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  ttl = tonumber(ARGV[1])
end
return {count, ttl}
`;

export type EvalClient = {
  eval(script: string, numKeys: number, ...args: string[]): Promise<unknown>;
};

function parseReply(reply: unknown): [number, number] {
  if (
    !Array.isArray(reply) ||
    reply.length !== 2 ||
    !reply.every((item) => typeof item === "number")
  ) {
    throw new Error("Unexpected rate limit script reply");
  }
  return [reply[0], reply[1]];
}

export function createRedisLimiter({
  client,
  prefix,
}: {
  client: EvalClient;
  prefix: string;
}): RateLimiter {
  async function countedWindow(
    script: string,
    key: string,
    { windowSeconds, max }: RateLimitRule,
  ) {
    const reply = await client.eval(
      script,
      1,
      `${prefix}${key}`,
      String(windowSeconds * 1000),
    );
    const [count, resetMs] = parseReply(reply);
    return { count, max, resetMs };
  }

  return {
    consume: async (key, rule) =>
      stateOfCountedCall(await countedWindow(CONSUME_SCRIPT, key, rule)),
    peek: async (key, rule) =>
      stateBeforeNextCall(await countedWindow(PEEK_SCRIPT, key, rule)),
  };
}
