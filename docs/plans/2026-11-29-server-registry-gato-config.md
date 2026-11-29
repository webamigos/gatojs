# Server registry exports the project config

Follow-up of Task 5 of [the jobs plan](2026-11-28-jobs-module.md). Branch `chore/server-registry-gato-config`, from `main`
at 0.50.0 (`kitFormat` 12, `core` 0.45.0, `gato-cli` 0.18.0, `create-gato-app` 0.3.17).

## Problem

Runtime code has no access to the project's `src/gato.config.ts`. `src/server-registry.generated.ts` already imports
it (`import gatoConfig from "@/gato.config";`, or `emptyGatoConfig` when the project has none) but does not export
it, so `src/shared/lib/jobs/enqueue-job.ts` builds the job registry without `config`: schedule overrides and
`timezone` are ignored. Task 8 (schedules in the worker) and Task 10 (organization default timezone) need the config.

## Decisions

- The server registry gets one more line, `export { gatoConfig };`, right after `export { modules };`. Both config
  sources (project file, `emptyGatoConfig`) already bind the local name `gatoConfig`, so no import changes.
  `src/modules.generated.ts` re-exports it through `export * from "@/server-registry.generated"`; its own local
  `gatoConfig` import is not an export, so there is no conflict.
- Worker-safe: `src/gato.config.ts` becomes reachable from the worker root `src/server-registry.generated.ts` (it
  already was, through the import). The worker-graph walker follows `@/…` specifiers, so a `gato.config.ts` that
  imports `next/*` or `react` is reported; a fixture test pins that.
- `kitFormat` stays 12: the change only adds an export to a generated file; no project file, manifest or kit layout
  changes shape, and an older `gato-cli` reading this kit keeps working. A project regenerated with the old CLI only
  lacks the export, and `enqueue-job.ts` (core) is updated together with the CLI in the same kit version.

## Files and signatures

- `packages/gato-cli/src/generate/registry.ts`: `renderRegistry(...).serverRegistry` adds `export { gatoConfig };`
  after `export { modules };`.
- `src/server-registry.generated.ts`: regenerated (`npm run wa -- generate`).
- `src/shared/lib/jobs/enqueue-job.ts`: imports `gatoConfig` from `@/server-registry.generated` and passes
  `config: gatoConfig` to `createJobRegistry`.
- Versions: `gato-cli` 0.19.0 (`.wa/bin/wa.mjs` rebuilt), `create-gato-app` 0.3.18 pinning `gato-cli` 0.19.0,
  `core` 0.45.1.

## Behaviours

1. `renderRegistry([], ["pl"]).serverRegistry` (no `gato.config.ts`) contains the line `export { gatoConfig };`
   directly after `export { modules };`, and still imports
   `import { emptyGatoConfig as gatoConfig } from "@/shared/lib/modules/gato-config";`.
2. `renderRegistry([], ["pl"], { hasGatoConfig: true }).serverRegistry` contains `import gatoConfig from
"@/gato.config";` and the line `export { gatoConfig };` directly after `export { modules };`.
3. The line `export { gatoConfig };` appears exactly once in the server registry, and in none of `data`, `server`,
   `client`.
4. `enqueueJob` with a mocked `@/server-registry.generated` whose `gatoConfig` overrides a schedule of an unknown id
   (`modules: { maintenance: { schedules: { "maintenance.nope": null } } }`) rejects on the first enqueue with a
   `GatoConfigError` naming `maintenance.nope` (the registry was built with the config); the existing enqueue-job
   tests keep passing with `gatoConfig: {}` in the mock.
   The expected message line is `modules.maintenance.schedules.maintenance.nope: unknown schedule: maintenance.nope`;
   no runtime is called.
5. The same mock with `gatoConfig: { modules: { maintenance: { schedules: {} } } }` enqueues normally (an override map
   that names no unknown id does not break the binding).
6. The real generated registry: `gatoConfig` exported from `@/server-registry.generated` equals `{}` in this repo
   (no `src/gato.config.ts`), and `createJobRegistry({ jobs: moduleJobs, schedules: moduleSchedules, config:
gatoConfig })` does not throw.
7. Worker graph: a fixture where `src/server-registry.generated.ts` imports `@/gato.config` and `src/gato.config.ts`
   imports `next/headers` is reported as a violation of the root `src/server-registry.generated.ts` with the chain
   through `src/gato.config.ts`; a `gato.config.ts` that imports only `@/shared/lib/modules/gato-config` is clean.

## Mutations to kill

- the `export { gatoConfig };` line removed or emitted only in one of the two config branches;
- the export emitted in `modules.generated.ts` or the client file too (duplicate export through `export *`);
- `config: gatoConfig` dropped from the `createJobRegistry` call in `enqueue-job.ts`;
- `config: emptyGatoConfig` (a constant) passed instead of the registry's export.

## Gates

Touched tests, lint, typecheck, `npm run wa -- kit sync` + `generate` + `git diff --exit-code`, created-project check
with and without `src/gato.config.ts`, `npm run verify`.
