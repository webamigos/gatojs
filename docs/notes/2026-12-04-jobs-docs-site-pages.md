# Jobs: pages for docs.gatojs.com

Date: 2026-12-04. Input for the coordinator, who writes or updates the pages in the `gatojs-docs` repository. The jobs
module page exists (task 10) and so does the organization timezone page (task 11); this lists what changed since, and
the source file to write each item from. Repository docs: `docs/19-jobs-module.md` (operations) and
`docs/19b-jobs-module-usage.md` (writing jobs); the pages can split or merge them.

## Jobs module page (update)

- **Worker image per platform.** Compose service, Helm `worker.*` values, Railway second service, published
  `<repo>-worker` image. Source: `docs/19-jobs-module.md` ("The worker image"), `docker/jobs.selfhost.compose.yml`,
  `deploy/helm/gatojs/values.yaml`, `deploy/helm/gatojs/README.md`, `docs/self-hosting.md` ("Jobs worker (`jobs`)",
  "Published images"), `.github/workflows/docker-publish.yml` (jobs `detect-worker`, `build-worker`, `merge-worker`).
- **Environment table.** All `JOBS_*` variables and `REDIS_*` with their defaults (`JOBS_CONCURRENCY` 5,
  `JOBS_SHUTDOWN_TIMEOUT_MS` 25000, `JOBS_WORKER_PORT` 3100, `JOBS_DB_POOL_MAX` 5, `JOBS_MAX_ENVELOPE_BYTES` 65536,
  `JOBS_DASHBOARD_READ_ONLY` true, `JOBS_PREFIX` = project slug). Source: `src/features/jobs/env.ts`.
- **Redis requirements.** `noeviction`, AOF, password, `rediss://`, connection and Postgres pool sizing, one prefix per
  app. Source: `docs/19-jobs-module.md` ("Redis"), `src/features/jobs/runtime/redis-health.ts`.
- **In-app `/admin/jobs` page.** Worker presence (heartbeat key and the 60 second rule), queue counts, schedules with
  "Run now", outbox health, last 50 failed jobs with "Retry", 5 s / 30 s polling, audited `jobs.retry` and
  `jobs.run-now` (rows `job.retried`, `job.triggered`, refusal codes). Source: `src/features/jobs/components/`,
  `src/features/jobs/services/`, `src/features/jobs/worker/heartbeat.ts`, `src/features/jobs/i18n/en.json`.
- **Worker dashboard.** bull-board at `/admin/queues`, Basic Auth with the lockout (10 failures a minute, then 429),
  read-only by default, `/health` returns only `ok` or `unhealthy`, and the exposure rules (never published, never an
  Ingress, no Railway domain). Source: `src/features/jobs/worker/dashboard/`, `src/features/jobs/worker/http.ts`.
- **Operations.** No worker, Redis down, stuck outbox (unknown job, failing dispatch), a schedule that does not fire,
  draining and the grace periods, `npm run jobs:purge`. Source: `docs/19-jobs-module.md` ("Operations"),
  `docs/lessons/docker-stop-kills-an-in-flight-job-after-ten-seconds.md`, `src/features/jobs/worker/purge.ts`.
- **`gato doctor --jobs`.** What it checks and its lines. Source: `packages/gato-cli/src/doctor/jobs.ts` and
  `packages/gato-cli/src/commands/doctor.ts` (task 18b; the docs in this repository were written from the 18b branch
  `feat/jobs-operations-b`, so check the final messages after it merges).
- **Built-in jobs and schedules.** `jobs.outbox-prune` / `jobs.outbox-prune-daily` (04:15, on),
  `jobs.purge-organization`, `jobs.organization-schedules-tick`; `audit-logs.prune-daily` (off by default),
  `uploads.orphans-daily` (on). Source: `src/features/jobs/jobs.ts`, `src/features/audit-logs/jobs.ts`,
  `src/features/uploads/jobs.ts`.

## Writing jobs (new page or section under Guides)

- Declaring jobs and schedules, `ctx`, retries, `JobFailure`, `enqueueJob` with `tx`, `jobKey`, `coalesceKey` and why not
  with `delayMs`, queued subscribers, `jobs.failed` (at least once), idempotency, no ordering, trace propagation,
  payload migration, organization-time schedules and DST. Source: `docs/19b-jobs-module-usage.md`,
  `src/shared/lib/jobs/define-jobs.ts`, `src/shared/lib/jobs/enqueue.ts`.
- Testing with `createMemoryJobRuntime` and `createTestJobContext`. Source: `src/shared/lib/jobs/testing.ts`,
  `docs/08-testy.md` is not updated yet.
- What may not run in a job, and the Next-free rule with the bundle check's error and the fix. Source:
  `docs/19b-jobs-module-usage.md` ("The Next-free rule"), `src/features/jobs/worker/bundle-check.ts`,
  `scripts/lib/architecture/worker-graph.ts`. Also add the rule to the page on subscribers, audit sinks and command
  hooks (extension points guide): "they also run in the worker".

## Organization timezone page (update)

- Link to the jobs page for organization-time schedules (`timezone: "organization"`), the top-level `timezone` in
  `gato.config.ts` and the rule that schedules never use the container's `TZ`. Source: `docs/19b-jobs-module-usage.md`
  ("Schedules in the organization's time"), `src/shared/lib/timezone/timezone.ts`, ADR-76.

## Configuration page (`gato.config.ts`)

- Top-level `timezone` and `modules.<module>.schedules.<id>` (`enabled`, `cron`, `timezone`, `settings`, `null`).
  Source: `src/shared/lib/modules/gato-config.ts`, ADR-60 amendment.

## Deployment pages

- Self-hosting and Kubernetes: Redis with a password in the Compose stack, the `worker` service, the Helm `worker`
  values and the shutdown grace periods (Compose 30 s, Helm 35 s). Source: `docs/self-hosting.md`,
  `deploy/helm/gatojs/README.md`.
- Railway: the second service, `${{Redis.REDIS_URL}}`, `s3` storage for the worker, no public domain. Source:
  `docs/self-hosting.md` ("Jobs worker (`jobs`)").
- Egress: the worker calls only Redis and the database (ADR-66 amendment).

## Events and extension points pages

- `jobs.failed` (organization jobs only, at least once, 500 character reason), `organizations.deleted`, queued
  subscribers (`queued: { job, payload, jobKey? }`). Source: `src/features/jobs/events.ts`,
  `src/shared/lib/events/define-events.ts`, `EXTENSION_POINTS.md` (generated: sections "Jobs" and "Schedules").
- The catalog is missing entries for the `audit-logs` and `uploads` jobs and schedules, and for
  `jobs.organization-schedules-tick`: see the report of task 19 before copying the catalog into a page.

## ADRs

- Link ADR-73 (worker image and the Next-free registry), ADR-74 (transactional outbox), ADR-75 (organization job scope),
  ADR-76 (organization timezone); amendments to ADR-60, ADR-61, ADR-66. Source: `docs/adrs/`.

## Agent pages

- Task Router rows for jobs and for dates and timezone; the `gato-extend` skill now lists jobs, schedules, queued
  subscribers and the Next-free rule. Source: `AGENTS.md`, `.agents/skills/gato-extend/SKILL.md`.
