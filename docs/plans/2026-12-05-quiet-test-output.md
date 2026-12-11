# Quiet test output: plan

Ticket: DEV-916 (green CI test runs print noise that hides real problems). Base: `main` at `3c8b2fb6` (GatoJS `0.84.0`, `core` `0.60.9`). Task mode: strict (`npm run task:mode`; the repository has `gato/gato.json`, ADR-81). All text, test titles and source strings are English. Rules: `CLAUDE.md` (no comments except `// WHY:`, no `any`, no nested ternaries). Tests under `src/**` ship to generated projects, so every change below must hold in a project too.

## Findings (measured on this base)

`npx vitest run --project app` (398 files, 9386 tests, all green) writes to stderr in 16 files:

| Source                                              | Count                                                                                   | Cause                                                                                                                                                                                                                               |
| --------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MISSING_MESSAGE` `serviceMode` (en)                | 76 lines, 15 tests in `src/features/jobs/components/__tests__/jobs-admin-view.test.tsx` | the test passes `messages={{ jobs: enMessages }}` only; `serviceMode` (in `src/app/messages/en.json`) is read by `useServiceModeAction`                                                                                             |
| `MISSING_MESSAGE` `organizations.nav-settings` (pl) | 3 lines, 2 tests in `src/shared/components/__tests__/app-sidebar.test.tsx`              | the key exists (`src/features/organizations/i18n/{pl,en}.json:43`, `module.ts` `labelKey`); the test builds `messages` from core + `dashboard`/`account`/`users` and omits the `organizations` namespace. No translation is missing |
| `[ERROR] trackAudit failed`                         | 7                                                                                       | `single-org-guard.test.ts` (3), `auth-config.test.ts` (3), `signup-endpoint.test.ts` (2): the fake Prisma has no audit model, the real logger prints                                                                                |
| `[ERROR] Event subscriber failed`                   | 3                                                                                       | `src/features/jobs/runtime/__tests__/failed-report.test.ts` (a subscriber that throws on purpose)                                                                                                                                   |
| `[ERROR] Organization setup failed`                 | 1                                                                                       | `scripts/lib/__tests__/admin-create.test.ts` ("a failing seed does not fail adminCreate")                                                                                                                                           |
| React "unique key" warning                          | 6 files                                                                                 | `legal-document-page`, `(legal)/layout`, `(legal)/pages`, `(auth)/layout`, `[locale]/layout`, `(app)/organization/page`, `dashboard/page`, `account/page` tests; cause not investigated (non-goal here, see Risks)                  |

`npm run test:integration` (needs db, redis, minio; here minio/redis were absent, so 41 tests failed for that reason, unrelated): prints `[ERROR] upload putObject failed` (7, uploads isolation, expected domain failure), `[DEBUG] Query without organization filter inside withoutTenantScope` (1, `api-keys-isolation.integration.test.ts`), and the Prisma `db push` output (`The database is already in sync...` or `Your database is now in sync...`) from `src/test/integration/global-setup.ts` (`stdio: "inherit"`). The `NEXT_NOT_FOUND`, API key limit, other-org and service-mode warnings from the ticket come from the same logger and show up when the whole suite runs.

Logger: `packages/observability/src/create-logger.ts` prints to the console when `NODE_ENV !== "production"` and no `OTEL_EXPORTER_OTLP_ENDPOINT`. Its test `NODE_ENV=test without an endpoint -> console output` pins that behaviour, so the package default stays; silence is opt-in through a new `LOG_LEVEL`. 40 existing test files already mock `@/shared/lib/logger` (or assert on a spy) and need no change; the ones that print today do not mock it (list above plus the uploads and api-keys integration files).

Tests that assert logs and must keep passing with a spy, not with console output: `src/shared/lib/__tests__/audit.test.ts`, `src/shared/lib/commands/__tests__/run-command-denial-log.test.ts`, `src/shared/lib/events/__tests__/event-bus*.test.ts`, `emit-event*.test.ts`, `src/shared/lib/tenant-scope/__tests__/*.test.ts`, `src/shared/lib/auth/__tests__/helpers.test.ts`, `events-plugin.test.ts`, `src/shared/utils/__tests__/error-handling-*.test.ts`, `src/features/*/services/**` command tests. All of them already `vi.mock` the logger or spy on it, so a silent default cannot break them. The tests that print and assert nothing (the 11 above) stay unchanged: silence is enough. `failed-report.test.ts` and `admin-create.test.ts` verify the log is part of behaviour only by other effects; the test-writer adds a spy assertion where the log is the contract (Behaviors 5, 6).

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. `.gato/phase` = `implement` in the implementer's worktree; a different agent makes them green and reports a wrong test.
3. Phase file removed; `test-reviewer` runs `npm run test:mutation:task -- <task files>`; every surviving mutant in changed lines is a gap or justified. An agent never adds an `allowed` entry.
4. Gates: `npm run verify`, `npm run test:integration` (T1), the `gato-code-review` skill, `npm run gato -- generate` leaves no diff.
5. One branch, one PR (`gato-ship`); nothing is merged by an agent.

## Messages and locale

No user-visible app message is added. No new `pl`/`en` keys: every missing key in the findings already exists; the tests load them. A strict `onError` makes a future missing key a red test.

## Service mode

No task adds a command on organization data, a `"use server"` file or Prisma access. `server-entrypoints-guard.test.ts` is unaffected.

## Waves and dependencies

| Wave | Tasks | Notes                                                                |
| ---- | ----- | -------------------------------------------------------------------- |
| 1    | T1    | silent logger and quiet `db push`; independent of T2                 |
| 2    | T2    | strict next-intl in tests; touches the version files after T1 merged |

Both tasks may be one PR (they share the version bump); the split only keeps the test lists apart.

## Versions

T1 edits `packages/observability/**`, `vitest.setup.ts`, `src/test/integration/**` and T2 edits `vitest.setup.ts` and test files, all core files: `core` takes one patch bump for the PR (`0.60.9` to `0.60.10`, or the next free number at merge). Bump the way `feat(skills): add the gato-security-review skill` did: `gato/modules/core.json`, `kit/modules/core.json`, `.gato/state.json` (version and manifest version), then `npm run gato -- state sync && npm run gato -- generate`; update version literals in the locked manifest and package tests. New files under `src/test/` need an entry in the module `files` (via `state sync`). `packages/observability` is `private`, `0.1.0`, no own bump. No change in `packages/gato-cli` or `packages/create-gato-app`, so no npm release. The change lands in generated projects through `gato update`.

## T1. Silent logger under test and a quiet Prisma push

**Branch:** `fix/quiet-test-output` · Depends on: none · Status: done (#246) · Versions: `core` patch.

Files:

- `packages/observability/src/create-logger.ts`: `createLogger` reads `process.env.LOG_LEVEL` when it logs (not at import). `silent` prints nothing to the console at any level; `debug|info|warn|error` print that level and above; unset keeps today's behaviour (the existing tests). OpenTelemetry `emit` is unchanged at every level (`silent` only silences the console). An unknown value behaves as unset.
- `packages/observability/src/__tests__/create-logger.test.ts`: new cases (test-writer).
- `vitest.setup.ts`: `process.env.LOG_LEVEL = process.env.TEST_LOG_LEVEL ?? "silent"`. Under Vitest the level comes only from `TEST_LOG_LEVEL` (so `TEST_LOG_LEVEL=debug npm test` still shows logs); a `LOG_LEVEL` from `.env` / `.env.example` (`LOG_LEVEL=info` in a generated project) never leaks into tests.
- `src/test/integration/setup-env.ts`: the same rule for integration runs.
- `src/test/integration/global-setup.ts`: `prisma db push` with `stdio: "pipe"`; on a non-zero exit the captured stdout and stderr are thrown inside the error message; success prints nothing.
- `src/test/integration/push-schema.ts` (new): the extracted push. `export type SchemaPushRunner = (file: string, args: string[], options: { env: NodeJS.ProcessEnv; stdio: "pipe"; encoding: "utf8" }) => { status: number | null; stdout: string; stderr: string; error?: Error }` and `export function pushSchema(databaseUrl: string, runner: SchemaPushRunner = spawnSync): void`. `pushSchema` calls `assertTestDatabase` first, runs `npx prisma db push` with `DATABASE_URL` set, `stdio: "pipe"`, `encoding: "utf8"`, writes nothing, and throws on `status !== 0` or `error` with the database name, the exit status, the captured stdout/stderr and the spawn error's message in the message. `globalSetup` calls it with the default runner.
- `src/__tests__/vitest-setup.test.ts` (exists): extended for the `LOG_LEVEL` default.
- `src/test/integration/__tests__/` (exists): test for the quiet push through an injected runner (the push function is extracted to take the runner; the seam is the implementer's, named in the test-writer's signatures).
- Tests that print and assert nothing stay as they are. Where the log is the contract, a spy is added (Behaviors 5, 6) in `src/features/jobs/runtime/__tests__/failed-report.test.ts` and `scripts/lib/__tests__/admin-create.test.ts`; these are edited by the test-writer, not the implementer.

### Behaviors

1. `LOG_LEVEL=silent`, no OTLP endpoint, `NODE_ENV=development`, `createLogger("billing").error("Boom", { a: 1 })` -> `console.error`, `console.warn`, `console.log` each called 0 times.
2. `LOG_LEVEL=silent` and a registered OpenTelemetry logger -> `emit` is still called once with body `"Boom"` and severity text `"ERROR"`.
3. `LOG_LEVEL=warn`, `createLogger("billing")`: `.info("a")` -> nothing printed; `.warn("b")` -> `console.warn` called with `["[WARN] b"]`; `.error("c")` -> `console.error` called with `["[ERROR] c"]`.
4. `LOG_LEVEL` unset, `NODE_ENV=test`, `.warn("Careful")` -> `console.warn` called with `["[WARN] Careful"]` (existing test stays green); `LOG_LEVEL=loud` (unknown) -> same output.
5. Under the Vitest setup, `process.env.LOG_LEVEL` is `TEST_LOG_LEVEL` when set, otherwise `"silent"`: `LOG_LEVEL=info` from the environment and no `TEST_LOG_LEVEL` -> `"silent"`; `TEST_LOG_LEVEL=debug` (any `LOG_LEVEL`) -> `"debug"`. The same for `src/test/integration/setup-env.ts`.
6. `emitJobsFailed` with a subscriber that throws, logger spied -> the logger's `error` is called once with message `"Event subscriber failed"` and attributes containing `event: "jobs.failed"` and `subscriber: "jobs.test-throwing"`; `adminCreate` with a seed that throws -> the logger's `error` is called once with `"Organization setup failed"` and `organizationId: "org-2"`, `module: "notes"`.
7. `globalSetup` with a runner that succeeds -> nothing written to stdout or stderr; the runner is called once with `npx`, `["prisma", "db", "push"]` and `DATABASE_URL` set to the test database URL, without `stdio: "inherit"`.
8. `globalSetup` with a runner that fails with exit code 1 and output `"schema error"` -> it throws an error whose message contains `"schema error"` and the test database name.
9. `globalSetup` with a database URL whose name does not end in `_test` -> it throws before the runner is called (existing `assertTestDatabase` behaviour, now pinned).
10. `pushSchema` with a runner that returns `{ status: null, stdout: "", stderr: "", error: new Error("spawn npx ENOENT") }` (the process failed to start) -> throws an error whose message contains `spawn npx ENOENT`.

### Mutations to kill

- `silent` also silences `emit` (OpenTelemetry) -> Behavior 2 fails.
- `silent` treated as unset -> Behavior 1 fails.
- Level comparison reversed (`warn` prints `info`) -> Behavior 3 fails.
- `TEST_LOG_LEVEL` ignored, or `LOG_LEVEL` from the environment kept (`??=` on `LOG_LEVEL`) -> Behavior 5 fails.
- `stdio: "inherit"` kept, or the failure output dropped from the error -> Behaviors 7 and 8 fail.
- The `_test` guard removed from the push path -> Behavior 9 fails.
- The spawn error ignored when `status` is null -> Behavior 10 fails.

## T2. next-intl in tests fails on a missing key

**Branch:** same PR as T1, or `fix/strict-intl-in-tests` · Depends on: none (serial after T1 in the version bump) · Status: done (#246) · Versions: `core` patch (shared with T1).

Approach: a shared test helper instead of a global mock, so tests stay explicit. `src/test/intl.tsx` exports `strictIntlOnError(error)` (throws on `MISSING_MESSAGE`, `INVALID_MESSAGE`, `FORMATTING_ERROR`; other codes also throw) and `TestIntlProvider` (props `locale`, `messages`, `children`; renders `NextIntlClientProvider` with `onError={strictIntlOnError}`). The spike before the test-writer: confirm that `vitest.setup.ts` cannot inject the `onError` default for every provider without a `vi.mock("next-intl")` that other tests override; if a setup-level wrapper works in one afternoon it replaces the helper (decision for the implementer, the Behaviors below hold either way).

Files:

- `src/test/intl.tsx` (new) and `src/test/__tests__/intl.test.tsx` (new, test-writer).
- The 2 tests with the missing namespaces, edited by the test-writer: `src/shared/components/__tests__/app-sidebar.test.tsx` (adds `organizations: organizationsPl` from `@/features/organizations/i18n/pl.json` to `messages`; uses `TestIntlProvider`) and `src/features/jobs/components/__tests__/jobs-admin-view.test.tsx` (adds `serviceMode` from `@/app/messages/en.json`).
- The other `NextIntlClientProvider` tests (about 45, e.g. `org-switcher`, `users-manager*`, `audit-log-view*`, `api-keys-manager*`, `(app)/__tests__/layout*`): moved to `TestIntlProvider` by the test-writer only where they pass; the 45 print no MISSING_MESSAGE today, so they are expected green without message edits. If one turns red, the test-writer adds the missing namespace (the key already exists in a module's i18n file) and lists it in the PR.
- A test under `src/__tests__/architecture/` (new): no test file renders `NextIntlClientProvider` directly (only `TestIntlProvider` or the helper), with an allow list of the files that exercise the real provider.

### Behaviors

1. `TestIntlProvider locale="pl" messages={{}}` rendering a component that calls `useTranslations()("nav")` -> the render throws an error whose message contains `MISSING_MESSAGE` and `nav`.
2. `TestIntlProvider locale="en" messages={{ greeting: "Hello" }}` rendering `t("greeting")` -> the text `Hello`; no error.
3. `strictIntlOnError` called with an `IntlError` of code `MISSING_MESSAGE` and message ``Could not resolve `organizations.nav-settings` in messages for locale `pl`.`` -> throws an error with that message.
4. `strictIntlOnError` called with an `IntlError` of code `FORMATTING_ERROR` -> throws.
5. `AppSidebar` in `app-sidebar.test.tsx` for an owner with `multiOrg: true`, `messages` including `organizations` -> renders a link with the accessible name `Ustawienia organizacji` and nothing is written to stderr.
6. `JobsAdminView` in `jobs-admin-view.test.tsx` -> renders with `serviceMode` loaded and nothing is written to stderr (the 76 lines are gone).
7. `src/features/organizations/i18n/pl.json` and `en.json` contain `nav-settings` (`Ustawienia organizacji`, `Organization settings`) -> pins the key the sidebar test needs (existing `module-settings.test.ts` stays).
8. The architecture test with a file that imports `NextIntlClientProvider` from `next-intl` and is not on the allow list -> fails naming the file; with only `TestIntlProvider` -> passes.

### Mutations to kill

- `strictIntlOnError` returns without throwing (or only for `MISSING_MESSAGE`) -> Behaviors 1, 3, 4 fail.
- `TestIntlProvider` drops the `onError` prop -> Behavior 1 fails.
- `organizations` removed again from the sidebar messages -> Behavior 5 fails (the render throws).
- The allow list of the architecture test widened to every file -> Behavior 8 fails.

## Acceptance

- `npm test` and `npm run test:integration` print no warnings or stack traces on a green run in this repository and in a project generated from it (checked by a generated project run before the PR is marked ready; React "unique key" warnings are a known remainder, see Risks).
- A missing translation key in a test makes that test red (T2 Behaviors 1 to 4).

## Non-goals

- A reporter that fails a run on any stderr output: not trivial (needs a custom Vitest reporter and an allow list of intentional stderr); a follow-up ticket.
- Changing the default console behaviour of `createLogger` outside tests.
- Silencing OpenTelemetry output or changing log levels in application code.

## Risks

- React "Each child in a list should have a unique key prop" appears in 8 page/layout tests (cause not investigated: a test mock of `Slot` or a real missing `key` in `src/shared/components/slot.tsx`). It breaks the acceptance wording "no warnings". Plan: a short investigation by the implementer; if it is a real bug it is fixed in this PR with the existing test as the failing test; if it is a test mock, the mock gets keys. Say so in the PR.
- `LOG_LEVEL` is a new environment variable read from `process.env` inside `@gatojs/observability`, outside `packages/env`; it is a test knob, not documented for production. If the owner prefers `packages/env`, move the read into `src/shared/lib/logger.ts` and pass `level` to `createLogger`.
- `packages/observability` tests run in the `packages` Vitest project, which shares `vitest.setup.ts`: `LOG_LEVEL` is set to `silent` there too (unless `TEST_LOG_LEVEL` says otherwise), so `create-logger.test.ts` must `vi.stubEnv("LOG_LEVEL", ...)` per test (the existing tests that expect console output need `vi.stubEnv("LOG_LEVEL", "")`; the test-writer edits them in T1).
- Mutation run on `create-logger.ts` is slow; use `--checkers typescript` if needed.
- The integration run in this review had no minio or redis, so 41 integration tests failed for that reason; the quiet-output check needs the full docker services (`docker compose up -d`).
- Generated projects pick this up only through `gato update`; an older project keeps the noise until then.
