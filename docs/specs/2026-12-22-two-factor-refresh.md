# Two-factor sign-in (TOTP and backup codes), refreshed: spec

Date: 2026-12-22 · Status: accepted by the owner on 2026-12-22; every open question is answered as recommended

Refreshes D19, D21 and D22 of [`2026-12-04-auth-methods.md`](2026-12-04-auth-methods.md) and task T7 of [its plan](../plans/2026-12-04-auth-methods.md) before anything is built. Once accepted, this file wins where they differ. Its decisions are R1 to R12.

Base: `feat/user-events` at `13420fa1` (GatoJS 0.127.1, core 0.79.0), better-auth 1.7.30. Paths starting with `ba:` are relative to `node_modules/better-auth/dist/`. The library was read, not run.

## Brief

A user turns on a second factor on the account page: scan a QR code, type a code, save ten backup codes. From then on, signing in with a password also asks for a code from the app or a backup code. A global admin can reset the factor of someone who lost their phone.

## Goals

1. No way to get a session skips the second factor of a user who turned it on, except audited impersonation.
2. A lost phone never locks a project out for good.
3. Every change of the factor is audited, mailed to the account's owner and ends the other sessions.
4. A project that does not turn it on sees no change in behaviour.

## Non-goals

Codes by email or SMS, passkeys, trusted devices ("remember this browser"), mandatory 2FA per role or organization, a second factor for API keys.

## What still holds

- **D19:** TOTP plus ten backup codes, no `sendOTP`, no trusted devices, confirmation with a first code (`skipVerificationOnEnable: false`), its own `/two-factor` page.
- **D21:** default deny. A session for a user with 2FA is refused unless its path is on a short list. The list itself changes (R3).
- **D22:** not mandatory for anyone, admins included.
- **D23 and D24:** the plugin's rate limit; every text in `en` and `pl`, chosen by error code.

## What changed since 2026-12-04

| Planned                                                  | Now                                                                                                                                                                                                      |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1, the sign-up gate                                     | Shipped in core (ADR-104)                                                                                                                                                                                |
| T2, provider helper, eligibility, cooldown, linking pins | Replaced or shipped in core: `src/shared/lib/auth/social-providers.ts`, `magic-link-eligibility.ts`, `magic-link-cooldown.ts`, `account-linking.ts`. The explicit `rateLimit.enabled: true` did not ship |
| T3, `auth.methods` slot                                  | Shipped, experimental (`src/features/auth/slots.ts`), with `next` in its context. T7 does not need it                                                                                                    |
| T4, module `auth-google`                                 | Shipped as a core setting, `auth.socialProviders` (ADR-103)                                                                                                                                              |
| T5, module `auth-magic-link`                             | Shipped as a core setting, `auth.magicLink` (ADR-107), with `auth.password.enabled: false`                                                                                                               |
| T6, email codes                                          | Not shipped; T7 does not need it                                                                                                                                                                         |
| Nothing for users outside organizations                  | User events, account audit rows and self commands (ADR-101)                                                                                                                                              |

So T7 is unblocked: both flows its bypass tests need exist.

## Current state

### GatoJS

| Claim                                                                             | Status                       | Evidence or correction                                                                                                                                                                                                                                                                              |
| --------------------------------------------------------------------------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A module can add `twoFactorEnabled` to `User` through `schemaRelations` (D19, T7) | wrong                        | The manifest accepts relation lines only, and a test rejects this exact column: `packages/gato-cli/src/manifest/schema.ts`, `__tests__/schema-relations.test.ts`                                                                                                                                    |
| A module may write `User`                                                         | wrong                        | Only `users`, `auth`, `src/shared/lib/auth` and `scripts/admin-*`: `scripts/lib/architecture/user-writes.ts`                                                                                                                                                                                        |
| The D21 path list is complete                                                     | wrong                        | It lacks `/change-password`. GatoJS changes a password with `revokeOtherSessions: true` (`change-password-command.ts`), and better-auth then creates a session on that path, in the same transaction (`ba:api/routes/update-user.mjs`). Under D21 a user with 2FA could never change their password |
| The sign-in form copes with a challenge                                           | wrong                        | `sign-in-form.tsx` treats every answer without an error as success and navigates to `next`                                                                                                                                                                                                          |
| A code thrown while creating a session reaches the sign-in page                   | verified                     | `?error=<code>` for magic link (`BANNED_USER` in `magic-link.integration.test.ts`) and social (`SOCIAL_SIGN_IN_NOT_ALLOWED` in `social-error-codes.integration.test.ts`). Unknown codes show a generic text                                                                                         |
| 2FA paths are blocked while impersonating                                         | verified                     | Prefix `/two-factor/` in `src/shared/lib/auth/impersonation-block.ts`                                                                                                                                                                                                                               |
| Entering an organization in service mode is audited after sign-in                 | verified, with a side effect | `session.create.after` calls `trackServiceModeEntry` as soon as the row exists. With 2FA, a correct password alone would write `organization.entered` for a superadmin, before any code                                                                                                             |
| A user can remove their password while another method is linked                   | verified                     | `sign-in-methods-list.tsx` disables only the last method; `ba:api/routes/account.mjs` agrees                                                                                                                                                                                                        |
| People invited while passwords are off have no password                           | wrong                        | They have a random one nobody knows (`invite-user-command.ts`)                                                                                                                                                                                                                                      |
| API keys depend on a user session                                                 | wrong                        | `authenticate-api-key.ts` reads only the key row                                                                                                                                                                                                                                                    |

### The better-auth plugin

| Topic                                            | What 1.7.30 does (`ba:plugins/two-factor/`)                                                                                                                                             |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Which sign-ins ask for a code                    | The after hook matches only `/sign-in/email`, `/sign-in/username` and `/sign-in/phone-number`. Magic link and social callbacks get a full session, no code                              |
| How it asks                                      | The password sign-in creates a session; the hook deletes it, expires its cookies, sets a signed `two_factor` cookie (10 minutes) and returns `twoFactorRedirect: true`                  |
| Sign-up, password reset, accepting an invitation | No bypass. `autoSignIn` is `false`, reset creates no session, accepting needs an existing one. Reset leaves 2FA on                                                                      |
| Sign-in after email verification                 | Would skip the code, but GatoJS sets `autoSignInAfterVerification: false`                                                                                                               |
| Impersonation                                    | Creates the target's session directly, no code. Stopping restores the admin's existing session                                                                                          |
| Trusted devices                                  | Any client may send `trustDevice: true` and skip codes for 30 days, whatever our UI offers. The records are rows in `verifications`; disabling removes only the current browser's       |
| Storage                                          | Table `twoFactor` (`secret`, `backupCodes`, `userId`, `verified`, `failedVerificationCount`, `lockedUntil`) and `user.twoFactorEnabled`                                                 |
| Secrets at rest                                  | Secret and backup codes are encrypted (XChaCha20-Poly1305) with the auth secret. Backup codes cannot be hashed: the plugin must read the list back                                      |
| Rotating the auth secret                         | D19 said it breaks every enrolment. That holds for replacing `BETTER_AUTH_SECRET`; better-auth also reads versioned `BETTER_AUTH_SECRETS` and can still decrypt old values              |
| Limits                                           | 3 requests per 10 seconds per IP and path; 5 wrong codes per challenge; 10 consecutive failures lock the account's second factor for 15 minutes. T7's "three wrong codes lock" is wrong |
| Where limits apply                               | The rate limit runs only for HTTP requests, not `auth.api.*` calls. The lock counts only sign-in attempts                                                                               |
| Clock skew                                       | One 30-second step either way, not configurable                                                                                                                                         |
| Replay                                           | Not prevented: a code works again while it is valid, up to about 90 seconds                                                                                                             |
| Password                                         | Asked by enable, disable, new backup codes and `get-totp-uri`. `allowPasswordless` waives it only for users with no stored password                                                     |

## Decisions

### R1. A core setting instead of the `auth-2fa` module

Alternatives: (a) `auth.twoFactor: true` in `src/gato.config.ts`, off by default, with the table and the column in core; (b) the module of D19, plus an exception in the manifest check, the user-write rule and several core seams; (c) the module, with only the column in core.

Recommendation: (a). D19's shape no longer passes our own checks, and the work is mostly in core files: the sign-in form, error texts, the session guard, the account page, the users panel. ADR-107 rejected a magic link module for the same reason. Cost: every project gets one empty table and one nullable column.

Decided by: open question 1.

### R2. Magic link and social sign-in for a user with 2FA

Alternatives: (a) keep D21: refuse and ask for password and code; (b) add a code step to both now; (c) let them through, since a mailbox or provider account may have its own second factor.

Recommendation: (a) in T7, then (b) as a separate task T7b. (c) lets anyone with the mailbox skip the factor. (b) looks smaller than D21 assumed: the plugin's challenge code does not depend on the path, only its matcher does, so GatoJS may be able to reuse it. That is read, not run, and both flows end in a browser redirect, so T7b starts with a spike.

With (a), two details matter:

- **The magic link landing page** shows the "password and code" text instead of "Continue" for such a user. Otherwise better-auth, for an unverified email, deletes the account's password and links _before_ it creates the session we refuse (`ba:db/revoke-unproven-account-access.mjs`). The user would lose the password they need. The mail request still answers the same for every address.
- **Removing the password** (`/unlink-account`) is refused while 2FA is on.

Decided by: open question 2.

### R3. The session guard

The check sits in core `session.create.before`, next to `assertSocialSessionAllowed`. For a user with `twoFactorEnabled`, only these paths may create a session: `/sign-in/email` (the plugin turns it into a challenge), `/two-factor/verify-totp`, `/two-factor/verify-backup-code`, `/change-password`, `/admin/impersonate-user`. Anything else, including an unknown path, gets 403 `SECOND_FACTOR_REQUIRED`. `/two-factor/verify-otp` and `/sign-in/passkey` leave the D21 list; the passkey task adds its own path.

`trackServiceModeEntry` must not run for a session that still waits for a code.

### R4. Passwords off

Alternatives: (a) refuse `auth.twoFactor` with `auth.password.enabled: false` at startup, next to the existing `passwordSwitchProblems`; (b) enrol without a password through `allowPasswordless`.

Recommendation: (a) until T7b ships. Under R2 (a), a user with 2FA could not sign in at all in such an app. (b) alone is also not enough: invited users have an unknown random password, so the plugin would still ask them for it. T7b must settle how such a user confirms their identity, for example with a fresh magic link.

With passwords on, a person who only uses a link or a provider sees "Set a password first" with a link to `/forgot-password`, which creates one.

Decided by: open question 3.

### R5. Impersonation

An impersonated session does not ask for the target's code. The start is already restricted, needs a reason and is audited (ADR-92). `/two-factor/*` stays blocked meanwhile, and the account section shows its state without controls.

### R6. Lost device

Order of recovery: a backup code, then an admin, then the server.

- **Command `users.reset-two-factor`**, in the users table's row menu: `access: "global-admin"`, `blockedWhenImpersonating: true`, target rules from `resolveAccountAction`. An admin cannot reset a superadmin or themselves; a superadmin can reset another superadmin. `ADMIN_TARGET_PATHS` does not apply: better-auth has no such endpoint, so the command is the only way.
- In one transaction it clears `twoFactorEnabled`, deletes the `TwoFactor` row, the user's pending challenges and trusted-device rows, ends all sessions, and emits the event.
- The dialog tells the admin to confirm the person's identity outside the app first.
- **Script `admin:reset-two-factor -- --email <email>`**, for a project whose only admin lost the phone. It needs server access, like `admin:remove`.

After a reset the password alone signs in, until the user enrols again. Organization owners and admins cannot reset it.

Decided by: open question 4.

### R7. Changing the settings

Alternatives: (a) the current password; (b) password and a current code; (c) a recent sign-in.

Recommendation: (a), what the plugin does. (b) also stops an attacker who has both a live session and the password, but needs its own code check and limits, because the plugin does not count failures inside a session. The mail in R9 covers part of that risk.

Enabling and disabling end the user's other sessions. Three endpoints are refused over HTTP because the UI never needs them: `/two-factor/get-totp-uri` (it returns the secret again), `/two-factor/send-otp` and `/two-factor/verify-otp`. `trustDevice` is forced to `false` on the server.

Decided by: open question 5.

### R8. better-auth endpoints, not self commands

Alternatives: (a) the browser calls the plugin's endpoints through `authClient`, and core `after` hooks emit the events, as for `/change-password`; (b) `access: "self"` commands that wrap `auth.api.*`.

Recommendation: (a). A server-side call skips the rate limit, so (b) would let a stolen session guess the password without a limit. The challenge has no session, so a self command cannot serve it anyway. Cost: other modules get events, but no `before` hook on these actions.

### R9. Events, audit and mail

| User event                         | When                            | Payload               |
| ---------------------------------- | ------------------------------- | --------------------- |
| `account.two-factor-enabled`       | First code accepted             | `userId`              |
| `account.two-factor-disabled`      | Turned off by the user          | `userId`              |
| `account.backup-codes-regenerated` | New set created                 | `userId`              |
| `account.backup-code-used`         | Sign-in with a backup code      | `userId`, `remaining` |
| `users.two-factor-reset`           | Reset by an admin or the script | `userId`              |

`audit-logs` writes one account audit row for each (`account.two_factor_enabled`, `account.two_factor_disabled`, `account.backup_codes_regenerated`, `account.backup_code_used`, `user.two_factor_reset`). The admin command also writes the organization row, like other `users.*` commands. Codes and secrets never appear in events, rows or logs.

Each event sends the account's owner one mail, `auth.two-factor-changed`, whose text depends on the change and ends with "If this was not you, contact your administrator." A failed mail does not undo the change; the admin sees a warning, as with password reset.

### R10. Replay and clock skew

Recommendation: accept each code once per user, as RFC 6238 requires, rather than leave the plugin's behaviour. Before the check, GatoJS reserves `user + code` for two minutes with `reserveVerificationValue`, the mechanism of the magic link cooldown; a second use answers `INVALID_CODE`. The skew of one step stays. The wrong-code text suggests checking the phone's clock, and the docs say the server needs time synchronization.

### R11. User interface

- **Account page:** a section "Two-factor authentication" right after "Sign-in methods", through `account.sections`. States: off, setup (QR drawn in the browser by a small library the plan picks, key as text, code field, then backup codes with a "saved" confirmation), on (codes left, new codes, turn off).
- **Code step:** its own page `/two-factor` in the `(auth)` group, with the same card as sign-in. Not a second step inside the form: T7b must reach it by redirect, and a project may replace the form. It keeps `next`, offers "Use a backup code", and an expired challenge leads back to sign-in.
- **Sign-in form:** stops when the answer carries `twoFactorRedirect`. The redirect lives in the auth client, so replaced forms get it too.

Main texts, namespace `auth`; the plan lists the rest:

| Key                         | en                                                                                        | pl                                                                                             |
| --------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `two-factor-title`          | Two-factor authentication                                                                 | Uwierzytelnianie dwuskładnikowe                                                                |
| `two-factor-scan`           | Scan the code with your authenticator app or enter the key by hand.                       | Zeskanuj kod w aplikacji uwierzytelniającej albo wpisz klucz ręcznie.                          |
| `two-factor-code-title`     | Enter the code from your app                                                              | Podaj kod z aplikacji                                                                          |
| `two-factor-use-backup`     | Use a backup code                                                                         | Użyj kodu zapasowego                                                                           |
| `two-factor-backup-warning` | Save these codes in a safe place. Each works once, and you will not see them again.       | Zapisz te kody w bezpiecznym miejscu. Każdy działa raz i nie zobaczysz ich ponownie.           |
| `two-factor-backup-saved`   | I have saved the codes                                                                    | Kody są zapisane                                                                               |
| `two-factor-other-methods`  | While this is on, you can sign in only with your password and a code.                     | Gdy ta opcja jest włączona, zalogujesz się tylko hasłem i kodem.                               |
| `two-factor-needs-password` | Set a password first.                                                                     | Najpierw ustaw hasło.                                                                          |
| `error-second-factor`       | Sign in with your password and a code from your app.                                      | Zaloguj się hasłem i kodem z aplikacji.                                                        |
| `error-two-factor-code`     | The code is wrong or was already used. Check that your phone sets its time automatically. | Kod jest nieprawidłowy albo został już użyty. Sprawdź, czy telefon ustawia czas automatycznie. |
| `error-two-factor-locked`   | Too many attempts. Try again in 15 minutes.                                               | Zbyt wiele prób. Spróbuj ponownie za 15 minut.                                                 |
| `error-two-factor-expired`  | This sign-in has expired. Sign in again.                                                  | Czas na podanie kodu minął. Zaloguj się ponownie.                                              |

### R12. Upgrade and API keys

`gato update` brings the new core and one migration: a table and a nullable column, no backfill. Nothing else changes until the project sets `auth.twoFactor: true`; then each user decides.

Turning the setting off later removes the plugin and the guard: everyone signs in with a password alone, and the stored enrolments wait. The docs must say so.

API keys are not affected: they belong to an organization, use no session and never ask for a code.

## Updated scope of T7

**Seams**

- `auth.twoFactor` in `src/shared/lib/modules/gato-config-auth.ts`, with the R4 refusal.
- `prisma/schema/auth.prisma`: `User.twoFactorEnabled` and `TwoFactor`, with UUID ids as in the other core models (the old plan used `cuid`).
- `src/shared/lib/auth/`: plugin wiring, session guard, closed endpoints, forced `trustDevice`, single use of a code, `after` hooks, the redirect in `client.ts`.
- `src/features/auth/`: `/two-factor` page, account section, sign-in form, error maps, landing page of the magic link.
- `src/features/users/`: the reset command, its row action and dialog. `scripts/admin-reset-two-factor.ts`.
- Core events, the mail, `audit-logs` subscribers and labels, `extension-points.json`, an ADR, docs.
- Dev console redaction of `code`, `totpURI` and `backupCodes`, which `sensitive-keys.ts` does not cover today.

**Behaviours**

1. Setting off: no `/two-factor/*` endpoint, no section, sign-in as today.
2. Password sign-in with 2FA leaves no session until a valid code. No service mode audit row appears before it.
3. Magic link and social callback for such a user: no session, `SECOND_FACTOR_REQUIRED`, and the password survives, also with an unverified email. Without 2FA both work as today.
4. Changing the password works with 2FA on. Resetting it does not turn 2FA off.
5. A code works once; a backup code works once. The sixth attempt in one challenge is refused; ten failures in a row lock for 15 minutes, also for a correct code.
6. `trustDevice: true` sent by hand does not skip the next code.
7. A wrong password refuses enable, disable and new codes. The factor counts only after the first valid code.
8. Enable and disable end the other sessions. The current one continues with the same active organization (the plugin replaces the session row, and our `session.create.before` would otherwise reset it to the default organization).
9. Reset: allowed and refused targets of R6, all sessions ended, a pending challenge no longer works.
10. Each event of R9 is emitted once, with one account audit row and one mail, in `en` and `pl`.
11. Impersonation starts without a code; `/two-factor/*` is refused during it.
12. A suspended user gets no session even with a valid code.
13. End to end: enrol, sign out, sign in with a code, land on `next`.

The plan may split this, but the setting is accepted only from the release that contains all of it. T7b (code step for magic link and social, then passwords off) gets its own plan.

## Unverified

- How a refusal thrown in the plugin's flow combines with our own `after` hook on one response. T7.1 records it in its first integration test.
- That the plugin's challenge handler works after a redirecting endpoint (T7b spike).

## Open questions

1. [accepted 2026-12-22] Should 2FA be a core setting (`auth.twoFactor`) instead of the `auth-2fa` module from D19? Recommendation: yes; our own checks reject the module's column, and magic link took the same route (R1).
2. [accepted 2026-12-22] In the first release, should a user with 2FA be refused magic link and social sign-in, with a code step for them following as T7b? Recommendation: yes; it is safe now, and T7b removes the inconvenience (R2).
3. [accepted 2026-12-22] Until T7b, should the app refuse to start with 2FA on and passwords off? Recommendation: yes; users with 2FA could not sign in there (R4).
4. [accepted 2026-12-22] May any global admin reset another user's 2FA, with superadmins reset only by a superadmin, plus a server script for the last admin? Recommendation: yes; the same rules as for suspending and removing accounts (R6).
5. [accepted 2026-12-22] Is the current password alone enough to turn 2FA off or get new backup codes? Recommendation: yes; it is the library's behaviour, and the owner gets a mail (R7).
