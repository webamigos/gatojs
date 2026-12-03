# Jobs Task 9: the worker (T9a code and bundle, T9b image, Compose and CI)

Parent plan: [2026-11-28-jobs-module.md](2026-11-28-jobs-module.md), Task 9. Spec:
[2026-11-28-jobs-module.md](../specs/2026-11-28-jobs-module.md) §5.4, §6.2–6.6, §8.7, §14.2. Task 9 is split in two
PRs because it mixes worker code with Docker and CI changes that only CI can prove.

**What changed since the parent plan was written:** the rename (ADR-80). Read `kit/modules/<x>.json` as
`gato/modules/<x>.json`, `npm run wa -- kit sync` as `npm run gato -- state sync`, `npm run wa --` as
`npm run gato --`, `wa:*` regions as `gato:*`, `.wa/` as `.gato/`, `kit.yml` as `.github/workflows/gatojs.yml`. The
repository runs `gato-task` in strict mode (ADR-81).

Versions: `core` 0.51.0 → 0.52.0 (separate commit for the core change), `jobs` 0.3.0 → 0.4.0 (T9a) and a patch in
T9b if it changes module files again. Then `npm run gato -- state sync && npm run gato -- generate`, committed.

## T9a: worker entrypoint, bundle, stubs, scripts

**Branch:** `feat/jobs-worker`.

### Files

- Core commit: `src/shared/lib/jobs/worker-unavailable-error.ts`:
  `class WorkerUnavailableError extends Error` with `name = "WorkerUnavailableError"`, constructor `(facility: string)`,
  message `` `${facility} is not available in the worker` ``. `handleCommandError` in
  `src/shared/utils/error-handling.ts` rethrows it (like a Next redirect). `gato/modules/core.json` minor.
- `src/features/jobs/worker/stubs/`: `server-only` (empty module), `next/cache` (`revalidatePath`, `revalidateTag`,
  `updateTag`, `refresh` return `undefined`; `unstable_cache(fn)` returns `fn`), `next/headers`, `next/navigation`,
  `next-intl/server`, `next-intl/navigation`, `@/i18n/routing`. The last five export every name the worker graph
  imports, load without throwing, and each callable throws `WorkerUnavailableError("<module specifier>")` when
  called (for example `next/headers is not available in the worker`).
- `src/features/jobs/worker/bundle-check.ts`: pure `checkWorkerMetafile(metafile)` over an esbuild metafile
  (`inputs` with `imports[].path`/`original`), returns the violations; `formatBundleViolations(violations)` builds the
  message of spec §6.4 (first line `worker bundle: <module file> imports <what>`, second line `via <chain>`, last line
  the rule with `docs/19b`).
- `src/features/jobs/worker/esbuild-options.ts` (plugin: `@/*` → `src/`, the stub map, `@gatojs/*` bundled, every npm
  package bundled except Node built-ins and `WORKER_EXTERNALS` = `pg-native`, `msgpackr-extract`,
  `@valkey/valkey-glide`) and `src/features/jobs/worker/build.ts` (CLI: entry `worker/main.ts`, ESM, `node22`,
  output `.worker/worker.mjs`, metafile on, runs the check and exits 1 with the message on a violation; `--dev` =
  `context().watch()` to `.worker/dev/worker.mjs` plus a child `node --watch` of that file).
- `src/features/jobs/worker/main.ts` (thin: argv + process wiring) and `src/features/jobs/worker/start.ts`
  (`startWorker(deps)` and `checkWorker(deps)` with injected dependencies, so the order of §6.2 is testable without
  Redis). `--check` runs steps 1 and 3 of §6.2 (env verification with the server registry's env schemas, job registry
  plus `gato.config.ts`) and exits 0; an invalid env exits 1 and stderr names the variable.
- `src/features/jobs/worker/http.ts`: `GET /health` → 200 `ok` while healthy, 503 after `markUnhealthy()`; any other
  path 404. Listens on `JOBS_WORKER_PORT` (default 3100).
- `src/features/jobs/worker/heartbeat.ts`: key `<prefix>:workers:<host>-<pid>`, written every 10 s with a 30 s TTL,
  removed on stop.
- `src/features/jobs/worker/purge.ts` + `purge-cli.ts` (`jobs:purge`): needs `--yes`; with `NODE_ENV=production`
  refuses (exit 1) unless `--force`; deletes every key under `<JOBS_PREFIX>:` (queues, schedulers, heartbeats) with
  `SCAN`, never a key of another prefix (including a prefix that starts with the same characters, e.g. `app` vs
  `app2`).
- `gato/modules/jobs.json`: `scripts` `worker:dev` (`tsx src/features/jobs/worker/build.ts --dev`), `worker:build`
  (`tsx src/features/jobs/worker/build.ts`), `worker:start` (`node .worker/worker.mjs`), `worker:check`
  (`node --env-file-if-exists=.env .worker/worker.mjs --check`), `jobs:purge` (`tsx src/features/jobs/worker/purge-cli.ts`);
  `verify`: `npm run worker:build && npm run worker:check`. `.gitignore`: `.worker/` (wherever the CLI keeps the
  project `.gitignore` template too).

### Behaviours

- `handleCommandError(new WorkerUnavailableError("next/headers"), "x")` throws that error; a `DomainError` still
  returns `{ success: false, error: <its message> }`; a plain `Error` still returns the default message.
- stub `headers()` throws `WorkerUnavailableError` with message `next/headers is not available in the worker`;
  `revalidatePath("/")` returns `undefined`; `unstable_cache(fn)` returns `fn` itself; importing every stub throws
  nothing.
- `checkWorkerMetafile`:
  - fails on `src/features/<fixture>/subscribers.ts` → `src/features/<fixture>/components/badge.tsx` → `react`; the
    message names `src/features/<fixture>/subscribers.ts` and the chain to `react`;
  - passes for `src/shared/lib/mailer.ts` → `src/app/emails/welcome.tsx` → `react` / `@react-email/components`;
  - fails on `next-intl` (an entry not mapped to a stub), `next/dist/...`, `react-dom/client`, a file starting with
    `"use client"` (the check reads the flag the build passes per input), `@/modules.generated`,
    `@/modules.client.generated`, a `.tsx` outside `src/app/emails/` (also `src/app/emails-old/x.tsx`), and `react`
    imported by a non-email file;
  - passes for a graph that reaches only the stubs.
- `node .worker/worker.mjs --check` (after `worker:build`, integration test) exits 0 with a valid test env; without
  `REDIS_URL` exits 1 and stderr contains `REDIS_URL`.
- `startWorker` calls, in order: env check, registry, eviction check, workers (`autorun: false`), schedule
  reconciliation, relay start, signal handlers, HTTP server, then `run()` on every worker; nothing calls `run()` when
  the eviction check throws.
- with `JOBS_DB_POOL_MAX=5` and three jobs asking 5, 5 and 1, the boot log has
  `{ budget: 3, totalRequested: 11, clamped: true }` and every job's concurrency is at least 1.
- heartbeat (integration, real Redis): after start the key `<prefix>:workers:<host>-<pid>` exists with a TTL between
  1 and 30 s; after stop it is gone.
- purge (integration, real Redis, prefix ending `_test`): keys under `<p>:` are gone, keys under `<p>2:` and `other:`
  stay; without `--yes` exit 1 and nothing deleted; `NODE_ENV=production` without `--force` exit 1 and nothing deleted;
  with `--force` it purges.
- `GET /health` 200 then 503 after `markUnhealthy()`; `GET /other` 404.

### Mutations to kill

A forbidden package missing from the check list; the `src/app/emails/` exemption widened to every `.tsx` or to a prefix
without the trailing slash; the `next/cache` stub throwing; `--check` skipping env verification; the concurrency floor
of 1 removed; purge ignoring the prefix or matching `<p>*` instead of `<p>:*`; the production guard inverted;
`WorkerUnavailableError` swallowed by `handleCommandError`; heartbeat TTL or key format changed; `/health` staying 200
after `markUnhealthy()`; `run()` called before the shutdown handlers are installed.

## T9b: image, Compose, CI, bundle integration suite

**Branch:** `feat/jobs-worker-image` (after T9a merges).

- `docker/worker.Dockerfile` (stages `deps` with the `gato:workspaces` region, `builder`, `runner` as in spec §6.5),
  `docker/jobs.compose.yml`, `docker/jobs.selfhost.compose.yml` (spec §5.4, Redis pinned by digest,
  `stop_grace_period: 30s`), `ci/jobs.integration-steps.yml`.
- `.github/workflows/docker-platforms.yml`: build the worker image on amd64 and arm64 and run
  `node .worker/worker.mjs --check` in it.
- `.github/workflows/gatojs.yml`: a Redis service for the integration tests, so the jobs Redis tests stop skipping;
  `assemble` gets a `jobs` combination and `jobs` joins `all`; the step "Project module is registered without editing
  core tests" runs only in `core` and `all`.
- Core: `e2e/global-setup.ts` and the integration reset call `npm run --if-present jobs:purge -- --yes` after the
  database reset.
- Integration suite against the bundle (§14.2 list in the parent plan's Task 9 behaviours): enqueue → complete,
  retries, `JobFailure`, envelope mismatch, coalescing, stalled redelivered once, `globalConcurrency: 1` across two
  workers, `SIGTERM` waits for an in-flight job.
- `docker stop` with a 20 s job under `stop_grace_period: 30s` exits 0 with the job completed; self-hosted Compose
  without `REDIS_PASSWORD` fails `docker compose config` with the `?` message.
