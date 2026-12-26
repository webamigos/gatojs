import { Redis } from "ioredis";
import { Client } from "pg";
import { DEFAULT_REDIS_DATABASES } from "./workers";

const ANSWER_TIMEOUT_MS = 2_000;

const FREE_CONNECTIONS = `
  SELECT current_setting('max_connections')::int
    - current_setting('superuser_reserved_connections')::int
    - (SELECT count(*) FROM pg_stat_activity WHERE datname IS NOT NULL)::int
    AS free`;

export async function readFreeConnections(
  databaseUrl: string,
): Promise<number | null> {
  const url = new URL(databaseUrl);
  url.pathname = "/postgres";
  const client = new Client({
    connectionString: url.toString(),
    connectionTimeoutMillis: ANSWER_TIMEOUT_MS,
    query_timeout: ANSWER_TIMEOUT_MS,
  });
  client.on("error", () => undefined);
  await client.connect();
  try {
    const { rows } = await client.query<{ free: number }>(FREE_CONNECTIONS);
    return rows[0]?.free ?? null;
  } finally {
    await client.end();
  }
}

async function configuredDatabases(client: Redis): Promise<number> {
  const answer: unknown = await client.config("GET", "databases");
  const count = Number(Array.isArray(answer) ? answer[1] : undefined);
  return Number.isInteger(count) && count > 0 ? count : DEFAULT_REDIS_DATABASES;
}

export async function readRedisDatabases(
  redisUrl: string,
): Promise<number | null> {
  const url = new URL(redisUrl);
  url.pathname = "/0";
  const client = new Redis(url.toString(), {
    lazyConnect: true,
    connectTimeout: ANSWER_TIMEOUT_MS,
    commandTimeout: ANSWER_TIMEOUT_MS,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
  });
  client.on("error", () => undefined);
  try {
    await client.connect();
    await client.ping();
    // WHY: a managed Redis often forbids CONFIG; it answered PING, so the usual number is assumed.
    return await configuredDatabases(client).catch(
      () => DEFAULT_REDIS_DATABASES,
    );
  } finally {
    client.disconnect();
  }
}
