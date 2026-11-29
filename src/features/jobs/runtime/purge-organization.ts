import { Queue } from "bullmq";
import { redisClient, type RedisConnection } from "./connection";

const PURGEABLE_STATES = ["waiting", "delayed", "prioritized"] as const;
const PAGE_SIZE = 500;
const SCAN_COUNT = 500;
const META_SUFFIX = ":meta";

export interface PurgeOrganizationInput {
  connection: RedisConnection;
  prefix: string;
  organizationId: string;
}

type Client = ReturnType<typeof redisClient>;

async function discoverQueueNames(
  client: Client,
  prefix: string,
): Promise<string[]> {
  const keyPrefix = `${prefix}:`;
  const names = new Set<string>();
  let cursor = "0";
  do {
    const [next, keys] = await client.scan(
      cursor,
      "MATCH",
      `${keyPrefix}*${META_SUFFIX}`,
      "COUNT",
      SCAN_COUNT,
    );
    cursor = next;
    for (const key of keys) {
      names.add(key.slice(keyPrefix.length, -META_SUFFIX.length));
    }
  } while (cursor !== "0");
  return [...names];
}

async function organizationJobIds(
  queue: Queue,
  organizationId: string,
): Promise<string[]> {
  const ids: string[] = [];
  for (const state of PURGEABLE_STATES) {
    for (let start = 0; ; start += PAGE_SIZE) {
      const page = await queue.getJobs([state], start, start + PAGE_SIZE - 1);
      for (const job of page) {
        const data = job.data as { organizationId?: unknown } | null;
        if (job.id !== undefined && data?.organizationId === organizationId) {
          ids.push(job.id);
        }
      }
      if (page.length < PAGE_SIZE) {
        break;
      }
    }
  }
  return ids;
}

async function purgeQueue(
  client: Client,
  input: PurgeOrganizationInput,
  name: string,
): Promise<void> {
  const queue = new Queue(name, { connection: client, prefix: input.prefix });
  try {
    const ids = await organizationJobIds(queue, input.organizationId);
    for (const id of ids) {
      await queue.remove(id);
    }
  } finally {
    await queue.close();
  }
}

export async function purgeOrganizationJobs(
  input: PurgeOrganizationInput,
): Promise<void> {
  const client = redisClient(input.connection);
  try {
    for (const name of await discoverQueueNames(client, input.prefix)) {
      await purgeQueue(client, input, name);
    }
  } finally {
    await client.quit();
  }
}
