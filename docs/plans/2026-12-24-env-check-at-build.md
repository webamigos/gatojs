# Environment check at build: plan

Source request: Patryk, issue #574: a deployment with an invalid environment variable can fail its build with the same message it would show at startup. Base: `main` at `35ee49fe`. Task mode: strict (`npm run task:mode`).

Integration branch: none.

## Decision

`gato doctor --env` against an opt-in variable read by a `prebuild` script.

- `gato doctor --env`: the CLI is a published bundle without the project's TypeScript. It would have to start `tsx` in the project to load `src/server-registry.generated.ts` (module schemas, `gato.config.ts`, mail transports), needs a `gato-cli` and a `create-gato-app` release, and every host needs a changed build command.
- A `prebuild` script: runs in the project, imports the same functions as `src/instrumentation.ts`, ships with `core` (`scripts/**` and `package.json`), needs no CLI release, and is switched on by one variable at the host.

The `prebuild` script is simpler and is what this plan implements.

## Contract

- `GATO_BUILD_ENV_CHECK`, trimmed, case-insensitive: unset, blank or `false` = off; `true` = tolerant; `strict` = strict. Anything else stops the build with `GATO_BUILD_ENV_CHECK must be true, strict or false`, without the value.
- The script reads `.env*` files like `next build` (`loadEnvConfig` of the installed Next.js), then the process environment wins.
- The built server always runs with `NODE_ENV=production`, so the check uses `NODE_ENV=production` whatever the build has, and ignores `NEXT_PHASE`.
- **Strict**: exactly the startup check: `verifyEnvOnStartup`, then `verifyAuthOnStartup`.
- **Tolerant**: problems are split. A problem is _missing_ when a rule says it comes from an unset variable (issue `params.missing`, a list of names; an empty list means "not missing"), or, without that mark, when the variable the problem names is unset or blank. Everything else is _invalid_.
  - nothing missing: the startup check, unchanged;
  - otherwise missing problems are one warning;
  - any invalid problem: the startup report with only the invalid problems, exit 1;
  - missing only: the auth settings are still checked with what is known. An unset mail provider is unknown, not `console`.
- No message contains the value of a variable that a person typed freely. Two shared messages did, and change at startup too, so both paths stay the same.

## Not in this plan

Version bumps (no check requires one), publishing, `Dockerfile` build arguments.

## T1. Check the environment before `next build`

**Branch:** `feat/env-check-at-build` · Depends on: none · Status: done

Versions: none.

Seams:

- `packages/env/src/check-build-env.ts`, exported from `@gatojs/env`:
  - `interface BuildEnvFindings { invalid: EnvIssue[]; missing: EnvIssue[] }`
  - `checkBuildEnv(source: EnvSource, moduleSchemas: readonly z.ZodType[], options?: EnvCheckOptions): BuildEnvFindings`
  - `formatMissingEnvReport(issues: readonly EnvIssue[]): string`
- `packages/env/src/core-env-schema.ts`, exported: `authEnvSchema`, `type AuthEnv` (`TARGET_ENV` resolved, `MAIL_PROVIDER`, `AUTH_PUBLIC_SIGNUP`, `MULTI_ORG`; no required variable).
- `packages/env/src/rules.ts`, `external-service.ts`, `mail.ts`, `src/features/storage/env.ts`: `params: { missing: [...] }` on problems that name a set variable but come from an unset one, and `missing: []` on the duplicate transport problem.
- `src/features/storage/services/storage-env.ts`: `StorageEnvIssue` gets `missing?: readonly string[]`.
- `src/shared/lib/auth/auth-startup-checks.ts`: `interface AuthStartupCheckInput` (today's inline input of `verifyAuthOnStartup`), `verifyAuthAtBuild(input: AuthStartupCheckInput): void`.
- `src/shared/lib/env-check/startup-check-input.ts`: `startupCheckInput(source: EnvSource, io: StartupIo): AuthStartupCheckInput`, the one place that reads the registry; `src/instrumentation.ts` uses it.
- `src/shared/lib/env-check/build-check-mode.ts`: `type BuildCheckMode = "off" | "tolerant" | "strict"`, `buildCheckMode(value: string | undefined): BuildCheckMode | null` (`null` = unknown value).
- `src/shared/lib/env-check/verify-at-build.ts`: `verifyAtBuild(input: AuthStartupCheckInput, mode: "tolerant" | "strict"): void`.
- `scripts/check-build-env.ts` (entry), `package.json`: `"prebuild": "tsx scripts/check-build-env.ts"`, a commented line in `.env.example`.

### Behaviors

`checkBuildEnv` (`@gatojs/env`), with a complete valid core environment as the base:

1. The valid base -> `{ invalid: [], missing: [] }`.
2. `DATABASE_URL` unset -> `missing: [{ name: "DATABASE_URL", message: "Invalid input: expected string, received undefined" }]`, `invalid: []`. `DATABASE_URL: ""` and `BETTER_AUTH_SECRET: "   "` -> missing, not invalid.
3. `APP_URL: "not a url"` and `DATABASE_URL` unset -> `invalid` has only `APP_URL` with `Invalid URL`, `missing` only `DATABASE_URL`.
4. `BETTER_AUTH_SECRET` with the `.env.example` value, `TARGET_ENV: "production"`, `DATABASE_URL` unset -> `invalid: [{ name: "BETTER_AUTH_SECRET", message: "must not be the .env.example value in staging or production" }]`. An unset required variable must not hide this. `checkEnv` reports both too. With `TARGET_ENV: "local"` it is not reported.
5. `SMTP_USER` set, `SMTP_PASS` unset -> missing (named `SMTP_USER`, message `SMTP authentication is half-configured: SMTP_USER, SMTP_PASS must all be set or all be omitted (missing: SMTP_PASS)`). The same for a social provider with only `AUTH_GOOGLE_CLIENT_ID` and `socialProviderIds: ["google"]`.
6. An `externalServiceEnvSchema("BILLING")` with only `BILLING_SERVICE_PREVIOUS_SECRET` set (valid format) -> missing, message `needs BILLING_SERVICE_SECRET`.
7. No mail provider with `TARGET_ENV: "production"` -> missing `MAIL_PROVIDER`.
8. Two enabled transports with the same id, `MAIL_PROVIDER` unset -> invalid (a code problem, not an unset variable).
9. `SMTP_URL` and `SMTP_HOST` both set -> invalid.
10. A module schema problem with `params: { missing: ["X"] }` on a set variable -> missing; with `params: { missing: [] }` on an unset variable -> invalid. The same problem from two schemas is listed once.
11. `formatMissingEnvReport([{ name: "A", message: "m" }])` -> `"Environment variables not set during the build (1), checked again at startup:\n- A: m"`; two issues -> `(2)` and two lines.

Mail (`@gatojs/env`):

12. Dropped in the code review: `verifyAuthAtBuild` needs only an explicit `MAIL_PROVIDER`, so provider detection is not exported.
13. `MAIL_PROVIDER: "sess"`, `[SES]` -> `unknown mail provider; known: smtp, console, ses (did you mean "ses"?)`. The typed value is not in the message. Existing tests that hold the old text change to this one.

Storage:

14. `STORAGE_LOCAL_PATH` outside the Railway volume -> `must be inside the Railway volume (RAILWAY_VOLUME_MOUNT_PATH)`, without the path. Existing tests change.
15. On Railway with no volume the problem carries `missing: ["RAILWAY_VOLUME_MOUNT_PATH"]`; through `envSchema` and `checkBuildEnv` with `STORAGE_PROVIDER: "local"` set it is missing.

Auth (`verifyAuthAtBuild`; a fake `io`):

16. `TARGET_ENV: "production"`, `emailVerification: "required"`, `MAIL_PROVIDER: "console"`, `DATABASE_URL` unset -> `io.error` with `auth.emailVerification is "required" but MAIL_PROVIDER is console: verification mail would never arrive`, `io.exit(1)` once.
17. The same without `MAIL_PROVIDER` -> no error, no exit. With `MAIL_PROVIDER: "smtp"` and no host -> no error, no exit, no throw.
18. `twoFactorEnabled: true` and `authPluginIds: ["two-factor"]` -> the existing error, exit 1, also with an otherwise empty environment.
19. `AUTH_PUBLIC_SIGNUP: "true"`, `MULTI_ORG: "true"`, verification off, `staging` -> the existing warning, no exit.
20. An unparsable auth variable (`MULTI_ORG: "maybe"`) -> nothing printed, no exit (the env report owns it).

`buildCheckMode`:

21. `undefined`, `""`, `"  "`, `"false"`, `" FALSE "` -> `"off"`; `"true"`, `" True "` -> `"tolerant"`; `"strict"`, `"STRICT"` -> `"strict"`; `"yes"`, `"1"`, `"strictly"` -> `null`.

`verifyAtBuild` (real rules, fake `io`, registry-independent input built in the test):

22. Valid, either mode -> no error, warning or exit; a complete `staging` environment without a mail provider -> only the startup warning `no mail provider configured for staging: mail is only logged`, no exit.
23. Invalid, both modes: `io.error` once with `Invalid environment variables (1):\n- APP_URL: Invalid URL`, `io.exit(1)` once. `verifyEnvOnStartup` with the same source prints the identical string.
24. Missing, tolerant -> `io.warn` once with the missing report, no error, no exit. Missing, strict -> `io.error` with the startup report, `io.exit(1)`.
25. Invalid and missing, tolerant -> the error lists only the invalid one, the warning lists the missing one, exit 1 once, and the auth check does not run.
26. Missing only, tolerant, with the auth problem of behavior 16 -> warning, the auth error, exit 1.
27. `NODE_ENV: "development"` or unset, no `TARGET_ENV`, the example `BETTER_AUTH_SECRET` -> still an error: production rules apply. `NEXT_PHASE: "phase-production-build"` does not switch the check off in either mode.
28. A module schema that throws `new TypeError("canary-value")` -> `io.error` with `The build environment check failed: a rule threw TypeError`, exit 1, and `canary-value` nowhere. A thrown value that is not an `Error` -> `The build environment check failed: a rule threw a value that is not an Error`.

The script (spawned with `tsx`, `cwd` in an empty temporary directory, `--tsconfig` of the repository, an explicit environment; it must pass with any set of installed modules and must not depend on a local `.env`):

29. Not opted in with an invalid `APP_URL` -> exit 0, stdout and stderr empty.
30. `true` and a valid environment -> exit 0. `true` and an invalid `APP_URL` -> exit 1 with `- APP_URL: Invalid URL`. `true` without `DATABASE_URL` -> exit 0 with `- DATABASE_URL:` in stderr. `strict` without `DATABASE_URL` -> exit 1.
31. `GATO_BUILD_ENV_CHECK=canary-value` -> exit 1 with `GATO_BUILD_ENV_CHECK must be true, strict or false`, no `canary-value`.
32. A `.env` in the directory with `GATO_BUILD_ENV_CHECK=true` and an invalid `APP_URL` -> exit 1; the process environment wins over the file.
33. Every variable of a full environment set to an invalid value that contains `canary` (and `MAIL_PROVIDER=canary-value`) -> exit 1, `canary` nowhere in stdout or stderr.
34. `package.json`: `scripts.prebuild` is `tsx scripts/check-build-env.ts` and `scripts.build` is still `next build`.

Added after the test review:

35. A module schema problem with an empty path and the message `pathless` -> `checkBuildEnv` gives `invalid: [{ name: "(env)", message: "pathless" }]`, `missing: []`.
36. The module registry throws `new Error("canary-value")` while it loads, `GATO_BUILD_ENV_CHECK=true` -> stderr has `The build environment check could not run: Error`, no `canary-value` anywhere, exit 1.
37. An unreadable `.env` (a symlink to itself): not opted in -> stdout and stderr empty, exit 0 (`next build` reports the file itself). With `GATO_BUILD_ENV_CHECK=true` in the process environment and a valid environment -> stderr has `Failed to load env from .env`, exit 0.
38. Dropped in the code review with behavior 12: `authEnvSchema` has no `SMTP_*` field.
39. Behavior 33 with `STORAGE_PROVIDER=s3` and canary values in the `S3_*` variables, and with `MAIL_PROVIDER=ses` and canary values in the `SES_*` and `AWS_*` variables -> `canary` nowhere.

Added after the code review:

40. No `MAIL_PROVIDER`, `SMTP_URL` or `SMTP_HOST`, `RESEND_API_KEY` set. `mail-resend` not installed -> `checkBuildEnv` lists `RESEND_API_KEY` with `RESEND_API_KEY is read by module "mail-resend", which is not installed; run npm run gato -- add mail-resend` in `missing`, `invalid: []`; the transport's module disabled -> the same for `RESEND_API_KEY is read by module "mail-resend", which is disabled`. The host can hide `SMTP_URL` during the build, and with it the server starts.
41. The registry throws an error whose message is `first\n    at canary-value` while it loads -> `canary-value` nowhere, a real stack frame (`   at`) still printed, exit 1.
42. Behavior 36 also prints the line `The error text is hidden because it can contain a value. Set GATO_BUILD_ENV_CHECK=false to see it from the build itself.`

Mutations to kill: dropping `params.missing` at either place -> 40; matching frames in the whole stack -> 41.

`src/instrumentation.ts`: existing tests stay green (the messages of behavior 13 aside).

### Mutations to kill

- `missing` treated as invalid, or invalid as missing -> 2, 3, 24, 25.
- Dropping `params.missing` in `allOrNone` -> 5; ignoring an empty `missing` list -> 8, 10.
- The example secret rule running only on a complete environment -> 4.
- Implicit `console` treated as explicit in `verifyAuthAtBuild` -> 17.
- `strict` falling back to tolerant, or the reverse -> 24.
- Keeping the build's `NODE_ENV` or `NEXT_PHASE` -> 27.
- An unknown option value treated as off -> 21, 31.
- The typed value back in a message -> 13, 14, 33.
- The mode ignored when off -> 29.

Gates: `npm run verify`; the `gato-code-review` skill. `npm run test:integration` does not apply: no data code.
