# ADR-74: Jobs are enqueued through a transactional outbox relayed by the worker

**Status:** Accepted (amended 2026-12-21: queued subscribers and `tx`)
**Date:** 2026-12-04
**Decided by:** Patryk (jobs module spec, decision 17.1/6), written up by an agent

## Context

A command that writes a row and then adds a job to Redis has two outcomes it cannot control: the job is added and the
transaction rolls back (the job runs for data that does not exist), or the transaction commits and the Redis call
fails or the process dies (the data exists and nothing ever processes it). A Web Amigos app closed this by hand for its
agent schedule dispatcher; Redis being down also made every enqueueing request fail.

## Decision

- **Every enqueue is a Postgres insert.** `enqueueJob(origin, name, payload, { tx, jobKey, coalesceKey, delayMs })`
  validates the payload, builds the envelope and inserts a `JobOutbox` row (`prisma/schema/jobs.prisma`, table
  `job_outbox`) through the caller's transaction client `tx`, so the job commits or rolls back with the write that
  caused it. In the same transaction it runs `pg_notify('gato_job_outbox', '')`, which Postgres delivers only on
  commit. Without `tx` the row is written on its own. Redis is never contacted, so enqueueing works while Redis is
  down: jobs wait in the outbox.
- **The worker relays.** Every worker replica runs the relay: it `LISTEN`s on `gato_job_outbox` (a dedicated `pg`
  connection, reconnecting with a backoff) and polls every 5 seconds. A batch is up to 100 rows, claimed in one
  transaction with `FOR UPDATE SKIP LOCKED` (raw SQL). The job names take turns in it, each with its oldest rows first
  (`(createdAt, id)` order), so a backlog of one job does not hold up the others. While at least 100 rows were due and
  one was dispatched, the next batch follows at once. The relay adds the rows to BullMQ with
  `jobId = keyHash ?? outbox id` and marks them `dispatched_at`. A failed add is retried with a growing delay
  (5 s doubling to 300 s); the tenth failure makes the row terminal. An envelope that can never succeed (wrong version,
  an organization different from the row's, a scope mismatch) becomes terminal at once and does not block the rows
  behind it. A row for a job this worker does not know stays pending, so a rolling deploy or a disabled module loses
  nothing. The relay stops 30 s into a batch, so the 60 s claim transaction never rolls back jobs Redis already has.
- **Keys.** `jobKey` is one unit of work: a second enqueue with the same key in the same organization returns the
  existing row (`duplicate: true`), by a unique index on the hashed key and by the BullMQ job id. `coalesceKey` adds
  the job with `deduplication: { id, keepLastIfActive: true }`: at most one active and one waiting job per key, the
  waiting one carrying the latest payload. `enqueueJob` rejects `coalesceKey` together with `delayMs`, because
  collapsing two enqueues also collapses their schedules.
- **Limits.** The envelope is capped at `JOBS_MAX_ENVELOPE_BYTES` (default 65536); a system job cannot be enqueued
  from inside an organization scope.
- **Cleanup and visibility.** `jobs.outbox-prune` (schedule `jobs.outbox-prune-daily`, 04:15, on by default) deletes
  rows dispatched more than 7 days ago; pending rows are never deleted automatically and an organization's rows cascade
  with the organization. The admin page shows the pending count, the oldest pending age, rows with 10 or more failed
  dispatches and rows for jobs no worker knows.
- **Delivery is at least once.** A relay that crashes after `queue.add` and before its commit adds the row again with
  the same job id, which BullMQ treats as a no-op while the job exists; BullMQ itself redelivers stalled jobs. Handlers
  follow the idempotency rules in `docs/19b-jobs-module-usage.md`.

## Rejected alternatives

- Adding to Redis in the request after commit: loses the job when Redis or the process fails between the two steps.
- Adding inside the transaction: the job can run before the commit or for a rolled-back write.
- A single leader relay: needs leader election; `SKIP LOCKED` lets any replica relay safely.
- Polling only: adds up to the poll interval of latency to every job; `LISTEN` wakes the relay on commit and the poll
  catches missed notifications and rows whose `availableAt` passed.

## Consequences

- A command that needs a job to be atomic with its write passes `tx`. For a queued event subscriber (ADR-61) a command
  passes `tx` to `emit`; see [the amendment](#amendment-queued-subscribers-and-tx) for the emitters that keep a gap.
- There is no ordering guarantee between jobs: concurrency, retries, several replicas and one queue per job all reorder.
- `jobKey` deduplicates for the 7 days the outbox keeps dispatched rows and for BullMQ's retention after that.
- A stuck outbox (a dead worker, Redis down, terminal rows) is visible on `/admin/jobs`; runbook in
  `docs/19-jobs-module.md`.

## Enforcement

- `src/features/jobs/outbox/__tests__/` (`insert`, `relay`, `listen`, `prune` integration tests on real Postgres and
  Redis, `constants.test.ts`): atomicity with `tx`, `SKIP LOCKED` claims, terminal rows, the time budget and
  reconnection.
- `src/shared/lib/jobs/__tests__/enqueue.test.ts` (options, scope and origin checks, `coalesceKey` with `delayMs`).

## Sources

- Spec `docs/specs/2026-11-28-jobs-module.md` section 8.4 (decision 17.1/6); sections 7.5 and 7.6.
- Plans `docs/plans/2026-11-28-jobs-task-2-enqueue.md`, `docs/plans/2026-11-28-jobs-task-6-outbox.md`,
  `docs/plans/2026-11-29-jobs-task-6-outbox-hardening.md`.
- open-mercato coalescing spec; an earlier Web Amigos project's agent schedule dispatcher.

## Amendment: queued subscribers and `tx`

2026-12-21, user events plan, task T1b. It replaces the consequence "the command enqueues itself when that matters".

- A command passes `tx` to `emit`: `await emit(name, payload, { tx })` inside its `prisma.$transaction`. The outbox rows of
  the event's queued subscribers commit or roll back with the write. A failed insert rejects `emit`, so the transaction
  rolls back. Outside a command, `emitEvent(origin, name, payload, { tx })` does the same (ADR-61, "Amendment:
  transactional emit").
- Events emitted at the better-auth edge and the emitters not converted yet (`createOrganizationWithOwnerCommand`, the
  `admin:create` script, `jobs.failed`) keep the gap: their insert happens after the commit, so a crash in between loses
  it, and a failed insert is only logged.
- `users.invite` keeps the gap too: both its events follow a better-auth write that has already committed.
- An `emit` without `tx` also keeps the gap. That includes `users.send-password-reset`, which has no write of its
  own to join. Since task T3 of the same plan, `users.ban`, `users.unban`, `users.remove`, `users.revoke-sessions`,
  `users.set-role` and the `admin:remove` script pass `tx` and enqueue in their write's transaction. Since 2026-12-22
  `users.set-organization-role` does too, and `users.remove` and `admin:remove` also enqueue for
  `organizations.member-removed`, once per membership.
