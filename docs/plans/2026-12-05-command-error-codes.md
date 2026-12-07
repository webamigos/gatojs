# Command error codes: execution plan

Spec: [`2026-12-05-command-error-codes.md`](../specs/2026-12-05-command-error-codes.md) (decisions D1..D10 and open questions Q1..Q3 taken as recommendations; a different answer changes the named task).
Base: `origin/main` at `5560d80e` (GatoJS `0.83.0`, `core` `0.60.8`, `api-keys` `0.7.1`, `uploads` `0.8.2`, `jobs` `0.8.4`). Task mode: strict (`npm run task:mode`; the repository is always strict).
All code text, test titles and source strings are English; user-facing messages are i18n keys with `pl` and `en` text, and test expectations are the literals of the table below in both languages. Rules: `CLAUDE.md` (no comments except `// WHY:`, no `any`, no nested ternaries).

Integration branch: `feat/command-error-codes` (ADR-87). Task PRs target it and carry no version bump; "merged" in `Depends on` means merged into the integration branch.
Status: accepted
Decided by: owner, 2026-12-05

## Process per task

1. `test-writer` writes the tests from the Behaviors below and shows the red run for the right reason. Existing tests that assert Polish command text are rewritten by `test-writer` to assert `code` (the implementer never edits tests).
2. `.gato/phase` = `implement` in the implementer's worktree; a different agent makes the tests green and reports a wrong test.
3. Phase file removed; `test-reviewer` runs its checklist and `npm run test:mutation:task -- <changed files>` (`src/shared/lib/auth/`, `src/shared/lib/commands/`, `packages/gato-cli/src/assemble/` and `src/features/users/services/`, `src/features/organizations/services/`, `src/features/auth/services/` are critical or security code: every surviving mutant is killed, or proposed to a human for `mutation-gate.json`; an agent never adds an `allowed` entry).
4. Gates: `npm run verify`; `npm run test:integration` for data code; `gato-code-review`.

## Service mode, stated once (applies to T1, T2, T3, T4, T5)

Behavior of service mode does not change: every command keeps `(input: unknown, confirmation?: unknown)` and `assertServiceModeConfirmed` right after the session guard (through `runCommand`). Exception, unchanged and deliberate: `enterOrganizationCommand` has no confirmation guard and gets none, because it is how a user (or a superadmin without membership) picks the active organization, and both organization switchers call it directly with no active organization or confirmation to present; T3 only translates its errors.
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
| `api-keys.key-not-found`                  | Nie znaleziono klucza                                | Key not found                                                  |
| `jobs.unknown-job`                        | Nieznane zadanie                                     | Unknown job                                                    |
| `jobs.job-not-found`                      | Zadanie już nie istnieje                             | The job no longer exists                                       |
| `jobs.job-not-failed`                     | Zadanie nie jest już nieudane                        | The job is no longer failed                                    |
| `jobs.schedule-disabled`                  | Harmonogram jest wyłączony                           | The schedule is disabled                                       |
| `jobs.run-now-failed`                     | Nie udało się uruchomić harmonogramu                 | Could not run the schedule                                     |
| `jobs.run-now-denied`                     | Brak uprawnień do uruchamiania harmonogramów         | You do not have permission to run schedules                    |
| `jobs.retry-failed`                       | Nie udało się ponowić zadania                        | Could not retry the job                                        |
| `jobs.retry-denied`                       | Brak uprawnień do ponawiania zadań                   | You do not have permission to retry jobs                       |

The `users.*` codes replace the flat `error-*` keys of PR #239 (same texts); the `error-name-required` and `error-invalid-email` form keys stay.

## Waves and dependencies

| Wave | Tasks | Notes                                       |
| ---- | ----- | ------------------------------------------- |
| 1    | T1    | core seam; everything depends on it         |
| 2    | T1b   | `requiresCore` in the module manifest (CLI) |
| 3    | T2    | `users` (replaces `translateUsersResult`)   |
| 4    | T3    | `organizations`, `account`, `auth` commands |
| 5    | T4    | `api-keys`                                  |
| 6    | T5    | `uploads`, `jobs`                           |
| 7    | T6    | guard test, docs, ADR, release notes        |

Tasks run in series on the integration branch (one open task PR at a time, each branched from `origin/feat/command-error-codes`); only the file sets differ.

```mermaid
graph LR
  T1 --> T1b --> T2 --> T3 --> T4 --> T5 --> T6
  T1b --> T4
```

After T6: merge `origin/main` into the integration branch through a small PR if main moved (never rebase, never force-push), then the version-bump PR into the integration branch, then one PR integration branch -> main (verify, `gato-code-review` on the whole diff; a human merges).

## Versions

No task bumps versions. The single bump is a small PR into `feat/command-error-codes` after T6, the way previous module releases did: `gato/modules/*.json`, `kit/modules/*.json`, `.gato/state.json`, then `npm run gato -- state sync && npm run gato -- generate`; update version literals in the locked manifest and package tests. Recheck the numbers on main at that time. Current on main: `core` `0.60.25` -> next free minor; `gato-cli` `0.24.1` -> next free minor; `api-keys` `0.7.1` -> `0.8.0` (`requiresCore: ">=<core version of the bump>"`); `uploads` `0.8.2` -> `0.9.0`; `jobs` `0.8.4` -> `0.9.0`. Take the next free number at merge.

## T1. Core seam: `code` on results, resolver, service-mode error

**Branch:** `feat/command-error-codes-core` · **Depends on:** none · **Status:** done · **Versions:** none (integration branch).

Seams:

- `src/shared/types/common.ts`: `OperationResult<T>` gains `code?: string`.
- `src/shared/lib/commands/command-errors.ts` (new): `failure(code: string): OperationResult<never>` returning `{ success: false, code, error: code }`; `codedError(code: string): DomainError` returning `new DomainError(code, { code })`; `isDeclaredCodeShape(value: string, owner: string): boolean` (prefix is `owner` or `core`, then `.` and a kebab name; used only to validate codes a developer declared, never to decide whether a text is a code); `type WithTextError<R> = Omit<R, "error"> & { error?: string }`; `resolveCommandResult<R extends OperationResult<unknown>>(result: R): Promise<WithTextError<R>>` (server-only; acts only on a result that has `code`: `getTranslations` of namespace `<prefix>`, key `errors.<name>`, `core` -> namespace `core`); `translateActionResult` is the same function re-exported for direct `"use server"` actions that do not use `runCommand`.
- `src/shared/lib/commands/define-command.ts`: new optional fields `failureCode`, `deniedCode`, `invalidInputCode(error: z.ZodError): string`; `failureMessage`, `deniedMessage`, `invalidInputMessage` become optional and `@deprecated`; `defineCommand` throws `CommandError` when a static code fails `isDeclaredCodeShape(code, definition.module)` and when neither `failureCode` nor `failureMessage` is set; a code returned by `invalidInputCode` is validated the same way at run time.
- `src/shared/lib/commands/run-command.ts`: the denied, invalid-input and failure paths produce `code` only when the matching `*Code` field is set (a legacy `*Message` field never produces a code, whatever its text); a callback code with a foreign prefix is logged with `logger.error` and replaced by `failureCode`; after `handleCommandError` the result goes through `resolveCommandResult`, then `translateResult` when defined.
- `src/shared/utils/error-handling.ts`: `DomainError` gets `code?: string`, constructor `new DomainError(message: string, options?: { code?: string })`. The only coded form is `codedError(code)` (documented everywhere, spec D4); a one-argument `new DomainError("text")` is always legacy text, whatever the text looks like. `handleCommandError(error, fallback: string | { code: string })`: a plain string is legacy text, `{ code }` is a code (the kind is passed explicitly, never inferred from the text); a coded `DomainError` returns `{ success: false, code, error: code }`, a legacy one `{ success: false, error: error.message }`, any other error the fallback in its kind.
- `src/shared/lib/auth/service-mode.ts`: `ServiceModeConfirmationError` passes `code: "core.service-mode-confirmation-required"`.
- `src/shared/lib/commands/core-error-codes.ts` (new): `CORE_ERROR_CODES` (the four `core.*` codes of the table).
- `src/app/messages/{pl,en}.json`: namespace `core` with `errors` for the four `core.*` codes.

### Behaviors

1. `failure("users.self")` -> `{ success: false, code: "users.self", error: "users.self" }`; `codedError("users.self")` -> a `DomainError` with `code === "users.self"` and `message === "users.self"`.
2. `resolveCommandResult({ success: false, code: "core.denied", error: "core.denied" })` with request locale `en` -> `{ success: false, code: "core.denied", error: "You do not have permission" }`; with `pl` -> `error: "Brak uprawnień"`.
3. `resolveCommandResult({ success: false, code: "core.invalid-input", error: "core.invalid-input" })`: `en` -> `"Invalid data"`; `pl` -> `"Nieprawidłowe dane"`.
4. A result without `code` (`{ success: false, error: "Nie udało się zapisać" }`) -> returned unchanged, no translation call (legacy project command).
5. A successful result `{ success: true, data: 1 }` -> unchanged.
6. A code whose message is missing (`{ code: "core.no-such-code" }`) or `getTranslations` throwing -> `error` stays `"core.no-such-code"`, `code` kept, `logger.error` called once with the code.
7. `defineCommand({ key: "users.x", module: "users", failureCode: "organizations.accept-failed", ... })` -> throws `CommandError` ("error code is not owned by module users").
8. `defineCommand` with `failureCode: "core.invalid-input"` for module `users` -> defined. With neither `failureCode` nor `failureMessage` -> throws `CommandError`.
9. `runCommand` with invalid input and `invalidInputCode: () => "organizations.timezone-invalid"` (module `organizations`), locale `en` -> `{ success: false, code: "organizations.timezone-invalid", error: "Invalid time zone" }`; locale `pl` -> `error: "Nieprawidłowa strefa czasowa"`.
10. `runCommand` with a command that throws `codedError("core.denied")` -> `code: "core.denied"`, `error: "You do not have permission"` (`en`).
11. `runCommand` with a legacy command (`failureMessage: "Nie udało się"`, throws `new Error("boom")`) -> `{ success: false, error: "Nie udało się" }` without `code` (compatibility).
12. `runCommand` with a legacy `new DomainError("Brak dostępu")` -> `{ success: false, error: "Brak dostępu" }`; a legacy `new DomainError("users.self")` and a legacy `failureMessage: "users.ban"` (texts shaped like codes) -> `{ success: false, error: "users.self" }` / `error: "users.ban"`, no `code`, no translation call.
13. A command that sets `translateResult` -> the override runs after the default resolver and its output is returned.
14. `ServiceModeConfirmationError` instance -> `.code === "core.service-mode-confirmation-required"`; `runCommand` in service mode without confirmation, locale `en` -> `{ success: false, code: "core.service-mode-confirmation-required", error: "Confirm the change in service mode" }`; `pl` -> `error: "Potwierdź zmianę w trybie serwisowym"`; the command's `run` is never called.
15. A confirmation for another organization -> the same result as 14 (negative).
16. A `NEXT_REDIRECT` error and `WorkerUnavailableError` -> rethrown (unchanged behavior).
17. Key coverage: every code in the exported code lists (`CORE_ERROR_CODES` in `src/shared/lib/commands/core-error-codes.ts` and each module's `<MODULE>_ERROR_CODES` in `src/features/<x>/contracts/error-codes.ts`, discovered by file name) exists as `errors.<name>` in both `pl` and `en` for its namespace, and the lists contain only codes with the module's own prefix (or `core`). Command keys such as `users.ban` (for example in `src/extension-points.generated.ts`) are never scanned.
18. `handleCommandError(new Error("boom"), { code: "users.ban-failed" })` -> `{ success: false, code: "users.ban-failed", error: "users.ban-failed" }`; `handleCommandError(new Error("boom"), "users.ban-failed")` -> `{ success: false, error: "users.ban-failed" }` without `code`.
19. `runCommand` whose `invalidInputCode` returns `"organizations.timezone-invalid"` for a command of module `users` -> `{ success: false, code: <its failureCode>, ... }` and `logger.error` called once.
20. `translateActionResult({ success: false, code: "core.session-expired", error: "core.session-expired" })`: `en` -> `"Your session has expired. Sign in again."`; `pl` -> `"Sesja wygasła. Zaloguj się ponownie."`.

### Mutations to kill

- `isCommandErrorCode` accepting any prefix -> behavior 7.
- Dropping the `core` allowance -> behavior 8.
- Resolver swallowing the translation failure without logging -> behavior 6.
- Resolver translating a result that has no `code` -> behavior 4.
- Applying `translateResult` before the default resolver -> behavior 13.
- `assertServiceModeConfirmed` skipped or confirmation compared with `!==` inverted -> behaviors 14 and 15.
- Returning the legacy `error.message` for a coded `DomainError` -> behavior 10.
- Classifying a text by its shape (code vs text) -> behavior 12 and 18.
- Not validating a callback code -> behavior 19.

Gates: `npm run verify`; `gato-code-review`.

## T1b. `requiresCore` in the module manifest

**Branch:** `feat/module-requires-core` · **Depends on:** T1 merged · **Status:** done · **Versions:** none (integration branch).

Why: `requires` in `gato/modules/*.json` lists module names only (`packages/gato-cli/src/manifest/schema.ts`, `packages/gato-cli/src/assemble/resolve-modules.ts`), so nothing stops `api-keys`, `uploads` or `jobs` from being installed with a `core` that lacks the T1 API.

Seams:

- `packages/gato-cli/src/manifest/schema.ts`: optional manifest field `requiresCore: string` (a semver range, for example `">=0.61.0"`), validated at parse time.
- `packages/gato-cli/src/assemble/resolve-modules.ts`: when a module's `requiresCore` range is not satisfied by the project's installed `core` version (read from `.gato/state.json`), resolution fails with `module <name> requires core <range>, installed <version>`.
- `packages/gato-cli/src/commands/{add,update}.ts`: use that resolution before writing files; `gato doctor` reports the same mismatch for an existing project.
- The CLI messages are developer-facing English (the CLI has no locale); no app i18n key is added.

### Behaviors

1. Manifest with `requiresCore: ">=0.61.0"`, installed core `0.60.8` -> `add` fails with `module api-keys requires core >=0.61.0, installed 0.60.8` and writes nothing.
2. Same manifest, installed core `0.61.0` -> accepted; `0.62.3` -> accepted.
3. Manifest without `requiresCore` -> accepted for any core (compatibility).
4. `requiresCore: "not a range"` -> manifest parse error naming the field.
5. `update` to a module version with `requiresCore` above the installed core -> refused before any file is written; `update` of core first (in the same run) in the right order is accepted.
6. `doctor` on a project with `api-keys` `0.8.0` and core `0.60.8` -> reports the mismatch and exits non-zero.

### Mutations to kill

- `>=` compared as `>` -> behavior 2 (`0.61.0`).
- Skipping the check in `update` -> behavior 5.
- Ignoring a missing field as a failure -> behavior 3.

Gates: `npm run verify`; `gato-code-review`.

## T2. `users` commands use codes; remove `translateUsersResult`

**Branch:** `feat/command-error-codes-users` · **Depends on:** T1b merged · **Status:** done · **Versions:** none (integration branch).

Seams:

- `src/features/users/contracts/user-suspension.messages.ts`: `USERS_ERROR_CODES` (the 15 `users.*` codes of the table, `USERS_ERROR_CODES` exported from `src/features/users/contracts/error-codes.ts`), `UsersErrorCode`, `isUsersErrorCode`, `ACCOUNT_ACTION_CODES`, `invalidInputCode(error)` (Zod schema messages are codes; unknown message -> `core.invalid-input`).
- `src/features/users/services/commands/{invite-user,ban-user,unban-user,resolve-account-action}-command.ts`: `failureCode`/`deniedCode`/`invalidInputCode`, `failure(code)` for inline failures, no `translateResult`. `src/features/users/services/commands/impersonation-commands.ts` is a direct `"use server"` file (it calls `handleCommandError`, not `runCommand`): its results go through `translateActionResult` and its failure fallback is `{ code: "users.impersonation-log-failed" }`.
- `src/features/users/services/commands/translate-users-result.ts`: deleted.
- `src/features/users/i18n/{pl,en}.json`: `errors` object (texts of the table); the old flat `error-ban-failed`..`error-not-suspended` keys are removed.
- UI components that show `result.error` need no change (verify by grep; `invite-user-dialog.tsx`, users dialogs).

### Behaviors

1. `inviteUserCommand({ email: "ann@example.com", ... })` for an existing email -> `{ success: false, code: "users.invite-email-exists", error: "A user with this address already exists" }` (`en`); `error: "Użytkownik z tym adresem już istnieje"` (`pl`).
2. `inviteUserCommand({ email: "not-an-email" })` -> `code: "core.invalid-input"`, `error: "Invalid data"` (`en`) / `"Nieprawidłowe dane"` (`pl`); the form keeps its own `error-invalid-email` field message.
3. `inviteUserCommand` by a non-admin -> `code: "core.denied"`, `error: "You do not have permission"` / `"Brak uprawnień"`.
4. `banUserCommand` on yourself -> `code: "users.self"`, `error: "You cannot do this to your own account"` / `"Nie możesz wykonać tej akcji na własnym koncie"`.
5. `banUserCommand` on a superadmin as admin -> `code: "users.superadmin-target"`.
6. `banUserCommand` with an empty reason -> `code: "users.reason-required"`, `error: "Enter a reason for the suspension"` / `"Podaj powód zawieszenia"`; 501 characters -> `users.reason-too-long`.
7. `banUserCommand` on an already suspended user -> `code: "users.already-suspended"`; `unbanUserCommand` on an active user -> `code: "users.not-suspended"`.
8. While impersonating -> `code: "users.impersonating"`; unknown user id -> `code: "users.user-not-found"`.
9. Command in service mode without confirmation -> `code: "core.service-mode-confirmation-required"`; no Prisma write (spy not called).
10. Isolation: two organizations; a ban filed under organization A's context does not write an audit row or event origin for B (existing integration behaviour unchanged, asserted again with codes).
11. The impersonation-log action with a failing audit write -> `{ success: false, code: "users.impersonation-log-failed", error: "Could not record the impersonation event" }` (`en`) / `"Nie udało się zapisać zdarzenia impersonacji"` (`pl`).
12. The 14 old flat keys are absent from both JSON files; `translateUsersResult` is no longer exported (import fails).
13. Existing `users` command tests assert `code`, not Polish text.

### Mutations to kill

- Swapping `users.self` and `users.superadmin-target` -> behaviors 4, 5.
- Removing the `organizationId`/context filter in the target lookup -> behavior 10.
- `deniedCode` pointing at `failureCode` -> behavior 3.
- Skipping `assertServiceModeConfirmed` -> behavior 9.
- Skipping `translateActionResult` in the impersonation action -> behavior 11.
- Removing the reason length check -> behavior 6.

Gates: `npm run verify`; `npm run test:integration`; `gato-code-review`.

## T3. `organizations`, `account` and `auth` commands use codes

**Branch:** `feat/command-error-codes-org-account-auth` · **Depends on:** T2 merged · **Status:** done · **Versions:** none (integration branch).

Seams:

- `src/features/organizations/services/commands/update-timezone-command.ts` (a `defineCommand` command): `failureCode`, `deniedCode`, `invalidInputCode`.
- Direct `"use server"` actions that do not use `runCommand` (they return constants or call `handleCommandError`), so each result goes through `translateActionResult` and the constants become codes: `accept-invitation-command.ts` (`INVALID_INVITATION` -> `"organizations.invitation-invalid"`, `SIGN_IN_REQUIRED`, `ACCEPT_FAILED`), `enter-organization-command.ts` (`NO_ACCESS`; still no confirmation guard), `update-account-name-command.ts`, `change-password-command.ts` (`failure("core.session-expired")`, `account.*`, `auth.password-change-failed`). The server-entrypoints-guard test is run to confirm none of them wraps `runCommand`.
- `src/features/{organizations,account,auth}/i18n/{pl,en}.json`: `errors` objects of the table.

### Behaviors

1. `acceptInvitationCommand` with an unknown invitation id -> `{ success: false, code: "organizations.invitation-invalid", error: "Invalid invitation" }` (`en`) / `"Nieprawidłowe zaproszenie"` (`pl`).
2. `acceptInvitationCommand` with no session -> `code: "organizations.sign-in-required"`, `error: "Sign in to accept the invitation"` / `"Zaloguj się, aby przyjąć zaproszenie"`.
3. `acceptInvitationCommand` for an invitation addressed to another email -> `code: "organizations.invitation-invalid"` (no data leak); an expired invitation -> same code.
4. `acceptInvitationCommand` returns a translated result without `runCommand` (the button never shows a raw code); whose database write throws -> `code: "organizations.accept-failed"`, `error: "Could not accept the invitation"` / `"Nie udało się przyjąć zaproszenia"`.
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

**Branch:** `feat/command-error-codes-api-keys` · **Depends on:** T3 and T1b merged · **Status:** done · **Versions:** none (integration branch).

Seams: `src/features/api-keys/services/commands/api-key-commands.ts` (`failureCode`, `codedError("api-keys.limit-reached")`, and `findOrganizationKey` throws `codedError("api-keys.key-not-found")` instead of the Polish `KEY_NOT_FOUND` text); `src/features/api-keys/i18n/{pl,en}.json` `errors`; `src/features/api-keys/contracts/error-codes.ts` (`API_KEYS_ERROR_CODES`); `api-keys-manager.tsx` unchanged (reads `result.error`). `api-keys.json` gets `requiresCore` (T1b).

### Behaviors

1. Creating the 11th active key -> `{ success: false, code: "api-keys.limit-reached", error: "The limit of 10 active keys has been reached" }` (`en`) / `"Osiągnięto limit 10 aktywnych kluczy"` (`pl`); the 10th succeeds.
2. A failing create -> `code: "api-keys.create-failed"`, `"Could not create the key"` / `"Nie udało się utworzyć klucza"`.
3. Revoking a key of another organization (or a missing id) -> `code: "api-keys.key-not-found"`, `"Key not found"` (`en`) / `"Nie znaleziono klucza"` (`pl`), and the key stays active (isolation). A failing revoke write -> `code: "api-keys.revoke-failed"`, `"Could not revoke the key"` / `"Nie udało się unieważnić klucza"`.
4. Deleting a key of another organization -> `code: "api-keys.key-not-found"`, same texts, row still present. A failing delete write -> `code: "api-keys.delete-failed"`, `"Could not delete the key"` / `"Nie udało się usunąć klucza"`.
5. Too low a role (member) -> `code: "core.denied"`.
6. Service mode without confirmation -> `code: "core.service-mode-confirmation-required"`; no key created.
7. `gato add api-keys` or `gato update` against a project whose installed `core` is below the T1 version -> refused with a message naming `api-keys`, the range `>=<T1 core version>` and the installed version (T1b mechanism); at or above -> accepted.

### Mutations to kill

- Limit `>= 10` changed to `> 10` -> behavior 1.
- Removing the `organizationId` filter on revoke or delete -> behaviors 3, 4.
- Skipping the service-mode assert -> behavior 6.
- Returning the old Polish `KEY_NOT_FOUND` text from `findOrganizationKey` -> behaviors 3, 4.

Gates: `npm run verify`; `npm run test:integration`; `gato-code-review`.

## T5. `uploads` and `jobs` commands use codes

**Branch:** `feat/command-error-codes-uploads-jobs` · **Depends on:** T4 merged · **Status:** done · **Versions:** none (integration branch).

Seams: `src/features/uploads/services/commands/upload-commands.ts` (`DELETE_FAILED`, `NO_PERMISSION` -> `uploads.delete-failed`, `uploads.delete-denied`); `src/features/jobs/services/commands/{run-now,retry-job}-command.ts` (`failureCode`, `deniedCode`); `src/features/jobs/services/commands/job-attempt.ts` (`refusalResult(code)` returns `failure(...)` with one code per `JobRefusalCode`: `unknown-job` -> `jobs.unknown-job`, `not-found` -> `jobs.job-not-found`, `not-failed` -> `jobs.job-not-failed`, `schedule-disabled` -> `jobs.schedule-disabled`); `error-codes.ts` lists in both modules; `uploads.json` and `jobs.json` get `requiresCore` (T1b); both modules' `i18n/{pl,en}.json` `errors`.

### Behaviors

1. Deleting an upload without the permission -> `{ success: false, code: "uploads.delete-denied", error: "You do not have permission to delete this file" }` (`en`) / `"Brak uprawnień do usunięcia pliku"` (`pl`).
2. A missing upload, an upload of another organization, or a failing record delete -> `code: "uploads.delete-failed"`, `"Could not delete the file"` / `"Nie udało się usunąć pliku"`; the other organization's upload is not deleted and the same result does not reveal that it exists (isolation). A failing storage delete stays best-effort: it is logged, the row is deleted, the audit entry and `uploads.deleted` are written and the command succeeds (unchanged behavior).
3. `runNowCommand` as a member -> `code: "jobs.run-now-denied"`, `"You do not have permission to run schedules"` / `"Brak uprawnień do uruchamiania harmonogramów"`; a failing enqueue -> `code: "jobs.run-now-failed"`, `"Could not run the schedule"` / `"Nie udało się uruchomić harmonogramu"`.
4. `retryJobCommand` as a member -> `code: "jobs.retry-denied"`, `"You do not have permission to retry jobs"` / `"Brak uprawnień do ponawiania zadań"`; failing retry -> `code: "jobs.retry-failed"`, `"Could not retry the job"` / `"Nie udało się ponowić zadania"`.
5. `jobs-admin-view.tsx` shows `result.error` text for a failed command (component test, `en` literal `"Could not retry the job"`).
6. Service mode without confirmation -> `core.service-mode-confirmation-required` for every command here.
7. Refusals, `en` / `pl`: `runNowCommand` for an unknown schedule -> `code: "jobs.unknown-job"`, `"Unknown job"` / `"Nieznane zadanie"`; for a disabled schedule -> `code: "jobs.schedule-disabled"`, `"The schedule is disabled"` / `"Harmonogram jest wyłączony"`; `retryJobCommand` for a job that no longer exists -> `code: "jobs.job-not-found"`, `"The job no longer exists"` / `"Zadanie już nie istnieje"`; for a job that is not failed -> `code: "jobs.job-not-failed"`, `"The job is no longer failed"` / `"Zadanie nie jest już nieudane"`; the audit outcome stays `refused` with the same internal code.
8. `gato add uploads` / `gato add jobs` against a `core` below the T1 version -> refused (T1b), at or above -> accepted.

### Mutations to kill

- `deniedCode` and `failureCode` swapped -> behaviors 1, 3, 4.
- Removing the `organizationId` filter on delete -> behavior 2.
- Skipping the service-mode assert -> behavior 6.
- Mapping two refusal codes to the same code -> behavior 7.

Gates: `npm run verify`; `npm run test:integration`; `gato-code-review`.

## T6. Guard test, docs, ADR, release notes

**Branch:** `docs/command-error-codes` · **Depends on:** T5 merged · **Status:** todo · **Versions:** none (integration branch).

Seams:

- `src/__tests__/architecture/command-error-codes.test.ts` (new): over every `src/features/*/services/commands/*.ts` (non-test), fails on (1) a Polish diacritic in a string literal, (2) a string literal as the value of an `error:` property, (3) a one-argument `new DomainError(...)` in repository modules (only `codedError(...)` is allowed), (4) a string literal containing a whole Polish word from a small list (`nie`, `brak`, `podaj`, `zaloguj`, `sesja`, `uprawnień`, `zaproszenie`, `klucz`, `pliku`, case-insensitive) so a message without diacritics such as `"Nie znaleziono pliku"` is caught, (5) the keys `failureMessage`/`deniedMessage`/`invalidInputMessage`/`translateResult` in repository modules. The allowlist is empty.
- `docs/adrs/<next free>-command-errors-are-codes-translated-on-the-server.md` from `docs/adrs/TEMPLATE.md` (D1..D10), row in `docs/adrs/README.md`; amendment note on ADR-62 (command contract) and the suspension spec's `translateResult` remark.
- Migration guide "Translate your command errors" (steps of D8) in the docs and the release note text for the `core` minor of T1; the docs-site PR list for gatojs-docs (commands reference, upgrade note, i18n guide).
- `gato update` check: read the update command and confirm it prints the version's release notes without changes (a sentence in the PR).
- `AGENTS.md`: one line in the Task Router row for i18n if the budget test allows; `EXTENSION_POINTS.md` via `npm run gato -- generate`.

### Behaviors

1. Fixture command files in a temp directory, each failing the guard test: `error: "Nie udało się"`; `return { success: false, error: "Nie znaleziono pliku" }` (no diacritic, caught by rule 2 and 4); `throw new DomainError("Brak dostępu")`; a file with only the literal `"Pełne"` (the only diacritic is `ł`) and a file with only `"Może"` (the only diacritic is `ż`).
2. A command file with `failureCode: "users.ban-failed"` -> passes.
3. A code present in `pl.json` but absent from `en.json` -> the guard test fails; present in both -> passes.
4. The repository at the end of T5 -> the guard test passes with an empty allowlist.
5. The docs-reading architecture tests (`agent-spec-plan-skills`) pass for this spec and plan.

### Mutations to kill

- Diacritic regex missing `ł` -> behavior 1, the `"Pełne"` fixture; missing `ż` -> the `"Może"` fixture.
- Dropping the word list -> behavior 1, the `"Nie znaleziono pliku"` fixture (also caught by rule 2, so the test asserts the rule 4 fixture `x = "Nie znaleziono pliku"` outside an `error:` property).
- Allowlist containing a wildcard -> behavior 4 (asserts the list is empty).

Gates: `npm run verify`; `gato-code-review`.

## Gates for the whole plan

`npm run verify`, `npm run test:integration` (T2..T5), strict mutation run on every changed source file and `npm run test:mutation:gate`, `gato-code-review`, e2e check on `/en` and `/pl` in T3 (accept invitation and timezone failures show the language of the page). Never lower the mutation threshold.

## Decisions to flag in the PRs

- `OperationResult` gains `code`; `error` stays text, now localized when a code is present (D1, D2).
- `failureMessage`, `deniedMessage`, `invalidInputMessage` are deprecated, not removed (D4, Q1); project commands keep working in one language until migrated.
- `users` flat `error-*` keys move to `errors.*` (a project that overrides those messages must rename them).
- API-only better-auth texts stay Polish (D6); that a server action sees the page locale is proven in T1 and T3.
