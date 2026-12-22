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
  deferred: number;
  full: boolean;
}

export const RELAY_BATCH_SIZE = 100;
export const CLAIM_TRANSACTION_TIMEOUT_MS = 60_000;
export const RELAY_TIME_BUDGET_MS = 30_000;
export const OUTBOX_MAX_DISPATCH_ATTEMPTS = 10;
export const DISPATCH_RETRY_BASE_MS = 5000;
export const DISPATCH_RETRY_MAX_MS = 300_000;

const LAST_ERROR_MAX_LENGTH = 500;
const DEFAULT_ATTEMPTS = 3;
const DEFAULT_BACKOFF = { type: "exponential", delayMs: 5000 } as const;
const DEFAULT_REMOVE_ON_COMPLETE = { age: 86_400, count: 1000 };
const DEFAULT_REMOVE_ON_FAIL = { age: 604_800, count: 5000 };
const INVALID_ENVELOPE = "envelope does not match v1";
const ORGANIZATION_MISMATCH = "envelope organization does not match the row";
const SCOPE_MISMATCH = "envelope scope does not match the job";

interface ClaimedRow {
  id: string;
  organizationId: string | null;
  job: string;
  envelope: unknown;
  keyHash: string | null;
  coalesceKey: string | null;
  traceparent: string | null;
  dispatchAttempts: number;
}

interface JobShare {
  job: string;
  size: number;
}

type OutboxTransaction = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

type RowOutcome =
  | { kind: "dispatched"; row: ClaimedRow }
  | { kind: "retryable"; row: ClaimedRow; error: string }
  | { kind: "terminal"; row: ClaimedRow; error: string };

export function dispatchRetryDelayMs(previousAttempts: number): number {
  return Math.min(
    DISPATCH_RETRY_BASE_MS * 2 ** previousAttempts,
    DISPATCH_RETRY_MAX_MS,
  );
}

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

function shareBatch(
  tx: OutboxTransaction,
  jobNames: string[],
  batchSize: number,
): Promise<JobShare[]> {
  return tx.$queryRaw<JobShare[]>`
    SELECT job, count(*)::int AS "size"
      FROM (
        SELECT known.job, due.turn, due.created_at, due.id
          FROM unnest(${jobNames}::text[]) AS known(job)
         CROSS JOIN LATERAL (
           SELECT id, created_at,
                  row_number() OVER (ORDER BY created_at, id) AS turn
             FROM (
               SELECT id, created_at
                 FROM job_outbox
                WHERE job = known.job
                  AND dispatched_at IS NULL
                  AND available_at <= now()
                  AND dispatch_attempts < ${OUTBOX_MAX_DISPATCH_ATTEMPTS}
                ORDER BY created_at, id
                LIMIT ${batchSize}
             ) AS oldest
         ) AS due
         ORDER BY due.turn, due.created_at, due.id
         LIMIT ${batchSize}
      ) AS batch
     GROUP BY job
     ORDER BY min(created_at), job`;
}

function claimShare(
  tx: OutboxTransaction,
  { job, size }: JobShare,
): Promise<ClaimedRow[]> {
  return tx.$queryRaw<ClaimedRow[]>`
    SELECT id::text AS "id",
           organization_id AS "organizationId",
           job,
           envelope,
           key_hash AS "keyHash",
           coalesce_key AS "coalesceKey",
           traceparent,
           dispatch_attempts AS "dispatchAttempts"
      FROM job_outbox
     WHERE dispatched_at IS NULL
       AND available_at <= now()
       AND dispatch_attempts < ${OUTBOX_MAX_DISPATCH_ATTEMPTS}
       AND job = ${job}
     ORDER BY created_at, id
     LIMIT ${size}
       FOR UPDATE SKIP LOCKED`;
}

function inTurns(claims: ClaimedRow[][]): ClaimedRow[] {
  return claims
    .flatMap((rows) => rows.map((row, turn) => ({ row, turn })))
    .sort((left, right) => left.turn - right.turn)
    .map(({ row }) => row);
}

// WHY: a second relay can take rows of a share first and leave both batches short, so a batch is
// full when enough rows were due, not when enough were claimed. Otherwise rows wait for the poll.
async function claimBatch(
  tx: OutboxTransaction,
  jobNames: string[],
  batchSize: number,
): Promise<{ rows: ClaimedRow[]; full: boolean }> {
  const shares = await shareBatch(tx, jobNames, batchSize);
  const claims: ClaimedRow[][] = [];
  for (const share of shares) {
    claims.push(await claimShare(tx, share));
  }
  const due = shares.reduce((total, { size }) => total + size, 0);
  return { rows: inTurns(claims), full: due === batchSize };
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

async function markTerminal(
  tx: OutboxTransaction,
  id: string,
  error: string,
): Promise<void> {
  await tx.$executeRaw`
    UPDATE job_outbox
       SET dispatch_attempts = ${OUTBOX_MAX_DISPATCH_ATTEMPTS}, last_error = ${error}
     WHERE id = ${id}::uuid`;
}

async function markRetry(
  tx: OutboxTransaction,
  row: ClaimedRow,
  error: string,
): Promise<void> {
  const delayMs = dispatchRetryDelayMs(row.dispatchAttempts);
  await tx.$executeRaw`
    UPDATE job_outbox
       SET dispatch_attempts = dispatch_attempts + 1,
           last_error = ${error},
           available_at = now() + ${delayMs} * interval '1 millisecond'
     WHERE id = ${row.id}::uuid`;
}

async function markFailed(
  tx: OutboxTransaction,
  outcome: Exclude<RowOutcome, { kind: "dispatched" }>,
): Promise<void> {
  if (outcome.kind === "terminal") {
    await markTerminal(tx, outcome.row.id, outcome.error);
    return;
  }
  await markRetry(tx, outcome.row, outcome.error);
}

function matchesScope(
  definition: JobDefinition,
  organizationId: string | null,
): boolean {
  return (definition.scope === "organization") === (organizationId !== null);
}

async function dispatchRow(
  queue: QueueAdder,
  row: ClaimedRow,
  definition: JobDefinition,
): Promise<RowOutcome> {
  const parsed = envelopeSchema.safeParse(row.envelope);
  if (!parsed.success) {
    return { kind: "terminal", row, error: INVALID_ENVELOPE };
  }
  if (parsed.data.organizationId !== row.organizationId) {
    return { kind: "terminal", row, error: ORGANIZATION_MISMATCH };
  }
  if (!matchesScope(definition, parsed.data.organizationId)) {
    return { kind: "terminal", row, error: SCOPE_MISMATCH };
  }
  const envelope = { ...parsed.data, trace: traceFor(row, parsed.data.trace) };
  try {
    await queue.add(row.job, envelope, queueAddOptions(row, definition));
    return { kind: "dispatched", row };
  } catch (error) {
    return { kind: "retryable", row, error: errorMessage(error) };
  }
}

export function createOutboxRelay(options: {
  queue: QueueAdder;
  jobs: readonly RegisteredJob[];
  batchSize?: number;
  timeBudgetMs?: number;
  now?: () => number;
}): { dispatchBatch(): Promise<RelayBatchResult> } {
  const definitions = new Map(
    options.jobs.map((job) => [job.name, job.definition]),
  );
  const jobNames = [...definitions.keys()];
  const batchSize = options.batchSize ?? RELAY_BATCH_SIZE;
  const timeBudgetMs = options.timeBudgetMs ?? RELAY_TIME_BUDGET_MS;
  const now = options.now ?? Date.now;

  async function dispatchClaimed(
    tx: OutboxTransaction,
  ): Promise<RelayBatchResult> {
    const startedAt = now();
    const { rows, full } = await claimBatch(tx, jobNames, batchSize);
    const outcomes: RowOutcome[] = [];
    let attempted = 0;
    for (const row of rows) {
      if (now() - startedAt >= timeBudgetMs) {
        break;
      }
      attempted += 1;
      const definition = definitions.get(row.job);
      if (definition !== undefined) {
        outcomes.push(await dispatchRow(options.queue, row, definition));
      }
    }
    const failed = outcomes.filter(
      (outcome): outcome is Exclude<RowOutcome, { kind: "dispatched" }> =>
        outcome.kind !== "dispatched",
    );
    for (const outcome of failed) {
      await markFailed(tx, outcome);
    }
    const dispatchedIds = outcomes
      .filter(({ kind }) => kind === "dispatched")
      .map(({ row }) => row.id);
    await markDispatched(tx, dispatchedIds);
    return {
      claimed: rows.length,
      dispatched: dispatchedIds.length,
      failed: failed.length,
      deferred: rows.length - attempted,
      full,
    };
  }

  return {
    dispatchBatch: () =>
      prisma.$transaction(dispatchClaimed, {
        timeout: CLAIM_TRANSACTION_TIMEOUT_MS,
      }),
  };
}
