# Bugs found by the docs audit

Requested by the owner on 2026-12-25: fix the product bugs that the audit of the GatoJS docs found. No spec; this plan records the request. Mode: strict. Status: done.

One branch (`fix/project-checks`), one pull request, three tasks in the order T1, T2, T3. Integration branch: none. Versions are bumped once, at the end (see "Versions"). No new `allowed` entry in any mutation gate. No change in `AGENTS.md` (its byte budget is full), `docs/specs`, `docs/adrs`, `docs/notes` or older plans.

"B2" means number 2 of part B of the audit, "A2" number 2 of part A. The file and line numbers are from v0.137.0.

## What the check of the findings showed

Every finding was checked in the code. "Run" means it was also reproduced.

| Finding                                               | Result                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B2 invalid `legal.config.ts` drops the terms checkbox | Confirmed (run). The build does not catch it: no page is prerendered, so `/terms` answers 500 only at runtime                                                                                                                                                                           |
| B4 job test helper retries `DomainError`              | Confirmed. `testing-service-call-error.test.ts` even pins 3 attempts. `JobPayloadMismatchError` differs too                                                                                                                                                                             |
| B4 `impersonatedBy` missing                           | Confirmed: the audit row of `job.retried` and `job.triggered` loses the impersonator                                                                                                                                                                                                    |
| B5 undeclared code                                    | Confirmed. The effect is small: an extra error log line and a raw code in a development-only tab                                                                                                                                                                                        |
| B6 `doctor --jobs` and `.env`                         | Confirmed                                                                                                                                                                                                                                                                               |
| B7 handle with a required prop                        | Confirmed (run), but narrower: only when the props are an `interface`. A `type` literal passes                                                                                                                                                                                          |
| B8 project email template                             | Confirmed                                                                                                                                                                                                                                                                               |
| B9 `LocalizedMessages`                                | Confirmed (run), and wider: every text map keyed by `Locale` fails the test typecheck in a project with a language other than `pl` and `en`                                                                                                                                             |
| B10 module named `billing`                            | Confirmed: `@ts-expect-error` becomes unused                                                                                                                                                                                                                                            |
| B13 full HTML report overwritten                      | Confirmed. One line, so it is in T3                                                                                                                                                                                                                                                     |
| B14, B15                                              | Confirmed (B14 run)                                                                                                                                                                                                                                                                     |
| B16, A3 `DEFAULT_KIT_REPO`                            | **Wrong.** `migrate/state.ts` compares old state files with this address and replaces it with the new one. Changing it breaks the migration of old projects. It stays                                                                                                                   |
| B16 the other two names, A5                           | Confirmed; the old step names of `gatojs.yml` say "kit", not "wa"                                                                                                                                                                                                                       |
| B17 Polish error text                                 | Confirmed                                                                                                                                                                                                                                                                               |
| B18                                                   | Confirmed: the `npx gato` plan listed this text, and it was missed                                                                                                                                                                                                                      |
| B19                                                   | Confirmed, and worse: `removeUserCommand` refuses in the same case, so no way in the product removes such a user                                                                                                                                                                        |
| B20                                                   | Confirmed                                                                                                                                                                                                                                                                               |
| A1, A2                                                | Confirmed                                                                                                                                                                                                                                                                               |
| A4                                                    | Overstated. `doctor/agents.ts`, `commands/update.ts` and `generate/nav-icons.ts` keep `npm run gato --` on purpose: people follow them before `npm install` (plan `2026-12-24-npx-gato.md`, N2, behavior 14). Only `packages/env` (B18) and the word "kit" in `update/plan.ts` are left |
| A6                                                    | Confirmed: `gato create` writes `.env` with a generated `API_KEY_PEPPER`                                                                                                                                                                                                                |
| A7 production mail rule                               | Overstated (run): the app still refuses to start, because another rule reports the missing module. Only the advice in the first rule is misleading                                                                                                                                      |

## Existing projects

No migration step and no new `gatoFormat`. `gato update` replaces GatoJS files, and it merges `package.json` in three ways, so the two scripts removed in T3 also leave existing projects. The seed file `legal.config.ts` does not change: T1 works with the file a project already has. Two results that a project can notice, for the release note:

- a project whose `legal.config.ts` is invalid now fails `npm test`; with `signupTermsAcceptance` on, sign-up is refused until the file is fixed;
- a project test that expects three attempts after a `DomainError` in `createMemoryJobRuntime` now sees one, as in the worker.

## T1. Behaviour

Depends on: none. Status: done.

### T1a. An invalid legal config keeps the terms acceptance (B2)

**Design.** Two small changes, both inside the module:

1. The fail-closed config keeps the wish of the file. `signupTermsAcceptance` present and not `false` means "asked", also when its own value is invalid. The form then shows the required checkbox, and the server refuses a sign-up without it.
2. While the config is invalid and terms are asked for, the sign-up handler throws. The core already undoes such a sign-up and answers `SIGNUP_HANDLER_FAILED`. T1e refuses it earlier; the handler stays as a second barrier.

**Which version is recorded: none.** The terms page answers 500 at that moment, so nobody can read what they accept, and `termsVersion` itself can be the invalid field. A row with a guessed version would be false evidence. The field still needs a number, so it uses the default `1`, which never reaches the database.

A new test that reads the real `legal.config.ts` of the project makes `npm run verify` fail before such a config is deployed.

**Files:** `src/features/legal/legal-config.ts`, `src/features/legal/signup.server.ts`, `docs/18-legal-module.md` (the list under "An invalid config **fails closed**"). New tests: `__tests__/project-config.test.ts`, `__tests__/signup-handler.test.ts`, `__tests__/signup-terms-invalid-config.integration.test.ts`.

**Signatures:** unchanged. `resolveLegalConfig(input: unknown): { config: ResolvedLegalConfig; error: LegalConfigError | null }`, `signupHandler: SignupHandler`.

**Behaviors**

`resolveLegalConfig`, with `BAD = { cookieCategories: [], consentVersion: 1, consentMaxAgeDays: 0 }`:

1. `{ ...BAD, signupTermsAcceptance: true, termsVersion: 3 }` -> `config` is `{ cookieCategories: [], consentVersion: 1, termsVersion: 1, consentCookieName: "cookie_consent", consentMaxAgeDays: 180, signupTermsAcceptance: true }`, `error.message` is `Invalid src/features/legal/legal.config.ts: consentMaxAgeDays: consentMaxAgeDays must be an integer from 1 to 395`
2. `BAD`, or `BAD` with `signupTermsAcceptance: false` or `undefined` -> `config.signupTermsAcceptance` is `false`
3. An otherwise valid config with `signupTermsAcceptance: "yes"`, `1` or `null` -> `error` is a `LegalConfigError`, `config.signupTermsAcceptance` is `true`
4. `null`, `"text"`, `[]` -> `error` is set, `config.signupTermsAcceptance` is `false`
5. A valid config behaves as before: absent -> `false`, `true` -> `true`, `error: null`

`signupFields`:

6. The config of 1 -> one field: `id: "legal.terms"`, `required: true`, `consent: { href: "/terms", version: 1 }`; `BAD` -> `[]`

`signupHandler`:

7. The config of 1, `values: { "legal.terms": 1 }` -> rejects with the `LegalConfigError` of 1; `prisma.legalTermsAcceptance.upsert` is not called. The same with `values: {}`
8. `BAD` without the wish, `values: {}` -> resolves, no `upsert`
9. A valid config with `termsVersion: 3`, `values: { "legal.terms": 3 }` -> one `upsert` with `version: 3`

Integration, the config of 1 and public sign-up on:

10. `POST /sign-up/email` with `signupFields: { "legal.terms": 1 }` -> 400, code `SIGNUP_HANDLER_FAILED`; 0 rows in `user`, 0 in `legal_terms_acceptances`
11. The same without `signupFields` -> 400, code `SIGNUP_FIELD_INVALID`; 0 rows in both
12. `BAD` without the wish -> 200, one user, 0 acceptances

Project file:

13. `legalSettings.error` of the real `legal.config.ts` -> `null`

**Existing tests that change:** `signup-terms-config.test.ts` ("rejects %j as not a boolean" expects `false`, now `true`) and the `test.prop` in `legal-config.test.ts` (compare the fail-closed config without `signupTermsAcceptance`). Sign-ups made by invitation run the same handler and are refused too. Users created by an administrator are not affected.

**Mutations to kill:** the wish is dropped; the wish is always on; an invalid value of the field counts as `false`; the handler does not throw; the handler throws for every invalid config; the handler checks only whether the field is on and refuses with a valid config; `termsVersion` of an invalid config is used.

### T1b. Jobs: one rule for final errors, the impersonator, the missing code (B4, B5)

**Files:** new `src/shared/lib/jobs/final-error.ts`; `src/shared/lib/jobs/testing.ts` (its `stopsRetrying` goes away); `src/features/jobs/runtime/consumer.ts` (`toProcessorError`); `src/features/jobs/services/commands/job-attempt.ts`; `src/features/jobs/contracts/error-codes.ts`; `src/features/jobs/i18n/{en,pl}.json`.

**Signatures**

- `isFinalJobError(error: unknown): boolean` in `final-error.ts`, imported by its path. `index.ts` does not export it: it is not public
- `auditJobAttempt(context, attempt)` keeps its signature and takes the actor from `auditActor(context)`

**Behaviors**

1. `isFinalJobError` -> `true`: `new DomainError("report is locked")`, a `ServiceRequestError`, a `JobPayloadMismatchError`, a `JobFailure` and a `ServiceCallError` with `retryable: false`
2. -> `false`: a `JobFailure` and a `ServiceCallError` with `retryable: true`, `new Error("boom")`, `Object.assign(new Error("boom"), { retryable: false })`, `"text"`, `null`, `undefined`
3. `createMemoryJobRuntime`, a handler that throws `new DomainError("report is locked")`, default attempts -> one call, `{ status: "failed", attempts: 1 }`, `error` is that same object
4. The same with `new Error("boom")` -> three calls, `attempts: 3`
5. `toProcessorError`: each error of 1 -> an `UnrecoverableError` with the same message; each value of 2 -> the same value
6. `retryJobCommand` and `runNowCommand` with `impersonatedBy: "root-1"` in the context -> the audit event has `actorUserId: "admin-1"`, `impersonatedBy: "root-1"`, `organizationId: "org-1"`, `channel: "WEB"`; with `null` -> `impersonatedBy: null`. The same for a refused attempt
7. `JOBS_ERROR_CODES` contains `jobs.devtools-overview-failed`. Messages:

| Key                                    | en                            | pl                                   |
| -------------------------------------- | ----------------------------- | ------------------------------------ |
| `jobs.errors.devtools-overview-failed` | Could not read the job queues | Nie udało się odczytać kolejek zadań |

8. `devtoolsJobsOverview` with a failing query -> `code: "jobs.devtools-overview-failed"`, `error` is the text of the request's language, and no log line `Missing error message for code …`

**Existing tests that change:** `src/shared/lib/jobs/__tests__/testing-service-call-error.test.ts` (the `DomainError` row of "uses all three attempts"), the exact audit events in `retry-job-command.test.ts` and `run-now-command.test.ts`, the table in `src/features/jobs/i18n/__tests__/error-messages.test.ts`. `src/shared/lib/jobs/` is critical in the mutation gate. The two `allowed` entries for `testing.ts` match by their code, which does not change.

**Mutations to kill:** each of the five error classes removed; `!error.retryable` inverted or dropped; a check by the `retryable` property alone; `impersonatedBy` dropped or replaced by `userId`.

### T1c. `doctor --jobs` reads all three variables from `.env` (B6)

**Files:** `packages/gato-cli/src/commands/doctor.ts`, `.gato/bin/gato.mjs` (built). Test: `commands/__tests__/doctor-jobs.test.ts`.

**Seam:** `doctorJobs` keeps its signature. One local helper reads a variable from the process, then from `.env`; `REDIS_URL`, `REDIS_PASSWORD` and `JOBS_PREFIX` use it.

**Behaviors** (jobs installed, slug `my-shop`, the probe is a spy)

1. `.env` is `REDIS_URL=redis://h:6379\nREDIS_PASSWORD=from-dotenv\nJOBS_PREFIX=custom\n`, empty process -> the probe gets `redisUrl: "redis://h:6379"`, `password: "from-dotenv"`, `prefix: "custom"`
2. The same `.env`, the process has `REDIS_PASSWORD=from-process` and `JOBS_PREFIX=proc` -> `password: "from-process"`, `prefix: "proc"`
3. `REDIS_PASSWORD=` and `JOBS_PREFIX=` in `.env` -> no `password` key, `prefix: "my-shop"`
4. No heartbeats with 1 -> `jobs: no worker is running (no heartbeat under custom:workers:*): jobs are queued but nothing processes them`
5. An unreachable Redis with 1 -> no printed line contains `from-dotenv`

**Mutations to kill:** `.env` ignored for one variable; `.env` wins over the process; a blank value is passed on.

### T1e. A sign-up that cannot finish is refused before anything is written

**Why.** While the legal config is invalid and terms are asked for, every sign-up creates a user and undoes it. The refusal can come first.

**Files:** `src/shared/lib/modules/signup-fields.ts`, `src/shared/lib/auth/signup-field-validation.ts`, `src/features/legal/signup.ts`, `signup.server.ts`, `legal-config.ts` or a small error file, `docs/18-legal-module.md`.

**Signatures:** `SignupFieldDefinition` gets `unavailable?: true`: no sign-up can finish while such a field is declared. `validatedSignupFields` throws `signupHandlerFailedError()` when the values are valid and a declared field is unavailable.

**Behaviors**

1. `validatedSignupFields`: a valid value for a field with `unavailable: true` -> APIError 400, code `SIGNUP_HANDLER_FAILED`; also when the field is optional and has no value
2. The same field with a missing required value -> `SIGNUP_FIELD_INVALID`, as before
3. Without `unavailable` -> the values, as before
4. `signupFields` of legal: invalid config that asks for terms -> the field has `unavailable: true`; valid config -> the field has no key `unavailable`
5. Integration, invalid config that asks for terms, box ticked: `POST /sign-up/email` with a new address and with a registered address -> the same status 400 and the same body, code `SIGNUP_HANDLER_FAILED`; no user is created (also for a moment: no mail is sent), user count unchanged
6. Integration: `POST /sign-in/social` with `requestSignUp: true`, box ticked, the same config -> 400 `SIGNUP_HANDLER_FAILED`, no redirect URL
7. Handler: unchanged with a valid config. It stores the version the person accepted, also when `termsVersion` rose while a social sign-up was at the provider (`signup-terms.integration.test.ts`). The placeholder version 1 cannot arrive this way, because 6 refuses the start
8. The handler still refuses with the `LegalConfigError` when the config is invalid (second barrier)

**Mutations to kill:** the unavailable check left out; checked before the values.

### T1f. `doctor --jobs` uses the password of `.env` only with the address of `.env`

**File:** `packages/gato-cli/src/commands/doctor.ts`

A password from `.env` is used only when the address in use is the one in `.env`; no address in `.env` means no `.env` password.

**Behaviors** (what the probe receives)

1. `.env` has `REDIS_URL` and `REDIS_PASSWORD`, the environment has neither -> the password of `.env`
2. The environment has another `REDIS_URL`, only `.env` has a password -> no password
3. The environment has the same `REDIS_URL` as `.env` -> the password of `.env`
4. The environment has `REDIS_PASSWORD` -> that password, with either address

**Mutations to kill:** the address comparison left out or reversed.

## T2. A correct extension passes the project's own checks

Depends on: T1 (the same pull request; no shared files). Status: done.

### T2a. Handles with required props (B7)

**Files:** `src/shared/lib/modules/component-overrides.ts` (line 92) and `overridable.tsx` (line 80): the cast goes through `unknown`, as the `wrap` branch already does. Checked in a copy: both errors disappear, with no new one.

**Behaviors.** New test `src/shared/lib/modules/__tests__/component-override-required-props.test.tsx`. It adds `"users.required-props-probe": ProbeProps` to `ComponentHandleMap`, with `interface ProbeProps { total: number }`:

1. `npm run typecheck` passes. Before the fix it reports TS2352 in both files
2. `overridable("users.required-props-probe", Base)` rendered with `total={7}` and no override -> `Base 7`
3. With a `replace` override -> `Replaced 7`; with a `wrap` override -> `Wrapped Base 7`
4. Rendered without `total` -> a type error (`@ts-expect-error`)

**Mutations to kill:** props not passed to the base; props not passed to the override. The casts have no mutant; the typecheck guards them.

### T2b. Project email templates (B8)

**Files:** `src/__tests__/architecture/email-message-keys-exist.test.ts`, `scripts/lib/architecture/email-message-keys.ts`.
Second place with the same exact list: `src/__tests__/architecture/mail-api-docs.test.ts` (the Email templates table of `EXTENSION_POINTS.md`); it also compares core templates only.

**Signatures** (in `email-message-keys.ts`)

- `interface EmailSource { path: string; source: string }`
- `emailTemplates(files: EmailSource[]): { templates: (EmailSource & { id: string })[]; withoutId: string[] }`. A file without `defineEmail(` is not a template and is left out of both lists

The repository test keeps the exact list for the core only: the templates in `src/shared/lib/mail/emails` and in the features `auth`, `organizations` and `users`. The message check still covers every template, also those of the project.

**Behaviors**

1. `defineEmail({ id: "billing.reminder", … })` -> `templates[0].id` is `"billing.reminder"`, `withoutId: []`
2. `defineEmail({ id: REMINDER_ID })` in `src/features/billing/emails/reminder.tsx` -> `templates: []`, `withoutId: ["src/features/billing/emails/reminder.tsx"]`
3. A shared layout component without `defineEmail(` -> `{ templates: [], withoutId: [] }`
4. The core list is exactly `auth.email-verification`, `auth.magic-link`, `auth.password-reset`, `auth.two-factor-changed`, `organizations.invitation`, `users.impersonation-notice`, `users.welcome`, `users.welcome-sign-in`; `withoutId` of the repository is `[]`
5. A project template with a missing key still fails: `src/features/billing/emails/reminder.tsx: missing en message billing.emails.reminder.subject`

**Mutations to kill:** a template without a literal id is skipped in silence; project templates are left out of the message check.

### T2c. Text maps per language (B9)

**Why.** The test typecheck replaces the project's languages with `pl` and `en`. A type keyed by `Locale` then asks an English-only project for `pl`, and refuses `de` in a German one. The generated `MessageLocale` is not replaced: it holds the project's languages plus `pl` and `en`, and it still refuses a typing error.

**Files:** new `src/i18n/per-locale.ts`; `src/shared/lib/mail/define-email.ts`; `src/shared/lib/modules/gato-config-app.ts` (`description`); `gato-config.ts` (mail branding `footer`, twice, and the role `label`); `email-branding.ts` (`footer`); `src/i18n/message-overrides.ts` (`MessageOverrides`).

**Signatures**

- `export type PerLocale<T> = Partial<Record<MessageLocale, T>>` (a type-only import, so the worker is not affected)
- `EmailMessages<M> = PerLocale<M> & { en: M }`; `LocalizedMessages<M> = EmailMessages<M>`

`LocalizedMessages` stops asking for every language. `pickMessages` already falls back to `en`, and translated mail should use `t`. T2f changes the runtime checks, and T2h replaces the types of this section.

**Behaviors**

1. `const m: LocalizedMessages<{ s: string }> = { en: { s: "a" } }` compiles; `{ pl: { s: "a" } }` without `en` does not; `{ en: …, "not-a-locale": … }` does not
2. `defineGatoConfig({ app: { description: { en: "A" } } })` and `{ en: "A", pl: "B" }` compile; `{ "not-a-locale": "x" }` does not. The same for the mail `footer`, a role `label` and `defineMessageOverrides`
3. In a project created with `--locales de,en`: `description: { de: "x" }`, a role label in `de`, a template with `messages: { en, de }` and `defineMessageOverrides({ de: {} })` pass both typechecks
4. `pickMessages({ en: "a" }, "pl")` -> `"a"`

The present type tests use `de` as the unknown language (`message-overrides.types.test.ts`, `gato-config-app-security-wiring.test.ts`). In a German project that would become an unused `@ts-expect-error`, so they change to `not-a-locale`, which no project can have.

**Mutations to kill:** none at runtime except the fallback in `pickMessages`. The type tests are the guard.

### T2f. The runtime checks accept the languages of the project (B9, second half)

**Why.** Vitest replaces `@/i18n/locales.generated` with `pl` and `en`. Four runtime checks then refuse a German text in the real `src/gato.config.ts` or `src/gato.messages.ts`, and `npm test` of a correct German project fails.

**Files:** new `src/i18n/project-locales.ts`; `src/shared/lib/auth/role-config.ts`, `src/shared/lib/modules/gato-config.ts` (mail footer), `gato-config-app.ts` (description), `src/i18n/message-overrides.ts`.

**Signatures** (in `project-locales.ts`): `isProjectLocale(code: string): boolean`. It is true for a language of `@/i18n/locales.generated` and for a language of the generated file itself, read by the relative path `./locales.generated`, which neither Vitest nor `tsconfig.test.json` replaces. In a build both are the same list, so nothing changes there.

**Behaviors**

1. The generated file has `de`, the test list has `pl` and `en`: `isProjectLocale` of `de`, `pl`, `en` -> `true`; of `not-a-locale`, `""`, `DE` -> `false`
2. The same lists: `app.description: { de: "x" }`, the mail `footer`, a role `label` in `de` and `defineMessageOverrides({ de: {} })` are accepted
3. `not-a-locale` in each of the four places is refused with the present text, such as `app.description.not-a-locale: unknown locale: not-a-locale` and `organizationRoles.accountant.label.not-a-locale: not-a-locale is not a project locale`
4. Tests that use `de` as the unknown language in these four places use `not-a-locale`, so they also pass in a German project
5. The `de,en` step of T2e keeps the texts through `verify` and no longer restores the files
6. A role `label` must have a text for every language of the project. It fits when it has exactly the languages of one of the two lists. With the lists of 1, the generated one being `de` and `en`: `{ de, en }` and `{ pl, en }` are accepted; `{ en }` is refused with `organizationRoles.accountant.label.pl: a label is required for every project locale`. The choice is made in `gatoConfigProblems` (`gato-config.ts`); `organizationRolesProblems` keeps its signature

**Mutations to kill:** either list left out; every code accepted.

### T2g. A project may override a real text in its own language

**Why.** `loadMessages` loads the texts to compare with only for the languages of `locales`, which Vitest replaces with `pl` and `en`. A correct German project with `defineMessageOverrides({ de: { common: { save: "x" } } })` then fails 63 of its own tests with `MessageOverrideError`.

**Files:** `src/i18n/load-messages.ts`; the `de-en` step of `.github/workflows/gatojs.yml`.

**Behaviors.** The registry has texts for `de`, `en` and `pl` (`common.save`: `Speichern`, `Save`, `Zapisz`), the generated list is `de` and `en`, the test list is `pl` and `en`.

1. Overrides `{ de: { common: { save: "Sichern" } } }`: `loadMessages("en")` gives `common.save` = `Save`; `loadMessages("de")` gives `Sichern`
2. Overrides `{ de: { common: { sav: "x" } } }`: `loadMessages("en")` rejects with `MessageOverrideError`, whose message contains `de.common.sav: unknown message key`
3. Overrides `{ en: { common: { save: "Keep" } } }` and `loadMessages("en")`: the check loads only the languages that the overrides name, so the loaders of `de` and `pl` are never called
4. Overrides that are not an object (`null`, `"x"`) are refused with `overrides: must be an object keyed by locale`
5. A language in neither list (`xx`) is refused with `xx: unknown locale`. `{ de: {} }` is accepted also when the registry has no texts for `de`
6. The `de-en` step of the workflow overrides a real key: `defineMessageOverrides({ de: { common: { save: "Sichern" } } })`

**Mutations to kill:** the languages come from `locales` again; every language is loaded; the check of the object is left out.

### T2h. A language the project does not have stays an error

**Why.** T2c typed the per-language texts with `MessageLocale`, which always contains `pl` and `en`, and T2f accepted both at runtime. In a project without `pl`, the override `{ pl: { auth: { "sign-in-title": "x" } } }` then passes both typechecks and the tests, but the running app refuses it for every language. `LocalizedMessages` also became partial, so `messages[locale].subject` in an existing project stopped compiling. This section replaces the types of T2c and the place of the check in T2f.

**Files:** `src/i18n/project-locales.ts`, `per-locale.ts`, `message-overrides.ts`, `load-messages.ts`; `src/shared/lib/mail/define-email.ts`; `src/shared/lib/modules/gato-config.ts`; `scripts/lib/architecture/email-message-keys.ts`; the fixture `invoice-overdue.tsx`; docs.

**Signatures**

- `project-locales.ts`: `type GeneratedLocale` (languages of `./locales.generated`), `type ProjectLocale` (`Locale | GeneratedLocale`), `projectLocales: readonly string[]` (both lists without repeats). In a build both lists are the same, so `ProjectLocale` is exactly the languages of the project
- `PerLocale<T> = Partial<Record<ProjectLocale, T>>`; `MessageOverrides` is keyed by `ProjectLocale`
- `LocalizedMessages<M> = Record<GeneratedLocale, M> & PerLocale<M>`: every language of the project is required, as before this plan. `EmailMessages<M>` needs only `en`. In a project without both `pl` and `en`, `messages[locale].x` on `LocalizedMessages` still fails the test typecheck, as on `main`; `pickMessages(messages, locale)` reads the text there
- `messageOverrideProblems` accepts only the `locales` it receives. `loadMessages` passes `projectLocales`; `checkMessageOverrides` passes the languages of `.gato/state.json`

**Behaviors**

1. `checkMessageOverrides(root, ["en"])` with `{ pl: { auth: { "sign-in-title": "x" } } }` -> `["src/gato.messages.ts: pl: unknown locale"]`; the same with `{ pl: {} }`
2. `messageOverrideProblems` with `locales: ["pl", "en"]` and `{ de: {} }` -> `["de: unknown locale"]`, also when the generated list has `de`
3. `loadMessages` as in T2g, unchanged: `de` of the generated list is accepted, `xx` is refused
4. Types in this repository (`pl`, `en`): `EmailMessages` with only `en` compiles; `LocalizedMessages` with only `en` does not, with `en` and `pl` it does; `(m: LocalizedMessages<{ s: string }>, l: Locale) => m[l].s` compiles; `not-a-locale` is refused everywhere
5. By hand, in a project with `--locales en`: the override of 1 fails `tsconfig.app.json` and `message-overrides-exist.test.ts`; `{ en: … }` passes. In a `de,en` project the results of T2g stay
6. Role label, test list `pl`, `en`, generated list `de`, `en`: `{ de: "x" }` -> only `organizationRoles.accountant.label.en: a label is required for every project locale`; `{ de, pl }` -> `en` is required and `pl` is not a project locale. The generated list is used when the label has exactly its languages or has a language that only it has
7. `emailTemplates`: `defineEmail<typeof schema>({ id: "billing.reminder", … })` -> the template `billing.reminder`

**Mutations to kill:** `loadMessages` passes only `locales`; the check ignores the languages it receives; either half of the label rule left out.

### T2d. A module named `billing` (B10)

**File:** `src/shared/lib/modules/__tests__/gato-config-types.test.ts`: the unknown module becomes `"Not A Module"`, which cannot be a module key.

**Behavior:** the typecheck passes with and without `"billing"` in the generated `ModuleKey`. **Mutation to kill:** none (a test file only).

### T2e. The guard in CI

**Files:** the fixture `packages/gato-cli/src/__tests__/fixtures/invoices-module/`. The `assemble-fixtures` job already copies it into a new project and runs both typechecks and all tests.

Add to the fixture: `emails/invoice-issued.tsx` (`invoices.invoice-issued`, text through `t`), its keys in `i18n/{en,pl}.json`, a second template with `LocalizedMessages` and only `en`, and `components.ts` with the handle `invoices.summary-card`, whose props are an `interface` with a required `total: number`; the handle also goes to `extension-points.json`.

In the locales job of `.github/workflows/gatojs.yml`, the `de,en` variant writes `description: { de: "x", en: "x" }` into `src/gato.config.ts` before `verify`.

**Behaviors**

1. With the fixture and the code of `main`, `npm run typecheck` and `npm test` fail in the project (B7, B8, B9); with T2 they pass. Run once by hand and put the output into the pull request
2. `doctor --files` in that project prints `GatoJS files: no changes`

**Mutations to kill:** none (fixtures and a workflow); behavior 1 is the proof.

## T3. Scripts and texts

Depends on: T2. Status: done.

### T3a. Mutation scripts (B13, B14, B15)

**Files:** `scripts/lib/mutation-task.ts`, `scripts/mutation-task.ts`, `scripts/mutation-gate.ts`, `scripts/lib/mutation-gate.ts`.

**Signatures**

- `taskStrykerConfig` also returns `htmlReporter: { fileName: "<reportDir>/mutation.html" }`
- `entryConfigFile(isRepository: boolean): string` in `scripts/lib/mutation-gate.ts`

**Behaviors**

1. `taskStrykerConfig(base, { reportDir: "reports/mutation-task/2", … })` -> `htmlReporter` is `{ fileName: "reports/mutation-task/2/mutation.html" }`, also when `base` has its own `htmlReporter`
2. `mutation-task.ts src/a.ts` in a repository without `origin/main` -> exit 1, stderr is `No common commit with origin/main. Run git fetch origin main, or pass --base <commit>.` and contains no `fatal:`
3. The same with `--base HEAD --dry-print` -> exit 0. A wrong `--base nope` still prints the error of git
4. `entryConfigFile(true)` -> `mutation-gate.json`; `entryConfigFile(false)` -> `mutation-gate.project.json`
5. A project with a surviving mutant -> stderr contains `Add a test that kills the mutant, or add an entry to mutation-gate.project.json with a reason (equivalent / message only).`; with a stale entry -> `Stale entry in mutation-gate.project.json: …`. In this repository both lines name `mutation-gate.json`, as today

**Mutations to kill:** the report path without the group folder; the message printed for every git error; the two file names swapped.

### T3b. Scripts that only this repository has (B20)

`package.json` loses `ratchet:next` and `test:e2e:gato`: their files are in `scripts/gato/`, which projects do not get. This is simpler than a new list of private scripts in `gato.json`, which would need a new format. Callers use the files:

- `node scripts/gato/e2e/build-app.mjs` in `.github/workflows/gatojs.yml` (line 741)
- `npx tsx scripts/gato/ratchet.ts` in `.agents/skills/gato-ratchet/SKILL.md`, `gato/CLAUDE.md`, `CONTRIBUTING.md` and `scripts/gato/__tests__/ratchet-skill.test.ts`

**File:** new `scripts/gato/shipped-scripts.ts` with `scriptsWithUnshippedFiles(input: { scripts: Record<string, string>; gatoOnly: string[] }): string[]`; test `scripts/gato/__tests__/shipped-scripts.test.ts`.

**Behaviors**

1. `{ scripts: { a: "tsx scripts/gato/x.ts", b: "tsx scripts/dev.ts" }, gatoOnly: ["scripts/gato/**"] }` -> `["a: scripts/gato/x.ts"]`
2. `{ scripts: { c: "next build && node gato/y.mjs" }, gatoOnly: ["gato/**"] }` -> `["c: gato/y.mjs"]`
3. `{ scripts: { gato: "node .gato/bin/gato.mjs" }, gatoOnly: ["gato/**", ".gato/state.json"] }` -> `[]`
4. The real `package.json` and `gato/gato.json` -> `[]`

**Mutations to kill:** only the first path of a script is checked; `.gato/` is taken for `gato/`.

### T3c. Texts

| Finding | File                                                    | New text                                                                                                                                                                                        |
| ------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B17     | `src/shared/lib/tenant-scope/tenant-scope-extension.ts` | `withoutTenantScope needs a non-empty reason`                                                                                                                                                   |
| B18     | `packages/env/src/mail.ts`, twice                       | `…; run npx gato add mail-resend`                                                                                                                                                               |
| B19     | `scripts/lib/admin-remove.ts`                           | `Secondary storage keeps sessions that this script cannot end; removing a user is not supported with secondaryStorage`                                                                          |
| B20     | `src/features/jobs/worker/bundle-check.ts`              | `(docs/19b)` -> `(https://docs.gatojs.com/modules/jobs)`                                                                                                                                        |
| B20, A3 | `packages/gato-cli/src/manifest/schema.ts:33`           | `(see https://docs.gatojs.com/guides/extending-users-and-accounts)`                                                                                                                             |
| A1      | `packages/gato-cli/src/scaffold/project.ts`             | `…: https://docs.gatojs.com/contributing/new-module`                                                                                                                                            |
| A2      | `packages/create-gato-app/src/args.ts`                  | `--kit is deprecated; use --source` and `--kit-version is deprecated; use --gato-version`. The flags stay                                                                                       |
| A4      | `packages/gato-cli/src/update/plan.ts`                  | `project file at the path of a new GatoJS file`; `binary file changed in both the project and GatoJS`; `deleted in the project, changed in GatoJS`; `changed in the project, deleted in GatoJS` |
| B16     | `.github/workflows/ci.yml:61`                           | `Regenerate GatoJS files`                                                                                                                                                                       |
| B16     | `src/test/integration/setup-env.ts:9`                   | `Gato Test <noreply@example.com>`; `send-mail.integration.test.ts` expects `name: "Gato Test"`                                                                                                  |
| A5      | `gato/release/package.json` and its lock file           | the private name `@gatojs/release`                                                                                                                                                              |
| A5      | `.github/workflows/gatojs.yml`, `packages.yml`          | "kit" in six step names becomes "GatoJS"; job ids and job names stay                                                                                                                            |
| A6      | `gato/README.md`                                        | `gato create` writes `.env` with a generated `API_KEY_PEPPER`; for production set your own                                                                                                      |
| A6      | `gato/README.md`, `SECURITY.md`, `CONTRIBUTING.md`      | "kit" as a name of the product becomes "GatoJS"; "starter kit" as a common noun stays                                                                                                           |

**Behaviors**

1. Each text above is asserted as a literal in the test that has the old one: `tenant-scope-extension.test.ts`; `packages/env/src/__tests__/{mail-transports,check-build-env}.test.ts`; `src/features/mail-resend/__tests__/env.test.ts`; `scripts/__tests__/admin-remove-member-events.integration.test.ts`; `schema-relations.test.ts`; `generate-schema-relations.test.ts`; `bin-new.test.ts`; `run-new.test.ts`; `args.test.ts`; `plan.test.ts`; `update.test.ts`; `bundle-check.test.ts` (a new assertion)
2. `findLegacyNames` (`scripts/gato/legacy-names.ts`) gets three patterns: `Regenerate wa files` -> `wa files`; `WA Test <x@example.com>` -> `WA Test`; `"@wa-kit/release"` -> `@wa-kit/`. `wa filesystem` and `gato files` are not reported. The repository gives `[]`
3. `DEFAULT_KIT_REPO` is still `https://github.com/webamigos/wa-kit.git`, and an old state with that address migrates to `https://github.com/webamigos/gatojs.git`. The implementer runs the present migration tests and does not change them

**Mutations to kill:** each legacy pattern removed. A mutant of a message text is killed by the exact literal, so no `allowed` entry is needed.

## Versions

Proposed from `main` after #663 (core 0.91.1, legal 0.3.1). Versions may move if other pull requests merge first; then take the next free patch and update the same literals.

| Package or module          | Now                     | New                     | Why                                 |
| -------------------------- | ----------------------- | ----------------------- | ----------------------------------- |
| `core`                     | 0.91.1                  | 0.91.2                  | T1b, T1e, T2, T3                    |
| `jobs`                     | 0.15.7, core `>=0.84.0` | 0.15.8, core `>=0.91.2` | uses `final-error.ts`               |
| `legal`                    | 0.3.1, core `>=0.76.0`  | 0.3.2, core `>=0.91.2`  | T1a, T1e; uses `unavailable`        |
| `mail-resend`              | 0.1.1                   | 0.1.2                   | its test names the new text         |
| `packages/env`             | 0.10.0                  | 0.10.1                  | B18                                 |
| `packages/gato-cli`        | 0.42.0                  | 0.42.1                  | T1c, T1f, T3c                       |
| `packages/create-gato-app` | 0.6.17                  | 0.6.18                  | A2 and the pin of `gato-cli` 0.42.1 |

Then `npx gato state sync`, `package-lock.json`, and the CLI bundle (it contains the version).

Literals to change in `scripts/gato/__tests__/`:

- `auth-customization-release`: core, legal, env, gato-cli, create-gato-app, jobs
- `core-root-files-release`: core
- `gato-new-release`: core, gato-cli, create-gato-app, jobs, legal
- `locales-release`: core, legal, gato-cli, create-gato-app
- `mail-resend-module`: mail-resend (twice)
- `mail-transports-release`: core, jobs and its core range, mail-resend, env, gato-cli, create-gato-app, legal
- `project-config-release`: core, gato-cli, create-gato-app
- `rbac-custom-roles-release`: core, gato-cli, create-gato-app, env, legal, jobs
- `user-events-release`: core and jobs in the tables, the core range of jobs, legal, mail-resend, env, gato-cli, create-gato-app, the version inside the bundle
- `server-side-lists-release`: core in the table

`*-release` tests with `atLeast` do not change. Two npm packages change, so after the merge a person publishes `gato-cli` first and `create-gato-app` second.

The pull request description carries the release note with the two results from "Existing projects".

## Gates

- `npm run verify`; `npm run verify --prefix packages/gato-cli`; `npm run verify --prefix packages/create-gato-app`
- `npm run test:integration` with explicit `INTEGRATION_DATABASE_URL` and `INTEGRATION_REDIS_URL` (T1a, `admin-remove`, `send-mail`)
- `npm run test:mutation:task` once at the end on the changed files, in the root and in `packages/gato-cli`. `src/features/legal/` and `src/features/jobs/runtime/` are not in `critical`, but sign-up is security logic, so a surviving mutant in the changed lines of T1a is a gap
- `npx tsx scripts/gato/verify-assembled.ts core jobs`; the fixtures of T2e
- `npm run task:guard`, the skills `gato-code-review` and, for T1a, `gato-security-review`

## Open questions

1. **Sign-up while the legal config is invalid (T1a).** The plan refuses it. The alternative keeps sign-up open: record the file's own `termsVersion` when that field is valid, and let `/terms` render when only cookie settings are wrong. Recommendation: refuse. A broken config is a deploy mistake, the new test catches it earlier, and no false evidence is stored.
2. **"Service (Web Amigos)" as the label of the `superadmin` role (B17, A8).** It ships to every project. Proposal: `Service account` in English and `Konto serwisowe` in Polish; a project can still set its own text with a message override. It needs a change in `src/features/users/i18n/{en,pl}.json`, `user-account-columns.test.tsx` and `users-manager.test.tsx`. Owner's decision; not in this plan.
3. **Users kept in secondary storage (B19).** The plan only makes the message honest. Should removal work there? Proposal: wait until a project needs it.

## Follow-ups

| Finding                                                                                           | Likely fix                                                                                                                                                                              | Before 1.0?                                                                                                          |
| ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| B1 `ctx.timezone` in a job is always `UTC`                                                        | Read the organization's timezone together with the check that it exists in `runtime/consumer.ts`, and pass `resolveTimezone(organization.timezone, gatoConfig.timezone)` to the context | Yes. `AGENTS.md` promises it, and a later change would silently move the dates in projects                           |
| B3 a hand-written command shows the raw service mode code                                         | Translate a result whose `error` equals its `code` in `useServiceModeAction().run`, or wrap the result in `resolveCommandResult` in the documented pattern                              | No. It shows only without a valid confirmation, for example in a stale tab, and commands of `defineCommand` are fine |
| B11 core integration tests need Redis, which only `jobs` starts; the ports differ (6379 and 6390) | One address helper in `src/test/service-ports.ts`, and skip the Redis tests with a clear message when `INTEGRATION_REDIS_URL` is not set and Redis does not answer                      | Yes. A core-only project fails a documented command on the first day                                                 |
| B12 the `reports.test.ts` sample breaks after a `log-sink.ts` is added                            | In the docs, mock only the methods and keep the rest with `importOriginal`                                                                                                              | Yes. It is a small change in the docs repository                                                                     |
| A7 the production mail rule names `RESEND_API_KEY` without the module                             | Drop `RESEND_API_KEY` from `PROVIDER_VARIABLES` and from the advice; the detection of the installed module already counts it                                                            | No. The app already refuses to start, with a correct second message                                                  |
