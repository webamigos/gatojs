# Jobs Task 17: worker dashboard (bull-board behind Basic Auth)

Parent plan: [2026-11-28-jobs-module.md](2026-11-28-jobs-module.md), Task 17. Spec:
[2026-11-28-jobs-module.md](../specs/2026-11-28-jobs-module.md) §12.2, §13. Read the parent plan with the rename applied
(ADR-80). The repository runs `gato-task` in strict mode (ADR-81). All code text, test titles and strings are English.

**Branch:** `feat/worker-dashboard` · **Depends on:** T9 (merged) · **Versions:** `jobs` 0.7.0 → 0.8.0 (bump like
`347b18f9` did: `gato/modules/jobs.json`, `kit/modules/jobs.json`, `.gato/state.json`, then
`npm run gato -- state sync && npm run gato -- generate`; update version literals in the locked tests afterwards).
Core is untouched, so no core bump.

## What exists today

`src/features/jobs/worker/http.ts` is a bare `node:http` server with `/health`. `JOBS_DASHBOARD_USER`,
`JOBS_DASHBOARD_PASSWORD` (min 16 characters) and `JOBS_DASHBOARD_READ_ONLY` (default `true`) are already read and
validated by `src/features/jobs/env.ts` (one credential alone fails env validation). `worker/main.ts` `startHttp()` calls
`startWorkerHttp({ port })` and owns the BullMQ `Queue` map (`queueFor(job)`).

## Seams (fixed paths so tests can be written first)

All under `src/features/jobs/worker/` unless stated.

- `dashboard/basic-auth.ts`:
  ```ts
  export const MAX_FAILED_ATTEMPTS = 10;
  export const FAILURE_WINDOW_MS = 60_000;
  export type BasicAuthVerdict =
    | { status: "ok" }
    | { status: "unauthorized" }
    | { status: "locked"; retryAfterSeconds: number };
  export interface BasicAuthGuard {
    check(authorization: string | undefined, clientAddress: string): BasicAuthVerdict;
  }
  export function createBasicAuthGuard(options: {
    user: string; password: string; now?: () => number;
  }): BasicAuthGuard;
  ```
  Rules: scheme `Basic` (case-insensitive) with base64 `user:password` split at the first colon; user and password are
  each compared with `crypto.timingSafeEqual` over SHA-256 digests and **both** comparisons always run (no
  short-circuit); every failed check (missing, malformed, wrong) is recorded for the address with its timestamp;
  failures older than or equal to `FAILURE_WINDOW_MS` are dropped; when an address has `MAX_FAILED_ATTEMPTS` failures
  inside the window, the next check from it returns `locked` whatever the credentials (and records nothing), with
  `retryAfterSeconds` = whole seconds until the oldest failure leaves the window, rounded up; a success records nothing
  and does not clear failures; addresses are independent.
- `dashboard/options.ts`: `dashboardOptionsFrom(env: Pick<JobsEnv, "JOBS_DASHBOARD_USER" | "JOBS_DASHBOARD_PASSWORD" | "JOBS_DASHBOARD_READ_ONLY">, queues: () => readonly Queue[]): WorkerDashboardOptions | undefined`,
  `interface WorkerDashboardOptions { user: string; password: string; readOnly: boolean; queues: () => readonly Queue[] }`
  (put the interface in `dashboard/options.ts`; `http.ts` imports the type). Returns `undefined` unless both user and
  password are set and non-empty.
- `dashboard/mount.ts`: `createDashboardHandler(options: WorkerDashboardOptions): Promise<(request: IncomingMessage, response: ServerResponse) => void>`
  loads `express`, `@bull-board/api` and `@bull-board/express` with `await import(...)` (never statically), builds the
  bull-board app with `BullMQAdapter(queue, { readOnlyMode: options.readOnly })` for every queue, base path
  `/admin/queues`, and returns the Express app as a request listener.
- `http.ts`: `WorkerHttpOptions` gains `dashboard?: WorkerDashboardOptions`. Routing: `/health` exactly as today
  (unauthenticated, before anything else). A request whose path is `/admin/queues` or starts with `/admin/queues/`:
  without `options.dashboard` → 404 `not found` (as today); with it: run the guard with the socket's remote address:
  `unauthorized` → 401 with header `WWW-Authenticate: Basic realm="jobs"` and body `unauthorized`; `locked` → 429 with
  `Retry-After: <retryAfterSeconds>` and body `too many failed attempts`; `ok` → the dashboard handler. The handler is
  created lazily on the first authorized request (so Express is not loaded before that) and once.
- `main.ts`: `startHttp` passes `dashboard: dashboardOptionsFrom(jobsEnv, () => jobs.map(job => queueFor(job.name)))`
  (jobs from `base.loaded()`), logs once at `info` whether the dashboard is enabled and whether it is read-only (no
  credentials in the log).
- Module manifest `gato/modules/jobs.json`: dependencies `@bull-board/api` `9.14.0`, `@bull-board/express` `9.14.0`,
  `express` `5.3.0` (check `npm view` and use the exact current versions of those packages, all pinned exactly, no
  `^` or `~`), devDependency `@types/express`. Mirror in the root `package.json` the same way `bullmq` is pinned (see
  `src/features/jobs/__tests__/bullmq-version.test.ts` for the pin rule).
- Bundle: `esbuild-options.ts` decision by test. First try bundling Express and bull-board into `.worker/worker.mjs`
  (dynamic `import()` is inlined). bull-board serves its UI from the `@bull-board/ui` package directory; if bundling
  breaks the assets, add `@bull-board/ui` (and whatever else is needed) to `WORKER_EXTERNALS` and make the worker
  image keep those packages (read `docker/worker.Dockerfile`). Report the decision and why.

## Behaviors

Literals are expected values. `u`/`pw` below are `admin` and `correct-horse-battery-staple` (28 characters).

### Basic-auth guard (unit, fake clock)

1. `check(undefined, "1.1.1.1")` → `{ status: "unauthorized" }`; `"Bearer abc"` → unauthorized; `"Basic %%%not-base64"` →
   unauthorized; `"Basic " + base64("admin")` (no colon) → unauthorized.
2. `Basic base64("admin:correct-horse-battery-staple")` → `{ status: "ok" }`; scheme written `basic` → ok.
3. wrong user + right password → unauthorized; right user + wrong password → unauthorized; right user, right password
   with different case → unauthorized; a password containing colons (`"a:b:c"`) works when it is the configured one.
4. Both digests are compared on every attempt: with a spy on `crypto.timingSafeEqual`, one failed attempt with a wrong
   user still calls it twice, both with 32-byte buffers.
5. Lockout: 10 failed checks from `1.1.1.1` return unauthorized (not locked); the 11th check (wrong credentials) →
   `{ status: "locked", retryAfterSeconds: 60 }` when all failures happened at the same instant; a 12th check with the
   **correct** credentials → still locked; `2.2.2.2` with correct credentials → ok.
6. Window: failures at t = 0 (ten of them); at t = 59_999 the next check → locked with `retryAfterSeconds: 1`; at
   t = 60_000 the correct credentials → ok. `retryAfterSeconds` rounds up: oldest failure at t = 0, now = 30_001 → `30`.
7. Only failures count: 9 failures, then a success (ok), then 1 more failure (the 10th) → the next check, whatever the
   credentials, is `locked`; 100 successes from one address never lock it.
8. The locked verdict records nothing: while locked at t = 0..59_999 a stream of attempts does not extend the lockout:
   at t = 60_000 the address is free again even after 50 locked attempts.

### Options (unit)

9. `dashboardOptionsFrom({ JOBS_DASHBOARD_USER: "admin", JOBS_DASHBOARD_PASSWORD: "<pw>", JOBS_DASHBOARD_READ_ONLY: true }, q)`
   → `{ user: "admin", password: "<pw>", readOnly: true, queues: q }`; with read-only `false` → `readOnly: false`;
   user undefined or password undefined or either `""` → `undefined`.

### HTTP server (integration over a real `node:http` server, port 0; real Redis/BullMQ for the dashboard cases)

10. No `dashboard` option: `GET /admin/queues` → 404 `not found`, `GET /admin/queues/anything` → 404, `GET /health` → 200 `ok`;
    `express` is never imported (assert with a `vi.mock("express")` factory that records calls).
11. With the dashboard: `GET /admin/queues` without credentials → 401, header `www-authenticate` equals
    `Basic realm="jobs"`, body `unauthorized`; with wrong credentials → 401; with correct credentials → 200 with
    `content-type` starting `text/html`.
12. `GET /admin/queues/api/queues` with correct credentials → 200 JSON whose `queues` array has the names of the
    queues given (two queues → exactly those two names); a queue not given is absent.
13. `GET /health` with no credentials → 200 `ok`, also after the address is locked out and also with the dashboard enabled.
14. Lockout over HTTP: ten wrong requests → ten 401; the eleventh → 429 with `retry-after: 60` and body
    `too many failed attempts`; the correct credentials from the same address → 429; `/health` still 200.
15. Read-only (default): with a failed job in a queue, `PUT /admin/queues/api/queues/<queue>/<jobId>/retry/failed` with
    correct credentials → a 4xx response and the job is still in `failed` in Redis; with `readOnly: false` → a 2xx
    response and the job leaves `failed` (back in `waiting`).
16. A request path that merely starts with the prefix text (`/admin/queuesX`) → 404 and never reaches the guard; the
    dashboard handler is created once for many authorized requests (spy on the module's factory is not needed: assert
    through behavior: two authorized requests both 200).

### Worker wiring and bundle

17. `startWorker` deps/`main.ts` graph: building the worker (`npm run worker:build`) still passes the bundle check;
    `worker:check` passes; the built `.worker/worker.mjs` started with `JOBS_DASHBOARD_USER`/`JOBS_DASHBOARD_PASSWORD`
    (16+ characters) serves `/admin/queues` (200 with credentials, 401 without) and a UI asset referenced by the page
    (200), and with no credentials returns 404 for `/admin/queues` and 200 for `/health` (extend
    `worker/__tests__/bundle.integration.test.ts`).
18. Env (already implemented, characterization only if missing): one credential alone → `readJobsEnv` fails with the
    existing half-configured message; a 15-character password fails; a 16-character one passes (the existing
    `env.test.ts` covers this: do not duplicate).
19. Manifest: `dependencies` has `@bull-board/api`, `@bull-board/express` and `express` with exact versions (no leading
    `^`, `~`, `>`), `devDependencies` has `@types/express`; the root `package.json` pins the same versions; version
    literals updated for 0.8.0.

## Mutations to kill

- user comparison skipped, password comparison skipped, or one of them short-circuited when the other fails.
- comparison done on the raw strings with `===` instead of digests (spy test), or the digests not 32 bytes.
- lockout counter never incremented / incremented for successes / incremented for locked attempts.
- threshold `>=` ↔ `>` (10th vs 11th), window boundary (`<` vs `<=`, 59_999 vs 60_000), `retryAfterSeconds` rounding.
- addresses collapsed into one global counter.
- `WWW-Authenticate` header missing or with another realm; status 401 ↔ 403; 429 without `Retry-After`.
- `/health` placed behind the guard; `/admin/queues` served when no dashboard is configured; dashboard enabled with a
  half-empty credential pair.
- read-only default flipped; `readOnlyMode` not passed to the adapter; read-only ignored when `false` is configured.
- every queue given not listed (only the first), or queues from another prefix listed.
- Express loaded eagerly (static import) at startup without the dashboard.

## Gates

`npm run verify` (includes `worker:build` and `worker:check`), `npm run test:integration` (needs Redis; the bundle test
needs a built worker), strict mutation run on all changed source files: unit via
`npm run test:mutation:task -- <files> --concurrency 4`, plus the integration run
`npx stryker run stryker.integration.config.json --concurrency 2 --mutate <files>`; `npm run test:mutation:gate`;
`gato-code-review`. Propose `src/features/jobs/worker/http.ts` and `src/features/jobs/worker/dashboard/*.ts` as
`critical` in `mutation-gate.json` in the PR body only (a human adds entries).

## Decisions to flag in the PR

- Lockout state is in memory per worker process (one worker replica per spec §12.2); a restart clears it.
- A success does not clear failures, so a leaked-password brute force cannot be reset by interleaving valid logins.
- Bundling decision for Express and bull-board assets (see Bundle).
