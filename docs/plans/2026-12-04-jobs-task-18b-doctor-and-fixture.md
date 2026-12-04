# Jobs Task 18b: `gato doctor --jobs`, the `invoices` fixture with a job, new `assemble` combos

Parent plan: [2026-11-28-jobs-module.md](2026-11-28-jobs-module.md), Task 18 (second half; 18a = chart, image, Railway runbook
merged in #212). Spec: [2026-11-28-jobs-module.md](../specs/2026-11-28-jobs-module.md) §12.1 (worker presence, `doctor`).
Read the parent plan with the rename applied (ADR-80): `wa doctor` is `gato doctor`. Strict mode (ADR-81). All text in
code and tests is English. The egress `jobs` leg of Task 18 needs the sealed Docker stack that only CI can run: it is
**not** part of this task and becomes its own follow-up (18c) so this PR stays verifiable.

**Branch:** `feat/jobs-operations-b` · **Versions:** `gato-cli` minor (0.21.1 → 0.22.0) and `create-gato-app` pin
(`packages/create-gato-app/package.json` depends on the exact gato-cli version) with a patch bump of create-gato-app;
no kit/core/jobs module version change unless a module file changes (then `jobs` patch via the usual manifest bump).
`npm run gato -- state sync && npm run gato -- generate` after bumps; update version literals in locked tests.

## 1. `gato doctor --jobs`

`gato doctor --files` stays exactly as it is (CI greps its output with `grep -qx "GatoJS files: no changes"`). A new flag
`--jobs` prints the jobs warnings; `--files` and `--jobs` can be given together (files report first, then jobs lines);
neither flag keeps today's error, whose message becomes
`Run gato doctor with --files, --jobs or both`. Usage text updated (`gato doctor --files | --jobs`). Warnings never change
the exit code (0) unless `--files` fails as today.

Seams (fixed paths; the CLI is bundled, so no new dependency: Redis is reached through the **project's own** `ioredis`):

- `packages/gato-cli/src/doctor/jobs.ts` (pure):
  ```ts
  export const WORKER_STALE_AFTER_MS = 60_000;
  export interface JobsDoctorInput {
    jobsInstalled: boolean;
    scheduleFiles: readonly string[];
    redisUrl: string | undefined;
    prefix: string;
    redis:
      | { status: "skipped" }
      | { status: "unreachable"; reason: string }
      | { status: "ok"; heartbeats: readonly { id: string; lastBeatAt: number }[] };
    now: number;
  }
  export function jobsDoctorLines(input: JobsDoctorInput): string[];
  export function declaresSchedules(source: string): boolean;
  export function redactRedisUrl(url: string): string;
  ```
  Lines (exact text):
  - jobs not installed and `scheduleFiles` non-empty → one line
    `jobs: <file> declares schedules, but the jobs module is not installed (add it with gato add jobs)` per file, in the
    given order; installed or no schedule files → none of these.
  - jobs installed, `redisUrl` undefined or blank → `jobs: REDIS_URL is not set, skipped the worker check`.
  - installed + `redis.status: "unreachable"` → `jobs: cannot reach Redis at <redacted url>: <reason>`.
  - installed + `ok` + no live heartbeat (live = `now - lastBeatAt <= 60_000`; none, or all stale) →
    `jobs: no worker is running (no heartbeat under <prefix>:workers:*): jobs are queued but nothing processes them`.
  - installed + `ok` + at least one live heartbeat → `jobs: 2 workers running` (singular `jobs: 1 worker running`).
  - installed + `redis.status: "skipped"` with a URL set → no Redis line.
  - `redactRedisUrl("redis://user:secret@cache.internal:6380/2")` → `redis://cache.internal:6380/2` (user and password
    dropped, host and port and db kept); a URL without credentials is returned unchanged; an unparsable string →
    `redis://<invalid url>`.
  - `declaresSchedules(source)` is true when the source contains an exported `schedules` declaration:
    `export const schedules`, `export { schedules }` or a `schedules:` property inside an exported default/`defineGatoConfig`
    object literal; false for the word in comments or strings only (a comment containing `schedules` returns false) and
    for `export const scheduleLabel`.
- `packages/gato-cli/src/doctor/jobs-probe.ts` (I/O, injected): `probeJobsRedis(options: { projectDir: string; redisUrl: string; password?: string; prefix: string; now: number; createClient?: (url: string, password?: string) => Promise<RedisProbeClient> }): Promise<JobsDoctorInput["redis"]>`
  loads `ioredis` from the project (`createRequire(path.join(projectDir, "package.json")).resolve("ioredis")`, then dynamic
  import) unless `createClient` is given, connects with a 3 000 ms connect timeout and no retries, scans
  `<prefix>:workers:*` (SCAN cursor loop), reads values with MGET, keeps digits-only values as `lastBeatAt`, always
  disconnects, never throws: connection errors and a missing `ioredis` become `{ status: "unreachable", reason }` (reason =
  the error message, trimmed to 200 characters; a missing package → `ioredis is not installed in the project`).
- `packages/gato-cli/src/commands/doctor.ts`: `doctorJobs(options: { projectDir; log; env?; now?; probe? }): Promise<{ exitCode: 0 }>`:
  reads `.gato/state.json` (`readState`), `jobsInstalled` = `state.modules.jobs` exists; `prefix` = non-blank `JOBS_PREFIX`
  from env, else the project slug from state (`state.project.slug`; confirm the field name in `manifest/state.ts`);
  `scheduleFiles` = project files `src/gato.config.ts` and `src/features/*/jobs.ts` (relative paths, sorted) whose source
  `declaresSchedules`; `redisUrl` = non-blank `REDIS_URL` from env (also read `.env` from the project dir if the variable
  is absent from `env`, a plain KEY=VALUE parse; no new dependency); it calls the probe only when jobs is installed and a
  URL exists; prints `jobsDoctorLines(...)`; when there is nothing to report (not installed, no schedule files) prints
  `jobs: nothing to check`.
- `args.ts` `DoctorArgs = { files: boolean; jobs: boolean }`, `bin.ts` wiring, usage text.

## 2. The `invoices` fixture gets a job (fixture files live under `packages/gato-cli/src/__tests__/fixtures/invoices-module/`)

The fixture is test code, so the test-writer writes it. It gains: `src/features/invoices/jobs.ts`
(`defineJobs` with an organization-scope job `invoices.daily-summary` and a handler that only writes a log line through
`ctx.log`; `defineSchedules` with `invoices.daily-summary-8am`: `cron: "0 8 * * *"`, `timezone: "organization"`,
`enabledByDefault: true`), a queued subscriber on an existing fixture event (see `subscribers.ts` and spec §10 / the
`queued` subscriber API in `src/shared/lib/events/` and `src/features/audit-logs/subscribers.ts`) that enqueues
`invoices.daily-summary`'s sibling job `invoices.recalculate` (organization scope, payload `{ invoiceId: string }`), and
tests under the fixture's `__tests__` using `createMemoryJobRuntime()` / `createTestJobContext` from
`src/shared/lib/jobs/testing.ts` (the fixture tests run in the assembled project: `npm test`). The manifest gains
`"requires": ["uploads", "jobs"]`.

## 3. Workflow `.github/workflows/gatojs.yml`

- `assemble` matrix: add the combo `jobs+audit-logs+uploads` (`modules: "jobs,audit-logs,uploads"`); keep `all`
  (already includes `jobs`).
- The step "Invoices project module uses the extension points without editing Gato files": condition becomes
  `matrix.combo.name == 'jobs+audit-logs+uploads' || matrix.combo.name == 'all'` (the fixture requires uploads and jobs);
  the step's env already provides Redis/S3 integration URLs: the jobs integration tests need `INTEGRATION_REDIS_URL`
  (present) and the steps that start Redis/MinIO must run for the new combo (check the existing `if:` conditions that
  mention `uploads`/`jobs` and extend them so Redis and MinIO are available in the new combo).
- Keep the `notes` fixture step unchanged.
- Cover the matrix and condition with a vitest test that parses `.github/workflows/gatojs.yml` (look for an existing
  workflow-parsing test helper; skip the file when the workflow does not exist, as generated projects have none).

## Behaviors

1. `jobsDoctorLines({ jobsInstalled: false, scheduleFiles: ["src/features/invoices/jobs.ts"], redisUrl: undefined, prefix: "app", redis: { status: "skipped" }, now: 0 })`
   → `["jobs: src/features/invoices/jobs.ts declares schedules, but the jobs module is not installed (add it with gato add jobs)"]`;
   two files → two lines in order; `jobsInstalled: true` with the same files → no such line.
2. Installed, `redisUrl: undefined` → `["jobs: REDIS_URL is not set, skipped the worker check"]`; `redisUrl: "  "` → same.
3. Installed + unreachable reason `connect ECONNREFUSED 127.0.0.1:6379` with `redisUrl: "redis://:pw@localhost:6379"` →
   `["jobs: cannot reach Redis at redis://localhost:6379: connect ECONNREFUSED 127.0.0.1:6379"]` (no password anywhere in the output).
4. Installed + ok + `heartbeats: []` → the no-worker line with `app:workers:*`; one heartbeat `lastBeatAt: 940_000` at
   `now: 1_000_000` (exactly 60 000 ms) → `["jobs: 1 worker running"]`; `lastBeatAt: 939_999` → the no-worker line;
   two fresh → `jobs: 2 workers running`; one fresh and one stale → `jobs: 1 worker running`.
5. `redactRedisUrl` literals as above, including `rediss://` kept and `redis://localhost:6379` unchanged.
6. `declaresSchedules`: `export const schedules = defineSchedules({})` true; `export { schedules };` true;
   `export default defineGatoConfig({ schedules: {} })` true; `// schedules go here` only false; `const label = "schedules"` false;
   `export const scheduleLabel = 1` false.
7. `probeJobsRedis` with a fake client: keys `app:workers:a-1` (value `"1000"`), `app:workers:a-2` (`"abc"`), a null value →
   `{ status: "ok", heartbeats: [{ id: "a-1", lastBeatAt: 1000 }] }`; SCAN pages followed (350 keys across pages all read);
   `disconnect` called on success and on error; a `createClient` that rejects with `connect ECONNREFUSED` → `{ status: "unreachable", reason: "connect ECONNREFUSED" }`; a reason of 500 characters is cut to 200; with no
   `createClient` and a project dir without `ioredis` → `{ status: "unreachable", reason: "ioredis is not installed in the project" }`.
8. `doctorJobs` end to end with a temp project (state with and without the `jobs` module, a `src/features/x/jobs.ts` that
   declares schedules, env/`.env` cases, a fake probe): prints exactly the lines from `jobsDoctorLines` for the cases above;
   not installed + no schedule files → `["jobs: nothing to check"]`; prefix from `JOBS_PREFIX` else state project slug
   (`"my-shop"` → `my-shop:workers:*`); `REDIS_URL` from `.env` when absent from env and env wins over `.env`; the probe is
   not called when jobs is not installed or no URL; exit code 0 always.
9. Args: `["--jobs"]` → `{ files: false, jobs: true }`; `["--files","--jobs"]` → both; `[]` → throws
   `Run gato doctor with --files, --jobs or both`; usage text contains `doctor --files | --jobs`; `doctor --files`
   output is unchanged (existing tests).
10. Fixture + workflow: the vitest workflow test asserts the matrix has a combo named `jobs+audit-logs+uploads` with modules
    `jobs,audit-logs,uploads`, that `all` contains `jobs`, and the invoices step's `if` literal; the fixture manifest
    requires `["uploads","jobs"]`; the fixture's own tests pass in an assembled project (proved by CI `Assemble`).

## Mutations to kill

live/stale boundary (`<=` vs `<`), singular/plural wording, password left in the printed URL, `redisUrl` blank treated as
set, installed/not-installed inverted, schedule detection matching comments or strings, SCAN cursor loop stopping early,
`disconnect` skipped on error, non-digit values accepted, reason not trimmed, prefix from the wrong source, env vs `.env`
precedence swapped, exit code non-zero on warnings, `--files` output changed, missing-flag error message.

## Gates

`npm run verify` (root and the CLI package tests), strict mutation run on changed CLI source files
(`npm run test:mutation:task -- <files> --concurrency 4`; the CLI package may need `--config` or its own Stryker config:
read `scripts/mutation-task.ts` and `packages/gato-cli` docs and report if the task script cannot cover `packages/`),
`npm run test:mutation:gate`, `gato-code-review`. The fixture and workflow are proved by CI `Assemble`.
