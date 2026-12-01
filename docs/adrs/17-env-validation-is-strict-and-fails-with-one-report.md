# ADR-17: Environment validation is strict: a secret of at least 32 characters, flags only `true` or `false`

**Status:** Partly superseded by [ADR-64](64-production-mail-needs-a-configured-provider-or-explicit-console.md): in production `RESEND_API_KEY` is no longer required; a configured mail provider or an explicit `MAIL_PROVIDER=console` is. The rest of this decision stands.
**Date:** 2026-10-26 (minimum secret length), 2026-10-27 (flags, `APP_URL`, a secret of spaces)
**Decided by:** the plan 1 executor (ruling R18, the secret); fixes from the plan 1 test audit (findings P1-P3), shipped in commit `494224e`

## Context

The plan 1 test audit found three values the schema accepted without an error:

- `MULTI_ORG=TRUE` (or `1`, or `yes`) silently gave `false`, so a typo in the Railway variables turned multi-organization mode off with no message;
- `APP_URL=localhost:3000` passed validation and the links in emails were broken;
- a secret of 32 spaces passed validation.

Also, better-auth expects a secret of at least 32 characters (R18).

## Decision

`coreEnvSchema` (now in `packages/env/src/core-env-schema.ts`, helpers in `fragments.ts`):

- the flags `AUTH_PUBLIC_SIGNUP`, `MULTI_ORG` and `ADMIN_IMPERSONATION` accept only `true` or `false` (case and surrounding spaces ignored), a missing or empty value gives `false`, and any other value is an error;
- `BETTER_AUTH_SECRET` must have at least 32 characters after ignoring surrounding spaces, and the value itself is not trimmed;
- `APP_URL` must be a full `http` or `https` address;
- with `NODE_ENV=production` the secret must not be the `.env.example` value.

Problems go into one message, `Invalid environment variables: …`. The schema runs on the first read of `env`, not on import, so a mere import does not break `next build` or tests without a full environment. The Next.js server also checks the same schema at process start ([ADR-48](48-env-is-validated-at-process-start-and-a-bad-configuration-stops-the-process.md)).

## Amendment (`TARGET_ENV`, 2026-12-01)

Recorded in [ADR-78](78-target-env-names-where-the-app-runs-and-node-env-only-says-how-it-was-built.md). The example-secret rule keys on `TARGET_ENV` (`packages/env/src/target-env.ts`: `local`, `test`, `e2e`, `ci`, `staging`, `production`; unset derives from `NODE_ENV`, so `NODE_ENV=production` alone still gives `production`) instead of `NODE_ENV`: the `.env.example` `BETTER_AUTH_SECRET` is refused when
`TARGET_ENV` is `staging` or `production`, and allowed in `local`, `test`, `e2e` and `ci`.

## Rejected alternatives

- The earlier lenient validation: any flag value other than `true` gave `false`, and `APP_URL` could be any non-empty string (the state before `494224e`).

## Consequences

- `npm run build` does not check variables. The Next.js server stops at start with a report of all problems ([ADR-48](48-env-is-validated-at-process-start-and-a-bad-configuration-stops-the-process.md)), and `npm run admin:create` reports an error on the first read of `env`.
- Schemas from feature `env.ts` files (`moduleEnvSchemas` from the registry) are merged with the core schema.

## Enforcement

A code guard: `verifyEnvOnStartup` at server start ([ADR-48](48-env-is-validated-at-process-start-and-a-bad-configuration-stops-the-process.md)) and `parseEnv` on the first read of `env`. Tests: `packages/env/src/__tests__/core-env-schema.test.ts`, `env-check.test.ts` and `fragments.test.ts` (flags, secret, address, production), and `src/__tests__/architecture/env-example-passes-validation.test.ts` (`.env.example` passes the schema).

## Sources

- Commit `494224e`; ruling R18 in the [plan 1 handoff](../notes/2026-10-26-plan-1-handoff.md); the plan 1 test audit ([notes](../notes/2026-10-27-plan-1-adversarial-audit.md)).
