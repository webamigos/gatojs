import { logger } from "@/shared/lib/logger";
import type {
  RateLimitOptions,
  RateLimitResult,
  RateLimitStorage,
} from "./memory-rate-limit-storage";

const DEFAULT_PREFIX = "gato:rate-limit:";
const WARN_INTERVAL_MS = 60_000;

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

type EvalClient = {
  eval(script: string, numKeys: number, ...args: string[]): Promise<unknown>;
};

type Options = {
  client: EvalClient;
  fallback: RateLimitStorage;
  prefix?: string;
  onError?: (error: unknown) => void;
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

export function createThrottledWarn(
  now: () => number = Date.now,
): (error: unknown) => void {
  let lastWarnAt = Number.NEGATIVE_INFINITY;
  return (error) => {
    const current = now();
    if (current - lastWarnAt < WARN_INTERVAL_MS) {
      return;
    }
    lastWarnAt = current;
    logger.warn(
      "[AUTH] Redis rate limit store failed, using in-process limiter",
      {
        error: error instanceof Error ? error.message : String(error),
      },
    );
  };
}

export function createRedisRateLimitStorage({
  client,
  fallback,
  prefix = DEFAULT_PREFIX,
  onError,
}: Options): RateLimitStorage {
  return {
    async consume(
      key: string,
      options: RateLimitOptions,
    ): Promise<RateLimitResult> {
      try {
        const reply = await client.eval(
          CONSUME_SCRIPT,
          1,
          `${prefix}${key}`,
          String(options.window * 1000),
        );
        const [count, ttlMs] = parseReply(reply);
        if (count <= options.max) {
          return { allowed: true, retryAfter: null };
        }
        return { allowed: false, retryAfter: Math.ceil(ttlMs / 1000) };
      } catch (error) {
        onError?.(error);
        return fallback.consume(key, options);
      }
    },
  };
}
