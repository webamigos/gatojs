# Jobs Task 6: `jobs` module skeleton and the outbox

Task 6 of [the jobs plan](2026-11-28-jobs-module.md), spec [§5.1–5.3, §7.5, §7.6, §8.4, §8.6, §14.1, §14.2](../specs/2026-11-28-jobs-module.md).
Branch `feat/jobs-module-outbox`. No generator change (`packages/gato-cli/src/generate/**` belongs to other lanes), no
`kitFormat` change, no BullMQ `Worker`, no Redis in tests (the relay talks to a `QueueAdder` port).

## Decisions taken in this task

- **Two commits.** A core commit (`core` minor): `redisUrl()` in `@gatojs/env`, and `REDIS_URL` in the integration and
  e2e environments (`src/test/integration/setup-env.ts`, `e2e/env.ts`), because the GatoJS repo installs every kit
  module and `REDIS_URL` is required while `jobs` is enabled. Then the module commit (`jobs` 0.1.0).
- **No compose, Dockerfile, CI steps, scripts or `verify` yet.** `compose`, `selfhostCompose`, `ciSteps`, `scripts`,
  `verify` and the `files` globs for those paths come with the files (T9, T16): the ownership gate rejects empty globs.
- **`enqueueJob` binding fix (core).** T3's `serverJobRuntimes()` maps `entry.value` over `jobRuntimes`, which
  `enabledEntries` already unwraps; it compiled only while the list was `never[]`. It returns `jobRuntimes` as is, and
  its test mocks `jobRuntimes` as plain `JobRuntime[]` like the generator emits.
- **Core fixtures that build a valid env or list installed modules** learn `jobs` / `REDIS_URL` in the core commit.
- **No i18n files.** The module has no UI string until T16 (like `encryption`, which ships none).
- **Unknown jobs are filtered in the claim SQL** (`job = ANY(<this worker's job names>)`), so rows of a job this worker
  does not know are never claimed, never touched and cannot starve the batch.
- **Notify inside an organization job.** The tenant-scope guard refuses raw SQL inside `runInOrganizationScope`, so an
  insert made from an organization job's handler (fan-out through `ctx.enqueue`, T7) skips `pg_notify`; the 5 s poll
  picks the row up. Everything else notifies in the same transaction.
- **Duplicates never poison the caller's transaction.** The insert is `createManyAndReturn({ skipDuplicates: true })`
  (`INSERT … ON CONFLICT DO NOTHING`); on a conflict the existing row is read back by `keyHash` (and the organization),
  so a duplicate inside the caller's `tx` leaves that transaction usable.
- The relay's `producer` span (spec §8.4 step 3) is left to T7/T9 with the consumer span; T6 carries `traceparent`
  from the row into the envelope.

## Files and signatures

### Core commit

`packages/env/src/fragments.ts` (exported from `packages/env/src/index.ts`):

```ts
export function redisUrl(): z.ZodURL; // accepts redis:// and rediss:// URLs only
```

`src/test/integration/setup-env.ts` and `e2e/env.ts` `appEnv()`: `REDIS_URL` (`process.env.INTEGRATION_REDIS_URL ??
"redis://localhost:6379"` in integration, `"redis://localhost:6379"` in e2e). Nothing connects to it in T6.
`kit/modules/core.json`: minor bump.

### Module commit

`kit/modules/jobs.json` (new): `name` `jobs`, `version` `0.1.0`, description of §5.1, `requires: []`, `files`:
`prisma/schema/jobs.prisma`, `src/features/jobs/**` only (the ownership gate rejects a glob that matches no file, so
T9 adds `docker/worker.Dockerfile`, `docker/jobs*.compose.yml`, `ci/jobs.integration-steps.yml` and T16
`src/app/[locale]/(app)/admin/jobs/**` with their files); `dependencies` `bullmq` `6.7.10`, `ioredis` `6.1.0` (exact); `devDependencies`
`esbuild` `0.28.2` (exact); `env` of §5.1 (`REDIS_URL` example `redis://localhost:6379`, selfhost `redis://redis:6379`,
required; the rest optional); `schemaRelations` `Organization` → `jobOutbox JobOutbox[]`.

`prisma/schema/jobs.prisma`: `JobOutbox` exactly as spec §8.4 (table `job_outbox`).

`src/features/jobs/env.ts`:

```ts
export interface JobsEnv {
  REDIS_URL: string;
  REDIS_PASSWORD: string | undefined;
  JOBS_CONCURRENCY: number;          // default 5
  JOBS_PREFIX: string;               // default project slug ("wa-app" in this repo)
  JOBS_SHUTDOWN_TIMEOUT_MS: number;  // default 25000
  JOBS_WORKER_PORT: number;          // default 3100
  JOBS_DB_POOL_MAX: number;          // default 5
  JOBS_DASHBOARD_USER: string | undefined;
  JOBS_DASHBOARD_PASSWORD: string | undefined;
  JOBS_DASHBOARD_READ_ONLY: boolean; // default true
}
export const envSchema: z.ZodType<JobsEnv>; // registered through moduleEnvSchemas
export function readJobsEnv(source?: Record<string, string | undefined>): JobsEnv; // envSchema.parse(source ?? process.env)
```

Blank strings count as unset everywhere (the `.env.example` lines `REDIS_PASSWORD=` and `JOBS_DASHBOARD_USER=`).

`src/features/jobs/runtime/connection.ts`:

```ts
export interface RedisConnection { url: string; options: RedisOptions } // RedisOptions from ioredis
export function producerConnection(env: Pick<JobsEnv, "REDIS_URL" | "REDIS_PASSWORD">): RedisConnection;
export function consumerConnection(env: Pick<JobsEnv, "REDIS_URL" | "REDIS_PASSWORD">): RedisConnection;
export function throttledErrorLogger(
  log: (message: string, attributes: Record<string, unknown>) => void,
  options?: { intervalMs?: number; now?: () => number }, // intervalMs default 60000
): (error: Error) => void;
```

`src/features/jobs/runtime/queue-names.ts`:

```ts
export function queueNameFor(job: string): string;              // the job key itself
export function jobsPrefix(env: Pick<JobsEnv, "JOBS_PREFIX">): string;
```

`src/features/jobs/outbox/insert.ts`:

```ts
export const OUTBOX_CHANNEL = "gato_job_outbox";
export interface OutboxWriter { jobOutbox: …; $executeRaw: …; $transaction?: … } // a Prisma client or transaction client
export function isOutboxWriter(value: unknown): value is OutboxWriter;
export function insertOutboxRow(
  entry: JobOutboxEntry,                  // from @/shared/lib/jobs
  options?: { tx?: OutboxWriter; now?: () => Date },
): Promise<JobEnqueueResult>;             // { outboxId, duplicate }
```

Writes `organizationId`, `job`, `envelope`, `keyHash`, `coalesceKey`, `traceparent`, and `availableAt = now() +
delayMs` when `delayMs > 0` (otherwise the column default). Then `SELECT pg_notify('gato_job_outbox', '')` on the same
client. Without `tx` both run in one `prisma.$transaction`. A `system` row (`organizationId: null`) is written inside
`withoutTenantScope("jobs: system job enqueue", …)`.

`src/features/jobs/outbox/relay.ts`:

```ts
export interface QueueAddOptions {
  jobId: string;
  attempts: number;
  backoff: { type: "exponential" | "fixed"; delay: number };
  removeOnComplete: { age: number; count: number };
  removeOnFail: { age: number; count: number };
  deduplication?: { id: string; keepLastIfActive: true };
}
export interface QueueAdder { add(job: string, envelope: JobEnvelope, options: QueueAddOptions): Promise<unknown> }
export interface RelayBatchResult { claimed: number; dispatched: number; failed: number }
export const RELAY_BATCH_SIZE = 100;
export function createOutboxRelay(options: {
  queue: QueueAdder;
  jobs: readonly RegisteredJob[];  // this worker's registry
  batchSize?: number;
}): { dispatchBatch(): Promise<RelayBatchResult> };
```

One claim per call, in one `prisma.$transaction` (timeout 60 s), raw SQL:
`… WHERE dispatched_at IS NULL AND available_at <= now() AND job = ANY(<job names>) ORDER BY created_at, id LIMIT
<batchSize> FOR UPDATE SKIP LOCKED`. For each claimed row, in order:

1. envelope that fails `envelopeSchema` → `last_error` `"envelope does not match v1"`, `dispatch_attempts + 1`;
2. `envelope.organizationId !== row.organizationId` → `last_error` `"envelope organization does not match the row"`,
   `dispatch_attempts + 1`, never added;
3. `queue.add(row.job, envelope, options)` where `envelope.trace` is `{ traceparent: row.traceparent, tracestate? }`
   (tracestate kept from the stored envelope) or `null` when the row has none, and options come from the job definition:
   `jobId = keyHash ?? id`, `attempts` (default 3), `backoff` (`{ type, delay: delayMs }`, default exponential 5000),
   `removeOnComplete` (default `{ age: 86400, count: 1000 }`), `removeOnFail` (default `{ age: 604800, count: 5000 }`),
   `deduplication: { id: coalesceKey, keepLastIfActive: true }` only when the row has a `coalesceKey` (never `ttl`,
   never `delay`);
4. a throwing `add` → `dispatch_attempts + 1`, `last_error` = the error message (cut to 500 characters); the batch goes on;
5. rows added → `dispatched_at = now()` in one `UPDATE`.

`src/features/jobs/outbox/prune.ts`:

```ts
export const OUTBOX_RETENTION_DAYS = 7;
export const OUTBOX_PRUNE_BATCH_SIZE = 5000;
export function pruneDispatchedOutbox(options: { now: Date; batchSize?: number }): Promise<{ deleted: number }>;
```

Deletes rows with `dispatched_at < now - 7 days` in batches (raw `DELETE … WHERE id IN (SELECT … LIMIT batchSize)`
until a batch deletes fewer than `batchSize`), inside `withoutTenantScope("jobs: prune dispatched outbox rows", …)`.
Pending rows are never deleted.

`src/features/jobs/outbox/listen.ts`:

```ts
export const OUTBOX_POLL_INTERVAL_MS = 5000;
export interface ListenClient {
  connect(): Promise<unknown>; // pg Client.connect() resolves to the client
  query(sql: string): Promise<unknown>;
  on(event: "notification", listener: (message: { channel: string }) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
  end(): Promise<void>;
}
export function listenForOutbox(options: {
  client: ListenClient;            // a dedicated pg Client, outside the Prisma pool
  onWake: () => void;
  pollIntervalMs?: number;
}): Promise<{ close(): Promise<void> }>;
```

Connects, runs `LISTEN gato_job_outbox`, calls `onWake` on every notification of that channel and every
`pollIntervalMs`; an `error` event is logged (`logger.error`), not thrown. `close()` stops the timer and ends the client.

`src/features/jobs/job-runtime.ts`: `export const jobRuntime: JobRuntime` whose `enqueue(entry, { tx })` calls
`insertOutboxRow(entry, { tx })`; a `tx` that is not an `OutboxWriter` → `JobOptionsError("tx must be a Prisma
transaction client")`, nothing written.

`src/features/jobs/jobs.ts`: job `jobs.outbox-prune` (`scope: "system"`, payload `z.object({})`, `attempts: 3`,
`globalConcurrency: 1`, `run` → `pruneDispatchedOutbox({ now: new Date() })`), schedule `jobs.outbox-prune-daily`
(`job: "jobs.outbox-prune"`, `cron: "15 4 * * *"`, `enabledByDefault: true`).

`src/features/jobs/module.ts`: `defineModule({ key: "jobs", nav: [], routePrefixes: [] })`.
`src/features/jobs/extension-points.json`: module, the job and the schedule, all `experimental`.

Generated after `kit sync` + `generate` (not edited by hand): `.wa/kit.json`, `src/server-registry.generated.ts`
(`moduleEnvSchemas`, `moduleJobs`, `moduleSchedules`, `jobRuntimes` gain `jobs`), `src/modules.data.generated.ts`,
`.env.example` / `.env.selfhost.example` regions, `prisma/schema/organizations.prisma` relations region,
`EXTENSION_POINTS.md`, `src/extension-points.generated.ts`, `Dockerfile` if it changes.

## Behaviours

Env (`envSchema`, with `REDIS_URL: "redis://localhost:6379"` unless the row says otherwise):

- only `REDIS_URL` set → `{ REDIS_URL: "redis://localhost:6379", REDIS_PASSWORD: undefined, JOBS_CONCURRENCY: 5,
  JOBS_PREFIX: "wa-app", JOBS_SHUTDOWN_TIMEOUT_MS: 25000, JOBS_WORKER_PORT: 3100, JOBS_DB_POOL_MAX: 5,
  JOBS_DASHBOARD_USER: undefined, JOBS_DASHBOARD_PASSWORD: undefined, JOBS_DASHBOARD_READ_ONLY: true }`.
- `REDIS_URL` unset or `""` → issue at `["REDIS_URL"]` with message `REDIS_URL is required when the jobs module is
  enabled`.
- `REDIS_URL: "http://localhost:6379"` or `"localhost:6379"` → issue at `["REDIS_URL"]`, message
  `must be a redis:// or rediss:// URL`; `"rediss://cache.example.com:6380"` accepted.
- `REDIS_URL: "redis://:pw@localhost:6379"` with `REDIS_PASSWORD: "other"` → issue at `["REDIS_PASSWORD"]`,
  `must not be set when REDIS_URL has a password`; the same URL with `REDIS_PASSWORD: ""` → accepted.
- `JOBS_CONCURRENCY: "0"`, `"1.5"`, `"abc"` → issue `must be a positive integer` at that key; `"8"` → `8`. The same rule
  for `JOBS_DB_POOL_MAX` and `JOBS_SHUTDOWN_TIMEOUT_MS`.
- `JOBS_WORKER_PORT: "0"`, `"65536"` → `must be a port number from 1 to 65535`; `"65535"` and `"1"` accepted.
- `JOBS_PREFIX: "My_App"` or `"a:b"` → `must match ^[a-z0-9_-]+$`; `"acme_2-x"` accepted.
- `JOBS_DASHBOARD_USER: "admin"` without a password → issue at `["JOBS_DASHBOARD_USER"]`:
  `the worker dashboard is half-configured: JOBS_DASHBOARD_USER, JOBS_DASHBOARD_PASSWORD must all be set or all be omitted (missing: JOBS_DASHBOARD_PASSWORD)`.
- `JOBS_DASHBOARD_PASSWORD: "x".repeat(15)` with a user → at `["JOBS_DASHBOARD_PASSWORD"]`,
  `must be at least 16 characters`; 16 characters accepted.
- `JOBS_DASHBOARD_READ_ONLY: "false"` → `false`; `"true"` → `true`; `""` → `true`; `"no"` → an issue.
- `redisUrl()`: `"redis://localhost:6379"`, `"rediss://h:6380/2"` pass; `"http://h"`, `"redis:/x"`, `"h:6379"` fail.

Connection:

- `producerConnection({ REDIS_URL: "redis://localhost:6379", REDIS_PASSWORD: "pw" })` →
  `{ url: "redis://localhost:6379", options: { lazyConnect: true, maxRetriesPerRequest: 3, commandTimeout: 5000,
  password: "pw" } }`.
- `consumerConnection` with the same input → options `{ lazyConnect: true, maxRetriesPerRequest: null, password: "pw" }`
  (no `commandTimeout`).
- URL with its own password (`redis://:inurl@h:6379`) or `REDIS_PASSWORD` undefined → no `password` key in options.
- `throttledErrorLogger(log, { intervalMs: 1000, now })`: errors at t=0, 100, 500 → `log` called once (t=0) with
  `("redis connection error", { error: "<message>" })`; next error at t=1000 → logged with
  `{ error: "<message>", suppressed: 2 }`; then at t=1500 → not logged.

Queue names: `queueNameFor("audit-logs.prune")` → `"audit-logs.prune"`; `jobsPrefix({ JOBS_PREFIX: "acme" })` → `"acme"`.

Insert (integration, real Postgres; unit where a fake client is enough):

- organization entry with `jobKey` hash `h1` in a `tx` that commits → one row with those columns, one notification on
  `gato_job_outbox` received by a listening client; returns `{ outboxId: <row id>, duplicate: false }`.
- the same insert in a `tx` that rolls back → no row, no notification within 1 s.
- a second insert with the same `keyHash` in the same organization → `{ outboxId: <first id>, duplicate: true }`, one row;
  inside a caller's `tx` the transaction still commits other writes afterwards.
- the same `jobKey` for another organization (a different `keyHash`, as T2 hashes the organization in) → a second row.
- a `system` entry (`organizationId: null`) outside any bypass → inserted (no `TenantScopeError`).
- `delayMs: 60000` with `now` = `2026-11-28T10:00:00.000Z` → `availableAt` `2026-11-28T10:01:00.000Z`.
- inside `runInOrganizationScope("org-a")` an `org-a` entry → inserted, no `TenantScopeError`, no notification.
- isolation: a row inserted for A is not returned by `prisma.jobOutbox.findMany({ where: { organizationId: B } })`.

Relay (unit with a fake `QueueAdder` against real rows: integration; the option mapping is also unit-testable):

- rows created at t1, t2, t3 (same job) → `add` called three times in that order; `jobId` = `keyHash` when present,
  else the row id; all three get `dispatchedAt`.
- a row whose envelope `organizationId` differs from its column → `add` not called for it, `lastError`
  `"envelope organization does not match the row"`, `dispatchAttempts` 1, `dispatchedAt` null.
- a row of a job not in `jobs` → `add` not called, row unchanged (`dispatchAttempts` 0, `lastError` null).
- a row with `availableAt` in the future → not claimed.
- `add` throws `new Error("redis down")` for the second of three rows → that row `dispatchAttempts` 1, `lastError`
  `"redis down"`, `dispatchedAt` null; rows 1 and 3 dispatched; result `{ claimed: 3, dispatched: 2, failed: 1 }`.
- a dispatched row is never claimed again (second `dispatchBatch()` → `add` not called, `claimed: 0`).
- a row with `coalesceKey` `"c-hash"` → options include `deduplication: { id: "c-hash", keepLastIfActive: true }`, no
  `ttl`, no `delay`; a row without one → no `deduplication` key.
- job with `attempts: 1`, `backoff: { type: "fixed", delayMs: 1000 }`, `retain: { completed: { ageSeconds: 60, count: 1 } }`
  → `attempts: 1`, `backoff: { type: "fixed", delay: 1000 }`, `removeOnComplete: { age: 60, count: 1 }`,
  `removeOnFail: { age: 604800, count: 5000 }`; a job with none → `attempts: 3`,
  `backoff: { type: "exponential", delay: 5000 }`, `removeOnComplete: { age: 86400, count: 1000 }`.
- row `traceparent` `"00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01"` → the added envelope's `trace` is
  `{ traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01" }`; a row without → `trace: null`.
- `batchSize: 2` with three pending rows → `claimed: 2`, the oldest two.
- concurrency (integration): two relays calling `dispatchBatch()` at once over 50 rows, each `add` awaiting 20 ms →
  every row added exactly once across both (`SKIP LOCKED`).

Prune (integration), `now` = `2026-11-28T04:15:00.000Z`:

- dispatched `2026-11-20T00:00:00.000Z` → deleted; dispatched `2026-11-22T00:00:00.000Z` → kept; dispatched exactly
  `2026-11-21T04:15:00.000Z` → kept; pending created `2026-01-01T00:00:00.000Z` → kept; returns `{ deleted: 1 }`.
- `batchSize: 2` with five old dispatched rows → all five deleted, `{ deleted: 5 }`.

Listen (unit with a fake client and fake timers; integration with a real `pg` client for the notification):

- after `listenForOutbox` resolves, the client received `connect()` and `query("LISTEN gato_job_outbox")`.
- a notification on `gato_job_outbox` → `onWake` once; on another channel → not called.
- with `pollIntervalMs: 5000`: advancing 4999 ms → not called; 5000 ms → once; 10000 ms → twice.
- an `error` event → `logger.error` called, nothing thrown.
- `close()` → `end()` called, and advancing timers afterwards calls `onWake` no more.

Runtime and declarations:

- `jobRuntime.enqueue(entry, { tx: {} })` → rejects with `JobOptionsError` `tx must be a Prisma transaction client`.
- `jobs["jobs.outbox-prune"].scope` is `"system"`; `schedules["jobs.outbox-prune-daily"]` is
  `{ job: "jobs.outbox-prune", cron: "15 4 * * *", enabledByDefault: true }`.
- `createJobRegistry` over the real `moduleJobs`/`moduleSchedules` (existing test) passes with `jobs` in them.
- Version test: the installed `bullmq` is `6.7.10` and its `JobsOptions` type accepts
  `{ deduplication: { id: "x", keepLastIfActive: true } }` (a typed assignment, checked by `tsc`), and
  `node_modules/bullmq` runtime code reads `keepLastIfActive`.
- `kit/modules/jobs.json` pins `bullmq`, `ioredis` and `esbuild` exactly (no `^`/`~`), and they equal the root
  `package.json`.

## Mutations to kill

`keepLastIfActive` dropped or `ttl` added; `dispatched_at IS NULL` dropped; `available_at <= now()` dropped; `SKIP LOCKED`
dropped (integration); organization mismatch check removed or inverted; unknown-job rows claimed or dispatched;
`jobId` taken from the row id when a `keyHash` exists; prune `<` → `<=` or `>`; pending rows pruned; notify outside the
transaction or before the insert commits; duplicate turned into a thrown error; system insert without the bypass;
a failed `add` stopping the batch or marking the row dispatched; option defaults changed (3, 5000, retention numbers);
producer `commandTimeout`/finite retries dropped; consumer `maxRetriesPerRequest` not `null`; `REDIS_PASSWORD` sent when
the URL has its own password; env defaults changed; `rediss` refused or `http` accepted; dashboard pair rule removed;
the 16-character minimum `<` → `<=`; throttle interval boundary.

## Gates

`npm run verify`; `npm run test:integration` (own Compose project and port, `_test` database);
`npm run wa -- kit sync && npm run wa -- generate && git diff --exit-code`; ownership test
(`npx vitest run src/kit/__tests__/ownership.test.ts` in `packages/gato-cli`); created-project check
(`node .wa/bin/wa.mjs create /tmp/x --kit . --yes --no-install --no-git`) to see `jobs` files, env lines and deps land;
`test-reviewer` mutation run on the changed production files and `npm run test:mutation:gate`.
Proposed `mutation-gate.json` `critical`: `src/features/jobs/outbox/` (a human adds it).
