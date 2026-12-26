import { assertTestDatabase, TEST_DATABASE_SUFFIX } from "./database-url";
import { redisDatabaseIndex } from "./redis-url";

export const DEFAULT_INTEGRATION_WORKERS = 4;
export const DEFAULT_REDIS_DATABASES = 16;

const CONNECTIONS_PER_WORKER = 20;

export interface RunSize {
  workers: number;
  redisDatabases: number;
}

interface ServerRoom {
  requested: number;
  redis: { base: number; databases: number } | null;
  freeConnections: number;
}

interface RedisPlace {
  worker: number;
  workers: number;
  databases: number;
}

export function requestedWorkers(value: string | undefined): number {
  if (value === undefined || value === "") {
    return DEFAULT_INTEGRATION_WORKERS;
  }
  if (!/^([1-9]|1[0-6])$/.test(value)) {
    throw new Error(
      `INTEGRATION_WORKERS must be a whole number from 1 to 16 (got: "${value}")`,
    );
  }
  return Number(value);
}

export function workerDatabaseUrl(databaseUrl: string, worker: number): string {
  const name = assertTestDatabase(databaseUrl);
  const project = name.slice(0, -TEST_DATABASE_SUFFIX.length);
  const url = new URL(databaseUrl);
  url.pathname = `/${encodeURIComponent(`${project}_${worker}${TEST_DATABASE_SUFFIX}`)}`;
  return url.toString();
}

function fitsUpwards(base: number, workers: number, databases: number) {
  return base + workers <= databases;
}

function fitsDownwards(base: number, workers: number) {
  return base - workers + 1 >= 0;
}

export function workerRedisIndex(input: RedisPlace & { base: number }): number {
  const { base, worker, workers, databases } = input;
  if (fitsUpwards(base, workers, databases)) {
    return base + worker - 1;
  }
  if (!fitsDownwards(base, workers)) {
    throw new Error(
      `Redis database ${base} of ${databases} leaves no room for ${workers} processes`,
    );
  }
  return base - worker + 1;
}

export function workerRedisUrl(
  input: RedisPlace & { redisUrl: string },
): string {
  const { redisUrl, ...place } = input;
  const index = workerRedisIndex({
    ...place,
    base: redisDatabaseIndex(redisUrl),
  });
  const url = new URL(redisUrl);
  url.pathname = `/${index}`;
  return url.toString();
}

export function missingRoom(input: ServerRoom): string | undefined {
  const { requested, redis, freeConnections } = input;
  const neededConnections = requested * CONNECTIONS_PER_WORKER;
  if (requested === 1) {
    return undefined;
  }
  if (redis !== null && redis.databases < requested) {
    return `Redis has ${redis.databases} databases and ${requested} processes need ${requested}`;
  }
  if (
    redis !== null &&
    !fitsUpwards(redis.base, requested, redis.databases) &&
    !fitsDownwards(redis.base, requested)
  ) {
    return `Redis database ${redis.base} of ${redis.databases} leaves no room for ${requested} processes`;
  }
  if (freeConnections < neededConnections) {
    return `PostgreSQL has room for ${freeConnections} more connections and ${requested} processes need ${neededConnections}`;
  }
  return undefined;
}

export function allowedWorkers(input: ServerRoom): number {
  return missingRoom(input) === undefined ? input.requested : 1;
}

export function runSizeEnv(size: RunSize): Record<string, string> {
  return {
    INTEGRATION_RUN_WORKERS: String(size.workers),
    INTEGRATION_RUN_REDIS_DATABASES: String(size.redisDatabases),
  };
}

export function readRunSize(env: Record<string, string | undefined>): RunSize {
  return {
    workers: Number(env.INTEGRATION_RUN_WORKERS ?? 1),
    redisDatabases: Number(
      env.INTEGRATION_RUN_REDIS_DATABASES ?? DEFAULT_REDIS_DATABASES,
    ),
  };
}
