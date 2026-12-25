# Plan: a job knows the timezone of its organization

Date: 2026-12-25. Status: in progress. Depends on `fix/project-checks` (#665).

## Why

`ctx.timezone` in a job is documented as the timezone of the organization (ADR-76, `AGENTS.md`), but `worker/main.ts` passes the constant `"UTC"` to every job. A report or a deadline computed in a job is then wrong by hours, and by a day around midnight. The impersonation notice has a smaller version of the same mistake: it ignores the app default of `src/gato.config.ts`.

A second, separate problem: four integration test files of the core and `api-keys` need Redis, which a project without `jobs` does not have. They try `localhost:6390`, so `npm run test:integration` fails on the first day.

## T1. The worker reads the timezone

**Files:** `src/features/jobs/runtime/consumer.ts`, `src/features/jobs/worker/main.ts`; tests of `jobs` and `webhooks` that build a processor; `docs/19-jobs-module.md`, `docs/19b-jobs-module-usage.md`.

**Signatures**

- `JobProcessorOptions` loses `organizationExists` and `timezone`. It gets `findOrganization: (organizationId: string) => Promise<{ timezone: string | null } | null>` and `appTimezone?: string`
- `consumer.ts` exports `findOrganization(organizationId)` instead of `organizationExists`: one read by id that selects `timezone`. No second query per job
- `ctx.timezone` is `resolveTimezone(organization.timezone, appTimezone)`; for a system job `resolveTimezone(null, appTimezone)`
- `worker/main.ts` passes `gatoConfig.timezone`; the constant goes away

**Behaviors**

1. The organization has `America/New_York`, the app `Europe/Warsaw` -> `ctx.timezone` is `America/New_York`
2. The organization has `null`, the app `Europe/Warsaw` -> `Europe/Warsaw`
3. The organization has `null`, no app timezone -> `UTC`
4. A system job (no organization), the app `Europe/Warsaw` -> `Europe/Warsaw`, and `findOrganization` is not called; without an app timezone -> `UTC`
5. `findOrganization` returns `null` -> the job is `skipped`, the handler does not run, as before
6. `findOrganization` rejects -> the job fails and is retried, as before
7. The zone is read for every attempt: the organization changes `Europe/Warsaw` to `Asia/Tokyo` between two jobs -> the second one gets `Asia/Tokyo`
8. Integration, real database: `findOrganization` of an organization with `Asia/Tokyo` -> `{ timezone: "Asia/Tokyo" }`; of one that never chose -> `{ timezone: null }`; of an unknown or deleted id -> `null`
9. The worker composition passes the app timezone of `gatoConfig` to the processor

**Mutations to kill:** the constant `UTC`; the app default ignored; the organization ignored; `null` treated as an existing organization.

## T2. The impersonation notice uses the app default

**Files:** `src/features/users/subscribers.ts` and a small helper next to it. The registry loads the subscribers, and `impersonation-notice-worker-safety.test.ts` forbids `import(` in that file, so the helper imports the registry dynamically, like `impersonation-notice-enabled.ts`. No Next or React.

**Behaviors**

1. The organization has no timezone, the app `Europe/Warsaw`, the session started `2026-01-15T12:00:00Z` -> the mail shows 13:00, not 12:00
2. The organization has `America/New_York` -> 07:00, whatever the app default is
3. Neither -> 12:00

**Mutation to kill:** the app default ignored.

## T3. Integration tests without Redis

**Files (tests only):** `src/features/api-keys/__tests__/api-key-limits.integration.test.ts`, `src/shared/lib/auth/__tests__/auth-rate-limit-redis.integration.test.ts`, `src/shared/lib/auth/__tests__/email-verification-required.integration.test.ts` (only the group with the rate limiter), `src/shared/lib/rate-limit/__tests__/redis-limiter.integration.test.ts`.

They follow the rule of the `jobs` tests: `describe.skipIf(!process.env.INTEGRATION_REDIS_URL)`, and no default port. CI sets the variable, so nothing is skipped there.

**Behaviors**

1. Without `INTEGRATION_REDIS_URL` and with no Redis on the machine, the four files pass, with the Redis groups skipped
2. With it, every test runs, as before; the number of tests does not change
3. `README.md` (next to the sentence about `npm run test:integration`) and `docs/19-jobs-module.md` say that `INTEGRATION_REDIS_URL` turns on the tests that need Redis, and that they are skipped without it. `AGENTS.md` has no room for it

## Versions

`core`, `jobs`, `webhooks` (its test builds a processor, so it needs the new `jobs`), `api-keys`, and `users` if it has its own version: the next free patch after #663 and #665, with `gato state sync` and the literals in `scripts/gato/__tests__/*-release.test.ts`. Set at the end.

## For existing projects

Dates that a project computes with `ctx.timezone` move from UTC to the organization's timezone. That is the documented behavior, and the release note says it. `createJobProcessor` and `organizationExists` are internal to the module.

## Gates

`npm run verify`, the whole integration suite, `npm run test:mutation:task` on the changed files, `npx tsx scripts/gato/verify-assembled.ts core jobs+webhooks`, `gato-code-review`.
