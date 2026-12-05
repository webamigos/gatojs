# Command error codes: translated command results

Date: 2026-12-05 · Status: draft (ClickUp 86bd8mrdy / DEV-946). Drafted by an agent for the owner; no question could be asked, so every
decision is marked `Decided by: recommendation (owner to confirm)`.
Base: `origin/main` at `5560d80e` (GatoJS `0.83.0`, `core` module `0.60.8`, `api-keys` `0.7.1`, `uploads` `0.8.2`, `jobs` `0.8.4`).
The plan is [`2026-12-05-command-error-codes.md`](../plans/2026-12-05-command-error-codes.md).

## Problem

Commands return fixed Polish text in `OperationResult.error` (`toast.error(result.error)`), so a user on the English site sees Polish
errors (invite user, change password, accept invitation, API keys, uploads). The user-suspension work (PR #239) solved it for the
`users` ban commands only, with a module-local `translateResult` that turns an i18n key into text on the server.
This spec generalizes that into one mechanism for every command, with a migration path for projects that have their own commands.

## Goals

1. A command failure carries a stable, machine-readable `code`; the same failure shows `pl` text on the Polish site and `en` text on the English site.
2. One mechanism for core, optional modules and project commands: no per-module `translate*Result` function.
3. Existing UI code (`toast.error(result.error)`) keeps working unchanged; existing project commands that return plain text keep working.
4. Command tests assert codes; the translation is tested once per language, in the shared resolver.
5. The service-mode confirmation error ("Potwierdź zmianę w trybie serwisowym") is translated by the same mechanism.
6. A guard test stops new Polish literals from entering command code.

## Non-goals

- better-auth API texts that are not command results: `forbidden(...)` in `src/shared/lib/auth/admin-access.ts` (5 literals), `APIError` in
  `src/features/auth/services/signup-policy.ts`, the banned-user text in `src/shared/lib/auth/index.ts`, `single-org-guard.ts`, the invitation
  hook text in `src/features/organizations/services/signup-membership.ts`. They are HTTP API responses read through `authClient`; follow-up (D6).
- Email subjects and bodies (`src/shared/lib/mailer.ts`, `src/app/emails/*`): separate concern (mail locale).
- Query functions and page-level errors (`NoOrganizationError`, `ModuleDisabledError` pages).
- Moving `success`/`data` to a discriminated union (a larger, breaking type change; D1 alternative c).
- A codemod for project commands (follow-up; the migration guide is manual, D8).

## Current state

| Claim                                                                                                                                                                                                                                                  | Status   | Evidence or correction                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OperationResult<T>` is `{ success: boolean; data?: T; error?: string }`                                                                                                                                                                               | verified | `src/shared/types/common.ts`                                                                                                                                                       |
| 20 non-test files reference `OperationResult` (16 command or UI files plus the shared types, error handling and command runner)                                                                                                                        | verified | `grep -rl OperationResult src packages` excluding `__tests__`                                                                                                                      |
| `handleCommandError(error, defaultMessage)` is used in 6 files: 4 commands plus `error-handling.ts` and `run-command.ts`                                                                                                                               | verified | `enter-organization-command.ts`, `change-password-command.ts`, `impersonation-commands.ts`, `update-account-name-command.ts`                                                       |
| `handleCommandError` returns `error.message` for a `DomainError`, else the caller's default message, so the text is whatever the throw site wrote                                                                                                      | verified | `src/shared/utils/error-handling.ts`                                                                                                                                               |
| `defineCommand` has `failureMessage`, `deniedMessage?`, `invalidInputMessage?` (all strings), plus `translateResult?` (added by PR #239)                                                                                                               | verified | `src/shared/lib/commands/define-command.ts`                                                                                                                                        |
| `runCommand` applies `translateResult` to the result after `handleCommandError`, so thrown `DomainError`s are translated too                                                                                                                           | verified | `src/shared/lib/commands/run-command.ts` (`runCommand`)                                                                                                                            |
| `translateResult` exists because the architecture test `server-entrypoints-guard.test.ts` rejects a `"use server"` function that wraps `runCommand`                                                                                                    | verified | PR #239 task notes; `translateResult` is used only by `ban-user-command.ts` and `unban-user-command.ts`                                                                            |
| `translateUsersResult` resolves a key with `getTranslations("users")` in the request locale and passes any non-key text through unchanged                                                                                                              | verified | `src/features/users/services/commands/translate-users-result.ts`                                                                                                                   |
| That a server action sees the page's locale (`getTranslations` without a locale argument)                                                                                                                                                              | assumed  | proven by T1 (integration/component test with a mocked `next-intl/server`) and T6 (e2e on `/en`)                                                                                   |
| 20 command files under `src/features/*/services/commands/` (non-test) and 10 `defineCommand(` calls                                                                                                                                                    | verified | `ls`, `grep -rn "defineCommand(" src/features`                                                                                                                                     |
| 34 Polish string literals in `src/features/*/services`, `src/features/*/contracts`, `src/shared/lib`, `src/shared/utils` (non-test)                                                                                                                    | verified | grep for Polish diacritics in string literals; 16 files                                                                                                                            |
| Of those, 24 sit in 11 command files plus `service-mode.ts` (core), the rest in better-auth hooks, mailer and `admin-access.ts`                                                                                                                        | verified | per-file counts: account 3, api-keys 4, change-password 2, update-timezone 3, accept-invitation 3, enter-organization 1, uploads 2, invite-user 4, impersonation 1, service-mode 1 |
| `jobs` commands (`run-now`, `retry-job`) return English literals (`"Could not run the schedule"`), so they are not locale-aware either                                                                                                                 | verified | `src/features/jobs/services/commands/run-now-command.ts:23`, `retry-job-command.ts:22`                                                                                             |
| The service-mode error is `ServiceModeConfirmationError extends DomainError` with Polish text; `translateUsersResult` passes it through unchanged in both locales                                                                                      | verified | `src/shared/lib/auth/service-mode.ts:11`; suspension plan "Service mode, stated once"                                                                                              |
| `useServiceModeAction().run` returns `TResult \| null` (`null` = cancelled) and renders the confirmation dialog with its own `serviceMode` messages; it never reads `error`                                                                            | verified | `src/shared/components/service-mode/use-service-mode-action.tsx`                                                                                                                   |
| UI shows `result.error` directly in at least 8 components (`organization-timezone-form`, `change-password-form`, `account-name-form`, `api-keys-manager`, `invite-user-dialog`, `accept-invitation-button`, `org-switcher`, `enter-organization-list`) | verified | grep `result.error` in `src/features/**/components`                                                                                                                                |
| Each module's messages are a namespace named after the module (`getTranslations("users")` reads `src/features/users/i18n/{pl,en}.json`)                                                                                                                | verified | `translate-users-result.ts`; `src/features/*/i18n/`                                                                                                                                |
| The `users` module already stores 14 error keys as flat `error-*` entries and Zod schema messages as the same keys                                                                                                                                     | verified | `src/features/users/contracts/user-suspension.messages.ts`                                                                                                                         |

## Decisions

Rule for every decision: user-visible messages are i18n keys with `pl` and `en` text (the table is in the plan), not literals in code.

### D1. Shape of `OperationResult`

Alternatives: (a) keep `error?: string` and add `code?: string`; (b) replace `error` with `error?: { code: string; message?: string }` (ticket example);
(c) make `OperationResult` a discriminated union `{ success: true; data } | { success: false; code; error }`.
Recommendation: (a). It is additive: every `result.error` reader and every project command that returns `{ success: false, error: "text" }` compiles and behaves as before;
`code` is what tests and programmatic callers use; `error` is always human text for the current locale (D2). (b) breaks all 8+ UI readers and all project code at once;
(c) is the right long-term type but a breaking change across the same surface and out of scope.
Decided by: recommendation (owner to confirm)

### D2. Where the code becomes text

Alternatives: (a) on the server, in `runCommand`, by one shared resolver in core that fills `error` with the text for the request locale (generalizing `translateResult`);
(b) on the client, every component maps `result.code` with `useTranslations`; (c) keep per-module `translateResult` functions.
Recommendation: (a). The UI keeps `toast.error(result.error)` with no change; no component can forget to translate; a project's server-side callers still get a code. The cost is that
the server needs the request locale: the suspension plan already depends on this and T1 and T6 prove it. (b) needs a change in every component and every project; (c) is the duplication we want to remove.
`translateResult` stays as an optional override that runs after the default resolver (backward compatible), and `translateUsersResult` is deleted (T2).
Decided by: recommendation (owner to confirm)

### D3. Code format and where the text lives

Alternatives: (a) `<module>.<kebab-name>` (for example `organizations.invitation-invalid`) resolved to key `errors.<kebab-name>` in the namespace `<module>`; (b) dotted by command (`organizations.accept-invitation.failed`);
(c) flat keys with an `error-` prefix as in `users` today.
Recommendation: (a). The prefix is the owning module, which already names the i18n namespace and the `command.module` field, so the resolver needs no registry. A shared code uses the `core` prefix and the new `core` namespace
in `src/app/messages/{pl,en}.json`. `defineCommand` rejects (at definition time) a code whose prefix is not `command.module` or `core`, the same way `hasModulePrefix` guards command keys. The 14 `users` keys move under `errors`
(`error-ban-failed` -> `users.ban-failed`; the `error-name-required` and `error-invalid-email` form keys are not command results and stay).
Decided by: recommendation (owner to confirm)

### D4. How a command declares and throws a code

Alternatives: (a) new `defineCommand` fields `failureCode`, `deniedCode?`, `invalidInputCode?(error)`, `DomainError` takes a code (`new DomainError(code)` with `code` set, message = the code), `handleCommandError(error, defaultCode)`, and
inline failures use `failure(code)`; the old string fields stay accepted; (b) only change the Polish literals to English literals and keep one language; (c) throw a new `CodedError` class and keep `DomainError` for text.
Recommendation: (a). One error class, one result helper. `failure(code)` is a new tiny helper in `src/shared/lib/commands/` returning `{ success: false, code, error: code }`; the resolver replaces `error` with text. Legacy: `failureMessage`, `deniedMessage`,
`invalidInputMessage` and `new DomainError("text")` keep working and produce a result without `code` and with the text unchanged (no translation attempted), so project commands do not break. The legacy fields are marked deprecated and removed in a later minor,
announced in the release notes of the T1 version and again one minor before removal. A command that sets both a code and the legacy field uses the code.
Decided by: recommendation (owner to confirm)

### D5. Failure of the translation itself

Alternatives: (a) log an error and return the code as `error` (what `translateUsersResult` does today with a key); (b) throw; (c) return a fixed English "Something went wrong".
Recommendation: (a) for a missing message or a failing `getTranslations`; plus a unit test that every code declared in the repository exists in both `pl.json` and `en.json` (a missing key is a test failure, not a runtime surprise).
Decided by: recommendation (owner to confirm)

### D6. API-only texts (better-auth hooks, `admin-access.ts`, banned-user text)

Alternatives: (a) leave them Polish, out of scope, list a follow-up; (b) translate them too using the request locale in the hook.
Recommendation: (a). They are HTTP API responses, not `OperationResult`; some run with no page request, so the locale is unreliable. The guard test (D9) scopes to command files and names these as allowed, with a justification.
Decided by: recommendation (owner to confirm)

### D7. `useServiceModeAction` and the service-mode error

Alternatives: (a) no change to the hook's contract; `ServiceModeConfirmationError` gets the code `core.service-mode-confirmation-required` and goes through the same resolver; (b) the hook maps error text itself and shows a toast;
(c) the hook translates codes on the client.
Recommendation: (a). The hook already does the only client-side service-mode job (ask, pass the confirmation, return `null` on cancel). Text arrives translated, so the hook stays free of error handling; a confirmation failure is "a stale tab" case
and shows as the translated `error` like any other. A reader of the hook gets one sentence of documentation (docs, not a code comment).
Decided by: recommendation (owner to confirm)

### D8. Backward compatibility and migration path for projects

Alternatives: (a) additive release (new minor), legacy fields and plain-text results keep working, a migration guide and a `gato update` note; (b) a breaking major that removes the legacy fields now; (c) a codemod.
Recommendation: (a). A project command that returns `{ success: false, error: "text" }` or sets `failureMessage` is unchanged and simply remains single-language. The guide ("Translate your command errors") lists the steps: add `errors` keys to the module's
`i18n/{pl,en}.json`, replace `failureMessage` with `failureCode`, throw `new DomainError("<module>.<name>")` or return `failure(...)`, assert `code` in tests; `translateResult` overrides keep working. The core release note and the docs-site upgrade note
(PR to gatojs-docs) carry the same text. `gato update` prints the release note of each version it crosses today; no CLI change is needed (verified in the plan's T6 by reading the update command). A codemod is a follow-up if projects ask.
Decided by: recommendation (owner to confirm)

### D9. Tests, and keeping literals out

Alternatives: (a) command tests assert `code`; a resolver test asserts both texts per code; an architecture test fails on a Polish diacritic in a string literal under `services/commands/` and on `failureMessage` use in repository modules (no allowlist after T5);
(b) a lint rule; (c) nothing.
Recommendation: (a). The architecture test is a ratchet that starts green only after T2..T5 migrate everything, so it is written last (T6) with an empty allowlist; the existing tests that assert Polish text change to assert codes (the implementer does not edit them: the test-writer rewrites them first).
Decided by: recommendation (owner to confirm)

### D10. Versions

Alternatives: (a) `core` minor for the seam (T1) and a core minor/patch per later core task, `api-keys` and `uploads` and `jobs` minors for their messages; (b) one big task and one bump.
Recommendation: (a): `core` `0.60.8` -> next free minor at merge (T1), then the next free patch at merge for T2 and T3; `api-keys` `0.7.1` -> `0.8.0`; `uploads` `0.8.2` -> `0.9.0`; `jobs` `0.8.4` -> `0.9.0`. Every task touches `.gato/state.json` and `gato/modules/*.json`, so tasks run in series; numbers are taken at merge.
Decided by: recommendation (owner to confirm)

## Design summary

- `OperationResult` gains `code?: string`.
- `src/shared/lib/commands/command-errors.ts` (new): `failure(code)`, `resolveCommandResult(result)` (default `translateResult` step), code-prefix validation.
- `runCommand` calls `resolveCommandResult`, then the command's optional `translateResult` override.
- `handleCommandError(error, defaultCode)` reads `code` from a `DomainError`, else uses the default; legacy default text is still accepted.
- Messages: `errors` object in each module's `i18n/{pl,en}.json`; `core` namespace in `src/app/messages`.
- Service-mode: `ServiceModeConfirmationError` carries the core code.

## Open questions

1. [open] Should the legacy `failureMessage`, `deniedMessage`, `invalidInputMessage` be removed in the first minor after this one or kept until the next breaking release? Recommendation: keep two minors, remove in the third, announced in each release note.
2. [open] Should `code` be exported as a union type per module (for example `UsersErrorCode`) like `UsersMessageKey` today? Recommendation: yes for repository modules (cheap, typo-proof, tested against the JSON); optional for projects.
3. [open] Translate the invitation hook text (`signup-membership.ts`) and the banned text now, since users see them on the sign-up and sign-in pages? Recommendation: no, follow-up spec; they cross the better-auth boundary (D6).
