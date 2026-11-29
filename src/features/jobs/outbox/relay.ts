import {
  envelopeSchema,
  type JobDefinition,
  type JobEnvelope,
  type JobRetentionRule,
  type RegisteredJob,
} from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";

export interface QueueAddOptions {
  jobId: string;
  attempts: number;
  backoff: { type: "exponential" | "fixed"; delay: number };
  removeOnComplete: { age: number; count: number };
  removeOnFail: { age: number; count: number };
  deduplication?: { id: string; keepLastIfActive: true };
}

export interface QueueAdder {
  add(
    job: string,
    envelope: JobEnvelope,
    options: QueueAddOptions,
  ): Promise<unknown>;
}

export interface RelayBatchResult {
  claimed: number;
  dispatched: number;
  failed: number;
}

export const RELAY_BATCH_SIZE = 100;

const CLAIM_TRANSACTION_TIMEOUT_MS = 60_000;
const LAST_ERROR_MAX_LENGTH = 500;
const DEFAULT_ATTEMPTS = 3;
const DEFAULT_BACKOFF = { type: "exponential", delayMs: 5000 } as const;
const DEFAULT_REMOVE_ON_COMPLETE = { age: 86_400, count: 1000 };
const DEFAULT_REMOVE_ON_FAIL = { age: 604_800, count: 5000 };
const INVALID_ENVELOPE = "envelope does not match v1";
const ORGANIZATION_MISMATCH = "envelope organization does not match the row";

interface ClaimedRow {
  id: string;
  organizationId: string | null;
  job: string;
  envelope: unknown;
  keyHash: string | null;
  coalesceKey: string | null;
  traceparent: string | null;
}

type OutboxTransaction = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

type RowOutcome = { id: string; error: string | null };

function retention(
  rule: JobRetentionRule | undefined,
  fallback: { age: number; count: number },
): { age: number; count: number } {
  return {
    age: rule?.ageSeconds ?? fallback.age,
    count: rule?.count ?? fallback.count,
  };
}

export function queueAddOptions(
  row: Pick<ClaimedRow, "id" | "keyHash" | "coalesceKey">,
  definition: JobDefinition,
): QueueAddOptions {
  const backoff = definition.backoff ?? DEFAULT_BACKOFF;
  const options: QueueAddOptions = {
    jobId: row.keyHash ?? row.id,
    attempts: definition.attempts ?? DEFAULT_ATTEMPTS,
    backoff: { type: backoff.type, delay: backoff.delayMs },
    removeOnComplete: retention(
      definition.retain?.completed,
      DEFAULT_REMOVE_ON_COMPLETE,
    ),
    removeOnFail: retention(definition.retain?.failed, DEFAULT_REMOVE_ON_FAIL),
  };
  if (row.coalesceKey !== null) {
    options.deduplication = { id: row.coalesceKey, keepLastIfActive: true };
  }
  return options;
}

function traceFor(
  row: ClaimedRow,
  stored: JobEnvelope["trace"],
): JobEnvelope["trace"] {
  if (row.traceparent === null) {
    return null;
  }
  const tracestate = stored?.tracestate;
  return tracestate === undefined
    ? { traceparent: row.traceparent }
    : { traceparent: row.traceparent, tracestate };
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, LAST_ERROR_MAX_LENGTH);
}

function claimRows(
  tx: OutboxTransaction,
  jobNames: string[],
  batchSize: number,
): Promise<ClaimedRow[]> {
  return tx.$queryRaw<ClaimedRow[]>`
    SELECT id::text AS "id",
           organization_id AS "organizationId",
           job,
           envelope,
           key_hash AS "keyHash",
           coalesce_key AS "coalesceKey",
           traceparent
      FROM job_outbox
     WHERE dispatched_at IS NULL
       AND available_at <= now()
       AND job = ANY(${jobNames}::text[])
     ORDER BY created_at, id
     LIMIT ${batchSize}
       FOR UPDATE SKIP LOCKED`;
}

async function markDispatched(
  tx: OutboxTransaction,
  ids: string[],
): Promise<void> {
  if (ids.length === 0) {
    return;
  }
  await tx.$executeRaw`
    UPDATE job_outbox SET dispatched_at = now()
     WHERE id = ANY(${ids}::uuid[])`;
}

async function markFailed(
  tx: OutboxTransaction,
  outcome: RowOutcome,
): Promise<void> {
  await tx.$executeRaw`
    UPDATE job_outbox
       SET dispatch_attempts = dispatch_attempts + 1, last_error = ${outcome.error}
     WHERE id = ${outcome.id}::uuid`;
}

async function dispatchRow(
  queue: QueueAdder,
  row: ClaimedRow,
  definition: JobDefinition,
): Promise<RowOutcome> {
  const parsed = envelopeSchema.safeParse(row.envelope);
  if (!parsed.success) {
    return { id: row.id, error: INVALID_ENVELOPE };
  }
  if (parsed.data.organizationId !== row.organizationId) {
    return { id: row.id, error: ORGANIZATION_MISMATCH };
  }
  const envelope = { ...parsed.data, trace: traceFor(row, parsed.data.trace) };
  try {
    await queue.add(row.job, envelope, queueAddOptions(row, definition));
    return { id: row.id, error: null };
  } catch (error) {
    return { id: row.id, error: errorMessage(error) };
  }
}

export function createOutboxRelay(options: {
  queue: QueueAdder;
  jobs: readonly RegisteredJob[];
  batchSize?: number;
}): { dispatchBatch(): Promise<RelayBatchResult> } {
  const definitions = new Map(
    options.jobs.map((job) => [job.name, job.definition]),
  );
  const jobNames = [...definitions.keys()];
  const batchSize = options.batchSize ?? RELAY_BATCH_SIZE;

  async function dispatchClaimed(
    tx: OutboxTransaction,
  ): Promise<RelayBatchResult> {
    const rows = await claimRows(tx, jobNames, batchSize);
    const outcomes: RowOutcome[] = [];
    for (const row of rows) {
      const definition = definitions.get(row.job);
      if (definition !== undefined) {
        outcomes.push(await dispatchRow(options.queue, row, definition));
      }
    }
    const failed = outcomes.filter(({ error }) => error !== null);
    for (const outcome of failed) {
      await markFailed(tx, outcome);
    }
    const dispatchedIds = outcomes
      .filter(({ error }) => error === null)
      .map(({ id }) => id);
    await markDispatched(tx, dispatchedIds);
    return {
      claimed: rows.length,
      dispatched: dispatchedIds.length,
      failed: failed.length,
    };
  }

  return {
    dispatchBatch: () =>
      prisma.$transaction(dispatchClaimed, {
        timeout: CLAIM_TRANSACTION_TIMEOUT_MS,
      }),
  };
}
