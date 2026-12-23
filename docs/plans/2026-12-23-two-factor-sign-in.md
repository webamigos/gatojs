# Two-factor sign-in: plan

Spec: [`2026-12-22-two-factor-refresh.md`](../specs/2026-12-22-two-factor-refresh.md), decisions R1 to R12 and open questions 1 to 5 accepted by the owner on 2026-12-22 as recommended. It replaces task T7 of the [auth methods plan](2026-12-04-auth-methods.md) and wins over D19, D21 and D22 of the [auth methods spec](../specs/2026-12-04-auth-methods.md). ClickUp: DEV-1118.

Base when written: `feat/tenant-guard` at `9abc081d` (core 0.81.0, GatoJS 0.129.1), because that branch merges to `main` first. Line numbers in GatoJS files are from it. better-auth is 1.7.31; the spec read 1.7.30. Paths starting with `ba:` are relative to `node_modules/better-auth/dist/`. Task mode: strict (the repository has `gato/gato.json`).

Integration branch: `feat/two-factor`, created from `origin/main` after the tenant guard is on `main`. Every task except TF11 is one branch and one pull request into it. `main` gets the feature once, in TF10, so no release ever has the setting without all of its guards. Versions are bumped once, in TF10.

Tasks are named **TF1 to TF11**. The code step for magic link and social sign-in ("T7b" in the spec) is not here; it gets its own plan.

## Who this plan is for

A developer new to the repository should be able to take any task. Read in this order: the spec; "How it works", "Every way to get a session" and "Findings" below; `AGENTS.md` ("Auth", "Tests that try to break the code"); then the task. Skills in `.agents/skills/`: `gato-task` (how a task runs), `gato-ship` (task to pull request), `gato-code-review`, `gato-security-review`.

## How it works

Enrolment, on the account page:

```
enable (password) -> secret + 10 backup codes, nothing is on yet
verify-totp (first code) -> User.twoFactorEnabled = true, session replaced, other sessions ended
```

Sign-in:

```
/sign-in/email -> session row created -> plugin deletes it, sets the signed "two_factor" cookie (10 min)
/two-factor    -> verify-totp or verify-backup-code -> the real session
```

- better-auth's `twoFactor` plugin does the cryptography, the challenge, the attempt counter and the lock.
- GatoJS adds what the plugin leaves open: the refusal on other sign-in paths, single use of a code, no trusted devices, ending other sessions, events, audit, mail and recovery.
- The rule that matters most is **default deny**: a session for a user with the factor on is created only on a listed path. A new sign-in method is refused until someone adds its path on purpose.

## Every way to get a session

Found by searching `createSession(` in the installed library and in `src/`. TF2 turns the "Held by" column into tests.

| Way                                                            | Creates a session on                                        | Held by                                                                                                                                              |
| -------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Password                                                       | `/sign-in/email`                                            | On the list. The plugin deletes the session before the response and asks for a code. The response has no usable session cookie (probed)              |
| App code or backup code                                        | `/two-factor/verify-totp`, `/two-factor/verify-backup-code` | On the list. This is the factor                                                                                                                      |
| Magic link                                                     | `/magic-link/verify`                                        | Refused twice: before the token is used (finding 2) and by the default deny                                                                          |
| Social, redirect                                               | `/callback/:id`                                             | Refused by the default deny                                                                                                                          |
| Social, with an id token in the body                           | `/sign-in/social`                                           | Refused by the default deny                                                                                                                          |
| Changing the password                                          | `/change-password`                                          | On the list. Needs a live session and the current password                                                                                           |
| Turning the factor off                                         | `/two-factor/disable`                                       | Not on the list and not needed there: the user row already says `false` when the session is replaced                                                 |
| Impersonation                                                  | `/admin/impersonate-user`                                   | On the list (R5). Superadmin, or admin with `ADMIN_IMPERSONATION`; needs a reason, audited                                                           |
| Stopping impersonation                                         | none; restores the admin's own                              | The admin's session already passed the factor                                                                                                        |
| Email verification link                                        | `/verify-email`                                             | Creates none (`autoSignInAfterVerification: false`, `src/shared/lib/auth/index.ts:225`), and the default deny would refuse it                        |
| Sign-up                                                        | `/sign-up/email`                                            | Creates none (`autoSignIn: false`), and a new user has no factor. `twoFactorEnabled` in the body is ignored (probed)                                 |
| Password reset, invitation acceptance                          | none                                                        | Reset creates no session and leaves the factor on. Acceptance needs a session                                                                        |
| A project's own plugin (`auth.ts`): passkeys, email codes, SSO | its own path                                                | Refused by the default deny                                                                                                                          |
| Trusted device cookie                                          | skips the code at password sign-in                          | The server never issues one (TF3)                                                                                                                    |
| A session from before enrolment                                | already exists                                              | Ended when the factor is turned on (TF4)                                                                                                             |
| A signed session cookie whose row was deleted                  | already exists                                              | Existing limit, unchanged: `cookieCache` answers cached reads for up to 5 minutes (`index.ts:419`). `getOrgContext()` and commands read the database |
| API key                                                        | no session                                                  | Not affected (R12)                                                                                                                                   |

## Every way to lose or reset the factor

| Way                                                 | Who can do it                      | Guard                                                                                                                                |
| --------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Turn it off                                         | the user                           | current password; refused while impersonating; event, audit, mail; other sessions end                                                |
| New backup codes                                    | the user                           | the same; the old codes stop working                                                                                                 |
| Use the last backup code                            | the user                           | the page and the mail show how many are left; the app still works                                                                    |
| Admin reset                                         | global admin                       | target rules of R6; reason to check identity in the dialog; event, audit, mail; all sessions end (TF7)                               |
| Server script                                       | whoever has the server             | server access; event, audit, mail (TF7)                                                                                              |
| `/admin/update-user` with `twoFactorEnabled: false` | nobody                             | better-auth would accept it silently (probed). Already closed: `CLOSED_ADMIN_PATHS` in `admin-access.ts:22`. TF2 pins it with a test |
| `/update-user` with `twoFactorEnabled`              | nobody                             | better-auth answers 400 `FIELD_NOT_ALLOWED` (probed); GatoJS also closes the path over HTTP                                          |
| Password reset or change                            | the user, or an admin's reset link | the factor stays on                                                                                                                  |
| Losing the password while the factor is on          | user, or a stolen magic link       | removing the password and using a magic link are refused (TF2)                                                                       |
| Ten wrong codes in a row                            | whoever knows the password         | locked for 15 minutes, then it opens by itself                                                                                       |
| Replacing `BETTER_AUTH_SECRET`                      | the operator                       | every enrolment becomes unreadable. Use versioned `BETTER_AUTH_SECRETS` (TF9 documents it); otherwise reset users                    |
| Setting `auth.twoFactor` off                        | the developer                      | everyone signs in with a password alone; enrolments stay in the database (R12)                                                       |
| Removing the account                                | global admin                       | the row goes with the user (`onDelete: Cascade`)                                                                                     |

## Findings: where the spec and the installed code differ

None of these reopens a decision. Each one is already built into the tasks. "Probed" means run against better-auth 1.7.31 with its in-memory adapter; the probe was deleted.

| #   | Spec                                                                                                  | Code                                                                                                                                                                                                                                                        | In this plan                                                                                                                                                                 |
| --- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `/change-password` creates its session "in the same transaction".                                     | `prismaAdapter(authPrisma, …)` (`src/shared/lib/auth/index.ts:193`) has no `transaction: true`, and the adapter's default is `false`. A refusal there would come after all sessions are deleted and the password is changed.                                | TF2 keeps `/change-password` on the list and tests the whole flow, not only the list.                                                                                        |
| 2   | R2: the magic link landing page shows "password and code", so better-auth never deletes the password. | The page can be skipped. A `GET` of `/api/auth/magic-link/verify` without `Sec-Fetch-Site` goes straight to the endpoint (`magic-link-verify-origin.ts:20`). Probed: for an unverified email the password row is gone and only then the session is refused. | TF2 refuses on the server before the token is used. The page in TF5 is only the friendly text.                                                                               |
| 3   | A code thrown while creating a session reaches the sign-in page.                                      | True for an error thrown by the endpoint. An error thrown by a `before` hook skips every `after` hook (`ba:api/dispatch.mjs:231`), so the browser would show JSON.                                                                                          | TF2 throws a redirect, built with `sameOriginErrorUrl` (`magic-link-verify-error.ts:13`).                                                                                    |
| 4   | "Unverified": how our `after` hook meets the plugin's.                                                | Probed: core `hooks.after` runs first and still sees the session that is about to be deleted. Plugins listed after `twoFactor` see `newSession: null`.                                                                                                      | Nothing in core `hooks.after` may treat `newSession` on `/sign-in/email` as a finished sign-in. `twoFactorPlugins` goes before `authPlugins`, so module hooks see the truth. |
| 5   | R7 closes three endpoints.                                                                            | better-auth has `disabledPaths`: 404 over HTTP only (`ba:api/index.mjs:169`). Probed.                                                                                                                                                                       | TF1 uses it; no hook needed.                                                                                                                                                 |
| 6   | Not mentioned.                                                                                        | `verify-totp` and `verify-backup-code` also answer a signed-in user. There they count no failures and take no lock (`isSignIn` in `ba:plugins/two-factor/totp/index.mjs`), so a stolen session can test codes, and a backup code is spent for nothing.      | TF3 refuses both when a session exists, except the first code of an enrolment.                                                                                               |
| 7   | R7 forces `trustDevice` to `false`.                                                                   | The backup endpoint has a second switch, `disableSession: true`. Probed: it spends the code and ends the challenge without signing in. A hook cannot remove a body key, because hook results are merged over the body; it must set `false`.                 | TF3 sets both to `false`.                                                                                                                                                    |
| 8   | R10: a used code answers `INVALID_CODE`.                                                              | The reservation refuses before the plugin counts, so a repeated code does not use up an attempt. This gives an attacker nothing: the answer is the same as before.                                                                                          | TF3 states it as a behavior.                                                                                                                                                 |
| 9   | "Too many attempts. Try again in 15 minutes." for limits.                                             | There are three limits with three answers. Sixth try in one challenge: 400 `TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE`, and signing in again helps at once. Ten failures: 429 `ACCOUNT_TEMPORARILY_LOCKED`. Three requests in 10 seconds: 429 with no code at all. | TF5 maps them to `expired`, `locked` and a new `rate-limited` text.                                                                                                          |
| 10  | Codes are typed by people.                                                                            | Both checks compare the exact string. Probed: `" 559145"` and a backup code without its hyphen are wrong codes and count as failures. Backup codes are case-sensitive.                                                                                      | TF5 cleans the input in the browser before sending.                                                                                                                          |
| 11  | The session keeps its active organization (behaviour 8).                                              | Probed: when the plugin replaces a session, `session.create.before` receives the key `activeOrganizationId`; for a new sign-in the key is absent.                                                                                                           | TF2 uses that difference.                                                                                                                                                    |
| 12  | No service mode audit row before the code.                                                            | The replaced session on enable and disable would also write `organization.entered` again (`index.ts:396`).                                                                                                                                                  | TF2 covers both cases.                                                                                                                                                       |
| 13  | The sign-in methods list lets a user remove their password.                                           | The list never offers it (`sign-in-methods-list.tsx:92`). Only a direct call to `/unlink-account` can. Its body has `accountId`, not a provider name.                                                                                                       | TF2 guards the endpoint; no UI change.                                                                                                                                       |
| 14  | Table `TwoFactor` as in the plugin.                                                                   | The plugin declares plain indexes on `secret` and `userId`. Two parallel `enable` calls could create two rows, and later reads pick any of them.                                                                                                            | TF1 makes `userId` unique and skips the useless index on an encrypted value.                                                                                                 |
| 15  | The dev console needs redaction of `code`, `totpURI`, `backupCodes`.                                  | No probe records better-auth request or response bodies. Redacting every key named `code` would blank error codes in the logs, for example `{ code: result.code }` in `index.ts`. `redact` already masks `secret=` inside a URL.                            | TF4 adds `totpuri` and `backupcodes` only.                                                                                                                                   |
| 16  | The answer of the first code shows the new state.                                                     | Probed: it carries the old session token and `twoFactorEnabled: false`.                                                                                                                                                                                     | TF6 ignores the body and refreshes the page.                                                                                                                                 |
| 17  | "One migration".                                                                                      | GatoJS commits no migrations (ADR-13); each project creates its own.                                                                                                                                                                                        | TF10's release note gives the command.                                                                                                                                       |
| 18  | People without a known password see "Set a password first".                                           | People invited while passwords were off have a random password nobody knows (`invite-user-command.ts:119`), so the app cannot tell.                                                                                                                         | TF6 also shows "Forgot your password?" next to the password field.                                                                                                           |
| 19  | Mail in `en` and `pl`.                                                                                | Users have no stored language. A request gives one through `localeFromRequest`; an event subscriber has none.                                                                                                                                               | TF4 sends the mail from the auth hook, not from a subscriber. The admin reset uses the admin's language, as the password reset mail does.                                    |

Small limits we accept: a backup code is spent even when the account turns out to be suspended at that moment; a social account with the same verified email may still be linked before the sign-in is refused, as today.

## Order with other work

- **Tenant guard** (`feat/tenant-guard`) must be on `main` before TF2, TF4 and TF7. It changes `index.ts`, `events-plugin.ts` and `account-write.ts`, and allows `authPrisma` only in `src/shared/lib/auth/index.ts`. New code uses `prisma` or better-auth's `internalAdapter`. `User`, `TwoFactor`, `Session` and `Verification` have no `organizationId`, so none of these queries needs an exit.
- **TF1** may start earlier on a branch from `main`: it does not touch those files except one line in the plugin list.
- **External services client** and **API key limits** touch other files. Only the version table of TF10 can conflict.

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked (`.gato/phase` = `implement` in its worktree).
3. `test-reviewer` runs its checklist and `npm run test:mutation:task -- <changed files>`. `src/shared/lib/auth/`, `src/features/auth/services/`, `src/features/users/services/`, `src/shared/lib/events/` and `src/shared/lib/redaction/` are critical: every surviving mutant is killed or gets a human-approved `allowed` entry.
4. Gates, as listed in each task.

For integration tests start your own Postgres and set `INTEGRATION_DATABASE_URL` (its name ends with `_test`) and `INTEGRATION_REDIS_URL`. Never use another worktree's containers.

## Fixed values used in Behaviors

| Name       | Value                                                                                        |
| ---------- | -------------------------------------------------------------------------------------------- |
| `SECRET`   | `12345678901234567890` (the RFC 6238 test secret)                                            |
| `KEY`      | `GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ` (`SECRET` in Base32, what the user sees)                  |
| `NOW`      | `2027-01-15T10:00:00Z`                                                                       |
| `BACKUP-1` | `aB3dE-fG7hJ`                                                                                |
| `BACKUP-2` | `Kx9Lm-2PqRs`                                                                                |
| `ANNA`     | a user with a password, the factor on, `SECRET`, and the backup codes `BACKUP-1`, `BACKUP-2` |
| `BASIA`    | a user with a password and no factor                                                         |

Codes of `SECRET`, computed with the installed library; the first one is also the RFC's own vector:

| Time                   | Code     |
| ---------------------- | -------- |
| `1970-01-01T00:00:59Z` | `287082` |
| `2027-01-15T09:59:30Z` | `446498` |
| `2027-01-15T10:00:00Z` | `559145` |
| `2027-01-15T10:00:30Z` | `160649` |
| `2027-01-15T10:01:00Z` | `829898` |
| `2027-01-15T10:01:30Z` | `725266` |

At `NOW` the codes `446498`, `559145` and `160649` are valid; `829898` and `287082` are not.

Test setup: fake only `Date` (`vi.useFakeTimers({ toFake: ["Date"] })`). Build `ANNA` by inserting the `TwoFactor` row with `symmetricEncrypt` from `better-auth/crypto` and `(await auth.$context).secretConfig`. A code works once, so a test that needs three codes uses the three valid ones. Put the helper in `src/test/integration/two-factor-user.ts` (TF2 creates it).

## Messages and locale

GatoJS ships `pl` and `en`. Namespace `auth` (`src/features/auth/i18n/{en,pl}.json`) unless the key says otherwise. The first twelve rows come from the spec.

| Key                                | pl                                                                                             | en                                                                                        |
| ---------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `two-factor-title`                 | Uwierzytelnianie dwuskładnikowe                                                                | Two-factor authentication                                                                 |
| `two-factor-scan`                  | Zeskanuj kod w aplikacji uwierzytelniającej albo wpisz klucz ręcznie.                          | Scan the code with your authenticator app or enter the key by hand.                       |
| `two-factor-code-title`            | Podaj kod z aplikacji                                                                          | Enter the code from your app                                                              |
| `two-factor-use-backup`            | Użyj kodu zapasowego                                                                           | Use a backup code                                                                         |
| `two-factor-backup-warning`        | Zapisz te kody w bezpiecznym miejscu. Każdy działa raz i nie zobaczysz ich ponownie.           | Save these codes in a safe place. Each works once, and you will not see them again.       |
| `two-factor-backup-saved`          | Kody są zapisane                                                                               | I have saved the codes                                                                    |
| `two-factor-other-methods`         | Gdy ta opcja jest włączona, zalogujesz się tylko hasłem i kodem.                               | While this is on, you can sign in only with your password and a code.                     |
| `two-factor-needs-password`        | Najpierw ustaw hasło.                                                                          | Set a password first.                                                                     |
| `error-second-factor`              | Zaloguj się hasłem i kodem z aplikacji.                                                        | Sign in with your password and a code from your app.                                      |
| `error-two-factor-code`            | Kod jest nieprawidłowy albo został już użyty. Sprawdź, czy telefon ustawia czas automatycznie. | The code is wrong or was already used. Check that your phone sets its time automatically. |
| `error-two-factor-locked`          | Zbyt wiele prób. Spróbuj ponownie za 15 minut.                                                 | Too many attempts. Try again in 15 minutes.                                               |
| `error-two-factor-expired`         | Czas na podanie kodu minął. Zaloguj się ponownie.                                              | This sign-in has expired. Sign in again.                                                  |
| `error-two-factor-rate-limited`    | Zbyt wiele prób w krótkim czasie. Odczekaj 10 sekund.                                          | Too many attempts in a short time. Wait 10 seconds.                                       |
| `error-two-factor-backup-code`     | Ten kod zapasowy jest nieprawidłowy albo został już użyty.                                     | This backup code is wrong or was already used.                                            |
| `error-two-factor-password`        | Hasło jest nieprawidłowe.                                                                      | The password is wrong.                                                                    |
| `error-two-factor-already-on`      | Uwierzytelnianie dwuskładnikowe jest już włączone. Odśwież stronę.                             | Two-factor authentication is already on. Refresh the page.                                |
| `error-two-factor-remove-password` | Najpierw wyłącz uwierzytelnianie dwuskładnikowe.                                               | Turn off two-factor authentication first.                                                 |
| `error-two-factor-generic`         | Coś poszło nie tak. Spróbuj ponownie.                                                          | Something went wrong. Try again.                                                          |
| `two-factor-description-off`       | Przy logowaniu hasłem poprosimy też o kod z aplikacji na telefonie.                            | When you sign in with your password, we also ask for a code from an app on your phone.    |
| `two-factor-description-on`        | Włączone. Pozostałe kody zapasowe: {remaining}.                                                | On. Backup codes left: {remaining}.                                                       |
| `two-factor-enable`                | Włącz                                                                                          | Turn on                                                                                   |
| `two-factor-disable`               | Wyłącz                                                                                         | Turn off                                                                                  |
| `two-factor-new-codes`             | Utwórz nowe kody zapasowe                                                                      | Create new backup codes                                                                   |
| `two-factor-new-codes-hint`        | Poprzednie kody przestaną działać.                                                             | The previous codes will stop working.                                                     |
| `two-factor-password-label`        | Obecne hasło                                                                                   | Current password                                                                          |
| `two-factor-key-label`             | Klucz                                                                                          | Key                                                                                       |
| `two-factor-qr-label`              | Kod QR dla aplikacji uwierzytelniającej                                                        | QR code for your authenticator app                                                        |
| `two-factor-code-label`            | Kod z aplikacji                                                                                | Code from the app                                                                         |
| `two-factor-backup-label`          | Kod zapasowy                                                                                   | Backup code                                                                               |
| `two-factor-backup-title`          | Kody zapasowe                                                                                  | Backup codes                                                                              |
| `two-factor-use-app`               | Użyj kodu z aplikacji                                                                          | Use a code from the app                                                                   |
| `two-factor-confirm`               | Potwierdź                                                                                      | Confirm                                                                                   |
| `two-factor-lost-phone`            | Nie masz telefonu ani kodów zapasowych? Skontaktuj się z administratorem.                      | No phone and no backup codes? Contact your administrator.                                 |
| `two-factor-blocked`               | Niedostępne, gdy działasz jako inny użytkownik.                                                | Not available while you act as another user.                                              |
| `two-factor-toast-on`              | Uwierzytelnianie dwuskładnikowe jest włączone                                                  | Two-factor authentication is on                                                           |
| `two-factor-toast-off`             | Uwierzytelnianie dwuskładnikowe jest wyłączone                                                 | Two-factor authentication is off                                                          |

Mail `auth.two-factor-changed`, under `auth.emails.two-factor-changed`:

| Key                        | pl                                                                                                                       | en                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `subject`                  | Zmiana w zabezpieczeniach konta                                                                                          | A change in your account security                                                                              |
| `enabled`                  | Uwierzytelnianie dwuskładnikowe zostało włączone. Pozostałe sesje zostały zakończone.                                    | Two-factor authentication was turned on. Your other sessions were ended.                                       |
| `disabled`                 | Uwierzytelnianie dwuskładnikowe zostało wyłączone. Pozostałe sesje zostały zakończone.                                   | Two-factor authentication was turned off. Your other sessions were ended.                                      |
| `backup-codes-regenerated` | Utworzono nowe kody zapasowe. Poprzednie przestały działać.                                                              | New backup codes were created. The previous ones no longer work.                                               |
| `backup-code-used`         | Do zalogowania użyto kodu zapasowego. Pozostałe kody: {remaining}.                                                       | A backup code was used to sign in. Codes left: {remaining}.                                                    |
| `reset`                    | Administrator zresetował uwierzytelnianie dwuskładnikowe. Do logowania wystarczy hasło, dopóki nie włączysz go ponownie. | An administrator reset two-factor authentication. Your password alone signs you in until you turn it on again. |
| `footer`                   | Jeśli to nie Ty, skontaktuj się z administratorem.                                                                       | If this was not you, contact your administrator.                                                               |

Namespaces `users` and `audit-logs`:

| Key                                                  | pl                                                                                             | en                                                                                 |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `users.action-reset-two-factor`                      | Zresetuj uwierzytelnianie dwuskładnikowe                                                       | Reset two-factor authentication                                                    |
| `users.confirm-reset-two-factor`                     | Zresetować uwierzytelnianie dwuskładnikowe użytkownika {name}?                                 | Reset two-factor authentication for {name}?                                        |
| `users.reset-two-factor-hint`                        | Najpierw potwierdź tożsamość tej osoby poza aplikacją. Wszystkie jej sesje zostaną zakończone. | First confirm this person's identity outside the app. All their sessions will end. |
| `users.toast-two-factor-reset`                       | Uwierzytelnianie dwuskładnikowe zostało zresetowane                                            | Two-factor authentication was reset                                                |
| `users.toast-two-factor-reset-mail-failed`           | Zresetowano, ale nie udało się wysłać wiadomości do użytkownika                                | It was reset, but the email to the user could not be sent                          |
| `users.errors.reset-two-factor-failed`               | Nie udało się zresetować uwierzytelniania dwuskładnikowego                                     | Could not reset two-factor authentication                                          |
| `users.errors.two-factor-not-enabled`                | To konto nie ma włączonego uwierzytelniania dwuskładnikowego                                   | Two-factor authentication is not on for this account                               |
| `audit-logs.action-account-two-factor-enabled`       | Włączono uwierzytelnianie dwuskładnikowe                                                       | Two-factor authentication turned on                                                |
| `audit-logs.action-account-two-factor-disabled`      | Wyłączono uwierzytelnianie dwuskładnikowe                                                      | Two-factor authentication turned off                                               |
| `audit-logs.action-account-backup-codes-regenerated` | Utworzono nowe kody zapasowe                                                                   | New backup codes created                                                           |
| `audit-logs.action-account-backup-code-used`         | Zalogowano kodem zapasowym                                                                     | Signed in with a backup code                                                       |
| `audit-logs.action-user-two-factor-reset`            | Zresetowano uwierzytelnianie dwuskładnikowe                                                    | Two-factor authentication reset                                                    |

## Waves

| Wave          | Tasks         | Notes                                                              |
| ------------- | ------------- | ------------------------------------------------------------------ |
| 1             | TF1           | setting, tables, plugin; everything else needs it                  |
| 2             | TF2, TF3, TF5 | disjoint files: `index.ts` and guards; rules plugin; sign-in pages |
| 3             | TF4, TF6      | events and mail; account section                                   |
| 4             | TF7, TF9      | admin reset needs the event and the mail of TF4; ADR and docs      |
| 5             | TF8           | the whole flow in a browser                                        |
| 6             | TF10          | versions, reviews, pull request to `main`                          |
| after release | TF11          | gatojs-docs                                                        |

TF2, TF3, TF4, TF5 and TF6 all add keys to `src/features/auth/i18n/*.json` or `src/shared/lib/auth/error-messages.ts`. To avoid conflicts TF1 adds **all** keys of the first table; the others only use them.

## Task table

Estimates are working days of one developer, tests and review fixes included.

| Task | Title                                     | Branch                           | Depends on        | Who                       | Estimate |
| ---- | ----------------------------------------- | -------------------------------- | ----------------- | ------------------------- | -------- |
| TF1  | Setting, tables, plugin wiring            | `feat/two-factor-tf1-setting`    | none              | senior                    | 1.5      |
| TF2  | Session guard on every path               | `feat/two-factor-tf2-guard`      | TF1, tenant guard | senior                    | 2.5      |
| TF3  | Code rules: single use, no trusted device | `feat/two-factor-tf3-code-rules` | TF1               | senior                    | 1.5      |
| TF4  | Events, other sessions, audit, mail       | `feat/two-factor-tf4-events`     | TF2, TF3          | senior                    | 2        |
| TF5  | Code page, sign-in form, error texts      | `feat/two-factor-tf5-sign-in`    | TF1               | junior with senior review | 2        |
| TF6  | Account section                           | `feat/two-factor-tf6-account`    | TF1, TF2, TF5     | junior with senior review | 2        |
| TF7  | Admin reset and server script             | `feat/two-factor-tf7-reset`      | TF4               | senior                    | 2        |
| TF8  | End-to-end tests and screenshots          | `test/two-factor-tf8-e2e`        | TF5, TF6, TF7     | junior with senior review | 1        |
| TF9  | ADR, `AGENTS.md`, skills                  | `docs/two-factor-tf9-adr`        | TF2, TF3, TF4     | junior with senior review | 0.5      |
| TF10 | Versions, reviews, PR to `main`           | `chore/two-factor-tf10-release`  | TF1 to TF9        | senior                    | 0.5      |
| TF11 | Public docs                               | in `webamigos/gatojs-docs`       | TF10 released     | junior                    | 1        |

Total: 16.5 days. Critical path to the pull request: TF1, TF2, TF4, TF7, TF8, TF10 (9.5 days).

## TF1. Setting, tables, plugin wiring

**Branch:** `feat/two-factor-tf1-setting` · Depends on: none · Status: todo · Who: senior · Estimate: 1.5 days

Why: one key in `src/gato.config.ts` turns the feature on; without it nothing changes. R1, R4, R12.

Versions: none (integration branch).

Seams:

- `src/shared/lib/modules/gato-config-auth.ts`: `GatoAuth.twoFactor?: boolean`; `AuthSettings.twoFactorEnabled: boolean` (default `false`); `twoFactorProblems(auth: GatoAuth): string[]`, called in `authProblems` after `passwordSwitchProblems`.
- `prisma/schema/auth.prisma`: `User.twoFactorEnabled Boolean? @default(false) @map("two_factor_enabled")`, `User.twoFactor TwoFactor?`, both outside the `gato:relations` region, and

  ```prisma
  model TwoFactor {
    id                      String    @id @default(uuid(4)) @db.Uuid
    secret                  String
    backupCodes             String    @map("backup_codes")
    userId                  String    @unique @map("user_id") @db.Uuid
    verified                Boolean?  @default(true)
    failedVerificationCount Int?      @default(0) @map("failed_verification_count")
    lockedUntil             DateTime? @map("locked_until")

    user User @relation(fields: [userId], references: [id], onDelete: Cascade)

    @@map("two_factors")
  }
  ```

- `src/shared/lib/auth/two-factor.ts` (new): `CLOSED_TWO_FACTOR_PATHS: readonly string[]` = `["/two-factor/get-totp-uri", "/two-factor/send-otp", "/two-factor/verify-otp"]`; `twoFactorPlugins(input: { settings: AuthSettings; issuer: string }): BetterAuthPlugin[]`, `[]` when off, otherwise `twoFactor({ issuer, skipVerificationOnEnable: false })`. No `otpOptions`, no `allowPasswordless`.
- `src/shared/lib/auth/index.ts`: `...twoFactorPlugins({ settings: authSettings, issuer: project.name })` before `...authPlugins`; `disabledPaths: [...CLOSED_TWO_FACTOR_PATHS]`, always.
- `src/shared/lib/auth/two-factor-url.ts` (new): `twoFactorPageHref(location: { pathname: string; search: string }): string`.
- `src/shared/lib/auth/client.ts`: `twoFactorClient({ onTwoFactorRedirect: () => window.location.assign(twoFactorPageHref(window.location)) })`, always present, like `magicLinkClient()`.
- `src/shared/lib/app/two-factor-enabled.ts` (new), like `password-enabled.ts`: `twoFactorEnabled(): boolean`.
- All message keys of the first table, `pl` and `en`.

### Behaviors

1. No `auth` key -> `twoFactorEnabled: false`; `twoFactorPlugins(…)` -> `[]`; `POST /api/auth/two-factor/enable` -> 404.
2. `twoFactor: true` -> `authProblems` returns `[]`, and `auth.options.plugins` contains one plugin with the id `two-factor`.
3. `twoFactor: "yes"` -> `["auth.twoFactor: must be true or false"]`.
4. `twoFactor: true`, `password: { enabled: false }`, `magicLink: true` -> `["auth.twoFactor: needs password sign-in; remove auth.password.enabled: false or auth.twoFactor"]`. `twoFactor: false` with the same -> `[]`.
5. On: `POST /two-factor/get-totp-uri`, `/two-factor/send-otp`, `/two-factor/verify-otp` with a session -> 404 each.
6. On, `BASIA` enables with her password -> 200; the body has a `totpURI` starting with `otpauth://totp/Gato%20Project:` and ten different `backupCodes` matching `^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$`; her row has `verified: false`; `User.twoFactorEnabled` is `false`; signing out and in with the password alone works.
7. A wrong password -> 400 `INVALID_PASSWORD`, no row. No password -> 400, no row. No session -> 401.
8. The stored `secret` and `backupCodes` contain neither the key nor any code in clear text.
9. Two parallel `enable` calls for one user -> one row in `two_factors`.
10. Deleting the user deletes the row.
11. `twoFactorPageHref({ pathname: "/en/sign-in", search: "?next=/invoices" })` -> `/en/two-factor?next=%2Finvoices`; `{ pathname: "/sign-in", search: "" }` -> `/two-factor`; `next=//evil.example` -> no `next`.
12. `POST /sign-up/email` with `twoFactorEnabled: true` -> the new user has `twoFactorEnabled: false`.

### Mutations to kill

- The default of `twoFactorEnabled` becomes `true` -> 1.
- The check with passwords off is removed, or also fires for `twoFactor: false` -> 4.
- `disabledPaths` is empty or misses one path -> 5.
- `skipVerificationOnEnable: true` -> 6.
- `@unique` on `userId` is removed -> 9.
- The `next` value is not passed through `safeNextPath` -> 11.

How to verify yourself: set `auth: { twoFactor: true }` in `src/gato.config.ts` (do not commit it), run `npm run dev:local`, sign in, and in the browser console call `fetch("/api/auth/two-factor/enable", …)` with your password. You get a `totpURI`; `get-totp-uri` answers 404.

Gates: `npm run verify`; `npm run test:integration`; the `gato-code-review` skill.

## TF2. Session guard on every path

**Branch:** `feat/two-factor-tf2-guard` · Depends on: TF1, tenant guard on `main` · Status: todo · Who: senior · Estimate: 2.5 days

Why: the plugin asks for a code only after a password. Without this task a magic link, Google or any future method signs in without the factor. R2, R3, R5; findings 1, 2, 3, 11, 12, 13.

Versions: none (integration branch).

Seams:

- `src/shared/lib/auth/two-factor-session-guard.ts` (new):
  - `SECOND_FACTOR_SESSION_PATHS: readonly string[]` = `["/sign-in/email", "/two-factor/verify-totp", "/two-factor/verify-backup-code", "/change-password", "/admin/impersonate-user"]`.
  - `refusesSession(input: { twoFactorEnabled: boolean | null | undefined; path: string | undefined }): boolean`.
  - `assertSecondFactorPath(input: { settingOn: boolean; path: string | undefined; userId: string }): Promise<void>`: reads `twoFactorEnabled` from the database, never from the session; throws `APIError("FORBIDDEN", { code: "SECOND_FACTOR_REQUIRED", message: "Sign in with your password and a code" })`.
  - `startsNewVisit(input: { path: string | undefined; twoFactorEnabled: boolean; replacesSession: boolean }): boolean`: `false` for `/sign-in/email` of a user with the factor, and for a replaced session. `trackServiceModeEntry` runs only when it is `true`.
- `src/shared/lib/auth/two-factor-magic-link.ts` (new): `secondFactorMagicLinkRedirect(input: { token: string | undefined; errorCallbackURL: string | undefined; appUrl: string; now: Date }): Promise<string | null>`. It finds the email with `magicLinkEmailForToken`, then the user, and answers the sign-in address with `error=SECOND_FACTOR_REQUIRED`, or `null`.
- `src/shared/lib/auth/two-factor-unlink.ts` (new): `assertPasswordNotUnlinked(ctx)`, for `/unlink-account`: 403 `TWO_FACTOR_NEEDS_PASSWORD` when the account in the body belongs to the user, its `providerId` is `credential`, and the factor is on.
- `src/shared/lib/auth/index.ts`:
  - `session.create.before`: `assertSecondFactorPath` next to `assertSocialSessionAllowed`; keep `session.activeOrganizationId` when the key is present with a string, otherwise the default as today.
  - `session.create.after`: `trackServiceModeEntry` only when `startsNewVisit`. The hook gets the endpoint context as its second argument.
  - `hooks.before`: the magic link check after `magicLinkLandingRedirect`, thrown as `ctx.redirect(...)`; the unlink check after the authoritative session check.
- `src/shared/lib/auth/error-messages.ts`: `SECOND_FACTOR_REQUIRED: "auth.error-second-factor"`, `TWO_FACTOR_NEEDS_PASSWORD: "auth.error-two-factor-remove-password"`.
- `src/test/integration/two-factor-user.ts` (new): builds `ANNA`.

### Behaviors

1. `refusesSession({ twoFactorEnabled: true, path })` -> `false` for the five listed paths; `true` for `"/magic-link/verify"`, `"/callback/:id"`, `"/sign-in/social"`, `"/sign-in/email-otp"`, `"/sign-in/passkey"`, `"/two-factor/verify-otp"`, `"/verify-email"`, `"/sign-in/email/"`, `""` and `undefined`. With `false`, `null` or `undefined` -> always `false`.
2. `ANNA` signs in with her password -> 200 `{ twoFactorRedirect: true, twoFactorMethods: ["totp"] }`; no row in `sessions`; no `Set-Cookie` with a non-empty session token or session data; `/get-session` with the returned cookies -> `null`.
3. She then sends `559145` at `NOW` -> 200, one session row, `/get-session` returns her.
4. `ANNA` opens a magic link from the landing page -> 302 to `/sign-in?method=magic-link&error=SECOND_FACTOR_REQUIRED`; no session; the token is not consumed.
5. The same with `emailVerified: false` and a direct `GET` without `Sec-Fetch-Site` -> the same answer; her password account still exists; `emailVerified` is still `false`; her password still signs her in.
6. `errorCallbackURL=https://evil.example/x` in 4 -> the redirect stays on `APP_URL`.
7. `ANNA` signs in with the stub social provider -> 302 to the sign-in page with `error=SECOND_FACTOR_REQUIRED`; no session. With an id token on `/sign-in/social` -> 403 `SECOND_FACTOR_REQUIRED`; no session.
8. `BASIA`: magic link, social and password each -> a session, as today.
9. A test plugin that creates a session for `ANNA` on `/test/sign-in` -> 403 `SECOND_FACTOR_REQUIRED`. `createSession` outside any endpoint -> the same.
10. `ANNA`, signed in, changes her password -> success; the new password is stored; one session, the new one; the factor is still on.
11. `ANNA` resets her password by mail -> `twoFactorEnabled` is still `true`; signing in with the new password asks for a code.
12. An allowed admin impersonates `ANNA` -> a session with `impersonatedBy`, no code. During it `POST /two-factor/disable` with her password -> 403 `IMPERSONATION_BLOCKED`. Stopping -> the admin's own session.
13. A superadmin with the factor, not a member of the default organization, sends the password -> no `organization.entered` row; after the code -> exactly one row.
14. The same superadmin works in organization B and turns the factor off -> the session has organization B; no new `organization.entered` row. The same when turning it on.
15. `ANNA` calls `/unlink-account` with the id of her password account while a social account is linked -> 403 `TWO_FACTOR_NEEDS_PASSWORD`; the account is there. With the id of the social account -> 200. With the id of `BASIA`'s account -> 400, as today.
16. Suspended after the challenge started, `ANNA` sends a valid code -> 403 `BANNED_USER`, no session.
17. An admin calls `/admin/update-user` with `{ userId: ANNA, data: { twoFactorEnabled: false } }` over HTTP -> 403 `ADMIN_PANEL_ONLY`; the factor is on.
18. Setting off, `ANNA`'s data still in the database -> password alone, magic link and social each give a session.
19. The database read in the guard fails -> no session (the error is not swallowed).

### Mutations to kill

- `/magic-link/verify`, `/callback/:id` or `/two-factor/verify-otp` added to the list -> 1, 4, 7.
- An `undefined` path is allowed -> 1, 9.
- `includes` becomes `startsWith` -> 1 (`/sign-in/email-otp`).
- `/change-password` or `/admin/impersonate-user` removed -> 10, 12.
- `=== true` becomes a truthy check or is inverted -> 1, 8.
- The server check before the magic link endpoint is removed, leaving only the page -> 5.
- `sameOriginErrorUrl` is skipped -> 6.
- `trackServiceModeEntry` runs without the condition -> 13, 14.
- The active organization of a replaced session is reset -> 14.
- The unlink check ignores `providerId` or the owner of the account -> 15.
- The guard runs with the setting off -> 18.

How to verify yourself: with the setting on, enrol a user (TF1), then ask for a magic link for the same address and open it. You land on the sign-in page and the link has not signed you in. Check in `psql` that `accounts` still has the `credential` row.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:gate`; the `gato-code-review` and `gato-security-review` skills.

## TF3. Code rules: single use, no trusted device

**Branch:** `feat/two-factor-tf3-code-rules` · Depends on: TF1 · Status: todo · Who: senior · Estimate: 1.5 days

Why: the plugin accepts the same code again for about 90 seconds, lets any client ask for a 30-day skip, and checks codes for signed-in users without counting. R7, R10; findings 6, 7, 8.

Versions: none (integration branch).

Seams:

- `src/shared/lib/auth/two-factor-code-use.ts` (new): `TOTP_CODE_RESERVED_SECONDS = 120`; `totpCodeIdentifier(userId: string, code: string): string` = `two-factor-code:` + SHA-256 hex of `<userId>:<code>`; `reserveTotpCode(adapter, input: { userId: string; code: string; now: Date }): Promise<boolean>`. Same mechanism as `claimMagicLinkCooldown`: first `findVerificationValue`, which removes an expired row, then `reserveVerificationValue`.
- `src/shared/lib/auth/two-factor-rules-plugin.ts` (new): `twoFactorRulesPlugin`, id `gato-two-factor-rules`, with one `before` hook for `/two-factor/verify-totp` and `/two-factor/verify-backup-code`:
  1. An authoritative session exists: continue only for `/two-factor/verify-totp` with `twoFactorEnabled` not `true` (enrolment). Otherwise 403 `TWO_FACTOR_NOT_PENDING`.
  2. For `/two-factor/verify-totp` with a code matching `^\d{6}$`: find the user (the session, or the row named by the signed `two_factor` cookie) and reserve the code. Already reserved: 401 `INVALID_CODE`. No user, or another format: pass on, the plugin answers.
  3. Return `{ context: { body: { trustDevice: false, disableSession: false } } }`.
- `src/shared/lib/auth/two-factor.ts`: adds the plugin to the array.

The cookie name `two_factor` is not exported by better-auth. Behavior 1 fails if an upgrade renames it.

### Behaviors

All in one integration file on Postgres; the in-memory adapter does not enforce the unique key that the reservation needs.

1. At `NOW`, `ANNA` signs in and sends `559145` -> a session. A second sign-in with `559145` -> 401 `INVALID_CODE`, no session, `failedVerificationCount` is `0`. With `160649` -> a session.
2. Two parallel requests with the same code in two challenges -> exactly one session.
3. `ANNA`'s code reserved, another user with the same secret sends the same code -> a session (the key contains the user).
4. The enrolment code used again for the first sign-in in the same minute -> 401 `INVALID_CODE`.
5. `code: "829898"` at `NOW` -> 401 `INVALID_CODE`; `failedVerificationCount` is `1`. `446498` -> a session.
6. Five different wrong codes in one challenge -> 401 each; a sixth, different one -> 400 `TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE`; then a correct code in the same challenge -> 401 `INVALID_TWO_FACTOR_COOKIE`.
7. Ten different wrong codes in two challenges from `NOW` -> `lockedUntil` is `2027-01-15T10:15:00Z`; a correct code -> 429 `ACCOUNT_TEMPORARILY_LOCKED`; at `10:15:01Z` a new sign-in with a fresh correct code -> a session and `failedVerificationCount: 0`.
8. `trustDevice: true` with a correct code -> a session, no `trust_device` cookie, no `trust-device-` row. The next password sign-in asks for a code.
9. `BACKUP-1` -> a session. `BACKUP-1` again -> 401 `INVALID_BACKUP_CODE`. `BACKUP-2` with `disableSession: true` -> a session.
10. `ANNA`, signed in, sends a valid code to either endpoint -> 403 `TWO_FACTOR_NOT_PENDING`; no backup code is used up.
11. A user without the factor, signed in, confirms enrolment with the first code -> 200, the factor is on.
12. The challenge is 10 minutes and 1 second old -> 401 `INVALID_TWO_FACTOR_COOKIE`. A `two_factor` cookie with a changed signature -> the same.
13. The reservation cannot be written (database error) -> 500, no session.
14. At `NOW` + 121 seconds the reservation has expired -> `reserveTotpCode` with the same input returns `true`.

### Mutations to kill

- The reservation result is ignored, or the user is left out of the key -> 1, 3.
- The expired row is not removed first -> 14.
- `120` becomes `0` or `30` -> a case at `NOW` + 60 seconds with `160649`, still valid then: the second use must be refused.
- `trustDevice` or `disableSession` is no longer forced -> 8, 9.
- The session check is removed, or also blocks enrolment -> 10, 11.
- A failing reservation lets the code through -> 13.

How to verify yourself: sign in with a code, sign out, and sign in again with the same code before it changes. It is refused; the next code works.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:gate`; the `gato-code-review` and `gato-security-review` skills.

## TF4. Events, other sessions, audit, mail

**Branch:** `feat/two-factor-tf4-events` · Depends on: TF2, TF3 · Status: todo · Who: senior · Estimate: 2 days

Why: a change of the factor must leave a trace, reach the owner of the account and end sessions an attacker may hold. R7, R8, R9.

Versions: none (integration branch).

Seams:

- `src/shared/lib/events/core-events.ts`, all `userEvent`: `account.two-factor-enabled`, `account.two-factor-disabled`, `account.backup-codes-regenerated`, `users.two-factor-reset` with `{ userId: string }`; `account.backup-code-used` with `{ userId: string; remaining: number }` (integer, 0 or more).
- `src/shared/lib/auth/two-factor-backup-codes.ts` (new): `countBackupCodes(encrypted: string, key: SecretConfig): Promise<number>`, with `symmetricDecrypt` from `better-auth/crypto`. It returns only a number, so no caller can leak a code. `SecretConfig` stands for the type of `auth.$context.secretConfig`.
- `src/shared/lib/auth/two-factor-change.ts` (new): `twoFactorChangeOf(input: { path: string; returned: unknown; sessionUser: { id: string; twoFactorEnabled?: boolean | null } | null; newSession: { userId: string; token: string } | null }): TwoFactorChange | null`, pure:

  | Path                                | Condition                                               | Change                     |
  | ----------------------------------- | ------------------------------------------------------- | -------------------------- |
  | `/two-factor/verify-totp`           | new session, and a session user whose factor was not on | `enabled`                  |
  | `/two-factor/disable`               | returned `status: true`                                 | `disabled`                 |
  | `/two-factor/generate-backup-codes` | returned `status: true`                                 | `backup-codes-regenerated` |
  | `/two-factor/verify-backup-code`    | new session                                             | `backup-code-used`         |
  | anything else, or an error          |                                                         | `null`                     |

- `src/shared/lib/auth/two-factor-events-plugin.ts` (new): `createTwoFactorEventsPlugin(send: SendCoreMail)`, one `after` hook. Order: end the other sessions (`enabled`, `disabled`), emit, mail. Each step logs its failure and the next one still runs; the change itself is already stored. `emitLogged` in `events-plugin.ts` is exported and reused. `twoFactorPlugins` gets a `send` input, like `magicLinkPlugins`.
- `src/shared/lib/mail/emails/two-factor-changed.tsx` (new): id `auth.two-factor-changed`, props `{ change: "enabled" | "disabled" | "backup-codes-regenerated" | "backup-code-used" | "reset"; remaining: number | null }`, not `sensitive`: it carries no link or code.
- `src/features/audit-logs/`: five subscribers in `account-audit-subscribers.ts`, five entries in `module.ts`, labels. Actions: `account.two_factor_enabled`, `account.two_factor_disabled`, `account.backup_codes_regenerated`, `account.backup_code_used` (`newData: { remaining }`), `user.two_factor_reset`.
- `src/shared/lib/redaction/sensitive-keys.ts`: `totpuri` and `backupcodes` are redacted, by exact name. Not `code` (finding 15).
- `extension-points.json` of `account` (four events), `users` (one), `auth` (mail, and `authPaths` for the five open `/two-factor/*` paths), all `experimental`; then `npm run gato -- generate`.

### Behaviors

1. A user with three sessions confirms the first code in one of them -> one session row, the current one; one `account.two-factor-enabled` with `{ userId }`; one account audit row; one mail with `Two-factor authentication was turned on. Your other sessions were ended.`
2. A wrong first code -> no event, no row, no mail, three sessions.
3. `ANNA` turns it off with her password -> no `two_factors` row, `twoFactorEnabled: false`, one session, one event, one row, one mail. With a wrong password -> 400 `INVALID_PASSWORD` and nothing changes.
4. New backup codes -> ten new codes; `BACKUP-1` no longer works; the other sessions stay; one event, one row, one mail.
5. Sign-in with `BACKUP-1` -> `account.backup-code-used` with `{ userId, remaining: 1 }`; the audit row has `newData: { remaining: 1 }`; the mail says `Codes left: 1.` A wrong backup code -> nothing.
6. A normal sign-in with an app code -> none of the five events.
7. Mail text in `pl` for a request with the cookie `NEXT_LOCALE=pl`: `Do zalogowania użyto kodu zapasowego. Pozostałe kody: 1.` Every variant ends with the footer.
8. The mail server is down -> the change stands, the response is 200, one error in the log.
9. The audit subscriber throws -> the same.
10. The events, rows, mails and log lines of 1 to 5 contain neither a secret nor a code. `redact({ totpURI: "x", backupCodes: ["y"], code: "INVALID_CODE" })` -> `{ totpURI: "[REDACTED]", backupCodes: "[REDACTED]", code: "INVALID_CODE" }`.
11. Another user's sessions stay in 1 and 3.
12. The user has no active organization -> all of this still works.

### Mutations to kill

- The delete of other sessions loses `userId` or also removes the current one -> 1, 11.
- `enabled` is reported for a normal sign-in -> 6.
- `backup-code-used` is reported without a new session -> 5.
- `remaining` is counted before the code is removed -> 5.
- A failing mail or event changes the response -> 8, 9.
- `code` is added to the redacted names -> 10.

How to verify yourself: sign in in two browsers, turn the factor on in one, refresh the other: it is signed out (cached reads may take up to 5 minutes). The mail is in mailpit, the row in the "Accounts" tab of the audit log.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:gate`; the `gato-code-review` and `gato-security-review` skills.

## TF5. Code page, sign-in form, error texts

**Branch:** `feat/two-factor-tf5-sign-in` · Depends on: TF1 · Status: todo · Who: junior with senior review · Estimate: 2 days

Why: today the sign-in form treats every answer without an error as success (`sign-in-form.tsx:94`). R11; findings 9, 10.

Versions: none (integration branch).

Seams:

- `src/features/auth/components/sign-in-form.tsx`: return without navigating when `result.data` has `twoFactorRedirect: true`; the auth client is already leaving the page.
- `src/app/[locale]/(auth)/two-factor/page.tsx` (new): `notFound()` when the setting is off; otherwise the card. `"/two-factor"` is added to `routePrefixes` in `src/features/auth/module.ts`.
- `src/features/auth/components/two-factor-form.tsx` (new, client): `TwoFactorForm({ next }: { next?: string })`. One field: `inputMode="numeric"`, `autoComplete="one-time-code"`; the backup view uses a text field. Links: the other kind of code, "back to sign in".
- `src/features/auth/lib/two-factor-code.ts` (new): `normalizeTotpCode(value: string): string` removes white space; `normalizeBackupCode(value: string): string` removes white space and adds the hyphen to ten plain characters. Letter case is kept.
- `src/features/auth/lib/two-factor-error.ts` (new): `twoFactorErrorKey(error: { code?: string; status?: number }): string`.
- `magic-link-error.ts` (`KEYS`) and `social-error.ts` (`PLAIN_KEYS`): `SECOND_FACTOR_REQUIRED: "auth.error-second-factor"`.
- `src/app/[locale]/(auth)/magic-link/page.tsx`: when the setting is on and the user of the token has the factor, show `error-second-factor` and a link to sign-in instead of "Continue". This is only a text; TF2 is the guard. The query goes to `src/shared/lib/auth/magic-link-preview.ts`, not into the page.
- `extension-points.json` of `auth`: the description of `auth.sign-in-form` says that a replacement must stop when `data.twoFactorRedirect` is `true`.

### Behaviors

1. `signIn.email` answers `{ twoFactorRedirect: true, twoFactorMethods: ["totp"] }` -> `router.push` is not called and no toast is shown. A normal answer -> `router.push("/invoices")` for `next=/invoices`, as today.
2. `normalizeTotpCode(" 559 145 ")` -> `559145`. `normalizeBackupCode("aB3dEfG7hJ")` -> `aB3dE-fG7hJ`; `" aB3dE-fG7hJ "` -> `aB3dE-fG7hJ`; `"abc"` -> `abc`.
3. A correct code with `next=/invoices` -> goes to `/invoices`; without `next` -> the home path; `next=//evil.example` -> the home path.
4. The answers give these texts in `en`:

   | Answer                                   | Text                                                                                        |
   | ---------------------------------------- | ------------------------------------------------------------------------------------------- |
   | 401 `INVALID_CODE`                       | `The code is wrong or was already used. Check that your phone sets its time automatically.` |
   | 401 `INVALID_BACKUP_CODE`                | `This backup code is wrong or was already used.`                                            |
   | 400 `TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE` | `This sign-in has expired. Sign in again.`                                                  |
   | 401 `INVALID_TWO_FACTOR_COOKIE`          | `This sign-in has expired. Sign in again.`                                                  |
   | 429 `ACCOUNT_TEMPORARILY_LOCKED`         | `Too many attempts. Try again in 15 minutes.`                                               |
   | 429 without a code                       | `Too many attempts in a short time. Wait 10 seconds.`                                       |
   | 403 `BANNED_USER`                        | `Your account is suspended. Contact an administrator.`                                      |
   | 500, or an unknown code                  | `Something went wrong. Try again.`                                                          |

5. 403 `TWO_FACTOR_NOT_PENDING` (already signed in, for example in another tab) -> goes to `next`, no error.
6. `TOTP_NOT_ENABLED` and `BACKUP_CODES_NOT_ENABLED` (the factor was reset meanwhile) -> the "expired" text.
7. "Expired" shows a link to `/sign-in` that keeps `next`.
8. "Use a backup code" shows the backup field and calls `verifyBackupCode`; "Use a code from the app" goes back.
9. `/sign-in?method=magic-link&error=SECOND_FACTOR_REQUIRED` and `/sign-in?error=SECOND_FACTOR_REQUIRED&provider=google` -> `Sign in with your password and a code from your app.`; in `pl` `Zaloguj się hasłem i kodem z aplikacji.`
10. The landing page for `ANNA`'s token -> that text and no "Continue" button; for `BASIA`'s -> as today.
11. Setting off -> `/two-factor` answers 404.
12. Sign-in opened with `/sign-in?client_id=c-1&scope=files%3Aread&ba_param=a&ba_param=b&sig=s-1` and a password that needs a code -> the code page gets the same query string, unchanged and in the same order, and it is still there when the code is accepted. The MCP module needs it: an AI app starts sign-in with a signed query, and losing one parameter breaks the connection.

### Mutations to kill

- The `twoFactorRedirect` check is removed or inverted -> 1.
- `safeNextPath` is skipped -> 3.
- A 429 without a code becomes `locked` -> 4.
- The backup view calls `verifyTotp` -> 8.

How to verify yourself: `npm run dev:local`, enrol through TF6 or with the console call of TF1, sign in at `/en/sign-in?next=/account`. You land on `/en/two-factor?next=%2Faccount` and, after the code, on `/en/account`. Try `/sign-in` for Polish texts if your project has `pl`.

Gates: `npm run verify`; the `gato-ui-screenshots` skill (light, dark, desktop, mobile, `/en`); the `gato-code-review` skill.

## TF6. Account section

**Branch:** `feat/two-factor-tf6-account` · Depends on: TF1, TF2, TF5 · Status: todo · Who: junior with senior review · Estimate: 2 days

Why: this is where a user turns the factor on and off. R4, R5, R11; findings 16, 18.

Versions: none (integration branch).

Seams:

- `package.json`: `uqr` `^0.1.3` (MIT, no dependencies). Only `encode()` is used; we draw the SVG ourselves, so no raw HTML and no change of the content security policy.
- `src/features/auth/components/qr-code.tsx` (new): `QrCode({ value, label }: { value: string; label: string })`, one `<path>` of dark modules on white in both themes, `role="img"`, `aria-label`. Two modules of border is too little for some cameras: use 4.
- `src/features/auth/services/queries/two-factor-state-query.ts` (new): `getTwoFactorStateQuery(): Promise<TwoFactorState>`; it calls `getOrgContext()` first and reads only `context.userId`. `TwoFactorState = { status: "needs-password" } | { status: "off" } | { status: "on"; remainingBackupCodes: number }`. "needs-password" means no `credential` account with a password. The number comes from `countBackupCodes` (add the helper here if TF4 is not merged yet).
- `src/features/auth/components/two-factor-section.tsx` (server) and `two-factor-settings.tsx` (client). `src/features/auth/slots.ts`: contribution `auth.two-factor` to `account.sections`, priority `60`, after `auth.sign-in-methods` (`50`).
- The client calls `authClient.twoFactor.enable`, `verifyTotp`, `disable`, `generateBackupCodes`.

Setup order: password -> QR, key and code field -> after the first valid code the ten backup codes with "I have saved the codes" -> `router.refresh()`. `enable` already returns the codes; keep them in memory and show them only after the confirmation. Never store them in the browser.

### Behaviors

1. Setting off -> the section renders nothing.
2. A user with only a social account -> `Set a password first.` with a link to `/forgot-password`; no password field.
3. Off -> the description, `While this is on, you can sign in only with your password and a code.`, a password field, "Turn on" and a "Forgot your password?" link.
4. A correct password -> the QR code, the key `GEZD GNBV GY3T QOJQ GEZD GNBV GY3T QOJQ` for `SECRET` (groups of four; copying gives it without spaces) and the code field. No backup codes yet.
5. A wrong password -> `The password is wrong.`, no QR code.
6. The first valid code -> ten codes; the page does not leave this step until "I have saved the codes" is pressed. Then `On. Backup codes left: 10.`
7. A wrong first code -> the "code is wrong" text; the QR code stays.
8. Leaving after "Turn on" without a code -> after a reload the state is "off", and turning on again shows a new key.
9. On with 7 codes left -> `On. Backup codes left: 7.`, "Create new backup codes" and "Turn off"; both ask for the password.
10. `TOTP_ALREADY_ENABLED` (turned on in another tab) -> `Two-factor authentication is already on. Refresh the page.`
11. While impersonating -> the state and `Not available while you act as another user.`; no field and no button.
12. The QR code of a fixed `otpauth://` address, read with a decoder in the test or by phone in review, gives the same address.
13. `getTwoFactorStateQuery` never returns another user's state, and its result contains no secret and no code. Without a session it throws, as `getOrgContext()` does.

### Mutations to kill

- The codes are shown before the first valid code -> 4.
- The impersonation check is removed -> 11.
- The query uses another id than `context.userId` -> 13.
- A password account without a password counts as having one -> 2, with such a row.

How to verify yourself: turn the factor on with a real authenticator app, by QR code and once by typing the key. Sign out and in. Look at the section in dark mode: the QR code must stay dark on white.

Gates: `npm run verify`; `npm run test:integration`; the `gato-ui-screenshots` skill (off, setup, backup codes, on; use a throwaway secret); the `gato-code-review` skill.

## TF7. Admin reset and server script

**Branch:** `feat/two-factor-tf7-reset` · Depends on: TF4 · Status: todo · Who: senior · Estimate: 2 days

Why: a lost phone must not lock anyone out for good, and the reset must not become the easy way around the factor. R6.

Versions: none (integration branch).

Seams:

- `src/features/users/services/commands/account-write.ts`: `applyTwoFactorReset(input: { userId: string; actorIsSuperadmin: boolean; onApplied?: OnApplied }): Promise<"applied" | "not-enabled">`. In one transaction:
  1. `user.updateMany` to `twoFactorEnabled: false`, where the flag is on **or** a `TwoFactor` row exists, and, unless the actor is a superadmin, the target is not one. `count !== 1` -> `"not-enabled"`.
  2. Delete the `TwoFactor` row.
  3. Delete the user's `verifications` whose `value` is the user id and whose identifier starts with `2fa-` or `trust-device-`.
  4. Delete all sessions, then `onApplied`.
- `src/features/users/services/commands/reset-two-factor-command.ts` (new): `users.reset-two-factor`, modelled on `revoke-user-sessions-command.ts`: `access: "global-admin"`, `blockedWhenImpersonating: true`, `resolveAccountAction`, the secondary storage check, `events: ["users.two-factor-reset"]`, then `trackAudit` with `user.two_factor_reset`, then the mail. Export `resetTwoFactorCommand(input: unknown, confirmation?: unknown)`; the result may carry `warning: "mail-failed"`. The mail is sent here, not in an `after` hook, because the admin must see the warning.
- `src/features/users/`: the key in `module.ts`, codes `users.reset-two-factor-failed` and `users.two-factor-not-enabled`, the schema, `extension-points.json`. `UserAccountListItem.twoFactorEnabled: boolean`, `UserAccountViewer.twoFactorEnabled`, the row action and its dialog with the hint. The action goes through `useServiceModeAction().run`.
- `scripts/admin-reset-two-factor.ts`, `scripts/lib/admin-reset-two-factor.ts`, `package.json`: `admin:reset-two-factor -- --email <email> [--yes]`, modelled on `admin-remove`.

### Behaviors

1. Who may reset whom:

   | Actor                                  | Target             | Result                                           |
   | -------------------------------------- | ------------------ | ------------------------------------------------ |
   | admin                                  | user               | success                                          |
   | admin                                  | another admin      | success                                          |
   | admin                                  | superadmin         | `Only a superadmin can change a service account` |
   | superadmin                             | another superadmin | success                                          |
   | admin or superadmin                    | themselves         | `You cannot do this to your own account`         |
   | organization owner, global role `user` | member             | denied (`core.denied`)                           |
   | anyone impersonating                   | user               | refused, nothing changes                         |
   | no session                             | user               | refused, nothing changes                         |

2. Success for `ANNA` with two sessions, a pending challenge and a `trust-device-` row -> flag off, no `TwoFactor` row, no sessions, neither verification row; one `users.two-factor-reset` with `{ userId }` and the admin as actor; one account audit row and one organization row; one mail that starts with `An administrator reset two-factor authentication.`
3. The pending challenge with a code that was correct -> refused, no session. Her password alone -> a session.
4. After the reset she can turn the factor on again.
5. `BASIA` -> `Two-factor authentication is not on for this account`; her sessions stay; no event.
6. The event subscriber inside the transaction fails -> nothing is changed.
7. The mail fails -> success with `warning: "mail-failed"`, and the text `It was reset, but the email to the user could not be sent`.
8. Service mode without the confirmation -> the service mode error, nothing changes.
9. Another user's factor, sessions and rows stay.
10. `userId: "abc"` -> `User not found`.
11. The row action is visible only when the setting is on, the row's user has the factor, and `accountActionRefusal` allows the action. The dialog shows `First confirm this person's identity outside the app. All their sessions will end.`
12. The script with `--email anna@example.com --yes` -> the state of 2, the event with `actorUserId: null`, one mail; exit code 0. An unknown address -> `No user with email x@example.com`, exit code 1. No `--email` -> `Pass --email`. "n" at the question -> `Aborted`, nothing changes. It also resets a superadmin.

### Mutations to kill

- The superadmin condition is removed from the write -> a test that calls `applyTwoFactorReset` directly with `actorIsSuperadmin: false`.
- `userId` is dropped from any of the three deletes -> 9.
- The pending challenge is kept -> 2.
- `blockedWhenImpersonating` or the self check is removed -> 1.
- The event is emitted outside the transaction -> 6.

How to verify yourself: turn the factor on for a second account, reset it as an admin in `/users`, and sign in to that account with the password alone. Then run the script for your own admin account.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:gate`; the `gato-ui-screenshots`, `gato-code-review` and `gato-security-review` skills.

## TF8. End-to-end tests and screenshots

**Branch:** `test/two-factor-tf8-e2e` · Depends on: TF5, TF6, TF7 · Status: todo · Who: junior with senior review · Estimate: 1 day

Why: cookies, redirects and the QR step only meet in a real browser.

Versions: none (integration branch).

Seams:

- `scripts/gato/e2e/overlay/src/gato.config.ts`: `twoFactor: true` next to `magicLink: true`.
- `e2e/gato/two-factor.spec.ts` (new), run by `npm run test:e2e:gato`. Read the key from the page and compute codes with `createOTP` from `@better-auth/utils/otp`. The server uses the real clock and a code works once: for each sign-in wait for the next 30-second step or use a backup code. Create own users, do not change `E2E_ADMIN`.
- `e2e/core-auth.spec.ts`: one check that the default build has no section and that `/two-factor` answers 404.

### Behaviors

1. Turn on, save the codes, sign out, sign in at `/sign-in?next=/account` with a code -> the account page.
2. Sign in with a backup code -> home; the section says 9 codes are left; the mail in mailpit says the same.
3. A magic link for that user -> the text from TF5 and no "Continue"; the password and a code still work.
4. An admin resets the factor -> the user's open page asks for sign-in; the password alone signs in.
5. Turn off -> sign-in without a code.
6. No content security policy violation on `/two-factor` and on the QR step.

### Mutations to kill

- None by Stryker (browser tests). Removing `assertSecondFactorPath` by hand must turn 3 red; show that run in the pull request.

How to verify yourself: `npm run test:e2e:gato`.

Gates: `npm run verify`; `npm run test:e2e:gato`; `npm run test:e2e`; the `gato-code-review` skill.

## TF9. ADR, `AGENTS.md`, skills

**Branch:** `docs/two-factor-tf9-adr` · Depends on: TF2, TF3, TF4 · Status: todo · Who: junior with senior review · Estimate: 0.5 day

Why: whoever adds the next sign-in method must know that its sessions are refused until its path is on the list.

Versions: none (integration branch).

Seams:

- `docs/adrs/<next free number>-…md`: "A second factor is a core setting, and a session for a user who has it is refused on every path not on a list". Include the first table of this plan, the rejected module, trusted devices, and the limits (15-minute lock can be caused by someone who knows the password; secret replacement). Amend ADR-103 and ADR-107 with one line each. Update `docs/adrs/README.md`.
- `AGENTS.md`: `twoFactor` in the "Auth customization" row, two lines in "Auth", the script in "Commands". The file has a size limit checked by a test; do not run prettier on it.
- `.agents/skills/gato-extend/SKILL.md`: a row for `auth.twoFactor: true`. `.agents/skills/gato-security-review/SKILL.md`: "a new way to sign in: is its path refused for a user with a second factor?"
- `docs/specs/2026-12-04-auth-methods.md` and `docs/plans/2026-12-04-auth-methods.md`: the two notes that call the refreshed spec a "draft" now say "accepted" and link this plan.

### Behaviors

1. `npm test` -> the tests on documented commands and on the size of agent files pass.
2. Every path in the ADR's list equals `SECOND_FACTOR_SESSION_PATHS`.

### Mutations to kill

- None (documentation).

How to verify yourself: `npm run gato -- doctor --agents`; ask a colleague to answer from the ADR alone: "I add passkeys, what must I change?"

Gates: `npm run verify`; the `gato-code-review` skill.

## TF10. Versions, reviews, PR to `main`

**Branch:** `chore/two-factor-tf10-release` · Depends on: TF1 to TF9 · Status: todo · Who: senior · Estimate: 0.5 day

Why: an integration branch bumps versions once (ADR-87).

Versions: see "Versions".

Seams: the manifests of the version table and the release tests in `scripts/gato/__tests__/` that pin versions. The pull request description carries the release note:

- What it does, and that it is off until `auth: { twoFactor: true }`.
- **Every project needs a migration, also with the setting off:** `npx prisma migrate dev --name two_factor` (one table, one nullable column, no data change). Deploy the migration before the new code.
- With the setting on, people who turn the factor on can sign in only with a password and a code. Magic link and social sign-in follow in a later release.
- A project that already runs its own `twoFactor()` plugin must remove its plugin, its `TwoFactor` model and its `twoFactorEnabled` column definition, compare the table, and delete `verifications` rows starting with `trust-device-`.
- A replaced sign-in form must stop on `twoFactorRedirect`.
- Replacing `BETTER_AUTH_SECRET` makes enrolments unreadable. Name `BETTER_AUTH_SECRETS` as the way out only if TF9 proved it.

### Behaviors

1. `npm run gato -- generate` -> no diff; `npm run gato -- doctor --files` -> clean.
2. A new project from the branch -> no section, `/two-factor` is 404, `npm run verify` is green.
3. A project of the previous release, updated (`scripts/gato/ci/update-previous-release.sh`) and migrated -> `src/gato.config.ts` is unchanged, existing users sign in, `npm run verify` is green.
4. `gato-security-review` on the whole branch -> no open finding of severity high or critical. Go through both tables at the top of this plan, line by line, against the code.
5. The sealed egress check -> the same result as on `main`; the QR code is drawn locally.

### Mutations to kill

- None (release task); `npm run test:mutation:gate` passes on the merged reports.

How to verify yourself: run the four commands below and enrol once in a project created from the branch.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:e2e` and `npm run test:e2e:gato`; `npm run test:mutation:gate`; the `gato-code-review` and `gato-security-review` skills. A human merges.

## TF11. Public docs

**Branch:** in `webamigos/gatojs-docs` · Depends on: TF10 released · Status: todo · Who: junior · Estimate: 1 day

Why: R12 asks for documented limits, and administrators need the recovery steps before the first lost phone.

Versions: none.

Seams: a guide "Two-factor sign-in" (turn on, what users see, which sign-in methods stop, recovery order, script, server time synchronization, secret rotation, turning the setting off); the option in "Auth and roles"; the script in the CLI page; the public roadmap entry. Screenshots in English.

### Behaviors

1. A reader finds the answer to "my only admin lost the phone" in one search.
2. The page says that API keys are not affected and that the factor is optional for every role.

### Mutations to kill

- None (documentation).

How to verify yourself: follow the guide in a new project from start to a reset.

Gates: the checks of `gatojs-docs`.

## Versions

One bump, in TF10. Read the versions on `main` again at that moment.

| Package or module                                          | From (at the base) | Bump                                         | Why                                                                             |
| ---------------------------------------------------------- | ------------------ | -------------------------------------------- | ------------------------------------------------------------------------------- |
| core                                                       | 0.81.0             | minor                                        | setting, tables, guards, pages, command, events, mail, script, dependency `uqr` |
| `audit-logs`                                               | 0.10.2             | minor, `requiresCore` = the new core version | five subscribers and labels for new core events                                 |
| `gatoFormat`, `gato-cli`, `create-gato-app`, other modules |                    | none                                         | no generated shape or manifest field changes                                    |

`mutation-gate.json`: no new path; the critical directories already cover the new files.

## Not verified

- Nothing ran against Postgres or in the real app. The probes used better-auth's in-memory adapter, which does not enforce unique keys; TF3 proves the single use of a code on Postgres.
- That `context.session` is already set when `session.create.after` runs for a replaced session. TF2 behavior 14 shows it; if not, tell the two cases apart by `activeOrganizationId` in the `before` hook.
- That the mail can be sent from a script run with `tsx`. `admin:remove` already loads the event bus and its mail templates there, but sends nothing. TF7 behavior 12 shows it.
- `BETTER_AUTH_SECRETS` was read, not run. `src/shared/lib/auth/index.ts` passes `secret` explicitly; TF9 checks that rotation really works before the docs promise it.

## Not in this plan

- T7b: a code step for magic link and social sign-in, then the factor with passwords off. After the public launch (question 2).
- A mail to the account's owner when wrong codes lock the factor, right after this release (question 1).
- Passkeys, codes by email or SMS, trusted devices, a mandatory factor for a role or organization.

## Open questions

None. The owner accepted both recommendations on 2026-12-23.

1. [decided 2026-12-23] Should the account's owner also get a mail when ten wrong codes lock the factor? Yes, as a small task after this release (one event, one audit row, one mail, about 0.5 day). Only someone who knows the password can get that far, so it is a strong sign of a stolen password.
2. [decided 2026-12-23] Should T7b (magic link and social sign-in with a code) be done before the public launch? No, after the launch; the first release is safe without it and the launch scope is closed. Until then people who sign in only by link or provider must set a password to use the factor, and apps with passwords off cannot use it.
