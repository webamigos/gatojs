# ADR-113: A second factor is a core setting, and a session for a user who has it is refused on every path not on a list

**Status:** Proposed
**Date:** 2026-12-23
**Decided by:** an agent with the owner (two-factor spec R1 to R12, accepted 2026-12-22)

## Context

better-auth's `twoFactor` plugin asks for a code only after a password. A magic link, a social provider or a project's own sign-in plugin creates a session without one. The plugin also accepts an app code more than once while it is valid, lets the client ask for a 30-day skip ("trusted device"), and leaves other sessions alive when the factor changes. A project that adds the plugin by hand has a second factor that is easy to walk around.

## Decision

`auth: { twoFactor: true }` in `src/gato.config.ts` turns on an authenticator app code plus ten backup codes. It is off by default and optional for every user, admins included. It needs password sign-in: startup refuses it together with `auth.password.enabled: false` (`twoFactorProblems` in `src/shared/lib/modules/gato-config-auth.ts`). better-auth does the cryptography, the challenge, the attempt counter and the lock. GatoJS adds the rules below.

### Default deny

A session for a user with the factor on is created only on a path in `SECOND_FACTOR_SESSION_PATHS` (`src/shared/lib/auth/two-factor-session-guard.ts`):

- `/sign-in/email`
- `/two-factor/verify-totp`
- `/two-factor/verify-backup-code`
- `/change-password`
- `/admin/impersonate-user`

Every other path, an unknown one and a session created outside an endpoint included, gets 403 `SECOND_FACTOR_REQUIRED`. The guard compares the whole endpoint path as better-auth declares it (`/callback/:id`, not `/callback/google`) and reads the factor from the database, never from the session:

1. `assertSecondFactorPath` in `session.create.before`, before the row is written.
2. `confirmSecondFactorAfterInsert` in `session.create.after`. It reads again, because the factor can be turned on in between. On a refusal or a failed read it deletes the new session and throws.
3. On `/sign-in/email`, the core `after` hook reads the factor once more before the plugin decides whether to ask for a code, because better-auth reads the user before it checks the password.

### Every way to get a session

| Way                                                            | Creates a session on                                        | Held by                                                                                                                                                                      |
| -------------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Password                                                       | `/sign-in/email`                                            | On the list. The plugin deletes the session before the response and asks for a code                                                                                          |
| App code or backup code                                        | `/two-factor/verify-totp`, `/two-factor/verify-backup-code` | On the list. This is the factor                                                                                                                                              |
| Magic link                                                     | `/magic-link/verify`                                        | Refused before the token is used (`two-factor-magic-link.ts`), because better-auth could otherwise delete the password of an unverified user first; then by the default deny |
| Social, redirect                                               | `/callback/:id`                                             | Refused by the default deny                                                                                                                                                  |
| Social, with an id token in the body                           | `/sign-in/social`                                           | Refused for everyone: 400 `SOCIAL_ID_TOKEN_NOT_SUPPORTED` (ADR-103)                                                                                                          |
| Changing the password                                          | `/change-password`                                          | On the list. Needs a live session and the current password                                                                                                                   |
| Turning the factor off                                         | `/two-factor/disable`                                       | Not on the list and not needed there: the user row already says `false` when the session is replaced                                                                         |
| Impersonation                                                  | `/admin/impersonate-user`                                   | On the list, without the target's code. Restricted, needs a reason, audited (ADR-92)                                                                                         |
| Stopping impersonation                                         | none; restores the admin's own                              | The admin's session already passed the factor                                                                                                                                |
| Email verification link                                        | `/verify-email`                                             | Creates none; the default deny would refuse it                                                                                                                               |
| Sign-up                                                        | `/sign-up/email`                                            | Creates none, and a new user never has the factor: `userCreateBefore` sets `twoFactorEnabled: false` on every way to create a user                                           |
| Password reset, invitation acceptance                          | none                                                        | A reset creates no session and leaves the factor on. Acceptance needs a session                                                                                              |
| A project's own plugin (`auth.ts`): passkeys, email codes, SSO | its own path                                                | Refused by the default deny when it creates the session through better-auth. Code that writes a session row itself is not seen                                               |
| Trusted device cookie                                          | skips the code at password sign-in                          | GatoJS never lets the server issue one. A record left by an earlier plugin is deleted at `/sign-in/*` before it is read                                                      |
| A session from before enrolment                                | already exists                                              | Ended when the factor is turned on                                                                                                                                           |
| A signed session cookie whose row was deleted                  | already exists                                              | Existing limit: the cookie cache can answer cached reads for up to 5 minutes. `getOrgContext()` reads the database                                                           |
| API key                                                        | no session                                                  | Not affected                                                                                                                                                                 |

### Code and enrolment rules

`two-factor-rules-plugin.ts` runs before and around the plugin's endpoints:

- An app code works once per user: it is reserved for 120 seconds (`two-factor-code-use.ts`). A repeated code answers `INVALID_CODE` and does not count as a failed attempt.
- One attempt per user at a time (`two-factor-attempt.ts`), shared by both kinds of code, `/two-factor/enable` and `/two-factor/disable`. A request that comes meanwhile answers 429 `TWO_FACTOR_TRY_AGAIN` and uses up nothing. The attempt is a row in `verifications`, removed when the endpoint ends and valid for at most 30 seconds.
- A code request belongs to one user, picked once: the signed-in one, or else the one whose sign-in waits. better-auth gets only that user's cookie, so a session that ends meanwhile answers 401 and never falls back to the other user.
- `/two-factor/enable` answers 400 `TOTP_ALREADY_ENABLED` while the factor is on in the database.
- Startup stops in every environment when the setting is on and `authPlugins` contains a plugin with the id `two-factor` (`auth-startup-checks.ts`).
- No trusted devices: `trustDevice` and `disableSession` are always `false`.
- A signed-in user cannot test codes: both code endpoints answer 403 `TWO_FACTOR_NOT_PENDING`, except for the first code of an enrolment.
- Enrolment needs a verified email, and its first code also needs a password on the account.
- `/two-factor/get-totp-uri`, `/two-factor/send-otp` and `/two-factor/verify-otp` answer 404 over HTTP (`CLOSED_TWO_FACTOR_PATHS`).
- `/unlink-account` refuses to remove the password while the factor is on. All `/two-factor/*` paths are refused while impersonating.

### Replacing a session

`/two-factor/disable`, the first code on `/two-factor/verify-totp` and `/change-password` with `revokeOtherSessions` store a new session in place of the one that sent the request. The new one is kept only if the old one still exists: `session.create.after` deletes the old row, and when there was none left to delete, it removes the new session, clears the session cookies and answers 401 `SESSION_EXPIRED` (`takeOverSession` in `two-factor-session-guard.ts`). So ending all sessions of a user also stops a request in progress.

- better-auth deletes every session on `/change-password` before it stores the password. With the setting on, a `session.delete.before` hook ends the others at that point and keeps the one that sent the request until the new session takes over. If the process dies in between, the old session is all that is left.
- A change refused after the password was stored emits one `account.password-changed` event with `otherSessionsRevoked: false`, which means that the request did not finish that step; other sessions may have ended already.
- A refused `/two-factor/disable` leaves the factor on. The flag and the row are removed in one transaction (`removeFactorOfLiveSession`) and put back when the request fails afterwards, which also ends the user's sessions (`two-factor-undo.ts`).
- A first code that fails, or ends without a confirmed row, turns the flag off again, so the password alone signs in.
- After a password reset the waiting sign-ins are deleted first, then the sessions.

What stays open:

- One `DELETE` that ends all sessions, and is already running when the new session is stored, does not see that session. If the request then also deletes the old session before that statement reaches it, the new session stays. An admin two-factor reset is not affected, because it locks the user first.
- If the process dies between the two writes of better-auth on the first code, the flag stays on without a confirmed row, and an admin has to reset the factor. If it dies while the factor is being turned off, the factor can stay off.
- A sign-in whose code or password was accepted right before a password reset can store its session after the clean-up.
- A database outage that also breaks the undo leaves the same states as a process that dies.
- If the database fails while `/change-password` stores the new session, the request answers 500 and there is no event.

### Changes and recovery

- Turning the factor on or off ends the user's other sessions. New backup codes, and signing in with one, do not. Each of these emits a user event, writes an account audit row and mails the user (`two-factor-events-plugin.ts`). A step that fails is logged and does not undo the change. If the backup codes left cannot be counted, that sign-in leaves only a log entry: no event, audit row or mail.
- Lost phone, in this order: a backup code; a global admin with `users.reset-two-factor`; `npm run admin:reset-two-factor -- --email <email>` on the server. An admin cannot reset a superadmin or themselves, and organization owners cannot reset anyone. A reset ends all sessions, and then the password alone signs in until the user enrols again.

### Replacing the auth secret

The authenticator key and the backup codes are encrypted with better-auth's secret. A new `BETTER_AUTH_SECRET` alone makes every enrolment unreadable: the password still leads to the code page, and every code answers 500.

better-auth's `BETTER_AUTH_SECRETS` (`<version>:<secret>`, comma-separated, the current one first) keeps enrolments readable, although `src/shared/lib/auth/index.ts` passes `secret`. The value passed there becomes the key for data without a version. To rotate:

```
BETTER_AUTH_SECRET=<the old secret, unchanged>
BETTER_AUTH_SECRETS=2:<the new secret>
```

At the next rotation put the newer one in front: `3:<newer>,2:<new>`.

This was run on 2026-12-23 with better-auth 1.7.31, the real `auth` instance and Postgres, in a separate process per setting:

| `BETTER_AUTH_SECRET` | `BETTER_AUTH_SECRETS`  | Enrolled under the old secret                                       | Enrolled under version 2  |
| -------------------- | ---------------------- | ------------------------------------------------------------------- | ------------------------- |
| old                  | `2:new`                | app and backup codes work                                           | app codes work            |
| old                  | `3:newer,2:new`        | app and backup codes work                                           | app and backup codes work |
| new                  | none                   | every code answers 500                                              | not run                   |
| new                  | `2:new,1:old`          | every code answers 500                                              | not run                   |
| new                  | `2:new`                | app codes answer 500                                                | app codes work            |
| old                  | `3:newer` (2 dropped)  | app codes work, backup codes used since the rotation are unreadable | app codes answer 500      |
| old                  | none (rotation undone) | app codes work, backup codes used since the rotation are unreadable | app codes answer 500      |

What follows:

- Keep the old secret in `BETTER_AUTH_SECRET`. Listing it as version 1 is not enough, because data written before the rotation has no version.
- Nothing encrypts existing enrolments again. Using a backup code rewrites the backup codes with the current version, but the authenticator key keeps its version until the user enrols again. Keep every secret in use until then, or reset those users.
- So this does not retire a leaked secret for existing enrolments: whoever has it and a copy of the database can still read them. After a leak, reset the users.
- Session cookies are signed with the current secret only, so a rotation signs everyone out.
- `BETTER_AUTH_SECRETS` is not in the `@gatojs/env` schema: better-auth reads it from the process and checks it itself.
- Not run: a deployed production build, and other data encrypted with the same secret, such as OAuth tokens.

## Rejected alternatives

- An `auth-2fa` module (the 2026-12-04 plan): the session guard, the sign-in form, the magic link check, the mail and the reset are core. A module would need new seams in all of them, and a project could have the plugin without the guard.
- Letting a magic link or a provider through, because the mailbox may have its own second factor: anyone with the mailbox would skip the factor.
- A code step for magic link and social sign-in now: it is a separate task that starts with a spike, because both flows end in a browser redirect.
- Trusted devices ("remember this browser"): any client could ask to skip codes for 30 days.
- A mandatory factor for admins: enforcement can lock out the service account.

## Consequences

- Adding a sign-in method, for example passkeys: its sessions are refused for users with the factor, and nothing else needs to change for that to be safe. To let them in, make the method ask for the factor or prove that it is one, then add its exact endpoint path to `SECOND_FACTOR_SESSION_PATHS`, update the list in this ADR and extend the guard tests. Never add a path only to make a 403 go away.
- With the factor on, a user signs in only with a password and a code. Someone who uses only a link or a provider must set a password first, and an app with passwords off cannot use the setting.
- A user whose email is not verified cannot enrol. Projects with public sign-up should set `auth.emailVerification: "required"`.
- A replaced sign-in form must stop when the answer has `twoFactorRedirect: true`.
- Ten wrong codes in a row lock the factor for 15 minutes. Someone who knows the password can cause this again and again; the lock opens by itself.
- Codes depend on time: the server needs a synchronized clock.
- Turning the setting off lets everyone sign in with the password alone. Enrolments stay in the database and count again when it is turned back on.
- Never insert into `sessions` directly: the guard sees only sessions created through better-auth.

## Enforcement

- `src/shared/lib/auth/__tests__/two-factor-session-guard.test.ts`: the list as literals, and refused paths.
- `src/shared/lib/auth/__tests__/two-factor-session-paths.integration.test.ts`, `two-factor-after-insert.integration.test.ts`, `two-factor-service-mode-entry.integration.test.ts`, `two-factor-unlink.integration.test.ts`: the table above on real Postgres, with a project plugin that creates a session on its own path.
- `src/shared/lib/auth/__tests__/two-factor-code-rules.integration.test.ts`, `two-factor-enrolment-rules.integration.test.ts`, `two-factor-user-creation.integration.test.ts`: single use, the lock, no trusted device, enrolment.
- `src/shared/lib/auth/__tests__/two-factor-parallel-codes.integration.test.ts`, `two-factor-enable-race.integration.test.ts`, `two-factor-trusted-device.integration.test.ts`: one attempt at a time, enrolment during the first code, records of an earlier plugin.
- `src/shared/lib/auth/__tests__/two-factor-ended-session-race.integration.test.ts`, `two-factor-disable-attempt.integration.test.ts`, `two-factor-two-users-request.integration.test.ts`, `password-change-event.integration.test.ts`, `password-reset-clean-up-order.integration.test.ts`: sessions ended during a request, one user per request, the event of a refused change, the order after a reset.
- `src/shared/lib/auth/__tests__/two-factor-failed-check.integration.test.ts`: the check after the first code fails, or finds no confirmed row.
- `src/shared/lib/auth/__tests__/two-factor-events.integration.test.ts`: other sessions, events, audit, mail.
- `src/shared/lib/auth/__tests__/two-factor-off.integration.test.ts`, `two-factor-guard-off.integration.test.ts`, `two-factor-own-plugin.integration.test.ts`: nothing changes with the setting off.
- `mutation-gate.json`: `src/shared/lib/auth/` is critical.
- Secret rotation: convention only. It was checked by hand; no test covers it, so check it again when better-auth is upgraded.

## Sources

- Spec: `docs/specs/2026-12-22-two-factor-refresh.md`
- Plan: `docs/plans/2026-12-23-two-factor-sign-in.md`
- ADR-92 (impersonation), ADR-103 (auth settings), ADR-104 (one sign-up gate), ADR-107 (magic link)
