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

| Way                                                            | Creates a session on                                        | Held by                                                                                                                                                  |
| -------------------------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Password                                                       | `/sign-in/email`                                            | On the list. The plugin deletes the session before the response and asks for a code. The response has no usable session cookie (probed)                  |
| App code or backup code                                        | `/two-factor/verify-totp`, `/two-factor/verify-backup-code` | On the list. This is the factor                                                                                                                          |
| Magic link                                                     | `/magic-link/verify`                                        | Refused twice: before the token is used (finding 2) and by the default deny                                                                              |
| Social, redirect                                               | `/callback/:id`                                             | Refused by the default deny                                                                                                                              |
| Social, with an id token in the body                           | `/sign-in/social`                                           | Refused for everyone before any session: 400 `SOCIAL_ID_TOKEN_NOT_SUPPORTED`                                                                             |
| Changing the password                                          | `/change-password`                                          | On the list. Needs a live session and the current password                                                                                               |
| Turning the factor off                                         | `/two-factor/disable`                                       | Not on the list and not needed there: the user row already says `false` when the session is replaced                                                     |
| Impersonation                                                  | `/admin/impersonate-user`                                   | On the list (R5). Superadmin, or admin with `ADMIN_IMPERSONATION`; needs a reason, audited                                                               |
| Stopping impersonation                                         | none; restores the admin's own                              | The admin's session already passed the factor                                                                                                            |
| Email verification link                                        | `/verify-email`                                             | Creates none (`autoSignInAfterVerification: false`, `src/shared/lib/auth/index.ts:225`), and the default deny would refuse it                            |
| Sign-up                                                        | `/sign-up/email`                                            | Creates none (`autoSignIn: false`), and a new user has no factor. `twoFactorEnabled` in the body is ignored (probed)                                     |
| Password reset, invitation acceptance                          | none                                                        | Reset creates no session and leaves the factor on. Acceptance needs a session                                                                            |
| A project's own plugin (`auth.ts`): passkeys, email codes, SSO | its own path                                                | Refused by the default deny when it creates the session through better-auth. Code that writes a session row itself is not seen: the release note says so |
| Trusted device cookie                                          | skips the code at password sign-in                          | The server never issues one (TF3)                                                                                                                        |
| A session from before enrolment                                | already exists                                              | Ended when the factor is turned on (TF4)                                                                                                                 |
| A signed session cookie whose row was deleted                  | already exists                                              | Existing limit, unchanged: `cookieCache` answers cached reads for up to 5 minutes (`index.ts:419`). `getOrgContext()` and commands read the database     |
| API key                                                        | no session                                                  | Not affected (R12)                                                                                                                                       |

## Every way to lose or reset the factor

| Way                                                 | Who can do it                      | Guard                                                                                                                                         |
| --------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Turn it off                                         | the user                           | current password; refused while impersonating; event, audit, mail; other sessions end                                                         |
| New backup codes                                    | the user                           | the same; the old codes stop working                                                                                                          |
| Use the last backup code                            | the user                           | the page and the mail show how many are left; the app still works                                                                             |
| Admin reset                                         | global admin                       | target rules of R6; reason to check identity in the dialog; event, audit, mail; all sessions end (TF7)                                        |
| Server script                                       | whoever has the server             | server access; event, audit, mail (TF7)                                                                                                       |
| `/admin/update-user` with `twoFactorEnabled: false` | nobody                             | better-auth would accept it silently (probed). Already closed: `CLOSED_ADMIN_PATHS` in `admin-access.ts:22`. TF2 pins it with a test          |
| `/update-user` with `twoFactorEnabled`              | nobody                             | better-auth answers 400 `FIELD_NOT_ALLOWED` (probed); GatoJS also closes the path over HTTP                                                   |
| Password reset or change                            | the user, or an admin's reset link | the factor stays on                                                                                                                           |
| Losing the password while the factor is on          | user, or a stolen magic link       | removing the password and using a magic link are refused (TF2)                                                                                |
| Ten wrong codes in a row                            | whoever knows the password         | locked for 15 minutes, then it opens by itself                                                                                                |
| Replacing `BETTER_AUTH_SECRET`                      | the operator                       | every enrolment becomes unreadable. Use `BETTER_AUTH_SECRETS` and keep the old value in `BETTER_AUTH_SECRET` (ADR-113); otherwise reset users |
| Setting `auth.twoFactor` off                        | the developer                      | everyone signs in with a password alone; enrolments stay in the database (R12)                                                                |
| Removing the account                                | global admin                       | the row goes with the user (`onDelete: Cascade`)                                                                                              |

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
| `2027-01-15T10:10:01Z` | `580591` |
| `2027-01-15T10:15:01Z` | `466574` |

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
| `error-two-factor-try-again`       | Poprzednia próba jest jeszcze sprawdzana. Spróbuj ponownie.                                    | The previous attempt is still being checked. Try again.                                   |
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
| `enabled`                  | Uwierzytelnianie dwuskładnikowe zostało włączone.                                                                        | Two-factor authentication was turned on.                                                                       |
| `disabled`                 | Uwierzytelnianie dwuskładnikowe zostało wyłączone.                                                                       | Two-factor authentication was turned off.                                                                      |
| `sessions-ended`           | Pozostałe sesje zostały zakończone.                                                                                      | Your other sessions were ended.                                                                                |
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
| TF2b | Session guard after the insert            | `feat/two-factor-tf2-guard`      | TF2               | senior                    | 0.5      |
| TF3  | Code rules: single use, no trusted device | `feat/two-factor-tf3-code-rules` | TF1               | senior                    | 1.5      |
| TF4  | Events, other sessions, audit, mail       | `feat/two-factor-tf4-events`     | TF2, TF3          | senior                    | 2        |
| TF5  | Code page, sign-in form, error texts      | `feat/two-factor-tf5-sign-in`    | TF1               | junior with senior review | 2        |
| TF6  | Account section                           | `feat/two-factor-tf6-account`    | TF1, TF2, TF5     | junior with senior review | 2        |
| TF7  | Admin reset and server script             | `feat/two-factor-tf7-reset`      | TF4               | senior                    | 2        |
| TF8  | End-to-end tests and screenshots          | `test/two-factor-tf8-e2e`        | TF5, TF6, TF7     | junior with senior review | 1        |
| TF9  | ADR, `AGENTS.md`, skills                  | `docs/two-factor-tf9-adr`        | TF2, TF3, TF4     | junior with senior review | 0.5      |
| TF10 | Versions, reviews, PR to `main`           | `chore/two-factor-tf10-release`  | TF1 to TF9        | senior                    | 0.5      |
| TF11 | Public docs                               | in `webamigos/gatojs-docs`       | TF10 released     | junior                    | 1        |

Total: 17 days. Critical path to the pull request: TF1, TF2, TF4, TF7, TF8, TF10 (9.5 days).

## TF1. Setting, tables, plugin wiring

**Branch:** `feat/two-factor-tf1-setting` · Depends on: none · Status: done · Who: senior · Estimate: 1.5 days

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
- `src/shared/lib/auth/index.ts`: `...twoFactorPlugins({ settings: authSettings, issuer: project.name })` before `...authPlugins`; `disabledPaths` holds `CLOSED_TWO_FACTOR_PATHS` only when the setting is on, so a project with its own two-factor plugin and the setting off keeps those endpoints.
- `src/shared/lib/auth/user-create-hooks.ts`: with the setting on, `userCreateBefore` returns `twoFactorEnabled: false` on every branch that creates a user. Core hooks run after the hooks of plugins, so this also overrides a project hook. With the setting off it does not touch the field.
- `src/shared/lib/auth/two-factor-url.ts` (new): `twoFactorPageHref(location: { pathname: string; search: string }): string`.
- `src/shared/lib/auth/client.ts`: `twoFactorClient({ onTwoFactorRedirect: () => window.location.assign(twoFactorPageHref(window.location)) })`, always present, like `magicLinkClient()`.
- `src/shared/lib/app/two-factor-enabled.ts` (new), like `password-enabled.ts`: `twoFactorEnabled(): boolean`.
- All message keys of the first table, `pl` and `en`.

### Behaviors

1. No `auth` key -> `twoFactorEnabled: false`; `twoFactorPlugins(…)` -> `[]`; `POST /api/auth/two-factor/enable` -> 404.
2. `twoFactor: true` -> `authProblems` returns `[]`, and `auth.options.plugins` contains one plugin with the id `two-factor`.
3. `twoFactor: "yes"` -> `["auth.twoFactor: must be true or false"]`.
4. `twoFactor: true`, `password: { enabled: false }`, `magicLink: true` -> `["auth.twoFactor: needs password sign-in; remove auth.password.enabled: false or auth.twoFactor"]`. `twoFactor: false` with the same -> `[]`.
5. On: `POST /two-factor/get-totp-uri`, `/two-factor/send-otp`, `/two-factor/verify-otp` with a session -> 404 each. Off, in a project with its own `twoFactor()` plugin -> its `get-totp-uri`, `send-otp` and `verify-otp` answer as before.
6. On, `BASIA` enables with her password -> 200; the body has a `totpURI` starting with `otpauth://totp/Gato%20Project:` and ten different `backupCodes` matching `^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$`; her row has `verified: false`; `User.twoFactorEnabled` is `false`; signing out and in with the password alone works.
7. A wrong password -> 400 `INVALID_PASSWORD`, no row. No password -> 400, no row. No session -> 401.
8. The stored `secret` and `backupCodes` contain neither the key nor any code in clear text.
9. Two parallel `enable` calls for one user -> one row in `two_factors`.
10. Deleting the user deletes the row.
11. `twoFactorPageHref({ pathname: "/en/sign-in", search: "?next=/invoices" })` -> `/en/two-factor?next=%2Finvoices`; `{ pathname: "/sign-in", search: "" }` -> `/two-factor`; `next=//evil.example` -> no `next`.
12. `POST /sign-up/email` with `twoFactorEnabled: true` -> the new user has `twoFactorEnabled: false`.
13. On, `POST /admin/create-user` with `data: { twoFactorEnabled: true }` -> 200, the new user has `twoFactorEnabled: false` and signs in with the password alone; the other fields of `data` are kept. The same for `auth.api.createUser` without a session.
14. On, a hook of a project returns `twoFactorEnabled: true` for a new user -> `false` in the database for every way to create one: admin, sign-up, invitation (still `emailVerified: true`), social callback, magic link, code by email.
15. Off, `twoFactorEnabled` is `true` in the database -> the password alone gives a session, the answer has no `twoFactorRedirect`, and `/get-session` has no `twoFactorEnabled`.

### Mutations to kill

- The default of `twoFactorEnabled` becomes `true` -> 1.
- The check with passwords off is removed, or also fires for `twoFactor: false` -> 4.
- `disabledPaths` is empty or misses one path with the setting on, or is filled with the setting off -> 5.
- `userCreateBefore` leaves the flag alone on the admin, sign-up or invitation branch -> 13, 14.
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
  - `startsNewVisit(input: { path: string | undefined; twoFactorEnabled: boolean; replacesSession: boolean }): boolean`: `false` for `/sign-in/email` of a user with the factor, and for a session replaced by turning the factor on or off. A new session after `/change-password`, or from a magic link opened while signed in, still counts as a new visit. With the setting off the caller passes `twoFactorEnabled: false`. `trackServiceModeEntry` runs only when it is `true`.
- `src/shared/lib/auth/two-factor-magic-link.ts` (new): `secondFactorMagicLinkRedirect(input: { token: string | undefined; errorCallbackURL: string | undefined; appUrl: string; now: Date }): Promise<string | null>`. It finds the email with `magicLinkEmailForToken`, then the user, and answers the sign-in address with `error=SECOND_FACTOR_REQUIRED`, or `null`.
- `src/shared/lib/auth/two-factor-unlink.ts` (new): `assertPasswordNotUnlinked(ctx)`, for `/unlink-account`: 403 `TWO_FACTOR_NEEDS_PASSWORD` when the account in the body belongs to the user, its `providerId` is `credential`, and the factor is on.
- `src/shared/lib/auth/index.ts`:
  - `session.create.before`: `assertSecondFactorPath` next to `assertSocialSessionAllowed`; keep `session.activeOrganizationId` when the key is present with a string, otherwise the default as today.
  - `session.create.after`: `trackServiceModeEntry` only when `startsNewVisit`. The hook gets the endpoint context as its second argument.
  - `hooks.after` for `/sign-in/email`, before the plugin's own hook: read the factor from the database again and set it on `newSession.user`. better-auth reads the user before it checks the password, so a factor turned on in between would be missed.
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
7. `ANNA` signs in with the stub social provider -> 302 to the sign-in page with `error=SECOND_FACTOR_REQUIRED`; no session. With an id token on `/sign-in/social` -> 400 `SOCIAL_ID_TOKEN_NOT_SUPPORTED`, as for everyone, before the second factor check; no session.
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
20. `ANNA` turns the factor on while her password sign-in is being checked -> 200 `twoFactorRedirect: true`, no session.
21. A magic link was requested for `Anna@Example.COM` -> the same answer as in 4 and 5; her password account still exists.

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
- The factor is not read again after the password check -> 20.
- The email is not lowercased before the lookup -> 21.

How to verify yourself: with the setting on, enrol a user (TF1), then ask for a magic link for the same address and open it. You land on the sign-in page and the link has not signed you in. Check in `psql` that `accounts` still has the `credential` row.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:gate`; the `gato-code-review` and `gato-security-review` skills.

## TF2b. Session guard after the insert

**Branch:** `feat/two-factor-tf2-guard` · Depends on: TF2 · Status: todo · Who: senior · Estimate: 0.5 day

Why: a security review of TF1 and TF2 proved two gaps. The guard reads the factor before the session row is written, so a sign-in by link or provider that started before the factor was turned on can still leave a session without a code. And a failed read after the insert answers 500 but leaves the row behind.

Versions: none (integration branch).

Seams:

- `src/shared/lib/auth/two-factor-session-guard.ts`: `confirmSecondFactorAfterInsert(input: { settingOn: boolean; path: string | undefined; userId: string; sessionId: string }): Promise<boolean>`. It reads the factor again. When `refusesSession` is true for the fresh value, it deletes the session with `sessionId` and throws the same `SECOND_FACTOR_REQUIRED` error as `assertSecondFactorPath`. When the read fails, it deletes the session and throws the original error. When the delete also fails, the caller still gets the first error, and the failed delete is logged. Otherwise it answers the fresh value. With the setting off it answers `false` without a query.
- `src/shared/lib/auth/index.ts`, `session.create.after`: it calls this function first and passes the answer to `startsNewVisit`.

### Behaviors

1. `BASIA` opens a magic link; between the read before the insert and the insert her factor is turned on and her sessions are deleted -> 302 to the sign-in page with `error=SECOND_FACTOR_REQUIRED`; no session row of hers.
2. The same with the stub social provider -> the same.
3. A test plugin that creates a session on `/test/sign-in`, with the same order of events -> 403 `SECOND_FACTOR_REQUIRED`; no row.
4. Only the new session is deleted: another user's session stays, and in 3 another session of `BASIA`, created after the factor was turned on, stays.
5. `BASIA` signs in with her password and the read after the insert fails -> 500, no usable session cookie, no session row. The next sign-in works.
6. The read and the delete both fail -> the error of the read reaches the caller; one error in the log about the delete.
7. No `organization.entered` row in 1, 2, 3 and 5 for a superadmin. The social case (2) needs `auth.socialSignInForSuperadmin` on; with it off, a superadmin's social sign-in is refused before the insert.
8. `ANNA` with the factor on: password, code, `/change-password` and an allowed impersonation -> as in TF2 behaviors 2, 3, 10 and 12.
9. Setting off -> no additional query, and a session as today.

### Mutations to kill

- The check after the insert is removed, or its answer is ignored -> 1, 2, 3.
- The delete loses `sessionId`, or deletes by `userId` -> 4.
- The session is not deleted when the read fails -> 5.
- The error of the delete replaces the first one -> 6.
- `trackServiceModeEntry` runs before the check -> 7.
- The condition is inverted or ignores the path -> 8.

Gates: as TF2.

## TF3. Code rules: single use, no trusted device

**Branch:** `feat/two-factor-tf3-code-rules` · Depends on: TF1 · Status: todo · Who: senior · Estimate: 1.5 days

Why: the plugin accepts the same code again for about 90 seconds, lets any client ask for a 30-day skip, and checks codes for signed-in users without counting. R7, R10; findings 6, 7, 8.

Versions: none (integration branch).

Seams:

- `src/shared/lib/auth/two-factor-code-use.ts` (new): `TOTP_CODE_RESERVED_SECONDS = 120`; `totpCodeIdentifier(userId: string, code: string): string` = `two-factor-code:` + SHA-256 hex of `<userId>:<code>`; `reserveTotpCode(adapter, input: { userId: string; code: string; now: Date }): Promise<boolean>`. Same mechanism as `claimMagicLinkCooldown`: first `findVerificationValue`, which removes an expired row, then `reserveVerificationValue`.
- `src/shared/lib/auth/two-factor-rules-plugin.ts` (new): `twoFactorRulesPlugin`, id `gato-two-factor-rules`, with one `before` hook for `/two-factor/verify-totp` and `/two-factor/verify-backup-code`:
  1. An authoritative session exists: continue only for `/two-factor/verify-totp` with `twoFactorEnabled` not `true` (enrolment). Otherwise 403 `TWO_FACTOR_NOT_PENDING`.
  2. For `/two-factor/verify-totp` with a code matching `^\d{6}$`: find the user (the session, or the row named by the signed `two_factor` cookie) and reserve the code. Already reserved: 401 `INVALID_CODE`. Another format: pass on, the plugin answers. No session and no challenge: 401 `INVALID_TWO_FACTOR_COOKIE`, so a session this hook cannot see (a bearer token of a project plugin) does not skip the rules; `/two-factor/enable` answers 401 `UNAUTHORIZED` then.
  3. Return `{ context: { body: { trustDevice: false, disableSession: false } } }`.
- The same plugin guards enrolment, because of two findings of the security review of TF1 and TF2. Both checks read the database, never the session:
  - `/two-factor/enable`, and `/two-factor/verify-totp` as enrolment: 403 `TWO_FACTOR_EMAIL_NOT_VERIFIED` while `emailVerified` is not `true`. Without it, a stranger who signs up with another person's address could lock the owner of that address out.
  - `/two-factor/verify-totp` as enrolment: 403 `TWO_FACTOR_PASSWORD_MISSING` when the user has no `credential` account with a password. Without it, a user who removes the password between `enable` and the first code ends up with a factor and no way to sign in.
- `src/shared/lib/auth/error-messages.ts` and `src/features/auth/i18n/{en,pl}.json`: `TWO_FACTOR_EMAIL_NOT_VERIFIED: "auth.error-two-factor-email-not-verified"` (`Confirm your email address first.` / `Najpierw potwierdź swój adres e-mail.`) and `TWO_FACTOR_PASSWORD_MISSING: "auth.two-factor-needs-password"`.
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
15. A user with a password and `emailVerified: false` calls `/two-factor/enable` with the right password -> 403 `TWO_FACTOR_EMAIL_NOT_VERIFIED`; no `two_factors` row. After `emailVerified` becomes `true` in the database, the same session -> 200.
16. A user with an unconfirmed enrolment and `emailVerified: false` sends a valid first code -> 403 `TWO_FACTOR_EMAIL_NOT_VERIFIED`; `twoFactorEnabled` stays `false`; the code is not reserved.
17. A user with a password and a social account calls `enable`, removes the password with `/unlink-account` (200), then sends a valid first code -> 403 `TWO_FACTOR_PASSWORD_MISSING`; the factor is off; social sign-in still gives a session.
18. A `credential` account with `password: null` -> the same as 17.
19. `ANNA` with `emailVerified: false` and the factor already on signs in with her password and `559145` -> a session. The checks cover enrolment only.
20. The database read of these checks fails -> 500; the factor stays off.

### Mutations to kill

- The reservation result is ignored, or the user is left out of the key -> 1, 3.
- The expired row is not removed first -> 14.
- `120` becomes `0` or `30` -> a case at `NOW` + 60 seconds with `160649`, still valid then: the second use must be refused.
- `trustDevice` or `disableSession` is no longer forced -> 8, 9.
- The session check is removed, or also blocks enrolment -> 10, 11.
- A failing reservation lets the code through -> 13.
- The email check is removed from `enable` or from the first code, or reads the session -> 15, 16.
- The password check is removed, ignores `password: null`, `providerId` or the user -> 17, 18.
- The checks also run for a sign-in code -> 19.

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

  | Path                                | Condition                                                       | Change                     |
  | ----------------------------------- | --------------------------------------------------------------- | -------------------------- |
  | `/two-factor/verify-totp`           | new session, and a session user whose factor was not on         | `enabled`                  |
  | `/two-factor/disable`               | returned `status: true`, and a session user whose factor was on | `disabled`                 |
  | `/two-factor/generate-backup-codes` | returned `status: true`                                         | `backup-codes-regenerated` |
  | `/two-factor/verify-backup-code`    | new session                                                     | `backup-code-used`         |
  | anything else, or an error          |                                                                 | `null`                     |

- `src/shared/lib/auth/two-factor-events-plugin.ts` (new): `createTwoFactorEventsPlugin(send: SendCoreMail)`, one `after` hook. Order: end the other sessions (`enabled`, `disabled`), emit, mail. The factor is stored before the sessions end, which TF2b relies on. Each step logs its failure and the next one still runs; the change itself is already stored. One exception: when the backup codes left cannot be counted, the sign-in works and the failure is logged, without an event or a mail, because `remaining` would be unknown. The mail gets `otherSessionsEnded: true` only when ending the sessions succeeded. Every event name is a literal on the line after `origin:`, because the extension point scanner reads the source. `emitLogged` in `events-plugin.ts` is exported and reused. `twoFactorPlugins` gets a `send` input, like `magicLinkPlugins`.
- `src/shared/lib/mail/emails/two-factor-changed.tsx` (new): id `auth.two-factor-changed`, props `{ change: "enabled" | "disabled" | "backup-codes-regenerated" | "backup-code-used" | "reset"; remaining: number | null; otherSessionsEnded: boolean }`, not `sensitive`: it carries no link or code. When `otherSessionsEnded` is true, `sessions-ended` follows the text of `enabled` or `disabled` in the same paragraph; every other change passes `false`.
- `src/features/audit-logs/`: five subscribers in `account-audit-subscribers.ts`, five entries in `module.ts`, labels. Actions: `account.two_factor_enabled`, `account.two_factor_disabled`, `account.backup_codes_regenerated`, `account.backup_code_used` (`newData: { remaining }`), `user.two_factor_reset`. Subscriber ids follow the existing ones: `audit-logs.account-two-factor-enabled`, `-two-factor-disabled`, `-backup-codes-regenerated`, `-backup-code-used`, `-two-factor-reset`.
- `src/features/audit-logs/contracts/account-audit-log.types.ts`: the four `account.*` actions in `ACCOUNT_ONLY_AUDIT_ACTIONS`, `user.two_factor_reset` in `ACCOUNT_AUDIT_ACTIONS`.
- `src/shared/lib/redaction/sensitive-keys.ts`: `totpuri` and `backupcodes` are redacted, by exact name. Not `code` (finding 15).
- `extension-points.json` of `account` (four events), `users` (one), `auth` (mail, and `authPaths` for the five open `/two-factor/*` paths), all `experimental`; then `npm run gato -- generate`.
- `src/shared/lib/auth/two-factor-paths.ts` (new): `TWO_FACTOR_AUTH_PATHS: ReadonlySet<string>`, the five open paths, like `MAGIC_LINK_AUTH_PATHS`. `scripts/lib/architecture/extension-points.ts` reads it, otherwise the new `authPaths` count as stale.
- `users.two-factor-reset` is declared here but first emitted in TF7. Until then the real-tree tests in `extension-points-exist.test.ts`, `extension-points-jobs.test.ts` and `extension-points-mail.test.ts` expect exactly that one problem.

### Behaviors

1. A user with three sessions confirms the first code in one of them -> one session row, the current one; one `account.two-factor-enabled` with `{ userId }`; one account audit row; one mail with `Two-factor authentication was turned on. Your other sessions were ended.`
2. A wrong first code -> no event, no row, no mail, three sessions.
3. `ANNA` turns it off with her password -> no `two_factors` row, `twoFactorEnabled: false`, one session, one event, one row, one mail. With a wrong password -> 400 `INVALID_PASSWORD` and nothing changes. A user who does not have the factor on -> 200 as today, no event, row or mail, and the other sessions stay.
4. New backup codes -> ten new codes; `BACKUP-1` no longer works; the other sessions stay; one event, one row, one mail.
5. Sign-in with `BACKUP-1` -> `account.backup-code-used` with `{ userId, remaining: 1 }`; the audit row has `newData: { remaining: 1 }`; the mail says `Codes left: 1.` A wrong backup code -> nothing. The codes left cannot be counted -> 200 and a session, the failure is in the log, no event, row or mail.
6. A normal sign-in with an app code -> none of the five events.
7. Mail text in `pl` for a request with the cookie `NEXT_LOCALE=pl`: `Do zalogowania użyto kodu zapasowego. Pozostałe kody: 1.` Every variant ends with the footer.
8. The mail server is down -> the change stands, the response is 200, the failure is in the log. Ending the other sessions fails -> the same, with the event and the mail; the mail does not say that the sessions were ended.
9. The audit subscriber throws -> the same.
10. The events, rows, mails and log lines of 1 to 5 contain neither a secret nor a code. `redact({ totpURI: "x", backupCodes: ["y"], code: "INVALID_CODE" })` -> `{ totpURI: "[REDACTED]", backupCodes: "[REDACTED]", code: "INVALID_CODE" }`.
11. Another user's sessions stay in 1 and 3.
12. The user has no active organization -> all of this still works.

### Mutations to kill

- The delete of other sessions loses `userId` or also removes the current one -> 1, 11.
- `enabled` is reported for a normal sign-in -> 6.
- `disabled` is reported for a user without the factor -> 3.
- The mail says that the sessions were ended when that failed -> 8.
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
- `src/features/auth/components/two-factor-form.tsx` (new, client): `TwoFactorForm({ next }: { next?: string })`. One field: `inputMode="numeric"`, `autoComplete="one-time-code"`; the backup view uses a text field and also shows `two-factor-lost-phone`. Links: the other kind of code, "back to sign in" (the existing key `forgot-password-back`).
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
   | 429 with any other code, or without one  | `Too many attempts in a short time. Wait 10 seconds.`                                       |
   | 403 `BANNED_USER`                        | `Your account is suspended. Contact an administrator.`                                      |
   | 500, or an unknown code                  | `Something went wrong. Try again.`                                                          |

5. 403 `TWO_FACTOR_NOT_PENDING` (already signed in, for example in another tab) -> goes to `next`, no error. The code has no message of its own: `error-messages.ts` does not list it, and `twoFactorErrorKey` gives the generic text (`Something went wrong. Try again.`) for it.
6. `TOTP_NOT_ENABLED` and `BACKUP_CODES_NOT_ENABLED` (the factor was reset meanwhile) -> the "expired" text.
7. Every link from the code page to `/sign-in` ("expired" and "back to sign in", in both views) keeps the whole current query string, unchanged and in the same order: with the query of behavior 12 it is `/sign-in?client_id=c-1&scope=files%3Aread&ba_param=a&ba_param=b&sig=s-1`, without a query it is `/sign-in`. An unsafe `next` in it is harmless: the sign-in page checks it with `safeNextPath` wherever it uses it.
8. "Use a backup code" shows the backup field and calls `verifyBackupCode`; "Use a code from the app" goes back. `No phone and no backup codes? Contact your administrator.` is shown in the backup view only.
9. `/sign-in?method=magic-link&error=SECOND_FACTOR_REQUIRED` and `/sign-in?error=SECOND_FACTOR_REQUIRED&provider=google` -> `Sign in with your password and a code from your app.`; in `pl` `Zaloguj się hasłem i kodem z aplikacji.`
10. The landing page for `ANNA`'s token -> that text and no "Continue" button; for `BASIA`'s -> as today.
11. Setting off -> `/two-factor` answers 404.
12. Sign-in opened with `/sign-in?client_id=c-1&scope=files%3Aread&ba_param=a&ba_param=b&sig=s-1` and a password that needs a code -> the code page gets the same query string, unchanged and in the same order, and it is still there when the code is accepted. The MCP module needs it: an AI app starts sign-in with a signed query, and losing one parameter breaks the connection.

### Mutations to kill

- The `twoFactorRedirect` check is removed or inverted -> 1.
- `safeNextPath` is skipped -> 3.
- A 429 other than `ACCOUNT_TEMPORARILY_LOCKED` becomes `locked` or `generic` -> 4.
- The link back to `/sign-in` drops, reorders or re-encodes a query parameter -> 7.
- `two-factor-lost-phone` is shown in the app code view -> 8.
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

Choices made with the tests (the plan above left them open):

- `TwoFactorSection` is a named and a default export, like `SignInMethodsSection`. The props of `two-factor-settings.tsx` are free: the tests go through the section.
- Errors are shown in the section with `role="alert"`, like on the code page. `INVALID_PASSWORD`, `TOTP_ALREADY_ENABLED`, `TWO_FACTOR_EMAIL_NOT_VERIFIED` and `TWO_FACTOR_PASSWORD_MISSING` get their own texts; a rejected request gives `errors.connection`.
- "Create new backup codes" and "Turn off" first open a password field; Enter sends it. New codes stay until "I have saved the codes", as in the setup. The codes stay on the page also when the server already answers "on".
- The key is one element with the text in groups of four. Its `copy` event puts the key without spaces on the clipboard; there is no copy button, because the plan has no text for one.
- `two-factor-toast-on` is shown when the codes are saved at the latest, `two-factor-toast-off` after turning off.
- While impersonating, "off" is shown with `two-factor-description-off`.
- `QrCode` draws one unit per module: a white `<rect>` over the whole `viewBox`, then one filled black `<path>` of straight lines, both with `fill` attributes. The tests decode it (versions 2 to 6, so error correction L or M). Reading a real, longer address by phone stays a manual check.
- `uqr` is also a dependency in `gato/modules/core.json`, so generated projects install it.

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
14. The factor is on and the stored backup codes cannot be decrypted, for example after a changed secret -> `getTwoFactorStateQuery` returns `{ status: "on", remainingBackupCodes: 0 }` and does not throw. The failure is logged through the logger, once, as `warn` or `error`, without the stored value or any code. The section shows `On. Backup codes left: 0.` with both buttons.
15. During setup the first code is answered with `TWO_FACTOR_NOT_PENDING` (another tab finished the setup) -> `Two-factor authentication is already on. Refresh the page.`, no backup codes. Only in the account section: the code page of TF5 keeps its behavior 5, and `twoFactorErrorKey` still gives the generic text.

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

- `src/features/users/services/commands/account-write.ts`: `applyTwoFactorReset(input: { userId: string; actorIsSuperadmin: boolean; onApplied?: OnApplied }): Promise<"applied" | "not-enabled">`. In one transaction, after `lockUser(tx, userId)` from `row-locks.ts`:
  1. `user.updateMany` to `twoFactorEnabled: false`, where the flag is on **or** a `TwoFactor` row exists, and, unless the actor is a superadmin, the target is not one. `count !== 1` -> `"not-enabled"`.
  2. Delete the `TwoFactor` row.
  3. Delete the user's `verifications` whose `value` is the user id and whose identifier starts with `2fa-` or `trust-device-`.
  4. Delete all sessions, then `onApplied`.
- `src/features/users/services/commands/reset-two-factor-command.ts` (new): `users.reset-two-factor`, modelled on `revoke-user-sessions-command.ts`: `access: "global-admin"`, `blockedWhenImpersonating: true`, `resolveAccountAction`, the secondary storage check, `events: ["users.two-factor-reset"]`, then `trackAudit` with `user.two_factor_reset`, then the mail. Export `resetTwoFactorCommand(input: unknown, confirmation?: unknown)`; the result may carry `warning: "mail-failed"`. The mail is sent here, not in an `after` hook, because the admin must see the warning. It has `change: "reset"`, `remaining: null` and `otherSessionsEnded: false`.
- `src/__tests__/architecture/extension-points-exist.test.ts`, `extension-points-jobs.test.ts` and `extension-points-mail.test.ts`: the real-tree test of each expects `[]` again, because `users.two-factor-reset` is now emitted.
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
13. Two resets of `ANNA` at the same moment -> one `applied`, one `not-enabled`, and `onApplied` runs once: the second waits for the lock on the user row.

### Mutations to kill

- The superadmin condition is removed from the write -> a test that calls `applyTwoFactorReset` directly with `actorIsSuperadmin: false`.
- `userId` is dropped from any of the three deletes -> 9.
- The pending challenge is kept -> 2.
- `blockedWhenImpersonating` or the self check is removed -> 1.
- The event is emitted outside the transaction -> 6.
- `lockUser` is removed -> 13.

### Choices made while writing the tests

- `applyTwoFactorReset` also removes an enrolment that was never confirmed (a `TwoFactor` row with the flag off), as the seam says. The row action looks only at `twoFactorEnabled`, so it is not offered for such a user.
- Better Auth also stores `2fa-attempts-*` rows whose `value` is a number, not the user id. The reset leaves them; they mean nothing without their challenge and expire with it.
- The input schema is `resetTwoFactorSchema` in `user-suspension.schemas.ts`. `users.reset-two-factor` is the last entry of `commands` in `module.ts` and `experimental` in `extension-points.json`.
- The mail is sent with `delivery: "direct"`, by the command and by the script. With the `jobs` module the default is the queue, and then a failing mail server would give no warning. A `sendEmail` that throws also counts as `mail-failed`, because the reset is already stored. The command writes the mail in the request's locale, the script in `defaultLocale`.
- `UserAccountViewer.twoFactorEnabled` and the `UsersManager` prop of the same name are optional; not stated means off. The item is the last one in the row menu, and the hint is visible text, not `sr-only`.
- `scripts/lib/admin-reset-two-factor.ts` exports `parseAdminResetTwoFactorArgs`, `AdminResetTwoFactorError` and `adminResetTwoFactor({ email, yes, confirm }): Promise<{ warning?: "mail-failed" }>`. The script prints `Two-factor authentication was reset for <email>`. After a failed mail it also prints `It was reset, but the email to the user could not be sent` and exits with 0. A user without the factor gives `Two-factor authentication is not on for this account` and exit code 1. With a secondary storage it refuses with a text that contains `Secondary storage keeps sessions`.
- The script writes one account audit row without an actor and no organization row: it acts in no organization.

### Added after the code review

- `UsersPage` passes `twoFactorEnabled` to `UsersManager`; the test with the exact list of props in `users/__tests__/page.test.tsx` names it.
- The reset dialog shows the user's email as visible text next to the hint, in its own element. Two people can have the same name, and a reset of the wrong account is harmful. The dialogs of the other actions stay as they are, with the email for screen readers only.
- No production file in `src/` or `scripts/` imports the message file of one fixed locale (`i18n/<code>.json`, `app/messages/<code>.json`): a project with `locales: ["de"]` has no English files, so its typecheck and the script would break. The test is `src/__tests__/architecture/no-fixed-locale-message-imports.test.ts`. The fix covers `scripts/admin-reset-two-factor.ts`, `scripts/lib/admin-reset-two-factor.ts` and `scripts/lib/admin-remove.ts`, which had the same import before TF7. The texts of the scripts stay the same, as literals. `src/features/devtools/client/messages/` is not covered: the dev console bundles its own texts there, and they do not depend on the locales of the project.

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

- None by Stryker (browser tests). Red check by hand: `refusesSession` returns `false` and `const refused = null` in `src/shared/lib/auth/index.ts` must turn 3 red. Removing only `assertSecondFactorPath` does not, because two other guards still refuse the session. Run it on a throwaway draft pull request into a `feat/**` branch and link that run in the pull request.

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
- **Every project needs a migration, also with the setting off:** `npx prisma migrate dev --name two_factor` (one table, one nullable column, one index on `sessions.impersonated_by`, no data change). Deploy the migration before the new code. Creating the index blocks writes to `sessions`, sign-ins included, for as long as it takes; on a very large table move it to a migration of its own that holds only `CREATE INDEX CONCURRENTLY`.
- With the setting on, people who turn the factor on can sign in only with a password and a code. Magic link and social sign-in follow in a later release.
- A project that ejected `prisma/schema/auth.prisma` must take `twoFactorEnabled` and `twoFactor` on `User` and the `TwoFactor` model when it resolves the conflict, also with the setting off.
- A project that already runs its own `twoFactor()` plugin must remove its `TwoFactor` model and its `twoFactorEnabled` column definition and compare the table. With the setting off its plugin and endpoints keep working. Before turning the setting on it must remove the plugin and delete `verifications` rows starting with `trust-device-`.
- A project with its own two-factor client plugin gets the redirect of core too, also with the setting off: when a password needs a code, core's client goes to `/two-factor`, which answers 404 while the setting is off.
- A replaced sign-in form must stop on `twoFactorRedirect`.
- Replacing `BETTER_AUTH_SECRET` makes enrolments unreadable. The way out is `BETTER_AUTH_SECRETS=2:<new>` with the old value kept in `BETTER_AUTH_SECRET` (proved in TF9, ADR-113).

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

## TF12a. Hardening of the code step

**Branch:** `feat/two-factor-harden-code` · Depends on: TF1 to TF9 · Status: done · Who: senior · Estimate: 1.5 days

Why: the rules of TF1 and TF3 must also hold when requests of one user overlap, and in a project that ran its own two-factor plugin before. R7, R10.

Versions: none (integration branch).

Seams:

- One try per user at a time, for both kinds of code. A try that comes while another one is in progress answers 429 `TWO_FACTOR_TRY_AGAIN`. The plan does not prescribe the mechanism. A suggestion: a row with a deterministic primary key in `verifications`, as in `two-factor-code-use.ts`, removed after the endpoint and valid for at most 30 seconds.
- `src/features/auth/lib/two-factor-error.ts`: `TWO_FACTOR_TRY_AGAIN` gives `auth.error-two-factor-try-again`, also through `twoFactorAccountErrorKey`. A 429 with another code keeps its text.
- `src/instrumentation.ts` and `src/shared/lib/auth/auth-startup-checks.ts`: the check of the project's `authPlugins`. It is an error in every `TARGET_ENV`, because the combination never works; like the other checks it is skipped in the production build phase.

### Behaviors

1. `ANNA` has 60 open challenges; 59 different wrong app codes and `559145` are sent in overlapping requests, a wrong one first, and every try that was told to try again is sent again -> 10 codes are answered with `INVALID_CODE`, `559145` gives no session, `failedVerificationCount` is `10`, `lockedUntil` is `2027-01-15T10:15:00Z`; `559145` then -> 429 `ACCOUNT_TEMPORARILY_LOCKED`.
2. With `failedVerificationCount: 9`, 5 wrong codes at the same time -> exactly one is answered as a wrong code, the other four with 429; the count is `10`. The same for backup codes.
3. While a try of `ANNA` is in progress, another one with a right code -> 429 `TWO_FACTOR_TRY_AGAIN`, also the second time and 5 seconds later. It is not counted, uses up neither the code nor the challenge, and works right after the first try ends. The same for each pair of app code and backup code.
4. While a try of `ANNA` is in progress, another user signs in with a code -> a session.
5. A request without a code -> 400; the right code right after it -> a session.
6. A try that ended with a database error, or never ended -> 31 seconds later the right code gives a session.
7. The setting is on, and the browser has a valid trusted-device cookie and record of an earlier plugin -> `/sign-in/email` answers `{ twoFactorRedirect: true, twoFactorMethods: ["totp"] }`; no session, no new trust record or cookie. After the code -> a session; the next password asks for a code again.
8. The setting is off, and the project has its own `twoFactor()` plugin -> its trusted browser signs in without a code, and its trust is renewed, as today.
9. `auth.twoFactor: true` and an entry of `authPlugins` with the id `two-factor` -> the startup prints `auth.twoFactor is on, but authPlugins already contains a "two-factor" plugin. Remove that plugin or turn the setting off.` and exits with 1, in `production`, `staging` and `local`. With the setting off, or with plugins of other ids -> it starts.
10. `/two-factor/enable` while `twoFactorEnabled` is `true` in the database -> 400 `TOTP_ALREADY_ENABLED`; the `two_factors` row is unchanged, whatever its `verified` is, and none is created.
11. `/two-factor/enable` in parallel with the first valid code -> either the factor is off, or it is on with `verified: true` and the secret whose code was confirmed. Both forced orders and six rounds without one.
12. `TWO_FACTOR_TRY_AGAIN` on the code form, for both kinds of code, and in the account section -> `The previous attempt is still being checked. Try again.` / `Poprzednia próba jest jeszcze sprawdzana. Spróbuj ponownie.`

### Mutations to kill

- The check for a try in progress is removed, or its answer is ignored -> 1, 2, 3.
- It covers only one kind of code, or keeps the two kinds apart -> 2, 3.
- It ends before the failure is counted -> 2.
- A refused try reserves its code, counts as a failure, or ends the try in progress -> 1, 3.
- The user is left out of the key -> 4.
- The try is not released after a refusal or an invalid request -> 3, 5.
- The time limit is `0`, or longer than 30 seconds -> 3, 6.
- The trusted-device cookie is accepted, or renewed, with the setting on -> 7.
- The trusted-device rule also runs with the setting off -> 8.
- The startup check ignores the setting, compares a part of the id, looks only at the first plugin, or only warns -> 9.
- The flag check of `enable` is removed, reads the session, or looks at `verified` -> 10.
- `enable` and the first code are not kept apart -> 11.
- The new code falls back to the text of the request limit -> 12.

### Choices made while writing the tests

- Two older tests with parallel requests (one code in two challenges, two calls of `enable`) also accept that the second request is told to try again. They still require exactly one success.
- The tests keep a try in progress by holding the user's `two_factors` row. So the check for a try in progress must not write to that row.

How to verify yourself: sign in with a code in two browsers one after the other; nothing has changed. Then add a plugin with the id `two-factor` to a module's `auth.ts` with the setting on: the app does not start and names the plugin.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:gate`; the `gato-code-review` and `gato-security-review` skills.

## TF12b. Hardening of sessions around the factor

**Branch:** `feat/two-factor-harden-session` · Depends on: TF1 to TF8 · Status: done · Who: senior · Estimate: 1 day

Why: the security review of the whole branch found places where a session, a linked account or a value typed into a form outlives the change that should have ended it. None is critical or high.

Versions: none (integration branch).

Seams:

- `src/shared/lib/auth/superadmin-social.ts` and `index.ts`: linking by email during a social sign-in. Better Auth sends the same action (`link-account`) for a link started from a signed-in session, so the action alone does not tell the two apart.
- `src/shared/lib/auth/two-factor-session-guard.ts` and `index.ts`: `/change-password`. The endpoint itself deletes the session it came with before it stores the new one, so "does the old session still exist" cannot be asked only after the insert.
- `src/shared/lib/auth/index.ts`: `onPasswordReset`, and the same clean-up after `/change-password`.
- `src/shared/lib/auth/two-factor-events-plugin.ts` and `src/features/users/services/commands/account-write.ts`: one shared rule for "the sessions of this user".
- `src/shared/lib/auth/two-factor-url.ts` and the forms in `src/features/auth/components/`.

### Behaviors

Accounts linked during a sign-in:

1. `ANNA` signs in with a provider account that is not linked, with her verified email -> 302 to `/sign-in` with `error=SECOND_FACTOR_REQUIRED`, no session, and her accounts are still only `credential`. After an admin reset they are still only `credential`.
2. The same for a superadmin with the factor on -> `error=SOCIAL_SIGN_IN_NOT_ALLOWED`, as today, and no new account.
3. `BASIA`, and a user who started enrolment but never confirmed the first code -> the account is linked and there is one session, as today. With the setting off the same holds for a user whose factor was on before.
4. `ANNA`, signed in, links the provider account from her session -> 302 to `/account` and the accounts `credential` and `stub`, as today.

A password change in progress (`/change-password` with `revokeOtherSessions: true`):

5. The first valid code turns the factor on while the new password is being hashed -> the change answers with an error and no session cookie; no session is left except the one that confirmed the code.
6. The factor is turned on just before the new session is stored -> an error and no session.
7. An admin resets the factor at either of these moments -> an error and no session.
8. Nothing interrupts the change, with or without the factor -> 200, one new session, the other sessions of this user ended, other users' sessions kept.

A sign-in that waits for a code:

9. `ANNA`'s password is reset -> a valid app code or backup code answers 401 `INVALID_TWO_FACTOR_COOKIE` in every browser that was waiting, and there is no session. A new sign-in with the new password and a code works.
10. `ANNA`'s password is changed, with or without `revokeOtherSessions` -> the same; the session that changed the password stays valid.
11. Another user's waiting sign-in goes on in both cases. A refused reset (400) or a refused change (400) ends nothing.

Sessions in which an admin acts as another user (`impersonatedBy`):

12. The admin turns the factor on -> these sessions end and the current session stays. A wrong first code ends nothing.
13. An admin two-factor reset, a ban, a role change, "sign out everywhere" and the removal of that admin's account (in the panel or by `admin:remove`) -> these sessions end together with the admin's own.
14. The admin changes the password with `revokeOtherSessions: true`, or resets it -> these sessions end. With `revokeOtherSessions: false` they stay.
15. Sessions in which another admin acts as the same person, and that person's own sessions, always stay.
16. A change that is not applied (already banned, the same role, a role changed meanwhile, no factor to reset) or that fails in its last step ends no session. Turning the factor off treats the user's own sessions as today; that it may also end the sessions in which the user acts as someone else is accepted and has no test.

Forms and addresses:

17. Every form with a password or one-time-code field has `method="post"`: sign-in, sign-up, change password, set or reset password, the code page, and the password and first-code forms of the account section.
18. `twoFactorPageHref` drops the parameters `password`, `currentPassword`, `newPassword`, `confirmPassword`, `code`, `backupCode` and `email`, wherever they stand and however often. Everything else passes unchanged and in order, and `next` is checked as before (TF5, behavior 12): `?client_id=c-1&password=x&next=/invoices&sig=s-1` -> `/two-factor?client_id=c-1&next=%2Finvoices&sig=s-1`; `?email=a%40b.example&password=x` -> `/two-factor`. Names that only resemble these, such as `code_challenge`, pass.

### Mutations to kill

- The check for the factor is removed from linking, or the superadmin check no longer comes first -> 1, 2.
- Every `link-account` is refused for a user with the factor on -> 4.
- The check looks at the enrolment row instead of the flag, or ignores the setting -> 3.
- The check on `/change-password` is removed, or runs only before the insert -> 5, 6, 7.
- The check refuses every password change of a user with the factor on -> 8.
- The clean-up of waiting sign-ins is removed from the reset or from the change, or depends on `revokeOtherSessions` -> 9, 10.
- The clean-up loses the user, or also runs after a refused request -> 11.
- `impersonatedBy` is dropped from the shared rule, or from one of its callers -> 12, 13, 14.
- The rule matches every session with `impersonatedBy`, or every session of the person acted as -> 15.
- Sessions are deleted before the change is known to be applied, or outside its transaction -> 16.
- `method="post"` is removed from one form -> 17.
- One name is missing from the list, names are matched by a part, only the first match is dropped, the rest is re-encoded or reordered, or the `next` check is skipped -> 18.

How to verify yourself: sign in as `ANNA` up to the code page in one browser, reset the password from another, then enter a valid code in the first. You get the "expired" text and no session.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:gate`; the `gato-code-review` and `gato-security-review` skills.

## TF12c. The last races around the factor

**Branch:** `feat/two-factor-release` · Depends on: TF12a, TF12b · Status: done · Who: senior · Estimate: 1 day

Why: the review of TF12a and TF12b found no critical, high or medium problem, but six low ones. Most are races of the kind TF12 closes, on endpoints it did not cover.

Versions: none (integration branch).

### Behaviors

1. The session that sends `/two-factor/disable` is ended while the password is being checked (password reset by mail, or "sign out everywhere") -> the request answers with an error, and the user has no session afterwards.
2. The same for a signed-in `/two-factor/verify-totp` that confirms the first code -> an error and no session.
3. `/change-password` with `revokeOtherSessions: true`, and "sign out everywhere" runs after the check at the start and before the new session is stored -> an error and no session.
4. Nothing interrupts these three requests -> 200 and one valid session, as today.
5. `/two-factor/disable` while another attempt of the same user runs -> 429 `TWO_FACTOR_TRY_AGAIN`, and nothing changes. Alone -> 200, as today.
6. An admin resets the factor while the first code is being confirmed -> never `twoFactorEnabled: true` without a `two_factors` row: the flag is `false`, the request answers with an error, and the user can sign in with the password alone.
7. A code request carries the session cookie of one user and the challenge cookie of another -> the user whose attempt is taken, whose code is reserved and whose code is checked is the same one, also when the session is deleted between the two reads.
8. A password change that is refused after the new password was stored -> exactly one `account.password-changed` event with `otherSessionsRevoked: false`. A change that succeeds -> exactly one event, as today. A change refused before the password was stored -> no event.
9. After a password reset the waiting sign-ins are deleted before the sessions, so a code that arrives in between creates no session that stays.
10. The table `sessions` has an index on `impersonated_by`.

### Mutations to kill

- The check of the original session is removed from one of the three paths, or runs only before the insert -> 1, 2, 3.
- `/two-factor/disable` is dropped from the attempt paths -> 5.
- The check for a missing row after the first code is removed -> 6.
- The endpoint gets both cookies -> 7.
- The event is emitted twice, or also after an early refusal -> 8.
- The two steps after a reset are swapped -> 9.

### Test choices

- "Sign out everywhere" is `purgeSessions`, the write behind the admin's command. The change runs inside a database call or the password check of the held request (`src/test/integration/database-moment.ts`), so no test waits for a time.
- Behaviors 1 to 3 are checked at two moments each: before the last writes, and right before the insert of the new session, after the `before` hook. The refused answer carries no session cookie, as in TF12b.
- After a refused request in 1 and 2 the factor is either off, or on with a confirmed row. Better Auth sets the flag before it replaces the session and marks the row as confirmed after it, so a refusal in between would lock the user out. The tests accept both for a refused `/two-factor/disable`; decided on 2026-12-23: it leaves the factor on.
- Behavior 4 also covers a neighbour: another session of the same user and another user's factor end during the request, and it still answers 200.
- Behavior 5 is read both ways: `/two-factor/disable` takes the attempt too, so a right code sent while it runs answers 429 `TWO_FACTOR_TRY_AGAIN`.
- Behavior 7: the user is picked once, from the session when there is one. If that session ends before the endpoint reads it, the answer is 401, and the waiting user's code, challenge and failure count are untouched.
- Behavior 8 covers refusals. A database error (500) while the new session is stored has no test.
- Behavior 9 sends the code right after the first clean-up step, whichever it is, and also right before it.

## TF12d. A failed check after a confirmed factor

**Branch:** `feat/two-factor-release` · Depends on: TF12c · Status: done · Estimate: 1 hour

Why: the review of TF12c. The check after the first code is one more read. When only that read fails, the factor is already on, but the request ends with 500 and the steps after it do not run: other sessions stay, and there is no event, audit row or mail.

Files: `src/shared/lib/auth/two-factor-undo.ts` (`confirmFactorOrTurnOff`), `docs/adrs/113-*.md`.

### Behaviors

1. The first code is right, better-auth finishes, and the read that checks the confirmed row throws -> the request answers 200 with one valid session, the factor is on, the user's other sessions are ended, there is one `account.two-factor-enabled` event, and the error is logged.
2. The same read finds no confirmed row -> as TF12c behavior 6: an error, and the flag is `false`.
3. The endpoint itself throws -> as today: the error reaches the caller and the unconfirmed flag is turned off.

### Mutations to kill

- A failed read is treated as "not confirmed" -> 1.
- The error of the endpoint is swallowed too -> 3.
- The failed read is not logged -> 1.

ADR-113, "What stays open", also gets: a sign-in whose code or password was accepted right before a password reset can store its session after the clean-up; a database outage that also breaks the undo leaves the same states as a process that dies; a database error while `/change-password` stores the new session answers 500 without the event.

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
- Checked in TF9 on 2026-12-23 (better-auth 1.7.31, the real `auth` instance, Postgres): rotation with `BETTER_AUTH_SECRETS=2:<new>` keeps enrolments readable, but only while `BETTER_AUTH_SECRET` keeps the old value. With the new value there, every code of an older enrolment answers 500, also when the old secret is listed as version 1. Existing authenticator keys are not encrypted again, so no secret can be dropped while an enrolment uses it, and everyone is signed out once. The full table is in ADR-113. Not run: a deployed production build.

## Not in this plan

- T7b: a code step for magic link and social sign-in, then the factor with passwords off. After 1.0 (question 2).
- A mail to the account's owner when wrong codes lock the factor, right after this release (question 1).
- Passkeys, codes by email or SMS, trusted devices, a mandatory factor for a role or organization.

## Open questions

All three questions were decided by the owner on 2026-12-23.

1. [decided 2026-12-23] Should the account's owner also get a mail when ten wrong codes lock the factor? Yes, as a small task after this release (one event, one audit row, one mail, about 0.5 day). Only someone who knows the password can get that far, so it is a strong sign of a stolen password.
2. [decided 2026-12-23] Should T7b (magic link and social sign-in with a code) be done before 1.0? No, after 1.0; the first release is safe without it and the scope of 1.0 is closed. Until then people who sign in only by link or provider must set a password to use the factor, and apps with passwords off cannot use it.
3. [decided 2026-12-23] A user with an unconfirmed email cannot turn the factor on (TF3). With `emailVerification: "off"` and public sign-up there is no mail that confirms an address, so these users see `Confirm your email address first.` Should TF6 add a button that sends a confirmation mail? Recommendation: no; the docs tell projects with public sign-up to set `emailVerification: "required"`, which the startup check already asks for. **Decided by the owner on 2026-12-23: only the message, no button.** The docs recommend `emailVerification: "required"` for public sign-up.
