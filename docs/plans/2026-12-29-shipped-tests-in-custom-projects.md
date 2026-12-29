# Shipped tests in customized projects: plan

Source request: the owner, 2026-12-29: the tests GatoJS ships into a generated project go red as soon as the project customizes something it may customize (1.0 blocker, DX). Base: `main` at `dd9f37289` (GatoJS 0.159.1). Task mode: strict (`npm run task:mode`).

Integration branch: none.

## Verified current state

The finding behind the request (2026-12-27, an example project on GatoJS 0.147.0, `npm run test:all`: 157 failed in 16 files) had two causes: the project's sign-up field and the project's API scope. Both were fixed by #698 (released in 0.147.2), before this plan:

- `src/test/gato-registries.ts:46` `isGatoTest(testPath, directory)`: a test file whose sha256 matches `modules.*.files` of `.gato/state.json` is a GatoJS test; `src/test/gato-registries.ts:26` keeps the tests that check the project itself (`src/__tests__/architecture/`, `env-example.test.ts`, `*.project.test.ts`) on the project's setup.
- `src/test/gato-registries.ts:70` `installGatoRegistries()`: for a GatoJS test, project modules are disabled in the registries (`src/test/project-modules.ts`) and `@/gato.config`, `@/gato.components`, `@/gato.messages`, `@/features/legal/legal.config` are replaced with GatoJS fixtures; `scripts/lib/gato-registries-plugin.ts` routes the generated registries through it.
- CI guard: job "Assemble fixtures (customized)" in `.github/workflows/gatojs.yml:429`, `scripts/gato/ci/assemble-fixtures.sh:85` `apply_customized` (fixture `packages/gato-cli/src/__tests__/fixtures/customized-project/`: own module with sign-up field, API scope, permission, custom role, nav entry, home path, slots, mail transport, i18n, locale `de`, font, proxy hooks, Next settings), plus `scripts/gato/ci/customized-integration-tests.sh`. Green on `main`.

Checked again for this plan:

1. The example project, now on GatoJS 0.158.0, copied to `/tmp`: `npx vitest run` 36,032 passed, 1 failed (`agent-skills-layout`, only because the copy had no git repository). The same copy with a customized `.env` (`AUTH_PUBLIC_SIGNUP=true`, `MULTI_ORG=true`, `ADMIN_IMPERSONATION=true`, social provider credentials, `MAIL_PROVIDER=console`, `STORAGE_PROVIDER=s3`, `APP_URL=https://…`): green apart from whole-repository scans that timed out under load and pass when run alone.
2. A project created from this commit (all modules, locales `en,de`) with the customized fixture plus a second project module with a devtools tab, a client slot, an audit sink, a log sink, an `env.ts`, a nav entry with a new icon, a permission, an API scope and an audit action: one real failure left.

**Remaining gap.** A project that selects its own mail transport in `.env` (`MAIL_PROVIDER=partners`, the documented way, AGENTS.md "Mail") breaks the GatoJS test `scripts/lib/__tests__/admin-import-users.test.ts` (whole file, at import): `Invalid environment variables: MAIL_PROVIDER: unknown mail provider; known: smtp, console` (`packages/env/src/mail.ts:329`, read through `src/shared/lib/auth/index.ts:214`). The registries hide the project's transport from a GatoJS test, but `vitest.setup.ts:6` still loads the project's `.env` and `.env.local` into it. Some GatoJS tests call `clearProjectEnv()` (`src/test/project-env.ts:18`) themselves; a new test that forgets it (this one came with #714) breaks every project that picked its own transport. The guard did not see it: `apply_customized` sets `MAIL_PROVIDER=partners` only in `.env.example` (`assemble-fixtures.sh:100`) and keeps `.env` as it is (`assemble-fixtures.sh:102`).

The other customizations named in the request (own role or permission in `organizationRoles`, `homePath`, nav entries, own module with i18n, own locale) are covered by the existing fixture and pass.

## Design choice (owner's call, recommended option taken)

- **A. Hide the project's env files from every GatoJS test, once, in `vitest.setup.ts` (taken).** A GatoJS test sees no variable that the project's `.env` or `.env.local` declares, like the project's CI, which has no `.env` and runs these tests green. One rule instead of a call in each test file.
- B. Add `clearProjectEnv()` to `admin-import-users.test.ts` only. Smallest diff, but the next test that forgets the call breaks projects again.
- C. Make the env check accept a disabled module's transport in tests. Rejected: it weakens a production check for a test concern.

Limits of A: a variable the project sets only in the shell or in CI secrets (no env file declares it) still reaches GatoJS tests; a variable an env file declares is removed whatever its source, also when the shell exported it too.

## Waves

| Wave | Tasks | Notes |
| ---- | ----- | ----- |
| 1    | T1    | one task |

## T1. GatoJS tests do not read the project's env files

**Branch:** `fix/shipped-tests-in-custom-projects` · Depends on: none · Status: in progress

Versions: core 0.109.4 → 0.109.5 (`gato/modules/core.json`, `.gato/state.json`); the next core version after `main`, whichever of the parallel PRs merges second moves its version.

Seams:

- `src/test/project-env.ts`: `export function hideProjectEnvFromGatoTest(testPath: string | undefined = expect.getState().testPath, directory: string = process.cwd()): void`. For a GatoJS test (`isGatoTest`), deletes from `process.env` every variable that `.env.local` or `.env` in `directory` declares, except `LOG_LEVEL`, `NODE_ENV`, `TARGET_ENV`; otherwise does nothing. Deletes, not stubs, so `vi.unstubAllEnvs()` in a test does not bring the value back.
- `vitest.setup.ts`: calls `hideProjectEnvFromGatoTest()` after `dotenv.config(...)`. The integration setup does not call it (it sets its own variables and loads no env file).
- `scripts/gato/ci/assemble-fixtures.sh` `apply_customized`: also writes `MAIL_PROVIDER=partners` and `AUTH_PUBLIC_SIGNUP=true` into `.env`, replacing the line or adding it when missing.
- `packages/gato-cli/src/__tests__/fixtures/customized-project/src/features/partners/`: more project extension files the guard carries: `devtools.ts` (with a `"use client"` tab component), `client-slots.ts`, `audit-sink.ts`, `log-sink.ts`, `env.ts` (`PARTNERS_REGION`, default `eu`).

### Behaviors

1. A project directory whose `.gato/state.json` records the test file's hash, `.env` with `MAIL_PROVIDER=partners` and `process.env.MAIL_PROVIDER = "partners"` -> after `hideProjectEnvFromGatoTest(testFile, directory)`, `process.env` has no `MAIL_PROVIDER`.
2. Same, `.env.local` with `PROBE_LOCAL=b` -> `PROBE_LOCAL` removed.
3. Same, `.env` with `LOG_LEVEL=debug`, `NODE_ENV=development`, `TARGET_ENV=staging`, `process.env` `LOG_LEVEL=silent`, `NODE_ENV=test`, `TARGET_ENV=test` -> the three keep `silent`, `test`, `test`.
4. Same, a variable no env file declares (`PROBE_UNDECLARED=kept`) -> stays `kept`.
5. The test file's content differs from the recorded hash (the project edited it) -> `MAIL_PROVIDER` stays `partners`.
6. The test file is not in the state (a project test) -> `MAIL_PROVIDER` stays `partners`.
7. A GatoJS test under `src/__tests__/architecture/` -> `MAIL_PROVIDER` stays `partners`.
8. `testPath` `undefined` -> nothing removed.
9. No `.env` and no `.env.local` -> no error, nothing removed.
10. After the call, `vi.stubEnv("MAIL_PROVIDER", "console")` then `vi.unstubAllEnvs()` -> `MAIL_PROVIDER` is absent again (deleted, not stubbed).
11. `vitest.setup.ts` calls `hideProjectEnvFromGatoTest` after `dotenv.config` (source order).
12. `assemble-fixtures.sh customized` with `.env` `AUTH_PUBLIC_SIGNUP=false\nMAIL_PROVIDER=console\nMULTI_ORG=false\nSMTP_HOST=\n` -> `.env` is `AUTH_PUBLIC_SIGNUP=true\nMAIL_PROVIDER=partners\nMULTI_ORG=true\nSMTP_HOST=\n`.
13. `assemble-fixtures.sh customized` with `.env` `MULTI_ORG=false\n` -> `.env` is `MULTI_ORG=true\nMAIL_PROVIDER=partners\nAUTH_PUBLIC_SIGNUP=true\n` (missing lines are appended in this order).
14. `assemble-fixtures.sh customized` copies `src/features/partners/devtools.ts`, `client-slots.ts`, `audit-sink.ts`, `log-sink.ts`, `env.ts`.
15. End to end (manual proof, not a repository test): a scratch project under `/tmp` created from this branch, with the customized fixture and `MAIL_PROVIDER=partners` in `.env`: `npm run test:all` green, `scripts/lib/__tests__/admin-import-users.test.ts` included.

### Mutations to kill

- `isGatoTest` check removed or negated -> Behaviors 5, 6, 7 fail.
- `testPath === undefined` guard removed -> Behavior 8 fails (or throws).
- `.env.local` dropped from the list -> Behavior 2 fails.
- The exception list for `LOG_LEVEL`/`NODE_ENV`/`TARGET_ENV` emptied -> Behavior 3 fails.
- `delete` replaced by `vi.stubEnv(name, undefined)` -> Behavior 10 fails.
- The call in `vitest.setup.ts` removed or moved before `dotenv.config` -> Behavior 11 fails.

Gates: `npm run verify`; `npx tsx scripts/gato/verify-assembled.ts` is not needed (no module manifest changes); the `gato-code-review` skill; the scratch project proof (Behavior 15).
