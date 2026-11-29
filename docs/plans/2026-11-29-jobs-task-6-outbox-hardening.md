# Jobs Task 6 follow-up: outbox hardening after the security review

Follow-up to [Task 6](2026-11-28-jobs-task-6-outbox.md) on branch `feat/jobs-module-outbox` (PR #160), spec
[§8.4](../specs/2026-11-28-jobs-module.md). An independent security review found seven issues; each was checked against
the code before this plan.

## Findings, verified

1. **Poison rows starve the relay (blocker).** `markFailed` only bumps `dispatch_attempts`; the claim
   (`ORDER BY created_at, id LIMIT 100`, no attempts filter) re-claims a failed row first on every wake. An invalid
   envelope or an organization mismatch can never succeed, so 100 such rows at the head block every later row, and
   prune never deletes undispatched rows. Confirmed.
2. **Claim transaction can outlive its timeout.** `CLAIM_TRANSACTION_TIMEOUT_MS = 60 000`, but a batch of 100 rows with
   a 5 s producer command timeout (and up to 3 retries) can take far longer; Prisma then rolls back after Redis already
   has the jobs and every add is repeated. Confirmed.
3. **Overlapping wakes, no LISTEN recovery.** `listenForOutbox` calls `onWake` for every notification and every poll
   tick even while a batch runs, and after a `pg` connection error it only logs: notifications stop for good. Confirmed.
4. **System job from an organization scope.** `insertOutboxRow` wraps a system insert in `withoutTenantScope`, which
   throws inside an organization scope with the guard's generic message. Confirmed; kept refused, now explicit.
5. **Scope not checked by the relay.** A row of a `system` job carrying an organization envelope (or the reverse) passes
   the relay when the row's column matches the envelope. Confirmed.
6. **No payload size cap.** Any envelope size is stored and later sent to Redis. Confirmed.
7. **`RedisConnection {url, options}` has no builder.** BullMQ does not accept a URL inside `RedisOptions`; whoever builds
   the client must call `new Redis(url, options)` or `rediss://` TLS is lost. Confirmed (no consumer yet).

## Decisions

- **No schema change.** A terminal row gets `dispatch_attempts = OUTBOX_MAX_DISPATCH_ATTEMPTS` (10, the threshold of
  the admin dead-letter list in §8.4) and the claim adds `dispatch_attempts < 10`, so a terminal row is never claimed
  again and shows on the admin list. A retryable failure (the `queue.add` threw) bumps the counter and pushes
  `available_at` to `now() + least(5 s × 2^previous attempts, 300 s)`: 5, 10, 20, 40, 80, 160, 300, 300, 300 s; the
  10th failure makes it terminal too.
- **Non-retryable failures:** envelope not v1, envelope organization ≠ row organization, job scope ≠ envelope
  organization (`system` with an organization id, `organization` with null). `last_error` keeps the reason.
- **Time budget.** The relay stops calling `queue.add` once `RELAY_TIME_BUDGET_MS` (30 000) has passed since the claim;
  the remaining claimed rows get no update and are released by the commit, so the next wake claims them again. 30 s
  plus one worst-case add (5 s × 4 tries = 20 s) stays under the 60 s transaction timeout. The batch result gains
  `deferred` (claimed rows not attempted).
- **Wake coalescing** lives in `listen.ts` as `coalesceWakes(run)`: at most one batch at a time; any number of wakes during
  a batch schedule exactly one follow-up batch. A rejected batch is logged and does not stop later wakes.
- **LISTEN recovery.** `listenForOutbox` takes a client factory. On an `error` event it logs, ends the broken client,
  and reconnects after a backoff (1 s doubling to 30 s); a successful reconnect resets the backoff, re-runs `LISTEN` and
  wakes once (notifications may have been missed). The poll keeps running throughout. `close()` stops the poll and any
  pending reconnect and ends the current client.
- **System job inside an organization scope stays refused,** with a clear `JobOptionsError`, before any database access;
  the spec §8.4 and the module docs say so (an organization job fans out to a system job through an event or a
  system-scoped caller).
- **Envelope cap:** `JOBS_MAX_ENVELOPE_BYTES` (positive integer, default 65 536) in the module env. `insertOutboxRow`
  takes `maxEnvelopeBytes` (default `OUTBOX_MAX_ENVELOPE_BYTES = 65 536`) and measures the UTF-8 byte length of
  `JSON.stringify(entry.envelope)`; above the cap it throws `JobPayloadError` before any database access. The job
  runtime passes the env value.
- **`redisClient(connection)`** in `runtime/connection.ts` returns `new Redis(connection.url, connection.options)`;
  BullMQ queues and workers get that client, never the raw options.

## Files and signatures

`src/features/jobs/outbox/relay.ts`:

```ts
export const RELAY_BATCH_SIZE = 100;
export const CLAIM_TRANSACTION_TIMEOUT_MS = 60_000;
export const RELAY_TIME_BUDGET_MS = 30_000;
export const OUTBOX_MAX_DISPATCH_ATTEMPTS = 10;
export const DISPATCH_RETRY_BASE_MS = 5000;
export const DISPATCH_RETRY_MAX_MS = 300_000;
export function dispatchRetryDelayMs(previousAttempts: number): number; // min(5000 × 2^n, 300000)
export interface RelayBatchResult { claimed: number; dispatched: number; failed: number; deferred: number }
export function createOutboxRelay(options: {
  queue: QueueAdder;
  jobs: readonly RegisteredJob[];
  batchSize?: number;
  timeBudgetMs?: number;          // default RELAY_TIME_BUDGET_MS
  now?: () => number;             // default Date.now, read before each row
}): { dispatchBatch(): Promise<RelayBatchResult> };
```

`src/features/jobs/outbox/listen.ts`:

```ts
export const OUTBOX_POLL_INTERVAL_MS = 5000;
export const LISTEN_RECONNECT_INITIAL_MS = 1000;
export const LISTEN_RECONNECT_MAX_MS = 30_000;
export function coalesceWakes(run: () => Promise<unknown>): () => void;
export async function listenForOutbox(options: {
  createClient: () => ListenClient;
  onWake: () => Promise<unknown>;   // coalesced
  pollIntervalMs?: number;
  reconnect?: { initialMs: number; maxMs: number };
}): Promise<{ close(): Promise<void> }>;
```

`src/features/jobs/outbox/insert.ts`:

```ts
export const OUTBOX_MAX_ENVELOPE_BYTES = 65_536;
interface InsertOptions { tx?: OutboxWriter; now?: () => Date; maxEnvelopeBytes?: number }
```

`src/features/jobs/env.ts`: `JOBS_MAX_ENVELOPE_BYTES: number` (default 65 536). `src/features/jobs/job-runtime.ts`
passes it. `src/features/jobs/runtime/connection.ts`: `export function redisClient(connection: RedisConnection): Redis`.

## Behaviours

Relay (integration, real Postgres, fake `QueueAdder`):

- 120 rows with an invalid envelope created before one valid row, batch size 100: the first `dispatchBatch()` adds
  nothing and marks 100 rows with `dispatchAttempts: 10`; the second marks the other 20 and adds the valid row; a third
  claims 0. The invalid rows keep `dispatchedAt: null` and `lastError: "envelope does not match v1"`.
- 100 organization-mismatch rows at the head do not block a valid row (second batch adds it); each ends with
  `dispatchAttempts: 10`, `lastError: "envelope organization does not match the row"`.
- A `system` job row whose envelope and column both carry organization A: never added, `dispatchAttempts: 10`,
  `lastError: "envelope scope does not match the job"`. An `organization` job row with null on both sides: the same.
- A failed add: `dispatchAttempts: 1`, `lastError: "redis down"`, `availableAt` between `now + 4 s` and `now + 6 s`;
  an immediate second batch claims 0 and does not call the queue. After setting `availableAt` to the past and
  `dispatchAttempts` to 3, a failed add sets `dispatchAttempts: 4` and `availableAt ≈ now + 40 s`.
- A row with `dispatchAttempts: 9` whose add fails ends with `dispatchAttempts: 10` and is never claimed again.
- A row with `dispatchAttempts: 10` and `availableAt` in the past is never claimed (`claimed: 0`).
- `dispatchRetryDelayMs`: 0 → 5000, 1 → 10000, 3 → 40000, 5 → 160000, 6 → 300000, 9 → 300000.
- Time budget: 5 rows, `timeBudgetMs: 1000`, a clock that advances 600 ms per `queue.add`: 2 rows added and marked
  dispatched, the other 3 untouched (`dispatchAttempts: 0`, `availableAt` unchanged), result
  `{ claimed: 5, dispatched: 2, failed: 0, deferred: 3 }`; a next batch with a fast queue adds the 3.
- Constants: `RELAY_TIME_BUDGET_MS` 30000, `CLAIM_TRANSACTION_TIMEOUT_MS` 60000, `OUTBOX_MAX_DISPATCH_ATTEMPTS` 10,
  and `RELAY_TIME_BUDGET_MS + 4 × 5000 < CLAIM_TRANSACTION_TIMEOUT_MS`.

Listen (unit, fake timers, fake clients):

- `coalesceWakes`: 3 wakes while the first run is pending → 2 runs in total; a wake after the follow-up settles → a 3rd
  run; a rejected run is logged (`"outbox relay batch failed"`) and the next wake runs again.
- A notification during a running batch does not start a second concurrent batch (max concurrency 1).
- After an `error` event: the old client gets `end()`; after 1000 ms a new client is created, connected and runs
  `LISTEN gato_job_outbox`, then `onWake` runs once. A reconnect whose `connect()` rejects is retried after 2000 ms,
  then 4000 ms, capped at `maxMs`. A successful reconnect resets the delay to 1000 ms.
- The poll keeps waking while disconnected.
- `close()` during a pending reconnect: no new client is created afterwards; the poll stops.

Insert (integration):

- An envelope of exactly `maxEnvelopeBytes` bytes is stored; one byte more rejects with `JobPayloadError` whose message
  names the job and the limit, and no row is written. Multi-byte characters count as bytes (`"ż"` = 2).
- Default cap 65 536 without the option.
- A system entry inside `runInOrganizationScope` rejects with `JobOptionsError`
  (`"system job jobs.outbox-prune cannot be enqueued inside an organization scope"`) and writes no row.
- `jobRuntime.enqueue` passes `env.JOBS_MAX_ENVELOPE_BYTES`.

Env: `JOBS_MAX_ENVELOPE_BYTES` absent → 65536; `" 1024 "` → 1024; `"0"`, `"-1"`, `"abc"` rejected.

Connection: `redisClient(producerConnection({ REDIS_URL: "rediss://:pw@redis.example.com:6380/2", REDIS_PASSWORD:
undefined }))` → a Redis client with `options.tls` set, host `redis.example.com`, port 6380, db 2, password `pw`,
`lazyConnect: true`, `commandTimeout: 5000`, status `wait` (no connection made); a `redis://` URL has no `tls`.

## Mutations to kill

- Removing `dispatch_attempts < 10` from the claim; changing 10 to 9 or 11.
- A non-retryable failure that only bumps the counter (not set to 10).
- Dropping the `available_at` push, or the cap, or the doubling (`× 2^n` → `× n`).
- Removing the scope check, or inverting it.
- Removing the time-budget check, `>=` → `>`, or marking deferred rows failed.
- `coalesceWakes` running concurrently, dropping the follow-up, or running more than one follow-up.
- Not reconnecting after an error; not resetting the backoff; not re-running `LISTEN`; reconnecting after `close()`.
- Off-by-one in the envelope cap (`>` vs `>=`), measuring characters instead of bytes, writing the row before the check.
- Letting a system insert run inside an organization scope.
- `redisClient` passing only options (dropping the URL) or only the URL.
