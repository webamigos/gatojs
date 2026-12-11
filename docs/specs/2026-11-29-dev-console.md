# GatoJS dev console, and `TARGET_ENV` as its prerequisite

Status: **in progress** on `feat/devtools` (integration branch, ADR-87), not yet on main — `TARGET_ENV` prerequisite is on main (#168, #170-#172); merged into `feat/devtools`: T1 #321, T2 #322, T3 #324, T5a #328, T6 #330, T5b #332, T5c #334, T7 #335, T10 #337, T8 #338, T4 #351, T9 #352, T17a #353; T11a in PR #355; missing: T11b, T12-T16, T17b, T18, T19, T20; decided (all 15 open questions, section 13).

Date: 2026-11-29, against `main` at `cd158a7` (GatoJS `0.48.0`, `next` `16.4.6`, `react` `19.3.1`, `sonner` `^2.0.7`,
`@opentelemetry/sdk-trace-node` `^2.7.1`). Drafted by an agent for Patryk. All 15 open
questions are decided (section 13), per the owner's go-ahead on the recommendations (2026-11-29); the owner may revise. The plan is `docs/plans/2026-12-04-dev-console.md`; section 12 is the outline it expanded.
**Revised: 2026-12-08 (owner).** Additions: the Commands tab shows the error `code` of ADR-88; the Context tab gains a guard-state block (suspension, session gate, active-admin count, read through `getOrgContext()`); the Modules tab shows `requiresCore` compatibility, the core version and `gatoFormat`, `TARGET_ENV` and configured providers (names and presence only). Redis and S3 connectivity and rate-limit counters are later, after the storage module and the Redis limiter. Execution follows ADR-87 (integration branch `feat/devtools`, one version bump in the final pull request, `gatoFormat` 15). Details: the plan's "Revision 2026-12-08".

Owner's brief (Patryk, 2026-11-29): developers building UIs on GatoJS should see what happens in the app (commands
that ran, modules that are loaded, and so on). On by default in development, always absent in production. A GatoJS
logo button in the bottom-right corner opens a bottom panel (about a third of the screen) with tabs, resizing,
maximize and pop-out to a separate window. Corrections the same day: the button sits in the **bottom-right** corner,
and it uses the logo from the website repository.

Roadmap order (approved 2026-11-28): after BullMQ, first the `TARGET_ENV` task (part A), then the dev console
(part B). The jobs spec (`docs/specs/2026-11-28-jobs-module.md`) and the MCP spec
(`docs/specs/2026-11-28-mcp-module.md`) feed later tabs (sections 7.10 and 7.11).

Sources read for this spec:

- GatoJS `main` at `cd158a7`: `CLAUDE.md`, `AGENTS.md`, `EXTENSION_POINTS.md`, `docs/adrs/README.md`, ADR-59 to
  ADR-72 (in particular ADR-60 `gato.config.ts`, ADR-61 and ADR-70 events, ADR-62 `runCommand`, ADR-64 mail, ADR-66
  egress, ADR-67 one published image, ADR-68 slots incl. the `app.root` amendment, ADR-69 overrides), the jobs and MCP
  specs, `src/shared/lib/{commands,events,modules,auth,tenant-scope}/`, `src/shared/lib/prisma.ts`,
  `src/shared/lib/logger.ts`, `src/instrumentation.ts`, `src/app/layout.tsx`, `src/app/[locale]/layout.tsx`,
  `src/proxy.ts`, `src/components/ui/sonner.tsx`, `src/shared/lib/security-headers.ts`,
  `src/features/audit-logs/services/redact.ts`, `packages/env/src/{core-env-schema,create-env,mail}.ts`,
  `packages/observability/src/`, `next.config.ts`, `Dockerfile`, `railway.toml`, `deploy/helm/gatojs/values.yaml`,
  `.env.example`, `.env.selfhost.example`, `playwright.config.ts`, and the lessons
  `a-lazy-import-in-the-client-registry-still-ships-to-the-browser.md` and
  `esbuild-bundles-a-literal-dynamic-import.md`.
- Prior art, read for ideas only (no code copied):
  - TanStack Query Devtools ([docs](https://tanstack.com/query/latest/docs/framework/react/devtools)): floating toggle
    with `buttonPosition` defaulting to `bottom-right`, panel `position` defaulting to `bottom`, open state kept in
    `localStorage`, the devtools component renders only when `NODE_ENV === "development"`, and a separate
    `/production` entry for a deliberate lazy load. TanStack Devtools
    ([configuration](https://tanstack.com/devtools/latest/docs/configuration)): trigger position, `panelLocation`,
    `openHotkey`, `requireUrlFlag`. TanStack Router Devtools follows the same shape.
  - Next.js dev indicator ([`devIndicators`](https://nextjs.org/docs/app/api-reference/config/next-config-js/devIndicators)):
    defaults to `bottom-left`, can be moved or turned off with `devIndicators: false`.
  - Laravel Telescope (watchers per kind: requests, commands, queries, events, jobs, logs, mail, gates; hidden request
    parameters; a gate in non-local environments) and Laravel Debugbar (per-request collectors, duplicate-query
    hints, off unless debug mode).
  - Symfony Web Profiler (a per-request token in `X-Debug-Token`, a toolbar bound to the request that rendered the
    page, the bundle registered only in the `dev` environment).
  - Nuxt DevTools (`Shift+Alt+D`, a floating button, a separate panel client, popup through the Document
    Picture-in-Picture API, the module active only in development).
  - open-mercato (`/Users/patryk/Workspace/webamigos/open-mercato` at `d642a49e90`):
    `.ai/specs/implemented/SPEC-041k-devtools.md` and `packages/ui/src/backend/devtools/` (UMES DevTools panel,
    `Ctrl+Shift+U`, polling every 3 s), `.ai/specs/2026-06-17-platform-map-introspection.md` (a CLI-first
    introspection of every registry, "dev-only by default"). What we take and what we avoid: section 3.
  - project A, an earlier Web Amigos project: `AGENTS.md` "TARGET_ENV",
    `.env.example`, `next.config.ts` (the `NEXT_PUBLIC_TARGET_ENV` mirror), `src/shared/lib/env.ts` (`TARGET_ENVS`),
    `src/app/api/diag/env/route.ts` (presence booleans, never values). Section A.
  - The logo: `webamigos/gatojs-website` at `origin/main`, `public/favicon.svg` and `src/components/Logo.astro`
    (section 8.2).

Naming follows the English-first and Gato naming rules: new names say `gato`/GatoJS; existing spellings (`wa:*`
regions, `npm run wa --`, `.wa/kit.json`) stay until the rename plan.

---

# Part A: `TARGET_ENV`

## 1. Why

`NODE_ENV` answers "how was this built", not "where does it run". Next.js sets it to `production` in every built
server, so today:

- the e2e suite runs `node .next/standalone/server.js` with `NODE_ENV=production`, and every production startup rule
  (ADR-64 mail, the example-secret refusals of `BETTER_AUTH_SECRET`, `API_KEY_PEPPER`, `ENCRYPTION_MASTER_KEY`) applies
  to a throwaway test server;
- a staging deploy is indistinguishable from production (OpenTelemetry reports
  `deployment.environment.name = NODE_ENV`, so both say `production`);
- there is no safe way to say "this may run a demo seed or a dev console", because a dev server pointed at a staging
  database still says `development`.

project A solved this with `TARGET_ENV` (`local | test | e2e | ci | staging | production`), Zod-validated at
boot. GatoJS adopts the same values.

## 2. Decision (proposed)

### 2.1 Schema

`TARGET_ENV` joins `coreEnvSchema` in `packages/env/src/core-env-schema.ts`:

```ts
export const TARGET_ENVS = ["local", "test", "e2e", "ci", "staging", "production"] as const;
```

- Trimmed and lower-cased, blank → unset (`blankAsUndefined`, like `MAIL_PROVIDER`). An unknown value is a startup
  error listing the allowed values.
- **Unset is derived from `NODE_ENV`** (decided, Q1): `development` → `local`, `test` → `test`,
  `production` → `production`. The derivation is one pure function, `resolveTargetEnv(raw)` in `@gatojs/env`, used by
  the schema and by anything that reads the raw environment (scripts, the worker).
- `targetEnv` is exported on `env` like every other variable (`env.TARGET_ENV`), typed `TargetEnv`.

Deriving keeps every existing deploy starting unchanged (it was `production` and still is), and the failure mode of a
forgotten value is the strict one: a staging deploy that forgot `TARGET_ENV` behaves like production, never the
other way round. project A makes the variable required; that alternative was rejected (Q1).

### 2.2 `NEXT_PUBLIC_TARGET_ENV`

`next.config.ts` mirrors it at build time, as project A does:

```ts
env: { NEXT_PUBLIC_TARGET_ENV: process.env.NEXT_PUBLIC_TARGET_ENV ?? process.env.TARGET_ENV ?? "" }
```

Caveat specific to GatoJS: **one image serves every environment** (ADR-67: a project publishes one multi-arch image
and promotes it). A value inlined at build time is the build's, not the deployment's, and the published image is built
without `TARGET_ENV`, so the mirror is `""` there. Rules:

- nothing that decides security or visibility reads `NEXT_PUBLIC_TARGET_ENV`; the dev console's client gate is
  `NODE_ENV` (section 6.2), its server gate is the runtime `env.TARGET_ENV`;
- a client component that needs the real value (an environment badge, a client logger) gets it from the server: the
  root layout renders `data-target-env={env.TARGET_ENV}` on `<html>` and `useTargetEnv()` reads it.

The mirror stays, display-only (Q13): it is documented as the build's value, empty in published images, and never read for security or visibility.

### 2.3 Defaults per place

| Place | Value | Why |
| --- | --- | --- |
| `.env.example` | `TARGET_ENV=local`, with a comment block like project A's | developers copy it |
| `vitest.config.ts` (`test.env`) | `TARGET_ENV: "test"` | tests never depend on a developer's `.env` (project A pins it the same way) |
| `e2e/env.ts` `appEnv()` | `TARGET_ENV: "e2e"` | the built e2e servers stop counting as production |
| `.github/workflows/*.yml` steps that start the app or run scripts | `TARGET_ENV: ci` | |
| `Dockerfile` (runner stage) | `ENV TARGET_ENV=production` | an image is production unless a deploy says otherwise; overridable |
| `.env.selfhost.example` | `TARGET_ENV=production` | explicit for operators |
| `deploy/helm/gatojs/values.yaml` `env` | `TARGET_ENV: production` | a staging release sets `staging` in its values file |
| Railway | set per environment in the dashboard (ADR-67: no `railway.json`); `docs/self-hosting.md` and the deploy docs say `staging` for the staging environment | |
| `scripts/lib/architecture/selfhost.ts` (sets `NODE_ENV = "production"`) | also `TARGET_ENV = "production"` | the selfhost check keeps testing the strict rules |

### 2.4 What reads it

| Consumer | Today | With `TARGET_ENV` |
| --- | --- | --- |
| ADR-64 production mail rule (`packages/env/src/mail.ts`) | `NODE_ENV === "production"` | `TARGET_ENV === "production"` (brief: production only). `staging` without a provider logs one startup warning `no mail provider configured for staging: mail is only logged`. Staging stays non-strict (Q2). |
| Example-secret refusals (`BETTER_AUTH_SECRET` in core, `API_KEY_PEPPER`, `ENCRYPTION_MASTER_KEY` in their modules' `env.ts`) | `NODE_ENV === "production"` | `TARGET_ENV` is `staging` or `production` (Q3). Module schemas read `TARGET_ENV` the way they read `NODE_ENV` today (an optional field in their own schema, resolved through `resolveTargetEnv`). |
| OpenTelemetry resource (`src/instrumentation.ts`) | `deployment.environment.name = NODE_ENV` | `= TARGET_ENV` |
| Seeds and demo data | none in the kit yet | Rule for any future seed: `assertSeedAllowed(targetEnv)` allows `local`, `test`, `e2e`, `ci`, `staging` (an allowlist, as project A's demo seed); anything else, including unset-derived `production`, stops with `seeding is not allowed in TARGET_ENV=production`. `admin:create` is not a seed: it stays allowed everywhere. |
| e2e `globalSetup` database reset | database name ends with `_e2e` | also requires `TARGET_ENV=e2e` (defence in depth) |
| Integration `resetDatabase()` | database name ends with `_test` | also requires `TARGET_ENV` of `test` or `ci` |
| uploads Railway volume rule (`storage-env.ts`) | `NODE_ENV === "production"` | unchanged: it is about a built server on Railway, not about the environment's role |
| Dev console visibility | n/a | section 6 |
| `wa doctor` | n/a | prints the resolved `TARGET_ENV` and whether it was derived |

A production diagnostics endpoint like project A's `/api/diag/env` (presence booleans for admins) is not in v1 (Q14: later); the dev console's Context tab shows the same presence booleans in development (section 7.5).

### 2.5 Migration and breaking note

- Not breaking with the derived default (Q1): every deploy that starts today starts after the change.
- Behaviour changes a project may notice: e2e and CI servers no longer refuse example secrets or a missing mail
  provider (they never send real mail; mailpit is configured anyway); OTel environment names change for staging once
  `TARGET_ENV=staging` is set.
- `@gatojs/env` gets a minor release (new export `TARGET_ENVS`, `resolveTargetEnv`, `TargetEnv`). No `kitFormat`
  bump: env variables are not a CLI contract (ADR-59).
- Rejected (Q1): making it required would be a breaking change: `feat(env)!:` with a `BREAKING CHANGE:` footer, a release
  note naming the variable and the values, and one release of warning first (`TARGET_ENV is not set; it will be
  required in 0.NN`).

### 2.6 Enforcement

- `packages/env/src/__tests__/target-env.test.ts`: every value, blank, mixed case, unknown value, every derivation.
- `packages/env/src/__tests__/mail.test.ts`: the production rule keyed on `TARGET_ENV`, the staging warning.
- `src/__tests__/architecture/env-example-passes-validation.test.ts` covers the new line.
- A new architecture test `target-env-is-the-only-environment-switch.test.ts`: outside the allowlisted files
  (`instrumentation.ts`, `run-command.ts`'s dev reload rule, `storage-env.ts`, the logger, the dev console gate),
  a `process.env.NODE_ENV === "production"` comparison in `src/` or `packages/env/` fails with "use env.TARGET_ENV".

---

# Part B: the dev console

## 3. What the prior art teaches

| Source | Take | Avoid |
| --- | --- | --- |
| TanStack Query/Router Devtools | Floating toggle, bottom panel, state in `localStorage`, a component that is a no-op outside development, a separate entry for deliberate production use | Relying on a runtime `if` alone: a static import still ships the code; GatoJS replaces the entry at build time (6.2) |
| TanStack Devtools | One shell with plugin tabs; a configurable hotkey; trigger position as a setting | |
| Next.js dev indicator | Lives bottom-left by default, so bottom-right is free of it | |
| Laravel Telescope | One watcher per kind (requests, commands, queries, events, jobs, logs, gates); hidden parameters by name; nothing outside `local` without a gate | Database storage of entries: GatoJS keeps them in memory |
| Laravel Debugbar | Per-request collectors, duplicate-query hints, AJAX requests listed next to the page | |
| Symfony Profiler | A request token ties the toolbar to the request that rendered the page; the bundle is registered only in `dev` | A token in a response header: server actions and RSC navigations do not expose headers to app code |
| Nuxt DevTools | `Shift+Alt+D`, a floating button, popup through Document Picture-in-Picture | An iframe client: GatoJS sends `X-Frame-Options: DENY` (`src/shared/lib/security-headers.ts`) |
| open-mercato UMES DevTools | A tab per extension mechanism, conflict warnings, timings | (1) It reads `globalThis` **in the browser**, so server-side enrichers and events stay invisible; GatoJS collects on the server. (2) Its switch is `NEXT_PUBLIC_UMES_DEVTOOLS=true` in `.env.example`, "set to `false` in production": an opt-out that ships the panel to production when someone forgets; GatoJS strips it at build time. (3) It polls every 3 s with no server feed; GatoJS streams and falls back to polling. |
| open-mercato Platform Map | One introspection core over every registry, a `schemaVersion` on its JSON | Later: the Modules tab's snapshot (7.3) can back a `wa inspect` CLI later (Q15) |
| project A `/api/diag/env` | Presence booleans only, never values, except the two environment names | |

## 4. Goals and non-goals

Goals:

- A developer running `npm run dev` sees, without configuration, what the server did for the page and the actions
  they are clicking: commands with their hooks and results, events and subscribers, the organization context,
  permission checks, Prisma queries and tenant-scope refusals, requests and server actions, and logs, plus static
  facts: modules, slots and overrides, permissions.
- Production builds contain no dev console client code, and its server endpoints answer `404`, provably (6.4, 10).
- No cost in production: the probes in core code are one property read when the console is absent.
- Modules can add tabs (experimental, 9).
- No egress (11).

Non-goals (this release):

- Any production or staging availability (Q4).
- Editing state from the console (switching roles, replaying commands, toggling modules). Read-only.
- Persisting entries across a dev-server restart.
- Client-side React state inspection (React DevTools does that) or TanStack Query state (its own devtools).
- A `wa inspect` CLI (Q15: later).

## 5. Shape of the change

```
Core (src/shared/lib/devtools/)          Dev console module (src/features/devtools/)
  probe.ts      devtoolsProbe.record()      server/collector.ts   ring buffers, sessions
  redaction.ts  shared sensitive keys       server/install.ts     installs the sink (dev only)
  kinds.ts      entry kinds and shapes      server/otel.ts        span and log processors (dev only)
                                            server/snapshot.ts    modules, slots, permissions
Core call sites (one line each):            app routes            /api/gato/devtools/*
  runCommand, event bus, tenant scope,      slots.ts              app.root contribution
  getOrgContext, can(), Slot, ClientSlot,   client/               entry, stub, shell, tabs
  overridable, Prisma query log             i18n/{pl,en}.json
```

- **The probe is core.** Core code (`runCommand`, the event bus, the tenant-scope guard, `can()`) cannot import a
  module (ADR-59: a module does not edit core, and core does not depend on optional code). `probe.ts` has no imports,
  is client-safe and worker-safe (no `next/*`, so the jobs worker bundle check of the jobs spec, 6.4, is unaffected),
  and looks up a sink on `globalThis[Symbol.for("gatojs.devtools.sink")]`, the pattern the tenant-scope bypass store
  already uses for multi-chunk server bundles.
- **The console is a core module, key `devtools`**, owned by `kit/modules/core.json` like `auth` or `dashboard`, so it
  may touch `next.config.ts` and `src/instrumentation.ts` (section 6.2 needs both), and projects can turn it off with
  `modules.devtools.enabled: false` in `src/gato.config.ts` (ADR-60). `public: true`, no nav, no Prisma models, no
  pages besides the pop-out page.
- **Not a workspace package.** A package (`@gatojs/devtools`) would give `exports` conditions for free, but the UI
  needs the module's i18n, the client registry's slot data and the app's design tokens, and ADR-56 reserves packages
  for code that needs its own package. The build-time replacement (6.2) does what the conditions would. Rejected
  alternative in the ADR.

## 6. Visibility

### 6.1 Rules

`isDevtoolsEnabled()` (server, `src/features/devtools/server/enabled.ts`):

```
process.env.NODE_ENV === "development"          (inlined by Next at build: false in every next build)
&& isModuleEnabled("devtools")                  (src/gato.config.ts can turn it off)
&& (env.GATO_DEVTOOLS ?? env.TARGET_ENV === "local")
```

- `GATO_DEVTOOLS` (new module env variable, `flag()`, blank → unset): `false` turns the console off for one developer
  without touching the committed config; `true` turns it on in a dev server whose `TARGET_ENV` is not `local` (a
  developer running `npm run dev` against a staging database). It cannot turn anything on in a built server, because
  the first operand is a build-time constant.
- **Development (`npm run dev`, `TARGET_ENV=local`):** on by default.
- **test, e2e, ci:** off. Vitest runs `NODE_ENV=test`; e2e and CI run built servers.
- **staging and production:** absent. Not hidden, absent: no client code in the bundle (6.2), endpoints `404` (6.3).
- **Staging opt-in (brief asked for a recommendation):** not in this release. A staging deploy runs the same image as
  production (ADR-67), so a console available on staging would have to be in the production image, which breaks the
  first rule. If staging inspection is wanted later, the options are (a) a separate image built with
  `GATO_DEVTOOLS_BUILD=1` and tagged `-devtools`, gated by `TARGET_ENV=staging` **and** `superadmin`, or (b) a
  server-only, read-only inspector page for superadmins without the client panel (Telescope-like, entries of the
  superadmin's own requests only). Decided: no console on staging in v1 (Q4).

### 6.2 Keeping the client code out of production builds

"Lazy" does not mean "not bundled": a dynamic `import()` reachable from a client module is compiled for the browser
(lesson `a-lazy-import-in-the-client-registry-still-ships-to-the-browser.md`; for esbuild the same in
`esbuild-bundles-a-literal-dynamic-import.md`). So the guard is a build-time replacement, not a runtime `if`:

- Every devtools client file is reachable only through one entry, `@/features/devtools/client` (`client/index.ts`).
  An architecture test fails on any other import of `src/features/devtools/client/**`.
- `next.config.ts` becomes a function of the phase: for `PHASE_PRODUCTION_BUILD` it adds
  `turbopack.resolveAlias` (and the webpack alias, for projects that build with `--webpack`) mapping
  `@/features/devtools/client` to `src/features/devtools/client/stub.tsx`, which exports the same names as
  components that render `null` and carries the marker string `__GATO_DEVTOOLS_STUB__`.
- On top of that, the `app.root` contribution (6.5) returns `null` unless `process.env.NODE_ENV === "development"`
  before it touches the entry, so a dev build that somehow lost the alias still renders nothing in a built server.
- The bundle check (6.4) is the guard that matters; Phase 0 proves the alias works with Turbopack in Next 16 before
  anything else is built (12, Task 0).

### 6.3 Server endpoints

All under `src/app/api/gato/devtools/` (not matched by the next-intl proxy, whose matcher excludes `api`):

| Route | Purpose |
| --- | --- |
| `POST session` | creates or renews the dev console session; sets the cookie (6.6) |
| `GET stream?since=<seq>` | Server-Sent Events of the caller's entries; `Last-Event-ID` resumes |
| `GET entries?since=<seq>&limit=` | the same entries for polling (fallback, and for tests) |
| `GET snapshot` | static facts: modules, slots, overrides, permissions, env presence (7.3) |
| `DELETE entries` | clears the caller's buffer |

Every handler starts with `guardDevtoolsRequest(request)` (`server/guard.ts`, `critical` in `mutation-gate.json`):

1. `isDevtoolsEnabled()` false → `404` with the body of any unknown route. The architecture test
   `module-entry-points-check-enabled.test.ts` already requires `isModuleEnabled` first in a module route handler;
   this check includes it.
2. `Host` is not the `APP_URL` host, `localhost`, `127.0.0.1` or `[::1]` (with the dev port) → `404` (DNS rebinding
   against a dev server listening on `0.0.0.0`).
3. `Sec-Fetch-Site` present and not `same-origin` → `404`. No CORS headers are ever sent.
4. For `stream`, `entries` and `DELETE`: the session cookie names a live session → otherwise `401`.
5. Responses carry `Cache-Control: no-store`.

In a built server the first check is a build-time constant, so every route is a `404` whatever the cookie, headers,
`TARGET_ENV` or `GATO_DEVTOOLS`.

### 6.4 Proof: the bundle check

`scripts/check-devtools-stripped.ts`, run by `npm run verify` after `npm run build` and in `e2e.yml` after its build:

- scans `.next/static/**/*.js` and the client reference manifests under `.next/server/` for the marker
  `__GATO_DEVTOOLS_CLIENT__` (a string constant in `client/index.ts` and the shell) and for the module ids of
  `src/features/devtools/client/` other than the stub; any hit fails with the file names;
- **proves it can see** (the ADR-66 canary idea): the stub's marker `__GATO_DEVTOOLS_STUB__` must be found in the
  scanned files, or the check stops with "devtools check found no stub marker; refusing to report a clean build";
- has a unit test on fixture directories (clean, leaked, no stub).

The existing e2e projects (`core-auth`, `multi-org`) gain two assertions: the page has no
`[data-gato-devtools-button]`, and `GET /api/gato/devtools/snapshot` answers `404`.

### 6.5 Mounting

Through the core slot `app.root` (ADR-68 amendment: rendered once by `src/app/[locale]/layout.tsx`, after the page,
inside the intl provider, for an anonymous viewer, so only `public` modules without `roles`). The `devtools` module is
`public` and contributes `devtools.console` to `app.root` from its `slots.ts` (server registry only). The contribution
is a server component: it returns `null` unless `isDevtoolsEnabled()`, and otherwise renders the client entry's
`<DevConsole targetEnv=… />`. It reads no session: the slot's rule ("a component must not read the session to show user
data here") holds, and the console gets user data only through its own endpoints.

Why the slot and not the root layout: no core layout edit, the order against other `app.root` contributions (the
`legal` cookie banner) is configurable, and a project can remove it with
`modules.app.slots["app.root"]["devtools.console"]: null`.

### 6.6 Whose data: sessions and scoping

- `POST /api/gato/devtools/session` sets `gato_devtools=<128-bit random id>`, `HttpOnly`, `SameSite=Strict`,
  `Path=/`, no `Secure` on `http://localhost`. The id is a key into the collector, nothing else.
- **Attribution.** A probe call reads the current request's cookie through `headers()` (wrapped: outside a request
  scope it throws, and the entry is unattributed). Requests from the same browser share the cookie, so every tab of
  one browser sees the same stream; each entry records the page it came from (`next-url`, else `referer` path), and
  the panel filters "this page" by default.
- **Isolation.** `stream` and `entries` return only the caller's session. A teammate on the same LAN dev server gets
  their own cookie and sees only their own requests. Entries of requests without the cookie (another browser, `curl`,
  an MCP client, an API key) go to the unattributed buffer.
- **Unattributed entries** (startup, requests without the cookie, work outside a request) are shown only to sessions
  whose request comes from a loopback address, flagged "unattributed". Requests of the same signed-in user
  that carry no cookie (MCP calls, 7.11, API keys) are not attributed to that user's sessions (Q7).
- The legal module's cookie list does not change: the cookie and `localStorage` exist only in development.

### 6.7 Request identity

Entries of one request are grouped by a request id:

- **Preferred:** OpenTelemetry. In development the module registers a `NodeTracerProvider` with an in-memory span
  processor (no exporter) when `OTEL_EXPORTER_OTLP_ENDPOINT` is unset, and adds its processor next to the OTLP
  exporter when it is set. Next.js creates its request spans once a provider exists, so `trace.getActiveSpan()` gives
  the trace id inside server components, server actions and route handlers, and the root span gives method, route,
  status and duration for the Requests tab. `activeTraceContext()` in `@gatojs/observability` already reads it.
- **Fallback** if Phase 0 shows the context does not reach every place: a per-request id from `headers()` plus the
  `next-action` header, and the time window. The tabs work either way; only grouping gets coarser.

## 7. Data sources and tabs

Every entry: `{ seq, at, session | null, requestId | null, page, kind, module | null, durationMs | null, data }`.
`kind` is a string (`command`, `event`, `context`, `permission`, `query`, `tenant-scope`, `request`, `log`,
`slot`, `override`, and `<module>.<name>` for module tabs). Tabs are listed in the order the panel shows them.

### 7.1 Commands

Probe in `runCommand` (`src/shared/lib/commands/run-command.ts`), recorded once per call, after it returns:

- key, module, `access`, `permission`, input after the first parse (redacted, 7.13), and whether a confirmation was
  passed and whether the context was in service mode;
- a step timeline with durations: module-enabled, declared, session guard, service-mode confirmation, parse,
  permission, each `before` hook by id (with "changed input" when it returned a new object), re-parse, organization
  check, `run`, each emitted event;
- the result: `success`, the user-facing `error` message, and for a thrown error its `name` and message as seen by
  `handleCommandError`, plus which step threw;
- organization id, user id, total duration.

Commands written in the manual pattern (`getOrgContext()` + `assertServiceModeConfirmed`) do not pass `runCommand`;
they appear in Requests (as server actions) and Context, not here. The tab says so in its empty state.

### 7.2 Events

Probe in the event bus (`src/shared/lib/events/event-bus.ts`): name, organization, actor, `serviceMode`, payload
(after the schema's strip, redacted), depth, each subscriber with id, module, duration and outcome (`ok` or the
logged error's name and message), "depth exceeded" entries, and rejected emits (unknown name, invalid payload, both
bugs in the emitter). Linked to the command that emitted them. Auth plugin emits (ADR-61 `eventsPlugin`) appear with
their better-auth path. Queued subscribers (jobs spec 11.3) appear as "queued" with the job name.

### 7.3 Modules (static)

From `GET snapshot`, built from the server registry and `.wa/kit.json`:

- every module: key, kit version or "project module", enabled or disabled by `src/gato.config.ts`, `public`, access
  policy after config, route prefixes, nav ids, declared commands, events, subscribers (with the events they listen
  to), slots and contributions, component handles and overrides, permissions with default roles, env variables of its
  schema with **presence booleans only**;
- `gato.config.ts` problems cannot reach this tab (they fail the build, ADR-60), so the tab shows the resolved result;
- conflict hints in the spirit of open-mercato: two contributions with the same priority in one slot (order then
  falls to id), a subscriber of an event no enabled module emits.

### 7.4 Slots and overrides (this page)

- Server `Slot` (`src/shared/components/slot.tsx`): probe per render with slot id, contributions rendered, hidden
  (module disabled, not visible to the viewer, `roles`) with the reason, loader failures.
- `ClientSlot` and `overridable` (client): the same probe on the browser side, through a `window` sink that the
  client entry installs (the probe is isomorphic). Overrides show the handle, the source (module or
  `src/gato.config.ts`), and "fell back to core" after an `OverrideErrorBoundary` catch.
- The panel can outline a slot's DOM area on hover (a dashed outline drawn by the panel, no change to the slot).

### 7.5 Context

Probe in `getOrgContext()` (`src/shared/lib/auth/org-context.ts`) on return and on `NoOrganizationError`: user id,
organization id and name (read by the panel's snapshot, not by the probe), `orgRole`, `userRole`, `serviceMode`; once
the MCP module lands, the request principal (MCP spec 5.3: client id, `channel`, scopes). Plus the request facts:
locale, `MULTI_ORG`, `AUTH_PUBLIC_SIGNUP`, `ADMIN_IMPERSONATION`, impersonation in progress, `TARGET_ENV`,
`NODE_ENV`, and the env presence table (names and booleans, as project A's `/api/diag/env`).

### 7.6 Permissions

Probes in `can()`, `canAccessModule()` and `requireModuleAccess()` (`src/shared/lib/auth/permissions.ts`,
`require-module-access.ts`): key or module, the context's roles, outcome, and why (global admin, default roles,
`adminOnly`, `multiOrgRoles`, module disabled). `UnknownPermissionError` is recorded before it is thrown.
`permissions.ts` also runs in the browser (the client registry imports it), so these entries can come from either side.

### 7.7 Database

- `prisma.ts`: in development only, the client is created with `log: [{ emit: "event", level: "query" }]` and a
  `$on("query")` listener feeding the probe: SQL text, duration, target. **Parameters are not collected** unless
  `GATO_DEVTOOLS_SQL_PARAMS=true` (Q8): a sign-up insert carries a password hash, and parameters have no names to
  redact by.
- The tenant-scope guard (`tenant-scope-extension.ts`): model and operation per query, every `TenantScopeError`
  (recorded, then thrown as before), and every `withoutTenantScope` bypass with its reason.
- Hints: the same SQL shape run 5 or more times in one request ("possible N+1"), a query slower than 100 ms.

### 7.8 Requests

From the Next.js request spans (6.7): method, path, route pattern, status, duration, kind (page, RSC navigation,
server action with its `next-action` id, route handler), and the entries of the other tabs grouped under it.

### 7.9 Logs

A dev-only OpenTelemetry `LogRecordProcessor` registered next to (or instead of, when no endpoint is set) the OTLP
processor in `src/instrumentation.ts`. Every `logger.*` call already emits through `logs.getLogger(scope)`
(`packages/observability/src/create-logger.ts`), so no logger change: severity, message, attributes (redacted), trace
id for grouping. Console output stays as it is.

### 7.10 Jobs (later, with the `jobs` module)

Through the module tab extension point (9), owned by `jobs`: enqueues in this request (job, organization, outbox row
or direct, coalesce key), and a live view of the queues for the developer's organization read through the same query
as `/admin/jobs` (jobs spec 12.1). Runs happen in the worker process, which has no sink; whether the worker should
report runs to the dev server was decided against: the tab reads queues the way `/admin/jobs` does (Q12).

### 7.11 MCP calls (later, with the `mcp` module)

Owned by `mcp`: tool name, principal (user, organization, client id, scopes), outcome, duration, the commands it ran.
MCP requests carry a bearer token, not the dev console cookie, so they are unattributed by default (6.6, Q7).

### 7.12 What is never collected

Request and response bodies of `/api/auth/*`; cookies; headers other than method, path, `content-type`,
`next-action`, `next-url`, `referer` (path only); environment variable values except `TARGET_ENV`, `NODE_ENV` and
the boolean flags listed in 7.5; SQL parameters unless opted in; file contents of uploads.

### 7.13 Redaction

- **One list in core:** `src/shared/lib/redaction/sensitive-keys.ts` holds the union of the jobs spec's list
  (section 13: `password`, `secret`, `token`, `apikey`, `api_key`, `authorization`, `cookie`, `session`) and the
  audit redaction's (`privatekey`, `hashedkey`), matched on the key lower-cased with `_` and `-` removed. The jobs
  registry check and the dev console use it; `audit-logs`' `redact.ts` keeps its own behaviour in this release
  (moving it is a separate change, so the audit output does not shift).
- By key: a matching key at any depth becomes `"[REDACTED]"`.
- By value: any string equal to the value of an environment variable whose name matches the list (or is
  `DATABASE_URL`) becomes `"[REDACTED:<NAME>]"`; the user-info part of any URL in a string is replaced; strings that
  look like a JWT (three base64url segments starting with `eyJ`) are replaced.
- Truncation: depth 6, arrays 50 items, strings 2 000 characters, an entry 32 KB serialized (then `"[TRUNCATED]"`).
- Redaction runs in the sink, before an entry enters the buffer; nothing unredacted is ever stored.

## 8. UX

### 8.1 Button

- Fixed in the **bottom-right** corner, `right: 16px; bottom: 16px`, 36 px round, `aria-label` "Open GatoJS dev
  console" / "Otwórz konsolę deweloperską GatoJS", `data-gato-devtools-button`.
- **Next.js indicator:** bottom-left by default (`devIndicators`), so they do not meet. A project that moved the
  indicator to the right can move ours (setting below) or set `devIndicators: false`.
- **Toasts:** `src/components/ui/sonner.tsx` passes no `position`, so sonner uses its default, bottom-right, with a
  24 px offset; toasts would cover the button. Proposal:
  1. the button's `z-index` sits just below sonner's, so a toast covers it for its few seconds instead of the other
     way round (no core change);
  2. the button can be dragged along the right edge, and its vertical offset is persisted (TanStack Devtools' floating
     trigger);
  3. while the panel is open, it sets `--gato-devtools-height` on `<html>`, and the core `Toaster` gets
     `offset={{ bottom: "calc(24px + var(--gato-devtools-height, 0px))" }}`, so toasts sit above the panel (a one-line
     core change; the variable is unset in production, so the offset stays 24 px).
  All three apply (Q5): items 1 and 2 in the module, item 3 as the one-line `Toaster` change in core.
- **State on the button:** a small dot when, since the panel was last open, a command failed, a subscriber failed, a
  tenant-scope refusal happened or an error was logged (red), or a hint fired (amber). The logo's pupil narrows for
  300 ms when new entries arrive (the website's hover animation, `scale-x` on the pupil), off under
  `prefers-reduced-motion`.
- "Hide button" in the panel's settings hides it until the next reload; the shortcut still works.

### 8.2 Logo

The button uses the GatoJS mark from `webamigos/gatojs-website` (`origin/main`): `public/favicon.svg` and the inline
SVG of `src/components/Logo.astro`. It is a cat's eye: `viewBox="0 0 32 32"`, a circle `cx=16 cy=16 r=15` filled with
`--color-eye` (`#F4B740`) and a slit pupil path
`M16 4.5c3.2 3 4.6 7 4.6 11.5S19.2 24.5 16 27.5c-3.2-3-4.6-7-4.6-11.5S12.8 7.5 16 4.5Z` filled with `--color-night`
(`#13111C`).

- Inlined as a small React component, `client/gato-eye.tsx` (no image request, no external asset), with two variants:
  `brand` (the two colours, used on the button, readable on both light and dark pages) and `mono` (the circle in
  `currentColor`, the pupil cut out with `fill-rule="evenodd"` as one path, used in the panel header so it follows the
  theme).
- Ownership: both repositories belong to the same project (the `webamigos` organization). The kit is Apache-2.0; the
  website repository has no `LICENSE` file. Apache-2.0 section 6 grants no trademark rights, so `NOTICE` gains one line
  saying the GatoJS name and logo are marks of Web Amigos and may be used only to refer to GatoJS. The wording is
  decided as proposed (Q10).

### 8.3 Panel

- Docked at the bottom, default height 33 vh, overlaying the page; while open it sets `padding-bottom` on `<body>` to
  its height, so the end of the page stays reachable. Minimum 120 px, maximum 90 vh.
- **Resize:** a drag handle on the top edge (pointer events, keyboard: arrow keys by 24 px when the handle is focused);
  double-click toggles maximize.
- **Maximize:** the panel covers the viewport; the same button restores the docked height.
- **Pop-out:** opens `/gato-devtools` (a dev-only page in the module, under `src/app/[locale]/gato-devtools/page.tsx`,
  `notFound()` unless `isDevtoolsEnabled()`, its client part behind the same aliased entry) in a named window
  (`window.open(url, "gato-devtools", "popup,width=1100,height=640")`). The window subscribes to the stream itself, so
  it survives reloads and navigations of the app tab; client-side entries (7.4, 7.6) reach it through a
  `BroadcastChannel("gato-devtools")` that the in-page entry posts to. While a pop-out is open the docked panel closes
  and the button shows a "popped out" state; clicking it focuses the window. A blocked popup shows a message in the
  panel. Chromium's Document Picture-in-Picture (always on top) is a later enhancement. Rejected: a React portal into
  an empty `window.open("")` document (TanStack's approach): it dies with the opener's reload, which in Next dev
  happens on every full refresh.
- **Layout of a tab:** a list on the left (newest first, virtualized), details on the right (a collapsible JSON tree,
  copy as JSON), a filter box, "this page only", pause, clear, counts per tab, error badges.
- **Keyboard:** `Alt+Shift+G` toggles the panel (Q6; Nuxt uses `Shift+Alt+D`, open-mercato `Ctrl+Shift+U`; Chrome on
  macOS takes `Cmd+Shift+G`). Ignored while focus is in an input, a textarea or a `contenteditable` outside the panel.
  `Esc` closes the panel when focus is inside it. The settings tab can change the shortcut.
- **Persistence:** `localStorage` key `gato.devtools.v1`: open, height, maximized, active tab, filters, button offset,
  shortcut, "this page only". Every read and write in `try/catch`; a broken or missing store gives the defaults.
- **Theme:** the app's tokens and `next-themes` (`useTheme`), so dark and light follow the app. The panel renders in the
  light DOM under `[data-gato-devtools]` with the app's Tailwind and `src/components/ui` primitives (rejected: shadow
  DOM, which needs the Tailwind v4 stylesheet injected and breaks base-ui portals).
- **i18n:** UI chrome in `src/features/devtools/i18n/{pl,en}.json` (tab names, buttons, empty states, hints). Entry
  data (keys, messages, SQL) is shown as recorded. The panel follows the page locale.
- **Accessibility:** the panel is a `region` with a label, tabs are a `tablist`, the button and handle are focusable,
  colour is never the only signal (badges have counts and text).

## 9. Extension point: module tabs (experimental)

- A module declares tabs in `src/features/<x>/devtools.ts`:
  `export const devtoolsTabs = [defineDevtoolsTab({ id: "<x>.<name>", priority, label: "<i18n key>", kinds: ["<x>.<kind>"], component: () => import("./devtools-tab") })]`.
  The component gets `{ entries, snapshot }` filtered to its `kinds`.
- On the server, the module records with `devtoolsProbe.record("<x>.<kind>", () => data)`; the kind must start with the
  module key (checked by the sink; a wrong prefix is dropped and logged once).
- **Why a new file and not `client-slots.ts`:** `client-slots.ts` is in the client registry, which ships to production;
  a lazily imported tab would then be in the production bundle (the lesson above). `wa generate` writes
  `src/devtools.generated.ts` (`moduleDevtoolsTabs`), imported only by the devtools client entry, which the production
  build replaces with the stub, so the tabs never reach a production bundle. The bundle check (6.4) scans for the tab
  marker every tab component must render through `DevtoolsTab` (a wrapper that carries `__GATO_DEVTOOLS_CLIENT__`).
- Registry validation like the others (one `DevtoolsTabError` listing every problem): id prefix, duplicate id, unknown
  `kinds` prefix, a component file without `"use client"`.
- Each tab renders inside its own error boundary: a failing tab shows its error, the panel stays.
- Catalogued in `EXTENSION_POINTS.md` under a new "Dev console tabs" section, labelled `experimental` (ADR-63).
- New generated file and detection → `gato-cli` minor and a `kitFormat` bump (ADR-59).

## 10. Security review points

1. **Not in production:** build-time replacement (6.2), the bundle check with its stub canary (6.4), e2e assertions on
   the built servers (6.4).
2. **Endpoints:** `404` in every built server; in development: host check, `Sec-Fetch-Site`, cookie-bound sessions, no
   CORS, `no-store` (6.3). `guard.ts` is `critical` in `mutation-gate.json`.
3. **Only your own requests:** per-session buffers; unattributed entries only to loopback (6.6). A test with two
   sessions proves neither sees the other's entries.
4. **No secrets:** collection limits (7.12), key and value redaction before storage (7.13), SQL parameters off by
   default.
5. **No write path:** no endpoint changes app state except creating a session and clearing one's own buffer. The panel
   calls no command.
6. **Probes cannot change behaviour:** a probe never throws into its caller (the sink catches and logs once per kind),
   records after the step it observes, and gets copies; `runCommand`, the bus and the guard keep their results. The
   existing command, event and tenant-scope tests run unchanged with a throwing sink installed.
7. **Worker:** the probe is Next-free and the worker never installs a sink; the jobs worker bundle check keeps passing.
8. **Memory:** bounded buffers (section 11.2); a session expires after 30 minutes without a stream or poll.

## 11. Performance and egress

### 11.1 Cost when absent

`devtoolsProbe.record(kind, build)` takes a thunk: without a sink it is one `globalThis` symbol lookup and a
return, and `build` is never called, so no payload is copied or redacted. A micro-benchmark test (Vitest `bench`, not
a gate) records the number.

### 11.2 Budget when on

- Per session: 2 000 entries across kinds and 5 MB serialized, oldest dropped first; per entry 32 KB.
- At most 8 sessions (least recently used dropped); unattributed buffer 500 entries.
- The stream batches entries every 100 ms and sends a comment ping every 15 s.
- Target: the probe adds under 1 ms at p95 to a command in development (recorded in the plan, not a gate).
- Nothing is collected while no session exists: the sink is installed on the first `POST session`, and removed when
  the last session expires.

### 11.3 Egress (ADR-66)

None. The panel loads only from the app's origin (no CDN, fonts or icons from elsewhere; the logo is inline), sends
nothing outside, and registers no exporter. In the sealed egress check (production image) the module is absent
anyway.

## 12. Phased plan outline

Each task follows `AGENTS.md`: `test-writer` writes the tests from "Zachowania" before the implementation and shows
them red; the implementer works with `.gato/phase` = `implement`; `test-reviewer` runs `npm run test:mutation:task`
and `npm run test:mutation:gate`. This is an outline; the plan file adds signatures, files and full behaviour lists.

### Phase 0: spike (throwaway branch; result is a lesson and a go/no-go)

**Task 0. Strip, trace, stream, pop out.** In a created project on Next 16.4: (a) `next build` (Turbopack) with the
`resolveAlias` replacement leaves no devtools client module in `.next/static`, with and without a lazy import in the
`app.root` contribution; also `next build --webpack`; (b) in `next dev` with a `NodeTracerProvider` and an in-memory
processor, `trace.getActiveSpan()` returns the request's trace id in a server component, a server action, a route
handler and an event subscriber, the same id across one request; (c) an SSE route handler streams in `next dev`
across a code edit (HMR) and the client resumes with `Last-Event-ID`; (d) the pop-out page receives `BroadcastChannel`
messages from the app tab and survives its reload.

**Zachowania:** each item above observed and recorded with numbers (bundle grep output, trace ids, reconnect time).

**Mutacje do zabicia:** n/a (spike). A failure of (a) changes 6.2 (fallback: a package with `development`/`default`
`exports` conditions); a failure of (b) switches 6.7 to the fallback.

### Phase 1: `TARGET_ENV`

**Task 1. Schema and resolution.** `TARGET_ENVS`, `resolveTargetEnv`, the field in `coreEnvSchema`, `.env.example`,
`vitest.config.ts`, e2e `appEnv`, workflows, `Dockerfile`, `.env.selfhost.example`, Helm values, the selfhost
architecture fixture.

**Zachowania:** `resolveTargetEnv({ NODE_ENV: "development" })` → `"local"`; `{ NODE_ENV: "test" }` → `"test"`;
`{ NODE_ENV: "production" }` → `"production"`; `{ TARGET_ENV: " Staging " }` → `"staging"`; `{ TARGET_ENV: "",
NODE_ENV: "production" }` → `"production"`; `{ TARGET_ENV: "prod" }` → error line
`TARGET_ENV: must be one of local, test, e2e, ci, staging, production`; `.env.example` passes validation with
`local`; the built Docker image's environment has `TARGET_ENV=production`.

**Mutacje do zabicia:** derivation table swapped (`development` → `production`); trim or lower-case removed; blank
treated as a value; the enum widened to any string.

**Task 2. Consumers.** Mail rule, example-secret refusals (core and the two modules), OTel resource, e2e and
integration reset guards, `assertSeedAllowed`, `wa doctor` line, the architecture test of 2.6.

**Zachowania:** `TARGET_ENV=production` without a provider → the ADR-64 error; `staging` without a provider → starts,
one warning `no mail provider configured for staging: mail is only logged`; `e2e` without a provider → starts, no
warning; example `BETTER_AUTH_SECRET` with `staging` → error, with `e2e` → starts; resource attribute
`deployment.environment.name` = `"staging"` for `TARGET_ENV=staging`; `assertSeedAllowed("production")` throws
`seeding is not allowed in TARGET_ENV=production`, `"staging"` passes; e2e reset with database `app_e2e` and
`TARGET_ENV=local` refuses.

**Mutacje do zabicia:** mail rule keyed on `NODE_ENV` again; `staging` dropped from the secret rule; seed allowlist
turned into a denylist; the reset guard checking only the name.

**Task 3. Docs.** `docs/self-hosting.md` (Railway per environment, Helm staging values), env reference page,
`AGENTS.md` Task Router row "Environment variable" mentions `TARGET_ENV`, release note.

### Phase 2: core seams

**Task 4. Probe and shared redaction.** `src/shared/lib/devtools/{probe,kinds}.ts`,
`src/shared/lib/redaction/{sensitive-keys,redact}.ts`; the jobs registry check moves to the shared list.

**Zachowania:** without a sink `record("command", build)` returns and `build` is not called; with a throwing sink the
caller gets no error and one `logger.warn("Dev console sink failed", { kind })` per kind; `redact({ user: { apiKey:
"k", name: "Ann" } })` → `{ user: { apiKey: "[REDACTED]", name: "Ann" } }`; keys `API_KEY`, `api-key`,
`hashedKey`, `sessionToken` redacted; `"Bearer eyJhbGciOi.eyJzdWIi.sig"` → `"Bearer [REDACTED:JWT]"`; a string equal
to `BETTER_AUTH_SECRET`'s value → `"[REDACTED:BETTER_AUTH_SECRET]"`; arrays of 60 items keep 50 and a
`"[TRUNCATED 10]"` marker; property test: for any object, no value under a sensitive key survives at any depth, and
redaction is idempotent.

**Mutacje do zabicia:** thunk called eagerly; sink error rethrown; key normalization dropped (`API_KEY` passes); depth
limit off by one; value redaction skipped for nested strings.

**Task 5. Probe call sites.** `runCommand`, event bus, tenant-scope guard and bypass, `getOrgContext`, `can`,
`canAccessModule`, `requireModuleAccess`, `Slot`, `ClientSlot`, `overridable`, `OverrideErrorBoundary`.

**Zachowania:** with a recording sink, `runCommand` of a test command with one hook that changes `name` records steps
`[module-enabled, declared, session, confirmation, parse, permission, hook:<id> (changed), reparse, organization,
run, event:<name>]` and `success: true`; a hook that throws `DomainError("Nope")` records `failedAt: "hook:<id>"` and
`error: "Nope"`; the command's result is identical with and without the sink (literal comparison); a
`TenantScopeError` is recorded and still thrown; a failing subscriber is recorded with its id and the bus still runs
the next one; `can(ctx, "uploads.delete-others")` for `member` records `allowed: false, reason: "default-roles"`.

**Mutacje do zabicia:** a probe placed before the step it reports (records success of a step that then throws); the
recorded input taken before redaction; the hook's "changed" flag inverted; the sink able to change the command result.

### Phase 3: the module's server side

**Task 6. Collector, sessions, scoping.** `server/collector.ts`, `server/install.ts`, budgets of 11.2.

**Zachowania:** session A's entries never appear for session B (two sessions, literal seq lists); 2 001 entries keep the
newest 2 000; an entry of 40 KB is stored truncated with `"[TRUNCATED]"`; the ninth session evicts the least recently
used; an unattributed entry is returned to a loopback caller and not to `192.168.1.20`; no sink before the first
session, none after the last expires.

**Mutacje do zabicia:** filter by session removed; eviction of the newest instead of the oldest; loopback check
accepting any private address; expiry never removing the sink.

**Task 7. Routes and guard (critical).** The five routes of 6.3, SSE with `Last-Event-ID`.

**Zachowania:** with `NODE_ENV=production` (a test that stubs the build constant through the module boundary used by
the build), every route → `404` with the unknown-route body, including with a valid cookie, `GATO_DEVTOOLS=true` and
`TARGET_ENV=local`; with the module disabled → `404`; `Host: evil.example` → `404`; `Sec-Fetch-Site: cross-site` →
`404`; `stream` without a cookie → `401`; `POST session` sets a cookie with `HttpOnly` and `SameSite=Strict`; responses
have `Cache-Control: no-store` and no `Access-Control-Allow-Origin`; reconnect with `Last-Event-ID: 7` resumes at 8.

**Mutacje do zabicia:** the environment check moved after the cookie check; host allowlist matched by suffix
(`localhost.evil.example`); `Sec-Fetch-Site` absent treated as cross-site (breaks `curl` in tests) or `same-site`
accepted; the cookie check skipped for `DELETE`.

**Task 8. Instrumentation and snapshot.** Dev-only span and log processors in `src/instrumentation.ts`, the Prisma
query listener in `prisma.ts`, `server/snapshot.ts`.

**Zachowania:** in development without an OTLP endpoint no exporter is created and spans reach the collector; with an
endpoint both the exporter and the collector get them; `logger.error("x", { password: "p" })` appears in Logs with
`password: "[REDACTED]"`; a query entry has SQL and duration and no parameters unless `GATO_DEVTOOLS_SQL_PARAMS=true`;
the snapshot of the kit's own registry lists `uploads.delete` under `uploads` with `uploads.deleted` among its events,
and env variables of `uploads` as booleans only.

**Mutacje do zabicia:** processors registered in production; parameters collected by default; env values in the
snapshot.

### Phase 4: the client

**Task 9. Shell.** Entry and stub, `app.root` contribution, button, panel, resize, maximize, shortcut, persistence,
theme, i18n, logo component, settings tab.

**Zachowania:** button at bottom-right with the brand logo and the Polish label on `/` and the English label on `/en`;
click opens a panel of 33 % of the viewport; dragging the handle to 50 px leaves 120 px; maximize then restore returns
to the previous height; `Alt+Shift+G` toggles, but not while typing in an input; `localStorage.getItem` throwing →
the panel opens with defaults; height survives a reload; the stub renders nothing and contains
`__GATO_DEVTOOLS_STUB__`; `mono` logo uses `currentColor`.

**Mutacje do zabicia:** min or max height clamp removed; shortcut active in inputs; storage errors not caught;
`padding-bottom` not removed on close.

**Task 10. Commands, Events, Context, Permissions tabs.** **Task 11. Database, Requests, Logs tabs** (N+1 and slow
query hints). **Task 12. Modules, Slots and overrides tabs** (conflict hints, DOM outline). Each with "Zachowania" of
the rendered list and details for literal entries, empty states, filters and "this page only", and "Mutacje do
zabicia" for filter and grouping logic.

**Task 13. Pop-out.** The `/gato-devtools` page, `BroadcastChannel`, blocked-popup message, button state.

**Zachowania:** clicking pop-out opens one window named `gato-devtools` (a second click focuses it, no second window);
the docked panel closes; a client slot entry posted in the app tab appears in the window; reloading the app tab keeps
the window streaming; `window.open` returning `null` → the message "Pop-up blocked" in the docked panel.

**Mutacje do zabicia:** window name not fixed (two windows); channel messages not filtered by session.

### Phase 5: proof, extension point, docs

**Task 14. Bundle check and production e2e assertions** (6.4). **Zachowania:** fixture directories: clean → exit 0;
a chunk containing `__GATO_DEVTOOLS_CLIENT__` → exit 1 naming the file; no stub marker → exit 1 with the canary
message; `core-auth` and `multi-org` e2e: no button, `snapshot` → `404`. **Mutacje do zabicia:** canary check removed;
scan limited to the first directory; manifest scan skipped.

**Task 15. Dev e2e.** A Playwright project `dev-console` that starts `next dev` on its own port with `TARGET_ENV=local`:
open the panel, invite a user, see `users.invite` with its events and a redacted field, pop the panel out. It runs
nightly, by manual dispatch, and on pull requests that touch the dev console paths (`src/features/devtools/**`,
`src/shared/lib/devtools/**`, the probe call sites, `next.config.ts`, `src/instrumentation.ts`) (Q9).

**Task 16. `devtools.tabs` extension point** (9): `defineDevtoolsTab`, generator, registry validation, catalog,
`kitFormat` bump. **Zachowania:** each validation rule as a literal problem line; a tab of a disabled module absent;
a throwing tab shows its error and the other tabs work. **Mutacje do zabicia:** prefix check removed; disabled modules'
tabs kept; the error boundary around the whole panel instead of each tab.

**Task 17. Docs and ADRs** (section 14).

Later: the Jobs tab with the `jobs` module, the MCP tab with the `mcp` module, Document Picture-in-Picture.

## 13. Decisions

Decided per the owner's go-ahead on the recommendations (2026-11-29); the owner may revise. Each was an open question
of the first draft.

1. **`TARGET_ENV` unset:** derived from `NODE_ENV` (`development` → `local`, `test` → `test`, `production` →
   `production`); no breaking change; the `Dockerfile` sets `TARGET_ENV=production`. Not required.
2. **Mail rule:** `TARGET_ENV=production` only; `staging` without a provider starts with one warning.
3. **Example-secret refusals:** in `staging` and `production` (`TARGET_ENV`), no longer keyed on `NODE_ENV`; e2e and
   CI may use example values.
4. **Staging:** no dev console in v1. A `-devtools` image or a server-only inspector may come later as a new decision.
5. **Toasts:** move above the open panel with the one-line `Toaster` offset change (8.1 item 3), plus items 1 and 2.
6. **Shortcut:** `Alt+Shift+G`, changeable in the panel's settings.
7. **Requests without the cookie** (MCP clients, API keys, `curl`): unattributed, shown only to sessions on the same
   machine (loopback); never attributed to the signed-in user's sessions.
8. **SQL parameters:** not collected by default; `GATO_DEVTOOLS_SQL_PARAMS=true` opts in.
9. **Dev-server e2e (`dev-console` project):** nightly, by manual dispatch, and on pull requests that touch the dev
   console paths (Task 15).
10. **Logo:** the `NOTICE` line as proposed in 8.2.
11. **Names:** as proposed: "dev console" in prose and UI, module key `devtools`, variables `GATO_DEVTOOLS` and
    `GATO_DEVTOOLS_SQL_PARAMS`, routes under `/api/gato/devtools`, page `/gato-devtools`.
12. **Jobs tab:** reads queues the way `/admin/jobs` does; the worker does not report runs to the dev server.
13. **`NEXT_PUBLIC_TARGET_ENV`:** kept, display-only, documented as the build's value (empty in published images);
    never read for security or visibility. Runtime UI uses `data-target-env`.
14. **Production env diagnostics** (superadmin page with presence booleans): later, not v1.
15. **`wa inspect`:** later, reusing the snapshot (7.3).

## 14. Docs, ADRs

ADR-72 is the newest file on `main` (`9cf6593`, GatoJS `0.52.0`). Numbers already claimed by other lanes: the jobs
spec proposes four ADRs (written as ADR-72 to ADR-75 before ADR-72 was taken, so they land as ADR-73 to ADR-76), and the
MCP plan expects the number after them (ADR-77). This spec therefore takes **ADR-78 and ADR-79**. If a lane merges with
other numbers, whichever branch merges second renumbers its files and links before merging (`docs/adrs/README.md`).

- **ADR-78** "`TARGET_ENV` names where the app runs; `NODE_ENV` only says how it was built" (Part A: values, derivation,
  consumers, the one-image caveat for `NEXT_PUBLIC_TARGET_ENV`). Amends ADR-64 (the production mail rule keys on
  `TARGET_ENV`).
- **ADR-79** "The dev console is a development-only core module: a production build replaces its client entry with a
  stub, a bundle check proves it, and its endpoints answer 404" (sections 5, 6, 9, 10). Rejected alternatives: a
  runtime flag in the client bundle (open-mercato), a workspace package with export conditions, shadow DOM, an iframe
  panel, a portal pop-out, storing entries in the database.

Docs (English; `docs/19*` is the jobs module, `docs/20*` the MCP module):

- `docs/21-dev-console.md`: what it shows, turning it off (`GATO_DEVTOOLS=false`, `modules.devtools.enabled`), why it
  is never in production and how that is checked, privacy (what is never collected, redaction), the shortcut and the
  pop-out.
- `docs/21b-dev-console-usage.md`: reading a command's timeline, finding a tenant-scope refusal, N+1 hints, adding a
  module tab with `devtools.ts` and `devtoolsProbe.record`.
- Updates: the environment variables page (`TARGET_ENV`, `GATO_DEVTOOLS`, `GATO_DEVTOOLS_SQL_PARAMS`),
  `docs/self-hosting.md` (`TARGET_ENV` per platform), the testing guide (the bundle check, the `dev-console` project),
  `AGENTS.md` Task Router rows ("Environment variable" gains `TARGET_ENV`; new row "See what a request did: the dev
  console, `docs/21`"), skill `gato-extend` (module tabs), `EXTENSION_POINTS.md` (generated: the `app.root`
  contribution and the "Dev console tabs" section).
- The docs site (`gatojs-docs`) and the website (`gatojs-website`) get their pages after the milestone merges.
- One lesson per Phase 0 finding.

## 15. Extension points

`src/features/devtools/extension-points.json` (module `experimental` for its first release, ADR-63):

- slot contribution `devtools.console` to `app.root` (removable under `modules.app.slots`);
- the new catalog section "Dev console tabs" with the `defineDevtoolsTab` mechanism (9);
- probe kinds are not extension points: a module tab records kinds under its own key.
