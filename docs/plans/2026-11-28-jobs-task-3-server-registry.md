# Jobs Task 3: server registry split, generator, manifest `scripts` and `verify`

Task 3 of [the jobs plan](2026-11-28-jobs-module.md), spec [§5.1, §6.3, §7.4, §14.4](../specs/2026-11-28-jobs-module.md).
Branch `feat/jobs-server-registry`, from `main` at 0.48.0 (`kitFormat` 11, `core` 0.43.0, `gato-cli` 0.17.0,
`create-gato-app` 0.3.16). Also lands the app-level `enqueueJob` binding deferred from Task 2.

## Decisions (worker, within the plan)

- The app binding lives in a new file `src/shared/lib/jobs/enqueue-job.ts`, not in `enqueue.ts`, so Task 2's factory
  tests keep running without the real registry; `index.ts` exports it as the plan says.
- A module's `jobs.ts` exports both `jobs` (`defineJobs`) and `schedules` (`defineSchedules`, `{}` when it has none);
  `job-runtime.ts` exports `jobRuntime`.
- The architecture walker lives in `scripts/lib/architecture/worker-graph.ts` (owned by `scripts/**`), the test in
  `src/__tests__/architecture/worker-graph-stays-next-free.test.ts` (owned by `src/__tests__/architecture/**`), not
  `src/__tests__/` (unowned there).
- Manifest scripts also enter `projectPackageJson` (create and the `wa update` snapshot), through the same helper as
  `generate`, so an update that changes a module script merges the new value instead of failing the ownership check.
- The generator keeps the `authPlugins` emission line as it is today (only its file moves), so the paused branch
  `feat/gato-auth-plugins-array` rebases with a one-line move.

## Files and signatures

### gato-cli

`packages/gato-cli/src/manifest/schema.ts`: `scripts: z.record(z.string(), z.string()).default({})`,
`verify: z.string().nullable().default(null)` (defaults like the other optional fields; absent in JSON is fine).

`packages/gato-cli/src/generate/registry.ts`:

```ts
export type RegistryModule = { /* existing */ hasJobs: boolean; hasJobRuntime: boolean };
export function renderRegistry(modules, locales, options): {
  data: string;            // src/modules.data.generated.ts
  serverRegistry: string;  // src/server-registry.generated.ts
  server: string;          // src/modules.generated.ts
  client: string;          // src/modules.client.generated.ts
};
```

Layout (each file starts with `GENERATED_HEADER`, then the config import line, as today):

- `modules.data.generated.ts`: config import; `import { applyGatoConfig } from "@/shared/lib/modules/gato-config";`
  (only when a module has `module.ts`); one `import <x>Module from "@/features/<x>/module";` per module;
  blank line; `export const modules = applyGatoConfig([...], gatoConfig);` (or `export const modules: never[] = [];`).
- `server-registry.generated.ts`: config import; `import { createEnv } from "@gatojs/env";`; the gato-config helper
  import (`enabledEntries`, `enabledModuleEntries` as used); `import { commandHookRegistry } from
"@/shared/lib/commands/define-command";`; `import { modules } from "@/modules.data.generated";`; the `module.ts`
  imports (for `commandHookRegistry`); env, auth, audit-sink, events, subscribers, command-hooks, setup imports as
  today; `import { jobs as <x>Jobs, schedules as <x>Schedules } from "@/features/<x>/jobs";`;
  `import { jobRuntime as <x>JobRuntime } from "@/features/<x>/job-runtime";`; blank line; `export { modules };`
  then, in this order: `moduleEnvSchemas`, `authPlugins`, `auditSinks`, `moduleEvents`, `moduleSubscribers`,
  `moduleCommandHooks`, `moduleSetups` (all as today), `moduleJobs` and `moduleSchedules` (plain entry arrays over
  every module with `jobs.ts`, like `moduleEvents`; `never[]` when none), `jobRuntimes` (`enabledEntries`, like
  `auditSinks`; `never[]` when none), `export const env = createEnv(moduleEnvSchemas);`. No slots, i18n, components,
  `auth-client`, `Locale` or `slotRegistry` import.
- `modules.generated.ts`: config import; `import type { Locale } from "@/i18n/config";`; `enabledEntries` import only
  when a message loader exists; `slotRegistry` import; slot and client-slot imports; blank line;
  `export * from "@/server-registry.generated";`; `moduleSlots`; `MessageLoader`; `moduleMessages` (as today).
- `modules.client.generated.ts`: config import; `gatoBrandingOf` (+ `enabledEntries` when auth-client plugins exist)
  import; `clientSlotRegistry`, `componentOverrideRegistry` imports; `import { modules } from
"@/modules.data.generated";` (when any module has `module.ts`); auth-client, client-slot, components imports; no
  `module.ts` imports; `authClientPlugins`; `export const clientModules = modules;` (or `never[]`); the rest as today.

`packages/gato-cli/src/generate/index.ts`: detect `jobs.ts` and `job-runtime.ts`; write the two new files;
`GENERATED_FILES` lists them; apply module scripts to `package.json` (when the file exists) and report it in `changed`.

`packages/gato-cli/src/assemble/package-json.ts`:

```ts
export function applyModuleScripts(packageJson: string, manifests: ModuleManifest[]): string;
export function removeModuleScripts(packageJson: string, removed: ModuleManifest, remaining: ModuleManifest[]): string;
```

- adds every manifest script missing from `scripts`; same value → unchanged; different value → throws
  `package.json script <name> is owned by module <module>`; two manifests declaring one name with different values →
  throws `script <name> is declared by modules <a> and <b>`;
- `verify:modules` = the `verify` strings of the manifests that have one, in the given (registry) order, joined with
  `" && "`; no manifest with `verify` → the key is deleted;
- `removeModuleScripts` deletes the removed module's scripts unless a remaining manifest declares the same name.
- `projectPackageJson` applies `applyModuleScripts` too.

`packages/gato-cli/src/commands/remove.ts`: calls `removeModuleScripts` beside `removeDependencies` (before `generate`).

`packages/gato-cli/src/generate/targets.ts`: region target `{ file: "docker/worker.Dockerfile", marker: "workspaces",
body: workspacesBody }` (a missing file is already skipped by `renderRegionTarget`).

`packages/gato-cli/src/generate/extension-points.ts`: catalog kinds `jobs` and `schedules` (file keys `jobs`,
`schedules`), unions `JobName` and `ScheduleId` in `src/extension-points.generated.ts`, sections "Jobs" and
"Schedules" in `EXTENSION_POINTS.md`, after "Permissions" (or wherever the existing order puts new kinds: last).

`packages/gato-cli/src/kit/kit-format.ts`: `SUPPORTED_KIT_FORMATS` adds 12. `kit/kit.json`: `kitFormat` 12;
`generatedFiles` adds `src/modules.data.generated.ts` and `src/server-registry.generated.ts`.

Versions: `gato-cli` 0.18.0, `.wa/bin/wa.mjs` rebuilt after the commit hook; `create-gato-app` 0.3.17 pinning
`gato-cli` 0.18.0; `core` 0.44.0.

### core

- `src/shared/lib/events/emit-event.ts`, `src/shared/lib/audit.ts`, `src/shared/lib/commands/run-command.ts`,
  `src/env.ts`, `src/shared/lib/modules/setup.ts`, `src/shared/lib/auth/index.ts` import `@/server-registry.generated`;
  `src/shared/lib/auth/permissions.ts` imports `modules` from `@/modules.data.generated`;
  `src/shared/lib/events/define-events.ts` keeps a type-only import (from the server registry).
- `src/shared/lib/jobs/enqueue-job.ts`:
  `export const enqueueJob: EnqueueJob = createJobEnqueuer({ registry: () => (memoized) createJobRegistry({ jobs:
moduleJobs, schedules: moduleSchedules }), runtimes: () => jobRuntimes.map((e) => e.value) })` — read the
  `jobRuntimes` shape the generator emits (`ModuleEntry<JobRuntime>[]` through `enabledEntries`) and pass runtimes.
  Exported from `src/shared/lib/jobs/index.ts`.
- `scripts/lib/architecture/client-imports.ts`: `@/server-registry.generated` joins the server-only specifiers
  (a `"use client"` file must not import it); `@/modules.data.generated` stays client-safe.
- `scripts/lib/architecture/worker-graph.ts` (new): `WORKER_ROOT_FILES` pattern (`src/server-registry.generated.ts`,
  `src/features/*/{jobs,subscribers,events,audit-sink,command-hooks,setup,auth,module}.ts`),
  `WORKER_SESSION_FILES` (the files allowed to import `next/*` / `next-intl/*` because the worker bundle stubs them:
  the session layer and i18n routing reachable today), and
  `findWorkerGraphViolations(root: string): string[]`, one line per violation:
  `<root file> reaches <offence> via <a> → <b> → …`. It follows static imports, `export … from` and literal
  `import()` of `@/…` and relative specifiers (`.ts`, `.tsx`, `/index.ts(x)`), skips type-only imports, and flags:
  `next`, `next/*`, `next-intl`, `next-intl/*` imported by a file not in `WORKER_SESSION_FILES`; `react`, `react/*`,
  `react-dom`, `react-dom/*`, `@react-email/*` imported by a file outside `src/app/emails/`; a resolved `.tsx` file
  outside `src/app/emails/`; `@/modules.generated` and `@/modules.client.generated`.
- `src/__tests__/architecture/worker-graph-stays-next-free.test.ts` (new): the real repo has no violation; fixtures in
  a temp dir prove each rule.
- `package.json`: `verify` runs `npm run --if-present verify:modules` right before `npm run wa -- doctor --files`.
- Generated files regenerated with `npm run wa -- generate`; `kit/modules/core.json` 0.44.0; `npm run wa -- kit sync`.
- Docs (Polish, edited in their language): `docs/02b-rejestr-i-generator.md` (three registry files, which to import
  where, the worker rule), `docs/16-cli-wa.md` (manifest `scripts`, `verify`, `verify:modules`).

## Behaviours

- `renderRegistry` over the GatoJS repo's modules → `serverRegistry` equals a literal pinned line by line in a test;
  it contains no `slots`, `client-slots`, `i18n`, `components`, `auth-client`, `@/i18n/config` or `slotRegistry`.
- `data` for two modules `a`, `b` with `module.ts` → exactly the header, config import, `applyGatoConfig` import, two
  module imports, blank, `export const modules = applyGatoConfig([aModule, bModule], gatoConfig);`.
- `server` (modules.generated) contains `export * from "@/server-registry.generated";` and no `createEnv`, env, events,
  subscribers or setup import; `client` imports `modules` from `@/modules.data.generated` and no `/module"` import.
- A project module `invoices` with `jobs.ts` → `import { jobs as invoicesJobs, schedules as invoicesSchedules } from
"@/features/invoices/jobs";`, `export const moduleJobs = [{ module: "invoices", value: invoicesJobs }];`,
  `export const moduleSchedules = [{ module: "invoices", value: invoicesSchedules }];` — also when `gato.config.ts`
  disables `invoices` (no `enabledEntries` around them). No module with `jobs.ts` → `export const moduleJobs: never[]
= [];` and the same for `moduleSchedules`.
- Module `jobs` with `job-runtime.ts` → `export const jobRuntimes = enabledEntries([{ module: "jobs", value:
jobsJobRuntime }], gatoConfig);`; none → `export const jobRuntimes: never[] = [];`.
- `GENERATED_FILES` contains `src/modules.data.generated.ts` and `src/server-registry.generated.ts`; `generate` on a
  fixture writes both and reports them in `changed`; a second run changes nothing.
- `@/modules.generated` (real, in `src/`) exports at least `modules`, `moduleEnvSchemas`, `authPlugins`, `auditSinks`,
  `moduleEvents`, `moduleSubscribers`, `moduleCommandHooks`, `moduleSetups`, `moduleSlots`, `env`, `moduleMessages`,
  plus `moduleJobs`, `moduleSchedules`, `jobRuntimes` (export list compared to a literal).
- Import specifiers (architecture test over the source text): the six core files import `@/server-registry.generated`
  and not `@/modules.generated`; `permissions.ts` imports `@/modules.data.generated` and not
  `@/modules.client.generated`.
- Manifest `scripts: { "worker:build": "x" }` → `applyModuleScripts` adds `"worker:build": "x"`; project already has
  `"worker:build": "x"` → unchanged string; project has `"worker:build": "y"` → throws `package.json script
worker:build is owned by module jobs`; `generate` on such a project rejects with that message.
- `wa remove jobs` (fixture with the script in `package.json`) → the script is gone; a script of the same name that a
  remaining module declares stays.
- Two manifests `a` (`verify: "npm run a"`) then `b` (`verify: "npm run b"`) → `"verify:modules": "npm run a && npm run
b"`; reversed order → `"npm run b && npm run a"`; none → no `verify:modules` key, and an existing one is deleted.
- `projectPackageJson` with a manifest that declares scripts → the output has them.
- `docker/worker.Dockerfile` with `# wa:workspaces:start/end` → the region holds exactly the core `Dockerfile` region's
  lines (`COPY packages/<name>/package.json ./packages/<name>/package.json` per package); no such file → not written,
  not in `changed`.
- `extension-points.json` with `jobs: { "invoices.render-pdf": … }` and `schedules: { "invoices.nightly": … }` →
  `export type JobName = "invoices.render-pdf";`, `export type ScheduleId = "invoices.nightly";`, "Jobs" and
  "Schedules" sections in the markdown; none → `never` (like the other empty unions).
- `SUPPORTED_KIT_FORMATS` includes 12; `kit/kit.json` `kitFormat` is 12.
- Manifest schema: `scripts` and `verify` absent → `{}` and `null`; `scripts: { a: 1 }` rejected.
- `findWorkerGraphViolations` on a fixture: `src/features/x/subscribers.ts` importing `./components/badge.tsx` → one
  line naming `src/features/x/subscribers.ts` and the `.tsx`; a subscriber reaching `react` through a `.ts` helper →
  the line shows the chain; `next/headers` imported by a non-session file → flagged, by a `WORKER_SESSION_FILES` entry
  → not; `@/modules.generated` reached → flagged; `src/app/emails/welcome.tsx` importing `react` → not flagged;
  `import type` of a `.tsx` → not flagged; literal `import("./x.tsx")` → flagged. The real repo → `[]`.
- `createJobRegistry({ jobs: moduleJobs, schedules: moduleSchedules })` over the real server registry → no error.
- `enqueueJob(systemOrigin("t"), "<a registered system job>", {...})` with `jobRuntimes` empty (registry module mocked
  with one job and no runtimes) → rejects with `JobsUnavailableError` and message
  `jobs module is not installed or disabled`; with one runtime → that runtime's `enqueue` is called once.

## Mutations to kill

- a React-importing list (slots, messages, client slots) or import emitted into the server registry;
- the data file or server registry left out of `GENERATED_FILES` / not written;
- scripts of a removed module kept; a conflicting project script overwritten instead of rejected;
- `verify:modules` missing a module, out of order, or left behind when no module declares `verify`;
- a disabled module's jobs left out of `moduleJobs` (wrapped in `enabledEntries`);
- `jobRuntimes` not filtered by `gato.config.ts`;
- `permissions.ts` left on the client registry; a core file left on `@/modules.generated`;
- the worker Dockerfile region filled (or the file created) when the Dockerfile is absent;
- the walker skipping literal `import()`, treating type-only imports as real, or not following relative imports;
- `kitFormat` 12 missing from `SUPPORTED_KIT_FORMATS`.

## Gates

`npm run verify`; `npm run verify --prefix packages/gato-cli`; `npm run verify --prefix packages/create-gato-app`;
`npm run wa -- kit sync && npm run wa -- generate && git diff --exit-code`; created-project check
(`node .wa/bin/wa.mjs create <tmp> --kit . --yes --no-install --no-git`, then its own `npm ci` and `npm run
typecheck`); mutation on the changed files (`--prefix packages/gato-cli` for CLI files) and both gates.
