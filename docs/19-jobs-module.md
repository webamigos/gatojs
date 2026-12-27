# The `jobs` module: background jobs, schedules and the worker

After reading this you will know:

- what `jobs` adds to a project and what it needs (Redis, a second process, a second image);
- how to run the worker on Compose, Kubernetes (Helm) and Railway;
- what Redis must be configured to do, and how to size connections;
- what the in-app `/admin/jobs` page shows and which of its actions are audited;
- how to open the worker dashboard (bull-board) and why it is never published;
- what `gato doctor --jobs` checks;
- what to do when jobs do not run: no worker, a stuck outbox, a schedule that does not fire, draining before a deploy.

Writing jobs, schedules and queued subscribers is in [`19b-jobs-module-usage.md`](19b-jobs-module-usage.md).

Verified against the code: branch `docs/jobs-module` on `main` 0.71.0, 2026-12-04. Not run against a live cluster or a
Railway project.

Sources:

- `gato/modules/jobs.json`
- `src/features/jobs/` (`module.ts`, `env.ts`, `jobs.ts`, `events.ts`, `subscribers.ts`, `job-runtime.ts`, `outbox/`, `runtime/`,
  `worker/`, `components/`, `services/`) with tests in `__tests__/`
- `src/shared/lib/jobs/` (the core seam, no BullMQ), `src/shared/lib/tenant-scope/`, `src/shared/lib/timezone/`
- `prisma/schema/jobs.prisma`, `docker/worker.Dockerfile`, `docker/jobs.compose.yml`, `docker/jobs.selfhost.compose.yml`,
  `deploy/helm/gatojs/` (`values.yaml`, `README.md`)
- Spec `docs/specs/2026-11-28-jobs-module.md`
- [ADR-73](adrs/73-background-jobs-run-in-a-separate-worker-image-that-loads-modules-through-a-next-free-registry.md),
  [ADR-74](adrs/74-jobs-are-enqueued-through-a-transactional-outbox-relayed-by-the-worker.md),
  [ADR-75](adrs/75-an-organization-jobs-queries-are-held-to-its-organization-by-the-tenant-scope-guard.md),
  [ADR-76](adrs/76-organizations-have-a-timezone-schedules-and-dates-never-use-the-servers.md),
  [ADR-66](adrs/66-the-app-calls-only-configured-endpoints-and-the-build-fetches-only-packages.md) (amendment: jobs)

## What it is

| Part                                                      | Where                                                                                                                   |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Job and schedule declarations, enqueueing, memory runtime | the core seam `src/shared/lib/jobs/` (works without the module; `enqueueJob` then throws `JobsUnavailableError`)        |
| Outbox table `job_outbox`, the relay, BullMQ consumers    | `prisma/schema/jobs.prisma`, `src/features/jobs/outbox/`, `src/features/jobs/runtime/`                                  |
| The worker process and its image                          | `src/features/jobs/worker/main.ts`, `docker/worker.Dockerfile`                                                          |
| The in-app admin page                                     | `/admin/jobs`, `src/app/[locale]/(app)/admin/jobs/`                                                                     |
| The worker dashboard                                      | bull-board at `/admin/queues` on the worker port                                                                        |
| Built-in jobs                                             | `jobs.outbox-prune` (schedule `jobs.outbox-prune-daily`), `jobs.purge-organization`, `jobs.organization-schedules-tick` |
| Event                                                     | `jobs.failed`                                                                                                           |

How it works in one paragraph: `enqueueJob` writes a row to the Postgres outbox, in the caller's transaction when it is
given `tx`. The worker relays committed rows to BullMQ (Redis) and runs the handlers, with retries. Schedules are
BullMQ job schedulers reconciled on every worker start; schedules in an organization's timezone run through a
minute tick that claims one slot per organization. The web app never talks to Redis except to read counts for the
admin page. The `audit-logs` module ships retention as a job and schedule, `uploads` ships orphan cleanup the same way.

Without the module nothing breaks: the seam stays in the core, a module's declared schedules do not run, and
`gato doctor --jobs` warns once per module that declares schedules.

## The worker image

The worker is a separate image built from `docker/worker.Dockerfile`: a bundled Node 22 process, no Next.js, no
`.next`. It listens on `JOBS_WORKER_PORT` (default `3100`) and serves `GET /health` (`200 ok`, or `503 unhealthy` after a
shutdown signal) and the optional dashboard. When the port is taken it ends with exit code 1 and one line that names the port. It needs the same database and module variables as the web app, plus
`REDIS_URL` and the `JOBS_*` settings below.

The publish workflow builds and pushes a second image, `ghcr.io/<owner>/<repo>-worker`, next to the app image whenever
`docker/worker.Dockerfile` exists ([Published images](self-hosting.md#published-images)).

| Platform             | How the worker runs                                                                                                                                                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Development          | `docker compose up -d redis` (`docker/jobs.compose.yml`, port `${REDIS_PORT:-6379}`), then `npm run worker:dev` (esbuild watch) next to `npm run dev`                                                                                                               |
| Compose, self-hosted | the `worker` service of `docker-compose.selfhost.yml` (from `docker/jobs.selfhost.compose.yml`): built from `docker/worker.Dockerfile` or pulled from `WORKER_IMAGE`; Redis with a password; `stop_grace_period: 30s`; healthcheck on `/health`; no published ports |
| Kubernetes (Helm)    | `worker.enabled=true` in the chart: a second Deployment `<fullname>-worker`; values in [`deploy/helm/gatojs/README.md`](../deploy/helm/gatojs/README.md) (install steps: [Kubernetes (Helm)](self-hosting.md#kubernetes-helm))                                      |
| Railway              | a second service from the same repository with the Dockerfile path `docker/worker.Dockerfile`: [Jobs worker](self-hosting.md#jobs-worker-jobs)                                                                                                                      |

Notes that apply everywhere:

- **Redis.** The chart does not run Redis; give the worker and the web app an external `REDIS_URL` (and
  `REDIS_PASSWORD`). Compose and Railway bring their own Redis.
- **Storage.** The worker mounts no volume on Helm and Railway. With the `uploads` module (it uses `storage`) and `STORAGE_PROVIDER=s3` it
  needs the same `S3_*` variables as the web app, because the orphan cleanup runs in it; a local volume cannot be
  shared, so use `s3` there. The Compose worker shares the `uploads` volume.
- **Grace period.** The worker drains on `SIGTERM`: it finishes the jobs in flight for up to `JOBS_SHUTDOWN_TIMEOUT_MS`
  (25 s) and then aborts them. Keep the platform's grace period above it: Compose `stop_grace_period: 30s`, Helm
  `worker.terminationGracePeriodSeconds: 35` (the default `docker stop` waits only 10 s and leaves the job locked until
  it stalls: lesson `docker-stop-kills-an-in-flight-job-after-ten-seconds`).
- **Replicas.** Any number of worker replicas is safe: the relay claims rows with `FOR UPDATE SKIP LOCKED`, BullMQ
  distributes jobs, and `globalConcurrency` limits a job across all replicas.
- **Egress.** The worker calls only the database and the Redis you configured and fetches nothing on start
  ([ADR-66](adrs/66-the-app-calls-only-configured-endpoints-and-the-build-fetches-only-packages.md), amendment). A job
  that needs another endpoint gets it through a documented variable.
- **Helm values.** `worker.enabled` (off), `worker.replicaCount` (1), `worker.port` (3100),
  `worker.terminationGracePeriodSeconds` (35), `worker.image.repository` (empty: `<image.repository>-worker`),
  `worker.image.tag` (empty: `image.tag`, then `appVersion`), `worker.resources` (requests 100m CPU and 256Mi, limit
  512Mi), `worker.dashboard.enabled` (off: only creates a ClusterIP Service).

## Environment variables

Defaults and rules are those of `src/features/jobs/env.ts`; the module stops the process at startup on an invalid value
(`REDIS_URL` is required while the module is enabled).

| Variable                   | Default          | Meaning                                                                                                                                         |
| -------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `REDIS_URL`                | none (required)  | `redis://` or `rediss://` URL. In development `redis://localhost:6379`, in the self-hosted stack `redis://redis:6379`.                          |
| `REDIS_PASSWORD`           | empty            | Redis password when it is not in the URL. Setting it while the URL has a password is an error.                                                  |
| `JOBS_CONCURRENCY`         | `5`              | Jobs one worker process runs at a time per job (a job's own `concurrency` overrides it).                                                        |
| `JOBS_PREFIX`              | the project slug | Key prefix in Redis (`[a-z0-9_-]+`); keeps apps that share one Redis apart. Heartbeats live under `<prefix>:workers:`.                          |
| `JOBS_SHUTDOWN_TIMEOUT_MS` | `25000`          | How long the worker waits for jobs in flight on shutdown before aborting them. Keep it under the platform's grace period.                       |
| `JOBS_WORKER_PORT`         | `3100`           | Port of `/health` and the dashboard.                                                                                                            |
| `JOBS_DB_POOL_MAX`         | `20`             | The worker's Prisma pool. At boot the worker clamps job concurrency to this budget and warns when it cut a number you chose.                    |
| `JOBS_MAX_ENVELOPE_BYTES`  | `65536`          | Largest job envelope (UTF-8 bytes of its JSON); a bigger one fails the enqueue with a `JobPayloadError`. Put big input in a table or `uploads`. |
| `JOBS_DASHBOARD_USER`      | empty            | Dashboard Basic Auth user. Set together with the password or not at all.                                                                        |
| `JOBS_DASHBOARD_PASSWORD`  | empty            | Dashboard password, at least 16 characters. Both empty: no dashboard.                                                                           |
| `JOBS_DASHBOARD_READ_ONLY` | `true`           | Anything but the literal `false` keeps the dashboard read-only (no retry, promote, clean or remove).                                            |

## Redis

- **`maxmemory-policy noeviction`.** BullMQ keeps jobs, locks and schedulers in Redis; an evicting Redis silently drops
  them. At boot the worker reads the policy and refuses to start on anything but `noeviction`
  (`redis maxmemory-policy is <policy>, expected noeviction`). When the server forbids `CONFIG GET` (some managed
  Redis), the worker only warns: `redis maxmemory-policy could not be read; make sure it is noeviction`. Check the
  setting in your provider yourself.
- **Persistence.** Use AOF (`--appendonly yes`): the shipped Compose files do. Without persistence a Redis restart loses
  the queued jobs that were already relayed. Jobs still in the outbox are safe in Postgres and are relayed again.
- **Password.** Required in the self-hosted stack (`REDIS_PASSWORD`, `--requirepass`); `rediss://` is supported for TLS.
  The self-hosted Compose file does not publish Redis' port; the development file does (`${REDIS_PORT:-6379}`).
- **Connections.** Each job queue has its own blocking consumer connection, and the relay, the heartbeat, the sweeps and
  the dashboard add a few more; the web app opens short-lived ones for the admin page. Estimate "number of jobs plus a
  handful" per worker replica and leave headroom under Redis' `maxclients`.
- **Postgres connections.** The worker uses a pool of `JOBS_DB_POOL_MAX` plus one `LISTEN` connection outside the pool.
  The concurrency budget is the pool minus 2 reserved connections: the default `20` gives a budget of 18. The built-in
  `audit-logs`, `jobs`, `uploads` and `webhooks` modules have 14 queues that need at least 15 connections
  (`webhooks.deliver` counts as 2), which leaves room for 3 jobs of your project. Raise the variable by one for every
  job after that; with more queues than budget the worker logs `JOBS_DB_POOL_MAX is too small`.
  The plan is always in the log at `info`. The warning names the jobs that got less than their own `concurrency`, or less
  than a `JOBS_CONCURRENCY` above 5; a cut of the default alone is not a warning.
  A job that declares `dbConnections` (`webhooks.deliver`: 20 slots, 2 connections) keeps its `concurrency` and counts
  only its declared connections, so in the logged plan the totals are connections and `jobs` lists slots.
  With `webhooks`, set `JOBS_DB_POOL_MAX` above 20: a burst of deliveries of one organization can hold a connection in
  each of the 20 slots for a moment, and at 20 a transaction of another job can then fail with `P2028`.
  Both pools count against the database's connection limit: keep web replicas × `DATABASE_POOL_MAX` (default `10`) +
  worker replicas × (`JOBS_DB_POOL_MAX` + 1) below `max_connections` minus a reserve for migrations, backups and
  `psql`. At the defaults a web replica opens up to 10 connections and a worker replica up to 21, so one of each needs
  31, and a rolling deploy that runs old and new replicas side by side needs up to 62. Postgres allows 100 by default;
  a small managed database often allows fewer. There, lower `DATABASE_POOL_MAX`, or remove the modules with
  jobs that you do not use and lower `JOBS_DB_POOL_MAX` by the number of their queues.
- **Shared instance.** Give every app on one Redis its own `JOBS_PREFIX`.

## The admin page `/admin/jobs`

For global `admin` and `superadmin` only (`adminOnly`, `requireModuleAccess("jobs")`), in the sidebar as "Jobs". It reads
counts and heartbeats from Redis and the outbox from Postgres, and re-reads them every 5 seconds while the tab is
visible and every 30 seconds in a hidden tab.

- **Workers.** One line per live worker, from the heartbeat key `<JOBS_PREFIX>:workers:<host>-<pid>` that every worker
  refreshes every 10 seconds (30 second TTL; value: the time of the last beat). When no heartbeat is younger than 60
  seconds the page shows "No worker is running: jobs are queued but nothing processes them". This is the silent failure
  mode of a separate worker service. When Redis cannot be reached the page shows "Redis is unreachable: queue counts, failed jobs and workers are unavailable" instead of the no-worker warning.
- **Queues.** Waiting, active, delayed, failed and completed counts per job.
- **Schedules.** Each app-wide schedule with its cron, timezone, enabled state and the next run in its zone and in UTC, and
  a "Run now" button. Organization schedules show how many organizations are due in the next hour, and a
  "Run now for Acme" button that runs the schedule once, only for the organization that is active in the admin's session.
- **Outbox.** Pending rows, the age of the oldest pending row, rows with 10 or more failed dispatches (terminal: the relay
  gave up) and rows for jobs no running worker knows.
- **Failed jobs.** The last 50 failed jobs with the job name, organization, attempts, time and the failure reason cut to
  500 characters, and a "Retry" button. No payloads and no stack traces.

The buttons are two commands, `jobs.retry` and `jobs.run-now`. They are `global-admin` commands. In service mode both ask
for the confirmation first. **Every attempt that reaches the command is audited** with one row,
`job.retried` or `job.triggered` (channel `WEB`, the admin as user, in the admin's active organization):

- success: `{ outcome: "succeeded", job, jobId, scheduleId? }`;
- refusal: `{ outcome: "refused", code }` with `code` one of `not-found`, `not-failed`, `schedule-disabled`,
  `organization-switched` or `unknown-job`, shown to the admin as a failure message (for example "The job is no longer failed").
- `jobs.run-now` enqueues the schedule's job with the admin as actor, so rows the job writes are attributed to them.
  An organization schedule runs for the active organization only, never for all of them. The page also sends the
  organization that the button names (`shownOrganizationId`); when another organization is active by then (an old tab),
  the command refuses with `organization-switched` and enqueues nothing. Without that field the input is invalid:
  nothing is enqueued and nothing is audited. The manual run does not replace the planned one.
- `jobs.retry` re-runs the failed job's original envelope and clears its failure report, so a job that fails again is
  reported again through `jobs.failed`.
- A non-admin is stopped by the command's access guard before it runs; that is logged at `warn`, not audited.

## The worker dashboard

bull-board, on the worker, at `/admin/queues` on `JOBS_WORKER_PORT`. It lists every queue the worker consumes: payloads,
attempts, stack traces. It complements `/admin/jobs` for operators who need to inspect one job.

- **Off unless configured.** It exists only when both `JOBS_DASHBOARD_USER` and `JOBS_DASHBOARD_PASSWORD` are set; one
  without the other stops the worker at startup. The password has at least 16 characters.
- **Basic Auth.** User and password are each compared in constant time over SHA-256 digests. A wrong or missing
  credential gets `401` with `WWW-Authenticate: Basic realm="jobs"`. After 10 failed attempts within a minute from one
  client address the worker answers `429` with `Retry-After` until the window passes (counted in memory, per replica).
- **Read-only by default.** `JOBS_DASHBOARD_READ_ONLY=true` hides retry, promote, clean and remove. Set it to `false`
  only for a session you need and set it back.
- **`/health` is separate**, always on and unauthenticated; it returns only `ok` or `unhealthy`: no queue names, no
  payloads.

**Exposure rules.** The dashboard shows payloads (identifiers, by rule) and stack traces, so it is for operators only:

- the GatoJS Compose files never publish the worker port;
- the Helm chart never renders an Ingress for the worker: `worker.dashboard.enabled` only creates a ClusterIP Service
  (reach it with `kubectl port-forward`);
- a Railway worker service gets no public domain: use `railway connect` or the private network;
- anywhere else, an SSH tunnel to `127.0.0.1:3100` or a VPN.

Never put the worker behind a public ingress, even with the Basic Auth on: the guard is a second line, not an
access-control system.

## `gato doctor --jobs`

Run from the project directory (it reads `.gato/state.json`, and `REDIS_URL`, `REDIS_PASSWORD` and `JOBS_PREFIX` from the
environment, or from `.env` when they are empty there; the `REDIS_PASSWORD` of `.env` is used only when the address in
use is the `REDIS_URL` of `.env`). It connects to Redis once, with a 3 second timeout, using
`ioredis` from the project, and prints one line per finding:

| Situation                                                       | Line                                                                                                             |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| a module declares schedules but `jobs` is not installed         | `jobs: <file> declares schedules, but the jobs module is not installed (add it with npx gato add jobs)`          |
| `jobs` installed, `REDIS_URL` empty                             | `jobs: REDIS_URL is not set, skipped the worker check`                                                           |
| Redis cannot be reached                                         | `jobs: cannot reach Redis at <url without credentials>: <reason>`                                                |
| no heartbeat younger than 60 seconds under `<prefix>:workers:*` | `jobs: no worker is running (no heartbeat under <prefix>:workers:*): jobs are queued but nothing processes them` |
| at least one live worker                                        | `jobs: <n> worker(s) running`                                                                                    |
| neither the module nor schedules                                | `jobs: nothing to check`                                                                                         |

It is a warning tool, not a gate; `npm run verify` runs `gato doctor --files`, not `--jobs`.

## Operations

**Nothing runs: "No worker is running".** The worker is down, cannot reach Redis, or uses a different `JOBS_PREFIX` from
the web app. Check the worker's logs and `GET /health` on its port, `REDIS_URL` and `REDIS_PASSWORD` on both services,
and that the prefix is the same. Jobs enqueued meanwhile are safe in the outbox and run when a worker is back.

**Redis is down.** Enqueueing keeps working (the outbox is Postgres); the relay retries and `/admin/jobs` shows the
outbox growing. After Redis returns, the jobs take turns, each with its oldest rows first. Jobs already in Redis survive
only with AOF.

**A stuck outbox.** On `/admin/jobs`, "Pending" grows and "Oldest pending" keeps climbing while workers are live:

- "Unknown job" rows: no running worker has that job in its registry (a rolling deploy in progress, or a module that is
  disabled in the worker). They stay pending, lose nothing, and are relayed once a worker that knows the job runs.
- "Failing dispatch" rows (10 or more failures): the relay gave up. Read `last_error` in `job_outbox`
  (`SELECT id, job, last_error FROM job_outbox WHERE dispatched_at IS NULL AND dispatch_attempts >= 10`). Envelope
  errors (a version, organization or scope mismatch) can never succeed: fix the producer. Redis errors: fix Redis, then
  reset the rows (`UPDATE job_outbox SET dispatch_attempts = 0, available_at = now() WHERE dispatched_at IS NULL AND dispatch_attempts >= 10`).
- No relay running at all means no worker is running.

Pending rows are never deleted automatically; dispatched rows older than 7 days are, by `jobs.outbox-prune`.

**A schedule does not fire.** Walk the list:

1. `/admin/jobs` "Schedules": is it enabled? Next run in the zone you expect? A schedule starts enabled only when it
   declares `enabledByDefault: true` (`jobs.outbox-prune-daily` and `uploads.orphans-daily` do, `audit-logs.prune-daily`
   does not). Enable one in `src/gato.config.ts`
   under `modules.<module>.schedules.<id>` (`enabled: true`) and restart the worker (schedules are reconciled at start).
2. A worker must be running; with none, a schedule's job waits in Redis (missed slots are not back-filled for
   app-wide schedulers, BullMQ fires the next one).
3. The cron has five fields (`minute hour day month weekday`); a six-field cron means seconds-first in BullMQ and is
   rejected by the registry check at boot.
4. The timezone: `timezone` of the schedule, else `timezone` in `src/gato.config.ts`, else UTC; never the container's
   `TZ`. A schedule with `timezone: "organization"` fires per organization, at its local time, through the minute tick
   (`jobs.organization-schedules-tick`); it only starts after it was enabled, looks back at most 2 hours, and skips a
   slot that falls into a skipped DST hour.
   In the handler, `ctx.timezone` is the organization's timezone, else the app default (`timezone` in
   `src/gato.config.ts`), else UTC; in a system job it is the zone of the schedule that started it, else the app default,
   else UTC. "Run now" in `/admin/jobs` carries no schedule, so a system job started there gets the app default; an
   organization job started there gets the timezone of its organization.
5. A schedule removed from the config or disabled is removed from Redis when the worker starts; a restart cannot revive it.

**Draining before a deploy.** There is no pause switch. Send `SIGTERM` (every platform does on deploy): `/health`
answers 503, the relay finishes its claim, jobs in flight finish for up to `JOBS_SHUTDOWN_TIMEOUT_MS`, then are
aborted and released; a forced close leaves them locked until the lock expires, and they run once more after that
(`maxStalledCount: 1`). To drain a long job before maintenance, stop the web writers first, wait until the active
count on `/admin/jobs` is 0, then stop the worker. Jobs enqueued during the stop wait in the outbox and in Redis.

**Changing a job's payload.** An envelope written by an older release that no longer matches fails unrecoverably
(`payload does not match <job> v1`) and is never retried. Accept both shapes for a release, or drain first
([usage guide](19b-jobs-module-usage.md#changing-a-payload)).

**Starting over in development.** `npm run jobs:purge -- --yes` deletes every Redis key under `JOBS_PREFIX`; it refuses
to run with `NODE_ENV=production` without `--force`. It does not touch the outbox.

**A deleted organization.** Its outbox rows cascade; the `jobs.purge-organization` job removes its waiting, delayed and
prioritized jobs from Redis. An active job finishes, or on its next start finds the organization gone and is skipped
quietly (no retry, no `jobs.failed`).

## Tests

`npm run test:all` covers the core seam and the module with no Redis (memory runtime, fake clients); in a project `npm test`
leaves these tests out while the GatoJS code is unchanged. `npm run test:integration:all`
runs the outbox, relay, consumer, schedules, heartbeat and admin queries against real Postgres and Redis.
`INTEGRATION_REDIS_URL` turns on the tests that need Redis; without it they are skipped. The e2e
suite starts the worker next to the app servers. `npm run verify:modules` (part of `npm run verify`) builds the worker
bundle, runs the Next-free metafile check and starts the bundle with `--check`.
