# User suspension and related admin account actions

Status: **implemented** (T1-T9 as listed in the Shipped line below, plus docs and ADR-82 #266; follow-ups #301, #302, #313 for the last-active-admin guard and session revocation). Checked 2026-12-11.

Date: 2026-12-04, against `main` at `59ab9b7b` (GatoJS `0.74.0`, `core` module `0.58.0`). Drafted by an agent for Patryk.
Status: **accepted; the owner took the recommendations of section 11 on 2026-12-04.** Owner decision, same day, after acceptance: user-facing messages are translated in `pl` and `en` from the start (D10, Q14); it overrides the earlier "keep Polish literals" recommendation for this feature only.
Shipped: #228 (T1), #239 (T2), #264 (T3), #260 (T4), #263 (T5), #261 (T6), #265 (T7), #267 (T8 isolation suite), #272 (T8 cookie-cache gate, open at the time of writing), #271 (T9 e2e). ADR-82 drafted with the docs PR (T10).
The plan is [`2026-12-04-user-suspension.md`](../plans/2026-12-04-user-suspension.md).

## 1. Owner brief (Patryk, 2026-12-04)

Asked "are we missing password change and suspending users?". GatoJS has own-password change (account page),
forgot/reset password, invitations, organization roles and member removal, impersonation, and server-side hooks that
protect superadmins on admin endpoints, but no UI or command for suspending users even though the database has the ban
columns, no admin-triggered password reset and no session list or revoke. Baseline direction: the native better-auth ban;
commands `users.ban` and `users.unban` (`access: "global-admin"`, through `runCommand`, audit rows, service-mode
confirmation), `users.send-password-reset`, `users.revoke-sessions`; a status badge and row actions on the users page;
events `users.banned` / `users.unbanned`; setting someone else's password directly is rejected; per-organization suspension
by an organization owner is a separate concept, listed as a non-goal.

## 2. Sources read

- Repository at `59ab9b7b`: `CLAUDE.md`, `AGENTS.md`, `EXTENSION_POINTS.md`, `docs/lessons.md`, ADR-61, ADR-62, ADR-70, ADR-71,
  the jobs spec and plans (format only), `mutation-gate.json`;
  `src/shared/lib/auth/{index,admin-access,admin-guard,impersonation-policy,roles,helpers,org-context,service-mode,events-plugin,org-role-guard-plugin,invite-signup-scope,welcome-set-password,client}.ts`,
  `src/shared/lib/commands/{define-command,run-command}.ts`, `src/shared/lib/events/{core-events,define-events,emit-event}.ts`,
  `src/shared/lib/audit.ts`, `src/shared/lib/mailer.ts`, `src/shared/utils/error-handling.ts`;
  `src/features/users/**`, `src/features/auth/{components/sign-in-form.tsx,i18n}`, `src/features/account/**`,
  `src/features/organizations/{components/organization-members.tsx,services/queries/organization-queries.ts}`,
  `src/features/audit-logs/{module.ts,subscribers.ts,services/organization-audit-subscribers.ts,i18n}`,
  `src/features/api-keys/services/authenticate-api-key.ts`, `src/app/[locale]/(app)/{layout.tsx,users/page.tsx}`,
  `src/app/api/auth/[...all]/route.ts`, `prisma/schema/{auth,api-keys,audit-logs}.prisma`,
  `src/__tests__/server-entrypoints-guard.test.ts`, `e2e/{jobs-admin.spec.ts,helpers.ts}`, `playwright.config.ts`.
- better-auth `1.7.27` source (`package.json` says `^1.7.27`), read from an installed copy under `node_modules/better-auth/dist/`:
  `plugins/admin/{admin,routes}.mjs`, `plugins/organization/call.mjs`, `api/routes/{session,sign-in,password}.mjs`,
  `db/internal-adapter.mjs`, `utils/password.mjs`. Nothing here was run against a live server; claims marked
  "inferred" are proven by the first integration test of plan task T8.
- Prior art, ideas only: two earlier Web Amigos projects (section 3).

## 3. Prior art

- **A Web Amigos app** has its own `User.isActive`, toggled by `toggleUserActiveStatusCommand`
  (`src/services/commands/users/user-commands.ts`); `prisma/schema.prisma` marks the column
  `TODO: remove in future because it's not connected with better-auth`. Ideas kept: refuse self-deactivation in the server
  command (the row menu is only a hint), write an audit row in the same transaction. Idea rejected: a toggle. It is a
  read-modify-write that needed a compare-and-set claim against concurrent toggles; explicit `ban` and `unban` commands
  are idempotent states and need none.
- **Another Web Amigos app** carries `banned`, `banReason`, `banExpires` in `prisma/schema.prisma` only because the admin plugin
  requires them; nothing uses them. Same lesson as the first app: a parallel flag drifts from better-auth, so build on its ban.
- **better-auth admin plugin** (verified in the source above):
  - `POST /admin/ban-user` body `{ userId, banReason?, banExpiresIn? }` (seconds). Requires the `user: ["ban"]` permission
    (`routes.mjs`), refuses `userId` equal to the caller (`YOU_CANNOT_BAN_YOURSELF`), writes `banned: true`, `banReason`
    (`banReason || defaultBanReason || "No reason"`, so an omitted reason becomes the literal English `No reason`),
    `banExpires` (`banExpiresIn` seconds from now, or `null`; `0` also means no expiry), then calls `deleteUserSessions`
    for the user. It does not check the target's role and does not check whether the target is already banned.
  - `POST /admin/unban-user` sets `banned: false`, `banExpires: null`, `banReason: null`. No error when not banned.
  - `POST /admin/revoke-user-sessions` (`session: ["revoke"]`) calls `deleteUserSessions`; `list-user-sessions` exists.
  - Sign-in: the plugin's `databaseHooks.session.create.before` (`admin.mjs`) throws `APIError FORBIDDEN` with
    `code: "BANNED_USER"` and the `bannedUserMessage` option (default English text) when `user.banned`; when
    `banExpires` is in the past (`banExpires < now`) it clears `banned`, `banReason`, `banExpires` and lets the session be
    created. So expiry is lazy: the row keeps `banned: true` until the next session creation, and nothing emits an event.
    The hook runs for every `createSession`, including `/admin/impersonate-user` (`routes.mjs` calls
    `internalAdapter.createSession`), so impersonating a banned user is refused with the same error (inferred; the
    app's own `session-create-hooks.test.ts` shows `createSession` runs the database hooks).
  - `signInEmail` (`api/routes/sign-in.mjs`) verifies the password before `createSession`, so a wrong password gets the
    generic invalid-credentials error and the ban is revealed only to someone who knows the password.
  - Admin endpoints use `adminMiddleware`, which reads the session with `getAuthoritativeSessionFromCtx`
    (bypasses the cookie cache); the organization plugin's `orgSessionMiddleware` uses `sessionMiddleware`, which does
    not (`plugins/organization/call.mjs`, `api/routes/session.mjs`).
  - `emailAndPassword.revokeSessionsOnPasswordReset` exists (`utils/password.mjs`) and is not set in
    `src/shared/lib/auth/index.ts`.

## 4. Goals and non-goals

Goals:

1. A global admin can suspend and restore a user account, with a mandatory reason and an optional preset duration, from
   the users page; the user is signed out at once and cannot sign in until restored or expired.
2. Admin-triggered password reset (a mailed link) and "sign out everywhere", as commands.
3. Every action goes through one service-mode-confirmed, hookable, event-emitting command that writes an `info` log line with ids only and, when the optional `audit-logs` module is installed, an audit row (via its subscribers; without that module there is no audit row, by design, Q16); the better-auth admin
   endpoints for these actions stop being a second, unaudited door.
4. No new columns, no migration, no parallel flag.

Non-goals (v1):

- **Per-organization suspension** by an organization owner (section 12 stub).
- Setting another user's password (rejected, section 7.4), custom expiry dates, a session list UI, bulk actions,
  suspension of organizations, an expiry job, revoking a banned user's API keys, self-service "sign out other devices".

## 5. What exists today (facts)

- `User` has `banned Boolean? @default(false)`, `banReason`, `banExpires` (`prisma/schema/auth.prisma`). Nothing in `src/`
  reads them except tests that stub `banned: false` (`src/shared/lib/auth/__tests__/session-create-hooks.test.ts`).
- `ADMIN_TARGET_PATHS` already lists `/admin/ban-user`, `/admin/unban-user`, `/admin/set-user-password`,
  `/admin/revoke-user-sessions`, `/admin/list-user-sessions`; the `before` hook (`src/shared/lib/auth/index.ts`,
  `admin-access.ts`, `admin-guard.ts`) forbids a non-superadmin actor from targeting a superadmin
  ("Konto serwisowe może zmieniać tylko superadmin") and from granting `superadmin`, and forbids an unknown target.
  The `admin` role has `ban`, `set-password` and session `list/revoke/delete` (`createAdminRoles`). `src/app/api/auth/[...all]/route.ts`
  mounts all of it, so **today any admin can already call these endpoints from the browser** (`authClient.admin.banUser`,
  `authClient.admin.setUserPassword`), with no audit row, no event and no service-mode confirmation.
- Users page: `getUserAccountsQuery` (`src/features/users/services/queries/user-account-queries.ts`) lists every user of
  every organization (`User` has no `organizationId`, the tenant guard does not apply) for a global admin only, selecting
  `id, name, email, role, emailVerified, createdAt`. Impersonation is a client call to `authClient.admin.impersonateUser`,
  not a command. In multi-org mode an organization owner or admin sees `OrganizationMembers`, the members of the active
  organization, with `{ id, name, email }` per user (`organization-queries.ts`).
- `users.invite` is the one command of the module: `defineCommand` with `access: "global-admin"`, `events:
  ["users.invited", "organizations.member-added"]`, exported as `inviteUserCommand(input, confirmation?)` returning `runCommand(...)`
  (`invite-user-command.ts`, ADR-62). Its audit row comes from the `audit-logs` subscriber `audit-logs.member-invited`
  on `users.invited` (`organization-audit-subscribers.ts`), not from a `trackAudit` call in the command. Events are core
  events in `src/shared/lib/events/core-events.ts`, origin `eventOrigin(context)` = the admin's active organization.
- `runCommand` for `global-admin`: `getAdminUserOrNull()` (reads the session **with** the 5-minute cookie cache,
  `helpers.ts`; `index.ts` sets `session.cookieCache.maxAge: 300`), then `getOrgContext()` (reads **without** the cache,
  `org-context.ts`), then `assertServiceModeConfirmed`. A global admin with no organization membership fails with
  `NoOrganizationError`; a superadmin outside any membership is in service mode and needs the confirmation.
- `src/app/[locale]/(app)/layout.tsx` calls `getOrgContext()` for every page, so a revoked session stops rendering app pages
  on the next navigation even with a valid cookie cache.
- The sign-in form shows `t("error-sign-in")` ("Could not sign in") for any error (`sign-in-form.tsx`); it does not read
  `error.code`. `authClient` has `adminClient()` (`client.ts`).
- API keys are organization-owned and authenticate by hash only (`authenticate-api-key.ts`); `ApiKey.createdById` is
  informational. Job envelopes carry `actorUserId` for attribution (`src/shared/lib/jobs/envelope.ts`); handlers do not
  re-check the actor.
- `changePasswordCommand` calls `auth.api.changePassword` with `revokeOtherSessions: false`; `createWelcomeSetPasswordUrl`
  (`welcome-set-password.ts`) already builds a reset token and URL for an invited user; `sendPasswordResetEmail` returns
  `{ error }` on failure (`mailer.ts`).
- `src/features/users/services/` and `src/shared/lib/auth/` are in `mutation-gate.json` `critical`.

## 6. Decisions

Numbered; the open ones refer to section 11. Result messages are keys of the `users` i18n namespace, translated on the server in the request locale (D10); the keys and their `pl` and `en` texts are in the table of section 6.4, and this section names the keys.

### 6.1 Data model

**D1.** No new columns, no migration. Suspension is `User.banned` + `banReason` + `banExpires`, the plugin's native columns, so its
enforcement at session creation (section 3) keeps working untouched. The **write path** is ours (Q17): one `prisma.$transaction` per
command with a compare-and-set on the user row (D3b), not `auth.api.banUser` / `unbanUser` / `revokeUserSessions`.

**D2.** Effective status is computed, never read from `banned` alone: `isSuspended(user, now) = banned === true &&
(banExpires === null || banExpires >= now)`. `>=` matches the plugin, which treats a ban as expired only when
`banExpires < now`. A row with `banned: true` and a past `banExpires` is "active" everywhere (list, badge, commands),
although the column is only cleaned at the user's next sign-in.

### 6.2 Commands (module `users`, all `access: "global-admin"`, keys added to `module.ts` `commands`)

Each is a module-level `defineCommand` constant plus one exported `(input: unknown, confirmation?: unknown)` function in
its own `"use server"` file under `src/features/users/services/commands/`, returning `runCommand(...)`, like
`inviteUserCommand`. Schemas live in `contracts/user-suspension.schemas.ts`.

| Key | Input | Result data | Events |
| --- | --- | --- | --- |
| `users.ban` | `{ userId, reason (1..500, trimmed), duration: "1d" \| "7d" \| "30d" \| "indefinite" = "indefinite" }` | `{ userId, banExpires: string \| null }` (ISO) | `users.banned` |
| `users.unban` | `{ userId }` | `{ userId }` | `users.unbanned` |
| `users.send-password-reset` | `{ userId }` | `{ userId }` plus `warning?: "mail-failed"` | `users.password-reset-sent` |
| `users.revoke-sessions` | `{ userId }` | `{ userId }` | `users.sessions-revoked` |

`failureMessage`: `error-ban-failed` / `error-unban-failed` / `error-send-reset-failed` / `error-revoke-failed`; `deniedMessage`: `error-denied`. Invalid input uses the first schema issue message, which is itself a key (`error-reason-required`, `error-reason-too-long`; else `error-invalid-input`). All are keys of the `users` namespace (texts: section 6.4).
Expiry is a preset, converted to `banExpiresIn` seconds in the command (86 400, 604 800, 2 592 000); `indefinite` omits the key.

**D3. Shared refusals** (a pure `accountActionRefusal`, section 7.2, run first in `run`, in this order, each a failure
result with no better-auth call, no event):

1. the session is an impersonation session (`getImpersonatedByUserId()` non-null): `error-impersonating`. Reason: during impersonation `getOrgContext()` is the impersonated user,
   so the audit actor would be wrong;
2. `context.userRole` is not `admin` or `superadmin`: `error-denied`. Reason: the `global-admin` guard reads the
   cookie-cached role (section 5), `context` is authoritative, so a just-demoted admin is stopped here;
3. target not found: `error-user-not-found`;
4. self: `error-self`;
5. a non-superadmin actor and a superadmin target: `error-superadmin-target` (the hook's refusal, translated for the commands).

Command-specific: `users.ban` of an effectively suspended target: `error-already-suspended`; `users.unban` of a target that
is not effectively suspended: `error-not-suspended` (D2 applies: an expired ban counts as not suspended).
`users.send-password-reset` is allowed for a suspended target (the public forgot-password form already works for one,
and the user still cannot sign in).

**D4. Last admin.** No rule and no code. Ban and revoke refuse self (D3.4) and the actor is by construction an effective,
non-suspended admin (it holds a live authoritative session), so at least one admin always remains. The one gap is two
admins banning each other at the same instant; documented, with the recovery `UPDATE users SET banned = false` (or
`auth.api.unbanUser` from a script), not guarded.

**D5. Who may suspend whom.**

| Actor \ target | user | admin | superadmin |
| --- | --- | --- | --- |
| admin | yes | yes (Q11) | no (hook text above) |
| superadmin | yes | yes | yes, not self |
| self, any role | no | no | no |
| org owner / org admin / member | no: `error-denied`, no data | | |

**D3b. Atomic, attributable write (replaces calling `banUser`).** Verified in better-auth 1.7.27 (`plugins/admin/routes.mjs`,
`db/internal-adapter.mjs`): `banUser` does `updateUser` then `deleteUserSessions` as two separate adapter calls, with no transaction
and no check of the current state, so (a) a failure between them leaves a persisted ban with live sessions, and (b) a reread-and-retry
recovery cannot tell whose write persisted, so with two admins it could emit an event, an audit row and a session purge for an action
the caller did not perform, or after another admin's unban. The commands therefore write through Prisma, with these rules:

- `users.ban`: in one `prisma.$transaction`, `tx.user.updateMany({ where: { id, OR: [{ banned: false }, { banned: null }, { banExpires: { lt: now } }] }, data: { banned: true, banReason: reason, banExpires } })`
  (for a non-superadmin actor the `where` also excludes `role` containing `superadmin`), and only when `count === 1`
  `tx.session.deleteMany({ where: { userId } })`. `banExpires` is `now + seconds` (the plugin's `getDate(banExpiresIn, "sec")`), `null` for `indefinite`.
  The reason is always supplied (required), so the plugin default `"No reason"` never applies.
- `users.unban`: `tx.user.updateMany({ where: { id, banned: true, OR: [{ banExpires: null }, { banExpires: { gte: now } }] }, data: { banned: false, banReason: null, banExpires: null } })`,
  sessions untouched.
- `users.revoke-sessions`: `prisma.session.deleteMany({ where: { userId } })` (idempotent, no compare-and-set; the event says this call ran).
- **Rule A (attribution):** `count === 1` means this call applied the change; only then are the event and the `info` log line emitted, after the
  transaction committed. `count === 0` re-reads once only to pick the message: superadmin now (a role change raced) → `error-superadmin-target`; else `ban` → `error-already-suspended`, `unban` → `error-not-suspended`; no event, no log line.
- **Rule B (no mixed state):** the session purge is in the transaction, so a failure rolls the ban back and the result is the plain failure `error-ban-failed` with no event. There is no partial state and no retry path.
- **Rule C (no stale revoke):** an unban that commits first makes the ban's compare-and-set find `count === 0` (it re-applies only if the
  caller sends a new request), so no session created after an unban is deleted by a ban that lost the race. Events of concurrent commands
  have no ordering guarantee between each other; consumers read current state, not the event order.
- Known tiny race, accepted: a sign-in that read the user before the ban committed can still create a session right after the purge; the
  admin's remedy is `users.revoke-sessions`. The plugin's own `banUser` has the same window.
- **What is given up by not calling the plugin:** its `user: ["ban"]` / `session: ["revoke"]` permission check (replaced by the
  `global-admin` guard plus `isGlobalAdmin(context.userRole)`, D3.2), its self-ban and superadmin `before` hook rules (replaced by
  `accountActionRefusal`, D3.4/D3.5), `databaseHooks.user.update` and `session.delete` hooks of **projects' own plugins** (the core app
  registers none: `index.ts` has only `user.create` and `session.create`; a project plugin that listens to them would no longer see
  suspensions, covered by the events), and `refreshUserSessions` / secondary-storage session deletion (the core app has no
  `secondaryStorage`; a project that configures one must not use these commands, so each command fails closed with its own failure key (`error-ban-failed` for `users.ban`) and an `error` log when `auth.options.secondaryStorage` is set). `User` and `Session` have no
  `organizationId`, so the tenant-scope guard does not apply to these writes (AGENTS.md), and the commands take no organization from input.

**D3c. Log line.** Every successful command writes `logger.info("[USERS] account action", { action, actorUserId, userId })`
(ids only, no reason, no email), so installations without `audit-logs` still have an operational trace.

**D6. Idempotence and races.** Closed by D3b rules A to C, not by convention: two admins banning the same user, one succeeds (`count === 1`, one
event) and the other gets `error-already-suspended`; a ban racing an unban resolves to whichever commits first, and the loser is refused
without side effects. Re-banning to change the reason or duration is done by `users.unban` then `users.ban`.

**D7. Direct endpoints (Q13).** No command calls the plugin's endpoints any more (D3b), so no `AsyncLocalStorage` scope is needed. The
existing `before` hook (`admin-access.ts`) rejects `/admin/ban-user`, `/admin/unban-user`, `/admin/revoke-user-sessions` and
`/admin/set-user-password` unconditionally, for every role including superadmin (the API-only text "Ta akcja jest dostępna tylko w panelu użytkowników" [only available on the users page], see D10), through a new `CLOSED_ADMIN_PATHS` list checked before the superadmin early return. `set-user-password`
thus has no caller at all (section 7.4). `/admin/revoke-user-session` (one session), `/admin/list-user-sessions`, `set-role`, `remove-user`,
`update-user` are untouched.

**D8. Password reset (Q7).** `users.send-password-reset` does not use `auth.api.requestPasswordReset`: that endpoint
mails through `runInBackgroundOrAwait`, so the command could not report a failed mail. It mirrors `users.invite`: a new
`createPasswordResetUrl(userId)` next to `createWelcomeSetPasswordUrl` (same verification-value mechanics and
`resetPasswordTokenExpiresIn`, `callbackURL` `/reset-password`), `sendPasswordResetEmail`, and `warning: "mail-failed"` when
the delivery returned an error. The mail text is the existing one; the recipient address never appears in the result,
event or audit row.

### 6.3 What a suspended user experiences

- **Sign-in.** better-auth answers `FORBIDDEN` with `code: "BANNED_USER"` after a correct password. The admin plugin gets
  `bannedUserMessage` set to a neutral Polish sentence (API clients only, see D10), and the sign-in form maps `error.code === "BANNED_USER"`
  to `auth.error-suspended` (pl "Twoje konto jest zawieszone. Skontaktuj się z administratorem.", en "Your account is
  suspended. Contact an administrator."). No reason and no date are shown (Q4). A wrong password still gives `error-sign-in`.
- **Existing sessions.** The ban command deletes every session row of the user in the same transaction, including impersonation sessions others hold for
  them. Server pages and commands that call `getOrgContext()` (the whole `(app)` layout) fail at once and redirect to
  sign-in. **Inferred window:** a stale session-data cookie stays valid to `getSession` with the cache for up to 5 minutes;
  `/admin/*` endpoints are immune (`adminMiddleware` is authoritative) but `/organization/*` endpoints use the cached
  `sessionMiddleware`, so a suspended owner could call, for up to 5 minutes, direct organization endpoints (invite, change
  role, remove member). D9 closes it.
- **Impersonation.** A suspended target cannot be impersonated (session-create hook, above). The "Sign in as" button is hidden
  for suspended rows; an impersonation session already open on the user ends when the ban deletes it.
- **API keys.** Unchanged and still valid: they are organization credentials identified by hash and carry no user check
  (`authenticate-api-key.ts`). Documented, not changed (Q8).
- **Invitations.** A suspended user cannot accept one (it needs a session). `users.invite` still refuses an existing email.
- **Password reset.** Requesting and using a reset link still works for a suspended user; sign-in stays refused.
- **Jobs.** A job enqueued earlier keeps its `actorUserId` and runs; the handlers use the organization, not the actor's
  status. No change.
- **Expiry.** The ban lapses when `banExpires` passes (D2); the row is cleaned at the user's next sign-in; no event, no audit
  row for the lapse (Q3).

**D9. Cookie-cache gate (Q12).** Verified in the better-auth source which endpoints read the cached session: `sessionMiddleware`
(cache) serves `/get-session`, `/update-user`, `/list-accounts` and every `/organization/*` endpoint; `sensitiveSessionMiddleware`
(authoritative) serves `/change-password`, `/change-email`, `/delete-user`, `/revoke-session(s)`, `/revoke-other-sessions`,
`/link-social`; `/admin/*` is authoritative (`adminMiddleware`); `/list-sessions` and `/unlink-account` use
`freshSessionMiddleware`. In this app the server side is authoritative where it matters: `getOrgContext()` passes
`disableCookieCache: true` and the whole `(app)` layout calls it; `getCurrentUser`, `requireUser`, `getAdminUserOrNull`,
`changePasswordCommand` and the account-name command read with the cache (`helpers.ts`). The gate therefore covers the HTTP
paths that mutate or expose data through the cache: for `/organization/*`, `/update-user` and `/list-accounts` with `ctx.request`
set, the `before` hook reads `getAuthoritativeSessionFromCtx(ctx)` and throws `UNAUTHORIZED` when it is `null` (it must throw:
the later `sessionMiddleware` would re-read the cache). `/get-session` is **accepted**: it returns the stale user snapshot and
grants no authority, and the page and command guards are authoritative; the 5-minute window for it is documented in the lesson.
Server-side calls without `ctx.request` (the account-name command) are not gated: a suspended user could rename themselves within
the window, which is harmless. Cost: one session read per gated call. Task T8 starts with integration tests on all four paths that
observe which ones accept a revoked cached session; the gate is built only for the observed ones.

### 6.4 Messages and locale

**D10. Every user-facing string of this feature is translated in `pl` and `en` from the start** (owner decision, 2026-12-04; for this feature only, it overrides the repository convention of Polish literals in command results).

- **Amended 2026-12-07 (ADR-88): `translateResult` and `translateUsersResult` were replaced by codes resolved in `runCommand`; `translateResult` stays only as an optional override. The text below describes the original design.**
- **Mechanism: the module translates the command result on the server, in the request locale (Q14 option B).** Verified in the code: `OperationResult` is `{ success, data?, error? }` with no code field, and the UI shows `result.error` as it is (`invite-user-dialog.tsx`: `toast.error(result.error ?? t("toast-invite-error"))`); `defineCommand` takes `failureMessage`, `deniedMessage` and `invalidInputMessage` as static strings (the last a synchronous function), and `runCommand` / `handleCommandError` return them unchanged (`run-command.ts`, `error-handling.ts`), so none of them can call `getTranslations`; `src/i18n/request.ts` loads each module's `i18n/{pl,en}.json` under the module key as the namespace, so `getTranslations("users")` resolves the keys below with no registration. Therefore every message the feature produces (`failureMessage`, `deniedMessage`, the Zod issue messages, the strings `run` returns) is a **key** of the `users` namespace (type `UsersMessageKey` in `contracts/user-suspension.messages.ts`), and each command definition passes `translateUsersResult` as its `translateResult` option (a new optional field of `defineCommand`; `runCommand` applies it once to the final result on every path), so the exported functions stay `return runCommand(command, input, confirmation)`, the only shape the architecture tests accept. `translateUsersResult` (`services/commands/translate-users-result.ts`, a plain module, not `"use server"`) calls `getTranslations("users")` and replaces `error` with `t(error)` when it is a known key; any other text passes through unchanged (the core's service-mode confirmation message and a `before` hook's own `DomainError` text are not ours). If `getTranslations` rejects, the result is returned untouched and an `error` line is logged.
- **Why not option A (a stable code and a UI translation):** it needs a `code` field on `OperationResult` and in `handleCommandError`, which are core files (a module does not edit them, so a GatoJS core change first), and every call site of every command would map codes. B is one module-local helper, keeps `result.error` a displayable string for existing callers, and stays compatible with a later core `code` field.
- **How the locale reaches the action.** `src/proxy.ts` is the next-intl middleware (its matcher covers every path except `api`, `_next` and files), `getRequestConfig` reads `requestLocale`, and the core already calls `getLocale()` inside code that server actions run (`org-context.ts`, `helpers.ts`, `require-module-access.ts`). **Not verified at runtime:** that `getTranslations` inside a server action returns the locale of the page that submitted it; no existing server action or command calls it (its only callers today are pages and one server component). T2's integration test and the `/en/users` end-to-end case of T9 prove it first; fallback if it fails: the client sends its `useLocale()` value and the command calls `getTranslations({ locale, namespace: "users" })` after validating the value against `locales`.
- **Forms and UI use the same keys.** The Zod messages of `banUserSchema` are keys and the suspend dialog renders `t(issue.message)` inline, so the dialog and the command show the same text. Badges, tooltips, dialogs, menu labels and toasts are `users` keys (section 8); the sign-in error is `auth.error-suspended` (6.3); audit labels are `audit-logs` keys (7.3).
- **API-only texts are an explicit exception, for the owner to confirm:** the closed-endpoint refusal (D7), `bannedUserMessage` (6.3), the existing superadmin hook text and the cookie-gate `UNAUTHORIZED` message of D9 are better-auth API responses to direct callers. This app's UI never renders them (the sign-in form maps `error.code`), and `/api/auth/*` is outside the next-intl middleware, so there is no request locale there (inferred from the matcher, not run). They stay Polish, like their sibling hook messages. If the owner wants them translated, they become English text plus a stable `code`.
- Log lines (`logger.*`) stay English and are not user-facing. Event payloads carry no message text.

**Messages of the commands** (namespace `users`; test expectations are these literals, in both locales):

| Key | pl | en |
| --- | --- | --- |
| `error-ban-failed` | Nie udało się zawiesić konta | Could not suspend the account |
| `error-unban-failed` | Nie udało się odwiesić konta | Could not restore the account |
| `error-send-reset-failed` | Nie udało się wysłać linku do resetu hasła | Could not send the password reset link |
| `error-revoke-failed` | Nie udało się unieważnić sesji | Could not revoke the sessions |
| `error-denied` | Brak uprawnień | You do not have permission |
| `error-invalid-input` | Nieprawidłowe dane | Invalid data |
| `error-reason-required` | Podaj powód zawieszenia | Enter a reason for the suspension |
| `error-reason-too-long` | Powód może mieć najwyżej 500 znaków | The reason can have at most 500 characters |
| `error-impersonating` | Zakończ podszywanie się, aby zarządzać kontami | End impersonation to manage accounts |
| `error-user-not-found` | Nie znaleziono użytkownika | User not found |
| `error-self` | Nie możesz wykonać tej akcji na własnym koncie | You cannot do this to your own account |
| `error-superadmin-target` | Konto serwisowe może zmieniać tylko superadmin | Only a superadmin can change a service account |
| `error-already-suspended` | Konto jest już zawieszone | The account is already suspended |
| `error-not-suspended` | Konto nie jest zawieszone | The account is not suspended |

## 7. Contracts and pure seams

### 7.1 Events (core, `src/shared/lib/events/core-events.ts`, plus `extension-points.json` rows, stability `stable`)

Each event is declared by the task that emits it (`users.banned`, `users.unbanned` in T2; `users.password-reset-sent`, `users.sessions-revoked` in T5), because the architecture test requires every declared core event to be emitted.

| Event | Payload | Notes |
| --- | --- | --- |
| `users.banned` | `{ userId: string, reason: string, expiresAt: string \| null }` | origin: the admin's active organization |
| `users.unbanned` | `{ userId: string }` | not emitted when a ban lapses |
| `users.password-reset-sent` | `{ userId: string }` | not emitted when the mail failed |
| `users.sessions-revoked` | `{ userId: string }` | |

No email, name or IP in any payload. `reason` is admin-written free text (Q15).

### 7.2 Pure helpers

`src/shared/lib/auth/account-status.ts`: `isSuspended(user: { banned: boolean | null; banExpires: Date | null }, now: Date): boolean`.
`src/shared/lib/auth/account-action-policy.ts`: `accountActionRefusal(input: { actorId; actorRole: UserRole; targetId; targetRole: UserRole }): "self" | "superadmin-target" | null`
(same style as `canImpersonate`).

### 7.3 Audit (module `audit-logs`, optional)

Subscribers in `organization-audit-subscribers.ts` (ids `audit-logs.user-suspended`, `.user-unsuspended`,
`.user-sessions-revoked`, `.user-password-reset-sent`) call `trackAudit` with `entityType: "user"`, `entityId` the target id,
and the standard origin. Actions in `module.ts` `auditActions`: `user.suspended` (`newData: { reason, expiresAt }`),
`user.unsuspended`, `user.sessions_revoked`, `user.password_reset_sent`; labels `action-user-suspended` etc. in
`i18n/{pl,en}.json` ("User suspended" / "Konto zawieszone", "User restored" / "Konto odwieszone", "Sessions revoked" /
"Sesje unieważnione", "Password reset link sent" / "Wysłano link do resetu hasła"). The row lands in the **admin's active
organization**, like every event origin; the users module does not depend on `audit-logs` and its tests do not assume it.

### 7.4 Setting another user's password

Rejected: it makes the admin a holder of a credential, bypasses the user's mail ownership and leaves no record that the
password is unknown to others. Today the `admin` role has `set-password` and the endpoint is reachable (section 5). D7
closes it for all callers; the admin's tool is `users.send-password-reset`. No change to the role matrix is needed.

## 8. UI

- The ban fields are governed by a current role check: `getUserAccountsQuery` calls `getOrgContext()` (authoritative) first and
  `notFound()` unless `context.userRole` is admin or superadmin, so a just-demoted admin never receives reasons.
- `UserAccountListItem` gains `banned: boolean | null`, `banReason: string | null`, `banExpires: Date | null`; the query selects
  them; the column cell calls `isSuspended` with the request time. `getOrganizationMembersQuery` selects `banned` and
  `banExpires` and returns only `suspended: boolean` per member (never the reason or the date).
- **Users page** (global admins): column `col-status` (sortable) with a badge `Active` / `Suspended`; a suspended row's badge
  carries a tooltip with "Suspended until {date}" or "Suspended until restored" and "Reason: {reason}", dates through
  `formatDateTime` in the organization timezone like the "Created" column; a status filter (`All` / `Suspended`) above the
  table, client-side. The existing icon buttons move into a per-row dropdown menu next to the impersonation button:
  `action-suspend` or `action-unsuspend`, `action-send-reset`, `action-revoke-sessions`; the `users.table.row-actions` and
  `users.table.columns` slots keep working unchanged.
- **Dialogs.** Suspend: a `Dialog` with a required `Textarea` (label, character counter, `aria-describedby` help) and a
  `Select` of durations; unsuspend, revoke and send-reset: an `AlertDialog` confirm. Every submit calls the command through
  `useServiceModeAction().run(command, input)` and renders its `dialog`; a `null` result (cancelled) does nothing; the
  returned `error` (already translated by the command, D10) goes to a toast, success refreshes the router (as `invite-user-dialog.tsx`). The suspend dialog states
  that the suspension applies in every organization.
- **Organization members** (owners and admins in multi-org): a `Suspended` badge with the tooltip "This account is suspended by
  an administrator", no actions, no reason, no date (Q5).
- **Accessibility.** The badge has text, never colour alone; the menu trigger has an `aria-label`; dialogs trap and restore
  focus (the shared components do); tooltips open on tap (`use-tap-to-open-tooltip`); errors are announced by the toast and
  inline for the reason field.
- **i18n keys** (`users` namespace unless noted; pl / en): `col-status` Status / Status; `status-active` Aktywne / Active;
  `status-suspended` Zawieszone / Suspended; `status-suspended-until` "Zawieszone do {date}" / "Suspended until {date}";
  `status-suspended-indefinitely` "Zawieszone do odwołania" / "Suspended until restored"; `status-reason` "Powód: {reason}" /
  "Reason: {reason}"; `filter-status-all` Wszystkie / All; `filter-status-suspended` Zawieszone / Suspended; `action-menu`
  "Akcje konta" / "Account actions"; `action-suspend` "Zawieś konto" / "Suspend account"; `action-unsuspend` "Przywróć dostęp" /
  "Restore access"; `action-send-reset` "Wyślij link do resetu hasła" / "Send password reset link"; `action-revoke-sessions`
  "Wyloguj ze wszystkich urządzeń" / "Sign out everywhere"; `dialog-suspend-title` "Zawieś konto: {name}" / "Suspend {name}";
  `dialog-suspend-description` "Konto zostanie zawieszone we wszystkich organizacjach. Użytkownik zostanie wylogowany i nie
  zaloguje się, dopóki dostęp nie zostanie przywrócony." / "The account is suspended in every organization. The user is
  signed out and cannot sign in until access is restored."; `suspend-reason-label` Powód / Reason; `suspend-reason-help` "Widoczny
  tylko dla administratorów." / "Visible to administrators only."; `suspend-duration-label` "Czas trwania" / "Duration";
  `duration-1d` "24 godziny" / "24 hours"; `duration-7d` "7 dni" / "7 days"; `duration-30d` "30 dni" / "30 days";
  `duration-indefinite` "Do odwołania" / "Until restored"; `suspend-submit` "Zawieś konto" / "Suspend account";
  `confirm-unsuspend` "Przywrócić dostęp użytkownikowi {name}?" / "Restore access for {name}?"; `confirm-revoke`
  "Wylogować {name} ze wszystkich urządzeń?" / "Sign {name} out everywhere?"; `confirm-send-reset` "Wysłać {name} link do resetu
  hasła?" / "Send {name} a password reset link?"; the buttons "Cancel" reuse `common.cancel`; `confirm-action` Potwierdź / Confirm; `toast-suspended` "Konto zostało zawieszone" / "The account was suspended"; `toast-unsuspended` "Dostęp został przywrócony" / "Access was restored"; `toast-reset-sent` "Link do resetu hasła został wysłany" / "The password reset link was sent"; `toast-reset-mail-failed` "Link został utworzony, ale nie udało się wysłać e-maila" / "The link was created, but the email could not be sent"; `toast-sessions-revoked` "Użytkownik został wylogowany ze wszystkich urządzeń" / "The user was signed out everywhere"; `toast-action-error` "Nie udało się wykonać akcji" / "The action failed" (shown only when a result carries no text); the fourteen `error-*` keys of section 6.4 (command results and the reason field's inline validation);
  `auth.error-suspended` (above); `organizations.member-suspended` Zawieszony / Suspended, `organizations.member-suspended-hint`
  "To konto zostało zawieszone przez administratora" / "This account is suspended by an administrator".

## 9. Multi-organization behavior

A suspension is global: the user is refused everywhere and every membership stays as it is. Global admins see all users and the
full status (reason and date). Owners and admins of an organization see only a badge on their own members (D5, section 8).
Members and owners cannot call any of the commands (`run-command.ts` denies, `getAdminUserOrNull` logs a `warn` with the
user id). In single-organization mode the global admins are the organization's admins, so the full UI applies.

## 10. Extension points, security review, testing, rollout

**Extension points** (`src/features/users/extension-points.json`): commands `users.ban`, `users.unban`,
`users.send-password-reset`, `users.revoke-sessions` (a project can veto one with a `before` hook, ADR-62, for example
"never suspend the billing contact"); the four events; the existing `users.table.columns` and `users.table.row-actions`
slots; component handle unchanged. `EXTENSION_POINTS.md` is generated.

**Security review points:** (1) the direct admin endpoints (D7) and the write path that bypasses the plugin API (D3b, Q17); (2) cookie-cache windows for `/organization/*`, `/update-user`, `/list-accounts` (D9, `/get-session` accepted) and for
the role read of `getAdminUserOrNull` (D3.2, also governing the ban fields of the users query, section 8); (3) impersonation actor attribution (D3.1); (4) a banned user's API keys (Q8);
(5) an audit row in the actor's organization carrying the reason, visible to that organization's owners (Q15); (6) enumeration:
the ban is revealed only after a correct password; (7) the self-ban race (D4); (8) no tenant guard applies to `User`, so
isolation comes from the guard order, not from a filter; the commands never take an organization from the input.

**Tests** (details in the plan): unit for the helpers, schemas and commands (I/O mocked only); integration on real
Postgres with two organizations (a member, an owner, an admin and a superadmin each calling every command; the queries
leak no reason to an owner; audit row only in the actor's organization; impersonation; an API key still authenticates;
cookie-cache window); e2e on the `core-auth` project (suspend, refused sign-in text, restore) with audit assertions guarded
by `existsSync("src/features/audit-logs")`. Tests under `src/features/users` must not assume `audit-logs`, `jobs` or any
optional module. Message tests assert the `pl` and `en` literals of section 6.4 under both request locales, never a value computed from production code (D10). Strict mode: `src/features/users/services/` and `src/shared/lib/auth/` are critical files, so every
surviving mutant there is killed or proposed to a human for `mutation-gate.json`.

**Rollout:** no migration. Existing `banned` rows (none are written today) become visible. Release note: "Admins can
suspend and restore accounts, send password resets and sign users out; direct better-auth admin endpoints for these actions
are now refused outside the users page". `core` minor bump, `audit-logs` minor bump (plan, Versions).

**Docs and ADRs.** ADR numbers 77 and 79 are reserved by the MCP and dev-console specs and 78, 80, 81 are taken, so the next free
number is **ADR-82** (take the next free one at merge): "Account suspension uses the native better-auth ban, and admin account
actions are audited commands" (D1, D2, D3, D7, D8, D9, D10). Amend ADR-62 (second list of `global-admin` commands) and ADR-61 (new
core events). One lesson: "A ban deletes the sessions, but the 5-minute cookie cache keeps `getSession` answering; only
authoritative reads (`getOrgContext`, `/admin/*`) stop at once". Docs-site pages (gatojs-docs, per the milestone PR flow): the
`users` module page (suspension, password reset, sessions), the commands and events reference, the auth and roles concept
(who may suspend whom), the multi-org page (a ban is global).

## 11. Open questions (answered as recommendations)

1. **Reason required or optional?** A: required 1..500. B: optional. Recommend **A**: with B better-auth stores the literal
   `No reason`, and the audit row needs a reason.
2. **Expiry in v1?** A: none. B: presets (24 h, 7 d, 30 d, until restored). C: free date. Recommend **B**: cheap with the native
   `banExpiresIn`, no date-picker or timezone work.
3. **Unban by expiry only or explicit too?** Recommend **both**; a lapse is lazy and silent (no event, no audit). A follow-up
   `users.expire-bans` schedule on the jobs module could emit `users.unbanned` for lapsed rows.
4. **Show the reason to the banned user?** A: reason and date on the sign-in error. B: generic text. Recommend **B**: the reason
   is internal, the error is reached after only a password check, and the client gets only a code.
5. **Owner visibility?** A: nothing. B: badge, no reason, no date. C: full. Recommend **B**.
6. **`users.revoke-sessions` in v1?** Recommend **yes**: same plumbing, and it is the response to a stolen session without
   suspending. A session list UI stays out.
7. **Admin reset link or direct set?** Recommend the **link** (D8) and closing `/admin/set-user-password` (D7); the alternative,
   keeping the endpoint, leaves admins able to set passwords with no audit.
8. **A banned user's API keys?** A: leave. B: revoke keys with `createdById` equal to the user on ban. Recommend **A** in v1
   (keys are organization credentials, `users` must not import `api-keys`), with a follow-up: an opt-in subscriber of
   `users.banned` inside `api-keys`.
9. **Self-service "sign out other devices" on the account page?** Recommend a **separate small follow-up** (an option on the
   change-password form using `authClient.revokeOtherSessions`; `changePasswordCommand` passes `revokeOtherSessions: false` today).
   Related, also out of scope: `emailAndPassword.revokeSessionsOnPasswordReset: true` would sign a user out everywhere after
   any reset; recommend deciding it separately.
10. **Per-organization suspension?** Later (section 12).
11. **May an admin suspend another admin?** A: yes (consistent with `set-role` and `remove-user`, reversible, D4 holds).
    B: only a superadmin. Recommend **A**.
12. **Close the cookie-cache window?** Recommend **yes** for `/organization/*`, `/update-user`, `/list-accounts` (D9), each proven first by a
    failing test; `/get-session` accepted.
13. **Close the direct `/admin/*` endpoints for these four actions?** Recommend **yes** (D7); otherwise commands are optional
    decoration.
14. **Command result language.** **Owner decision, 2026-12-04, replacing the earlier recommendation to keep Polish literals like `users.invite`:** user-facing messages of this feature are translated from the start, at least in `pl` and `en`. A: the command returns a stable code and the UI translates it (needs a `code` field on `OperationResult`, a core change). B: the module translates on the server with `getTranslations` in the request locale (D10). Decided: **B**, for this feature only; changing the other commands is a repository-wide change tracked separately (ClickUp 86bd8mrdy) and is not part of this work. Not verified at runtime: that a server action sees the locale of the page that called it (proved by T2 and T9, fallback in D10).
15. **Reason in the audit row in multi-org?** The row lands in the actor's organization, visible to its owners. A: keep the
    reason. B: omit it when `MULTI_ORG=true`. C: file the row nowhere but the users page. Recommend **A**, because the audit
    row's purpose is the reason, and revisit if a deployment hosts unrelated tenants with a shared admin.
16. **Audit without the `audit-logs` module?** A: audit is conditional on the module plus an `info` log line with ids (D3c). B: a core
    audit writer. C: the users module depends on `audit-logs`. Recommend **A**: it keeps the module-independence rule and the event is
    the extension point.
17. **Write path off the better-auth plugin API?** A: keep `auth.api.banUser` / `unbanUser` / `revokeUserSessions` (native, keeps project
    plugin hooks and secondary storage working, but two non-atomic calls and a reread that cannot attribute a concurrent write, so the audit can
    describe an action the caller did not perform). B: write `banned`, `banReason`, `banExpires` and the session purge through one Prisma
    transaction with a compare-and-set (D3b); the native columns and the plugin's sign-in enforcement stay. Recommend **B**: correctness of
    attribution and atomicity outweigh the cost, which is that project plugins' user-update and session-delete hooks and secondary storage are
    not triggered (documented, fail closed on secondary storage).

## 12. Later: per-organization suspension (spec stub, not planned)

better-auth has no per-organization ban. A separate spec would add an `organization_member_status` concept (for example a
`Member.suspendedAt`, `suspendedReason`, `suspendedById`, a migration), enforced in `getOrgContext()` (a suspended member throws
as without membership), in the better-auth `member` read paths and in the organization queries; commands
`organizations.suspend-member` / `organizations.restore-member` with `access: "member"` plus an owner-or-admin `permission`,
events and audit in the owner's own organization, no effect on other organizations or on sign-in. It needs decisions on the
service-mode superadmin (never suspended), on owners (an owner cannot be suspended by an admin), and on invitations. The users
page of this spec stays global.

## 13. Phased plan outline

1. **P1 Contracts:** schemas, `isSuspended`, `accountActionRefusal`, events (declared by T2 and T5, which emit them; T1 holds the rest).
2. **P2 Commands:** ban, unban, closed admin endpoints, then password reset and revoke (T2, T5); audit subscribers (T3).
3. **P3 Read side and sign-in:** list and members queries, sign-in message (T4, T6).
4. **P4 UI:** column, menu, dialogs, members badge (T7).
5. **P5 Hardening:** isolation and security integration suite, cookie-cache gate (T8).
6. **P6 End to end and docs:** Playwright, ADR-82, lesson, release note, docs-site list (T9, T10).
