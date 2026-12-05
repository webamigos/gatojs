# Command error codes: execution plan

Spec: [`2026-12-05-command-error-codes.md`](../specs/2026-12-05-command-error-codes.md) (decisions D1..D10 and open questions Q1..Q3 taken as recommendations; a different answer changes the named task).
Base: `origin/main` at `5560d80e` (GatoJS `0.83.0`, `core` `0.60.8`, `api-keys` `0.7.1`, `uploads` `0.8.2`, `jobs` `0.8.4`). Task mode: strict (`npm run task:mode`; the repository is always strict).
All code text, test titles and source strings are English; user-facing messages are i18n keys with `pl` and `en` text, and test expectations are the literals of the table below in both languages. Rules: `CLAUDE.md` (no comments except `// WHY:`, no `any`, no nested ternaries).

## Process per task

1. `test-writer` writes the tests from the Behaviors below and shows the red run for the right reason. Existing tests that assert Polish command text are rewritten by `test-writer` to assert `code` (the implementer never edits tests).
2. `.gato/phase` = `implement` in the implementer's worktree; a different agent makes the tests green and reports a wrong test.
3. Phase file removed; `test-reviewer` runs its checklist and `npm run test:mutation:task -- <changed files>` (`src/shared/lib/auth/`, `src/shared/lib/commands/` and `src/features/users/services/`, `src/features/organizations/services/`, `src/features/auth/services/` are critical or security code: every surviving mutant is killed, or proposed to a human for `mutation-gate.json`; an agent never adds an `allowed` entry).
4. Gates: `npm run verify`; `npm run test:integration` for data code; `gato-code-review`.

## Service mode, stated once (applies to T1, T2, T3, T4, T5)

Behavior of service mode does not change: every command keeps `(input: unknown, confirmation?: unknown)` and `assertServiceModeConfirmed` right after the session guard (through `runCommand`, or explicitly in `enterOrganization`-style actions).
Only the error changes: `ServiceModeConfirmationError` carries `code = "core.service-mode-confirmation-required"` and the result text is the translated message of that code. A superadmin in service mode without confirmation, and a confirmation for another organization, both get that code and no Prisma call is made.
`useServiceModeAction().run` is unchanged: `null` still means "cancelled" and a failed confirmation arrives as an ordinary translated `error`.

## Messages and locale, stated once

Codes are `<module>.<kebab-name>`; the text is `errors.<kebab-name>` in the namespace `<module>` (`src/features/<module>/i18n/{pl,en}.json`); `core.*` lives in the new `core` namespace of `src/app/messages/{pl,en}.json`.
Expected values in tests are the literals below, typed in the test, never read from a JSON file or computed.

| Code                                      | pl                                                   | en                                                             |
| ----------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------- |
| `core.service-mode-confirmation-required` | Potwierdź zmianę w trybie serwisowym                 | Confirm the change in service mode                             |
| `core.session-expired`                    | Sesja wygasła. Zaloguj się ponownie.                 | Your session has expired. Sign in again.                       |
| `core.denied`                             | Brak uprawnień                                       | You do not have permission                                     |
| `core.invalid-input`                      | Nieprawidłowe dane                                   | Invalid data                                                   |
| `users.invite-failed`                     | Nie udało się zaprosić użytkownika                   | Could not invite the user                                      |
| `users.invite-email-exists`               | Użytkownik z tym adresem już istnieje                | A user with this address already exists                        |
| `users.impersonation-log-failed`          | Nie udało się zapisać zdarzenia impersonacji         | Could not record the impersonation event                       |
| `users.ban-failed`                        | Nie udało się zawiesić konta                         | Could not suspend the account                                  |
| `users.unban-failed`                      | Nie udało się odwiesić konta                         | Could not restore the account                                  |
| `users.send-reset-failed`                 | Nie udało się wysłać linku do resetu hasła           | Could not send the password reset link                         |
| `users.revoke-failed`                     | Nie udało się unieważnić sesji                       | Could not revoke the sessions                                  |
| `users.reason-required`                   | Podaj powód zawieszenia                              | Enter a reason for the suspension                              |
| `users.reason-too-long`                   | Powód może mieć najwyżej 500 znaków                  | The reason can have at most 500 characters                     |
| `users.impersonating`                     | Zakończ podszywanie się, aby zarządzać kontami       | End impersonation to manage accounts                           |
| `users.user-not-found`                    | Nie znaleziono użytkownika                           | User not found                                                 |
| `users.self`                              | Nie możesz wykonać tej akcji na własnym koncie       | You cannot do this to your own account                         |
| `users.superadmin-target`                 | Konto serwisowe może zmieniać tylko superadmin       | Only a superadmin can change a service account                 |
| `users.already-suspended`                 | Konto jest już zawieszone                            | The account is already suspended                               |
| `users.not-suspended`                     | Konto nie jest zawieszone                            | The account is not suspended                                   |
| `organizations.invitation-invalid`        | Nieprawidłowe zaproszenie                            | Invalid invitation                                             |
| `organizations.sign-in-required`          | Zaloguj się, aby przyjąć zaproszenie                 | Sign in to accept the invitation                               |
| `organizations.accept-failed`             | Nie udało się przyjąć zaproszenia                    | Could not accept the invitation                                |
| `organizations.no-access`                 | Brak dostępu do organizacji                          | You do not have access to this organization                    |
| `organizations.timezone-failed`           | Nie udało się zmienić strefy czasowej                | Could not change the time zone                                 |
| `organizations.timezone-denied`           | Brak uprawnień do zmiany ustawień organizacji        | You do not have permission to change the organization settings |
| `organizations.timezone-invalid`          | Nieprawidłowa strefa czasowa                         | Invalid time zone                                              |
| `account.name-invalid`                    | Podaj imię i nazwisko (od 1 do 100 znaków).          | Enter your full name (1 to 100 characters).                    |
| `account.name-save-failed`                | Nie udało się zapisać imienia i nazwiska.            | Could not save your name.                                      |
| `auth.password-change-failed`             | Nie udało się zmienić hasła. Sprawdź aktualne hasło. | Could not change the password. Check your current password.    |
| `api-keys.create-failed`                  | Nie udało się utworzyć klucza                        | Could not create the key                                       |
| `api-keys.limit-reached`                  | Osiągnięto limit 10 aktywnych kluczy                 | The limit of 10 active keys has been reached                   |
| `api-keys.revoke-failed`                  | Nie udało się unieważnić klucza                      | Could not revoke the key                                       |
| `api-keys.delete-failed`                  | Nie udało się usunąć klucza                          | Could not delete the key                                       |
| `uploads.delete-failed`                   | Nie udało się usunąć pliku                           | Could not delete the file                                      |
| `uploads.delete-denied`                   | Brak uprawnień do usunięcia pliku                    | You do not have permission to delete this file                 |
| `jobs.run-now-failed`                     | Nie udało się uruchomić harmonogramu                 | Could not run the schedule                                     |
| `jobs.run-now-denied`                     | Brak uprawnień do uruchamiania harmonogramów         | You do not have permission to run schedules                    |
| `jobs.retry-failed`                       | Nie udało się ponowić zadania                        | Could not retry the job                                        |
| `jobs.retry-denied`                       | Brak uprawnień do ponawiania zadań                   | You do not have permission to retry jobs                       |

The `users.*` codes replace the flat `error-*` keys of PR #239 (same texts); the `error-name-required` and `error-invalid-email` form keys stay.

## Waves and dependencies

| Wave | Tasks | Notes                                       |
| ---- | ----- | ------------------------------------------- |
| 1    | T1    | core seam; everything depends on it         |
| 2    | T2    | `users` (replaces `translateUsersResult`)   |
| 3    | T3    | `organizations`, `account`, `auth` commands |
| 4    | T4    | `api-keys`                                  |
| 5    | T5    | `uploads`, `jobs`                           |
| 6    | T6    | guard test, docs, ADR, release notes        |

Every task changes `.gato/state.json` and a `gato/modules/*.json` manifest, so the tasks run in series (one open PR at a time, each branched from the merged `main`); only the file sets differ.

## Versions

Bumped the way the previous module releases did: `gato/modules/*.json`, `kit/modules/*.json`, `.gato/state.json`, then `npm run gato -- state sync && npm run gato -- generate`; update version literals in the locked manifest and package tests.
`core` `0.60.8` -> next free minor at merge (T1); T2 and T3 the next free patch each (`users`, `organizations`, `auth`, `account` and `src/shared/**` belong to `core`); `api-keys` `0.7.1` -> `0.8.0` (T4); `uploads` `0.8.2` -> `0.9.0` and `jobs` `0.8.4` -> `0.9.0` (T5); T6 none. Take the next free number at merge, never in a task whose predecessor is not merged.

## T1. Core seam: `code` on results, resolver, service-mode error

**Branch:** `feat/command-error-codes-core` · **Depends on:** none · **Status:** todo · **Versions:** `core` minor.

Seams:

- `src/shared/types/common.ts`: `OperationResult<T>` gains `code?: string`.
- `src/shared/lib/commands/command-errors.ts` (new): `failure(code: string): OperationResult<never>` returning `{ success: false, code, error: code }`; `isCommandErrorCode(value: string, owner: string): boolean` (prefix is `owner` or `core`, then `.` and a kebab name); `translateActionResult` (the same function, exported for `"use server"` actions that do not use `runCommand`); `resolveCommandResult<R extends OperationResult<unknown>>(result: R): Promise<R>` (server-only, `getTranslations` of namespace `<prefix>`, key `errors.<name>`, `core` -> namespace `core`).
- `src/shared/lib/commands/define-command.ts`: new optional fields `failureCode`, `deniedCode`, `invalidInputCode(error: z.ZodError): string`; `failureMessage`, `deniedMessage`, `invalidInputMessage` become optional and `@deprecated`; `defineCommand` throws `CommandError` when a code does not pass `isCommandErrorCode(code, definition.module)` and when neither `failureCode` nor `failureMessage` is set.
- `src/shared/lib/commands/run-command.ts`: `deniedMessage`/invalid-input/failure paths produce `code` when a code field is set; after `handleCommandError` the result goes through `resolveCommandResult`, then `translateResult` when defined.
- `src/shared/utils/error-handling.ts`: `DomainError` gets `code?: string` (`new DomainError(message, options?: { code?: string })`); `handleCommandError(error, defaultCodeOrMessage: string)` returns `{ success: false, code, error: code }` for a coded `DomainError`, `{ success: false, error: error.message }` for a legacy one, and for any other error the default (a `code` when it has the code shape, else plain text).
- `src/shared/lib/auth/service-mode.ts`: `ServiceModeConfirmationError` passes `code: "core.service-mode-confirmation-required"`.
- `src/app/messages/{pl,en}.json`: namespace `core` with `errors` for the four `core.*` codes.

### Behaviors

1. `failure("users.self")` -> `{ success: false, code: "users.self", error: "users.self" }`.
2. `resolveCommandResult({ success: false, code: "core.denied", error: "core.denied" })` with request locale `en` -> `{ success: false, code: "core.denied", error: "You do not have permission" }`; with `pl` -> `error: "Brak uprawnień"`.
3. `resolveCommandResult({ success: false, code: "core.invalid-input", error: "core.invalid-input" })`: `en` -> `"Invalid data"`; `pl` -> `"Nieprawidłowe dane"`.
4. A result without `code` (`{ success: false, error: "Nie udało się zapisać" }`) -> returned unchanged, no translation call (legacy project command).
5. A successful result `{ success: true, data: 1 }` -> unchanged.
6. A code whose message is missing (`{ code: "core.no-such-code" }`) or `getTranslations` throwing -> `error` stays `"core.no-such-code"`, `code` kept, `logger.error` called once with the code.
7. `defineCommand({ key: "users.x", module: "users", failureCode: "organizations.accept-failed", ... })` -> throws `CommandError` ("error code is not owned by module users").
8. `defineCommand` with `failureCode: "core.invalid-input"` for module `users` -> defined. With neither `failureCode` nor `failureMessage` -> throws `CommandError`.
9. `runCommand` with invalid input and `invalidInputCode: () => "organizations.timezone-invalid"` (module `organizations`), locale `en` -> `{ success: false, code: "organizations.timezone-invalid", error: "Invalid time zone" }`; locale `pl` -> `error: "Nieprawidłowa strefa czasowa"`.
10. `runCommand` with a command that throws `new DomainError("x", { code: "core.denied" })` -> `code: "core.denied"`, `error: "You do not have permission"` (`en`).
11. `runCommand` with a legacy command (`failureMessage: "Nie udało się"`, throws `new Error("boom")`) -> `{ success: false, error: "Nie udało się" }` without `code` (compatibility).
12. `runCommand` with a legacy `DomainError("Brak dostępu")` -> `{ success: false, error: "Brak dostępu" }`.
13. A command that sets `translateResult` -> the override runs after the default resolver and its output is returned.
14. `ServiceModeConfirmationError` instance -> `.code === "core.service-mode-confirmation-required"`; `runCommand` in service mode without confirmation, locale `en` -> `{ success: false, code: "core.service-mode-confirmation-required", error: "Confirm the change in service mode" }`; `pl` -> `error: "Potwierdź zmianę w trybie serwisowym"`; the command's `run` is never called.
15. A confirmation for another organization -> the same result as 14 (negative).
16. A `NEXT_REDIRECT` error and `WorkerUnavailableError` -> rethrown (unchanged behavior).
17. Every code string in `src/` that matches the code shape exists as `errors.<name>` in both `pl` and `en` for its namespace (key-coverage test, reads both JSON files and the code constants).

### Mutations to kill

- `isCommandErrorCode` accepting any prefix -> behavior 7.
- Dropping the `core` allowance -> behavior 8.
- Resolver swallowing the translation failure without logging -> behavior 6.
- Resolver translating a result that has no `code` -> behavior 4.
- Applying `translateResult` before the default resolver -> behavior 13.
- `assertServiceModeConfirmed` skipped or confirmation compared with `!==` inverted -> behaviors 14 and 15.
- Returning the legacy `error.message` for a coded `DomainError` -> behavior 10.

Gates: `npm run verify`; `gato-code-review`.

## T2. `users` commands use codes; remove `translateUsersResult`

**Branch:** `feat/command-error-codes-users` · **Depends on:** T1 merged · **Status:** todo · **Versions:** `core` patch.

Seams:

- `src/features/users/contracts/user-suspension.messages.ts`: `USERS_ERROR_CODES` (the 17 `users.*` codes of the table), `UsersErrorCode`, `isUsersErrorCode`, `ACCOUNT_ACTION_CODES`, `invalidInputCode(error)` (Zod schema messages are codes; unknown message -> `core.invalid-input`).
- `src/features/users/services/commands/{invite-user,ban-user,unban-user,impersonation,resolve-account-action}-command.ts`: `failureCode`/`deniedCode`/`invalidInputCode`, `failure(code)` for inline failures, no `translateResult`.
- `src/features/users/services/commands/translate-users-result.ts`: deleted.
- `src/features/users/i18n/{pl,en}.json`: `errors` object (texts of the table); the old flat `error-ban-failed`..`error-not-suspended` keys are removed.
- UI components that show `result.error` need no change (verify by grep; `invite-user-dialog.tsx`, users dialogs).

### Behaviors

1. `inviteUserCommand({ email: "ann@example.com", ... })` for an existing email -> `{ success: false, code: "users.invite-email-exists", error: "A user with this address already exists" }` (`en`); `error: "Użytkownik z tym adresem już istnieje"` (`pl`).
2. `inviteUserCommand({ email: "not-an-email" })` -> `code: "core.invalid-input"` or the schema's own `users.*` code; `error` in `en` `"Invalid data"`.
3. `inviteUserCommand` by a non-admin -> `code: "core.denied"`, `error: "You do not have permission"` / `"Brak uprawnień"`.
4. `banUserCommand` on yourself -> `code: "users.self"`, `error: "You cannot do this to your own account"` / `"Nie możesz wykonać tej akcji na własnym koncie"`.
5. `banUserCommand` on a superadmin as admin -> `code: "users.superadmin-target"`.
6. `banUserCommand` with an empty reason -> `code: "users.reason-required"`, `error: "Enter a reason for the suspension"` / `"Podaj powód zawieszenia"`; 501 characters -> `users.reason-too-long`.
7. `banUserCommand` on an already suspended user -> `code: "users.already-suspended"`; `unbanUserCommand` on an active user -> `code: "users.not-suspended"`.
8. While impersonating -> `code: "users.impersonating"`; unknown user id -> `code: "users.user-not-found"`.
9. Command in service mode without confirmation -> `code: "core.service-mode-confirmation-required"`; no Prisma write (spy not called).
10. Isolation: two organizations; a ban filed under organization A's context does not write an audit row or event origin for B (existing integration behaviour unchanged, asserted again with codes).
11. The 14 old flat keys are absent from both JSON files; `translateUsersResult` is no longer exported (import fails).
12. Existing `users` command tests assert `code`, not Polish text.

### Mutations to kill

- Swapping `users.self` and `users.superadmin-target` -> behaviors 4, 5.
- Removing the `organizationId`/context filter in the target lookup -> behavior 10.
- `deniedCode` pointing at `failureCode` -> behavior 3.
- Skipping `assertServiceModeConfirmed` -> behavior 9.
- Removing the reason length check -> behavior 6.

Gates: `npm run verify`; `npm run test:integration`; `gato-code-review`.

## T3. `organizations`, `account` and `auth` commands use codes

**Branch:** `feat/command-error-codes-org-account-auth` · **Depends on:** T2 merged · **Status:** todo · **Versions:** `core` patch.

Seams:

- `src/features/organizations/services/commands/{accept-invitation,enter-organization,update-timezone}-command.ts`: constants become codes (`INVALID_INVITATION` -> `"organizations.invitation-invalid"`, `SIGN_IN_REQUIRED`, `ACCEPT_FAILED`, `NO_ACCESS`); `update-timezone` uses `failureCode`, `deniedCode`, `invalidInputCode`.
- `src/features/account/services/commands/update-account-name-command.ts`, `src/features/auth/services/commands/change-password-command.ts`: `failure("core.session-expired")`, `account.*`, `auth.password-change-failed`; these two and `enter-organization` are not `defineCommand` commands, so they return `failure(code)` and are translated by a shared `translateActionResult` helper in `src/shared/lib/commands/command-errors.ts` (the same resolver `runCommand` uses, so no new mechanism); the server-entrypoints-guard test is run to confirm.
- `src/features/{organizations,account,auth}/i18n/{pl,en}.json`: `errors` objects of the table.

### Behaviors

1. `acceptInvitationCommand` with an unknown invitation id -> `{ success: false, code: "organizations.invitation-invalid", error: "Invalid invitation" }` (`en`) / `"Nieprawidłowe zaproszenie"` (`pl`).
2. `acceptInvitationCommand` with no session -> `code: "organizations.sign-in-required"`, `error: "Sign in to accept the invitation"` / `"Zaloguj się, aby przyjąć zaproszenie"`.
3. `acceptInvitationCommand` for an invitation addressed to another email -> `code: "organizations.invitation-invalid"` (no data leak); an expired invitation -> same code.
4. `acceptInvitationCommand` whose database write throws -> `code: "organizations.accept-failed"`, `error: "Could not accept the invitation"` / `"Nie udało się przyjąć zaproszenia"`.
5. `enterOrganizationCommand` for an organization the user is not a member of (non-superadmin) -> `code: "organizations.no-access"`, `error: "You do not have access to this organization"` / `"Brak dostępu do organizacji"`; an organization of another tenant is indistinguishable from a missing one.
6. `updateTimezoneCommand({ timezone: "Mars/Base" })` -> `code: "organizations.timezone-invalid"`, `error: "Invalid time zone"` / `"Nieprawidłowa strefa czasowa"`.
7. `updateTimezoneCommand` as a `member` -> `code: "organizations.timezone-denied"`, `error: "You do not have permission to change the organization settings"` / `"Brak uprawnień do zmiany ustawień organizacji"`; the other organization's timezone is untouched (isolation).
8. `updateTimezoneCommand` in service mode without confirmation -> `code: "core.service-mode-confirmation-required"`.
9. `updateAccountNameCommand({ name: "" })` and a 101-character name -> `code: "account.name-invalid"`, `error: "Enter your full name (1 to 100 characters)."` / `"Podaj imię i nazwisko (od 1 do 100 znaków)."`; no session -> `code: "core.session-expired"`, `error: "Your session has expired. Sign in again."` / `"Sesja wygasła. Zaloguj się ponownie."`; a failing write -> `code: "account.name-save-failed"`.
10. `changePasswordCommand` with a wrong current password -> `code: "auth.password-change-failed"`, `error: "Could not change the password. Check your current password."` / `"Nie udało się zmienić hasła. Sprawdź aktualne hasło."`; no session -> `core.session-expired`.
11. UI regression: `accept-invitation-button` shows `result.error` and falls back to `t("accept-failed")` only when `error` is undefined (component test with a mocked command, both locales' literals).
12. `server-entrypoints-guard.test.ts` stays green without new `UNGUARDED_ALLOWED` entries.

### Mutations to kill

- Returning `organizations.no-access` vs `invitation-invalid` swapped -> behaviors 3, 5.
- Removing the member-role check in `update-timezone` -> behavior 7.
- Removing the `organizationId` filter in the timezone update -> behavior 7 (isolation).
- Treating an expired invitation as valid -> behavior 3.
- Dropping `assertServiceModeConfirmed` -> behavior 8.

Gates: `npm run verify`; `npm run test:integration`; `gato-code-review`.

## T4. `api-keys` commands use codes

**Branch:** `feat/command-error-codes-api-keys` · **Depends on:** T3 merged · **Status:** todo · **Versions:** `api-keys` `0.8.0`.

Seams: `src/features/api-keys/services/commands/api-key-commands.ts` (`failureCode`, `DomainError` with `code: "api-keys.limit-reached"`); `src/features/api-keys/i18n/{pl,en}.json` `errors`; `api-keys-manager.tsx` unchanged (reads `result.error`).

### Behaviors

1. Creating the 11th active key -> `{ success: false, code: "api-keys.limit-reached", error: "The limit of 10 active keys has been reached" }` (`en`) / `"Osiągnięto limit 10 aktywnych kluczy"` (`pl`); the 10th succeeds.
2. A failing create -> `code: "api-keys.create-failed"`, `"Could not create the key"` / `"Nie udało się utworzyć klucza"`.
3. Revoking a key of another organization -> `code: "api-keys.revoke-failed"`, `"Could not revoke the key"` / `"Nie udało się unieważnić klucza"`, and the key stays active (isolation).
4. Deleting a key of another organization -> `code: "api-keys.delete-failed"`, `"Could not delete the key"` / `"Nie udało się usunąć klucza"`, row still present.
5. Too low a role (member) -> `code: "core.denied"`.
6. Service mode without confirmation -> `code: "core.service-mode-confirmation-required"`; no key created.
7. The `api-keys` manifest requires core at the version of T1 (`requires` / state check passes in `gato doctor`).

### Mutations to kill

- Limit `>= 10` changed to `> 10` -> behavior 1.
- Removing the `organizationId` filter on revoke or delete -> behaviors 3, 4.
- Skipping the service-mode assert -> behavior 6.

Gates: `npm run verify`; `npm run test:integration`; `gato-code-review`.

## T5. `uploads` and `jobs` commands use codes

**Branch:** `feat/command-error-codes-uploads-jobs` · **Depends on:** T4 merged · **Status:** todo · **Versions:** `uploads` `0.9.0`, `jobs` `0.9.0`.

Seams: `src/features/uploads/services/commands/upload-commands.ts` (`DELETE_FAILED`, `NO_PERMISSION` -> `uploads.delete-failed`, `uploads.delete-denied`); `src/features/jobs/services/commands/{run-now,retry-job}-command.ts` (`failureCode`, `deniedCode`); both modules' `i18n/{pl,en}.json` `errors`.

### Behaviors

1. Deleting an upload without the permission -> `{ success: false, code: "uploads.delete-denied", error: "You do not have permission to delete this file" }` (`en`) / `"Brak uprawnień do usunięcia pliku"` (`pl`).
2. A failing delete (storage error) -> `code: "uploads.delete-failed"`, `"Could not delete the file"` / `"Nie udało się usunąć pliku"`; an upload of another organization is not deleted (isolation).
3. `runNowCommand` as a member -> `code: "jobs.run-now-denied"`, `"You do not have permission to run schedules"` / `"Brak uprawnień do uruchamiania harmonogramów"`; a failing enqueue -> `code: "jobs.run-now-failed"`, `"Could not run the schedule"` / `"Nie udało się uruchomić harmonogramu"`.
4. `retryJobCommand` as a member -> `code: "jobs.retry-denied"`, `"You do not have permission to retry jobs"` / `"Brak uprawnień do ponawiania zadań"`; failing retry -> `code: "jobs.retry-failed"`, `"Could not retry the job"` / `"Nie udało się ponowić zadania"`.
5. `jobs-admin-view.tsx` shows `result.error` text for a failed command (component test, `en` literal `"Could not retry the job"`).
6. Service mode without confirmation -> `core.service-mode-confirmation-required` for every command here.

### Mutations to kill

- `deniedCode` and `failureCode` swapped -> behaviors 1, 3, 4.
- Removing the `organizationId` filter on delete -> behavior 2.
- Skipping the service-mode assert -> behavior 6.

Gates: `npm run verify`; `npm run test:integration`; `gato-code-review`.

## T6. Guard test, docs, ADR, release notes

**Branch:** `docs/command-error-codes` · **Depends on:** T5 merged · **Status:** todo · **Versions:** none.

Seams:

- `src/__tests__/architecture/command-error-codes.test.ts` (new): over every `src/features/*/services/commands/*.ts` (non-test), fails on a Polish diacritic in a string literal, on a `failureMessage`/`deniedMessage`/`invalidInputMessage`/`translateResult` key in repository modules, and on a code that is missing in `pl`/`en`; the allowlist is empty.
- `docs/adrs/<next free>-command-errors-are-codes-translated-on-the-server.md` from `docs/adrs/TEMPLATE.md` (D1..D10), row in `docs/adrs/README.md`; amendment note on ADR-62 (command contract) and the suspension spec's `translateResult` remark.
- Migration guide "Translate your command errors" (steps of D8) in the docs and the release note text for the `core` minor of T1; the docs-site PR list for gatojs-docs (commands reference, upgrade note, i18n guide).
- `gato update` check: read the update command and confirm it prints the version's release notes without changes (a sentence in the PR).
- `AGENTS.md`: one line in the Task Router row for i18n if the budget test allows; `EXTENSION_POINTS.md` via `npm run gato -- generate`.

### Behaviors

1. A command file containing `error: "Nie udało się"` -> the guard test fails (fixture file in a temp directory).
2. A command file with `failureCode: "users.ban-failed"` -> passes.
3. A code present in `pl.json` but absent from `en.json` -> the guard test fails; present in both -> passes.
4. The repository at the end of T5 -> the guard test passes with an empty allowlist.
5. The docs-reading architecture tests (`agent-spec-plan-skills`) pass for this spec and plan.

### Mutations to kill

- Diacritic regex missing `ł` or `ż` -> behavior 1 with `"Nie udało się usunąć"` (contains both).
- Allowlist containing a wildcard -> behavior 4 (asserts the list is empty).

Gates: `npm run verify`; `gato-code-review`.

## Gates for the whole plan

`npm run verify`, `npm run test:integration` (T2..T5), strict mutation run on every changed source file and `npm run test:mutation:gate`, `gato-code-review`, e2e check on `/en` and `/pl` in T3 (accept invitation and timezone failures show the language of the page). Never lower the mutation threshold.

## Decisions to flag in the PRs

- `OperationResult` gains `code`; `error` stays text, now localized when a code is present (D1, D2).
- `failureMessage`, `deniedMessage`, `invalidInputMessage` are deprecated, not removed (D4, Q1); project commands keep working in one language until migrated.
- `users` flat `error-*` keys move to `errors.*` (a project that overrides those messages must rename them).
- API-only better-auth texts stay Polish (D6); that a server action sees the page locale is proven in T1 and T3.
