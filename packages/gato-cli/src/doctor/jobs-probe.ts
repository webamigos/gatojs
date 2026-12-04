// WHY: the bundle banner already declares createRequire at top level; the alias avoids a duplicate binding.
import { createRequire as createProjectRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { JobsDoctorInput } from "./jobs.js";

export interface RedisProbeClient {
  scan(
    cursor: string,
    ...args: (string | number)[]
  ): Promise<[string, string[]]>;
  mget(...keys: string[]): Promise<(string | null)[]>;
  disconnect(): void;
}

export interface ProbeJobsRedisOptions {
  projectDir: string;
  redisUrl: string;
  password?: string;
  prefix: string;
  now: number;
  createClient?: (url: string, password?: string) => Promise<RedisProbeClient>;
}

const CONNECT_TIMEOUT_MS = 3000;
const SCAN_COUNT = 100;
const MGET_CHUNK = 500;
const MAX_REASON_LENGTH = 200;
const MISSING_IOREDIS_REASON = "ioredis is not installed in the project";
const DIGITS_ONLY = /^\d+$/;

type RedisConstructor = new (
  url: string,
  options: Record<string, unknown>,
) => RedisProbeClient & {
  connect(): Promise<void>;
  on(event: string, listener: (error: Error) => void): unknown;
};

class MissingIoredisError extends Error {
  name = "MissingIoredisError";

  constructor() {
    super(MISSING_IOREDIS_REASON);
  }
}

async function loadRedisConstructor(
  projectDir: string,
): Promise<RedisConstructor> {
  let resolved: string;
  try {
    resolved = createProjectRequire(join(projectDir, "package.json")).resolve(
      "ioredis",
    );
  } catch {
    throw new MissingIoredisError();
  }
  const loaded = (await import(pathToFileURL(resolved).href)) as {
    Redis?: RedisConstructor;
    default?: RedisConstructor & { default?: RedisConstructor };
  };
  return (loaded.Redis ??
    loaded.default?.default ??
    loaded.default) as RedisConstructor;
}

async function createIoredisClient(
  projectDir: string,
  url: string,
  password: string | undefined,
): Promise<RedisProbeClient> {
  const Redis = await loadRedisConstructor(projectDir);
  const client = new Redis(url, {
    lazyConnect: true,
    connectTimeout: CONNECT_TIMEOUT_MS,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
    ...(password === undefined ? {} : { password }),
  });
  let connectionError: Error | undefined;
  client.on("error", (error) => {
    connectionError = error;
  });
  try {
    await client.connect();
  } catch (error) {
    client.disconnect();
    throw connectionError ?? error;
  }
  return client;
}

async function scanKeys(
  client: RedisProbeClient,
  pattern: string,
): Promise<string[]> {
  const keys = new Set<string>();
  let cursor = "0";
  do {
    const [next, page] = await client.scan(
      cursor,
      "MATCH",
      pattern,
      "COUNT",
      SCAN_COUNT,
    );
    page.forEach((key) => keys.add(key));
    cursor = next;
  } while (cursor !== "0");
  return [...keys];
}

async function readValues(
  client: RedisProbeClient,
  keys: string[],
): Promise<(string | null)[]> {
  const values: (string | null)[] = [];
  for (let start = 0; start < keys.length; start += MGET_CHUNK) {
    values.push(
      ...(await client.mget(...keys.slice(start, start + MGET_CHUNK))),
    );
  }
  return values;
}

function reasonOf(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message || (error as NodeJS.ErrnoException).code || error.name
      : String(error);
  return message.slice(0, MAX_REASON_LENGTH);
}

export async function probeJobsRedis(
  options: ProbeJobsRedisOptions,
): Promise<JobsDoctorInput["redis"]> {
  let client: RedisProbeClient | undefined;
  try {
    client = await (
      options.createClient ??
      ((url, password) =>
        createIoredisClient(options.projectDir, url, password))
    )(options.redisUrl, options.password);
    const keyPrefix = `${options.prefix}:workers:`;
    const keys = await scanKeys(client, `${keyPrefix}*`);
    const values = await readValues(client, keys);
    const heartbeats = keys.flatMap((key, index) => {
      const value = values[index];
      return value !== null && value !== undefined && DIGITS_ONLY.test(value)
        ? [{ id: key.slice(keyPrefix.length), lastBeatAt: Number(value) }]
        : [];
    });
    return { status: "ok", heartbeats };
  } catch (error) {
    return { status: "unreachable", reason: reasonOf(error) };
  } finally {
    client?.disconnect();
  }
}
