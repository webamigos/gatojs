# Jobs Task 18c: the egress check gets a `jobs` leg

Parent plan: [2026-11-28-jobs-module.md](2026-11-28-jobs-module.md), Task 18 (18a, 18b merged). Spec:
[2026-11-28-jobs-module.md](../specs/2026-11-28-jobs-module.md) §5.7 (egress and ingress), ADR-66 and its jobs amendment.
Strict mode (ADR-81). All text in code and tests is English. Branch `feat/egress-jobs-leg`.

Today `gato/egress-check` seals the self-hosted stack (`docker-compose.selfhost.yml`) on an internal network with a
capture container, a canary and a mail relay, drives a scenario over HTTP and fails on any packet that leaves. `seal.ts`
**drops** the `redis` and `worker` services (`JOBS_SERVICES`), so the worker is never part of the sealed run. The new leg
keeps them and proves that the worker, Redis and the dashboard code make no call outside the stack.

**Versions:** core patch (the check lives in `gato/`; bump like commit 347b18f9: `gato/modules/core.json`,
`kit/modules/core.json`, `.gato/state.json`, then `npm run gato -- state sync && npm run gato -- generate`).
The package `gato/egress-check` is private and has no version. Update version literals in locked tests afterwards.

## Design (fixed so tests can be written first; all paths under `gato/egress-check/`)

- `src/run.mts`: `Options` gains `jobs: boolean` (default `false`); new flag `--jobs`; the default project name becomes
  `gato-egress-<storage>` without jobs and `gato-egress-<storage>-jobs` with it. `bridgeFor(storage: Storage, jobs = false): string`
  returns `gato-egr-<storage>` as today and `gato-egr-<storage>-jobs` with `jobs` (Linux interface names are limited to 15
  characters: `gato-egr-s3-jobs` is 16, so the jobs bridge is `gato-egr-jobs` for `local` and `gato-egr-s3j` for `s3`; the
  tests pin these literals). With `--jobs`: build the worker image (`docker build -f docker/worker.Dockerfile -t
  <project>-worker:local <repo>`, tracked in `built` for cleanup) unless `--worker-image <ref>` is given (ensureImage
  like `--image`); `Images` gains `worker`. Existing options and behavior without `--jobs` stay byte-identical.
- `src/seal.ts`: `SealOptions` gains `jobs: boolean` and `workerImage: string`. With `jobs: false` the output is exactly
  today's. With `jobs: true` the `redis` and `worker` services are kept and sealed like the others (network `sealed`, dns,
  `build`/`ports`/`network_mode` removed), the `worker` image is `workerImage`, and the app and migrate images stay as
  today. `JOBS_SERVICES` handling moves to this option.
- `src/scenario.ts`: new `runJobsScenario(options: JobsScenarioOptions): Promise<void>` with
  `JobsScenarioOptions = ScenarioOptions & { workerUrl: string }` (default in `run.mts`: `http://worker:3100`), run
  AFTER `runScenario` when `jobs`. Steps (each logs through `options.log`): (1) `GET <workerUrl>/health` → 200 with body
  `ok` (retry up to 30 s, 2 s apart); (2) sign in as the admin the same way `runScenario` does (reuse its login helper by
  extracting it, without changing `runScenario`'s behavior) and poll `GET <appUrl>/en/admin/jobs` every 5 s for at most
  150 s until the page shows no "No worker is running" text AND the queues table row of `jobs.organization-schedules-tick`
  has completed count at least 1 (its sixth cell, the table is the first `<table>` of the page; parse with a small
  regex-based extractor exported as `completedCount(html: string, job: string): number | undefined`); on timeout throw an
  error naming the last observed state (worker alert present, completed count or `not found`).
- `.github/workflows/egress-check.yml`: a new job `sealed-stack-jobs` named `Sealed stack (jobs)` (the existing job and its
  name stay unchanged, it may be a required check), `needs: scripts`, `timeout-minutes: 60`, running
  `npm run check --prefix gato/egress-check -- --storage local --jobs`. The `paths` filter gains `docker/worker.Dockerfile`,
  `docker/jobs.selfhost.compose.yml`, `"src/features/jobs/**"` and `"src/shared/lib/jobs/**"`.

## Behaviors (node:test unit tests in `gato/egress-check/src/__tests__/`; fake HTTP; no Docker)

1. `parseArgs([])` → `jobs: false`, project `gato-egress-local`; `parseArgs(["--jobs"])` → `jobs: true`, project
   `gato-egress-local-jobs`; `parseArgs(["--storage","s3","--jobs"])` → storage `s3`, project `gato-egress-s3-jobs`;
   `parseArgs(["--jobs","--project","x"])` → project `x`; `--worker-image ref` is parsed into `workerImage: "ref"` and
   needs a value (`--worker-image` alone throws `--worker-image needs a value`); unknown option still throws.
2. `bridgeFor("local")` → `gato-egr-local`; `bridgeFor("s3")` → `gato-egr-s3`; `bridgeFor("local", true)` →
   `gato-egr-jobs`; `bridgeFor("s3", true)` → `gato-egr-s3j`; every result is at most 15 characters.
3. `sealCompose` with `jobs: false` on a compose having `app`, `migrate`, `db`, `redis`, `worker`: the result has no
   `redis` and no `worker` (today's behavior); with `jobs: true`: `redis` and `worker` present, each with
   `networks: ["sealed"]`, `dns: [<resolver>]`, no `build`, no `ports`; `worker.image` equals `workerImage`;
   `app.image` and `migrate.image` equal the app image; `db` unchanged except sealing; the added `relay`, `sink`, `canary`
   and `capture` services are present in both modes.
4. `completedCount(html, job)`: a table whose row for `jobs.organization-schedules-tick` has cells waiting 0, active 0,
   delayed 0, failed 0 (fifth), completed 3 (sixth) → `3`; a row for another job only → `undefined`; two jobs → the
   requested one; non-numeric cell → `undefined`.
5. `runJobsScenario` with a fake `http`: health 200 `ok` on the first call then the admin page with a completed count of
   2 and no alert → resolves; page shows "No worker is running" on the first polls and the count appears later → resolves
   after the later poll (fake sleep, no real waiting: the scenario takes an injectable `sleep`/clock or the test uses
   `node:test` mock timers; choose one and make it a literal contract in the test); health never 200 within the window →
   rejects with a message containing `/health`; completed count stays `0` until the deadline → rejects with a message
   containing `last observed` and `completed 0`; the alert never clears → rejects with `worker alert present`.
6. `runScenario` behaviour for non-jobs legs is unchanged (existing tests stay green; add no changes to them).

## Mutations to kill

`jobs` flag ignored by `sealCompose`; redis kept but worker dropped (or the reverse); sealed networks/dns missing on the
kept services; worker image taken from the app image; bridge name too long or colliding between legs; default project
name colliding between legs; `completedCount` reading the wrong cell; scenario passing when the alert is still shown;
scenario passing with a completed count of 0; scenario retrying forever (deadline missing).

## Gates

`npm run typecheck --prefix gato/egress-check`, `npm test --prefix gato/egress-check`, `npm run verify`,
`actionlint` on `egress-check.yml`, `gato-code-review`. The sealed run itself (Docker builds of the app, tools and worker
images and a 60 s wait for the schedule tick) runs in CI only (`Sealed stack (jobs)`); do not run it locally.
The mutation task config does not cover `gato/egress-check` unless `stryker.config.json` lists it: check and say so in the
PR.
