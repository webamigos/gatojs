# ADR-48: `env` is validated at process start, and a bad configuration stops the process

**Status:** Accepted
**Date:** 2026-11-04
**Decided by:** Jakub (validating the whole `env` at process start as in Ragen, a report with a line per problem, a console report: storage provider spec, §2 and §4.2); the author of the storage provider spec (exit with code 1, recorded as "my interpretation of Ragen's rule, to check on reading"; Jakub approved the spec 2026-11-04); the author of the storage provider plan (a variant of `checkEnv` that does not throw, a report header with the problem count, skipping the `next build` phase with no condition); the executor of that plan (the `processStartupIo` object in the env package instead of an `io` object in `register()`)

## Context

Env validation was lazy only: the `env` object checked variables on the first read, and the healthcheck reads only the database. Bad variables therefore did not stop a deployment. The healthcheck answered 200, so according to the Railway documentation traffic moved to the new version, and the app returned 500 only at the first request that reads `env`, for example at sign-in. The storage provider spec requires a missing required variable, or a configuration that would lose files, to end in an error at process start, not at the first upload. Ragen checks `env` at start and collects all problems at once, because a restart loop that reveals one variable at a time lengthens configuration.

## Decision

- `register()` in `src/instrumentation.ts`, only in the `nodejs` runtime and before configuring the log export, calls `verifyEnvOnStartup(process.env, processStartupIo, moduleEnvSchemas)` from `@gatojs/env` (`packages/env/src/check-env.ts`). `processStartupIo` from the same file passes the report to `console.error` and the exit code to `process.exit`, so `src/instrumentation.ts` does not refer to `process.exit`. The function checks the full schema, that is `coreEnvSchema` together with the module schemas from `moduleEnvSchemas`, the same schema `parseEnv` uses.
- All problems go into one report (`formatEnvReport`): the first line `Invalid environment variables (<problem count>):`, then one line `- <name>: <message>` per problem. The name is the Zod issue path joined with dots, and an issue with no path is named `(env)` (`checkEnv`).
- The report goes to `console.error`, not through `logger`, and the process then exits with code 1. This is an exception to [ADR-15](15-logging-goes-through-opentelemetry-instead-of-pino.md) only for the start report.
- `next build` works without variables because it does not call `register()` (checked on Next.js 16.4.3). With `NEXT_PHASE` equal to `phase-production-build` (`PHASE_PRODUCTION_BUILD` from `next/constants`) `verifyEnvOnStartup` checks nothing anyway: a safeguard in case the build called `register()`.
- The lazy `env` stays and protects the import in `next build` and in tests without a full environment ([ADR-17](17-env-validation-is-strict-and-fails-with-one-report.md)). `parseEnv` uses `checkEnv` and throws a one-line error.
- The check has no "already checked" flag: with correct variables it prints nothing, and with bad ones the process exits on the first call, so a later `register()` call does not repeat the report.

## Amendment (`TARGET_ENV`, 2026-12-01)

Recorded in [ADR-78](78-target-env-names-where-the-app-runs-and-node-env-only-says-how-it-was-built.md). `StartupIo` has a third member, `warn`; `processStartupIo` passes it to `console.warn`. After a successful check
`verifyEnvOnStartup` prints each message from `envWarnings(env)` (`packages/env/src/mail.ts`) once, and never exits
for a warning. Today the only warning is "no mail provider configured for staging: mail is only logged", for
`TARGET_ENV=staging` without a mail provider. The production conditions in the Consequences below now key on
`TARGET_ENV` (`packages/env/src/target-env.ts`: `local`, `test`, `e2e`, `ci`, `staging`, `production`; unset derives from `NODE_ENV`, so `NODE_ENV=production` alone still gives `production`): the example `API_KEY_PEPPER` stops a `staging` or `production` start, and a `NODE_ENV=production` server with
`TARGET_ENV=e2e` or `ci` (the e2e and CI servers) starts with it.

## Rejected alternatives

- Lazy validation only, on the first read of `env`: the state before this decision. Bad variables passed the healthcheck and the app returned 500 only at the first request that reads `env` (spec §4.2).
- A process that lives on despite bad variables, like `apps/web` in Ragen. Ragen keeps it alive because it serves a configuration page with a list of variables to fix. GatoJS has no such page (a non-goal of the spec), so it is in the situation of Ragen's `apps/api` and worker, which stop (`parseEnvOrExit`).
- A report through `logger`: the report runs before the logger is configured with its level, redaction and sinks ([ADR-96](96-logs-go-to-stdout-are-redacted-once-and-modules-add-sinks.md)). For the same reason Ragen uses the console at start.
- A start check that catches the exception from `parseEnv` and turns its text into a report. The spec left the choice to the executor (§5), and the plan chose a non-throwing variant (`checkEnv`), as in Ragen.

## Consequences

- Every `env` rule of the core and modules stops start, including the production rule for `API_KEY_PEPPER` of `api-keys`: a `.env.example` value with `NODE_ENV=production` ends the process with code 1. This is intended (spec §4.2).
- A new deployment with bad variables does not pass the healthcheck, and Railway keeps traffic on the previous version (not verified on Railway). A container restart changes nothing, because every start ends with the same report.
- Production conditions of a Zod schema are checked only after the basic rules of the same schema pass, so after fixing variables the next start may show a new report.
- `npm run dev` with an incomplete `.env` ends with a report and exit code 1 instead of starting and reporting an error at the first read of `env`.
- A missing required variable in `e2e/env.ts` stops the e2e servers at start.
- Scripts (`npm run admin:create`) and tests do not call `register()`. Their variables are checked on the first read of `env`, and the error is a one-line exception from `parseEnv`.

## Enforcement

- A code guard: `register()` in `src/instrumentation.ts` at every Next.js server start.
- Tests in `npm run verify`: `packages/env/src/__tests__/env-check.test.ts` (bad variables end the process once with code 1; the `next build` phase gives no check, report or exit) and `src/__tests__/instrumentation.test.ts` (the `nodejs` runtime with a bad env and no OTel → a report on `console.error` and `process.exit(1)`).

## Sources

- [Storage provider spec](../specs/2026-11-04-uploads-storage-provider-design.md) §2, §4.2, §5 and §6; [plan](../plans/2026-11-04-uploads-storage-provider.md), Task 1; env validation in Ragen (ADR-37, `packages/env/src/parse.ts`, `apps/web/src/instrumentation.ts`) as described in the spec.
