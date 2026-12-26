# ADR-78: `TARGET_ENV` names where the app runs; `NODE_ENV` only says how it was built

**Status:** Accepted (amends [ADR-17](17-env-validation-is-strict-and-fails-with-one-report.md), [ADR-43](43-api-keys-are-hmac-hashed-with-a-pepper-scoped-limited-to-10-active-and-carry-no-org-context.md), [ADR-48](48-env-is-validated-at-process-start-and-a-bad-configuration-stops-the-process.md), [ADR-58](58-organization-data-keys-are-wrapped-rows-created-on-first-use.md) and [ADR-64](64-production-mail-needs-a-configured-provider-or-explicit-console.md))
**Date:** 2026-12-01
**Decided by:** Patryk (dev console and `TARGET_ENV` spec, Part A), written up by an agent

## Context

Next.js sets `NODE_ENV=production` in every built server, so `NODE_ENV` says how the app was built, not where it runs.
Every rule keyed on it treated any built server as production: the e2e suite runs `node .next/standalone/server.js`
and had to satisfy the production mail rule ([ADR-64](64-production-mail-needs-a-configured-provider-or-explicit-console.md))
and the example-secret refusals of `BETTER_AUTH_SECRET`, `API_KEY_PEPPER` and `ENCRYPTION_MASTER_KEY`. A staging
deployment could not be told apart from production either: OpenTelemetry reported
`deployment.environment.name = NODE_ENV`, so both said `production`. A project publishes one image and promotes it
through every environment ([ADR-67](67-projects-publish-their-own-multi-arch-image.md)), so the build cannot carry the
answer; the deployment has to.

## Decision

- `TARGET_ENV` is a core variable (`packages/env/src/target-env.ts`, in `coreEnvSchema`) with six values: `local`,
  `test`, `e2e`, `ci`, `staging`, `production` (`TARGET_ENVS`). It is trimmed and lower-cased, blank counts as unset,
  and an unknown value is a startup error listing the allowed ones.
- Unset, it is derived from `NODE_ENV`: `development` → `local`, `test` → `test`, `production` → `production`
  (`withResolvedTargetEnv`, `resolveTargetEnv` for raw sources, `targetEnvOrUndefined` for module schemas). A
  deployment that forgets it gets the strict production rules, never the relaxed ones. `env.TARGET_ENV` is always one
  of the six values.
- Defaults per place: `ENV TARGET_ENV=production` in the `Dockerfile` runner stage, `TARGET_ENV=production` in
  `.env.selfhost.example` and in `deploy/helm/gatojs/values.yaml`, `TARGET_ENV=local` in `.env.example`, `test` in
  `vitest.config.ts`, `e2e` in `e2e/env.ts`, `ci` in the CI workflows. A staging deployment sets `staging` (a Helm
  values file, a Railway environment variable).
- What keys on it:
  - the mail rule of ADR-64: no provider is a startup error only with `TARGET_ENV=production`; `staging` without one
    starts, and `verifyEnvOnStartup` prints "no mail provider configured for staging: mail is only logged" once
    through `StartupIo.warn` (`envWarnings` in `packages/env/src/mail.ts`);
  - the example-value refusals (`refusesExampleValues`): the `.env.example` value of `BETTER_AUTH_SECRET` (core),
    `API_KEY_PEPPER` (`src/features/api-keys/env.ts`) and `ENCRYPTION_MASTER_KEY` (`src/features/encryption/env.ts`)
    stops the start in `staging` and `production`;
  - the OpenTelemetry resource in `src/instrumentation.ts`: `deployment.environment.name` is the resolved
    `TARGET_ENV`;
  - seeds: `assertSeedAllowed` (`src/shared/lib/seed/assert-seed-allowed.ts`) allows `local`, `test`, `e2e`, `ci` and
    `staging` and refuses anything else with `seeding is not allowed in TARGET_ENV=<value>`; `admin:create` is not a
    seed;
  - the database resets of the test suites, next to the database name suffix: the e2e `globalSetup` needs `e2e`
    (`e2e/database-guard.ts`), the integration `resetDatabase()` needs `test` or `ci`
    (`src/test/integration/database-url.ts`);
  - `npm run wa -- doctor --files` prints the resolved value and whether it was derived from `NODE_ENV`
    (`targetEnvReportLine` in `packages/gato-cli/src/commands/doctor.ts`, a copy of the values and the derivation,
    because the CLI does not depend on `@gatojs/env`).
- What stays on `NODE_ENV`, because it is about the build, not the environment's role: the `uploads` Railway volume
  rules (`src/features/uploads/services/storage-env.ts`, a built server on Railway loses files without a volume
  whatever its role), the logger's console output (`packages/observability/src/create-logger.ts` prints to the console
  only outside `NODE_ENV=production` and without an OTLP endpoint), and the command registry's dev-server reload rule
  (`src/shared/lib/commands/run-command.ts`, `NODE_ENV=development` lets a re-evaluated command object replace the
  old one).
- No `NEXT_PUBLIC_TARGET_ENV` is defined. A value inlined at build time would be the build's, and a published image is
  built without one, so a client-side value never decides security or visibility; a client that needs the
  environment gets it from the server.

## Rejected alternatives

- A required `TARGET_ENV` with no derivation: every existing deployment would stop at the next start until an operator
  added it, a breaking change for a variable whose safe default is known (`production` for a built server).
- Deciding anything from a build-time `NEXT_PUBLIC_TARGET_ENV` mirror: one image serves every environment
  ([ADR-67](67-projects-publish-their-own-multi-arch-image.md)), so the inlined value is the build's, empty in a
  published image, and a staging and a production pod would decide the same way.
- Keeping `NODE_ENV` as the switch and relaxing the rules for e2e by other means (dummy secrets, a mail relay in every
  test server): staging would still be indistinguishable from production.

## Consequences

- Every deployment that started before starts unchanged: unset derives `production` from the built server's
  `NODE_ENV`. Staging sets `TARGET_ENV=staging` to get its own OpenTelemetry environment name, the mail warning
  instead of the error, and seeds.
- An existing project whose `.env` predates `TARGET_ENV=local` runs `npm start` (a built server, `NODE_ENV=production`)
  with the production rules until the line is added; `npm run dev` derives `local`.
- `NODE_ENV=production` without `OTEL_EXPORTER_OTLP_ENDPOINT` writes `logger` entries as JSON to stdout
  ([ADR-96](96-logs-go-to-stdout-are-redacted-once-and-modules-add-sinks.md)); `LOG_FORMAT` overrides the output.
- New code compares `env.TARGET_ENV` (or `resolveTargetEnv`), never `process.env.NODE_ENV === "production"`; a new
  `NODE_ENV` switch needs a reason and an allowlist entry.
- A future seed calls `assertSeedAllowed(targetEnv)` before writing.

## Enforcement

- `src/__tests__/architecture/target-env-is-the-only-environment-switch.test.ts`: a `NODE_ENV` comparison in `src/`
  or `packages/env/src/` outside the allowlist (`storage-env.ts`, `run-command.ts`, the logger, `target-env.ts`) fails.
- `src/__tests__/architecture/target-env-defaults.test.ts`: the defaults per place.
- `packages/env/src/__tests__/target-env.test.ts`, `mail-target-env.test.ts`, `mail.test.ts`, `core-env-schema.test.ts`,
  `env-check.test.ts`; `src/__tests__/instrumentation.test.ts`; `src/shared/lib/seed/__tests__/assert-seed-allowed.test.ts`;
  `e2e/__tests__/database-guard.test.ts`; `src/test/integration/__tests__/database-url.test.ts`;
  `packages/gato-cli/src/commands/__tests__/doctor-target-env.test.ts`.

## Sources

- Spec [2026-11-29-dev-console.md](../specs/2026-11-29-dev-console.md), Part A; plan
  [2026-12-01-target-env.md](../plans/2026-12-01-target-env.md).
- PRs #168 (schema and defaults), #170 (consumers), #171 (`doctor` line).

## Amendment (command input check, 2026-12-26)

- `src/shared/lib/commands/run-command.ts` has a second `NODE_ENV` switch: outside `NODE_ENV=production` a command whose input schema does not accept its own output fails, and in a built server without `before` hooks it runs with a warning ([ADR-62](62-gato-commands-run-through-define-command-with-before-hooks-only.md)). It stays on `NODE_ENV` because it asks whether the author is developing or testing the command, not which environment the built server is. The file was already on the allowlist.
