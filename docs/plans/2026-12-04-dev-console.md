# GatoJS dev console: execution plan

ClickUp DEV-837. Spec: [`2026-11-29-dev-console.md`](../specs/2026-11-29-dev-console.md) (all 15 decisions of its section 13 stay; this plan
expands its section 12). Spike: Phase 0 ran on 2026-12-04 in the throwaway project `sample-jobs` (branch `spike/dev-console`, never
merged); its report is `/Users/patryk/orca/workspaces/wa-kit/sample-jobs/SPIKE-REPORT.md` (a local file, not in this repository; the
"Spike results" section below carries what the plan needs from it, and T19 turns each finding into a lesson).
Base: `main` at `92e6a6a1` (GatoJS `0.99.0`, `core` `0.61.4`, `gatoFormat` 14, `next` `16.5.0`, `react` `19.3.1`; written on `94a2267b`, `0.75.0`, `core` `0.59.1`,
`gatoFormat` 13, `next` `16.4.6`). Revised: 2026-12-08 (owner), see "Revision 2026-12-08" below. The repository runs
`gato-task` in strict mode (ADR-81, `npm run task:mode`). All code text, test titles and UI source strings are English; the Polish UI
strings live in `pl.json`. Rules: `CLAUDE.md` (no comments except `// WHY:`, no `any`, no nested ternaries, Zod at every input,
error class `name` as a string, Prisma only in services).

Owner approval to start the lane: 2026-12-04 (Patryk). This file is the plan only; nothing here is implemented yet.

## Revision 2026-12-08 (owner)

What landed since 2026-12-04 and what the plan now does about it:

- **Integration branch (ADR-87).** All tasks branch from and merge into `feat/devtools` (open it from `main` first). No task bumps a version; the final
  pull request `feat/devtools` into `main` bumps once (`core` minor, `gato-cli` minor, `gatoFormat` 15, `jobs` minor) and carries the release note. Every
  "Versions: `core` patch" line below therefore means "no bump in the task, listed for the final bump". CI runs on `feat/**` and on pull requests into integration branches.
- **`gatoFormat` 14 is taken** (requiresCore, #295). T17a moves 14 to 15.
- **Command error codes (ADR-88).** `runCommand` results carry `code`; a shared resolver fills `error` with the text for the request locale; commands declare
  `failureCode`, `deniedCode`, `invalidInputCode`; `checkModuleAccess` is the non-throwing denial path. T2 and T5a record the code, T5b probes `checkModuleAccess`,
  T12 shows it.
- **Suspension, last-admin guard (ADR-82, #301, #302).** `users.ban`, `users.unban`, `users.revoke-sessions`, `users.send-password-reset`, `users.set-role` exist;
  `session-gate.ts` and the closed admin paths affect the e2e flow (T16); new task T20 shows guard state.
- **ADR numbers.** 79 is free (the dev console's, still next free at merge); 77 is MCP's; 82 and 85 to 90 are taken; 83, 84 and 89 are claimed (auth methods, rate limit).
  Always take the next free number at merge.
- **Module compatibility.** Modules declare `requiresCore`; T7 and T14 show it (new).
- **Later, not tasks:** Redis and S3 connectivity (after the storage module), rate-limit counters (after the Redis limiter).
- Ratchet (#303 to #305): `mutation-gate.json` additions in T3 follow the ratchet's critical prefixes and entry-age brakes; the floor is never loosened.

## What is already done (not planned again)

- Spec Part A, `TARGET_ENV`: shipped (ADR-78, `packages/env/src/target-env.ts`, `src/__tests__/architecture/target-env-*.test.ts`).
  `resolveTargetEnv(process.env)` is exported from `@gatojs/env` and already used by `src/instrumentation.ts`.
- Spec Task 0, the spike: done (verdicts GO-WITH-CHANGES for the strip, request identity and SSE; GO for the pop-out).
- Jobs (shipped): `src/features/jobs/**`, admin page `src/app/[locale]/(app)/admin/jobs/page.tsx`. The console's Jobs tab (T18) builds on it.

## Process per task

1. `test-writer` writes the tests from the Behaviors below and shows the red run for the right reason (a missing export or a wrong
   value, never an import error). It also edits the existing test files a task names (it, not the implementer, owns every test change).
2. `.gato/phase` = `implement` in the implementer's worktree; a different agent makes the tests green and reports a wrong test.
3. Phase file removed; `test-reviewer` runs its checklist and `npm run test:mutation:task -- <changed production files> --concurrency 4`.
   Stryker's `mutate` globs (`stryker.config.json`) cover `src/shared/lib/**`, `src/features/**/services/**`, `src/features/**/contracts/**`,
   `src/app/api/**` and `scripts/lib/**`, but not `src/features/**/client/**`, `components/**` or `build/**`. So every rule that needs a
   mutation test lives in `services/`, `contracts/` or `src/shared/lib/`; the React files only render what those functions return.
   The `critical` list in `mutation-gate.json` is extended by T3 (see Risks, Q10): a surviving mutant there is killed or proposed to a
   human; an agent never adds an `allowed` entry.
4. Gates: `npm run verify`; `npm run test:integration` where a task says so; `npm run verify --prefix packages/gato-cli` where a task
   touches a manifest (`gato/modules/core.json`) or the CLI; the `gato-code-review` skill.

## Low-RAM execution (applies to every task and every worker)

The development Mac has 16 GB and runs several Orca workers.

- One heavy process at a time on the whole machine: `next build` (inside `npm run verify`, `npm run test:e2e`, the Dockerfile),
  Stryker, Playwright, `npm run verify --prefix packages/gato-cli`, a Docker build. A worker that needs one wraps it:
  `lockf /tmp/gato-heavy.lock <command>` (macOS `lockf` waits for the lock). Light work (editing, `npx vitest run <files>`, `tsc` on
  one project) needs no lock.
- Stryker always with `--concurrency 4` (`npm run test:mutation:task -- <files> --concurrency 4`); never `npm run test:mutation` (the full
  suite) in a task. Add `--checkers typescript` only when the first run reports compile errors in mutants.
- At most three workers at once, and never two on the same hot file (table below). Task branches are rebased on `main` before
  their gates; the version files (below) are the only files that conflict by construction.
- `next dev` and the e2e servers are never left running: kill them (`pkill -f "next-server"` is too broad on this machine; kill by the
  port the worker started) and say so in the report. The `dev-console` e2e project (T16) starts its own server and stops it.
- Lessons that bite here: `cli-tests-time-out-under-heavy-load` (CLI gate timeouts under load: re-run alone before concluding),
  `a-sleeping-mac-stops-orca-workers` (a long Stryker or e2e run needs the Mac awake: `caffeinate -i <command>`).

## Spike results the plan follows (spec corrections)

1. **Strip (spec 6.2).** Turbopack `resolveAlias` mapping the exact specifier `@/features/devtools/client` to the stub works, with a static
   or a lazy import. Webpack (`next build --webpack`) ignores `resolve.alias` for an `@/...` specifier: use `NormalModuleReplacementPlugin`.
   The stub keeps its marker in code that is used (`DevConsole.displayName = "__GATO_DEVTOOLS_STUB__"`); an unused exported `const` is
   tree-shaken and survives only in `.map` files.
2. **Bundle check (spec 6.4).** Scan `.js` and `.map` under both `.next/static` and `.next/server`; the Turbopack build writes the client
   source into `.map` files when the alias is off. The canary needs the stub marker in a `.js` file.
3. **Request identity (spec 6.7).** The active OpenTelemetry span gives one trace id per request in a route handler, a server component, a
   server action and a subscriber (set up through a `NodeTracerProvider` when `OTEL_EXPORTER_OTLP_ENDPOINT` is unset). A page render and
   a server action invoked from it are two requests with two trace ids; the route of a page is on the child span
   `render route (app) <route>`, not on the root.
4. **SSE (spec 6.3).** The stream and the in-memory sink survive HMR of route files and unrelated files. Editing `next.config.ts`
   restarts the dev server (the sink is new and `seq` restarts), so ids carry a sink id (epoch). A 5 s heartbeat comment was observed
   without proxy buffering; a reconnect after a recompile took 0.6 s, after a restart 5.6 s.
5. **Pop-out (spec 8.3).** `window.open` must be called inside the click handler; `null` means blocked. The pop-out page must live under
   `src/app/[locale]/` (the next-intl proxy rewrites `/x` to `/pl/x`).
6. `next.config.ts` as a function breaks `src/__tests__/next-config.test.ts` (it reads properties of the default export).

## Where the spec and the code disagree (the plan follows the right-hand column)

| #   | Spec says                                                                                               | Code today (verified)                                                                                                                                                                                                                                               | Plan                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | `wa generate`, `.wa/kit.json`, `kit/modules/core.json`, `kitFormat`, `wa doctor`                        | `npm run gato -- generate`, `.gato/state.json`, full manifest in `gato/modules/core.json` (with a stub copy `kit/modules/core.json` kept in step), `gatoFormat` 13 in `gato/gato.json` (ADR-80)                                                                     | Use the gato names everywhere. A version bump edits `gato/modules/core.json`, `kit/modules/core.json` and `.gato/state.json` together, then `npm run gato -- generate && npm run gato -- state sync`.                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| D2  | Part A (`TARGET_ENV`) and a Phase 0 are plan phases                                                     | Both done                                                                                                                                                                                                                                                           | Dropped; tasks renumbered.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| D3  | server files in `src/features/devtools/server/`                                                         | Stryker mutates only `services/`, `contracts/`, `src/shared/lib/`, `src/app/api/`                                                                                                                                                                                   | Server logic goes to `src/features/devtools/services/` so the mutation gate and the `critical` prefix reach it. The folder holds no `queries/` or `"use server"` file, so the entrypoint guard test does not apply.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| D4  | `flag()` for `GATO_DEVTOOLS`, "blank means unset"                                                       | `flag()` in `packages/env/src/fragments.ts` maps blank to `false`                                                                                                                                                                                                   | A tri-state field (blank is `undefined`, else `true`/`false`) written like `readOnlyField` in `src/features/jobs/env.ts`; read through `readDevtoolsEnv()` like `readJobsEnv()`, not through `env.*`.                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| D5  | gate: `GATO_DEVTOOLS ?? TARGET_ENV === "local"`, `GATO_DEVTOOLS=true` works on any non-local dev server | The same, but a dev server with `TARGET_ENV=production` would be allowed                                                                                                                                                                                            | Tightened: `TARGET_ENV=production` is always off, whatever `GATO_DEVTOOLS` says (production is absent, not hidden).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| D6  | "the route handlers' `isModuleEnabled` is covered by `guardDevtoolsRequest`"                            | `scripts/lib/architecture/module-entry-points.ts` (`MODULE_GUARD_SOURCES`) recognises only `requireModuleAccess`, `requireModuleEnabled`, `isModuleEnabled`, `runCommand` imported from their own modules                                                           | Every route handler's first statement is a literal `isModuleEnabled("devtools")` check; `guardDevtoolsRequest` comes after it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| D7  | the probe reads the cookie through `headers()`                                                          | In Next 16 `headers()` is async, and `devtoolsProbe.record` is synchronous                                                                                                                                                                                          | `seq` is assigned synchronously, the session is attributed asynchronously, and every reader awaits `collector.settled()` first (T6). `ConsoleSlot` binds the page's request id to the session (T4/T6); a request-id map attributes entries from places with no request scope.                                                                                                                                                                                                                                                                                                                                                                         |
| D8  | unattributed entries only for callers from a loopback address                                           | Route handlers do not expose the peer address; Next 16.4.6 copies the socket address into `x-forwarded-for` only when the client sent none (`??=` in `base-server.js`), so a direct client can spoof it and `Host` is client-supplied too                           | Loopback (`isLoopbackRequest`, T6) needs positive evidence from both sides: the `Host` names `localhost`, `127.0.0.1` or `[::1]` AND `x-forwarded-for` (the socket address Next fills in) is a single loopback address. A missing, multi-entry or non-loopback `x-forwarded-for` means not loopback (fail closed). Verified: Next 16.4.6 fills the header from the socket only when the client sent none. Assumed, to be checked by T8 step one: a route handler's `Request` carries that header in `next dev`. Not defended: a client that reaches the dev server and sends both `Host: localhost` and `X-Forwarded-For: 127.0.0.1` itself (see Q3). |
| D9  | the Context tab shows the organization name                                                             | Reading a name is a domain query, which must go through `getOrgContext()`; the console routes carry no user session                                                                                                                                                 | No Prisma anywhere under `src/features/devtools/**` (an architecture test enforces it, T4). The Context tab shows ids only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| D10 | shared redaction list `src/shared/lib/redaction/sensitive-keys.ts` "replaces" the jobs one              | `src/shared/lib/jobs/sensitive-keys.ts` is a regex (`password\|secret\|token\|apikey\|api_key\|authorization\|cookie\|session`), exported from `@/shared/lib/jobs`; `src/features/audit-logs/services/redact.ts` has its own list (`privatekey`, `hashedkey` extra) | T1 adds the shared list (union, keys normalised by lower-casing and dropping `_` and `-`); the jobs file re-exports `isSensitiveKey` from it and keeps exporting `SENSITIVE_KEY_PATTERN`; audit keeps its own `redact.ts`. The jobs registry check becomes slightly stricter (`hashedKey`, `privateKey`, `api-key` are now flagged): release note.                                                                                                                                                                                                                                                                                                    |
| D11 | messages in `src/features/devtools/i18n/{pl,en}.json`                                                   | `src/i18n/request.ts` loads `moduleMessages` of every enabled module, and the generator finds `i18n/<locale>.json`; the messages reach production pages                                                                                                             | Console strings live in `src/features/devtools/client/messages/{pl,en}.json` (no `i18n/` folder), loaded by the client entry through a nested `NextIntlClientProvider`, so they are stripped with the client. A parity test replaces `i18n-keys-exist-in-every-locale` for them (T11a).                                                                                                                                                                                                                                                                                                                                                               |
| D12 | the second hint of 7.3: "a subscriber of an event no enabled module emits"                              | `registryProblems` in `src/shared/lib/events/event-bus.ts` fails startup with `unknown event: ... (subscriber ...)`                                                                                                                                                 | Dropped; it cannot happen. The one hint is "two contributions with the same priority in one slot".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| D13 | tenant-scope probe records "model and operation per query"                                              | `guardTenantQuery` in `src/shared/lib/tenant-scope/tenant-scope-extension.ts` sees every query                                                                                                                                                                      | Only refusals (`TenantScopeError`, including job-scope reasons) and `withoutTenantScope` bypasses are recorded; per-query data comes from the Prisma `query` entries (T10). Per-query model entries would double the volume for no new information.                                                                                                                                                                                                                                                                                                                                                                                                   |
| D14 | "`users.invite` with a redacted field" in the dev e2e                                                   | `inviteUserSchema` (`src/features/users/contracts/user-account.schemas.ts`) has no secret-looking field                                                                                                                                                             | The e2e asserts the command, its events and its input; redaction is proven by T1/T6 unit tests.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| D15 | docs in `docs/21*`, ADR-78 and ADR-79                                                                   | ADR-78 is TARGET_ENV (shipped); 79 is free, 82 and 85 to 90 are taken, 83, 84 and 89 are claimed (auth methods, rate limit); `docs/19*` is jobs, `20` is unused                                                                                                     | One ADR (the dev console) takes 79 if still free at merge, else the next free number; docs stay `docs/21-dev-console.md` and `docs/21b-dev-console-usage.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

## How the console is gated, kept out of production, and proven absent

Exact rules (T3, T4, T8 implement them; T16 proves them on built servers):

1. **Compile-time constant.** `isDevtoolsEnabled()` (`src/features/devtools/services/enabled.ts`) and `ConsoleSlot` start with a literal
   `process.env.NODE_ENV === "development"`. Next replaces it at build time, so it is `false` in every `next build` output whatever
   the runtime environment says.
2. **Runtime rules** (only reached in a dev server): the `devtools` module is enabled (`isModuleEnabled("devtools")`, off with
   `modules.devtools.enabled: false` in `src/gato.config.ts`), `TARGET_ENV` is not `production`, and
   `GATO_DEVTOOLS === true || (GATO_DEVTOOLS === undefined && TARGET_ENV === "local")`. Truth table in T3.
3. **Client code is replaced, not hidden.** The only entry to `src/features/devtools/client/**` is the specifier
   `@/features/devtools/client`. For `PHASE_PRODUCTION_BUILD`, `next.config.ts` maps it to `client/stub.tsx`: `turbopack.resolveAlias` plus,
   for `next build --webpack`, a `NormalModuleReplacementPlugin`. An architecture test fails on any other import of `client/**`
   (T4). Module tabs (T17) reach the browser only through `src/devtools.generated.ts`, imported only from inside `client/`, so they
   are replaced with it.
4. **Server code that remains in a production build is dead by construction.** The route handlers and services are part of the
   core module, so they ship; every handler returns the same `404` before doing anything (`isModuleEnabled` first, then the constant
   in `isDevtoolsEnabled()`); `ConsoleSlot` renders `null`; the instrumentation and Prisma branches sit behind the same constant.
   Nothing under `src/features/devtools/**` imports Prisma. Physical absence of the routes was weighed and not planned (Risks, Q1).
5. **Proof, three layers.** (a) `scripts/check-devtools-stripped.ts` after every `next build`: fails when the client marker
   `__GATO_DEVTOOLS_CLIENT__` or a non-stub `client/` module appears in `.js` or `.map` under `.next/static` or `.next/server`, and refuses a "clean"
   result when it cannot find the stub marker in a `.js` file; it runs in `npm run verify`, in `npm run test:e2e` and in the `Dockerfile`
   builder stage, so the published image is checked (T4). (b) Per-route unit tests with `NODE_ENV=production`, with every switch on,
   expect `404` (T8). (c) The built e2e servers run with `GATO_DEVTOOLS=true` and assert no button in the DOM and `404` on
   `snapshot`, `stream`, `entries`, `session` and `/gato-devtools` (T16).
   What is not proven: a built server started with `TARGET_ENV=local` (the constant already rules it out; covered by unit tests only).

## Waves, dependencies and lanes

| Task | Title                                          | Depends on         | Hot files it owns                                                                                                                    |
| ---- | ---------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| T1   | Shared redaction                               | none               | `src/shared/lib/redaction/`, `src/shared/lib/jobs/sensitive-keys.ts`                                                                 |
| T2   | Probe and entry contracts                      | none               | `src/shared/lib/devtools/`                                                                                                           |
| T3   | Module skeleton and visibility gate            | none               | `gato/modules/core.json`, `.gato/state.json`, generated registries, `.env.example`, `src/test/core-modules.ts`, `mutation-gate.json` |
| T4   | Mount, strip and bundle check                  | T3                 | `next.config.ts`, `package.json`, `Dockerfile`                                                                                       |
| T5a  | Probe sites: commands, events, tenant scope    | T2                 | `run-command.ts`, `event-bus.ts`, `tenant-scope-extension.ts`                                                                        |
| T5b  | Probe sites: context, permissions              | T2                 | `org-context.ts`, `permissions.ts`, `require-module-access.ts`                                                                       |
| T5c  | Probe sites: slots, overrides                  | T2                 | `slot.tsx`, `client-slot.tsx`, `overridable.tsx`, `override-error-boundary.tsx`, `slot-access.ts`                                    |
| T6   | Collector, sessions, sink                      | T1, T2, T3         | `src/features/devtools/services/{collector,sink,sessions}*`                                                                          |
| T7   | Snapshot builder                               | T3                 | `services/snapshot.ts`                                                                                                               |
| T8   | Routes, guard, stream                          | T6, T7             | `src/app/api/gato/devtools/**`, `services/guard.ts`                                                                                  |
| T9   | Telemetry: spans, logs, request identity       | T6                 | `src/instrumentation.ts`                                                                                                             |
| T10  | Database probe and hints                       | T2, T6             | `src/shared/lib/prisma.ts`                                                                                                           |
| T11a | Shell: button, panel, shortcut, logo           | T4                 | `client/**` (except stream), `src/components/ui/sonner.tsx`, `NOTICE`                                                                |
| T11b | Stream client and entry store                  | T8, T10, T11a      | `client/use-entries.ts`, `client/store*`                                                                                             |
| T12  | Tabs: Commands, Events, Context, Permissions   | T5a, T5b, T11b     | `client/tabs/{commands,events,context,permissions}/`                                                                                 |
| T13  | Tabs: Database, Requests, Logs                 | T9, T10, T11b      | `client/tabs/{database,requests,logs}/`                                                                                              |
| T14  | Tabs: Modules, Slots and overrides             | T5c, T7, T11b      | `client/tabs/{modules,slots}/`                                                                                                       |
| T15  | Pop-out                                        | T11b               | `src/app/[locale]/gato-devtools/`, `client/popout*`                                                                                  |
| T16  | Proof: production and dev e2e                  | T8, T11b, T12, T15 | `e2e/**`, `playwright.config.ts`, workflows                                                                                          |
| T17a | `gato-cli`: devtools tab generator and catalog | T3                 | `packages/gato-cli/**`, `gato/gato.json`, `.gato/bin/gato.mjs`                                                                       |
| T17b | Module tabs runtime                            | T11a, T17a         | `contracts/devtools-tabs.ts`, `client/tabs/module-tabs*`                                                                             |
| T18  | Jobs tab (milestone 2)                         | T17b               | `src/features/jobs/devtools*`                                                                                                        |
| T20  | Guard state in the Context tab (new)           | T11b, T12          | `client/tabs/context/guard-state*`, `src/features/devtools/services/guard-state.ts`                                                  |
| T19  | Docs, ADR, lessons                             | all of milestone 1 | `docs/**`, `AGENTS.md`, skill `gato-extend`                                                                                          |

Readiness waves (three workers at most; pick by the critical path first):

| Wave | Tasks                                | Notes                                                                                                                                             |
| ---- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | T1, T2, T3                           | disjoint files                                                                                                                                    |
| 2    | T4, T6, T5a, then T5b, T5c, T7, T17a | T6 and T4 first (critical path)                                                                                                                   |
| 3    | T8, T9, T10, T11a                    | T8 first                                                                                                                                          |
| 4    | T11b, T17b                           |                                                                                                                                                   |
| 5    | T12, T13, T14, T15                   | each tab group only replaces its own `client/tabs/<name>/` files; `client/tabs/index.ts` (the registry with nine placeholders) is created by T11a |
| 6    | T16, T20, T18                        | T18 is milestone 2                                                                                                                                |
| 7    | T19                                  |                                                                                                                                                   |

Critical path: T3, T6, T8, T11b, T12, T16, T19 (T20 runs after T12 and before T19). Tasks merge into `feat/devtools` with no version bump (ADR-87); the final pull request bumps once (see "Revision 2026-12-08"). Other lanes:
the merged suspension and last-admin work (`runCommand`, `command-errors.ts`, `users` commands, `session-gate.ts`), the `docs/auth-methods`, storage and Redis rate-limit plans (`src/shared/lib/auth/index.ts`) touch
`src/shared/lib/events/core-events.ts`, `src/shared/lib/auth/index.ts`, `src/shared/lib/commands/*` and command files; `run-command.ts` (T5a) and `org-context.ts` and `require-module-access.ts` (T5b) are shared hot files with the error-code work, so rebase `feat/devtools` on `main` before T5a and T5b; the coordinator
runs `git diff --name-only origin/main...<branch>` against the hot-file column before starting T5a, T5b and T9.

---

## T1. Shared redaction

**Branch:** `feat/devtools-redaction` · **Depends on:** none · **Parallel with:** T2, T3 · **Versions:** `core` patch.

**Status:** done (merged into `feat/devtools`)

Seams (all named exports, pure, no imports from Next or React):

- `src/shared/lib/redaction/sensitive-keys.ts`: `SENSITIVE_KEY_FRAGMENTS: readonly string[]` = `password`, `secret`, `token`, `apikey`,
  `authorization`, `cookie`, `session`, `privatekey`, `hashedkey`; `normalizeKey(key: string): string` (lower-case, remove every `_` and `-`);
  `isSensitiveKey(key: string): boolean` (the normalised key contains a fragment).
- `src/shared/lib/redaction/redact.ts`: `REDACTED = "[REDACTED]"`;
  `REDACTION_LIMITS = { maxDepth: 6, maxArrayItems: 50, maxStringLength: 2000, maxEntryBytes: 32768 }`;
  `interface RedactOptions { secretValues?: ReadonlyMap<string, string> }` (value to variable name);
  `redact(value: unknown, options?: RedactOptions): unknown` (a JSON-safe copy, never mutates its input);
  `secretValuesFromEnv(env: Record<string, string | undefined>): Map<string, string>` (variables whose name is sensitive or is
  `DATABASE_URL`, value at least 8 characters, so `"1"` or `"true"` never redacts every string);
  `capEntryBytes(value: unknown): unknown` (returns `"[TRUNCATED]"` when the UTF-8 byte length of `JSON.stringify(value)`, measured with `new TextEncoder().encode(json).length` so it also runs in the browser, is greater than `maxEntryBytes`; `.length` counts UTF-16 code units and under-counts multibyte text).
- `src/shared/lib/jobs/sensitive-keys.ts` keeps `SENSITIVE_KEY_PATTERN` and re-exports `isSensitiveKey` from the shared module.

### Behaviors

1. `redact({ user: { apiKey: "k", name: "Ann" } })` is `{ user: { apiKey: "[REDACTED]", name: "Ann" } }`. Keys `API_KEY`, `api-key`, `hashedKey`,
   `sessionToken`, `Authorization`, `x_secret` are redacted at any depth, inside arrays of objects too; `keyboard` and `name` are not.
2. `redact("Bearer eyJhbGciOi.eyJzdWIi.sig")` is `"Bearer [REDACTED:JWT]"`; `redact("eyJa.eyJb")` (two segments) is unchanged.
3. With `secretValues = new Map([["s3cr3t-value-123", "BETTER_AUTH_SECRET"]])`: `redact("s3cr3t-value-123", { secretValues })` is
   `"[REDACTED:BETTER_AUTH_SECRET]"`, also for a nested string; the value is replaced wherever it occurs inside a longer string:
   `"request failed: s3cr3t-value-123 rejected"` is `"request failed: [REDACTED:BETTER_AUTH_SECRET] rejected"`, two occurrences are both replaced, and a string without the value is unchanged.
   Values are matched longest first in one pass (a value that contains another is replaced as a whole, and the inserted marker is never rescanned), and secret-value redaction runs before the string length limit, so a secret cut by the 2000-character limit never leaves a prefix behind.
   `secretValuesFromEnv({ BETTER_AUTH_SECRET: "s3cr3t-value-123", DATABASE_URL: "postgres://u:p@localhost/db", APP_URL: "http://localhost:3000", API_KEY_PEPPER: "x" })`
   has exactly the first two keys (`APP_URL` is not sensitive, `x` is shorter than 8).
4. `redact("postgres://app:pw@localhost:5432/x")` is `"postgres://[REDACTED]@localhost:5432/x"`; a URL without user info is unchanged.
5. An array of 60 numbers becomes its first 50 items plus `"[TRUNCATED 10]"`; 50 stay 50. A string of 2005 characters becomes its first 2000
   plus `"[TRUNCATED 5]"`. Nesting: `{ a: { b: { c: { d: { e: { f: { g: { h: 1 } } } } } } } }` becomes
   `{ a: { b: { c: { d: { e: { f: { g: "[MAX_DEPTH]" } } } } } } }`.
6. `Date` becomes its ISO string, `bigint` its decimal string, `Error` `{ name, message }`, a function `"[Function]"`, a circular reference
   `"[Circular]"`, a `Map` an object, a `Set` an array. The input object is not mutated.
7. `capEntryBytes({ text: "x".repeat(40000) })` is `"[TRUNCATED]"`; a 100-byte object is returned as is. Multibyte: `{ text: "漢".repeat(12000) }` (about 12 000 UTF-16 units but 36 000 UTF-8 bytes) is `"[TRUNCATED]"`;
   `{ text: "漢".repeat(10000) }` (30 000 bytes) is returned as is; an object of exactly 32 768 bytes is returned as is, one of 32 769 is truncated.
8. Property (`test.prop`): for any generated JSON value within the limits and any sensitive key at any depth, the output holds `"[REDACTED]"`
   at that path and the original sensitive value (generated as a unique string of at least 8 characters that is not the marker and does not occur in any other field of the input) nowhere in the output; other fields keep their values; `redact(redact(x))` equals `redact(x)` for inputs within the limits (outside them the truncation marker
   is itself an item, so idempotence is claimed only inside them).
9. Jobs: `isSensitiveKey("hashedKey")`, `("api-key")`, `("privateKey")` are `true`; the registry check in `src/shared/lib/jobs/registry.ts` still
   reports `payload key password looks sensitive`.

### Security rules

Redaction is a total function with a safe default: an unknown value type becomes a marker, never its `toString()`; the only I/O is none.

### Mutations to kill

Key normalisation dropped (`API_KEY` passes); `includes` turned into `startsWith`; a fragment removed (`session`, `hashedkey`); the JWT rule
requiring only two segments; secret-value redaction skipped for nested strings or limited to whole-string equality; shortest-first matching; the length limit applied before secret redaction; the 8-character floor removed; array limit 51 or 49;
depth limit off by one; the input mutated in place; `capEntryBytes` using `>=` or measuring `.length` instead of bytes; string truncation applied before secret redaction (a secret cut in half escapes).

Docs: none here (T19). Generated files: none.

## T2. Probe and entry contracts

**Branch:** `feat/devtools-probe` · **Depends on:** none · **Parallel with:** T1, T3 · **Versions:** `core` patch.

**Status:** done (merged into `feat/devtools`)

Seams (the files have no imports at all, so they are client-safe and worker-safe; `scripts/lib/architecture/worker-graph.ts` already forbids
`next/*` in the worker graph):

- `src/shared/lib/devtools/probe.ts`: `DEVTOOLS_SINK_KEY = Symbol.for("gatojs.devtools.sink")`;
  `interface DevtoolsSink { record(kind: string, data: unknown): void }`;
  `installDevtoolsSink(sink: DevtoolsSink, onError: (kind: string) => void): void`; `removeDevtoolsSink(): void`;
  `devtoolsProbe = { isActive(): boolean; record(kind: string, build: () => unknown): void }`. The sink and `onError` live on
  `globalThis[DEVTOOLS_SINK_KEY]` as one object (the pattern `BYPASS_STORE_KEY = Symbol.for("gatojs.tenant-scope.bypass")` in `tenant-scope-extension.ts` uses, so duplicated module
  copies in separate server chunks share it).
- `src/shared/lib/devtools/kinds.ts`: `DEVTOOLS_KINDS = ["command","event","context","permission","query","tenant-scope","request","log","slot","override"] as const`,
  `isCoreKind(kind: string): boolean`, `DevtoolsEntry` (`{ seq: number; at: string; session: string | null; requestId: string | null; page: string | null; kind: string; module: string | null; durationMs: number | null; data: unknown }`)
  and one data interface per core kind, the contract every probe site and every tab uses:
  - `CommandEntryData { key; module; access: "module" | "global-admin" | "session"; permission: string | null; input: unknown; confirmationPassed: boolean; serviceMode: boolean; steps: { name: string; durationMs: number; changed?: boolean }[]; success: boolean; code: string | null; error: string | null; thrown: { name: string; message: string } | null; failedAt: string | null; organizationId: string | null; userId: string | null }`
    (step names: `module-enabled`, `declared`, `session`, `confirmation`, `parse`, `permission`, `hook:<id>`, `reparse`, `organization`, `run`, `event:<name>`);
  - `EventEntryData { name; organizationId; actorUserId; serviceMode; payload: unknown; depth: number; rejected: "unknown-event" | "invalid-payload" | "depth-exceeded" | null; subscribers: { id: string; module: string; durationMs: number; outcome: "ok" | "error" | "queued"; error?: { name: string; message: string }; job?: string }[] }`;
  - `ContextEntryData { outcome: "ok" | "no-organization"; userId: string | null; organizationId: string | null; orgRole: string | null; userRole: string | null; serviceMode: boolean }`;
  - `PermissionEntryData { source: "can" | "canAccessModule" | "requireModuleAccess" | "checkModuleAccess"; key: string; userRole: string; orgRole: string | null; allowed: boolean; reason: "global-admin" | "default-roles" | "no-org-role" | "module-public" | "module-roles" | "admin-only" | "multi-org-roles" | "unknown-permission" | "module-unknown" }`;
  - `QueryEntryData { sql: string; durationMs: number; target: string | null; params?: unknown }`;
  - `TenantScopeEntryData { model: string; operation: string; outcome: "refused" | "bypass"; reason: string | null }`;
  - `RequestEntryData { method: string; path: string; route: string | null; status: number | null; type: "page" | "rsc" | "action" | "route-handler" | "other"; actionId: string | null }`;
  - `LogEntryData { level: "debug" | "info" | "warn" | "error"; message: string; attributes: Record<string, unknown> }`;
  - `SlotEntryData { slot: string; contributions: { id: string; rendered: boolean; reason: "module-disabled" | "not-visible" | "roles" | "load-failed" | null }[] }`;
  - `OverrideEntryData { handle: string; source: string | null; outcome: "applied" | "core" | "fallback" }`.
- A module's own kinds are `<moduleKey>.<name>` (a dot); core kinds have none.

### Behaviors

1. No sink: `devtoolsProbe.record("command", build)` returns `undefined` and `build` is never called; `isActive()` is `false`.
2. With a sink: `build` is called once, `sink.record` once with `("command", <the built value>)`; `isActive()` is `true`; after `removeDevtoolsSink()` both are back to 1.
3. A sink whose `record` throws: the caller gets no error; `onError` is called once with `"command"` however many times it throws; a throw for
   kind `"event"` calls `onError("event")` once. A `build` that throws behaves the same.
4. Two copies of the module (`vi.resetModules()` between imports) share the sink.
5. `isCoreKind("tenant-scope")` is `true`; `isCoreKind("jobs.enqueue")` and `isCoreKind("nope")` are `false`.
6. Architecture test `src/__tests__/architecture/devtools-probe-stays-isomorphic.test.ts`: `probe.ts` and `kinds.ts` contain no `import` or `require`.
   (The file is under `src/__tests__/architecture/**`, already owned by `core`.)

### Security rules

The probe never changes the caller: it swallows its own errors, hands the sink what the thunk built (the call sites build copies, T5), and the
thunk is not called when no sink exists, so nothing is copied or redacted in production.

### Mutations to kill

Thunk called eagerly; a sink error rethrown; `onError` called every time or never; the global key a local `Symbol()`; `isActive()` always `true`;
`isCoreKind` accepting any string.

Generated files: none. Docs: none.

## T3. Module skeleton and visibility gate

**Branch:** `feat/devtools-module` · **Depends on:** none · **Parallel with:** T1, T2 · **Versions:** `core` minor (first to merge).

**Status:** done (merged into `feat/devtools`)

Seams:

- `src/features/devtools/module.ts`: `defineModule({ key: "devtools", public: true, nav: [], routePrefixes: ["/gato-devtools"] })`.
- `src/features/devtools/env.ts`: `interface DevtoolsEnv { GATO_DEVTOOLS: boolean | undefined; GATO_DEVTOOLS_SQL_PARAMS: boolean }`; `envSchema`;
  `readDevtoolsEnv(source: Record<string, string | undefined> = process.env): DevtoolsEnv` (throws a Zod error like `readJobsEnv`).
  `GATO_DEVTOOLS`: blank is `undefined`, else trimmed lower-case `true`/`false`, anything else fails with `must be one of true, false`.
  `GATO_DEVTOOLS_SQL_PARAMS`: `flag()`.
- `src/features/devtools/services/enabled.ts`: `isDevtoolsEnabled(): boolean`. It reads `process.env.NODE_ENV` as a literal expression (a variable
  would not be inlined), `isModuleEnabled("devtools")`, `resolveTargetEnv(process.env)` and `readDevtoolsEnv()` through `safeParse` (an invalid
  value means `false`; startup validation already stops the app on it through `moduleEnvSchemas`).
- `src/features/devtools/extension-points.json`: `{ "stability": "experimental", "description": "Development-only console showing commands, events, queries and requests of the running app" }`.
- `gato/modules/core.json` `files` gains `src/features/devtools/**`, `src/app/api/gato/devtools/**`, `src/app/[locale]/gato-devtools/**`;
  `kit/modules/core.json` version in step; `.gato/state.json` through `npm run gato -- state sync` after `npm run gato -- generate`
  (the generator registers every `src/features/<name>/` named in a manifest glob, `packages/gato-cli/src/generate/index.ts`).
- `.env.example` (core part, after `TARGET_ENV`): `GATO_DEVTOOLS=` and `GATO_DEVTOOLS_SQL_PARAMS=false` with a two-line explanation.
- `src/test/core-modules.ts`: `CORE_MODULE_KEYS` gains `"devtools"` (after `"dashboard"`). The test-writer runs the whole `npm test` and lists every
  fixture that hard-codes the module list (lesson `a-new-kit-module-reaches-core-fixtures`: `generated-registries-apply-config.test.ts`,
  `src/__tests__/env-example.test.ts`, `src/__tests__/instrumentation.test.ts`, selfhost and example-env fixtures); the implementer fixes
  non-test fixtures, the test-writer the tests.
- `mutation-gate.json` `critical` gains `src/features/devtools/services/` and `src/shared/lib/redaction/` (a tightening only; flagged in the PR body for the owner, Q10). The mutation ratchet (#303 to #305) never loosens the floor and has its own critical prefixes and entry-age brakes: run `npm run test:mutation:gate` after the edit and make no other change to the floor files.

### Behaviors (`isDevtoolsEnabled`, `NODE_ENV` stubbed with `vi.stubEnv`, module enabled unless stated)

| NODE_ENV    | TARGET_ENV              | GATO_DEVTOOLS | Result                                                                             |
| ----------- | ----------------------- | ------------- | ---------------------------------------------------------------------------------- |
| development | `local`                 | unset         | `true`                                                                             |
| development | unset (derived `local`) | unset         | `true`                                                                             |
| development | `local`                 | `false`       | `false`                                                                            |
| development | `staging`               | unset         | `false`                                                                            |
| development | `staging`               | `true`        | `true`                                                                             |
| development | `e2e`, `ci`, `test`     | unset         | `false`                                                                            |
| development | `production`            | `true`        | `false` (D5)                                                                       |
| production  | `local`                 | `true`        | `false`                                                                            |
| test        | `local`                 | unset         | `false`                                                                            |
| development | `local`                 | `yes`         | `false` (and `readDevtoolsEnv` throws `GATO_DEVTOOLS: must be one of true, false`) |

Also: module disabled through `gatoConfig` (`modules.devtools.enabled: false`) with the first row's environment is `false`;
`readDevtoolsEnv({})` is `{ GATO_DEVTOOLS: undefined, GATO_DEVTOOLS_SQL_PARAMS: false }`; `readDevtoolsEnv({ GATO_DEVTOOLS: " TRUE ", GATO_DEVTOOLS_SQL_PARAMS: "true" })`
is `{ true, true }`; `.env.example` passes `src/__tests__/architecture/env-example-passes-validation.test.ts`; `moduleByKey("devtools")` is the module above.

### Security rules

The gate is the first of the layers in "How the console is gated". It must be the single definition: T4, T8, T9 and T15 call it, nothing re-derives it.

### Mutations to kill

The `NODE_ENV` operand dropped or inverted; `production` allowed with the flag; the `TARGET_ENV === "local"` default turned into
"any non-production"; `GATO_DEVTOOLS=false` ignored; the module check dropped; a parse failure treated as `true`.

Versions and generated files: `core` minor; `src/modules.generated.ts`, `src/modules.data.generated.ts`, `src/server-registry.generated.ts`,
`src/modules.client.generated.ts`, `src/extension-points.generated.ts` and `EXTENSION_POINTS.md` regenerate (the `devtools` row appears under
"Modules"); `.gato/state.json` hashes. Gates add `npm run verify --prefix packages/gato-cli` (ownership test, lesson
`a-new-file-needs-an-owner-only-the-cli-gate-checks`) and `npm run gato -- doctor --files`.

## T4. Mount, strip and bundle check

**Branch:** `feat/devtools-strip` · **Depends on:** T3 · **Versions:** `core` patch.

**Status:** done (merged into `feat/devtools`)

Seams:

- `src/features/devtools/client/index.ts` (the one entry): `export { DevConsole } from "./dev-console"; export type { DevConsoleProps } from "./dev-console";`.
  `DevConsoleProps = { targetEnv: string; locale: string }`. `client/dev-console.tsx` (`"use client"`) renders, in this task, only
  `<button data-gato-devtools-button aria-label="Open GatoJS dev console" />` and carries `DevConsole.displayName = "__GATO_DEVTOOLS_CLIENT__"` (used
  code, spike finding 2). T11a replaces its body.
- `src/features/devtools/client/stub.tsx`: same value export names as the entry (`DevConsole`), renders `null`, `DevConsole.displayName = "__GATO_DEVTOOLS_STUB__"`.
- `src/features/devtools/slots.ts`: `defineContribution("app.root", { id: "devtools.console", priority: 900, component: () => import("./components/console-slot") })`.
- `src/features/devtools/components/console-slot.tsx` (server component): `ConsoleSlot({ locale }: SlotContext<"app.root">)` returns `null` unless
  `process.env.NODE_ENV === "development" && isDevtoolsEnabled()`, else `<DevConsole targetEnv={resolveTargetEnv(process.env)} locale={locale} />`
  imported from `@/features/devtools/client`. It reads no session (the `app.root` rule in `EXTENSION_POINTS.md`) and, when enabled, calls
  `bindRequestToSession` (a stub function in this task, implemented by T6, D7).
- `src/features/devtools/build/strip-client.ts` (pure; relative imports only, because `next.config.ts` cannot resolve `@/`):
  `DEVTOOLS_CLIENT_SPECIFIER = "@/features/devtools/client"`, `DEVTOOLS_STUB_PATH = "./src/features/devtools/client/stub.tsx"`,
  `withDevtoolsStripped(config: NextConfig, rootDir: string): NextConfig` merging `turbopack.resolveAlias` (keeping next-intl's entries) and a
  `webpack` hook that calls the previous hook and pushes `new options.webpack.NormalModuleReplacementPlugin(/^@\/features\/devtools\/client$/, path.resolve(rootDir, DEVTOOLS_STUB_PATH))`.
- `next.config.ts`: `export default function config(phase: string): NextConfig` returning `withDevtoolsStripped(base, process.cwd())` when
  `phase === PHASE_PRODUCTION_BUILD` (from `next/constants`), else `base` (`withNextIntl(nextConfig)` as today).
- `scripts/lib/check-devtools-stripped.ts`: `checkDevtoolsStripped(buildDir: string): { ok: boolean; problems: string[] }`; the CLI wrapper
  `scripts/check-devtools-stripped.ts` prints each problem and exits `1` when not ok. `package.json`: script `check:devtools-stripped`; `verify`
  runs it right after `npm run build`; `test:e2e` runs it after its `npm run build`; `Dockerfile` builder stage runs `RUN npm run check:devtools-stripped`
  after `RUN npm run build` (the builder installs dev dependencies, `npm ci` in the `deps` stage).
- Architecture tests in `src/__tests__/architecture/`: `devtools-client-entry-only.test.ts` (no file outside `src/features/devtools/client/` imports a path
  containing `features/devtools/client` other than the exact specifier `@/features/devtools/client`, and only `components/console-slot.tsx` and,
  from T15, `src/app/[locale]/gato-devtools/page.tsx` import it), `devtools-stub-matches-entry.test.ts` (the stub and the entry export the same
  value names), `devtools-reads-no-prisma.test.ts` (nothing under `src/features/devtools/` imports `@/shared/lib/prisma` or `@/generated/prisma`; D9).
- Existing tests updated by the test-writer: `src/__tests__/next-config.test.ts` (calls the function), `src/__tests__/architecture/next-config-agent-rules.test.ts`
  if it reads the default export, `src/__tests__/architecture/client-bundles-stay-server-free.test.ts` fixture if it lists client entries.

### Behaviors

1. `config("phase-production-build")` has `turbopack.resolveAlias["@/features/devtools/client"] === "./src/features/devtools/client/stub.tsx"` and keeps
   `serverExternalPackages` equal to `["bullmq", "ioredis"]` and every alias `next-intl` set; `config("phase-development-server")` has no such alias;
   `config("phase-production-server")` and `config("phase-export")` have none.
2. The `webpack` hook of the production config pushes exactly one `NormalModuleReplacementPlugin` whose regexp matches `"@/features/devtools/client"`
   and does not match `"@/features/devtools/client/stub"`, `"@/features/devtools/clients"` or `"x@/features/devtools/client"`; the previous hook is still called.
3. `ConsoleSlot({ locale: "pl" })` with `NODE_ENV=development`, `TARGET_ENV=local` renders the `DevConsole` element with `targetEnv: "local"` and
   `locale: "pl"`; with `NODE_ENV=production`, with `GATO_DEVTOOLS=false`, or with the module disabled it returns `null`. The stub renders `null` and its
   `displayName` is `__GATO_DEVTOOLS_STUB__`.
4. `checkDevtoolsStripped` on fixture directories: clean (stub marker in `.next/static/chunks/a.js`, nothing else) is `{ ok: true, problems: [] }`;
   `__GATO_DEVTOOLS_CLIENT__` in `.next/static/chunks/b.js` is `{ ok: false, problems: [".next/static/chunks/b.js: contains __GATO_DEVTOOLS_CLIENT__"] }`;
   the marker only in `.next/server/chunks/c.js.map` is reported the same way; a `.map` whose `sources` hold `src/features/devtools/client/dev-console.tsx`
   is reported (`.../client/stub.tsx` is not); no stub marker in any `.js` (a map-only hit does not count) is
   `problems: ["devtools check found no stub marker; refusing to report a clean build"]`; a missing `.next` is `problems: [".next not found; run next build first"]`.
5. Real runs, recorded in the PR body with the grep counts as the spike did: `npm run build` then `npm run check:devtools-stripped` exits `0`; with the alias
   removed on purpose (a local experiment, not committed) it exits `1` naming files. `npm run build -- --webpack` (once, locally) exits `0` too. Run once by the
   implementer under `lockf`.

### Security rules

Sections 1 to 4 and 5(a) of "How the console is gated". The entry specifier is exact: an importer writing `@/features/devtools/client/index` would
escape the alias, which is why the architecture test allows nothing else.

### Mutations to kill

The alias key changed or dropped; the webpack regexp unanchored (`localhost.evil`-style prefix or suffix matches); the phase check inverted;
the canary removed; `.map` scanning skipped; the scan limited to `.next/static`; the stub's own path reported as a leak; a missing `.next` treated as clean;
`ConsoleSlot` without the `NODE_ENV` operand.

Versions and generated files: `core` patch (`next.config.ts`, `package.json`, `Dockerfile`, `scripts/**` are core files); no generator change; no new
generated file. Docs: T19.

## T5a. Probe sites: commands, events, tenant scope

**Branch:** `feat/devtools-probes-commands` · **Depends on:** T2 · **Parallel with:** T5b, T5c · **Versions:** `core` patch. All three files are

**Status:** done (merged into `feat/devtools`)
`critical` (`src/shared/lib/commands/`, `src/shared/lib/events/`, `src/shared/lib/tenant-scope/`).

Seams (edits only; no new public API):

- `src/shared/lib/commands/run-command.ts`: `runCommand` creates a trace only when `devtoolsProbe.isActive()` (otherwise a shared no-op), times each
  step of `execute` (the steps listed in `CommandEntryData`), and records `command` once, after `execute` returns or throws (the catch path records
  `thrown` and `failedAt`, then still returns `handleCommandError(...)` as today). The recorded `input` is the first parse result; hooks are named by
  `entry.hook.id` (`RegisteredCommandHook.hook.id` in `define-command.ts`); `changed: true` when a hook returned a new object. Events are emitted after `run`
  by `emitEvent`, so the `event:<name>` steps are timed around each `emitEvent` call.
- `src/shared/lib/events/event-bus.ts` `emit`: records `event` once per emit after the subscribers ran (rejected emits and the depth stop record before
  they throw or return); each subscriber gets `{ id, module, durationMs, outcome }`; queued subscribers (`isQueuedSubscriber`) are `outcome: "queued"` with `job`.
  Events and commands are linked by `requestId` plus the event name (the command entry lists `event:<name>` steps); no new `AsyncLocalStorage`.
- `src/shared/lib/tenant-scope/tenant-scope-extension.ts` `guardTenantQuery` (and `guardRawQuery`): records `tenant-scope` with
  `outcome: "refused"` right before each `throw new TenantScopeError(...)` (reason from the error, `null` for the plain refusal) and `outcome: "bypass"`
  next to the existing `logger.debug("Query without organization filter inside withoutTenantScope", ...)` with `reason: bypass.reason` (D13).

### Behaviors (a recording sink installed; the existing command, event and tenant-scope tests also run unchanged with a throwing sink)

0. Error codes (ADR-88): a command with `failureCode: "acme.rename-failed"` whose `run` throws `DomainError` records `code: "acme.rename-failed"` and `error` the resolved text of the
   request locale (`"Rename failed"` in `en`); a denial through `deniedCode: "acme.not-allowed"` records `failedAt: "permission"`, `code: "acme.not-allowed"`; a success records `code: null`;
   a legacy command with `failureMessage` records `code: null` and `error` the message. The returned results equal the ones without a sink.
1. A test command with one hook `acme.rename` that changes `name`, run successfully, records one `command` entry whose `steps` names are
   `["module-enabled","declared","session","confirmation","parse","permission","hook:acme.rename","reparse","organization","run","event:acme.renamed"]`,
   `success: true`, `code: null`, `error: null`, the hook step `changed: true`; the command's result is the literal `{ success: true, data: { id: "1" } }` with and
   without a sink.
2. A hook that throws `DomainError("Nope")`: `failedAt: "hook:acme.rename"`, `success: false`, `error: "Nope"`, `thrown: { name: "DomainError", message: "Nope" }`;
   the returned result equals the one without a sink.
3. An invalid input: `failedAt: "parse"`, `success: false`, `error` the command's invalid-input message; a service-mode call without confirmation:
   `failedAt: "confirmation"`, `serviceMode: true`, `confirmationPassed: false`.
4. A sink whose `record` throws: the command still returns its result and no error escapes (`onError` called once).
5. Event: a failing subscriber is recorded `{ id: "acme.notify", outcome: "error", error: { name: "Error", message: "boom" } }` and the next subscriber still runs and is
   recorded `ok`; an unknown event name records `rejected: "unknown-event"` and still throws `EventError("unknown event: nope")`; an invalid payload records
   `rejected: "invalid-payload"` and still throws; nesting 9 deep records `rejected: "depth-exceeded"`; the payload recorded is the stripped, parsed one.
6. A `TenantScopeError` from `prisma.member.findMany({})` (no organization filter) is recorded `{ model: "Member", operation: "findMany", outcome: "refused", reason: null }`
   and still thrown; inside `withoutTenantScope("report", fn)` the same query records `{ outcome: "bypass", reason: "report" }`; a job-scope refusal records
   `reason: "outside-job-organization"`.
7. With no sink installed, a micro-benchmark file (`runCommand.bench.ts`, Vitest `bench`, not a gate) records the per-call cost; the plan's budget is under 1 ms p95
   with a sink in development.
8. Integration: `npm run test:integration -- src/shared/lib/tenant-scope` stays green.

### Security rules

A probe records after the step it observes and never before (a probe before a step that then throws would report success); it records copies; it never
affects the result. Redaction is the sink's job (T6): these call sites pass the raw copy, which is why the thunk form matters (production builds nothing).

### Mutations to kill

A probe placed before the step it reports; the recorded input taken from the hooked input; the `changed` flag inverted; the result changed by a throwing sink;
the refusal recorded after the throw (never recorded); `bypass` and `refused` swapped; the subscriber error rethrown; an event rejected without being recorded.

Versions: `core` patch. Docs: T19 (the usage guide shows these entries).

## T5b. Probe sites: context and permissions

**Branch:** `feat/devtools-probes-context` · **Depends on:** T2 · **Parallel with:** T5a, T5c · **Versions:** `core` patch (`src/shared/lib/auth/` is `critical`).

**Status:** done (merged into `feat/devtools`)

Seams (edits only): `getOrgContext` in `src/shared/lib/auth/org-context.ts` records `context` on each return (`outcome: "ok"`) and right before
`throw new NoOrganizationError()` (`outcome: "no-organization"`); `can` in `permissions.ts` records `permission` (`source: "can"`) with a `reason` and, for an
unknown key, `reason: "unknown-permission"` before `throw new UnknownPermissionError(key)`; `canAccessModule` records `source: "canAccessModule"`;
`requireModuleAccess` in `require-module-access.ts` records `source: "requireModuleAccess"` with `key` the module key before calling `notFound()`;
`checkModuleAccess` (ADR-88, used by `runCommand` when a command sets `deniedCode`) records `source: "checkModuleAccess"` and returns `null` on a denial without throwing.
`permissions.ts` also runs in the browser (the client registry imports it): the call is the same, the browser sink is installed by T11b.

### Behaviors

1. `can({ userRole: "user", orgRole: "member" }, "uploads.delete-others")` records `{ source: "can", key: "uploads.delete-others", userRole: "user", orgRole: "member", allowed: false, reason: "default-roles" }`;
   `{ userRole: "admin", orgRole: null }` records `allowed: true, reason: "global-admin"`; `{ userRole: "user", orgRole: null }` records `allowed: false, reason: "no-org-role"`;
   `can(ctx, "nope.nothing")` records `reason: "unknown-permission"` and still throws `unknown permission: nope.nothing`.
2. `canAccessModule` reasons: `public` module and a user viewer is `module-public`; `adminOnly` module with `multiOrg: false` and a member is `allowed: false, reason: "admin-only"`;
   with `multiOrg: true` and an allowed `multiOrgRoles` role is `allowed: true, reason: "multi-org-roles"`; a `roles` module and a role outside it is `module-roles`, `allowed: false`.
3. `requireModuleAccess("jobs")` as a member (module is `adminOnly`) records `allowed: false` and still calls `notFound()`; as a global admin `allowed: true, reason: "global-admin"`.
4. `getOrgContext()` for a member records `{ outcome: "ok", userId, organizationId, orgRole, userRole, serviceMode: false }`; for a superadmin without membership
   `serviceMode: true`; with no active organization `{ outcome: "no-organization", organizationId: null }` and the error is still thrown.
5. `checkModuleAccess("jobs")` as a member records `{ source: "checkModuleAccess", key: "jobs", allowed: false, reason: "admin-only" }` and returns `null`; as a global admin
   `allowed: true, reason: "global-admin"` and returns the context.
6. The results of all five functions are identical with a recording sink, a throwing sink and no sink (literal comparison); the existing tests pass unchanged.

### Security rules

No role or id is logged by a probe site (the sink stores them; the console is development-only and the data is the developer's own session). The probe is not
called with the session object, only the fields named in `ContextEntryData`.

### Mutations to kill

`allowed` recorded inverted; the reason of the global-admin branch swapped with `default-roles`; the unknown-permission record skipped; the record placed after
the throw; the `checkModuleAccess` record skipped or throwing instead of returning `null`; `serviceMode` read from the wrong branch; the sink able to change the return value.

## T5c. Probe sites: slots and overrides

**Branch:** `feat/devtools-probes-slots` · **Depends on:** T2 · **Parallel with:** T5a, T5b · **Versions:** `core` patch.

**Status:** done (merged into `feat/devtools`)

Seams:

- `src/shared/lib/modules/slot-access.ts`: new `export function hiddenContributions(contributions: readonly RegisteredContribution[], slotId: string, viewer: AccessContext): { contribution: RegisteredContribution; reason: "not-visible" | "roles" | "module-disabled" }[]`
  (`moduleByKey(module) === null` is `module-disabled`, the `moduleVisibleTo` failure is `not-visible`, `roleAllows` false is `roles`); `visibleContributions` unchanged.
- `src/shared/components/slot.tsx` (server): `Slot` records `slot` once per render (rendered ids, hidden ids with reasons, `load-failed` where the `logger.error("Slot contribution failed to load", ...)` branch is).
- `src/shared/components/client-slot.tsx`, `src/shared/lib/modules/overridable.tsx`, `src/shared/components/override-error-boundary.tsx` (client): the same through a small hook
  `useDevtoolsRecordOnce(kind: string, build: () => unknown): void` in `src/shared/lib/devtools/use-record-once.ts` (`"use client"`, a `useEffect` with one run per mount, because recording
  during render would run twice under React strict mode). `overridable` records `{ handle, source, outcome: "applied" }` when an override renders, `"core"` when none applies; the error boundary
  records `outcome: "fallback"` in `componentDidCatch`.

### Behaviors

1. `Slot id="app.root"` with the `legal.cookie-banner` and `devtools.console` contributions and an anonymous viewer records one entry
   `{ slot: "app.root", contributions: [{ id: "legal.cookie-banner", rendered: true, reason: null }, { id: "devtools.console", rendered: true, reason: null }] }` in the registry's order.
2. A contribution of an `adminOnly` module for a member viewer is recorded `{ rendered: false, reason: "not-visible" }`; one with `roles: ["owner"]` for a member `reason: "roles"`;
   a loader that rejects `reason: "load-failed"`; the rendered output equals the output without a sink.
3. `hiddenContributions` returns exactly the contributions `visibleContributions` drops, each once, in order, with those reasons (property: visible plus hidden equals the slot's contributions).
4. `overridable("users.invite-dialog", Base)` with a visible override records `{ handle: "users.invite-dialog", source: "acme", outcome: "applied" }` once per mount; with none `outcome: "core"`;
   a throwing override records `outcome: "fallback"` once and renders the base.
5. A throwing sink changes nothing in the rendered output (Testing Library render compared to a render without a sink).

### Security rules

No viewer or session data is read for the record: only slot ids, contribution ids and the reason.

### Mutations to kill

`hiddenContributions` omitting `roles`; a reason mapped to the wrong enum; `load-failed` not recorded; the hook recording on every render; `fallback` recorded before the catch; the
override `source` of a config override reported as a module key.

## T6. Collector, sessions, sink

**Branch:** `feat/devtools-collector` · **Depends on:** T1, T2, T3 · **Parallel with:** T4, T5a · **Versions:** `core` patch. Files are `critical` (`services/`).

**Status:** done (merged into `feat/devtools`)

Seams (`src/features/devtools/services/`, no React, no `next/*` except `headers` in `attribution.ts`):

- `collector.ts`: `createCollector(options: { now: () => Date; random: () => string; limits?: Partial<CollectorLimits> }): Collector`;
  `CollectorLimits = { maxEntriesPerSession: 2000; maxBytesPerSession: 5_242_880; maxEntryBytes: 32_768; maxSessions: 8; unattributedMax: 500; sessionTtlMs: 1_800_000 }`;
  `interface Collector { epoch: string; openSession(): string; renewSession(id: string): boolean; hasSession(id: string): boolean; reserve(): number; insert(seq: number, input: EntryInput): void; settled(): Promise<void>; track(pending: Promise<void>): void; entriesFor(sessionId: string, query: { since: number; limit: number; loopback: boolean }): { epoch: string; entries: DevtoolsEntry[]; lastSeq: number }; clear(sessionId: string, loopback: boolean): void; bindRequest(requestId: string, sessionId: string): void; sessionOfRequest(requestId: string): string | null; sweep(): void; subscribe(listener: (entry: DevtoolsEntry) => void): () => void; sessionCount(): number }`.
  One monotonic `seq` per collector across buffers (so a stream's ids are ordered). The oldest entries drop first, by count and by serialized size.
- `sink.ts`: `createSink(collector, deps: { secretValues: () => ReadonlyMap<string, string>; attribute: () => Promise<{ session: string | null; page: string | null; requestId: string | null }>; sqlParams: () => boolean; onUnknownKind: (kind: string) => void }): DevtoolsSink`.
  `record(kind, data)` reserves a `seq` synchronously, then (tracked by `collector.track`) awaits `attribute()`, applies `redact`, drops `params` of a `query` entry unless `sqlParams()`,
  applies `capEntryBytes`, and calls `collector.insert`. The kind rule: no dot means it must be a core kind; with a dot, the part before the first dot must be an installed module
  key (`moduleByKey`); otherwise the entry is dropped and `onUnknownKind` runs once per kind.
- `attribution.ts`: `attribute()` implementation: the `gato_devtools` cookie from `await headers()` (a throw outside a request scope gives no session), `page` from the `next-url`
  header else the path of `referer`, `requestId` from the injected resolver (T9; `null` until then), session from `collector.sessionOfRequest(requestId)` when the cookie is absent;
  `bindRequestToSession(): Promise<void>` (called by `ConsoleSlot`): reads the cookie and binds the current request id (a no-op when either is missing).
- `instance.ts`: `getCollector(): Collector` on `globalThis[Symbol.for("gatojs.devtools.collector")]` (survives HMR, spike), `ensureSinkInstalled()` and `removeSinkIfIdle()` (install on the first
  `openSession`, remove when the last session expires, with `installDevtoolsSink(sink, (kind) => logger.warn("Dev console sink failed", { kind }))`), a 60 s sweep timer with `unref()`.
- `loopback.ts`: `isLoopbackRequest(headers: Headers): boolean` (D8): true only when the `Host` hostname (port ignored) is exactly `localhost`, `127.0.0.1` or `[::1]` AND `x-forwarded-for` holds exactly one address that is `127.0.0.1`, `::1` or `::ffff:127.0.0.1`; every other case, including a missing header, is false.
- Session cookie name `DEVTOOLS_COOKIE = "gato_devtools"`; ids are 128-bit random, 32 hex characters.

### Behaviors (literal seq lists; a fake clock)

1. Entries `A1, A2` for session A, `B1` for B, one unattributed `U` (seqs 1, 2, 3, 4): `entriesFor(A, { since: 0, limit: 100, loopback: false })` has seqs `[1, 2]`; B `[3]`;
   A with `loopback: true` `[1, 2, 4]`; a stranger id gets `[]`.
2. 2001 entries in one session keep seqs 2 to 2001 (the oldest dropped); an entry whose redacted strings total over 32 768 UTF-8 bytes (for example 20 keys of 2 000 characters, or 6 keys of 2 000 multibyte characters) is stored as `"[TRUNCATED]"` data; a single 40 000-character string is cut to 2 000 characters by redaction before the byte cap runs and the entry is stored; a session over 5 MB drops the oldest first.
3. The ninth session evicts the least recently used one (`renewSession` on a session makes it the most recent); a session idle for 30 minutes and 1 second is gone after `sweep()`, one idle 29 minutes is not.
4. The unattributed buffer keeps the newest 500.
5. The sink is installed on the first `openSession` and removed after the last session expires (`devtoolsProbe.isActive()` is `false` again); before the first session `devtoolsProbe.record` builds nothing.
6. The sink redacts before storing: a `command` entry with `input: { password: "p", name: "Ann" }` is stored with `password: "[REDACTED]"`; a string equal to a secret env value is stored as
   `[REDACTED:<NAME>]`; no unredacted copy exists anywhere in the collector (a test serialises the whole collector state and greps for `"p"`'s original value).
7. A `query` entry's `params` are dropped by default and kept when `sqlParams()` is `true`.
8. Kinds: `"command"` and `"jobs.enqueue"` (jobs installed) are stored; `"nope"` and `"ghost.x"` are dropped, `onUnknownKind` once each however often they arrive.
9. D7: `sink.record` returns synchronously and the entry becomes visible only after `await collector.settled()`; two records issued in order get seqs in that order even when their
   attributions resolve in the opposite order; an entry without a cookie whose request id was bound to session A by `bindRequest` lands in A.
10. `subscribe` listeners get entries in seq order and stop after the returned unsubscribe.
11. `isLoopbackRequest` (Host, `x-forwarded-for`): `("localhost:3000", "127.0.0.1")`, `("127.0.0.1:3000", "127.0.0.1")`, `("[::1]:3000", "::1")`, `("localhost:3000", "::ffff:127.0.0.1")` are `true`; `("localhost:3000", null)` (no peer evidence), `("localhost:3000", "203.0.113.5")`,
    `("localhost:3000", "127.0.0.1, 203.0.113.5")` (a proxy appended itself), `("192.168.1.20:3000", "127.0.0.1")`, `("localhost.evil.example", "127.0.0.1")`, `("evil.example", "127.0.0.1")`, `("", "127.0.0.1")`, `(null, "127.0.0.1")` are `false`.

### Security rules

Per-session isolation is the privacy boundary of the console: no code path returns another session's entries. Redaction happens before `insert`. Nothing is collected while no session exists.

### Mutations to kill

The session filter removed; eviction of the newest instead of the oldest; a limit off by one (2000 vs 2001, 8 vs 9); the TTL compared with `>=`; the sink never removed; loopback matched by suffix or by "private address"; a missing `x-forwarded-for` treated as loopback; only the first `x-forwarded-for` entry checked; `Host` alone accepted;
redaction skipped for `command`; `params` kept by default; the epoch not changed per collector; `seq` assigned after attribution; the unknown-kind drop turned into a store.

## T7. Snapshot builder

**Branch:** `feat/devtools-snapshot` · **Depends on:** T3 · **Parallel with:** T4, T5x · **Versions:** `core` patch.

**Status:** done (merged into `feat/devtools`)

Seams: `src/features/devtools/contracts/snapshot.types.ts` (`DevtoolsSnapshot`, `ModuleSnapshot`, `SlotSnapshot`, `SnapshotHint`, `schemaVersion: 1`);
`src/features/devtools/services/snapshot.ts`: `buildSnapshot(input: SnapshotInput): DevtoolsSnapshot` (pure) and `readSnapshot(): DevtoolsSnapshot` (wires the registries
`@/modules.data.generated` `modules`, `@/server-registry.generated` `moduleCommandHooks`, `moduleEvents`, `moduleSubscribers`, `gatoConfig`, the slot registry
`moduleSlots` from `@/modules.generated`, the client override registry, `.gato/state.json` read with `fs`, and `process.env`).
`ModuleSnapshot = { key; version: string | null (null for a project module); enabled; public; access: "public" | "admin-only" | "roles" | "all-members"; routePrefixes; navIds; commands; events; subscribes: { event: string; id: string }[]; slots: { slot: string; id: string; priority: number }[]; permissions: { key: string; defaultRoles: string[] }[]; env: { name: string; present: boolean }[] }`.
`SnapshotHint = { kind: "same-priority-contribution"; slot: string; priority: number; ids: string[] }` (D12). Variable names come from the `env[].name` entries of the manifests in `.gato/state.json`
and, for core, the keys of `coreEnvSchema` (`packages/env/src/core-env-schema.ts`; the implementer reports if it is not exported and uses the manifest-free fallback of a constant list in `contracts/`).
Also `flags: { MULTI_ORG: boolean; AUTH_PUBLIC_SIGNUP: boolean; ADMIN_IMPERSONATION: boolean }`, `targetEnv`, `nodeEnv`.

### Behaviors (fixtures, plus one test over the repository's real registry)

1. The real registry's snapshot lists `uploads` with `commands` containing `uploads.delete`, `events` containing `uploads.deleted`, `version` equal to the `uploads` version in `.gato/state.json`, and `devtools` with `version: "0.x"` of core; a project module in
   `projectModules` has `version: null`.
2. Compatibility and environment (new, Revision 2026-12-08): `ModuleSnapshot` gains `requiresCore: string | null` (from the manifest in `.gato/state.json`) and `compatible: boolean`; the snapshot gains
   `core: { version: string; gatoFormat: number }`, `target: { targetEnv: string; nodeEnv: string }` (`resolveTargetEnv`) and `providers: { mail: string; storage: string; redis: boolean; database: boolean }`
   (names of the resolved provider, presence for the rest, never an address or a key; the mail provider uses the same resolver as `src/shared/lib/mailer.ts`); `SnapshotHint` gains
   `{ kind: "core-too-old"; module: string; requiresCore: string; core: string }`. `schemaVersion` becomes `2` before the first release (nothing consumes `1` yet).
   Behaviors 5 to 8:
3. Core `0.61.4` and a module with `requiresCore: ">=0.61.0"` gives `compatible: true`; core `0.60.0` gives `compatible: false` and the hint `core-too-old` with `requiresCore: ">=0.61.0"`; a project module has `requiresCore: null`, `compatible: true`.
4. `target` with `TARGET_ENV=local`, `NODE_ENV=development` is `{ targetEnv: "local", nodeEnv: "development" }`; `core.gatoFormat` equals the `gatoFormat` of `gato/gato.json` (`14` today; the test reads the file).
5. `providers` with `MAIL_PROVIDER=console`, `STORAGE_PROVIDER=local`, `REDIS_URL` unset is `{ mail: "console", storage: "local", redis: false, database: true }`; with `REDIS_URL=redis://user:secret@host:6379`
   `redis: true` and `JSON.stringify(snapshot)` contains neither `secret` nor `host`.
6. `MAIL_PROVIDER` unset and `SMTP_URL` set resolves `mail: "smtp"`; unset with `RESEND_API_KEY` only `mail: "resend"`; neither `mail: "console"`.
   Env presence is a boolean only: with `process.env.API_KEY_PEPPER = "pep"`, `env` holds `{ name: "API_KEY_PEPPER", present: true }`; serialising the whole snapshot contains neither `"pep"` nor any value of `process.env`
   (property: for generated env maps, no value of length 8 or more appears in `JSON.stringify(snapshot)`). A blank value is `present: false`.
7. A module disabled in `gatoConfig` has `enabled: false`; its commands are still listed.
8. Two contributions in `app.root` with priority 1000 produce `{ kind: "same-priority-contribution", slot: "app.root", priority: 1000, ids: [...] }` (ids sorted); different priorities produce no hint.
9. `access`: a `public` module is `"public"`, `jobs` `"admin-only"`, a module with `roles` `"roles"`.

### Security rules

Presence booleans and names only; never values (spec 7.12). No Prisma (D9).

### Mutations to kill

`compatible` always `true`; a provider address or key copied into `providers`; `redis` read as `!== undefined` (a blank value counts); `mail` detection order swapped (SMTP before Resend); `gatoFormat` hard-coded; an env value copied into the snapshot; `present` computed with `!== undefined` (a blank value counts); the hint missing for equal priorities or firing for different ones; `enabled` ignoring the config; `version` of a project module taken from the core.

## T8. Routes, guard and stream

**Branch:** `feat/devtools-routes` · **Depends on:** T6, T7 · **Versions:** `core` patch. Files are `critical`.

**Status:** done (merged into `feat/devtools`)

Seams:

- `src/features/devtools/services/guard.ts`: `guardDevtoolsRequest(request: Request, options: { requireSession: boolean }): Promise<{ ok: true; sessionId: string | null; loopback: boolean } | { ok: false; response: Response }>`
  and `devtoolsNotFound(): Response` (status 404, the same body for every refusal, `Cache-Control: no-store`). Order: (1) `isDevtoolsEnabled()` false; (2) `Host` header hostname (lower-cased, port ignored for loopback names) not in `{ localhost, 127.0.0.1, [::1], hostname of APP_URL }`
  (missing `Host` is a refusal; matching is exact, never by suffix); (3) `Sec-Fetch-Site` present and not `same-origin` (absent is allowed, so `curl` and the unit tests work; `none` is refused, so a typed URL
  does not open the endpoints), and for `POST` and `DELETE` an `Origin` header, when present, whose host is not the `Host` header; all three are `404`; (4) `requireSession` and no live session for the `gato_devtools` cookie: `401` with `Cache-Control: no-store`. Every response has `Cache-Control: no-store` and none has an `Access-Control-*` header.
- `src/app/api/gato/devtools/session/route.ts` `POST`: opens or renews a session, sets `gato_devtools=<id>; Path=/; HttpOnly; SameSite=Strict` (plus `Secure` only when the request URL is `https:`), returns `{ epoch }`.
  `stream/route.ts` `GET stream?since=<seq>`: `text/event-stream`, `Cache-Control: no-store, no-transform`, first `retry: 1000`, then `event: hello` with `data: {"epoch":"<epoch>","lastSeq":<n>}`; entries as `id: <epoch>:<seq>`, `event: entry`, `data: <json>`,
  batched every 100 ms after `await collector.settled()`; a comment `: heartbeat` every 5 s (the interval the spike observed; the spec's 15 s is superseded); timers cleared on `request.signal` abort; the session is renewed on every tick.
  `entries/route.ts` `GET entries?since=<seq>&limit=<n>` (limit default 200, at most 1000, a non-number is `400`) returning `{ epoch, entries, lastSeq }`, and `DELETE entries` (clears the caller's buffer, `204`).
  `snapshot/route.ts` `GET` returning `readSnapshot()` (`requireSession: true`: the snapshot lists installed modules, versions and env presence, so it takes the same session boundary as the other data routes). Every handler's first statement is `if (!isModuleEnabled("devtools")) { return devtoolsNotFound(); }` (D6), then the guard.
- Resume rule: a `Last-Event-ID` of `<epoch>:<seq>` with the current epoch resumes at `seq + 1`; a different or malformed epoch sends `event: reset` with `data: {"epoch":"<current>"}` first and then everything from `seq` 1 (spike finding 4); `since` is used when there is no header.
- D8 check (first step, reported in the PR body): in `next dev`, does a route handler's `Request` carry `x-forwarded-for` (Next fills it from the socket address when the client sent none; checked in the 16.4.6 source, not yet at runtime)? Request it with `curl` from `127.0.0.1` and from the machine's LAN address. `loopback` in the guard result is `isLoopbackRequest(request.headers)` (T6). If the header is not visible, `loopback` is always `false`: unattributed entries are never shown, the console keeps working with attributed entries only, and Q4's fallback is not used.

### Behaviors (Request objects against the handlers; the module and `NODE_ENV` stubbed per case)

1. With `NODE_ENV=production`, `TARGET_ENV=local`, `GATO_DEVTOOLS=true`, a valid cookie and a same-origin request, each of `POST session`, `GET stream`, `GET entries`, `DELETE entries`, `GET snapshot` is `404`
   with one identical body, and the collector is untouched; the same with the module disabled.
2. In development: `Host: localhost:3000` passes the guard (loopback or not); `Host: localhost.evil.example`, `Host: evil.example`, a missing `Host` are `404`; with `APP_URL=http://dev.example.test:3000`, `Host: dev.example.test:3000` passes.
   `Sec-Fetch-Site: cross-site`, `same-site`, `none` are `404`; `same-origin` and an absent header pass. The three refusals return the same body as the disabled case.
3. `GET stream` without a cookie, with an unknown id, or with an expired session is `401`; `DELETE entries` without a cookie is `401` and clears nothing; `GET snapshot` without a cookie is `401` and with a live session `200`.
4. `POST session` over `http://localhost:3000` sets `gato_devtools` with `HttpOnly`, `SameSite=Strict`, `Path=/` and no `Secure`; over `https://` it adds `Secure`; the id is 32 hex characters; a second call with the cookie keeps the id. The response has `Cache-Control: no-store` and no `Access-Control-Allow-Origin`.
5. Stream: session A has entries 1 to 10; `Last-Event-ID: <epoch>:7` yields first an entry with id `<epoch>:8`, then 9 and 10; `Last-Event-ID: old:7` yields `event: reset` and then ids 1 to 10; `since=5` without the header yields ids 6 to 10; the stream sends `: heartbeat` at 5 s (fake timers) and stops
   its timers when the request aborts (no pending timer afterwards); session B never receives A's entries, whatever `since` it sends.
6. `entries?since=0&limit=3` returns at most 3 entries and `lastSeq` equal to the last returned seq; `limit=abc` is `400`; `DELETE` then `GET` returns `[]` for the caller and still the other session's entries for the other.
7. `snapshot` (with a live session) carries the `schemaVersion: 1` snapshot of T7 and no env value.
   7a. Loopback flag: `Host: localhost:3000` with `x-forwarded-for: 127.0.0.1` gives `loopback: true`; the same Host without `x-forwarded-for`, with `203.0.113.5`, or with `127.0.0.1, 203.0.113.5` gives `loopback: false` (and still passes the guard); with `loopback: false` an entry recorded without a session is not returned by `entries` or `stream`, with `true` it is. `POST session` with `Origin: http://evil.example` and `Host: localhost:3000` is `404`; with `Origin: http://localhost:3000` or no `Origin` it passes.
8. The existing architecture test `src/__tests__/architecture/module-entry-points-check-enabled.test.ts` passes for the new handlers without an allowance (D6); `src/__tests__/proxy-matcher.test.ts` still shows `/api/gato/devtools/*` unmatched by the intl proxy.

### Security rules

The guard order is part of the contract (environment before cookie). No handler reads or writes domain data. CSRF on `DELETE` and `POST` is covered by `SameSite=Strict`, the `Sec-Fetch-Site` rule and the `Origin` check. `Host` and `x-forwarded-for` are client-supplied: they are a guard against accidental exposure (a LAN device, a tunnel or a reverse proxy, which show up as a foreign `Host` or a non-loopback `x-forwarded-for`), not authentication. A client that forges both can open a session, but the session cookie is the per-session secret (128 random bits, `HttpOnly`): it sees only entries attributed to its own cookie, plus unattributed ones when it passes as loopback. The responses of every refusal are indistinguishable.

### Mutations to kill

The environment check after the cookie check; the host allowlist matched by suffix (`localhost.evil.example`); a missing `Host` allowed; the `Origin` check dropped or compared by suffix; `loopback` derived from `Host` alone; `Sec-Fetch-Site` absent treated as cross-site, or `same-site` or `none` accepted; the cookie check skipped for `DELETE` or for `stream`;
`Secure` always or never; `SameSite=Lax`; `HttpOnly` missing; `Access-Control-*` added; `Last-Event-ID` epoch ignored; `since` off by one; the timer not cleared on abort; the limit cap removed; the first-statement `isModuleEnabled` removed.

## T9. Telemetry: spans, logs, request identity

**Branch:** `feat/devtools-telemetry` · **Depends on:** T6 · **Versions:** `core` patch.

**Status:** done (merged into `feat/devtools`)

Seams:

- `src/features/devtools/services/request-identity.ts`: `traceIdOf(carrier: TraceCarrier | null): string | null` (the second segment of `traceparent`) and `activeRequestId(): string | null` built on `activeTraceContext()` from `@gatojs/observability`; installed as the collector's request-id resolver.
- `src/features/devtools/services/telemetry.ts`: `spanToRequestEntry(span: SpanSummary): { requestId: string; data: RequestEntryData; durationMs: number } | null` (pure; null for non-root spans), `createDevtoolsSpanProcessor(collector)` and `createDevtoolsLogProcessor(collector)`,
  and `installDevtoolsTelemetry(): Promise<{ spanProcessors: SpanProcessor[]; logProcessors: LogRecordProcessor[] }>` (empty when `!isDevtoolsEnabled()`).
- `src/instrumentation.ts`: after `verifyEnvOnStartup`, `if (process.env.NODE_ENV === "development")` dynamically imports `installDevtoolsTelemetry`. With `OTEL_EXPORTER_OTLP_ENDPOINT` unset it registers a `NodeTracerProvider` and a `LoggerProvider` whose only processors are the devtools ones (no exporter is created); with
  it set, the devtools processors are added next to the OTLP ones. Behaviour without devtools or in production is exactly as today.

### Behaviors

1. `NODE_ENV=development`, `TARGET_ENV=local`, no endpoint: `register()` registers a tracer provider; a span ended through it reaches the collector; the OTLP exporter classes are not constructed (the recording exporters of `src/__tests__/instrumentation.test.ts` see zero constructions).
   With an endpoint: both the exporter and the collector get the span. With `NODE_ENV=production` and no endpoint: no provider, as before; with `TARGET_ENV=ci` in development: no devtools processor.
2. `spanToRequestEntry` for a root span `GET /api/spike/log` with `next.route=/api/spike/log`, status 200, 4 ms is `{ method: "GET", path: "/api/spike/log", route: "/api/spike/log", status: 200, type: "route-handler", actionId: null }`; a root `GET /pl/dashboard` whose child span is named `render route (app) /[locale]/dashboard` gets
   `route: "/[locale]/dashboard"`, `type: "page"`; a `POST` root with a `next-action` id attribute is `type: "action"` with that `actionId`; a child span returns `null`. A page render and the action it invoked are two entries with two request ids (spike finding 3).
3. `logger.error("x", { password: "p" })` after install appears in the collector as `{ level: "error", message: "x", attributes: { password: "[REDACTED]" } }` with the request id of the active span; console output is unchanged.
4. `traceIdOf({ traceparent: "00-abc49025d3c04a1f8a1c5c1d3a9f0e11-00f067aa0ba902b7-01" })` is `"abc49025d3c04a1f8a1c5c1d3a9f0e11"`; `null` and a malformed carrier give `null`.
5. Nothing is recorded while no session exists (the processors call the collector, which ignores entries when `sessionCount()` is 0).

### Security rules

Only method, path, route, status, duration and the `next-action` id are taken from a span (spec 7.12); no header or cookie. Log attributes pass the sink's redaction.

### Mutations to kill

A processor registered in production; an exporter created when no endpoint is set; a child span becoming an entry; the route read from the root span for pages; a trace id taken from the wrong segment; attributes stored before redaction.

## T10. Database probe and hints

**Branch:** `feat/devtools-database` · **Depends on:** T2, T6 · **Versions:** `core` patch.

**Status:** done (merged into `feat/devtools`)

Step 0 (reported in the PR body, a 15-minute check): does `new PrismaClient({ adapter, log: [{ emit: "event", level: "query" }] }).$on("query", ...)` fire with the `PrismaPg` adapter (Prisma 7), and is `$on` available only on the base client, before `$extends`?
If not, the fallback is timing entries from the `$allOperations` hook of `tenantScopeExtension` (`{ sql: "<model>.<operation>", durationMs }`), and the plan's `QueryEntryData.sql` carries that text; the task says which one shipped.

Seams:

- `src/shared/lib/prisma.ts` (excluded from Stryker by `stryker.config.json`): when `process.env.NODE_ENV === "development"`, create the base client with the query log config, register `base.$on("query", (event) => devtoolsProbe.record("query", () => ({ sql: event.query, durationMs: event.duration, target: event.target, params: event.params })))`, then `base.$extends(tenantScopeExtension)`;
  the sink drops `params` unless `GATO_DEVTOOLS_SQL_PARAMS` (T6), so core never reads a module variable. The `globalForPrisma` cache stays.
- `src/features/devtools/contracts/query-hints.ts` (pure, client-safe): `normalizeSqlShape(sql: string): string`, `QueryHint = { kind: "possible-n-plus-one"; requestId: string; shape: string; count: number } | { kind: "slow-query"; requestId: string | null; shape: string; durationMs: number }`,
  `queryHints(entries: { requestId: string | null; sql: string; durationMs: number }[]): QueryHint[]` (`N_PLUS_ONE_THRESHOLD = 5`, `SLOW_QUERY_MS = 100`).

### Behaviors

1. `normalizeSqlShape("SELECT \"id\" FROM \"user\" WHERE \"id\" = $1 AND \"name\" = 'Ann' LIMIT 5")` is `SELECT "id" FROM "user" WHERE "id" = ? AND "name" = ? LIMIT ?`; whitespace and case of keywords are collapsed (`select  1` and `SELECT 1` share a shape).
2. Five entries of one shape in one request give one `{ kind: "possible-n-plus-one", count: 5 }`; four give none; the same shape across two requests (3 and 3) gives none; six give one hint with `count: 6`.
3. A 101 ms query gives `slow-query`; exactly 100 ms gives none.
4. Integration (`src/features/devtools/__tests__/query-probe.integration.test.ts`, real Postgres): with a recording sink, `prisma.organization.findMany({ where: { id: "x" } })` records a `query` entry whose `sql` contains `"Organization"` and whose `durationMs` is a number, with `params` present in the raw record and absent after the sink without the flag.
   A `TenantScopeError` still throws for a query without an organization filter.
5. In production (`NODE_ENV=production`) the client is created without the log config (`new PrismaClient` called with exactly `{ adapter }`).

### Security rules

SQL parameters are never stored unless opted in (spec Q8). The probe adds no Prisma call. `npm run test:integration` is part of the gates here.

### Mutations to kill

N+1 threshold 4 or 6; the per-request grouping dropped; the slow threshold `>=`; the log config applied in production; `params` stored by default; the shape normaliser leaving literals.

## T11a. Shell: button, panel, shortcut, logo

**Branch:** `feat/devtools-shell` · **Depends on:** T4 · **Parallel with:** T8, T9, T10 · **Versions:** `core` patch.

**Status:** done (merged into `feat/devtools`)

Seams (logic in `contracts/` so Stryker covers it; React in `client/`):

- `src/features/devtools/contracts/layout.ts`: `MIN_PANEL_HEIGHT = 120`, `MAX_PANEL_HEIGHT_RATIO = 0.9`, `DEFAULT_PANEL_HEIGHT_RATIO = 0.33`, `defaultPanelHeight(viewportHeight: number): number`,
  `clampPanelHeight(height: number, viewportHeight: number): number`, `nextHeightByKey(height: number, key: "ArrowUp" | "ArrowDown", viewportHeight: number): number` (24 px steps), `PanelState = { open: boolean; height: number; maximized: boolean }` and
  `togglePanel`, `toggleMaximize`, `resizePanel` reducers; `clampButtonOffset(bottom: number, viewportHeight: number): number` (16 px up to `viewportHeight - 52`).
- `src/features/devtools/contracts/shortcut.ts`: `DEFAULT_SHORTCUT = "Alt+Shift+G"`, `matchesShortcut(event: { altKey: boolean; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; code: string }, shortcut: string): boolean` (matches `event.code`, so macOS option-dead-keys do not matter),
  `isEditableTarget(target: { tagName: string; isContentEditable: boolean; closest: (selector: string) => unknown }): boolean`.
- `src/features/devtools/contracts/storage.ts`: `STORAGE_KEY = "gato.devtools.v1"`, `DEFAULT_SETTINGS`, `parseSettings(raw: string | null): Settings` (any invalid JSON or wrong field gives the default for that field), `Settings = { open; height: number | null; maximized; activeTab: string; shortcut: string; thisPageOnly: boolean; buttonOffset: number; hideButton: false }`.
- `client/`: `dev-console.tsx` (state, effects), `button.tsx` (36 px, `right: 16px`, `bottom: <offset>`, a `z-index` just below the one sonner's container uses (the implementer reads it from `node_modules/sonner`; the spec's rule is that a toast covers the button for its few seconds), `data-gato-devtools-button`, `aria-label` from messages, draggable along the right edge), `panel.tsx` (`role="region"`, `aria-label`, tablist, resize handle with `role="separator"`),
  `gato-eye.tsx` (`GatoEye({ variant: "brand" | "mono" })`, `viewBox="0 0 32 32"`, the circle `cx=16 cy=16 r=15` and the pupil path `M16 4.5c3.2 3 4.6 7 4.6 11.5S19.2 24.5 16 27.5c-3.2-3-4.6-7-4.6-11.5S12.8 7.5 16 4.5Z`; `brand` fills `#F4B740` and `#13111C`, `mono` is one `<path fill-rule="evenodd" fill="currentColor">`),
  `messages/{pl,en}.json` and `messages.ts` (a nested `NextIntlClientProvider` with the console's messages for `locale`, D11), `tabs/index.ts` (the registry of nine core tab ids `commands, events, context, permissions, database, requests, logs, modules, slots`, each pointing at a placeholder `EmptyTab`; later tasks replace the component files only), a settings tab (shortcut, hide button, "this page only").
- Effects on open: `document.body.style.paddingBottom = <height>px` (the previous inline value restored on close), `document.documentElement.style.setProperty("--gato-devtools-height", "<height>px")` (removed on close).
- `src/components/ui/sonner.tsx` (core, one line): `offset={{ bottom: "calc(24px + var(--gato-devtools-height, 0px))" }}` on `Sonner`.
- `NOTICE`: one added line saying the GatoJS name and logo are marks of Web Amigos and may be used only to refer to GatoJS (Q10 of the spec; Apache-2.0 section 6 grants no trademark rights).

### Behaviors

1. `defaultPanelHeight(900)` is `297`; `clampPanelHeight(50, 900)` is `120`; `clampPanelHeight(2000, 900)` is `810`; `clampPanelHeight(500, 900)` is `500`; `nextHeightByKey(300, "ArrowUp", 900)` is `324` and `("ArrowDown")` from `120` stays `120`.
2. Reducers: `toggleMaximize` on `{ open: true, height: 300, maximized: false }` gives `maximized: true`; again returns to `{ height: 300, maximized: false }` (the height is kept, not reset); `togglePanel` flips `open` only; `resizePanel` while maximized un-maximizes.
3. `matchesShortcut({ altKey: true, shiftKey: true, ctrlKey: false, metaKey: false, code: "KeyG" }, "Alt+Shift+G")` is `true`; the same with `ctrlKey: true`, with `code: "KeyH"` or without `shiftKey` is `false`. `isEditableTarget` is `true` for `INPUT`, `TEXTAREA`, `SELECT` and a `contenteditable` element outside `[data-gato-devtools]`, `false` for a button.
4. `parseSettings(null)`, `parseSettings("{")` and `parseSettings('{"height":"x"}')` give the defaults (the last keeps every other field); `parseSettings('{"height":412,"activeTab":"events"}')` gives `height: 412, activeTab: "events"`.
5. Rendered (jsdom, viewport 900 px): the button is in the DOM with the Polish label on locale `pl` (`Otwórz konsolę deweloperską GatoJS`) and the English one on `en` (`Open GatoJS dev console`), `data-gato-devtools-button`, brand eye colours; click opens a region of height `297px`; the shortcut toggles it but not while an `<input>` has focus; `Esc` closes it when focus is inside;
   dragging the handle to 50 px leaves `120px`; maximize then restore returns `297px`; `localStorage.getItem` throwing (and `setItem` throwing) still opens the panel with defaults; the height set to `412px` is read back after a remount; on close `body` padding-bottom and `--gato-devtools-height` are removed (the earlier inline value is back).
6. The `mono` eye has exactly one `<path>` with `fill-rule="evenodd"` and `fill="currentColor"`; the `brand` eye has a circle `#F4B740` and a path `#13111C`.
7. `messages/pl.json` and `messages/en.json` have identical key sets (test in `client/__tests__/messages.test.ts`, replacing the generic i18n check for them).
8. `Toaster` renders with `offset` equal to `{ bottom: "calc(24px + var(--gato-devtools-height, 0px))" }` (sonner mocked, props asserted); the same file's other props are unchanged.
9. `npm run check:devtools-stripped` still passes (T4's check, run once under `lockf`): the shell is all behind the stub.

### Security rules

No network call in this task; no external asset (the logo is inline; ADR-66 egress). Storage access in `try/catch` only through `contracts/storage.ts`.

### Mutations to kill

Min or max clamp removed or off by one; the default ratio 0.34; the maximize reducer resetting the height; the shortcut matching with `ctrlKey` or without `shiftKey`; the editable-target rule dropped; `parseSettings` throwing; the body padding or the CSS variable not removed on close;
the button offset unclamped.

Docs and website: T19. Generated files: none.

## T11b. Stream client and entry store

**Branch:** `feat/devtools-stream-client` · **Depends on:** T8, T10, T11a · **Versions:** `core` patch.

**Status:** done (merged into `feat/devtools`)

Seams:

- `src/features/devtools/contracts/entry-store.ts` (pure): `createEntryStore(options: { maxEntries: number })` (`lastSeq` is the server resume cursor: the highest `seq` of an entry with `seq >= 1`; browser records, which have `seq < 0`, never change it) with `append(entries: DevtoolsEntry[]): void`, `reset(epoch: string): void`, `clear(): void`, `snapshot(): { epoch: string | null; entries: DevtoolsEntry[]; lastSeq: number; counts: Record<string, number> }`, `subscribe(listener): () => void`;
  `filterEntries(entries, filter: { kind?: string; text: string; page: string | null }): DevtoolsEntry[]` (case-insensitive substring over the entry's JSON; `page` filter compares the path with its locale prefix removed);
  `unseenSeverity(entries: DevtoolsEntry[], lastSeenSeq: number): "error" | "hint" | null` (error: a `command` with `success: false`, an `event` subscriber with outcome `error` or a `rejected` event, a `tenant-scope` refusal, a `log` of level `error`; hint: a `query` entry that `queryHints` (T10) flags);
  `groupByRequest(entries): { requestId: string | null; entries: DevtoolsEntry[] }[]`.
- `client/use-entries.ts`: the hook the tabs use (`useEntries(kind)`); `client/stream-client.ts`: `connectDevtoolsStream(deps: { fetch; EventSource; store; onStatus })` that `POST`s the session, opens `EventSource("/api/gato/devtools/stream?since=<lastSeq>")` (the browser resends `Last-Event-ID` itself), handles `hello`, `entry` and `reset` (clear the store and set the epoch), and on a closed connection falls back to polling `GET entries?since=<lastSeq>` every 2 s and retries the stream every 10 s; a `401` re-runs `POST session`.
- `client/window-sink.ts`: installs `globalThis[DEVTOOLS_SINK_KEY]` in the browser so client-side probe records (T5b/T5c) enter the same store (`session: null`, `seq` a client-local negative counter `-1`, `-2`, ... so it never collides with a server seq and never moves `lastSeq`, `at` now, `page` from `location.pathname`, redaction through `redact` from T1, which is client-safe).
- The button's status dot (red or amber) from `unseenSeverity` and the 300 ms pupil narrowing (off under `prefers-reduced-motion`) in `client/button.tsx`; panel header actions: pause, clear (`DELETE entries`), "this page only".

### Behaviors

1. Store: `append` keeps seq order and drops the oldest past `maxEntries`; `reset("e2")` empties it and sets `epoch: "e2"`; `counts` is `{ command: 2, event: 1 }` for those entries; `clear()` empties entries but keeps `lastSeq`.
2. `filterEntries` with text `"INVITE"` keeps an entry whose data has `users.invite`; with `page: "/users"` an entry with `page: "/pl/users"` is kept (locale stripped) and `"/en/accounts"` is not; the filters combine.
3. `unseenSeverity`: a failed command after `lastSeenSeq` is `"error"`; only a slow query is `"hint"`; both is `"error"`; entries at or before `lastSeenSeq` give `null`.
4. `groupByRequest` keeps first-seen order of requests and puts `requestId: null` entries in their own group.
5. Stream client with fakes: the first connection POSTs the session and opens the stream with `since=0`; a `reset` event with a new epoch clears the store and later entries (ids `e2:1`, `e2:2`) are appended; after the stream errors the client polls `entries?since=<lastSeq>` and appends the result; a `401` from polling triggers one `POST session`; closing the console (unmount) closes the source and clears the timers.
6. `window-sink`: a `slot` record in the browser appears in the store with the redacted data; `devtoolsProbe.isActive()` is `true` while the console is mounted and `false` after unmount.
7. Cursor: server entries with seqs 1 and 2 give `snapshot().lastSeq` `2`; two browser records appended by `window-sink` (seqs `-1`, `-2`) leave it `2`; a server entry with seq 3 makes it `3`; a poll `entries?since=2` after the browser records still returns seq 3, and `clear()` keeps `lastSeq`.

### Security rules

The client talks only to its own origin (`/api/gato/devtools/*`); no other fetch. Nothing is persisted but the settings of T11a (entries stay in memory).

### Mutations to kill

Filter by text case-sensitive; the page filter not stripping the locale; `unseenSeverity` counting old entries or treating a hint as an error; the reset event ignored; polling since `0` instead of `lastSeq`; the cap off by one; the timers not cleared.

## T12. Tabs: Commands, Events, Context, Permissions

**Branch:** `feat/devtools-tabs-core` · **Depends on:** T5a, T5b, T11b · **Parallel with:** T13, T14, T15 · **Versions:** `core` patch.

**Status:** done (merged into `feat/devtools`)

Seams: view-model functions in `src/features/devtools/contracts/views/{commands,events,context,permissions}.ts` (pure, tested with literals) and components `client/tabs/<tab>/index.tsx` (list on the left, details on the right with a collapsible JSON tree and "copy as JSON", empty state).
View models: `commandRow(entry): { title: string; badge: "ok" | "failed"; subtitle: string; durationLabel: string }` (`title` is `data.key`, `subtitle` is `failed at <failedAt>` or `<n> steps`, `durationLabel` like `12 ms`), `commandSteps(entry): { name: string; durationLabel: string; changed: boolean; failed: boolean }[]`,
`eventRow`, `eventSubscribers`, `contextSummary(entries): { latest: ContextEntryData | null; envPresence: { name: string; present: boolean }[]; flags: Record<string, boolean> }` (flags and env from the snapshot, T7), `permissionRow`.
Empty state of Commands says that commands written in the manual pattern (`getOrgContext()` + `assertServiceModeConfirmed`) appear in Requests, not here.

### Behaviors

1. A `command` entry `{ key: "users.invite", success: true, steps: [{ name: "run", durationMs: 12.4 }, ...] }` gives `{ title: "users.invite", badge: "ok", subtitle: "3 steps", durationLabel: "12 ms" }`; a failed one with `failedAt: "hook:acme.rename"` gives `badge: "failed", subtitle: "failed at hook:acme.rename"`;
   `commandSteps` keeps the recorded order and marks the failing step.
2. Events: a row shows the event name and `2 subscribers, 1 failed`; the details list each subscriber with its outcome and error message; a `rejected: "invalid-payload"` entry shows the badge `rejected`.
3. Permissions: `{ key: "uploads.delete-others", allowed: false, reason: "default-roles" }` renders `denied` with the reason text from the messages (`pl` and `en`); the context tab shows the latest context entry (`orgRole`, `userRole`, `serviceMode`) and the presence table with `present` as a text badge, not only colour.
4. Rendered (Testing Library): selecting a row shows the details; the "this page only" filter hides entries of other pages; the filter box narrows by text; the error badge on the tab counts failed commands (`2`); an empty list shows the empty-state text. A tab that throws shows its error inside an error boundary while the other tabs still render.
   4b. Error codes: a failed command entry `{ code: "users.last-admin", error: "Cannot remove the last active administrator" }` gives a row badge `failed` and a details line `code: users.last-admin` above the text; `commandRow` subtitle for a denial is `denied: users.not-allowed` (`failedAt: "permission"`);
   a success shows no code line; an entry with `code: null` and an `error` (a legacy command) shows the text only and `legacy error (no code)` as a hint; the code is shown even when the text is translated into the other locale.
5. Redacted data is displayed as recorded (`[REDACTED]`), never "unredacted by the client".

### Security rules

The tabs render collected data as text (React escapes it); the JSON tree never uses `dangerouslySetInnerHTML`; "copy as JSON" copies what is shown.

### Mutations to kill

`badge` inverted; the code line shown on success; the legacy hint shown for coded failures; `denied` shown for a non-permission failure; step order sorted; the subscriber count counting `ok` ones as failed; the "this page" filter ignored; the error count including successful commands.

## T13. Tabs: Database, Requests, Logs

**Branch:** `feat/devtools-tabs-data` · **Depends on:** T9, T10, T11b · **Parallel with:** T12, T14, T15 · **Versions:** `core` patch.

**Status:** done (merged into `feat/devtools`)

Seams: `contracts/views/{database,requests,logs}.ts` and `client/tabs/{database,requests,logs}/index.tsx`. Database lists `query` and `tenant-scope` entries with the hints of `queryHints` and refusals highlighted; Requests lists `request` entries newest first and, in the details, the entries of the other tabs with the same `requestId` (`groupByRequest`);
Logs lists `log` entries with a level filter. View models: `queryRow(entry, hints)`, `requestRow(entry)` (`GET /pl/dashboard 200 14 ms`, a page request shows its route and a server action `POST` shows `action <id>`), `requestChildren(entries, requestId)`, `logRow(entry)`.

### Behaviors

1. A `query` entry shows its SQL and `3 ms`; with five of one shape in one request each of the five shows the `possible N+1` badge once per group; a 150 ms query shows `slow`.
2. A `tenant-scope` refusal for `Member.findMany` shows `refused` in the error style and counts in the tab badge; a `bypass` shows its reason.
3. `requestRow` of `{ method: "GET", path: "/pl/dashboard", route: "/[locale]/dashboard", status: 200, type: "page" }` with `durationMs` 14 is `GET /pl/dashboard`, `200`, `14 ms`; a server action row shows `POST` and the action id; `requestChildren` returns the command, event and permission entries with the same request id in seq order and nothing of other requests.
4. Logs: the level filter `warn` keeps `warn` and `error`; an `error` entry with `attributes.password` shows `[REDACTED]`.
5. Rendered: empty states, filters, counts, "this page only" behave as in T12.

### Mutations to kill

The N+1 badge on every row of other shapes; the child grouping by path instead of the request id; the level filter inverted; the slow threshold shown differently from the hint rule.

## T14. Tabs: Modules, Slots and overrides

**Branch:** `feat/devtools-tabs-static` · **Depends on:** T5c, T7, T11b · **Parallel with:** T12, T13, T15 · **Versions:** `core` patch.

**Status:** done (merged into `feat/devtools`)

Seams: `contracts/views/{modules,slots}.ts`, `client/tabs/{modules,slots}/index.tsx` and `client/outline.ts` (`outlineSlot(slotId: string): () => void` draws a dashed outline around the DOM area of a slot, reading `[data-gato-slot="<id>"]`).
`Slot` and `ClientSlot` need a wrapper attribute for the outline: this task adds `data-gato-slot` only in development through a tiny `display: contents` wrapper rendered when `process.env.NODE_ENV === "development"`; production output is unchanged (test: a production render has no wrapper).
Modules tab: the snapshot's modules with enabled/disabled, version or "project module", access, commands, events, slots, permissions, env presence (booleans), and the hints; Slots tab: the `slot` and `override` entries of this page (`this page only` on by default), reasons for hidden contributions, `fell back to core` for `fallback`.

### Behaviors

1. `moduleRow` of `uploads` is `{ title: "uploads", subtitle: "v<version> · enabled", badges: [...] }`; a module with `enabled: false` shows `disabled`; a project module shows `project module`; env rows show `set` or `not set` and never a value.
2. A `same-priority-contribution` hint appears in the Modules tab as a warning with the contribution ids.
3. Slots view model: a slot entry with a hidden `adminOnly` contribution shows `hidden: not-visible`; an override entry with `outcome: "fallback"` shows `fell back to core`; `applied` shows the source.
   3b. Compatibility and environment (from the T7 snapshot): `moduleRow` of a module with `compatible: false` shows the badge `needs core >=0.61.0` and the `core-too-old` hint as a warning; the header of the Modules tab shows
   `core 0.61.4 · gatoFormat 14 · local (development)`; a providers row shows `mail: console`, `storage: local`, `redis: not configured` (a text badge, not only colour); no value is shown for any of them.
4. Hovering a row calls `outlineSlot` and un-hovering removes the outline (jsdom: the outline style is applied to the matching element and removed after); a slot with no DOM element is a no-op, not an error.
5. A development render of `Slot` wraps its output in `data-gato-slot="<id>"` with `display: contents`; with `NODE_ENV=production` there is no wrapper (the wrapper is behind the same constant).

### Security rules

Env presence only; the outline is cosmetic and reads no data.

### Mutations to kill

`enabled` shown inverted; `compatible` ignored in the badge; the provider address rendered; env value rendered; the production wrapper not removed; the outline left after un-hover; hidden reasons mixed up.

## T15. Pop-out

**Branch:** `feat/devtools-popout` · **Depends on:** T11b · **Parallel with:** T12, T13, T14 · **Versions:** `core` patch.

**Status:** done (merged into `feat/devtools`)

Seams: `src/app/[locale]/gato-devtools/page.tsx` (server): `notFound()` unless `isDevtoolsEnabled()` and the module is enabled, else renders `<DevConsolePopout targetEnv locale />` from `@/features/devtools/client` (so the entry exports it, the stub exports a `null` version and the T4 architecture test allows this one importer);
`src/features/devtools/contracts/popout.ts`: `POPOUT_WINDOW_NAME = "gato-devtools"`, `POPOUT_FEATURES = "popup,width=1100,height=640"`, `POPOUT_CHANNEL = "gato-devtools"`, `openPopout(deps: { open: (url: string, name: string, features: string) => Window | null }, url: string): { status: "opened"; window: Window } | { status: "blocked" }`,
`parseChannelMessage(raw: unknown, epoch: string): DevtoolsEntry | null` (`{ v: 1, epoch, entry }`; another epoch, another version or an invalid shape gives `null`);
`client/popout.tsx` (full-window console reusing the tabs, subscribing to the stream itself) and the in-page poster: the app tab's `window-sink` also posts client-side records on `BroadcastChannel("gato-devtools")`. While a pop-out is open the docked panel closes and the button shows a "popped out" state; clicking it focuses the window. `window.open` runs inside the click handler.

### Behaviors

1. `openPopout` calls `open(url, "gato-devtools", "popup,width=1100,height=640")` once and returns `{ status: "opened", window }`; a `null` result is `{ status: "blocked" }`; the panel then shows the message from the messages file (`Pop-up blocked` / `Okno zablokowane`).
2. A second click calls `open` again with the same name (the browser reuses the window; the spike showed one window) and focuses it; the docked panel stays closed while it is open.
3. `parseChannelMessage({ v: 1, epoch: "e1", entry }, "e1")` returns the entry; epoch `"e2"`, `{ v: 2, ... }`, `null` and a non-object give `null`.
4. The page: `/gato-devtools` with the console enabled renders the pop-out; with `NODE_ENV=production`, the flag off or the module disabled it calls `notFound()` (T16 proves `404` on a built server).
5. Rendered: a client `slot` entry posted on the channel by the app tab appears in the pop-out list; reloading the app tab does not stop the pop-out's own stream (it has its own `EventSource`).

### Security rules

The channel is same-origin and same-profile by the platform; messages are validated with `parseChannelMessage` before they enter the store. The page is the second place that must answer `404` in a built server (T16).

### Mutations to kill

The window name or features changed; a second window opened; a message of another epoch accepted; the page rendering when the console is disabled; `blocked` treated as opened.

## T16. Proof: production and dev e2e

**Branch:** `feat/devtools-e2e` · **Depends on:** T8, T11b, T12, T15 · **Versions:** `core` patch.

**Status:** in progress

Seams:

- `e2e/env.ts` `appEnv(...)` adds `GATO_DEVTOOLS: "true"` for both built servers (a hostile switch: it must change nothing in a build). `e2e/core-auth.spec.ts` and `e2e/multi-org.spec.ts` (the test-writer edits them) gain assertions; the existing `e2e/production-bypass.spec.ts` is the model.
- `playwright.config.ts`: a `dev-console` project (`testMatch: "**/dev-console.spec.ts"`, its own `baseURL`) and a `webServer` entry running `npm run dev -- --port <E2E_DEV_CONSOLE_PORT>` with `TARGET_ENV=local`, the e2e database and mail environment, created only when `E2E_DEV_CONSOLE=1` (the default `npm run test:e2e` stays two servers: low RAM).
  `e2e/env.ts` `E2E_PORTS.devConsole = Number(process.env.E2E_DEV_CONSOLE_PORT ?? 3002)`. `package.json` script `test:e2e:dev-console`: `E2E_DEV_CONSOLE=1 playwright test --project=dev-console`.
- `e2e/dev-console.spec.ts` (new) and `.github/workflows/e2e-dev-console.yml` (new; triggers: nightly `schedule`, `workflow_dispatch`, and `pull_request` with `paths`: `src/features/devtools/**`, `src/shared/lib/devtools/**`, `src/shared/lib/redaction/**`, `src/shared/lib/commands/**`, `src/shared/lib/events/**`, `src/shared/lib/tenant-scope/**`, `src/shared/lib/auth/org-context.ts`, `src/shared/lib/auth/permissions.ts`, `next.config.ts`, `src/instrumentation.ts`;
  one job, `concurrency` group so two runs never overlap). `gato/modules/core.json` `files` gains the new workflow path (`.github/workflows/e2e-dev-console.yml`).

### Behaviors

1. Production servers (`core-auth` on 3000, `multi-org` on 3001, both with `GATO_DEVTOOLS=true`): `/sign-in` has zero `[data-gato-devtools-button]`; the HTML contains neither `gato-devtools` nor `__GATO_DEVTOOLS_`; `GET /api/gato/devtools/snapshot`, `GET /api/gato/devtools/stream`, `GET /api/gato/devtools/entries`,
   `POST /api/gato/devtools/session` and `GET /gato-devtools` are all `404` (the API ones with `Sec-Fetch-Site: same-origin` as a browser sends it, and without).
2. Dev server (`TARGET_ENV=local`): after signing in as `E2E_ADMIN`, `/dashboard` shows `[data-gato-devtools-button]` at the bottom right (its box right edge is 16 px from the viewport's); clicking opens a panel whose height is about 33 % of the viewport (within 2 px);
   inviting a user from the users page makes the Commands tab list `users.invite` with a step list ending in `event:users.invited` and the Events tab list `users.invited` with its subscribers; a failed invite (an invalid email rejected by the command) shows the `failed` badge and the button's red dot. Re-verify the flow against `session-gate.ts` (the admin's session is authoritative on `/admin/*` paths) and the closed admin paths (`/admin/set-role`, `/admin/remove-user`): the e2e uses only `users.invite` and the users page, never a closed endpoint. A second case bans a throwaway user through `users.ban` and the Commands tab shows `code: users.ban-...` for a refused self-ban (the literal code from `users` i18n), proving the code line on a real command.
3. Pop-out: clicking pop-out opens one new page named `gato-devtools` (a second click does not add one) and the docked panel closes; an entry created in the app tab appears in the pop-out. Playwright's headless Chromium does not block popups by default, so the "blocked" branch stays a unit test (T15).
4. Hostile dev: with `GATO_DEVTOOLS=false` set on the dev server (a second, short project run, or a unit-level assertion) the button is absent and `snapshot` is `404`.
5. All servers started by the run are stopped at the end; the report says which ports were used.

### Security rules

This task is the proof of section 5(c) of "How the console is gated". It must fail when any route answers anything but `404` in a built server.

### Mutations to kill

Not applicable to Playwright files (Stryker does not run them); the reviewer instead runs each production assertion against a deliberately broken build once (the alias removed, then `isDevtoolsEnabled` made `true`) and reports that the e2e fails, in the PR body.

Gates: `npm run test:e2e` (builds once; both servers), `npm run test:e2e:dev-console`, each under `lockf`; `npm run verify`.

## T17a. `gato-cli`: devtools tab generator and catalog

**Branch:** `feat/devtools-tabs-generator` · **Depends on:** T3 · **Parallel with:** T4 to T10 · **Versions:** `gato-cli` minor, `gatoFormat` 14 to 15, `create-gato-app` pin, `core` patch. Spec section 9 and ADR-59: a new generated file and detection needs a format bump.

**Status:** done (merged into `feat/devtools`)

Seams (`packages/gato-cli/src/generate/`, own gate `npm run verify --prefix packages/gato-cli`, mutation gate `npm run test:mutation:task --prefix packages/gato-cli -- <files>`):

- `registry.ts`: `RegistryModule.hasDevtoolsTabs: boolean` (the file `src/features/<x>/devtools.ts` exists), a renderer for `src/devtools.generated.ts`:
  `export const moduleDevtoolsTabs = enabledEntries<readonly DevtoolsTabDefinition[]>([{ module: "jobs", value: jobsDevtoolsTabs }], gatoConfig)` with the same header and config import as the other registries (`emptyGatoConfig` when the project has no `src/gato.config.ts`); an empty list when no module has tabs (`never[]`).
- `index.ts`: `GENERATED_FILES` gains `src/devtools.generated.ts`; `gato/gato.json` `generatedFiles` the same; `.prettierignore` and the `globalIgnores` in `eslint.config.mjs` (lesson `a-new-generated-file-needs-the-lint-ignores`); `packages/gato-cli/src/doctor/files.ts` and the protect hook treat it as generated.
- `extension-points.ts`: a "Dev console tabs" section (heading, table of `devtools.tabs` keys from each module's `extension-points.json` `devtoolsTabs` block, labelled `experimental`) in `EXTENSION_POINTS.md` and `src/extension-points.generated.ts`.
- `gato/gato.json` and `.gato/state.json` `gatoFormat` 15; a migration entry in `packages/gato-cli/src/migrate/` for projects on 13 (the file is only generated, the migration regenerates and adds the ignore lines); `.gato/bin/gato.mjs` rebuilt with `npm run build --prefix packages/gato-cli` and committed with the change (`gato/CLAUDE.md`); `packages/create-gato-app` pin and `gato-cli` version raised together.
- `src/devtools.generated.ts` is created in the repository (no module has tabs yet, so it is the empty list) and imported nowhere until T17b.

### Behaviors

1. `renderRegistry` with no module having `devtools.ts` renders `export const moduleDevtoolsTabs: never[] = [];` in `src/devtools.generated.ts`; with `jobs` having it, the file imports `devtoolsTabs as jobsDevtoolsTabs` from `@/features/jobs/devtools` and lists `{ module: "jobs", value: jobsDevtoolsTabs }` wrapped by `enabledEntries(..., gatoConfig)`.
2. `gato generate` is idempotent (a second run changes nothing) and CI's `git diff --exit-code` stays clean; the file is in `GENERATED_FILES` and in `doctor --files`'s generated list.
3. The catalog: a module's `extension-points.json` with `"devtoolsTabs": { "jobs.queues": { "stability": "experimental", "description": "..." } }` produces a "Dev console tabs" section row; a module without the block adds none.
4. A project at `gatoFormat` 14 updated by `gato update` ends with 15 and the new file present; a fresh `gato create` project has the file; `gato list`/`doctor` accept 15.
5. `npm run build --prefix packages/gato-cli` leaves `.gato/bin/gato.mjs` equal to what is committed (CI's `git diff --exit-code -- .gato/bin/gato.mjs`).

### Mutations to kill

The detection of `devtools.ts` swapped for `module.ts`; the file missing from `GENERATED_FILES`; `enabledEntries` omitted (disabled modules' tabs would load); the format number not bumped in one of the three places; the catalog section rendered for a module without tabs.

Docs and website: the `gato-cli` page (generated files list), T19.

## T17b. Module tabs runtime

**Branch:** `feat/devtools-module-tabs` · **Depends on:** T11a, T17a · **Versions:** `core` patch.

**Status:** done (merged into `feat/devtools`)

Seams:

- `src/features/devtools/contracts/devtools-tabs.ts`: `defineDevtoolsTab(tab: DevtoolsTabDefinition): DevtoolsTabDefinition` with `DevtoolsTabDefinition = { id: string; priority: number; label: string (the tab's visible English label); kinds: readonly string[]; component: () => Promise<{ default: ComponentType<DevtoolsTabProps> }> }`,
  `DevtoolsTabProps = { entries: DevtoolsEntry[]; snapshot: DevtoolsSnapshot | null }`, `class DevtoolsTabError extends Error` (`name = "DevtoolsTabError"`), `createDevtoolsTabRegistry(input: readonly { module: string; value: readonly DevtoolsTabDefinition[] }[]): readonly RegisteredDevtoolsTab[]` (sorted by `priority`, then id; throws one `DevtoolsTabError` listing every problem joined by `\n`).
  Problem lines: `devtools tab id must start with "<module>.": <id>`, `duplicate devtools tab: <id>`, `devtools tab <id> has a kind outside "<module>.": <kind>`, `devtools tab <id> must list at least one kind`.
- `client/tabs/module-tabs.tsx`: imports `moduleDevtoolsTabs` from `@/devtools.generated` (only here, so only the stripped client reaches it), builds the registry, renders each tab lazily inside its own error boundary through `DevtoolsTab` (a wrapper component that carries `__GATO_DEVTOOLS_CLIENT__` and passes the tab only the entries whose `kind` starts with its kinds); `tabs/index.ts` appends the module tabs after the nine core tabs.
- Architecture tests: `devtools-tab-files-are-reached-only-from-the-generated-file.test.ts` (any `src/features/*/devtools*.ts(x)` is imported only from `src/devtools.generated.ts` or from its own folder) and `devtools-tab-components-use-client.test.ts` (every component file a `devtools.ts` imports begins with `"use client"`).
- `src/shared/lib/devtools/probe.ts` already lets a module record `devtoolsProbe.record("<x>.<kind>", build)`; the sink accepts the kind when `<x>` is an installed module (T6).

### Behaviors

1. A tab `{ id: "jobs.queues", kinds: ["jobs.enqueue"] }` for module `jobs` passes; `{ id: "queues" }` fails with `devtools tab id must start with "jobs.": queues`; two tabs with the same id fail with `duplicate devtools tab: jobs.queues`; `kinds: ["runs.x"]` fails with `devtools tab jobs.queues has a kind outside "jobs.": runs.x`;
   several problems are reported together, in one error, in that order.
2. A tab of a disabled module is absent (`enabledEntries` in the generated file); the registry is sorted by `priority` then `id`.
3. A tab that throws while rendering shows its error text in place and the panel and the other tabs keep working (Testing Library); a tab receives only entries of its own kinds (a `command` entry is not passed to a `jobs.*` tab).
4. `bundle check` (T4) still passes with a real tab present: the tab component is replaced with the entry (run once with a temporary test module, not committed).

### Security rules

Module tabs run in the browser of the developer inside the dev console only; they are reachable only through the stripped client. Tab entries are redacted by the same sink.

### Mutations to kill

The id prefix check removed; the duplicate check removed; the kinds prefix check removed; disabled modules' tabs kept; the error boundary around the whole panel instead of each tab; the unfiltered entries passed to a tab.

Docs and website: the `gato-extend` skill and "Dev console tabs" docs, T19.

## T18. Jobs tab (milestone 2)

**Branch:** `feat/devtools-jobs-tab` · **Depends on:** T17b · **Versions:** `jobs` next minor (its manifest already owns `src/features/jobs/**`), `core` patch for the enqueue probe.

**Status:** not started (milestone 2)

Scope (recommended, Q6 and Q7): the enqueues of the current request and the queue counts. No failed-job list and no actions: the tab links to `/admin/jobs`.

Seams:

- A probe in `createJobEnqueuer` (`src/shared/lib/jobs/enqueue.ts`) records `jobs.enqueue`: `{ job: string; organizationId: string; via: "outbox" | "direct"; jobKey: string | null }`.
- `src/features/jobs/devtools.ts`: `export const devtoolsTabs = [defineDevtoolsTab({ id: "jobs.queues", priority: 50, label: "Jobs", kinds: ["jobs.enqueue"], component: () => import("./devtools-tab") })]` and `src/features/jobs/devtools-tab.tsx` (`"use client"`).
- The live counts: `src/features/jobs/services/commands/devtools-overview.ts` (`"use server"`): `devtoolsJobsOverview(confirmation?: unknown)` returning the `counts` and `workers` parts of `getJobsOverviewQuery()` (`src/features/jobs/services/queries/jobs-overview-query.ts`; it starts with `requireModuleAccess("jobs")`), with `assertServiceModeConfirmed(context, confirmation)`
  right after the guard (the server-entrypoints architecture test requires it even for a read), called from the tab through `useServiceModeAction().run` (a superadmin in service mode sees the confirmation dialog; spec 7.10 said "through the same query as `/admin/jobs`").
  The tab shows the "Redis not configured" state `getJobsOverviewQuery` already returns.
- `src/features/jobs/extension-points.json` gains `"devtoolsTabs": { "jobs.queues": { "stability": "experimental", "description": "Enqueues of the request and queue counts in the dev console" } }`.

### Behaviors

1. With a recording sink, `enqueueJob(origin, "jobs.outbox-prune", {}, {})` in memory runtime records `{ job: "jobs.outbox-prune", organizationId: "org-1", via: "direct", jobKey: null }`; the outbox path `via: "outbox"`; the result of `enqueueJob` is identical without a sink.
2. `devtoolsJobsOverview()` as a member (jobs is `adminOnly`) fails the way `requireModuleAccess` does (`notFound`); as an admin returns `{ counts, workers }` equal to the overview query's; in service mode without confirmation it returns the service-mode error before any Redis or Prisma call; with a confirmation for another organization the same error.
3. The tab lists the enqueues of this page and the counts per queue (`waiting`, `active`, `failed`) as numbers; with Redis down it shows the existing unavailable state and the enqueue list still works.
4. `npm run gato -- generate` adds `jobsDevtoolsTabs` to `src/devtools.generated.ts`; the bundle check still passes.

### Mutations to kill

The probe recording before the enqueue succeeds; `via` swapped; the service-mode assertion removed; counts of another organization's jobs shown; the failed-job list leaking (not part of this scope).

Gates add `npm run test:integration` (the overview action against real Redis and Postgres is covered by the existing jobs integration setup) and `npm run verify:modules`.

## T20. Guard state in the Context tab (new)

**Branch:** `feat/devtools-guard-state` · **Depends on:** T11b, T12 · **Versions:** none in the task (ADR-87). Spec 7.5 (Context tab) gains a "Guard state" block.

**Status:** done (merged into `feat/devtools`)

Why: after ADR-82 and #301/#302 a developer asking "why can't I sign in or change this role" needs the suspension, session-gate and last-admin facts in one place.
The console routes carry no user session (D9), so the data comes from a server action, like T18.

Seams:

- `src/features/devtools/services/guard-state.ts` (`"use server"`): `devtoolsGuardState(confirmation?: unknown): Promise<OperationResult<GuardState>>` where
  `GuardState = { suspended: boolean; banExpires: string | null; sessionGate: { authoritative: boolean; path: string }; activeAdmins: number; isLastActiveAdmin: boolean }`.
  First statements: `isDevtoolsEnabled()` (not enabled: `notFound()`), `getOrgContext()`, `assertServiceModeConfirmed(context, confirmation)`; then Prisma. The tab calls it through `useServiceModeAction().run`.
- `suspended` and `banExpires` of the current user use `isSuspended` from `src/shared/lib/auth/account-status.ts`; `sessionGate.authoritative` is `requiresAuthoritativeSession(path)` from `session-gate.ts` for the page's path;
  `activeAdmins` counts users whose stored role is `admin` or `superadmin` and who are not suspended at `now`, the definition of ADR-82 D3 (`remainingActiveAdmins` is `users`-owned: devtools does not import another module, it repeats the query in `services/`).
  This is a read of `User` (no `organizationId`), allowed through `getOrgContext()`; it returns only counts and booleans, no other user's id, email or name.
- `client/tabs/context/guard-state.tsx` renders the block; `contracts/views/context.ts` gains `guardRows(state): { label: string; value: string; tone: "ok" | "warn" }[]`.

### Behaviors

1. A signed-in non-suspended admin on `/pl/admin/users`, two active admins: `{ suspended: false, banExpires: null, sessionGate: { authoritative: true, path: "/admin/users" }, activeAdmins: 2, isLastActiveAdmin: false }`;
   the same user as the only active admin gives `activeAdmins: 1, isLastActiveAdmin: true`; a suspended second admin (`banned: true`, `banExpires: null`) is not counted.
2. A ban that expired yesterday (`banExpires` in the past) is not suspended and is counted; `banExpires` equal to now is suspended (`>=`, ADR-82 D2).
3. `/dashboard` gives `sessionGate.authoritative: false`; the locale prefix is stripped before the check.
4. Service mode without confirmation returns the service-mode error and no Prisma query ran; with the console disabled the action is `notFound()`; with no organization it throws `NoOrganizationError` as `getOrgContext()` does.
5. Isolation (integration, two organizations): the counts do not change with the active organization (admins are global), and the result contains no email, name or id of another user (the serialised result is compared to a literal).
6. `guardRows` renders `activeAdmins: 1` as `{ label: "Active admins", value: "1", tone: "warn" }` with the text `last active admin` and `2` as `tone: "ok"`; a suspended user shows `suspended until <date>` or `suspended (no end)`.

### Security rules

Counts and booleans only; no list of admins; the action is behind `isDevtoolsEnabled()`, the session and the service-mode guard; the architecture test `server-entrypoints-guard` passes without an exception.

### Mutations to kill

A suspended admin counted; `>` instead of `>=` on `banExpires`; the locale prefix not stripped; the service-mode assertion removed; the module-enabled check removed; `isLastActiveAdmin` computed as `activeAdmins <= 2`; another user's email in the result.

Gates add `npm run test:integration`.

## T19. Docs, ADR, lessons

**Branch:** `docs/devtools` · **Depends on:** all of milestone 1 (T1 to T17b, T16, T20) · **Versions:** none (docs are `gatoOnly`), `AGENTS.md` and the skill are core files: `core` patch.

**Status:** this pull request

Deliverables (all English):

- `docs/adrs/79-the-dev-console-is-development-only-and-the-production-build-replaces-its-client-with-a-stub.md` (79 is free today; 82 and 85 to 90 are taken; the next free number at merge; copy `docs/adrs/TEMPLATE.md`; rejected alternatives from the spec: a runtime flag in the client bundle, a workspace package with export conditions, shadow DOM, an iframe panel, a portal pop-out, entries in the database; enforcement: the three layers above), and its row in `docs/adrs/README.md`.
- `docs/21-dev-console.md` (what it shows, turning it off with `GATO_DEVTOOLS=false` or `modules.devtools.enabled: false`, why it is never in production and how that is checked, privacy: what is never collected and the redaction rules, the shortcut and the pop-out) and `docs/21b-dev-console-usage.md` (reading a command's timeline, finding a tenant-scope refusal, N+1 hints, a module tab with `devtools.ts` and `devtoolsProbe.record`, the page-versus-action request grouping of the spike).
- Updates: the environment variable docs (`GATO_DEVTOOLS`, `GATO_DEVTOOLS_SQL_PARAMS`), `docs/self-hosting.md` (the console is absent from the image), `AGENTS.md` Task Router row "See what a request did: the dev console, `docs/21-dev-console.md`" (check `src/__tests__/architecture/agent-instructions-fit-the-budget.test.ts` first and shorten another row if the budget is exceeded; `AGENTS.md` may cite only paths that exist, `cited-paths-exist.test.ts`),
  `.agents/skills/gato-extend/SKILL.md` (module tabs), the testing guide (`check:devtools-stripped`, the `dev-console` e2e project), `EXTENSION_POINTS.md` (generated).
- Lessons in `docs/lessons/` (and the `docs/lessons.md` index), one per spike finding: a webpack alias that does not apply to an `@/` specifier; a stub marker that is tree-shaken; a page render and its action are two traces; editing `next.config.ts` restarts the dev server and drops an in-memory buffer; `headers()` is async so a synchronous probe cannot read the cookie (D7).
- Release note for the core minor: the console, `GATO_DEVTOOLS*`, the jobs registry check now flagging `hashedKey`, `privateKey` and `api-key` (D10), `gatoFormat` 15 and `gato-cli` (T17a).
- Follow-ups after the milestone merges (separate PRs, merged after the release that ships them): `webamigos/gatojs-docs` (pages for the console, the env variables, the `gato-cli` generated-files list, the extension-points catalog) and `webamigos/gatojs-website` (a feature mention with a screenshot of the panel; the logo asset already lives there).

Gates: `npm run verify`; `prettier --check` on the new Markdown; the links resolve.

---

## Later (not tasks)

Recorded so they are not lost; each needs its prerequisite to ship first and gets its own plan then.

- Redis and S3 connectivity in the Modules tab: after the storage module (`docs/plans/2026-12-04-storage-module.md`); a connectivity probe needs the provider contract it defines.
- Rate-limit counters from Redis: after the Redis limiter (`docs/plans/2026-12-07-auth-rate-limit-redis.md`); the counters' key layout is defined there.
- Ratchet floor and mutation status: not planned (repository CI, not a runtime concern).

## Versions, manifests and generated files: summary

| Item                                                                                 | Change                                                                                                                                                                                                                                                              | Task     |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `core` (`gato/modules/core.json`, `kit/modules/core.json`, `.gato/state.json`)       | `0.61.4` to a minor in the final pull request `feat/devtools` into `main` (one bump, ADR-87); no task bumps; `files` gains `src/features/devtools/**`, `src/app/api/gato/devtools/**`, `src/app/[locale]/gato-devtools/**`, `.github/workflows/e2e-dev-console.yml` | T3, T16  |
| generated registries and `EXTENSION_POINTS.md`                                       | regenerate with the `devtools` module (and later the tab section)                                                                                                                                                                                                   | T3, T17a |
| `src/devtools.generated.ts`                                                          | new generated file (empty list until a module has tabs)                                                                                                                                                                                                             | T17a     |
| `gatoFormat`                                                                         | 14 to 15 (`gato/gato.json`, `.gato/state.json`, CLI)                                                                                                                                                                                                                | T17a     |
| `gato-cli` and `create-gato-app`                                                     | minor and the exact pin, bundle `.gato/bin/gato.mjs` rebuilt                                                                                                                                                                                                        | T17a     |
| `jobs`                                                                               | next minor                                                                                                                                                                                                                                                          | T18      |
| `mutation-gate.json`                                                                 | `critical` gains `src/features/devtools/services/`, `src/shared/lib/redaction/` (human approval, no `allowed` entries by agents)                                                                                                                                    | T3       |
| `package.json`, `Dockerfile`, `next.config.ts`                                       | `check:devtools-stripped`, the builder-stage check, the phase function                                                                                                                                                                                              | T4       |
| `@gatojs/env`, `@gatojs/observability`, Prisma schema, `.env.selfhost.example`, Helm | no change                                                                                                                                                                                                                                                           | none     |

## Risks and open questions (owner decides later; the plan assumes every recommendation)

| #   | Question or risk                                                                                                                                                                                             | Recommendation                                                                                                                                                                                                                           |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | The routes, services and instrumentation branch stay in production builds as dead code (they answer `404`); removing them physically needs build-time file filtering.                                        | Accept. The constant plus the e2e on built servers and the Dockerfile check prove it; physical removal adds a fragile build step.                                                                                                        |
| Q2  | D11: console messages outside the generated `i18n/` folder so they never reach production pages.                                                                                                             | Accept the deviation; the cost is one parity test.                                                                                                                                                                                       |
| Q3  | D8: "loopback" needs a loopback `Host` and a single loopback `x-forwarded-for`; both are client-supplied, so a deliberate forger on the network passes (T8 checks that the header is visible in `next dev`). | Accept; fails closed, and the console is off in production. Residual risk: a forging client on the dev network can read unattributed entries (redacted server logs and similar). Owner may prefer to drop unattributed entries entirely. |
| Q4  | D7: async `headers()` forces deferred attribution (`settled()`, request-id binding). A page with no slot render or probe is attributed through the request-id map only.                                      | Accept; fallback if attribution proves flaky: entries without a session are shown to every session that passes `isLoopbackRequest`.                                                                                                      |
| Q5  | Prisma `$on("query")` with the `PrismaPg` adapter and `$extends` is unverified (T10 step 0).                                                                                                                 | Verify first; fallback to model and operation timing entries from the tenant-scope extension (no SQL text).                                                                                                                              |
| Q6  | Ship module tabs (T17a, T17b: a `gatoFormat` bump and a `gato-cli` release) in milestone 1?                                                                                                                  | Yes, but last in the milestone, so a format bump is the only coordinated release step; T18 (Jobs tab) is milestone 2.                                                                                                                    |
| Q7  | The Jobs tab reads live counts through a server action that must follow the service-mode contract.                                                                                                           | Counts and enqueues only; failed jobs stay on `/admin/jobs`.                                                                                                                                                                             |
| Q8  | Heartbeat: spec 15 s, spike 5 s.                                                                                                                                                                             | 5 s (the measured value; dev only).                                                                                                                                                                                                      |
| Q9  | ADR number: 79 (the spec's) or the next free.                                                                                                                                                                | 79 if free at merge, else the next free; renumber at merge as `docs/adrs/README.md` says.                                                                                                                                                |
| Q10 | `critical` additions in `mutation-gate.json` for `services/` and `redaction/`: a human approves each tightening.                                                                                             | Approve both; they hold the guard, the sink and redaction.                                                                                                                                                                               |
| Q11 | Run the bundle check in the `Dockerfile` builder stage (the published image).                                                                                                                                | Yes (T4): it costs seconds and checks the artifact that ships.                                                                                                                                                                           |
| Q12 | Hostile e2e switch (`GATO_DEVTOOLS=true` on both built e2e servers).                                                                                                                                         | Yes (T16).                                                                                                                                                                                                                               |
| Q13 | `dev-console` e2e runs nightly, on dispatch and on path-filtered pull requests (spec Q9).                                                                                                                    | Keep, with the `concurrency` group and one server at a time (RAM).                                                                                                                                                                       |
| Q14 | `docs/21*` while `docs/20*` is unused (MCP paused).                                                                                                                                                          | Keep 21 (spec); the gap is harmless.                                                                                                                                                                                                     |
| Q15 | D10: the jobs registry check becomes stricter.                                                                                                                                                               | Accept with the release note; no jobs payload in the repository uses those keys (the test-writer greps `moduleJobs` schemas and reports).                                                                                                |
| Q16 | D5: `TARGET_ENV=production` is never enabled even with `GATO_DEVTOOLS=true`.                                                                                                                                 | Accept.                                                                                                                                                                                                                                  |
| R1  | Next 16 upgrades can change `resolveAlias`, request span names or the dev server restart rules.                                                                                                              | The bundle check, the spike lessons and the `instrumentation` tests are the tripwires; `gato-upgrade-dependency` skill when bumping `next`.                                                                                              |
| R2  | React strict mode records client probes twice in development.                                                                                                                                                | `useDevtoolsRecordOnce` limits it to one per mount; a duplicate in strict mode is tolerated (development only).                                                                                                                          |
| R3  | The strip depends on one exact specifier; a refactor that renames `client/index.ts` silently disables the alias.                                                                                             | T4's architecture tests plus the canary make that a red build.                                                                                                                                                                           |
