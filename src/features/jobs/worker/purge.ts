import { resolveTargetEnv } from "@gatojs/env";
import { consumerConnection, redisClient } from "../runtime/connection";
import { readJobsEnv } from "../env";

const SCAN_COUNT = 500;
const CONNECT_TIMEOUT_MS = 3000;

export interface PurgeClient {
  scan(
    cursor: string,
    match: "MATCH",
    pattern: string,
    count: "COUNT",
    amount: number,
  ): Promise<[string, string[]]>;
  del(...keys: string[]): Promise<number>;
}

export interface PurgeIo {
  info(message: string): void;
  error(message: string): void;
}

export interface PurgeCliOptions {
  argv: readonly string[];
  env: Record<string, string | undefined>;
  io: PurgeIo;
}

export function purgeMatchPattern(prefix: string): string {
  return `${prefix}:*`;
}

export async function purgeJobKeys(options: {
  client: PurgeClient;
  prefix: string;
}): Promise<number> {
  const pattern = purgeMatchPattern(options.prefix);
  let cursor = "0";
  let deleted = 0;
  do {
    const [next, keys] = await options.client.scan(
      cursor,
      "MATCH",
      pattern,
      "COUNT",
      SCAN_COUNT,
    );
    cursor = next;
    if (keys.length > 0) {
      deleted += await options.client.del(...keys);
    }
  } while (cursor !== "0");
  return deleted;
}

function signalsProduction(env: PurgeCliOptions["env"]): boolean {
  return (
    resolveTargetEnv(env) === "production" ||
    resolveTargetEnv({ NODE_ENV: env.NODE_ENV }) === "production"
  );
}

function refusal(options: PurgeCliOptions): string | undefined {
  if (!options.argv.includes("--yes")) {
    return "jobs:purge deletes every job key; pass --yes to confirm";
  }
  if (signalsProduction(options.env) && !options.argv.includes("--force")) {
    return "jobs:purge refuses to run with NODE_ENV=production; pass --force as well";
  }
  return undefined;
}

function redisAddress(redisUrl: string): string {
  const { hostname, port } = new URL(redisUrl);
  return `${hostname}:${port === "" ? "6379" : port}`;
}

export async function runPurgeCli(options: PurgeCliOptions): Promise<number> {
  const refused = refusal(options);
  if (refused !== undefined) {
    options.io.error(refused);
    return 1;
  }
  const env = readJobsEnv(options.env);
  const connection = consumerConnection(env);
  const client = redisClient({
    ...connection,
    options: {
      ...connection.options,
      connectTimeout: CONNECT_TIMEOUT_MS,
      retryStrategy: () => null,
    },
  });
  client.on("error", () => undefined);
  try {
    try {
      await client.connect();
    } catch {
      options.io.error(
        `jobs:purge could not connect to Redis at ${redisAddress(env.REDIS_URL)}`,
      );
      return 1;
    }
    const deleted = await purgeJobKeys({ client, prefix: env.JOBS_PREFIX });
    options.io.info(
      `jobs:purge deleted ${deleted} keys under ${env.JOBS_PREFIX}:`,
    );
    return 0;
  } finally {
    client.disconnect();
  }
}
