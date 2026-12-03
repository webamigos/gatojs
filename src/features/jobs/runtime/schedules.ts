import { Queue } from "bullmq";
import type { Redis } from "ioredis";
import {
  buildEnvelope,
  systemOrigin,
  type EffectiveSchedule,
} from "@/shared/lib/jobs";
import { queueNameFor } from "./queue-names";

export interface ScheduleChanges {
  upsert: string[];
  remove: string[];
}

export interface ReconcileSchedulesOptions {
  connection: Redis;
  prefix: string;
  schedules: EffectiveSchedule[];
}

const DEFAULT_TIMEZONE = "UTC";
const ORGANIZATION_TIMEZONE = "organization";
const SCAN_PAGE_SIZE = 200;
const REPEAT_KEY_SUFFIX = ":repeat";
const SCHEDULE_REASON = "jobs.schedule";

export function planScheduleChanges(
  existing: string[],
  effective: string[],
): ScheduleChanges {
  const effectiveIds = new Set(effective);
  return {
    upsert: [...effective],
    remove: existing.filter((id) => !effectiveIds.has(id)),
  };
}

function escapeGlob(text: string): string {
  return text.replace(/[\\*?[\]]/g, "\\$&");
}

function queueNameFromRepeatKey(key: string, prefix: string): string {
  return key.slice(prefix.length + 1, key.length - REPEAT_KEY_SUFFIX.length);
}

async function scanRepeatKeys(
  connection: Redis,
  prefix: string,
): Promise<string[]> {
  const keys: string[] = [];
  const pattern = `${escapeGlob(prefix)}:*${REPEAT_KEY_SUFFIX}`;
  let cursor = "0";
  do {
    const [next, page] = await connection.scan(
      cursor,
      "MATCH",
      pattern,
      "COUNT",
      SCAN_PAGE_SIZE,
    );
    keys.push(...page);
    cursor = next;
  } while (cursor !== "0");
  return keys.filter((key) => key.startsWith(`${prefix}:`));
}

function openQueue(
  queues: Map<string, Queue>,
  connection: Redis,
  prefix: string,
  name: string,
): Queue {
  const known = queues.get(name);
  if (known !== undefined) {
    return known;
  }
  const queue = new Queue(name, { connection, prefix });
  queues.set(name, queue);
  return queue;
}

async function existingSchedulers(
  queues: Map<string, Queue>,
  connection: Redis,
  prefix: string,
): Promise<Map<string, string[]>> {
  const idsByQueue = new Map<string, string[]>();
  for (const key of await scanRepeatKeys(connection, prefix)) {
    const name = queueNameFromRepeatKey(key, prefix);
    const queue = openQueue(queues, connection, prefix, name);
    const found = await queue.getJobSchedulers();
    idsByQueue.set(
      name,
      found.map((entry) => entry.key),
    );
  }
  return idsByQueue;
}

export async function reconcileSchedules(
  options: ReconcileSchedulesOptions,
): Promise<ScheduleChanges> {
  const { connection, prefix, schedules } = options;
  const queues = new Map<string, Queue>();
  try {
    const existing = await existingSchedulers(queues, connection, prefix);
    const repeatable = schedules.filter(
      (schedule) => schedule.timezone !== ORGANIZATION_TIMEZONE,
    );
    const changes = planScheduleChanges(
      [...existing.values()].flat(),
      repeatable.map((schedule) => schedule.id),
    );

    for (const schedule of repeatable) {
      const queue = openQueue(
        queues,
        connection,
        prefix,
        queueNameFor(schedule.job),
      );
      await queue.upsertJobScheduler(
        schedule.id,
        {
          pattern: schedule.cron,
          tz: schedule.timezone === "" ? DEFAULT_TIMEZONE : schedule.timezone,
        },
        {
          name: schedule.job,
          data: buildEnvelope(
            systemOrigin(SCHEDULE_REASON),
            schedule.settings,
            { trace: null, cause: null },
          ),
        },
      );
    }

    const removable = new Set(changes.remove);
    for (const [name, ids] of existing) {
      const queue = openQueue(queues, connection, prefix, name);
      for (const id of ids.filter((candidate) => removable.has(candidate))) {
        await queue.removeJobScheduler(id);
      }
    }
    return changes;
  } finally {
    await Promise.all([...queues.values()].map((queue) => queue.close()));
  }
}
