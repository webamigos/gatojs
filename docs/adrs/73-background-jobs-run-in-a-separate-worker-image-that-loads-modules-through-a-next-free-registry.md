# ADR-73: Background jobs run in a separate worker image that loads modules through a Next-free registry

**Status:** Accepted
**Date:** 2026-12-04
**Decided by:** Patryk (jobs module spec, decisions 17.1/1 and 17.1/14), written up by an agent

## Context

A queue needs a process that consumes it. Running that process inside the Next.js server ties job capacity to web
replicas and puts the queue's lifecycle (draining, restarts) on the web deployment. Running it as a separate process
raises the problem an earlier Web Amigos project paid for: the job code is the app's code (services, subscribers, audit sinks,
commands), and `@/modules.generated`, the only registry until now, is not Next-free. It imports slots (React
components), message loaders, better-auth plugins and component overrides, so any job that wrote an audit row or
emitted an event would pull the whole app into the worker.

## Decision

- **A separate entrypoint and a separate image.** `src/features/jobs/worker/main.ts` is bundled by
  `npm run worker:build` (esbuild, ESM, Node 22, output `.worker/worker.mjs`, npm packages and the `@gatojs/*`
  workspace packages inlined) and shipped by `docker/worker.Dockerfile`: no Next.js server, no `.next`, no `tsx`.
  It scales, deploys and restarts on its own. `node .worker/worker.mjs --check` loads the env and the job registry and
  exits 0; the image smoke test and `npm run verify:modules` use it.
- **A Next-free registry.** `npm run gato -- generate` writes `src/modules.data.generated.ts` (the plain-data module
  list) and `src/server-registry.generated.ts` (`modules`, `moduleEnvSchemas`, `auditSinks`, `moduleEvents`,
  `moduleSubscribers`, `moduleCommandHooks`, `moduleSetups`, `authPlugins`, `moduleJobs`, `moduleSchedules`,
  `jobRuntimes`). `@/modules.generated` re-exports the server registry and adds what needs React or Next. The worker
  imports only `@/server-registry.generated`; core code that runs in a job (`emit-event.ts`, `audit.ts`,
  `run-command.ts`, `env.ts`, `modules/setup.ts`, `auth/index.ts`) imports it, and `auth/permissions.ts`, which also
  runs in the browser, imports `@/modules.data.generated`.
- **The rule.** Subscribers, audit sinks and command hooks also run in the worker (events a job emits, `jobs.failed`,
  `trackAudit` in a job, commands a job runs). A file reachable from a module's `jobs.ts`, `subscribers.ts`,
  `events.ts`, `audit-sink.ts`, `command-hooks.ts`, `setup.ts`, `auth.ts` or `module.ts` must not import React, Next or
  `@/modules.generated`. The only React the worker loads is mail rendering reached through `src/app/emails/`.
- **Enforced twice.** Statically by an architecture test in `npm test`, and on the real bundle by the esbuild metafile
  check in `worker:build`, which walks the import chain back to the first file under `src/features/<module>/` and names
  it (error text and the fix: `docs/19b-jobs-module-usage.md`).
- **Stubs instead of crashes.** In the bundle `server-only` is empty, `next/cache` revalidation is a no-op, and
  `next/headers`, `next/navigation`, `next-intl/*` and `@/i18n/routing` load but throw `WorkerUnavailableError("<name>
is not available in the worker")` when called. `handleCommandError` rethrows that error like a Next redirect, so a
  job that reaches a session-based command fails with the stub's message.
- **One set of compiler options** (added 2026-12-27). The resolve plugin of the bundle returns only stubs; esbuild resolves
  the other `@/` paths from `tsconfig.json`. A path that a plugin returns is compiled without the options of that file: mail
  templates were compiled to `React.createElement` and failed with `React is not defined`, and class fields behaved
  differently than in the app. `jsx: "automatic"` is also set in the build options.
- **Envelope and origins.** What BullMQ stores is never the raw payload but a v1 envelope: `organizationId`,
  `actorUserId`, `serviceMode`, `cause`, the W3C `trace` context, `failedReportedAt` and the `payload`. The payload
  schema is a strip-mode `z.object()` with no `organizationId`, `actorUserId`, `serviceMode` or `cause` key and no key
  that looks like a secret. The envelope is built from an origin: `jobOrigin(context)` for an organization job (from an
  `OrgContext` or an event), `systemOrigin(reason)` for a system job; a mismatch between a job's scope and its origin
  throws. The consumer parses the envelope strictly; a job written by an older release fails with an unrecoverable
  "payload does not match <job> v1", never retried, never silently skipped.
- **A core seam without BullMQ.** `src/shared/lib/jobs/` (`defineJobs`, `defineSchedules`, `enqueueJob`, `jobOrigin`,
  `systemOrigin`, the registry check and a memory runtime for tests) imports neither `bullmq` nor `ioredis`, so Gato
  modules (`audit-logs`, `uploads`) and project modules declare jobs whether or not the `jobs` module is installed.
  Without it `enqueueJob` throws `JobsUnavailableError` and schedules do not run.

## Rejected alternatives

- The app image started in a worker role: it ships the whole Next.js server and its `node_modules` to every worker, and
  a worker crash loop and a web crash loop share one image and one release.
- Running jobs in the Next.js process (a route or an instrumentation hook): jobs share the web replicas' lifecycle,
  and a deploy kills in-flight work.
- The worker calling the app over HTTP with a shared secret (the `CRON_SECRET` of an earlier Web Amigos project): a second authentication surface
  and a callback route in the app; the worker imports the services directly instead.
- Running the app's TypeScript under `tsx`: the spike showed the app runs as CommonJS there, ESM resolve hooks miss its
  `require` calls, and a registry → subscribers → event bus cycle threw a TDZ error that the bundle does not.

## Consequences

- A subscriber, audit sink, command hook, setup or auth plugin that imports a component, `next/*`, `next-intl` or the
  client registry breaks `npm run worker:build`, and so `npm run verify:modules`, with the module file named.
- A job handler calls services that take `organizationId` as an argument, never `getOrgContext()`,
  `requireModuleAccess()`, `headers()` or `cookies()`: in the worker those are throwing stubs.
- The worker has one `package.json` and one lockfile, so no second dependency list drifts; a new native dependency a job
  needs goes into `WORKER_EXTERNALS` and the image installs it.
- The jobs module (`src/features/jobs/`) is the only code that imports `bullmq` or `ioredis`.

## Enforcement

- `src/__tests__/architecture/worker-graph-stays-next-free.test.ts` (`scripts/lib/architecture/worker-graph.ts`): the
  static import graph from the registry and the module files.
- `src/features/jobs/worker/bundle-check.ts` (tests in `src/features/jobs/worker/__tests__/`): the metafile check that
  `npm run worker:build` runs; `npm run verify:modules` runs `worker:build` and `worker:check`.
- `src/__tests__/architecture/core-reads-the-server-registry.test.ts` and `src/shared/lib/jobs/__tests__/server-registry-jobs.project.test.ts`:
  the core files read the server registry, and the real registry passes the job registry check.

## Sources

- Spec `docs/specs/2026-11-28-jobs-module.md` sections 4, 6 and 7 (decisions 17.1/1, 17.1/14, 25 to 31).
- Plans `docs/plans/2026-11-28-jobs-task-3-server-registry.md`, `docs/plans/2026-12-03-jobs-task-9-worker.md`.
- An earlier Web Amigos project's `next-cache-shim.ts` and its job worker lessons; another one's `CRON_SECRET` route.
