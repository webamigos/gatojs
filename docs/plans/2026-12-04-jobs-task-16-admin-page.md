# Jobs Task 16: in-app `/admin/jobs` page and audited commands

Parent plan: [2026-11-28-jobs-module.md](2026-11-28-jobs-module.md), Task 16. Spec:
[2026-11-28-jobs-module.md](../specs/2026-11-28-jobs-module.md) §12.1, §9.2, §14.3. ClickUp DEV-828.

Read the parent plan with the rename applied (ADR-80): `gato/modules/<x>.json`, `npm run gato --`, `.gato/`. The
repository runs `gato-task` in strict mode (ADR-81). All code text, test titles and UI source strings are English
(the `pl` locale file carries Polish UI text).

**Branch:** `feat/admin-jobs-page` · **Depends on:** T9 (merged) · **Versions:** `core` patch (own commit, see below),
`jobs` 0.6.0 → 0.7.0. Bump the way `347b18f9` did (`gato/modules/*.json`, `kit/modules/*.json`, `.gato/state.json`),
then `npm run gato -- state sync && npm run gato -- generate`. After a bump update the version literals in the locked
tests (`manifest.test.ts`, `package.test.ts`).

## Commits

1. **Core patch** (own commit, no tests needed beyond the existing suite): `next.config.ts`
   `serverExternalPackages: ["bullmq", "ioredis"]` so the web bundle does not inline BullMQ and ioredis.
2. Core change for the denial log: `src/shared/lib/commands/run-command.ts` logs one `warn` with the session user id
   when a `global-admin` command is refused (today it throws `DomainError` without a log). Belongs to the core patch.
3. Feature commits: tests (test-writer), implementation (implementer), gap tests, version bump, generated files.

## Seams (fixed paths, so tests can be written before the code)

All under `src/features/jobs/` unless stated. Every file has a named export as listed; internals are the
implementer's choice.

- `contracts/jobs-admin.schemas.ts`: `retryJobInputSchema = z.object({ job: z.string().min(1), jobId: z.string().min(1) })`,
  `runNowInputSchema = z.object({ scheduleId: z.string().min(1) })`.
- `services/queries/failed-reason.ts`: `FAILED_REASON_MAX_LENGTH = 500`, `truncateFailedReason(reason: string | null | undefined): string`
  (`null`/`undefined` → `""`; longer than 500 → first 500 characters).
- `services/queries/worker-presence.ts`: `WORKER_STALE_AFTER_MS = 60_000`,
  `interface WorkerHeartbeat { id: string; lastBeatAt: number }`,
  `summarizeWorkers(beats: readonly WorkerHeartbeat[], now: number): { live: WorkerHeartbeat[]; noWorkerRunning: boolean }`
  (live = `now - lastBeatAt <= WORKER_STALE_AFTER_MS`),
  `readWorkerHeartbeats(client: Redis, prefix: string): Promise<WorkerHeartbeat[]>` over the keys
  `<prefix>:workers:*` written by `worker/heartbeat.ts` (id = key suffix after `workers:`, value = epoch ms string;
  a non-numeric value is skipped).
- `runtime/admin-queue.ts` (the BullMQ I/O seam, thin; integration-tested on real Redis; takes
  `{ connection: RedisConnection; prefix: string }` as first argument):
  - `queueCounts(options, jobNames: readonly string[]): Promise<Record<string, { waiting: number; active: number; delayed: number; failed: number; completed: number }>>`
  - `listFailedJobs(options, jobNames, limit: number): Promise<FailedJobRecord[]>`, newest first across all queues,
    `FailedJobRecord = { job: string; jobId: string; attemptsMade: number; finishedOn: number | null; failedReason: string | null; organizationId: string | null }`.
    It does not return `data`, the payload or the stack trace (organizationId is read from the envelope inside the seam).
  - `retryFailedJob(options, job: string, jobId: string): Promise<{ status: "retried" } | { status: "refused"; code: "not-found" | "not-failed" }>`
    sets the envelope's `failedReportedAt` to `null` (`updateData`) and then retries from `failed`.
- `services/queries/outbox-stats.ts`: `readOutboxStats(input: { now: Date; knownJobs: readonly string[] }): Promise<{ pendingCount: number; oldestPendingSeconds: number | null; failingDispatchCount: number; unknownJobCount: number }>`;
  pending = `dispatchedAt IS NULL`; failing = pending with `dispatchAttempts >= 10`; unknown = pending whose `job` is not
  in `knownJobs`. Platform-wide by design: a cross-organization read through `withoutTenantScope("jobs admin outbox stats", …)`.
- `services/queries/jobs-overview-query.ts` (`"use server"`-free query, guard first): `getJobsOverviewQuery(): Promise<JobsOverview>`.
  It calls `requireModuleAccess("jobs")` before any I/O. `JobsOverview` (type in `contracts/jobs-admin.types.ts`):
  ```
  { redis: "ok" | "unreachable";
    counts: Record<job, { waiting; active; delayed; failed; completed }>;
    schedules: { id; job; cron; timezone; enabled; nextRunLocal: string | null; nextRunUtc: string | null }[];
    organizationSchedules: { id; job; cron; dueNextHourCount: number }[];
    outbox: { pendingCount; oldestPendingSeconds; failingDispatchCount; unknownJobCount };
    failedJobs: { job; jobId; organizationName: string | null; attempts: number; failedAt: string | null; failedReason: string }[];
    workers: { live: { id; lastBeatAt }[]; noWorkerRunning: boolean } }
  ```
  Failed jobs: at most 50; `organizationName` from one `prisma.organization.findMany({ where: { id: { in: ids } } })`.
  When Redis is unreachable the overview still resolves with `redis: "unreachable"`, empty counts/failedJobs and
  `workers.noWorkerRunning: true` (the Postgres parts still render).
- `services/commands/retry-job-command.ts` and `services/commands/run-now-command.ts` (`"use server"`): exports
  `retryJobCommand(input: unknown, confirmation?: unknown)` and `runNowCommand(input: unknown, confirmation?: unknown)`,
  both `return runCommand(<defineCommand>, input, confirmation)` with `access: "global-admin"`, keys `jobs.retry` and
  `jobs.run-now`. Result data: `OperationResult<{ job: string; jobId: string }>` for retry and
  `OperationResult<{ job: string; outboxId: string }>` for run-now.
  - `jobs.retry`: unknown job name (not in the registry) → refusal `unknown-job`; else `retryFailedJob`; map its refusal.
  - `jobs.run-now`: the id must be an effective, enabled **app-wide** schedule (`registry.effectiveSchedules(enabledModules)`
    entry with a non-organization timezone); a registered schedule that is not effective → `schedule-disabled`; an
    unregistered id, or an organization schedule → `unknown-job`. On success it calls
    `enqueueJob(systemOrigin("jobs.run-now", context.userId), schedule.job, schedule.settings)` (same payload the
    scheduler uses).
  - Every attempt that reaches `run` writes exactly one `trackAudit` row, **before** returning (refusals are returned as
    failure results, not thrown): `action: "job.retried"` / `"job.triggered"`, `entityType: "job"`,
    `entityId` = the job id / schedule id the caller sent, `channel: "WEB"`, `organizationId: context.organizationId`,
    `actorUserId: context.userId`, `serviceMode: context.serviceMode`; `newData` = `{ outcome: "succeeded", job, jobId, scheduleId? }`
    or `{ outcome: "refused", code }` and nothing else about the target.
- `module.ts`: `adminOnly: true`, `routePrefixes: ["/admin/jobs"]`, one nav item (`id: "jobs.admin"`, `href: "/admin/jobs"`,
  `labelKey: "nav"`, an existing icon name), `commands: ["jobs.retry", "jobs.run-now"]`,
  `auditActions: [{ action: "job.retried", … }, { action: "job.triggered", … }]` with keys in `i18n/{pl,en}.json`.
- `src/app/[locale]/(app)/admin/jobs/page.tsx`: `setRequestLocale`, `requireModuleAccess("jobs")`, `PageHeader`,
  `getJobsOverviewQuery()`, renders `<JobsAdminView overview={…} />`. Add the page to the jobs manifest `files`
  (`src/app/[locale]/(app)/admin/jobs/**`).
- `components/jobs-admin-view.tsx` (client) and `components/use-overview-polling.ts`:
  `OVERVIEW_POLL_VISIBLE_MS = 5000`, `OVERVIEW_POLL_HIDDEN_MS = 30000`,
  `useOverviewPolling(): void` calls `router.refresh()` on that cadence by `document.visibilityState`.
  The view renders: the "No worker is running" alert when `workers.noWorkerRunning`, the Redis-unreachable alert, counts per
  job, schedules with zone and next run (local and UTC), organization schedules, outbox stats, the failed list with a
  Retry button per row and a Run now button per enabled schedule. Buttons call the commands through `useServiceModeAction().run` (render its `dialog`) and show the result message.
- E2E infra (implementer): `e2e/env.ts` reads `REDIS_URL`, `JOBS_PREFIX` from the environment (default unchanged),
  `playwright.config.ts` starts the worker (`npm run worker:build` once, then `node .worker/worker.mjs`) as an extra
  `webServer` **only when `src/features/jobs` exists**; `.github/workflows/e2e.yml` needs nothing but the worker build
  step. The e2e spec skips itself when the module is not installed.

## Behaviors

Literals are the expected values. `A` = global admin, `M` = member without global admin, `O` = organization owner
without global admin.

### Pure units

1. `truncateFailedReason("x".repeat(2000))` → `"x".repeat(500)`; 501 chars → 500 chars; exactly 500 → unchanged;
   `"boom"` → `"boom"`; `null` → `""`; `undefined` → `""`.
2. `summarizeWorkers([], 1_000_000)` → `{ live: [], noWorkerRunning: true }`;
   `[{id:"a-1", lastBeatAt: 995_000}]` at `1_000_000` → live has `a-1`, `noWorkerRunning: false`;
   `lastBeatAt: 940_000` (exactly 60 000 ms old) → still live; `lastBeatAt: 939_999` → not live, `noWorkerRunning: true`;
   two beats, one stale → only the fresh one in `live`.
3. `retryJobInputSchema`: `{ job: "x.y", jobId: "5" }` valid; empty `job` or missing `jobId` invalid;
   `runNowInputSchema`: `{ scheduleId: "jobs.outbox-prune-daily" }` valid, `{ scheduleId: "" }` invalid.
4. `module.ts` is `adminOnly`, has `routePrefixes ["/admin/jobs"]`, commands `["jobs.retry","jobs.run-now"]`, audit
   actions `job.retried` and `job.triggered`; every `labelKey` exists in both `i18n/pl.json` and `i18n/en.json`.
5. `useOverviewPolling` with fake timers and `visibilityState = "visible"`: `router.refresh` is called once after 5 000 ms
   and twice after 10 000 ms, never after 4 999 ms; with `"hidden"`: not at 29 999 ms, once at 30 000 ms; the interval is
   cleared on unmount.

### Queue seam (integration, real Redis under a `*_test` prefix)

6. `retryFailedJob` of a failed job → `{ status: "retried" }`, the job is back in `waiting`, and its envelope
   `failedReportedAt` is `null` (it was an ISO string before).
7. `retryFailedJob` of a completed job → `{ status: "refused", code: "not-failed" }`, state unchanged;
   of an id that does not exist → `{ status: "refused", code: "not-found" }`.
8. `listFailedJobs(…, 50)` with 60 failed jobs → 50 records newest first; a record has exactly the keys
   `job, jobId, attemptsMade, finishedOn, failedReason, organizationId` (payload and stack never present, even when the
   envelope payload holds `{ "token": "secret" }`).
9. `queueCounts` of a prefix with 2 waiting and 1 failed job of one name → `{ waiting: 2, active: 0, delayed: 0, failed: 1, completed: 0 }`;
   a job name with no queue content → all zeros.
10. `readWorkerHeartbeats` over two keys `<prefix>:workers:h-1` (value `"1000"`) and `<prefix>:workers:h-2` (value
    `"abc"`) → `[{ id: "h-1", lastBeatAt: 1000 }]`; keys under another prefix are ignored.

### Outbox stats and overview (integration, real Postgres + Redis)

11. Organizations A and B each with pending outbox rows → `pendingCount` is the sum over both (platform-wide); a row
    with `dispatchedAt` set is not counted; `oldestPendingSeconds` equals the age of the oldest pending row
    (`now` fixed; e.g. created 120 s before → `120`); no pending rows → `0` and `null`.
12. A pending row with `dispatchAttempts: 10` counts in `failingDispatchCount`, `9` does not; a pending row whose job is
    not in `knownJobs` counts in `unknownJobCount`.
13. `getJobsOverviewQuery` with a failed job of organization "Acme" whose `failedReason` is 2 000 characters and whose
    payload holds a token → one failed entry `{ organizationName: "Acme", attempts: 3, failedReason: <500 chars> }`
    with no other key beyond `job, jobId, organizationName, attempts, failedAt, failedReason` and no token anywhere in
    `JSON.stringify(overview)`; counts, outbox stats, schedules (cron, timezone, `enabled`, next run in zone and UTC) and
    organization schedules (the number of organizations due in the next hour) are filled.
14. A fresh heartbeat key (value `Date.now()`) → `workers.noWorkerRunning: false`; no key, or a value 61 s old →
    `true`.
15. Redis unreachable → the promise resolves with `redis: "unreachable"` and the Postgres outbox stats still filled.
16. Called without a session or as `M`/`O` → throws before any Redis or Prisma access (the guard is `requireModuleAccess`).

### Commands (unit with mocks for I/O only: `trackAudit`, `enqueueJob`, `admin-queue`, session) and integration

17. `jobs.retry` of a failed job as `A` (active organization `org-1`) → `{ success: true }`; exactly one audit row
    `{ action: "job.retried", entityType: "job", entityId: "<jobId>", actorUserId: "<A>", organizationId: "org-1",
    channel: "WEB", newData: { outcome: "succeeded", job: "<job>", jobId: "<jobId>" } }`; `retryFailedJob` called once.
18. `jobs.retry` of a job that is not failed (belonging to organization `org-2`) as `A` in `org-1` → `{ success: false }`
    and exactly one row in **`org-1`** with `newData: { outcome: "refused", code: "not-failed" }`; the row contains no
    organization id, name or payload of `org-2`; no row in `org-2`. Same for `not-found` and for an unregistered job
    name (`unknown-job`).
19. `jobs.run-now` of an enabled app-wide schedule as `A` → `{ success: true }`, `enqueueJob` called once with origin
    `{ organizationId: null, actorUserId: "<A>", serviceMode: false, reason: "jobs.run-now" }`, the schedule's job name and
    its settings; exactly one row `{ action: "job.triggered", entityId: "<scheduleId>", channel: "WEB",
    newData: { outcome: "succeeded", job, jobId: "<outboxId>", scheduleId } }` in the admin's active organization.
    (Integration: the outbox row's envelope has `actorUserId` = the admin.)
20. `jobs.run-now` of a registered but disabled schedule → `{ success: false }`, `enqueueJob` not called, one row
    `{ outcome: "refused", code: "schedule-disabled" }`; of an unknown id or an organization schedule → code `unknown-job`.
21. `M` or `O` calling either command → `{ success: false }` with the denied message, **no** audit row, `enqueueJob` and
    `retryFailedJob` not called, and exactly one `warn` log `{ userId: "<M>" }` (from `run-command.ts`, covered in
    `run-command.test.ts`); an unauthenticated caller → no row, no log with a user id.
22. Invalid input (`{}`) → `{ success: false }` with the invalid-input message, no row.
23. A superadmin in service mode calling either command **with** the confirmation `{ serviceModeConfirmed: true, organizationId }`
    → success and the row has `serviceMode: true`. `runCommand` (core) confirms service mode for every access type, so the
    UI calls the commands through `useServiceModeAction().run` (the dialog shows only in service mode); this deviates from
    spec §9.2 ("no dialog") and is flagged in the PR.
24. Isolation (integration): rows from 17–20 exist only in the admin's active organization; the other organization's
    audit log is unchanged.

### Page and component

25. The page calls `requireModuleAccess("jobs")` before the overview query; when it rejects (404 for `M`/`O`) the query
    and `JobsAdminView` are never reached.
26. `JobsAdminView` with `workers.noWorkerRunning: true` shows "No worker is running: jobs are queued but nothing processes
    them" (en) and with `false` does not; with `redis: "unreachable"` it shows the Redis alert; a failed job row shows
    the organization name, attempts and the (already truncated) reason and has a Retry button; clicking it calls
    `retryJobCommand({ job, jobId })` once and shows the returned message; a disabled schedule has no Run now button,
    an enabled one calls `runNowCommand({ scheduleId })`.
27. Next config: `next.config.ts` exports `serverExternalPackages` equal to `["bullmq", "ioredis"]`.

### E2E (needs the worker; local run only on the `jobs-t16` Compose project)

28. `core-auth` project, with the jobs module installed: the admin opens `/admin/jobs`, sees no "No worker is running"
    alert while the worker runs, clicks Run now on `uploads.orphans-daily` when that schedule exists (otherwise on
    `jobs.outbox-prune-daily`) and the completed count of that job rises to at least 1 within 30 s; the audit log
    shows a `job.triggered` row. The spec skips when `src/features/jobs` does not exist.

## Mutations to kill

- `adminOnly` dropped from `module.ts` (or `access: "global-admin"` changed to `"member"`/`"module"`).
- the payload, stack or any envelope field other than the listed ones included in a failed-job entry.
- `failedReason` truncation removed, off by one (499/501), or applied to the wrong field.
- a refusal not audited (row written only on success); a row written for a non-admin attempt.
- the audit row filed in the target job's organization instead of the admin's active one; target details in a refusal row.
- the actor missing from the run-now envelope/origin (`actorUserId` null).
- `failedReportedAt` not cleared on retry.
- heartbeat staleness check inverted or its boundary moved (`<` vs `<=`); `noWorkerRunning` computed from the wrong list.
- outbox: `dispatchedAt` filter dropped, `>= 10` changed to `> 10`, `knownJobs` check dropped, `organizationId`-based
  scoping added (it must be platform-wide).
- the 50-job limit or the newest-first order removed.
- poll cadence constants swapped or the hidden-tab branch removed.
- the `warn` log for a denied global-admin command removed or logging the wrong id.
- run-now of a disabled schedule enqueues anyway.

## Gates

`npm run verify`, `npm run test:integration` (every new query/command has an isolation test), strict mutation run on
all changed source files (`--concurrency 4`) and `npm run test:mutation:gate`, `gato-code-review`, then the e2e run with
the worker on `docker compose -p jobs-t16` (consent given 2026-12-04 for the isolated setup). Propose
`src/features/jobs/services/commands/*.ts` and `src/features/jobs/runtime/admin-queue.ts` for `mutation-gate.json`
only if the human asks.

## Decisions to flag in the PR

- `jobs.run-now` supports app-wide schedules only; organization schedules are refused with `unknown-job` (spec lists no
  other code).
- Heartbeat value is the epoch-ms string `worker/heartbeat.ts` already writes (the spec's "version, start time, jobs
  consumed" is not stored today); the page shows the id and the last beat.
- The denial `warn` is added to `run-command.ts` (core) because the guard throws before the module command runs.
