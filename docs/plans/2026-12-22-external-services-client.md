# External services client: plan

Spec: [`2026-12-22-external-services-client.md`](../specs/2026-12-22-external-services-client.md), decisions D1 to D14 and open questions 1 to 6 accepted by the owner on 2026-12-22 as recommended. Base when written: `feat/webhooks` at `9f091f6c` (core 0.79.1, `jobs` 0.14.1, `@gatojs/env` 0.8.0, GatoJS 0.128.1). The outbound and signing code is described as it is on `feat/webhooks-t6b-outbound-hardening` at `e0f015d9`, not as the spec saw it. Task mode: strict (the GatoJS repository has `gato/gato.json`).

Tasks here are named **E1 to E10**. "T6b", "T7" and "T10" always mean tasks of the [webhooks plan](2026-12-19-webhooks-module.md).

Integration branch: `feat/external-services`, created from `origin/main`. Every task except E10 is one branch and one pull request into it. Versions are bumped once, in E9.

## Who this plan is for

A developer who is new to the repository should be able to take any task. Read in this order: the spec's introduction and decisions D2, D3, D5, D6 and D7; `AGENTS.md` ("Data and organizations", "Tests that try to break the code"); "Findings" below; then the task. Skills: `gato-task` (how a task runs), `gato-ship` (task to pull request), `gato-code-review` and `gato-security-review`, all in `.agents/skills/`.

What the feature does: a module that keeps its logic in a separate backend, usually a Python FastAPI service, declares that service once. It then calls it with a required caller context, a signature, a timeout, safe retries, a validated JSON response and mapped errors. The same code runs in the app and in the worker.

```
component -> query or command -> client -> service
```

## Findings: where the spec and the current code differ

None of these reopens a decision. Each one is already built into the tasks.

| #   | Spec says                                                                                                                                                  | Code today                                                                                                                                                                                                                                                                         | What this plan does                                                                                                                                                                                                                  |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | The operator policy shares resolve, check, pin and connect with `safeFetch` (D5).                                                                          | After T6b, `hostResolver` (`src/shared/lib/outbound/resolve-host.ts:46`) uses its own DNS resolver unless `allowPrivateNetworks` is set. That resolver does not read `/etc/hosts` and does not apply search domains, so `localhost` and short Kubernetes names would fail.         | E3: the resolver is part of the policy. The operator policy uses the system lookup, IPv4 first. The cost is the shared thread pool that T6b avoids; it is acceptable for a few host names chosen by the operator, and E8 records it. |
| 2   | `security.outbound` cannot set the loopback option (D5).                                                                                                   | `outboundPolicy` spreads the whole config object (`policy.ts:16`), and `check-url.ts:38` and `safe-fetch.ts:73` pass the whole policy to `isBlockedAddress`. `securityProblems` does not reject unknown keys. A new option with a matching name would leak in from untyped config. | E3: `outboundPolicy` picks its two known keys, both call sites pass only `allowPrivateNetworks`, and a test covers it.                                                                                                               |
| 3   | `toProcessorError` stops a job when `retryable` is `false` (D7).                                                                                           | The in-memory job runtime for tests has its own rule, `stopsRetrying` (`src/shared/lib/jobs/testing.ts:112`). It knows only `JobFailure`, so a module's test would see retries that production does not make.                                                                      | E2 changes both places.                                                                                                                                                                                                              |
| 4   | "Timeout of an attempt" is retried, with 10 s in total (D8, D5).                                                                                           | Nothing defines the limit of one attempt. If one attempt may use the whole 10 s, no time is left for a retry.                                                                                                                                                                      | E5: an optional `attemptTimeoutMs` in the declaration. Without it an attempt may use all the remaining time, and only a failed connection (5 s), `429`, `502`, `503` and `504` leave room for a retry.                               |
| 5   | Path parameters are encoded; an empty value, `.` and `..` are refused (D2).                                                                                | An encoded `/` is decoded by the ASGI server before routing, so the id `a/status` could reach the route `/{id}/status`.                                                                                                                                                            | E4 also refuses `/` and `\` in a parameter.                                                                                                                                                                                          |
| 6   | Deleting an organization enqueues a system job that calls the service (D9), and a service takes the organization only from the context (guide, section 5). | A system call carries `organizationId: null`, so the id would have to travel in the body.                                                                                                                                                                                          | The job calls `service.call` with a `JobOrigin` that names the deleted organization. The rule for the service then has no exception. E5 tests it, E10 shows it.                                                                      |
| 7   | A job timeout stops the request through `ctx.signal` (D6).                                                                                                 | A system call takes a reason instead of a context, so it has no signal.                                                                                                                                                                                                            | E5: a request accepts an optional `signal`.                                                                                                                                                                                          |
| 8   | Both URL and secret are declared through `allOrNone` (D4).                                                                                                 | `allOrNone` also accepts "none set", so an installed module can have no configured service.                                                                                                                                                                                        | E5: such a call fails at once with `core.external-unavailable`, not retryable, logged at error level as `not-configured`.                                                                                                            |
| 9   | The secret is base64 of 32 bytes (D4).                                                                                                                     | After T6b the signer accepts 24 to 64 bytes.                                                                                                                                                                                                                                       | E1 accepts exactly 32 bytes, a subset of what the signer accepts.                                                                                                                                                                    |

Also checked: public docs (`modules/jobs.mdx` in gatojs-docs) already say to use `ctx.jobId` alone as the idempotency key. Only `docs/19b-jobs-module-usage.md:232` in this repository is wrong; E2 fixes it.

From the security review of the outbound code, still relevant here: `SafeFetchError.cause` can hold a resolved address, so it is never logged, stored or attached to our error; a rejection without a `code` is possible and must be handled.

## Order with the webhooks work

| Shared file or helper                                                                                         | Webhooks                                                           | This plan                                  | Rule                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/shared/lib/outbound/safe-fetch.ts`, `blocked-address.ts`, `check-url.ts`, `policy.ts`, `resolve-host.ts` | T6b changes them; T7 only calls `safeFetch`                        | E3 refactors them                          | E3 starts after T7 is merged, so a guard fix found during T7 does not meet a refactor                                                                                                                                                    |
| `src/shared/lib/outbound/retry.ts`                                                                            | T7 is the first user of `retryDelayMs`                             | E5 uses it with the schedule `[200, 1000]` | `retryDelayMs` does not change                                                                                                                                                                                                           |
| Reading a `Retry-After` header                                                                                | T7 needs it; no parser exists yet, and T7's plan does not name one | E5 needs the same                          | T7 should export `retryAfterSecondsFrom(header: string \| undefined, now: Date): number \| undefined` from `retry.ts`, not from the webhooks module, because core cannot import a feature. If T7 has merged without it, E5 adds it there |
| `src/shared/lib/signing/`                                                                                     | T6b changes it; T7 calls it                                        | E4 calls it                                | no change here                                                                                                                                                                                                                           |
| `mutation-gate.json`, ADR-66, `AGENTS.md`, `gato-code-review`, `gato-security-review`                         | T9                                                                 | E4 (gate list), E8                         | E8 starts after the webhooks release                                                                                                                                                                                                     |

**E1 and E2 can start now.** They use no webhooks code, and `feat/webhooks` changes none of the source files they edit. **E3 and E4 wait** until webhooks T10 has merged to `main` and `origin/main` has been merged into `feat/external-services`. Do not merge `feat/webhooks` itself: its pull request is squashed, and the same files would then conflict with their own squashed copy.

The accepted tenant guard spec (`docs/specs/2026-12-22-tenant-guard-in-requests.md` on `main`, D3) keeps the meaning of `currentOrganizationScope()`: "inside an organization job". E5 depends on that. If its implementation changes that, re-check E5 behaviors 4 and 5.

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked (`.gato/phase` = `implement` in its worktree).
3. `test-reviewer` runs its checklist and `npm run test:mutation:task -- <changed files>`. Every surviving mutant in a changed line is killed, justified as equivalent, or message text.
4. Gates, as listed in each task.

No task needs Postgres or Redis for its own tests. When a gate runs the integration suite, set `INTEGRATION_DATABASE_URL` and `INTEGRATION_REDIS_URL` to your own containers.

## Fixed values used in Behaviors

| Name             | Value                                                                                     |
| ---------------- | ----------------------------------------------------------------------------------------- |
| `ORG-1`          | `0190a000-0000-7000-8000-000000000001`                                                    |
| `USER-1`         | `0190a000-0000-7000-8000-000000000002`                                                    |
| `ORG-2`          | `0190a000-0000-7000-8000-000000000003`                                                    |
| `ADMIN-1`        | `0190a000-0000-7000-8000-000000000004`                                                    |
| `SECRET-A`       | `whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=` (32 bytes of `0x01`)                 |
| `SECRET-B`       | `whsec_AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI=` (32 bytes of `0x02`)                 |
| `EXAMPLE-SECRET` | `whsec_ZGV2LW9ubHktc2VydmljZS1zZWNyZXQtY2hhbmdlbWU=` (`dev-only-service-secret-changeme`) |

### Test vector

The TypeScript tests (E4) and the public guide (E10) use the same vector. It was computed with Node's `crypto`, with the npm package `standardwebhooks` and with Python's `hmac`; all three agree.

- Secret `SECRET-A`, `webhook-id` `0190a000-0000-7000-8000-00000000000a`, `webhook-timestamp` `1797930000` (2026-12-22T09:00:00Z).
- `POST`, base URL `http://reports:8000/api`, template `/v1/reports/{reportId}`, `reportId` = `łódź 1`, query `tag` = `["x y", "z"]`.
- Path as sent: `/api/v1/reports/%C5%82%C3%B3d%C5%BA%201?tag=x+y&tag=z`.
- Context JSON: `{"v":1,"service":"reports","organizationId":"0190a000-0000-7000-8000-000000000001","actor":{"type":"user","userId":"0190a000-0000-7000-8000-000000000002"},"serviceMode":false,"impersonatedBy":null}`.
- Idempotency key `create-report-1`.
- Body `{"title":"Zażółć","year":2026}` (34 bytes in UTF-8).

Canonical text, joined with `\n`, no newline at the end:

```
gato-service-v1
POST
/api/v1/reports/%C5%82%C3%B3d%C5%BA%201?tag=x+y&tag=z
eyJ2IjoxLCJzZXJ2aWNlIjoicmVwb3J0cyIsIm9yZ2FuaXphdGlvbklkIjoiMDE5MGEwMDAtMDAwMC03MDAwLTgwMDAtMDAwMDAwMDAwMDAxIiwiYWN0b3IiOnsidHlwZSI6InVzZXIiLCJ1c2VySWQiOiIwMTkwYTAwMC0wMDAwLTcwMDAtODAwMC0wMDAwMDAwMDAwMDIifSwic2VydmljZU1vZGUiOmZhbHNlLCJpbXBlcnNvbmF0ZWRCeSI6bnVsbH0
create-report-1
31e7f383bc35ff51f371a3ed0cee9b0083d59b16b6f4e13333a0ca5cbef5c858
```

| Request                                                                | Secret     | Signature                                         |
| ---------------------------------------------------------------------- | ---------- | ------------------------------------------------- |
| the `POST` above                                                       | `SECRET-A` | `v1,HlcB/FGn8wO9Ao3sIdHYOOFgntXksKc6RgipBzwb3Rc=` |
| the `POST` above                                                       | `SECRET-B` | `v1,51Cb3p12Zbo7LiqGhB158zDrKOPhvj4kU8lrANkQRT0=` |
| `GET /api/v1/reports`, same id, timestamp and context, no key, no body | `SECRET-A` | `v1,GCIZpxBE3OX0Czc143USjjwYgklmFeY8ac9TSh3SNGA=` |

The `GET` has an empty fifth line, and its last line is the hash of zero bytes: `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`.

## Messages and locale

Core messages live in `src/app/messages/{en,pl}.json` under `core.errors`; the code `core.external-busy` has the key `core.errors.external-busy`. The dev console texts live in `src/features/devtools/i18n/{en,pl}.json`.

| Key                                 | pl                                                         | en                                                             |
| ----------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------- |
| `core.errors.external-unavailable`  | Usługa jest teraz niedostępna. Spróbuj ponownie za chwilę. | The service is not available right now. Try again in a moment. |
| `core.errors.external-timeout`      | Usługa nie odpowiedziała na czas. Spróbuj ponownie.        | The service did not respond in time. Try again.                |
| `core.errors.external-busy`         | Usługa jest przeciążona. Spróbuj ponownie za chwilę.       | The service is busy. Try again in a moment.                    |
| `core.errors.external-not-found`    | Nie znaleziono elementu.                                   | The item was not found.                                        |
| `core.errors.external-conflict`     | Dane się zmieniły. Odśwież stronę i spróbuj ponownie.      | The data has changed. Refresh the page and try again.          |
| `core.errors.external-rejected`     | Usługa odrzuciła żądanie.                                  | The service rejected the request.                              |
| `core.errors.external-bad-response` | Usługa zwróciła nieoczekiwaną odpowiedź.                   | The service returned an unexpected response.                   |
| `devtools.services.title`           | Usługi                                                     | Services                                                       |
| `devtools.services.empty`           | Brak wywołań usług w tym żądaniu                           | No service calls in this request                               |
| `devtools.services.system-call`     | Wywołanie systemowe                                        | System call                                                    |
| `devtools.services.attempts`        | Próby                                                      | Attempts                                                       |

## Waves

| Wave          | Tasks  | Notes                                                                               |
| ------------- | ------ | ----------------------------------------------------------------------------------- |
| 1             | E1, E2 | can start now; disjoint files (`packages/env/`; errors, jobs and messages)          |
| 2             | E3, E4 | after webhooks T10 is on `main`; disjoint files (`outbound/`; `external-services/`) |
| 3             | E5     | joins E1 to E4                                                                      |
| 4             | E6, E7 | E6 is the test fake, E7 the dev console tab                                         |
| 5             | E8     | ADR, skills, `AGENTS.md`                                                            |
| 6             | E9     | versions, reviews, pull request to `main`                                           |
| after release | E10    | gatojs-docs; the draft can start after E4, publishing waits for the release         |

## Task table

Estimates are working days for one developer, including tests and review fixes.

| Task | Title                                              | Branch                                | Depends on                      | Who                       | Estimate |
| ---- | -------------------------------------------------- | ------------------------------------- | ------------------------------- | ------------------------- | -------- |
| E1   | Env helper for a service                           | `feat/external-services-e1-env`       | none                            | junior with senior review | 1 day    |
| E2   | `ServiceCallError`, codes and job retries          | `feat/external-services-e2-errors`    | none                            | senior                    | 1 day    |
| E3   | Shared outbound transport and operator policy      | `feat/external-services-e3-transport` | webhooks T6b, T7, T10           | senior                    | 1.5 days |
| E4   | Request building, context and signature            | `feat/external-services-e4-request`   | webhooks T6b, T10               | senior                    | 1.5 days |
| E5   | The client: calls, retries, errors, logs           | `feat/external-services-e5-client`    | E1, E2, E3, E4                  | senior                    | 2 days   |
| E6   | Test fake                                          | `feat/external-services-e6-fake`      | E5                              | senior                    | 1 day    |
| E7   | "Services" tab in the dev console (can be dropped) | `feat/external-services-e7-devtools`  | E5                              | junior with senior review | 1 day    |
| E8   | ADR, ADR-66 amendment, skills, `AGENTS.md`         | `docs/external-services-e8-adr`       | E5, E6                          | junior with senior review | 1 day    |
| E9   | Versions, release note, reviews, PR to `main`      | `chore/external-services-e9-release`  | E1 to E8                        | junior with senior review | 0.5 day  |
| E10  | Guide "A module with an external backend"          | in gatojs-docs                        | draft: E4; publish: E9 released | senior                    | 2.5 days |

Total: 13 working days. Critical path after the webhooks release: E3 or E4, E5, E6, E8, E9 (6 days), then publishing E10. If E7 is dropped, E8 and E9 lose only their mention of the tab.

## E1. Env helper for a service

**Branch:** `feat/external-services-e1-env` · Depends on: none · Status: done · Who: junior with senior review · Estimate: 1 day

Why: every service needs the same three variables with the same checks. A wrong value must stop the app at startup, not at the first call. Spec D4.

Versions: none (integration branch).

Seams:

- `packages/env/src/external-service.ts` (new):
  - `export const EXAMPLE_SERVICE_SECRET` = `EXAMPLE-SECRET`.
  - `export interface ExternalServiceEnv { url: string; secret: string; previousSecret?: string }`.
  - `export function externalServiceEnvSchema(name: string): z.ZodType<Record<string, string | undefined>>`. `name` is upper snake case, for example `REPORTS`; it validates `REPORTS_SERVICE_URL`, `REPORTS_SERVICE_SECRET` and `REPORTS_SERVICE_PREVIOUS_SECRET`.
  - `export function readExternalServiceEnv(name: string, source: Record<string, string | undefined>): ExternalServiceEnv | null`; `null` when the service is not configured.
- Built from `httpUrl()`, `blankAsUndefined()` (`fragments.ts:3`, `:11`), `allOrNone` (`rules.ts:12`), `refusesExampleValues` and `targetEnvOrUndefined` (`target-env.ts`). Module schemas are joined with `z.intersection` (`check-env.ts:55`), so rules that also read `TARGET_ENV` follow the pattern of `src/features/mail-resend/env.ts:9`: validate the raw source, output `{}`.
- `packages/env/src/index.ts` exports all four. A module writes `export const envSchema = externalServiceEnvSchema("REPORTS")` in its `env.ts`.

Decided during the task: `readExternalServiceEnv` returns `null` unless both the URL and the secret are set, because `checkEnv` already stops the app on a half-configured service. A name must match upper snake case without a leading or trailing underscore, and both functions check it. The "must differ" issue sits on the `PREVIOUS_SECRET` variable. One defect gives one issue.

### Behaviors

1. `REPORTS_SERVICE_URL=http://reports:8000/api`, `REPORTS_SERVICE_SECRET=SECRET-A` -> passes; `readExternalServiceEnv("REPORTS", source)` -> `{ url: "http://reports:8000/api", secret: SECRET-A }`, without a `previousSecret` key.
2. The same with `REPORTS_SERVICE_PREVIOUS_SECRET=SECRET-B` -> `previousSecret` is `SECRET-B`.
3. None set, or all three blank (`""`, `"  "`) -> passes; `readExternalServiceEnv` -> `null`.
4. Only the URL set -> issue on `REPORTS_SERVICE_URL`: `REPORTS service is half-configured: REPORTS_SERVICE_URL, REPORTS_SERVICE_SECRET must all be set or all be omitted (missing: REPORTS_SERVICE_SECRET)`.
5. Only the previous secret set -> issue on `REPORTS_SERVICE_PREVIOUS_SECRET`: `needs REPORTS_SERVICE_SECRET`.
6. URL `ftp://reports`, `reports:8000` or `not a url` -> an issue on `REPORTS_SERVICE_URL`. `http://user:pw@reports`, `http://user@reports`, `http://reports?x=1` and `http://reports#x` -> `must not contain user info, a query or a fragment`.
7. `http://localhost:8000`, `http://10.0.0.5:8000` and `https://reports.example.com` -> pass. No DNS lookup happens here.
8. A secret without `whsec_`, of 31 bytes, of 33 bytes, or with a character outside base64 -> `must be whsec_ followed by base64 of 32 bytes`, for the secret and the previous secret. The same for the non-canonical spelling `whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQF=`. The message never contains the value.
9. `EXAMPLE-SECRET` with `TARGET_ENV=production` or `staging` -> `must not be the .env.example value in staging or production`, also in the previous secret; with `local` or `test` -> passes.
10. The previous secret equal to the current one -> `must differ from REPORTS_SERVICE_SECRET`.
11. `externalServiceEnvSchema("reports")`, `("REPORTS-V2")` or `("")` -> throws `external service name must be upper snake case: <name>`.
12. Two services (`REPORTS`, `BILLING`) and the core schema through `checkEnv` -> both are validated, and the core output is unchanged.

### Mutations to kill

- `allOrNone` removed -> 4. The rule for a lone previous secret removed -> 5. Any one of user, password, query or fragment not checked -> 6. Length check changed by one -> 8. Example value allowed in `staging` or in the previous secret -> 9.

Done when: behaviors pass, `npm run verify` is green, and no message or thrown error contains a secret.

How to verify yourself: `npm run test -- packages/env`.

Gates: `npm run verify`; `npm run test:mutation:task -- packages/env/src/external-service.ts`; the `gato-code-review` skill.

## E2. `ServiceCallError`, codes and job retries

**Branch:** `feat/external-services-e2-errors` · Depends on: none · Status: done · Who: senior · Estimate: 1 day

Why: a failed call must show the user a translated message in a command, and must be retried in a job only when that can help. A `DomainError` cannot do both: `toProcessorError` (`src/features/jobs/runtime/consumer.ts:66`) makes every `DomainError` final. Spec D7.

Versions: none (integration branch).

Seams:

- `src/shared/lib/external-services/service-call-error.ts` (new, no imports, so `error-handling.ts` stays light):
  - `export type ExternalErrorCode` = the seven `core.external-*` codes of the message table.
  - `export class ServiceCallError extends Error { name = "ServiceCallError"; readonly service: string; readonly code: string; readonly retryable: boolean; readonly status: number | null; constructor(input: { service: string; code: string; retryable: boolean; status?: number }) }`. The message is `<service>: <code>`. There is no `cause`: the message ends up in Redis and in the `jobs.failed` event, and a cause can hold an internal address.
- `src/shared/lib/commands/core-error-codes.ts`: the seven codes are added.
- `src/shared/utils/error-handling.ts:38`: `handleCommandError` returns the code of a `ServiceCallError`, logged at info level like a `DomainError` (the client has already logged the details).
- `src/features/jobs/runtime/consumer.ts:66`: `toProcessorError` turns a `ServiceCallError` with `retryable: false` into `UnrecoverableError`.
- `src/shared/lib/jobs/testing.ts:112`: `stopsRetrying` follows the same rule for `ServiceCallError`.
- `src/app/messages/{en,pl}.json`: the seven messages.
- `src/shared/lib/commands/__tests__/error-code-coverage.test.ts:32`: the test that lists exactly five core codes now lists twelve, with literals for both locales (changed by `test-writer`).
- `docs/19b-jobs-module-usage.md:232`: no change. It already gives the advice: use `ctx.jobId`, plus a step name when one job makes several calls, and never `ctx.attempt`.

### Behaviors

1. `new ServiceCallError({ service: "reports", code: "core.external-busy", retryable: true, status: 429 })` -> `name` `"ServiceCallError"`, `message` `"reports: core.external-busy"`, `status` `429`, `cause` `undefined`; without `status` -> `status` `null`.
2. `handleCommandError` with that error and the fallback `{ code: "reports.failed" }` -> `{ success: false, code: "core.external-busy", error: "core.external-busy" }`.
3. The same with a module's own code `reports.quota-exceeded` -> that code is returned.
4. `translateActionResult` of behavior 2 -> error `The service is busy. Try again in a moment.` in `en` and `Usługa jest przeciążona. Spróbuj ponownie za chwilę.` in `pl`.
5. `toProcessorError` with `retryable: false`, code `core.external-rejected` -> `UnrecoverableError` with message `reports: core.external-rejected`; with `retryable: true` -> the same error object.
6. A job in `createMemoryJobRuntime` with `attempts: 3` that throws the error -> `attempts: 1` when not retryable, `attempts: 3` when retryable.
7. `CORE_ERROR_CODES` holds exactly the five existing codes and the seven new ones, and each has the `en` and `pl` text of the message table.
8. A plain `Error` and a `DomainError` behave as before in all three functions.

### Mutations to kill

- `!` removed from the `retryable` check in either place -> 5, 6. The fallback returned instead of the code -> 2. A retryable error wrapped -> 5. A code or message missing -> 7.

Done when: behaviors pass, `npm run verify` is green, and the existing tests of `error-handling` and `consumer` pass unchanged.

How to verify yourself: `npm run test -- src/shared/utils src/shared/lib/commands src/shared/lib/jobs src/shared/lib/external-services src/features/jobs/runtime`.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill.

## E3. Shared outbound transport and operator policy

**Branch:** `feat/external-services-e3-transport` · Depends on: webhooks T6b, T7 and T10 · Status: done · Who: senior · Estimate: 1.5 days

Why: `safeFetch` is built for URLs typed by an organization admin: `POST` only, public addresses only, the first 1,024 characters of the answer. A service URL comes from the operator and is usually private. The protection (resolve once, check every address, connect only to the checked one, follow no redirect) must exist once, not twice. Spec D5.

Versions: none (integration branch).

Seams:

- `src/shared/lib/outbound/transport.ts` (new, internal). Moved out of `safe-fetch.ts`: `resolveCheckedAddress`, `lookupPinnedTo`, `openRequest`, `sendTo`, the deadline and the abort handling.
  - `export type OutboundMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"`.
  - `export interface OutboundRequest { url: URL; method: OutboundMethod; headers: Record<string, string>; body?: string; signal?: AbortSignal }`.
  - `export interface OutboundLimits { connectTimeoutMs: number; totalTimeoutMs: number; maxResponseBytes: number }`.
  - `export interface AddressPolicy { lookup: LookupAll; isBlocked(address: string, url: URL): boolean }`.
  - `export interface OutboundAnswer { status: number; headers: Record<string, string>; body: Buffer }`.
  - `export function sendOutbound(request: OutboundRequest, limits: OutboundLimits, policy: AddressPolicy, io?: Pick<SafeFetchIo, "request">): Promise<OutboundAnswer>`. It rejects with `SafeFetchError`, or with the caller's abort reason.
  - Kept from T6b: a new agent for each request, `rejectUnauthorized: true`, status 101 fails at once with `connect`, an exception while building the request becomes `connect`.
- `src/shared/lib/outbound/safe-fetch.ts`: `safeFetch` keeps its signature, limits (5,000 ms, 15,000 ms, 65,536 bytes) and results, and calls `sendOutbound`. `SafeFetchError` may move to its own file to avoid an import cycle; `index.ts` still exports it.
- `src/shared/lib/outbound/blocked-address.ts`: `isBlockedAddress(address, options?: { allowPrivateNetworks?: boolean; allowLoopback?: boolean })`. `allowLoopback` lifts `127.0.0.0/8`, its IPv4-mapped form and `::1`; the NAT64 form of a loopback address stays blocked.
- `src/shared/lib/outbound/operator-policy.ts` (new): `export function operatorAddressPolicy(lookup?: LookupAll): AddressPolicy`.
  - Default lookup: `dns.lookup(host, { all: true, order: "ipv4first" })`. IPv4 goes first because `localhost` can resolve to `::1` while a development server listens only on `127.0.0.1`.
  - `https:`: private, loopback and public addresses are allowed. `http:`: only private and loopback ones. Metadata, link-local, multicast and reserved addresses are always blocked.
- `src/shared/lib/outbound/policy.ts:11`: `outboundPolicy` returns only `allowedHosts`, `allowPrivateNetworks` and `allowHttp`. `check-url.ts:38` and the webhook address policy pass `{ allowPrivateNetworks }`, not the whole policy.
- `src/shared/lib/outbound/index.ts` exports neither `transport` nor `operator-policy`.
- `src/__tests__/architecture/operator-policy-is-for-external-services.test.ts` with its finder `scripts/lib/architecture/operator-policy-imports.ts`: `findOperatorPolicyViolations(root: string): string[]`, modelled on `scripts/lib/architecture/mail-public-surface.ts`.

### Behaviors

1. Every existing test in `src/shared/lib/outbound/__tests__/` passes without a change.
2. `isBlockedAddress(address, { allowPrivateNetworks: true, allowLoopback: true })` -> `false` for `127.0.0.1`, `127.255.255.255`, `::1`, `::ffff:127.0.0.1`, `10.0.0.5`, `172.18.0.2`, `fd12::1`; `true` for `169.254.169.254`, `100.100.100.200`, `168.63.129.16`, `fd00:ec2::254`, `fd20:ce::254`, `fe80::1`, `0.0.0.0`, `::`, `224.0.0.1`, `64:ff9b::7f00:1`.
3. `{ allowLoopback: true }` alone -> `127.0.0.1` `false`, `10.0.0.5` `true`. `{ allowPrivateNetworks: true }` alone -> `127.0.0.1` `true`.
4. A config object with an extra `allowLoopback: true` in `security.outbound` (cast in the test) -> `outboundPolicy(config, "local")` has no such key. `safeFetch("https://hooks.example.com/x", …)` with a fake lookup answering `127.0.0.1`, and a policy object that does carry the key -> rejects with `blocked-address`.
5. Operator policy, `http://reports:8000/x`, lookup `172.18.0.2` -> sent. Lookup `[172.18.0.2, 93.184.216.34]` -> `blocked-address`, nothing sent. Lookup `93.184.216.34` -> `blocked-address`; the same address with `https:` -> sent.
6. Operator policy, `http:` or `https:`, lookup `169.254.169.254` -> `blocked-address`, nothing sent.
7. Two lookups with different answers (`172.18.0.2`, then `169.254.169.254`) -> the lookup runs once and the connection is pinned to `172.18.0.2`.
8. A local server on `127.0.0.1`: `GET` without a body arrives with an empty body; `PUT`, `PATCH`, `POST` and `DELETE` arrive with their method and body; the answer's body is returned whole, as bytes.
9. The server answers `302` with `Location: /other` -> status `302`, one request in total.
10. `maxResponseBytes: 1048576`: a body of 1,048,576 bytes -> returned; 1,048,577 bytes -> `response-too-large`.
11. `totalTimeoutMs: 50` and a server that never answers -> `timeout`. A lookup that never answers -> `timeout`.
12. The caller's signal aborts with `new Error("stop")` -> rejects with that same error, and the socket is closed.
13. The default operator lookup calls `dns.lookup` with `{ all: true, order: "ipv4first" }` and never creates a DNS resolver.
14. The architecture finder: a file outside `src/shared/lib/external-services/` that imports `outbound/operator-policy` -> `<file> imports the operator network policy; only src/shared/lib/external-services may use it`, for an alias import, a relative import, a re-export and a dynamic import. The same for `outbound/transport`, except files in `src/shared/lib/outbound/`, with its own message: `<file> imports the outbound transport; only src/shared/lib/external-services may use it`. A re-export of `operator-policy` from `src/shared/lib/outbound/index.ts` is a violation too. Tests are not checked. On the repository -> `[]`.
15. `sendOutbound` settles (success, transport failure, timeout, caller abort) -> no `abort` listener that it added is left, also when several calls share one long-lived signal. The link that `AbortSignal.any` keeps by itself does not count. The same for the DNS lookup of `hostResolver` (`resolveBothFamilies` in `resolve-host.ts`): after success, failure and abort it leaves no listener on the signal it was given.
16. `src/shared/lib/outbound/index.ts` exports exactly `SafeFetchError`, `checkOutboundUrl`, `isBlockedAddress`, `outboundPolicy`, `outboundStartupWarning`, `safeFetch` (runtime names) -> neither `sendOutbound` nor `operatorAddressPolicy`.
17. The finder also reports an import with a `.js` or `.ts` extension, an alias path with `/../` in it, and a template-literal `import()` without substitutions.

### Mutations to kill

- `allowLoopback` lifting metadata -> 2. The whole policy passed to `isBlockedAddress` -> 4. `every` replaced by `some`, or only the first address checked -> 5. The scheme ignored in the operator policy -> 5. A second lookup -> 7. The size limit off by one -> 10. The abort reason replaced -> 12. One import form not found -> 14, 17. The abort listener not removed -> 15. The transport exported from the index -> 16.

Done when: behaviors pass, the tests of T2 and T6b are untouched in the diff, `npm run verify` is green, and `gato-security-review` reports no finding.

How to verify yourself: `npm run test -- src/shared/lib/outbound src/__tests__/architecture/operator-policy-is-for-external-services.test.ts`, then `git diff --stat origin/feat/external-services -- src/shared/lib/outbound/__tests__`, which must list only new files.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## E4. Request building, context and signature

**Branch:** `feat/external-services-e4-request` · Depends on: webhooks T6b and T10 · Status: done · Who: senior · Estimate: 1.5 days

Why: the signature protects the organization, the path and the body only if both sides build exactly the same text. These are pure functions, so they are tested without a network and against a fixed vector. Spec D2, D3, D6.

Versions: none (integration branch).

Seams, all in `src/shared/lib/external-services/`:

- `request-target.ts`: `export function requestTarget(baseUrl: string, template: string, input: { params?: Record<string, string | number>; query?: ServiceQuery }): URL`; `export type ServiceQuery = Record<string, QueryValue | readonly QueryValue[] | undefined>`; `type QueryValue = string | number | boolean`; `export class ServiceRequestError extends Error { name = "ServiceRequestError" }` for a mistake in the calling code. The error names the parameter, never its value.
- `caller-context.ts`:
  - `export type ServiceCaller = OrgContext | OrganizationJobContext | (JobOrigin & { organizationId: string })`, with `import type` only, so the worker does not load Next (as `src/shared/lib/jobs/origin.ts:1`).
  - `export interface ServiceContext { v: 1; service: string; organizationId: string | null; reason?: string; actor: { type: "user"; userId: string } | { type: "system" }; serviceMode: boolean; impersonatedBy?: string | null }`.
  - `export function callerContext(service: string, caller: ServiceCaller): ServiceContext`; `export function systemContext(service: string, reason: string): ServiceContext`; `export function encodeContext(context: ServiceContext): string` (base64url JSON, keys in the order of the interface).
- `signed-request.ts`: `export function canonicalText(input: { method: string; pathAndQuery: string; context: string; idempotencyKey: string | null; body: string | undefined }): string`; `export function signedHeaders(input: { method: string; url: URL; context: string; idempotencyKey: string | null; body: string | undefined; secrets: readonly string[]; id: string; timestamp: number }): Record<string, string>`. It calls `signWebhook` (`src/shared/lib/signing/webhook-signature.ts:47`) unchanged, with the canonical text in place of the body.
- `mutation-gate.json`: add `src/shared/lib/external-services/` to `critical`.

### Behaviors

1. The test vector -> the canonical text and both `POST` signatures; with `secrets: [SECRET-A, SECRET-B]` -> `webhook-signature` is both, in that order, separated by a space. The `GET` vector -> its signature.
2. `signedHeaders` of the `POST` returns exactly `webhook-id`, `webhook-timestamp` (`"1797930000"`), `webhook-signature`, `gato-context` and `idempotency-key` (`create-report-1`). The `GET` has no `idempotency-key`.
3. `verifyWebhook` with `SECRET-A` and `now: () => 1797930000` accepts the headers of behavior 1 for the canonical text. Changing any one of method, path, query, context, key or body in the text -> it refuses.
4. `requestTarget("http://reports:8000", "/v1/reports", {})` -> `http://reports:8000/v1/reports`. Base `http://reports:8000/api` and `http://reports:8000/api/` -> `http://reports:8000/api/v1/reports`. Template `/v1/reports/` keeps its last slash.
5. Parameter `łódź 1` -> `%C5%82%C3%B3d%C5%BA%201`; `42` -> `42`; `%2e%2e` -> `%252e%252e`; `a?b#c` -> `a%3Fb%23c`.
6. Parameter `""`, `.`, `..`, `a/b`, `a\b`, a lone surrogate `"\ud800"`, a missing one, or one that is not in the template -> `ServiceRequestError`.
7. Template `v1/reports`, `//evil.example/x`, `https://evil.example/x`, `/v1/../x`, `/v1/reports?x=1`, `/v1/reports#x`, `/v1//x` or `/v1/r{id}` -> `ServiceRequestError`.
8. Query `{ tag: ["x y", "z"], page: 2, open: false, q: undefined }` -> `?tag=x+y&tag=z&page=2&open=false`. `{}`, `{ q: undefined }` and `{ tag: [] }` -> no `?`.
9. Property (`test.prop`): for any parameter that is accepted, the result has the base URL's origin, the same number of path segments as the template plus the base path, and `decodeURIComponent` of the segment gives the parameter back.
10. An `OrgContext` with `userId` `USER-1`, `organizationId` `ORG-1`, `serviceMode: false`, `impersonatedBy: null` -> the context JSON of the vector. With `impersonatedBy: ADMIN-1` -> actor `USER-1` and `"impersonatedBy":"0190a000-0000-7000-8000-000000000004"`.
11. A superadmin's `OrgContext` with `serviceMode: true` -> `"serviceMode":true`.
12. An organization job's `ctx` or a `JobOrigin` with `actorUserId: USER-1` -> the same actor, and **no** `impersonatedBy` key. With `actorUserId: null` -> `"actor":{"type":"system"}`.
13. `systemContext("reports", "nightly cleanup")` -> `{"v":1,"service":"reports","organizationId":null,"reason":"nightly cleanup","actor":{"type":"system"},"serviceMode":false}`. A blank reason -> `ServiceRequestError`. A `JobOrigin` with `organizationId: null` or `""` passed to `callerContext` (cast in the test) -> `ServiceRequestError`.
14. The context never contains the email, name, role, `memberRole`, `userRole` or `timezone` of the `OrgContext`.
15. Idempotency key `""`, 256 characters, `a b`, `a\nb` or `ą` -> `ServiceRequestError`; 1 and 255 visible ASCII characters -> accepted.

Decided during the implementation: `callerContext` never forwards the `reason` of a `JobOrigin`, because `reason` belongs to system calls. A lone surrogate in a query value or key is refused with `ServiceRequestError`, like in a parameter. A template with a literal or encoded dot segment, an empty template, a parameter that is not a whole segment and a bare `?` or `#` are refused; a literal segment takes only the unencoded characters that RFC 3986 allows in a path, so any `%` is refused too. An `undefined` `organizationId` is refused like `null` and `""`.

### Mutations to kill

- Any line of the canonical text removed, reordered or left out of the signature -> 1, 3. The body hashed as something other than UTF-8 -> 1. `encodeURIComponent` removed -> 5. Any refused value allowed -> 6, 7. `impersonatedBy: null` sent for a job -> 12. A length limit off by one -> 15.

Done when: behaviors pass, `npm run verify` is green, and the folder is on the critical list.

How to verify yourself: `npm run test -- src/shared/lib/external-services`.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; `npm run test:mutation:gate`; the `gato-code-review` and `gato-security-review` skills.

## E5. The client: calls, retries, errors, logs

**Branch:** `feat/external-services-e5-client` · Depends on: E1, E2, E3, E4 · Status: done · Who: senior · Estimate: 2 days

Why: this is what a module uses. It joins the earlier parts and adds the rules that hand-written clients miss: no call without a caller, no repeat of a write without a key, no second retry layer in a job, no unvalidated response. Spec D2, D5 to D8, D10.

Versions: none (integration branch).

Seams, in `src/shared/lib/external-services/`:

- `define-external-service.ts` (starts with `import "server-only"`; the worker build already stubs it, `src/features/jobs/worker/esbuild-options.ts:13`):

```ts
export interface ExternalServiceDefinition {
  id: string;
  env: () => ExternalServiceEnv | null;
  timeoutMs?: number;
  attemptTimeoutMs?: number;
  maxResponseBytes?: number;
}

export interface ServiceRequest<R extends z.ZodType | null> {
  method: OutboundMethod;
  path: string;
  params?: Record<string, string | number>;
  query?: ServiceQuery;
  body?: unknown;
  response: R;
  idempotencyKey?: string | null;
  errors?: Readonly<Record<string, string>>;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface ExternalService {
  readonly id: string;
  call<R extends z.ZodType | null>(
    caller: ServiceCaller,
    request: ServiceRequest<R>,
  ): Promise<ServiceResponse<R>>;
  callAsSystem<R extends z.ZodType | null>(
    reason: string,
    request: ServiceRequest<R>,
  ): Promise<ServiceResponse<R>>;
}

export function defineExternalService(
  definition: ExternalServiceDefinition,
): ExternalService;
```

- The sketch shows the fields. The real type is a union, so TypeScript requires `idempotencyKey: string | null` for every method except `GET`, and forbids `body` and `idempotencyKey` on `GET`. `ServiceResponse<R>` is `z.output<R>`, or `void` for `response: null`, which is how a call says it expects no body.
- `response-error.ts`: `export function errorForStatus(service: string, status: number, body: Buffer, known: Readonly<Record<string, string>>): ServiceCallError`; `export function errorForTransport(service: string, error: unknown): ServiceCallError`.
- `retry-policy.ts`: which failures are repeated, and the schedule `[200, 1000]` for `retryDelayMs`.
- `observe.ts`: `export function reportServiceCall(outcome: ServiceCallOutcome): void`, the one place that logs; E7 adds the dev console record here. `ServiceCallOutcome` holds `service`, `method`, `path` (the template), `status`, `code`, `problem`, `attempts`, `durationMs`, `requestId` (the last `webhook-id`), `organizationId`, `actorUserId`.
- `src/shared/lib/outbound/retry.ts`: no change. T7 added the parser as `parseRetryAfter(value, now)`, so there is no `retryAfterSecondsFrom`; behavior 25 is covered by `parse-retry-after.test.ts`.
- `index.ts` exports `defineExternalService`, `ServiceCallError`, `ServiceRequestError` and the public types.

Defaults: `timeoutMs` 10,000 for the whole call, with retries and DNS; `maxResponseBytes` 1,048,576; connect timeout 5,000. A call's `timeoutMs` can only lower the service's value.

### Behaviors

"Server" is a real HTTP server on `127.0.0.1` started by the test; the operator policy allows loopback, so no test-only override exists. Time and random values are fixed.

1. `call` from an `OrgContext`, `GET /v1/reports/{reportId}`, response schema `z.object({ id: z.string() })`, server answers `200` `{"id":"r-1","extra":true}` -> `{ id: "r-1" }`. The server received `accept: application/json`, and headers that verify with `SECRET-A` for the path it received.
2. `POST` with a body and `idempotencyKey: "create-report-1"` -> `content-type: application/json`, header `idempotency-key: create-report-1`. With `null` -> no such header.
3. Type tests (`@ts-expect-error`): `call` without a caller; a `POST` without `idempotencyKey`; a `GET` with a `body`; a call without `response`.
4. Inside `runInOrganizationScope(ORG-1, …)`, a caller with `ORG-2` -> `ServiceRequestError` `caller belongs to another organization than the running job`, nothing sent. A caller with `ORG-1` -> sent.
5. In a system job (no organization scope), `call` with `{ organizationId: ORG-1, actorUserId: null, serviceMode: false }` -> sent, with `organizationId` `ORG-1` and a system actor.
6. Two callers, `ORG-1` and `ORG-2`, one after the other on one service -> each request carries its own organization.
7. Status mapping, `[status, code, retryable]`: `404` `core.external-not-found` `false`; `409` `core.external-conflict` `false`; `429` `core.external-busy` `true`; `400`, `401`, `403`, `422` `core.external-rejected` `false`; `500`, `502`, `503` `core.external-unavailable` `true`; `504` `core.external-timeout` `true`; `302` `core.external-bad-response` `false`.
8. Transport mapping: `dns`, `connect`, `tls`, `blocked-address` and an error without a `code` -> `core.external-unavailable`, retryable; `timeout` -> `core.external-timeout`, retryable; `response-too-large` -> `core.external-bad-response`, not retryable. The `ServiceCallError` never has a `cause`.
9. `200` with `<html>`, an empty body, or JSON that does not match the schema -> `core.external-bad-response`. With `response: null`, `204` and `200` with any text -> `undefined`.
10. Known errors: `errors: { "quota-exceeded": "reports.quota-exceeded" }` and `422` `{"error":{"code":"quota-exceeded","message":"secret text"}}` -> code `reports.quota-exceeded`, not retryable, and `secret text` appears in no error and no log. An unknown code, the code `constructor`, or a body that is not JSON -> `core.external-rejected`. `401` with a known code -> still `core.external-rejected`. `503` with a known code -> that code, still retryable.
11. `GET`, server answers `503`, `503`, `200` -> success after three requests, with waits of 200 ms and 1,000 ms (`random: () => 0.5`). Three different `webhook-id` values and a new timestamp each time.
12. `GET` with `503` every time -> three requests, then `core.external-unavailable`. `500` or `404` -> one request.
13. `POST` with a key -> repeated as in behavior 11, with the same `idempotency-key` and the same body. `POST` and `DELETE` with `null` -> one request, also after a refused connection.
14. `429` with `Retry-After: 2` -> the next request after 2,000 ms. With `Retry-After: 60` -> fails at once with `core.external-busy`, without waiting.
15. Inside `runInJobScope`, `GET` with `503` -> one request.
16. `timeoutMs: 10000` and a server that never answers -> `core.external-timeout` after 10,000 ms, one request. With `attemptTimeoutMs: 2000` -> requests at 0, 2,200 and 5,200 ms, then the error at 7,200 ms.
17. A call with `timeoutMs: 3000` on a service of 10,000 -> ends after 3,000 ms. With 20,000 -> after 10,000 ms.
18. An organization job's `ctx.signal` aborts with a `JobTimeoutError` during a request -> the call rejects with that same object and the socket closes. The same for `request.signal` in `callAsSystem`, and for an abort during a wait between attempts: no further request.
19. `callAsSystem("nightly cleanup", …)` -> context with `organizationId: null` and the reason. A blank reason -> `ServiceRequestError`.
20. The env is not read when the declaration is loaded; it is read on the first call. `env: () => null` -> `core.external-unavailable`, `retryable: false`, nothing sent, one error log with `problem: "not-configured"`.
21. `previousSecret` set -> two signatures, current first.
22. Logs: a failed call gives exactly one line, `[SERVICE] Call failed`, with `service`, `method`, `path: "/v1/reports/{reportId}"`, `status`, `code`, `problem`, `attempts`, `durationMs`, `requestId`; level `warn`, or `error` for `401`, `403` and `not-configured`. A successful call and an aborted call -> no line. In no case does the log contain the filled path, the query, the body, a header, the response text or a resolved address (search the captured output for planted values).
23. With an active trace -> the request has the `traceparent` of `activeTraceContext()`. Without one -> no such header.
24. Definition id `Reports`, `""` or `reports/x` -> `ServiceRequestError` when declared.
25. `parseRetryAfter`: `"120"` -> `120`; `"Tue, 22 Dec 2026 09:01:00 GMT"` at `2026-12-22T09:00:00Z` -> `60`; a date in the past -> `0`; `"soon"` or `undefined` -> `undefined`.
26. `src/shared/lib/external-services/index.ts` exports exactly `defineExternalService`, `ServiceCallError` and `ServiceRequestError` (runtime names).
27. Two calls of two organizations at the same time on one service -> each request has its own context, idempotency key, `webhook-id` and signature, and each call gets its own answer, also when the answers come in the reverse order.
28. Inside `runInOrganizationScope(ORG-1, …)`, `callAsSystem("nightly cleanup", …)` -> `ServiceRequestError` `a job of an organization cannot call a service as the system`, nothing sent, no log line. In a system job (`runInJobScope` without an organization scope) -> sent.
29. A schema whose transform or refinement throws (`BigInt("secret text")`), sync or async -> `core.external-bad-response`, one log line, and `secret text` in no error, `cause` or log.
30. A write with `idempotencyKey: null` that fails in any way (a refused connection, a timeout, `dns`, `tls`, `blocked-address`, `429`, any `5xx`) -> the same code as before, but `retryable: false`, so a job does not send it again. With a key, and for `GET`, `retryable` stays as in behaviors 7 and 8.
31. `timeoutMs`, `attemptTimeoutMs` or `maxResponseBytes` of `0`, `-1`, `1.5`, `NaN`, `Infinity` or `2147483648` in the declaration -> `ServiceRequestError` `timeoutMs must be a whole number from 1 to 2147483647` (with the name of the field) when declared; `2147483647` is accepted (a longer Node timer fires after 1 ms). A call's `timeoutMs` -> the same error, nothing sent.
32. A body that JSON cannot hold (a circular object, a `BigInt`, a function) -> `ServiceRequestError` `the body cannot be sent as JSON`, without a `cause` and without a property name of the body; nothing sent.
33. `problem` in the log for a `2xx` answer that cannot be used: `not-json` for a body that is not JSON, `schema-mismatch` for one that does not match or whose transform throws. The issues of the schema are not logged, because they can quote the response.
34. A `ServiceRequestError` in a job is final: `toProcessorError` -> `UnrecoverableError`, and the in-memory runtime makes one attempt. It is a mistake in the code, and a repeat cannot help.
35. A caller without a usable identity is refused and nothing is sent. A blank `organizationId` (`"  "`) -> `ServiceRequestError` `A call on behalf of a caller needs an organizationId`. A blank `userId` in an `OrgContext` or a blank `actorUserId` in a job origin (`""`, `"  "`) -> `ServiceRequestError` `A call on behalf of a user needs a user id`. A job origin that also has `userId: undefined` is still a job origin: the actor is its `actorUserId`.
36. In a request with an organization (`currentRequestOrganization()` is `ORG-1`), a caller of `ORG-2` -> `ServiceRequestError` `caller belongs to another organization than the request`, nothing sent. The same caller inside `withoutTenantScope` or `runForOrganization("ORG-2", …)` -> sent. No organization in the request (a script, a page before sign-in) -> sent. `security.requestTenantGuard` does not change it: this API is new, so there is no old code to warn about. `callAsSystem` works in a request.

Behaviors 29 to 34 come from the review of E5. Behavior 30 makes D2 (`null` means "never repeat this call") hold in jobs too; the "retries" column of the table in D7 is about calls that may be repeated.

A job that times out in the middle of a write with a `null` key still runs again by the rules of the job, as it does after a crash of the worker. The guide (E8) says it: a write from a job needs a key. `attempts: 1` stops the repeat after a timeout, but not after a crash (`maxStalledCount: 1`).

Decided while writing the tests:

- **Time and random values.** The client has no test option. It reads time only through the global `Date` (or `performance`), waits with one global `setTimeout` of exactly the delay from `retryDelayMs`, and leaves `random` to its default `Math.random`. No `AbortSignal.timeout` and no `node:timers/promises`: fake timers do not reach them. The tests fake these globals and keep real sockets.
- The client itself repeats only the transport problems `connect` and `timeout` (D8). `dns`, `tls` and `blocked-address` stay `retryable: true` for a job, but the client does not repeat them.
- A wait that would use up all the remaining time does not fit: the call fails at once.
- Known errors are ignored for `403` as well as `401`, because D7 gives both the same meaning. A `503` with a known code is still repeated.
- `problem` in the log is the `SafeFetchErrorCode`, `not-configured`, or one of the two values of behavior 33; it is empty for an error status. A call that was never sent has `attempts: 0` and no `requestId`. The organization and the actor are in `ServiceCallOutcome`, not in the log line.
- `request.signal` works together with the signal of a job context: the first abort wins. A signal that is already aborted sends nothing. No listener and no timer is left when a call ends.

### Mutations to kill

- The scope check removed -> 4, 28. A retry allowed for a `null` key, for `500`, or in a job -> 12, 13, 15. The same `webhook-id` on a retry -> 11. A row of either mapping changed -> 7, 8. The schema result not used (raw JSON returned) -> 1, 9. `Object.hasOwn` replaced by a plain lookup -> 10. Known errors applied to `401` -> 10. The wait not compared with the time left -> 14. `Math.min` changed to `Math.max` -> 17. The filled path logged -> 22.

Done when: behaviors pass, `npm run verify` is green (the worker graph test included), and `gato-security-review` reports no finding.

How to verify yourself: `npm run test -- src/shared/lib/external-services src/shared/lib/outbound`.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; `npm run test:mutation:gate`; the `gato-code-review` and `gato-security-review` skills.

## E6. Test fake

**Branch:** `feat/external-services-e6-fake` · Depends on: E5 · Status: done · Who: senior · Estimate: 1 day

Why: if module authors mock the whole client, nobody tests the signature, the validation or the error mapping. The fake replaces only the network. It is shaped like `captureMail` (`src/shared/lib/mail/testing.ts:23`). Spec D10.

Versions: none (integration branch).

Seams:

- `src/shared/lib/external-services/testing.ts`:
  - `export type ServiceAnswer = { status: number; json?: unknown; text?: string; headers?: Record<string, string> } | { failure: SafeFetchErrorCode }`.
  - `export interface RecordedServiceCall { method: OutboundMethod; path: string; params: Record<string, string>; query: Record<string, string[]>; body: unknown; idempotencyKey: string | null; context: ServiceContext }`; `path` is the template.
  - `export interface ServiceFake { on(method: OutboundMethod, path: string, answer: ServiceAnswer | ((call: RecordedServiceCall) => ServiceAnswer)): void; readonly calls: readonly RecordedServiceCall[]; clear(): void; restore(): void }`.
  - `export function fakeExternalService(service: ExternalService): ServiceFake`.
- `src/shared/lib/external-services/transport-override.ts`: the replacement per service id, following `src/shared/lib/mail/tap.ts`. While a fake is active, the client uses the URL `http://service.test` and `SECRET-A` instead of the module's env, and does not wait between attempts.
- An example module test in `src/shared/lib/external-services/__tests__/example-module.test.ts`: a query, a command and a job against one fake. E10 copies from it.

### Behaviors

1. `fake.on("GET", "/v1/reports/{reportId}", { status: 200, json: { id: "r-1" } })` and a call with `reportId: "r-1"` -> the value; `fake.calls` holds one entry with `path: "/v1/reports/{reportId}"`, `params: { reportId: "r-1" }`, `context.organizationId: ORG-1`.
2. No env variables set, no network -> it works.
3. An answer that does not match the schema -> `core.external-bad-response`; `{ failure: "timeout" }` -> `core.external-timeout`. The real mapping runs.
4. The fake verifies every request with `verifyWebhook` and the canonical text. A client that signs with a different secret (forced in the test) -> the call throws `fake reports: the signature does not verify`.
5. A call without a registered answer -> throws `fake reports: no answer for GET /v1/other`, and `restore()` throws the same text. So the test fails even when a command caught the first error.
6. An answer function sees the call: for `ORG-1` it returns one report, for `ORG-2` none -> an isolation test with two organizations reads two different results.
7. `503` then `200` (a function that counts) on a `GET` -> success, two entries in `calls`, and no real waiting.
8. A second fake for the same service without `restore()` -> `a fake for reports is already active`. Fakes for two services work at the same time. After `restore()` the real transport is back. `clear()` empties `calls` and keeps the answers.
9. Production code that imports `testing.ts` -> an architecture test fails with `<file> imports the fake of external services; only tests may use it` (`findServiceFakeViolations(root)` in `scripts/lib/architecture/service-fake-imports.ts`). `transport-override.ts` may be imported only by the client and by `testing.ts`; any other production import fails with the same message.
10. Every error the fake raises itself (a missing answer, a signature that does not verify, an answer function that throws) reaches the caller unchanged, not as a `ServiceCallError`, and `restore()` throws the first of them again. A command that catches errors cannot hide a broken test.
11. A second `on` for the same method and path replaces the first answer.

### Mutations to kill

- Signature check skipped -> 4. The unregistered call not remembered for `restore()` -> 5. The override shared between services -> 8.

Done when: behaviors pass, `npm run verify` is green, and the example reads like something to copy.

How to verify yourself: `npm run test -- src/shared/lib/external-services`.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill.

## E7. "Services" tab in the dev console (can be dropped)

**Branch:** `feat/external-services-e7-devtools` · Depends on: E5 · Status: done · Who: junior with senior review · Estimate: 1 day

Why: a developer sees which calls a request made, how long they took and why one failed, without reading logs. Spec D10; the first task to drop when time is short.

Versions: none (integration branch).

Seams (the Mail tab is the model for each file):

- `src/shared/lib/devtools/kinds.ts`: `export interface ServiceCallEntryData { service: string; method: string; path: string; status: number | null; code: string | null; problem: string | null; attempts: number; durationMs: number; requestId: string | null; organizationId: string | null; actorUserId: string | null }`.
- `src/shared/lib/external-services/observe.ts`: `devtoolsProbe.record("devtools.service-call", …)` for successful and failed calls.
- `src/features/devtools/contracts/views/services.ts`: `export function buildServiceRows(entries: readonly DevtoolsEntry[]): ServiceRow[]`, newest first, skipping entries of another shape.
- `src/features/devtools/components/services-tab.tsx` (`"use client"`), `src/features/devtools/devtools.ts` (id `devtools.services`, priority `70`, label `Services`, kinds `["devtools.service-call"]`), `extension-points.json`, `i18n/{en,pl}.json`; then `npm run gato -- generate`.

### Behaviors

1. A successful `GET` for `ORG-1` -> one entry with `status: 200`, `code: null`, `attempts: 1`, `path: "/v1/reports/{reportId}"`. A failed one -> `code: "core.external-busy"`, `status: 429`. A service without configuration -> `code: "core.external-unavailable"`, `problem: "not-configured"`; the tab shows the problem next to the code, because one code has several causes.
2. The entry has no filled path, query, body, header or secret.
3. No dev console installed (production, worker) -> nothing recorded, the call works.
4. `buildServiceRows`: two entries with `seq` 1 and 2 -> 2 first; an entry with `data: null`, an array or a missing `service` -> skipped.
5. The tab with no rows -> `No service calls in this request` (`en`), `Brak wywołań usług w tym żądaniu` (`pl`). A system call -> `System call`. An error code is shown in an element with `role="alert"`. The ids have labels, because three bare UUIDs cannot be told apart: `Organization: …`, `User: …`, `Request: …` (`en`), `Organizacja: …`, `Użytkownik: …`, `Żądanie: …` (`pl`); a missing id has no label.
6. `devtoolsTabs` holds `devtools.mail` and `devtools.services`. The existing test that expects exactly one tab (`src/features/devtools/__tests__/devtools-mail-registration.test.ts:15`) and `module.test.ts`, which checks the exact extension points, are updated by `test-writer`.

### Mutations to kill

- The shape check loosened -> 4. Sort order reversed -> 4. Only failures recorded -> 1.

Done when: behaviors pass, `npm run verify` is green, and light and dark screenshots of the tab (`gato-ui-screenshots`, `/en`) are on the pull request.

How to verify yourself: `npm run test -- src/features/devtools`; then `npm run dev:local`, a temporary page that calls a service, and the tab in the console.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill.

## E8. ADR, ADR-66 amendment, skills, `AGENTS.md`

**Branch:** `docs/external-services-e8-adr` · Depends on: E5, E6 · Status: done · Who: junior with senior review · Estimate: 1 day

Why: several rules cannot be checked by a test: a call inside a transaction, a write before the service mode confirmation. Reviewers and agents must find them. Spec D5, D9, D14.

Versions: none (integration branch).

Seams:

- `docs/adrs/<next free number>-modules-call-their-own-backend-through-one-signed-client-with-a-required-caller.md` from `docs/adrs/TEMPLATE.md`, and its line in `docs/adrs/README.md`. ADR-106 belongs to webhooks, and other open plans may take 110 and later, so choose the number when merging. Content: D1 to D13 in short, the rejected alternatives, and three costs: the operator policy uses the system DNS lookup on the shared thread pool (finding 1), the response is not signed, and jobs do not report impersonation.
- `docs/adrs/66-*.md`: section "Amendment: external services" with the spec's sentence: "and services declared by an installed module, only at the URL in that module's documented env variable". It goes after the webhooks amendment.
- `AGENTS.md`: one Task Router row, "Call an external backend service", pointing to `src/shared/lib/external-services/` and the docs guide. Do not run Prettier on this file; the instruction budget test must stay green.
- `.agents/skills/gato-code-review/SKILL.md`: in "Data and organizations", the caller comes from `getOrgContext()`, `requireModuleAccess()`, a job's `ctx`, or an API key's context, never from input; `callAsSystem` needs a real reason; no service call inside `prisma.$transaction`; an idempotency key comes from the form, the row or `ctx.jobId`, never from `ctx.attempt`; deleting an organization reaches the service. In "Service mode", a hand-written action calls `assertServiceModeConfirmed` before the service call.
- `.agents/skills/gato-security-review/SKILL.md`, step 9: a URL from env goes through `defineExternalService`, a URL from a user through `safeFetch`, and nothing else calls `fetch` on the server.

### Behaviors

1. `npm run gato -- doctor --agents` -> passes.
2. `AGENTS.md` contains `src/shared/lib/external-services/`. The code review skill contains `defineExternalService`, `callAsSystem` and `prisma.$transaction`. The security review skill contains `defineExternalService`.
3. ADR-66 contains `Amendment: external services`, and its earlier text is unchanged.

### Mutations to kill

- None (documentation). The reviewer checks that every rule in the ADR names the test that holds it, or says that no test does.

Done when: the documents are merged into `feat/external-services` and `npm run verify` is green.

How to verify yourself: read the ADR next to spec D1 to D13; run `npm run gato -- doctor --agents`.

Gates: `npm run verify`; the `gato-code-review` skill.

## E9. Versions, release note, reviews, PR to `main`

**Branch:** `chore/external-services-e9-release` · Depends on: E1 to E8 (E7 unless dropped) · Status: in progress · Who: junior with senior review · Estimate: 0.5 day

Why: an integration branch bumps versions once (ADR-87).

Versions: see "Versions" below.

Seams: the manifests and package files of the version table. New files need no manifest entry: `core` already owns `src/shared/**`, `src/features/devtools/**`, `src/__tests__/architecture/**`, `scripts/**`, `src/app/messages/**` and `packages/env/**`. The pull request description carries the release note: the client and its fake; the env helper; seven new core error codes; `handleCommandError` and jobs understand `ServiceCallError`; a project with its own locale gets the new messages in English on update and should translate them; the default install still calls nothing new.

### Behaviors

1. `npm run gato -- generate` -> no diff; `npm run gato -- doctor --files` -> clean.
2. A project created from this branch without a declared service -> `npm run verify` is green there, and it starts with no new env variable.
3. `gato-security-review` on the whole branch -> no open finding of severity high or critical.
4. The sealed egress check -> the same result as on `main`.

### Mutations to kill

- None (release task); `npm run test:mutation:gate` passes.

Done when: the pull request to `main` is open with all checks green, and a human approves it.

How to verify yourself: `npm run verify`; `npm run test:integration`; `npm run test:mutation:gate`.

Gates: the three commands above; the `gato-code-review` and `gato-security-review` skills.

## E10. Guide "A module with an external backend"

**Repository:** `webamigos/gatojs-docs`, branch `docs/external-backend` · Depends on: E4 for the draft, the E9 release for publishing · Status: todo · Who: senior (needs Python) · Estimate: 2.5 days

Why: half of the feature runs in somebody else's Python service. The guide is the only place where that half is specified. Spec, "Guide outline".

Read that repository's `AGENTS.md` first. It documents only released features, so the pull request stays a draft until the release is out. Its text has no plan names, task numbers or decision numbers.

Files:

- `guides/external-backend.mdx`: the 13 sections and the closing checklist of the spec's outline.
- `docs.json`: `guides/external-backend` right after `guides/build-a-feature`.
- Links from `guides/build-a-feature.mdx` and `modules/jobs.mdx`; an entry in `release-notes.mdx`.

Points that need care:

- **One env per process.** The app and the worker both need the three variables.
- **Verification in Python:** `standardwebhooks` 1.1 or later, `Webhook(secret).verify(text, headers, json_parse=False)`, one object per accepted secret. The text is rebuilt from the method, `raw_path`, the query string, the headers and the raw body.
- **`raw_path` is optional in ASGI.** The service refuses a request without it instead of guessing from the decoded path.
- **A proxy that strips a prefix** breaks the signature. Show how to add the prefix back before verifying.
- **Order:** signature first, then decode the context, then check `v` and `service`.
- **Error body:** `{"error":{"code":"…"}}`. FastAPI's own errors use `detail`, so show the exception handler.
- **Organization deletion:** the job calls with a `JobOrigin` that names the deleted organization (finding 6), so the handler still takes the organization from the context.
- **Unknown results:** after a timeout or a bad response to a write, the service may have done the work.
- **Timeouts:** explain `timeoutMs` and `attemptTimeoutMs`, and that a slow operation belongs in a job.

### Behaviors

Run the Python code from the page in a clean virtual environment (Python 3.10 or later), exactly as printed:

1. The test vector of this plan, rebuilt from a request -> accepted with `SECRET-A` when the clock is set to `1797930000`; refused at `1797930301`.
2. The vector with one change (method, path, query, `gato-context`, `idempotency-key` or body) -> `401`.
3. A request signed for the service `billing` -> `401`. A context with `v: 2` -> `401`.
4. A route added without any extra code -> an unsigned request gets `401`.
5. Two organizations: a request with the context of `ORG-1` for a report of `ORG-2` -> `404`.
6. The same idempotency key with the same body twice -> one row and the same answer. With another body -> `409`. The same key from `ORG-2` -> its own row.
7. The TypeScript examples compile in a project created with the released version, and one real call from that project to the running service succeeds.

### Mutations to kill

- None in this repository. The reviewer removes one line of the canonical text from the Python code and sees behavior 2 fail.

Done when: the page is published with the release, a developer who did not write it has followed it from start to finish, and the link from `AGENTS.md` works.

How to verify yourself: `mint validate` and `mint broken-links`; then the Python checks above.

Gates: the checks of the gatojs-docs repository.

## Versions (the one bump, in E9)

One bump, on top of `feat/tenant-guard`.

| Package or module             | From           | To        | `requiresCore` | Why                                                                        |
| ----------------------------- | -------------- | --------- | -------------- | -------------------------------------------------------------------------- |
| core                          | 0.81.0         | 0.82.0    | -              | the client, its fake, the codes, the shared transport, the dev console tab |
| `@gatojs/env`                 | 0.8.0          | 0.9.0     | -              | `externalServiceEnvSchema`, `readExternalServiceEnv`                       |
| `jobs`                        | 0.15.2         | 0.15.3    | `>=0.82.0`     | `toProcessorError` imports `ServiceCallError` from core                    |
| other modules                 | -              | unchanged | unchanged      | no shipped file changed                                                    |
| `gatoFormat`                  | 24             | unchanged | -              | no generated shape or manifest field changes                               |
| `gato-cli`, `create-gato-app` | 0.40.0, 0.6.13 | unchanged | -              | no change in these packages                                                |

## Not in this plan

- `impersonatedBy` in `JobOrigin` and the job envelope: the separate task that the spec asks for in D6 and open question 4. Audit rows need it as well. It still has to be created in the backlog.
- Everything in the spec's "Non-goals".

## Open questions

None for the owner. The findings above are settled inside the accepted decisions.
