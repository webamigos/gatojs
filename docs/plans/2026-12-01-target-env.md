# `TARGET_ENV`: execution plan

Date: 2026-12-01, against `main` at `d52456b` (kit 0.56.0, `gato-cli` 0.19.0). Source: Part A and Phase 1 of
`docs/specs/2026-11-29-dev-console.md` (status: decided; section 13 Q1, Q2, Q3, Q13, Q14). This plan expands Phase 1
into tasks run with the `gato-task` skill: tests by `test-writer` first, a locked implementer, `test-reviewer` with
mutation testing, then the gates.

## Decisions carried over (do not re-open)

- `TARGET_ENVS = ["local", "test", "e2e", "ci", "staging", "production"]`. Unset is derived from `NODE_ENV`:
  `development` → `local`, `test` → `test`, `production` → `production`. Not required, not breaking (Q1).
- Mail rule (ADR-64): only `TARGET_ENV=production` needs a provider; `staging` without one starts with one warning (Q2).
- Example-secret refusals: `TARGET_ENV` of `staging` or `production` (Q3).
- `NEXT_PUBLIC_TARGET_ENV` is a display-only build-time mirror, never read for security or visibility (Q13).
- No production diagnostics endpoint in v1 (Q14).

## Differences from the spec found on `main` (2026-12-01)

- **Warnings have no channel.** `verifyEnvOnStartup` (`packages/env/src/check-env.ts`) only has `StartupIo.error` and
  `exit`; Zod rules can only add errors. The staging mail warning needs a `warn` on `StartupIo` and a pure
  `envWarnings(env)` function in `@gatojs/env` (Task 2).
- **`wa doctor` lives in `gato-cli`** (`packages/gato-cli/src/commands/doctor.ts`). Its line is split into Task 2b so
  the CLI change, its version bump and the regenerated `.wa/bin/wa.mjs` bundle stay in one reviewable place.
- **`data-target-env` on `<html>` and `useTargetEnv()`** (spec 2.2) have no consumer before the dev console. Deferred
  to dev console Phase 2; not in this plan.
- `api-keys` and `encryption` read `NODE_ENV` in their own `env.ts`; `uploads` reads it in `storage-env.ts` (stays on
  `NODE_ENV`, spec 2.4). `src/shared/lib/commands/run-command.ts` keeps its `development` reload rule (allowlisted).

---

## Task 1: schema, resolution, defaults per place

**Branch:** `feat/target-env-schema` · **Depends on:** nothing · **Versions:** `@gatojs/env` minor, `core` minor.

**Files:**
- `packages/env/src/target-env.ts` (new): `TARGET_ENVS`, `type TargetEnv`, `resolveTargetEnv(source: EnvSource): TargetEnv`
  (throws the error line below on an unknown value), `targetEnvSchema` field (trim, lower-case, blank → unset,
  enum, then derivation from `NODE_ENV`).
- `packages/env/src/core-env-schema.ts`: `TARGET_ENV` in `coreEnvObject`; `packages/env/src/index.ts` exports.
- `.env.example` (`TARGET_ENV=local` with a short comment block), `.env.selfhost.example` (`TARGET_ENV=production`),
  `Dockerfile` runner stage `ENV TARGET_ENV=production`, `deploy/helm/gatojs/values.yaml` `env.TARGET_ENV: production`,
  `vitest.config.ts` and `vitest.integration.config.ts` `test.env.TARGET_ENV` (`"test"`), `e2e/env.ts` `appEnv()`
  `TARGET_ENV: "e2e"`, workflow steps that build or start the app or run scripts (`ci.yml`, `e2e.yml`, `kit.yml`)
  `TARGET_ENV: ci`, `scripts/lib/architecture/selfhost.ts` also sets `TARGET_ENV = "production"`.

**Behaviours** (input → expected, literals):
- `resolveTargetEnv({ NODE_ENV: "development" })` → `"local"`; `{ NODE_ENV: "test" }` → `"test"`;
  `{ NODE_ENV: "production" }` → `"production"`; `{}` → `"local"` (`NODE_ENV` defaults to `development`).
- `{ TARGET_ENV: " Staging " }` → `"staging"`; `{ TARGET_ENV: "CI" }` → `"ci"`.
- `{ TARGET_ENV: "", NODE_ENV: "production" }` → `"production"` (blank is unset); `{ TARGET_ENV: "   ",
  NODE_ENV: "test" }` → `"test"`.
- `{ TARGET_ENV: "e2e", NODE_ENV: "production" }` → `"e2e"` (an explicit value wins over the derivation).
- `{ TARGET_ENV: "prod" }` → the env report line `TARGET_ENV: must be one of local, test, e2e, ci, staging, production`.
- `checkEnv` of a valid source exposes `env.TARGET_ENV` (`"staging"` for `TARGET_ENV=staging`).
- `.env.example` passes validation and resolves to `"local"`.
- The `Dockerfile` runner stage has `ENV TARGET_ENV=production` (static file check, like the existing Dockerfile tests);
  the selfhost architecture fixture resolves to `"production"`.

**Mutations to kill:** derivation table swapped (`development` → `production`); trim or lower-case removed; blank
treated as a value; the enum widened to any string; explicit value ignored in favour of `NODE_ENV`.

**Gates:** `npm run verify`.

---

## Task 2: consumers

**Branch:** `feat/target-env-consumers` · **Depends on:** Task 1 · **Versions:** `@gatojs/env` minor, `core` minor,
`api-keys` minor, `encryption` minor.

**Files:**
- `packages/env/src/mail.ts`: `productionNeedsProvider` keyed on the resolved `TARGET_ENV === "production"`;
  `envWarnings(env): string[]` returns the staging line.
- `packages/env/src/check-env.ts`: `StartupIo.warn`; `verifyEnvOnStartup` prints every warning once when the env is
  valid; `processStartupIo.warn` writes to stderr.
- `packages/env/src/core-env-schema.ts`: the `BETTER_AUTH_SECRET` example refusal keyed on `staging` or `production`.
- `src/features/api-keys/env.ts`, `src/features/encryption/env.ts`: the same rule through `resolveTargetEnv`.
- `src/instrumentation.ts`: `deployment.environment.name` from the resolved `TARGET_ENV`.
- `src/shared/lib/seed/assert-seed-allowed.ts` (new): `assertSeedAllowed(targetEnv)`.
- `e2e/global-setup.ts`: reset also requires `TARGET_ENV=e2e`; `src/test/integration/` `resetDatabase()` also requires
  `TARGET_ENV` of `test` or `ci`.
- `src/__tests__/architecture/target-env-is-the-only-environment-switch.test.ts` (new): a `NODE_ENV === "production"`
  (or `!==`) comparison in `src/` or `packages/env/src/` outside the allowlist fails with `use env.TARGET_ENV`.
  Allowlist: `src/features/uploads/services/storage-env.ts`, `src/shared/lib/commands/run-command.ts`, the logger,
  and `packages/env/src/target-env.ts` (the derivation itself).

**Behaviours:**
- `TARGET_ENV=production` without a provider → the existing ADR-64 error line on `MAIL_PROVIDER`.
- `TARGET_ENV=staging` without a provider → valid; `envWarnings` → exactly
  `["no mail provider configured for staging: mail is only logged"]`; `verifyEnvOnStartup` calls `warn` once with that
  line and never calls `exit`.
- `TARGET_ENV=e2e`, `ci`, `local` or `test` without a provider → valid, no warning.
- `NODE_ENV=production` with `TARGET_ENV=e2e` and no provider → valid (the e2e servers stop counting as production).
- Example `BETTER_AUTH_SECRET` with `TARGET_ENV=staging` → error `must not be the .env.example value in staging or
  production`; with `production` → the same error; with `e2e` → valid. Same for `API_KEY_PEPPER` and
  `ENCRYPTION_MASTER_KEY` in their modules.
- The OTel resource has `deployment.environment.name` `"staging"` for `TARGET_ENV=staging`, `"local"` with nothing set.
- `assertSeedAllowed("production")` throws `seeding is not allowed in TARGET_ENV=production`; `"staging"`, `"local"`,
  `"test"`, `"e2e"`, `"ci"` pass.
- e2e reset with database `app_e2e` and `TARGET_ENV=local` refuses; with `TARGET_ENV=e2e` proceeds. Integration
  reset with `app_test` and `TARGET_ENV=local` refuses; `test` and `ci` proceed.
- The architecture test fails on a fixture with `process.env.NODE_ENV === "production"` in a non-allowlisted file and
  passes on the allowlisted ones.

**Mutations to kill:** mail rule keyed on `NODE_ENV` again; `staging` dropped from the secret rule (core and both
modules); the staging warning emitted for `e2e`/`ci`; the warning sent through `exit`; seed allowlist turned into a
denylist; a reset guard checking only the name; OTel back on `NODE_ENV`.

**Gates:** `npm run verify`, `npm run test:integration` (the reset guard), `npm run test:e2e` locally or in CI (the e2e
servers now start with `TARGET_ENV=e2e`).

---

## Task 2b: `wa doctor` shows `TARGET_ENV`

**Branch:** `feat/doctor-target-env` · **Depends on:** Task 1 · **Versions:** `gato-cli` minor (bundle regenerated
with `npm run wa -- generate` / the CLI bundle step the `CLI (verify + bundle)` job checks).

**Files:** `packages/gato-cli/src/commands/doctor.ts` (one line), its tests.

**Behaviours:** with `TARGET_ENV=staging` the report has `TARGET_ENV: staging`; with nothing set and `NODE_ENV`
unset it has `TARGET_ENV: local (derived from NODE_ENV)`; an invalid value prints
`TARGET_ENV: invalid "prod" (one of local, test, e2e, ci, staging, production)` and does not change the exit code of
the file checks.

**Mutations to kill:** "derived" printed for an explicit value; an invalid value crashing the command.

**Gates:** `npm run verify` (includes the CLI package tests and the bundle check).

---

## Task 3: docs

**Branch:** `docs/target-env` · **Depends on:** Tasks 1, 2, 2b.

- In this repo: `docs/self-hosting.md` (Railway per environment, Helm staging values), `AGENTS.md` Task Router row
  "Environment variable" mentions `TARGET_ENV`, the env section of `CLAUDE.md` only if it lists variables.
- In `webamigos/gatojs-docs` (separate PR, merged after the kit release that ships Tasks 1–2): the environment
  variables page, deployment pages (staging), testing (e2e and integration guards), and a release-notes entry.

---

## Order and parallelism

Task 1 → Task 2 and Task 2b in parallel (different files) → Task 3. jobs Task 9 starts after Task 1 is merged: the
worker's `--check` validates the core env, so it must see `TARGET_ENV` from the start.
