# Jobs first-run polish

Findings from generating a project with the published `create-gato-app@0.4.2` (modules `jobs,audit-logs,uploads`) and
running it end to end. Strict mode (ADR-81). All text in code and tests is English; the generated project's `README.md`
is Polish and stays Polish. Branch `fix/jobs-first-run`.

**Versions:** `jobs` 0.8.1 → 0.8.2 (patch: default, script, error text, compose) and `core` 0.58.0 → 0.58.1 (patch:
`README.md`). Bump like commit 347b18f9 (`gato/modules/*.json`, `kit/modules/*.json`, `.gato/state.json`), then
`npm run gato -- state sync && npm run gato -- generate`; update version literals in locked tests afterwards.

## Changes

1. **Default worker DB pool.** `JOBS_DB_POOL_MAX` defaults to `10` instead of `5`: with `RESERVED_POOL_CONNECTIONS = 2`
   the default budget is 8, enough for the 7 queues of the three built-in jobs modules (`audit-logs`, `jobs`, `uploads`);
   a pool of 5 gave a budget of 3 and the worker logged `[ERROR] JOBS_DB_POOL_MAX is too small` on a fresh project. The
   default lives in `src/features/jobs/env.ts` (`positiveInteger(...)`), `src/features/jobs/worker/pool-env.ts`
   (`DEFAULT_WORKER_POOL_MAX`), the manifest env example in `gato/modules/jobs.json`, `.env.example`,
   `.env.selfhost.example` and the docs (`docs/19-jobs-module.md` table and prose). Concurrency clamping stays a `warn`.
2. **`worker:start` loads `.env`.** The script becomes `node --env-file-if-exists=.env .worker/worker.mjs` in
   `gato/modules/jobs.json` and the root `package.json` (like `worker:check`); the production Docker image keeps its own
   command and is unchanged.
3. **Readable worker startup errors.** New `src/features/jobs/worker/startup-error.ts` exporting
   `describeStartupError(error: unknown): string` used by the `.catch` of `main.ts`: a `ZodError` becomes
   `Invalid environment variables (<n>):` followed by one line `- <path>: <message>` per issue (path segments joined with
   `.`, an empty path shown as `(env)`); any other `Error` gives its `message`; anything else `String(value)`.
4. **Self-host compose.** In `docker/jobs.selfhost.compose.yml` and the generated region of `docker-compose.selfhost.yml`
   (regenerate with `npm run gato -- generate`, never by hand): the worker image default is
   `${WORKER_IMAGE:-wa-app-worker:local}` (the `wa-app` placeholder is replaced by the project slug at assembly, so it
   becomes `<slug>-worker:local` like the app image `wa-app:local`), and the healthcheck probes
   `http://127.0.0.1:$${JOBS_WORKER_PORT:-3100}/health` (the variable comes from `.env.selfhost`; `$$` escapes Compose
   interpolation). Update `docs/self-hosting.md` mentions of `wa-worker:local` if any.
5. **Generated README (Polish).** `README.md` gets, in the module section (`## Moduły GatoJS`) or a new short section after
   it: a note that modules with services need their profile or extra processes: with `uploads` and S3 storage start
   `docker compose --profile s3 up -d`; with `jobs` the worker runs separately (`npm run worker:build`, then
   `npm run worker:start` in a second terminal), the admin page is `/admin/jobs` (global admin) and
   `npm run gato -- doctor --jobs` checks Redis and the worker; and a pointer to https://docs.gatojs.com/modules/jobs.
   Phrase the jobs/uploads lines as conditional ("jeśli masz moduł ..."), because projects may lack them.
6. **Migrations note (finding 7).** The README's migration step explains that the project ships no migrations:
   `npx prisma migrate dev --name init` creates the first one and it must be committed, because
   `npx prisma migrate deploy` (used by Railway and the self-host `migrate` service) only applies existing migrations and
   reports "No pending migrations" otherwise.

## Behaviors

1. `readJobsEnv({ REDIS_URL: "redis://localhost:6379" }).JOBS_DB_POOL_MAX` → `10`; `JOBS_DB_POOL_MAX: "12"` → `12`;
   `"abc"` and `"0"` → still invalid (existing behavior kept).
2. `pool-env.ts`: with `JOBS_DB_POOL_MAX` unset or blank, importing it sets `DATABASE_POOL_MAX` to `"10"`; with
   `JOBS_DB_POOL_MAX="12"` it sets `"12"`; a blank string `"  "` gives `"10"`.
3. `planWorkerConcurrency({ poolMax: 10, jobs: <7 jobs requesting 5 each> })` → `budget: 8`,
   `budgetBelowQueueCount: false`, `clamped: true`, `totalRequested: 35`; with `poolMax: 5` → `budgetBelowQueueCount: true`
   (documents why the default moved).
4. The manifest: `scripts["worker:start"]` is exactly `node --env-file-if-exists=.env .worker/worker.mjs`, the same in the
   root `package.json` (the manifest/package consistency test must stay green); `worker:check` unchanged; env example for
   `JOBS_DB_POOL_MAX` is `"10"`; `.env.example` and `.env.selfhost.example` contain `JOBS_DB_POOL_MAX=10`.
5. `describeStartupError` for a ZodError from `readJobsEnv({})` (REDIS_URL missing) →
   `"Invalid environment variables (1):\n- REDIS_URL: <the issue message>"` (use the literal message that zod produces for a
   missing required string in this schema: obtain it by reading the existing env tests, not by calling the function); two
   issues → header `(2)` and two lines in issue order; a nested path `["a","b"]` → `- a.b: ...`; an issue with an empty
   path → `- (env): ...`; `new Error("boom")` → `boom`; `"plain"` → `plain`; `42` → `42`; `main.ts` writes exactly that text
   plus a newline to stderr and exits 1 (covered by the existing start tests if present, otherwise a test on a thin
   exported `reportStartupFailure(error, { write, exit })`).
6. Compose: parsing `docker/jobs.selfhost.compose.yml` gives `worker.image` equal to `${WORKER_IMAGE:-wa-app-worker:local}`
   and `worker.healthcheck.test[1]` containing `http://127.0.0.1:$${JOBS_WORKER_PORT:-3100}/health`; the generated
   `docker-compose.selfhost.yml` has the same two values (the existing `selfhost-stack.test.ts` keeps passing; update its
   literals only if it pins the old ones).
7. README: contains (literals) `docker compose --profile s3 up -d`, `npm run worker:start`, `npm run gato -- doctor --jobs`,
   `/admin/jobs`, `prisma migrate deploy`, `No pending migrations`; the jobs and uploads lines are written conditionally
   (contain "jeśli"); no `wa-worker` anywhere; the repository's doc/architecture tests still pass (a README test may
   already exist: extend through a NEW test file `src/__tests__/readme-modules.test.ts` that reads `README.md`).
8. `docs/19-jobs-module.md` table says `JOBS_DB_POOL_MAX` default `10` and still explains the budget (pool − 2 reserved);
   no `| 5 |` default remains for that variable (assert with a literal text check in a docs test only if a docs test file
   for this document exists; otherwise skip).

## Mutations to kill

default left at 5 in `env.ts` or in `pool-env.ts` (they must agree: separate tests); blank value not treated as unset;
`describeStartupError` ignoring the path, the count, the order, or the empty-path label; ZodError not detected (falls to
the raw message); `worker:start` without the env file flag; healthcheck port hard-coded; image name unchanged.

## Gates

`npm run verify`, strict mutation run on the changed TypeScript (`src/features/jobs/env.ts`,
`src/features/jobs/worker/startup-error.ts`, `src/features/jobs/worker/pool-env.ts`) with
`npm run test:mutation:task -- <files> --concurrency 4` and `npm run test:mutation:gate`, `gato-code-review`.
