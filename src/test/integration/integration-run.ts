import { integrationDatabaseUrl } from "./database-url";
import { integrationRedisUrl, redisDatabaseIndex } from "./redis-url";
import { readFreeConnections, readRedisDatabases } from "./server-limits";
import {
  allowedWorkers,
  DEFAULT_REDIS_DATABASES,
  missingRoom,
  requestedWorkers,
  type RunSize,
} from "./workers";

const ANSWER_DEADLINE_MS = 5_000;

type LimitReader = (url: string) => Promise<number | null>;

export interface LimitReaders {
  readRedisDatabases: LimitReader;
  readFreeConnections: LimitReader;
}

export interface IntegrationRun extends RunSize {
  reason?: string;
}

// WHY: the config must load when a server is down or hangs; the global setup then reports the
// real error of that server.
async function answerOrNull(
  reader: LimitReader,
  url: string,
): Promise<number | null> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ANSWER_DEADLINE_MS);
  });
  const answer = Promise.resolve(url)
    .then(reader)
    .catch(() => null);
  try {
    return await Promise.race([answer, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export async function integrationRun(
  env: Record<string, string | undefined> = process.env,
  readers: LimitReaders = { readRedisDatabases, readFreeConnections },
): Promise<IntegrationRun> {
  const requested = requestedWorkers(env.INTEGRATION_WORKERS);
  const redisUrl = integrationRedisUrl(env);
  const [databases, connections] = await Promise.all([
    answerOrNull(readers.readRedisDatabases, redisUrl),
    answerOrNull(readers.readFreeConnections, integrationDatabaseUrl(env)),
  ]);
  const room = {
    requested,
    redis:
      databases === null
        ? null
        : { base: redisDatabaseIndex(redisUrl), databases },
    freeConnections: connections ?? Number.POSITIVE_INFINITY,
  };
  const missing = missingRoom(room);
  return {
    workers: allowedWorkers(room),
    redisDatabases: databases ?? DEFAULT_REDIS_DATABASES,
    ...(missing === undefined
      ? {}
      : { reason: `Integration tests run in 1 process: ${missing}.` }),
  };
}
