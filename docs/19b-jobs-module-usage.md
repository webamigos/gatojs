# Writing jobs, schedules and queued subscribers

After reading this you will know:

- how to declare a job and a schedule in a module's `jobs.ts`, and what a handler receives;
- how to enqueue a job from a command, atomically with the write that caused it;
- how to react to an event with a retried job (a queued subscriber) and to a failed job (`jobs.failed`);
- what "at least once" means for your handler, and what is not guaranteed (ordering);
- how coalescing works and why it cannot be combined with a delay;
- how to run a schedule in each organization's local time, and what DST does to it;
- how to change a payload without losing jobs;
- how to test a job without Redis;
- what may not run in a job, and the Next-free rule for subscribers, audit sinks and command hooks, with the error the
  build prints and how to fix it.

Operating the worker, Redis and the admin surfaces is in [`19-jobs-module.md`](19-jobs-module.md).

Verified against the code: branch `docs/jobs-module` on `main` 0.71.0, 2026-12-04.

Sources:

- `src/shared/lib/jobs/` (`define-jobs.ts`, `enqueue.ts`, `origin.ts`, `runtime.ts`, `envelope.ts`, `registry.ts`, `testing.ts`)
- `src/shared/lib/events/` (`define-events.ts`, `event-bus.ts`)
- `src/features/jobs/` (`jobs.ts`, `events.ts`, `subscribers.ts`, `runtime/consumer.ts`, `runtime/failed-report.ts`,
  `worker/bundle-check.ts`), `src/features/audit-logs/jobs.ts`, `src/features/uploads/jobs.ts`
- `scripts/lib/architecture/worker-graph.ts` and `src/__tests__/architecture/worker-graph-stays-next-free.test.ts`
- [ADR-73](adrs/73-background-jobs-run-in-a-separate-worker-image-that-loads-modules-through-a-next-free-registry.md),
  [ADR-74](adrs/74-jobs-are-enqueued-through-a-transactional-outbox-relayed-by-the-worker.md),
  [ADR-75](adrs/75-an-organization-jobs-queries-are-held-to-its-organization-by-the-tenant-scope-guard.md),
  [ADR-76](adrs/76-organizations-have-a-timezone-schedules-and-dates-never-use-the-servers.md),
  [ADR-61](adrs/61-domain-events-run-subscribers-after-success.md)

## Declaring jobs

A module declares jobs and schedules in `src/features/<x>/jobs.ts`, next to `module.ts`. The generator picks the file up
(`npx gato generate`) and every declaration is validated by the job registry check on `npm test`, whether the
module is enabled or not, so a bad key or payload fails before it runs.

```ts
import { z } from "zod";
import { defineJobs, defineSchedules } from "@/shared/lib/jobs";
import { renderInvoicePdf } from "./services/jobs/render-invoice-pdf";
import { sendDailySummary } from "./services/jobs/send-daily-summary";

export const jobs = defineJobs({
  "invoices.render-pdf": {
    scope: "organization",
    payload: z.object({ invoiceId: z.string() }),
    attempts: 3,
    run: (payload, ctx) =>
      renderInvoicePdf(ctx.organizationId, payload.invoiceId),
  },
  "invoices.daily-summary": {
    scope: "organization",
    payload: z.object({}),
    attempts: 1,
    run: (_payload, ctx) => sendDailySummary(ctx.organizationId, ctx.timezone),
  },
});

export const schedules = defineSchedules({
  "invoices.daily-summary-8am": {
    job: "invoices.daily-summary",
    cron: "0 8 * * 1-5",
    timezone: "organization",
    enabledByDefault: true,
  },
});
```

A job:

| Field               | Meaning                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| key                 | `<module>.<name>`, lower case and kebab-case (`^[a-z0-9-]+\.[a-z0-9-]+$`), the module key first. It is also the BullMQ job name and, with the prefix, the queue name.                                                                                                                                                                                                                                    |
| `scope`             | `"organization"`: the envelope carries an organization, the handler runs inside that organization's scope ([ADR-75](adrs/75-an-organization-jobs-queries-are-held-to-its-organization-by-the-tenant-scope-guard.md)). `"system"`: no organization; dispatchers and maintenance.                                                                                                                          |
| `payload`           | A `z.object()` in strip mode. It may not declare `organizationId`, `actorUserId`, `serviceMode` or `cause` (they live in the envelope), and no key matching `password`, `secret`, `token`, `apikey`, `api_key`, `authorization`, `cookie` or `session`. No `.strict()`, `.loose()`, `.catchall()` or `.transform()` around it.                                                                           |
| `run(payload, ctx)` | The handler. It returns nothing or a small JSON value (BullMQ keeps it as the return value).                                                                                                                                                                                                                                                                                                             |
| `attempts`          | Default 3. Use `1` for anything that sends mail or calls a non-idempotent external API.                                                                                                                                                                                                                                                                                                                  |
| `backoff`           | Default `{ type: "exponential", delayMs: 5000 }`; `type` is `"exponential"` or `"fixed"`.                                                                                                                                                                                                                                                                                                                |
| `concurrency`       | Per worker process. Default `JOBS_CONCURRENCY`.                                                                                                                                                                                                                                                                                                                                                          |
| `dbConnections`     | How many Postgres connections the job's slots hold at the same moment: a whole number from 1 to `concurrency`. Declare it for a job that mostly waits for something else, such as an HTTP call outside a transaction. The worker then keeps the job's `concurrency` and counts only this number against `JOBS_DB_POOL_MAX`; the other jobs share the rest. Too low a value makes jobs wait for the pool. |
| `globalConcurrency` | Across every worker replica. `1` for maintenance that must not overlap.                                                                                                                                                                                                                                                                                                                                  |
| `lockDurationMs`    | Default 30 000, minimum 5 000. Raise it for CPU-bound handlers.                                                                                                                                                                                                                                                                                                                                          |
| `timeoutMs`         | Optional. `ctx.signal` aborts after it and the attempt fails with a `JobTimeoutError` (retried). The work is abandoned, not killed: pass `ctx.signal` on to what you call.                                                                                                                                                                                                                               |
| `retain`            | Default: completed jobs kept 24 h or 1000, failed jobs 7 days or 5000 (`{ completed: { ageSeconds, count }, failed: { ageSeconds, count } }`).                                                                                                                                                                                                                                                           |

Never put a secret or personal data in a payload: Redis and the outbox are not encrypted at rest and keep jobs for days.
Pass ids and load the data in the handler; render mail in the job from ids, with an explicit locale (the request's
locale is not available).

### The handler context

`ctx` is frozen:

| Field                                           | Meaning                                                                                                                                                                                                                                                     |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `organizationId`                                | A `string` for organization jobs (typed), `undefined` for system jobs. Always from the envelope.                                                                                                                                                            |
| `actorUserId`, `serviceMode`                    | From the origin. Pass them to `trackAudit` so rows written by the job carry them.                                                                                                                                                                           |
| `timezone`                                      | The organization's timezone, else the app default, else UTC. For a system job the zone of the schedule that started it, else the app default, else UTC; "Run now" in `/admin/jobs` carries no schedule, so a system job started there gets the app default. |
| `enqueuedAt`, `jobId`, `attempt`, `maxAttempts` | For logs. `jobId` is the same on every attempt, so it is also the idempotency key.                                                                                                                                                                          |
| `signal`                                        | An `AbortSignal`, aborted on `timeoutMs` and on a forced shutdown.                                                                                                                                                                                          |
| `log`                                           | The GatoJS logger.                                                                                                                                                                                                                                          |
| `progress(stage)`                               | Records a stage name on the job; a Redis error here is logged and never fails the job.                                                                                                                                                                      |
| `enqueue(name, payload, options)`               | `enqueueJob` with the job's own origin (for a follow-up job in the same organization).                                                                                                                                                                      |

A system job enqueued with `ctx.enqueue` has no schedule. Its `timezone` is the app default, as with "Run now",
even when the job that enqueued it was started by a schedule with its own zone.

A thrown error is retried up to `attempts`. To stop retrying, throw `new JobFailure(message, { retryable: false })` or a
`DomainError`: both become BullMQ's `UnrecoverableError`. A job name that no handler in the worker knows fails
unrecoverably. After the last attempt an organization job emits [`jobs.failed`](#reacting-to-a-failed-job).

## Declaring schedules

```ts
"audit-logs.prune-daily": {
  job: "audit-logs.prune-dispatch",
  cron: "0 3 * * *",
  enabledByDefault: false,
  settings: retentionSettings,
  defaultSettings: { olderThanDays: 365 },
},
```

- `job`: a job of the same module. `cron`: five fields only; six fields mean "seconds first" in BullMQ and are rejected.
- `timezone`: an IANA name, or `"organization"` (below). Without it the app default applies (`timezone` in
  `src/gato.config.ts`, else `"UTC"`): never the server's.
- `enabledByDefault`: destructive schedules ship `false` unless losing their target is harmless. Missed slots are not
  back-filled.
- `settings` (a `z.object()`) and `defaultSettings` become the job's payload and can be overridden by the project.

The project turns a schedule on, changes it or removes it in `src/gato.config.ts` (typed by schedule id):

```ts
export default defineGatoConfig({
  timezone: "Europe/Warsaw",
  modules: {
    "audit-logs": {
      schedules: {
        "audit-logs.prune-daily": {
          enabled: true,
          cron: "30 2 * * *",
          settings: { olderThanDays: 180 },
        },
      },
    },
    uploads: { schedules: { "uploads.orphans-daily": null } },
  },
});
```

`null` disables a schedule; an unknown id fails at import. The worker reconciles schedules at start: it upserts the
effective ones and removes every other scheduler under its prefix, so a deleted or disabled schedule stops firing and a
restart cannot revive it. Change the config, then restart the worker.

### Schedules in the organization's time

A schedule with `timezone: "organization"` fires once per organization at that organization's local time: "08:00 every
weekday" means 08:00 in each organization's zone. It must target an `organization` job of the same module; a schedule with
any other timezone targets a `system` job.

- The `jobs` module's minute tick claims, per organization and schedule, the latest slot due since the last one, and
  enqueues the job through the outbox in the same transaction: a slot is neither lost nor run twice.
- A schedule that was never run starts at the first slot after it was enabled. After downtime the tick looks back at most
  2 hours; older slots are skipped.
- **DST.** A slot inside the skipped spring-forward hour does not fire that day; the repeated autumn hour fires once.
  Avoid local times between 01:00 and 03:00 for anything that must run every day.
- `ctx.timezone` inside the job is the organization's zone: build "today" from it, not from `new Date()` on the server
  (`formatDateTime`, `endOfDayInTimeZone` in `@/shared/lib/timezone`).
- To try the job now, a global admin uses "Run now for Acme" on `/admin/jobs`. It runs once, only for the active
  organization, and does not change the planned runs. You do not need to change the cron, which would run the job for
  every organization.

## Enqueueing

```ts
import { enqueueJob, jobOrigin } from "@/shared/lib/jobs";

await prisma.$transaction(async (tx) => {
  const invoice = await tx.invoice.create({
    data: { organizationId: context.organizationId, number },
  });
  await enqueueJob(
    jobOrigin(context),
    "invoices.render-pdf",
    { invoiceId: invoice.id },
    { tx, jobKey: invoice.id },
  );
});
```

`enqueueJob(origin, name, payload, options)` writes one row to the outbox table; the worker moves it to Redis.

- **Origin.** `jobOrigin(context)` from an `OrgContext` (after `getOrgContext()` and
  `assertServiceModeConfirmed`), `jobOrigin(event)` from an event, `systemOrigin(reason)` for a system job. An
  organization job with a system origin, or the reverse, throws a `JobPayloadError`.
- **`tx`.** Pass the Prisma transaction client and the job commits or rolls back with your write. Without `tx` the row is
  written on its own, and the job is durable from then on. Redis is never contacted, so enqueueing works while Redis is
  down.
- **Validation before anything is written.** An unknown job, a payload that does not match the job's schema, or an envelope
  over `JOBS_MAX_ENVELOPE_BYTES` throws `JobPayloadError`; a bad option combination throws `JobOptionsError`. Without the
  `jobs` module `enqueueJob` throws `JobsUnavailableError`: a module that must work without it checks
  `isModuleEnabled("jobs")` and does the work inline.
- **Result.** `{ outboxId, duplicate }`.
- A `system` job can be enqueued from a request, also when the user has an active organization. It cannot be enqueued from
  inside an `organization` job: that throws `JobOptionsError`. The same limit applies to a user event emitted inside an
  organization job, because its queued subscribers name `system` jobs: with `tx` the emit rejects and the write rolls
  back, without `tx` the job is lost and the error is logged.

### Fan-out to organizations

A system job reads the organization ids (`Organization` is not tenant-scoped) and enqueues one organization job each, with
an explicit origin, as `audit-logs` does for retention:

```ts
for (const { id } of organizations) {
  ctx.signal.throwIfAborted();
  await enqueueJob(
    { organizationId: id, actorUserId: null, serviceMode: false },
    "audit-logs.prune",
    payload,
  );
}
```

Prefer this to `withoutTenantScope(reason, fn)`, which is allowed only in a system job and only for a query that genuinely
spans organizations.

## Idempotency and ordering

Delivery is **at least once**: a crash, a stalled job, a lost lock, a relay that died after adding a job, or a forced
shutdown can run a handler twice. Write handlers so a second run is harmless:

1. Prefer operations that converge: `deleteMany` with a cutoff, an upsert on a natural key, a compare-and-set claim
   (`updateMany({ where: { id, status: "PENDING" }, data: { status: "RUNNING" } })`, then act only when `count` is 1).
2. A side effect outside the database (mail, an external API) must run once: use `attempts: 1`, or record "sent" before
   or atomically with sending, and check it first.
3. Use `ctx.jobId` as the idempotency key toward an external API. It is the same on every attempt of a job, also after a
   retry from `/admin/jobs`. Add a step name when one job makes several calls (`${ctx.jobId}:charge`). Never add
   `ctx.attempt`: it changes on every retry, so the API would treat the retry as a new request.
4. `jobKey` means "this exact unit of work": a second enqueue with the same key in the same organization is a no-op
   (`duplicate: true`). Keys are hashed with the organization and the job name, so they never collide across
   organizations. It deduplicates for as long as the outbox row exists (7 days after dispatch) and for BullMQ's retention
   after that.

**There is no ordering guarantee between jobs.** Rows of one job are relayed in creation order and each queue is
FIFO, but concurrency, retries, several worker replicas and one queue per job all reorder them. If step B must follow step A,
enqueue B from A's handler (`ctx.enqueue`), or make B detect that A has not happened and retry.

### Coalescing

`coalesceKey` means "run again with the latest data, but never two at once": per key there is at most one active and one
waiting job, and the waiting one carries the latest payload. A burst of "recompute X" triggers runs once more after the
current run with the newest data, instead of being dropped while one is in flight.

```ts
await enqueueJob(
  origin,
  "invoices.recompute-totals",
  { customerId },
  { coalesceKey: customerId },
);
```

`coalesceKey` cannot be combined with `delayMs`: collapsing two enqueues also collapses their schedules, because the
surviving job keeps one delay, so an immediate trigger behind an hour-delayed twin would wait an hour, or the reverse.
`enqueueJob` throws `JobOptionsError: coalesceKey cannot be combined with delayMs`. Delayed work carries its own `jobKey`
or no key.

## Queued subscribers

A plain event subscriber ([ADR-61](adrs/61-domain-events-run-subscribers-after-success.md)) runs in the process that emitted the event,
best effort. A queued subscriber turns the event into a job that is retried:

```ts
import { defineSubscribers } from "@/shared/lib/events";

export const subscribers = defineSubscribers({
  "uploads.deleted": {
    id: "invoices.detach-file",
    queued: {
      job: "invoices.detach-file",
      payload: (event) => ({ uploadId: event.payload.uploadId }),
    },
  },
});
```

- For each queued subscriber the bus calls `enqueueJob(jobOrigin(event), job, payload(event), { jobKey })`: an outbox
  insert, one subscriber at a time in registry order.
- **Pass `tx` to `emit`** in a command that writes in a transaction, instead of enqueueing the job by hand:

  ```ts
  await prisma.$transaction(async (tx) => {
    await tx.upload.deleteMany({
      where: { id, organizationId: context.organizationId },
    });
    await emit("uploads.deleted", { uploadId: id }, { tx });
  });
  ```

  The insert then commits or rolls back with the write, and an insert error rejects `emit`, so the write rolls back too.
  Let that error propagate or return `success: false`. Plain subscribers still run after the command succeeded. Outside
  a command, call `emitEvent(origin, name, payload, { tx })` and then the returned `afterCommit()` once the transaction
  resolved.

- Without `tx` the insert happens after the operation succeeded: a crash between the two loses it, and an insert error is
  logged like any subscriber failure and never rethrown. Events emitted at the better-auth edge (sign-up, membership,
  invitations, impersonation, profile and password changes) have no `tx` to pass and keep this gap
  ([ADR-61](adrs/61-domain-events-run-subscribers-after-success.md), "Amendment: transactional emit").
- For an organization event the job must be an `organization` job; it runs with the event's organization, actor and
  service-mode flag. For a user event (`event.organizationId` is `null`, for example `account.profile-updated` or
  `users.banned`) the job must be a `system` job; it runs without an organization. The subscriber's module must `require`
  `jobs` in its manifest. The registry check fails otherwise.
- `jobKey` defaults to a hash of the event name, the subscriber id and `event.id`, which is made per emit. Two identical
  changes therefore enqueue two jobs. A job that emits an event and is retried emits it again with a new id, so the
  follow-up job is enqueued again too. Give `jobKey: (event) => string` to drop such duplicates.
- **Nothing stops a cycle through the queue.** The limit of 8 nested emits counts within one process call chain, and a
  job starts again at 0. If a job emits an event whose queued subscriber enqueues the same job, it runs forever. End
  the chain in the handler (emit only when something changed) or give the subscriber a `jobKey` that repeats.
- A queued subscriber of `organizations.deleted` is rejected: its outbox row would reference the deleted organization.

## Reacting to a failed job

`jobs.failed` `{ job, jobId, attempts, reason }` is emitted when an **organization** job ends in the failed set: its last
attempt failed, it failed unrecoverably, or it stalled more often than allowed. `reason` is cut to 500 characters and may
contain personal data. The event carries the job's organization, actor and service mode. System jobs emit nothing, and a
job skipped because its organization no longer exists is completed, not failed.

```ts
"jobs.failed": {
  id: "invoices.notify-failure",
  queued: {
    job: "invoices.notify-failure",
    payload: (event) => ({ failedJobId: event.payload.jobId }),
  },
},
```

- **Delivery is at least once.** The worker emits the event first and marks the job as reported second, and a sweep of the
  failed set (at start and every 5 minutes) reports jobs whose worker died before it could. A crash between the two
  reports a job again. Make the subscriber idempotent and key on `jobId`.
- **No loops.** A job enqueued while the bus delivers `jobs.failed` is marked `cause: "jobs.failed"` and, if it fails,
  emits nothing.
- `jobs.retry` on the admin page clears the mark, so a retried job that fails again is reported again.
- Plain subscribers of `jobs.failed` run in the worker: they follow the [Next-free rule](#the-next-free-rule).

## Trace propagation

When OpenTelemetry is on (`OTEL_EXPORTER_OTLP_ENDPOINT`), `enqueueJob` stores the active trace context in the envelope
(`traceparent`, optionally `tracestate`), and the consumer continues the trace in a `job <name>` consumer span. A request,
the job it enqueued, and the jobs and events that job caused show as one trace. With telemetry off the envelope carries no
trace. Span attributes are the job name, id, attempt and organization id, never the payload.

## Logs

The worker uses the same logger as the Next server: `LOG_LEVEL` and `LOG_FORMAT` apply, entries are redacted before any
output, and without `OTEL_EXPORTER_OTLP_ENDPOINT` the worker image (`NODE_ENV=production`) prints one JSON object per line to
stdout. The worker installs the log sinks from `src/features/<x>/log-sink.ts` and `logging.redactKeys` at start, and awaits
each sink's `flush` on shutdown, before the telemetry flush. A log sink runs in the worker, so it follows the
[Next-free rule](#the-next-free-rule).

Every failed attempt is logged as `job attempt failed`: `warn` when a retry follows, `error` on the last attempt. With
`TARGET_ENV=local` the entry has the message and the stack of the error. Everywhere else it has only the name of the error,
because a message can hold personal data. The payload is never logged.

## Changing a payload

BullMQ and the outbox keep jobs written by the previous release. The consumer parses the envelope strictly and the
payload with your schema; a mismatch fails with an unrecoverable `payload does not match <job> v1`, logged without the
payload, never retried. So a payload change that old jobs cannot satisfy is a migration:

1. Accept both shapes for one release (a schema with the new field optional, a handler that defaults it), or add a new
   job name and leave the old handler in place until its queue is empty.
2. Or drain first: stop enqueueing, wait until the job's waiting, delayed and active counts on `/admin/jobs` are 0, then
   deploy.
3. Remove the old shape in a later release.

## Testing

Unit tests need no Redis. `createMemoryJobRuntime` and `createTestJobContext` live in `@/shared/lib/jobs/testing`.

```ts
import { z } from "zod";
import { createJobRegistry } from "@/shared/lib/jobs";
import { createJobEnqueuer } from "@/shared/lib/jobs/enqueue";
import { createMemoryJobRuntime } from "@/shared/lib/jobs/testing";

const registry = createJobRegistry({
  jobs: [{ module: "invoices", value: jobs }],
  schedules: [],
});
const runtime = createMemoryJobRuntime({ registry, timezone: "Europe/Warsaw" });
const enqueueJob = createJobEnqueuer({
  registry: () => registry,
  runtimes: () => [runtime],
});

await enqueueJob(
  { organizationId: "org-a", actorUserId: "u1", serviceMode: false },
  "invoices.render-pdf",
  { invoiceId: "i1" },
);
const runs = await runtime.drain();

expect(runs).toEqual([
  expect.objectContaining({
    job: "invoices.render-pdf",
    status: "completed",
    attempts: 1,
  }),
]);
```

- `createMemoryJobRuntime({ registry, timezone? })` records every enqueue in `runtime.entries` and `drain()` runs the
  pending jobs through the real envelope check, retries and `JobFailure` handling, inside the organization scope, and
  returns `{ job, jobId, status, attempts, error }` for each. Payloads are serialized as JSON first, as in production.
  It uses one zone for every job: `timezone`, `UTC` by default. It does not read the zone of an organization or a schedule.
- `createTestJobContext({ organizationId?, actorUserId?, serviceMode?, timezone?, enqueuedAt? })` gives a handler
  context for calling `run` or a service directly; it records `ctx.enqueued` and `ctx.stages`. With an `organizationId` it
  is an `OrganizationJobContext`, without one a `SystemJobContext`, so a service takes it without a cast.
- `createTestJobContext` does not start a job. Code that works only inside one, such as `runSystemTransition` or
  `applyTransition` of the `workflows` module, refuses a handler called directly. Test such a handler with
  `createMemoryJobRuntime`: enqueue the job, then call `drain()`. A handler that throws does not make `drain()` throw:
  check `status` and `error` of the run.
- Test idempotency by running the handler twice. Test an isolation case with two organizations: the job for one must not
  touch the other's data (an integration test on real Postgres, `npm run test:integration`).
- The outbox, relay and consumer are covered by integration tests on real Postgres and Redis in the module; your tests
  do not need to repeat them.

## What may not run in a job

- **Session helpers.** `getOrgContext()`, `requireModuleAccess()`, `headers()`, `cookies()`, `redirect()` and the
  `next-intl` helpers fail in the worker with `"<name> is not available in the worker"` (the bundle replaces them by
  throwing stubs). A job gets its organization from `ctx.organizationId` and calls services that take `organizationId`
  as an argument. A query in `services/queries/` that starts with `getOrgContext()` cannot be reused: extract an inner
  function with an explicit organization, and let the query call it.
- **A command that needs a session.** A job that reaches one fails with the stub's message instead of the command's generic
  failure text.
- **Raw SQL.** The tenant-scope guard cannot check which organization a raw query touches, so an organization job that
  runs one fails with `TenantScopeError`. Use Prisma models; a raw query belongs in a system job and in the code that
  owns the table. The one exception is an advisory lock: `lockForOrganization(tx, ctx.organizationId, "<x>.<name>")` from
  `src/shared/lib/tenant-scope/` holds the lock until the transaction ends.
- **Another organization's data.** An organization job's queries must filter by its own organization, as a plain string,
  `{ equals: id }` or `{ in: [id] }`; anything else throws `TenantScopeError`, and `withoutTenantScope` is refused inside
  the scope.
- **Next and React** (except mail rendering from `src/app/emails/`, `src/features/<module>/emails/` and `src/shared/lib/mail/`). See the next section.
- **Long unbounded work.** Set `timeoutMs`, pass `ctx.signal` to what you call, and split big loops into batches or into
  one follow-up job per batch.

## The Next-free rule

**Subscribers, audit sinks and command hooks must not use Next or React: they also run in the worker.** So do the files a
job reaches. A file reachable from a module's `jobs.ts`, `subscribers.ts`, `events.ts`, `audit-sink.ts`,
`command-hooks.ts`, `setup.ts`, `auth.ts`, `workflows.ts` or `module.ts` must not import React, `next`, `next/*`, `next-intl` or
`@/modules.generated` / `@/modules.client.generated`. Why: events emitted by a job, `jobs.failed`, `trackAudit` called in a
job and commands a job runs all deliver to those files inside the worker process, which carries no Next.js server. The
only React the worker loads is mail rendering reached through `src/app/emails/`, `src/features/<module>/emails/` and
`src/shared/lib/mail/` (one shared `isReactEmailPath`); Next stays forbidden there too.

It is checked twice:

- **In `npm test`**, by `src/__tests__/architecture/worker-graph-stays-next-free.test.ts`: the static import graph from
  those files. A violation reads like
  `src/features/invoices/subscribers.ts reaches react via src/features/invoices/subscribers.ts → src/features/invoices/components/invoice-badge.tsx`.
- **In `npm run verify`** (through `npm run verify:modules`), on the real bundle: `npm run worker:build` reads esbuild's
  metafile and fails when the graph contains Next, `next-intl`, `react-dom/client`, a `"use client"` file, a `.tsx` file
  outside those three mail directories, a client registry, or React imported from anywhere but the mail templates. It walks the
  import chain back to your module file and prints:

```
worker bundle: src/features/invoices/subscribers.ts imports React
  via src/features/invoices/components/invoice-badge.tsx → react
subscribers, audit sinks, command hooks, setup.ts, auth.ts and jobs run in the worker and must not import React or Next (docs/19b)
```

The first line names the module file the worker loads and what it imports; the `via` line is the chain from it to the
offending import.

**How to fix it.**

1. Open the first file on the `via` chain. It imports something that pulls in React or Next, usually a component, a
   helper next to a component, or a server action file.
2. Move what the subscriber needs into a plain file (`services/` or a `lib/` file with no React, no `next/*`, no
   `getOrgContext()`), and import that from the subscriber. The component can import the same file.
3. Do not hide the import behind `import()`: esbuild follows a literal dynamic import into the bundle too. (A subscriber that
   needs `@/shared/lib/auth` keeps importing it dynamically inside `run`; that module is Next-free.)
4. `import type` is fine: it is erased.
5. Do not call `revalidatePath` or `redirect` from shared code that a subscriber or job reaches. A server action does that;
   the service it calls does not.
6. Component loaders (`replace: () => import("...")`, `wrap`) live in `src/gato.components.ts`, which only the client
   registry imports; never put one in `gato.config.ts` (the server registry imports it) and never reach a `.tsx` from a
   list the server registry exports.

If you cannot untangle it, ask for a new extension point rather than importing a component into a subscriber.
