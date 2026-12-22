# ADR-82: Account suspension uses the native better-auth ban, and admin account actions are audited commands

**Status:** Proposed
**Date:** 2026-12-06
**Decided by:** Patryk Omiotek (spec decisions of 2026-12-04), drafted by an agent

## Context

GatoJS had no way to suspend a user, although the database has the better-auth ban columns, no admin-triggered password reset and no way to sign a user out. The direct better-auth admin endpoints for these actions skip service-mode confirmation, the audit trail and the command hooks of ADR-62, and `banUser` writes the ban and deletes the sessions as two unchecked adapter calls. Server pages are authoritative about the session, but better-auth's 5-minute cookie cache keeps some endpoints answering for a user whose sessions were just deleted.

## Decision

- **D1. Native columns, no migration.** Suspension is `User.banned` + `banReason` + `banExpires`, so the plugin's enforcement at session creation keeps working. The write path is ours: a compare-and-set `updateMany` on the user row (D3b), not `auth.api.banUser`. Only the ban is a `prisma.$transaction` (ban plus session purge); unban and revoke are single Prisma writes, and the reset command creates a verification row and then sends mail (a row stays if delivery fails, which the command reports as `warning: "mail-failed"`).
- **D2. Effective status is computed.** `isSuspended(user, now) = banned === true && (banExpires === null || banExpires >= now)` (`src/shared/lib/auth/account-status.ts`). `>=` matches the plugin. An expired ban counts as not suspended everywhere; the column is cleaned at the user's next sign-in.
- **D3. Four `global-admin` commands** in module `users`, each through `runCommand`: `users.ban`, `users.unban`, `users.send-password-reset`, `users.revoke-sessions`. Shared refusals run first, in order: impersonation session, `context.userRole` not admin or superadmin (the guard reads the cookie-cached role, `context` is authoritative), target not found, self, non-superadmin actor on a superadmin target (`accountActionRefusal`). An admin may suspend another admin; a superadmin may suspend anyone but self. Last-admin protection is partial: self is refused and the actor is a live admin when the command starts. Two admins banning each other at the same moment can both commit (each transaction updates a different user row, READ COMMITTED), leaving no live admin; this race is a known limit, recoverable with `npm run admin:create`, and a commit-time admin-count check is a follow-up.

  **Amendment (2026-12-07):** last-admin protection is enforced at commit time. `applyBan` takes `pg_advisory_xact_lock` as the first statement of its transaction, then counts the other active admins (admin or superadmin role, not suspended at `now`) and refuses with `users.last-admin` when none remains. The race above is closed for `users.ban`; set-role and remove-user follow.

- **D3b. Atomic, attributable write.** Ban: `updateMany` with a compare-and-set `where` plus `session.deleteMany`, in one transaction; only `count === 1` emits the event and the `info` log line, after commit (attribution). A failed purge rolls the ban back (no mixed state). The compare-and-set checks the target's state at write time, not the state the command read: a target that is already suspended when the write runs gives `count === 0` (no stale revoke), while a target that was banned and unbanned between the read and the write is banned normally, because it is unsuspended at that moment. Given up by not calling the plugin: its permission check and hooks (replaced by D3), projects' own `user.update` and `session.delete` hooks (covered by events), and secondary storage (`users.ban` and `users.revoke-sessions`, the commands that delete sessions, fail closed with their failure key and an `error` log when `secondaryStorage` is set; unban and password reset write no session data and run unchanged).
- **D7. Closed direct endpoints.** `CLOSED_ADMIN_PATHS` (`/admin/ban-user`, `/admin/unban-user`, `/admin/revoke-user-sessions`, `/admin/set-user-password`) are refused for every caller, superadmin included, before the superadmin early return in `assertAdminActionAllowed`. Setting another user's password has no caller. Amendment 2026-12-07: `/admin/set-role` and `/admin/remove-user` are closed too. Neither can keep the admin-set advisory lock across better-auth's own write, so the last active administrator could be demoted or removed by a race; role changes go through the `users.set-role` command (`runCommand`, `lockAdminSet`, active-admin count and `tx.user.updateMany` in one transaction, `users.last-admin` when the target is the last active admin, `users.superadmin-target` when a non-superadmin grants `superadmin`, `users.set-role-failed` when the write matches no row). `/admin/remove-user` has no caller in the product. Amendment 2026-12-08: the `users.remove` command replaces it (`runCommand`, `access: "global-admin"`, `lockAdminSet`, active-admin count when the target is a global admin, last-owner check, session purge and compare-and-set `tx.user.deleteMany` in one transaction). It refuses with `users.last-admin` (the text now also covers removal), then `users.last-owner` when the target is the only `owner` of any organization, and `users.remove-failed` when the write matches no row or sessions live in secondary storage. Removal deletes `Member` rows and invitations the user sent (cascade) and sets `ApiKey.createdBy`, `Upload.uploadedBy` and `AuditLog.user` to null. It emits `users.removed` with `userId` only, audited as `user.removed`. `/admin/remove-user` itself stays closed. A direct `/admin/update-user` call whose `data` contains `role` is refused with the same 403, so roles change only through `users.set-role`. Amendment 2026-12-17: `/admin/update-user` is in `CLOSED_ADMIN_PATHS` too and is refused for every caller whatever its `data` carries; nothing in the product calls it, and closing the path leaves no per-field rule to keep in step with better-auth. The active-admin count matches exactly the global admin roles (`role in (admin, superadmin)`), never a substring, and the set-role write is a compare-and-set on the role that was read. Amendment 2026-12-08: a role change also deletes all of the target's sessions in the same transaction, after the compare-and-set write matched and only when the role actually changed (a same-role request keeps them), like `applyBan`; a refused, lost or failed write deletes nothing and no new event is emitted. The user signs in again, which closes the 5-minute cookie-cache window for demotions: `getOrgContext()` and `getAdminUserOrNull()` read the session with `disableCookieCache`, and the session gate covers the better-auth endpoints.
- **D8. Password reset is a link.** `users.send-password-reset` builds its own reset URL (`createPasswordResetUrl`, mirroring `users.invite`) instead of `requestPasswordReset`, so it can report a mail failure as `warning: "mail-failed"`. The address never appears in a result, event or audit row.
- **D9. Cookie-cache gate.** A `before` hook reads the authoritative session for `/organization/*`, `/update-user` and `/list-accounts` and throws `UNAUTHORIZED` when it is gone; only the paths proven open by integration tests are gated. `/get-session` is accepted (stale snapshot, no authority). Shipped in #272: the gate closes the window for `/organization/*`, `/update-user` and `/list-accounts`. Amendment 2026-12-22: HTTP calls to `/update-user` are now refused earlier with 403 `ACCOUNT_PAGE_ONLY` ([ADR-101](101-user-level-facts-are-user-scoped-events-and-account-audit-rows-self-service-writes-are-self-commands.md)). The gate keeps its `/update-user` entry as defence in depth.
- **D10. Messages are translated from the start.** Every user-facing string of this feature is a key of the `users` namespace with `pl` and `en` texts; the module translates the result on the server in the request locale through the optional `translateResult` field of `defineCommand`. The open point is settled: e2e behavior 8 (#271) confirmed that a server action sees the locale of the page that called it. API-only texts (closed endpoint, `bannedUserMessage`, cookie-gate message) stay Polish literals.

**Final answers to the open questions:**

- Q1 reason required, 1..500 characters, trimmed. Q2 expiry presets 1d, 7d, 30d, indefinite. Q3 explicit unban and silent lapse (no event, no audit row; a `users.expire-bans` schedule is a follow-up).
- Q4 the banned user sees a generic message, no reason, no date. Q5 organization owners see a badge only.
- Q6 `users.revoke-sessions` ships, no session list. Q7 reset link, not a direct password set.
- Q8 API keys of a banned user stay valid (organization credentials; `users` must not import `api-keys`); an opt-in `api-keys` subscriber is a follow-up.
- Q9 self-service "sign out other devices" and `revokeSessionsOnPasswordReset` are separate follow-ups. Q10 per-organization suspension is a later spec; a ban is global.
- Q11 an admin may suspend an admin. Q12 close the cache window for the observed paths (D9). Q13 close the four direct endpoints (D7).
- Q14 server-side translation in `pl` and `en` for this feature only (option B); a repository-wide change is tracked separately.
- Q15 the audit row is filed in the acting admin's active organization and keeps the reason. Q16 audit is conditional on the optional `audit-logs` module, plus an `info` log line with ids. Q17 Prisma compare-and-set write path (D3b).

## Rejected alternatives

- Calling `auth.api.banUser`, `unbanUser` and `revokeUserSessions`: two non-atomic calls and a reread that cannot attribute a concurrent write, so an audit row could describe an action the caller did not perform.
- A new status column or table: duplicates the plugin's columns and loses its sign-in enforcement.
- A stable error code on `OperationResult` with UI translation: a core change first, and every call site would map codes.
- A core audit writer, or `users` depending on `audit-logs`: breaks module independence.
- Keeping `/admin/set-user-password`: admins could set passwords with no audit.

## Consequences

- A project that calls the four direct admin endpoints gets a refusal and must use the commands (upgrade note).
- A banned user's sessions end at once for server pages and commands (`getOrgContext()` is authoritative); the lesson on the cookie cache lists what stays open.
- Projects with their own better-auth plugin hooks on user update or session delete, or with `secondaryStorage`, do not see these writes; subscribe to `users.banned`, `users.unbanned` and `users.sessions-revoked` instead (a project with `secondaryStorage` cannot use ban or revoke).
- New events `users.banned`, `users.unbanned`, `users.password-reset-sent`, `users.sessions-revoked` (ADR-61 amendment) carry no email, name or IP.

## Enforcement

`src/__tests__/server-entrypoints-guard.test.ts` (guards and service-mode confirmation), `extension-points-exist.test.ts` (events declared and emitted), integration isolation tests of the users module, strict mutation gate on `src/features/users/services/` and `src/shared/lib/auth/`, and the e2e suspension suite.

## Sources

- Spec: [docs/specs/2026-12-04-user-suspension.md](../specs/2026-12-04-user-suspension.md).
- Plan: [docs/plans/2026-12-04-user-suspension.md](../plans/2026-12-04-user-suspension.md).
- Pull requests: #228, #239, #264, #260, #263, #261, #265, #267 (T8 isolation suite), #272 (T8 cookie-cache gate), #271 (T9 e2e).
