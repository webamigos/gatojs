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
- `ctx.timezone` is `resolveTimezone(organization.timezone, appTimezone)`; for a system job the zone of the schedule that started it, else `resolveTimezone(null, appTimezone)` (ADR-76)
- `JobProcessorOptions` also gets `scheduleTimezone?: (scheduleId: string) => string | undefined`, and `ProcessableJob` gets `repeatJobKey?: string`. BullMQ sets it to the id of the job scheduler, which is the id of the schedule, so the stored data does not change
- `worker/main.ts` passes `gatoConfig.timezone` and a lookup in the effective schedules; the constant goes away

**Behaviors**

1. The organization has `America/New_York`, the app `Europe/Warsaw` -> `ctx.timezone` is `America/New_York`
2. The organization has `null`, the app `Europe/Warsaw` -> `Europe/Warsaw`
3. The organization has `null`, no app timezone -> `UTC`
4. A system job without a schedule, the app `Europe/Warsaw` -> `Europe/Warsaw`, and `findOrganization` is not called; without an app timezone -> `UTC`
5. `findOrganization` returns `null` -> the job is `skipped`, the handler does not run, as before
6. `findOrganization` rejects -> the job fails and is retried, as before
7. The zone is read for every attempt: the organization changes `Europe/Warsaw` to `Asia/Tokyo` between two jobs -> the second one gets `Asia/Tokyo`
8. Integration, real database: `findOrganization` of an organization with `Asia/Tokyo` -> `{ timezone: "Asia/Tokyo" }`; of one that never chose -> `{ timezone: null }`; of an unknown or deleted id -> `null`
9. The worker composition passes the app timezone of `gatoConfig` and the zones of the effective schedules to the processor
10. A system job with `repeatJobKey: "reports.daily"`, whose schedule has `Asia/Tokyo`, the app `Europe/Warsaw` -> `Asia/Tokyo`. A schedule that sets no zone already has the app zone in the effective schedules
11. A `repeatJobKey` that no effective schedule has (removed or disabled since) -> the app default; a system job without the key -> `scheduleTimezone` is not called
12. An organization job with a `repeatJobKey` -> the organization's zone wins
13. Integration, real Redis: a job that a reconciled schedule with `Asia/Tokyo` created reaches the handler with `ctx.timezone` `Asia/Tokyo`

**Known limit:** "Run now" in `/admin/jobs` starts a system job without a schedule id, so it gets the app default. The docs say so.

**Mutations to kill:** the constant `UTC`; the app default ignored; the organization ignored; `null` treated as an existing organization; the zone of the schedule ignored, or used for an organization job.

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

## T4. The service account has a neutral label

`src/features/users/i18n/{en,pl}.json` ships "Service (Web Amigos)" to every project. The owner decided to change it.

**Behaviors**

1. `role-superadmin` is `Service account` in English and `Konto serwisowe` in Polish, in the users table badge too
2. No message of the core or a module contains `Web Amigos`

## T5. A project without `jobs` passes its own CI

T3 skips the Redis tests when `INTEGRATION_REDIS_URL` is not set, but the shipped `ci.yml` and `mutation.yml` set it for the whole job, in every project. The Redis service comes only from the `jobs` module (region `gato:ci-integration`), so a project without `jobs` still runs those tests against nothing.

**Files:** `ci/jobs.integration-steps.yml`, `.github/workflows/ci.yml`, `.github/workflows/mutation.yml` (the region through `npm run gato -- generate`), a test in `scripts/gato/__tests__/`, `README.md`, `docs/19-jobs-module.md`, `docs/19b-jobs-module-usage.md`.

**Behaviors**

1. No workflow-level, job-level or step-level `env` of `ci.yml` and `mutation.yml` has `INTEGRATION_REDIS_URL`
2. The step "Start Redis" of `ci/jobs.integration-steps.yml` appends the line `INTEGRATION_REDIS_URL=redis://localhost:6379/15` to the file in `GITHUB_ENV` once Redis answers `PONG`, and exits 0. Tested by running the step's script in `bash` with a fake `docker` first on `PATH`
3. Redis never answers -> the step exits 1 and `GITHUB_ENV` stays empty (a fake `sleep` keeps the test fast)
4. In `ci.yml` and `mutation.yml` of this repository "Start Redis" comes before the step that runs the integration tests, in the same job
5. In `gatojs.yml` every step that runs `npm run test:integration` or `assemble-fixtures.sh` has `INTEGRATION_REDIS_URL` `redis://localhost:6379/15`, so this repository never skips the Redis tests silently
6. Docs: `README.md` says that the variable comes from the shell, not from `.env`, and shows the command; `docs/19b-jobs-module-usage.md` says that the memory runtime uses one zone for every job (`timezone`, `UTC` by default), and that a system job enqueued with `ctx.enqueue` has no schedule and gets the app default, like "Run now"

**Mutations to kill:** the write to `GITHUB_ENV` after `exit 0`; the variable written before Redis answers; the static line back in either workflow.

## Versions

`core`, `jobs`, `webhooks` (its test builds a processor, so it needs the new `jobs`), `api-keys`, and `users` if it has its own version: the next free patch after #663 and #665, with `gato state sync` and the literals in `scripts/gato/__tests__/*-release.test.ts`. Set at the end.

## For existing projects

Dates that a project computes with `ctx.timezone` move from UTC to the organization's timezone. That is the documented behavior, and the release note says it. `createJobProcessor` and `organizationExists` are internal to the module; a project that ejected `worker/main.ts` passes `findOrganization` instead of `organizationExists`.

The release note also says: a value built from "today" (an idempotency key, a daily row, a document number near the end of a period) can shift once around the deploy; a project with its own locales keeps the old service account label in its copied file.

## Gates

`npm run verify`, the whole integration suite, `npm run test:mutation:task` on the changed files, `npx tsx scripts/gato/verify-assembled.ts core jobs+webhooks`, `gato-code-review`.
