# User suspension and related admin account actions: execution plan

Spec: [`2026-12-04-user-suspension.md`](../specs/2026-12-04-user-suspension.md) (decisions D1..D9, open questions Q1..Q15
answered as recommendations; the plan assumes every recommendation; a different answer changes the named task).
Base: `main` at `59ab9b7b` (GatoJS `0.74.0`, `core` `0.58.0`, `audit-logs` `0.6.1`). The repository runs `gato-task` in strict
mode (ADR-81, `npm run task:mode`). All code text, test titles and source strings are English; result messages returned by
commands are Polish literals like `users.invite`, quoted below. Rules: `CLAUDE.md` (no comments except `// WHY:`, no `any`,
no nested ternaries, Zod at every input, error class `name` as a string).

## Process per task

1. `test-writer` writes the tests from the Behaviors below and shows the red run for the right reason.
2. `.gato/phase` = `implement` in the implementer's worktree; a different agent makes the tests green and reports a wrong test.
3. Phase file removed; `test-reviewer` runs its checklist and `npm run test:mutation:task -- <changed files>`
   (`src/shared/lib/auth/` and `src/features/users/services/` are `critical`: every surviving mutant is killed or proposed
   to a human for `mutation-gate.json`; an agent never adds an `allowed` entry).
4. Gates: `npm run verify`; `npm run test:integration` for data code; `gato-code-review`.

## Service mode, stated once (applies to T2, T5, T7)

Every command here is `access: "global-admin"` and is exported as `(input: unknown, confirmation?: unknown)` returning
`runCommand(command, input, confirmation)`, exactly like `inviteUserCommand`. `runCommand` calls `assertServiceModeConfirmed`
for every access type right after the session guard (`src/shared/lib/commands/run-command.ts`), so: an admin or superadmin who
is a member of the active organization needs no confirmation; a superadmin who entered an organization without membership is in
service mode and needs `{ serviceModeConfirmed: true, organizationId: <active> }`, else the command fails with
"Potwierdź zmianę w trybie serwisowym" before any better-auth or Prisma call; a confirmation for another organization fails
the same way. The suspension itself is global; the confirmation is about the active organization the action is filed under
(event origin and audit row). The UI calls every command through `useServiceModeAction().run(command, input)` and renders its
`dialog`; a `null` result means "cancelled". A global admin with no membership in any organization gets the generic failure
(`NoOrganizationError`), unchanged from `users.invite`.

## Waves and dependencies

| Wave | Tasks | Notes |
| --- | --- | --- |
| 1 | T1 | pure seams, schemas, events |
| 2 (parallel) | T2, T3, T4, T6 | T2 commands, T3 audit-logs, T4 queries, T6 sign-in; each depends only on T1 |
| 3 | T5, T8 | T5 needs T2 (shared target lookup, closed paths); T8 needs T2 and T5 |
| 4 | T7 | needs T2, T4, T5 |
| 5 | T9 | needs T7 |
| 6 | T10 | docs, ADR-82; needs all |

## Versions

Bumped the way `347b18f9` did: `gato/modules/*.json`, `kit/modules/*.json`, `.gato/state.json`, then
`npm run gato -- state sync && npm run gato -- generate`; update version literals in the locked manifest and package tests.
`core` `0.58.0` → the next free minor at merge (T1; later core tasks the next free patch, spec rule S12 of the MCP plan);
`audit-logs` `0.6.1` → `0.7.0` (T3). `users/**` and `src/shared/lib/**` belong to `core`. Do not bump in a task that is
not merged first; take the next free number at merge.

## T1. Contracts, pure helpers and events

**Branch:** `feat/suspension-contracts` · **Depends on:** none · **Versions:** `core` minor.

Seams (all named exports):

- `src/shared/lib/auth/account-status.ts`: `isSuspended(user: { banned: boolean | null; banExpires: Date | null }, now: Date): boolean`
  = `banned === true && (banExpires === null || banExpires.getTime() >= now.getTime())`.
- `src/shared/lib/auth/account-action-policy.ts`:
  `accountActionRefusal(input: { actorId: string; actorRole: UserRole; targetId: string; targetRole: UserRole }): "self" | "superadmin-target" | null`;
  `"self"` first, then `"superadmin-target"` when the actor is not a superadmin.
- `src/features/users/contracts/user-suspension.schemas.ts`: `REASON_MAX_LENGTH = 500`, `BAN_DURATIONS = ["1d","7d","30d","indefinite"] as const`,
  `type BanDuration`, `banDurationSeconds(duration: BanDuration): number | null`, and four `z.object` schemas
  `banUserSchema = { userId: z.string().min(1), reason: z.string().trim().min(1, "Podaj powód zawieszenia").max(500, "Powód może mieć najwyżej 500 znaków"), duration: z.enum(BAN_DURATIONS).default("indefinite") }`,
  `unbanUserSchema`, `sendPasswordResetSchema`, `revokeSessionsSchema` (each `{ userId: z.string().min(1) }`).
- `src/features/users/contracts/user-suspension.messages.ts`: `ACCOUNT_ACTION_MESSAGES` with the literals `impersonating`
  ("Zakończ podszywanie się, aby zarządzać kontami"), `denied` ("Brak uprawnień"), `notFound` ("Nie znaleziono użytkownika"),
  `self` ("Nie możesz wykonać tej akcji na własnym koncie"), `superadminTarget` ("Konto serwisowe może zmieniać tylko superadmin"),
  `alreadySuspended` ("Konto jest już zawieszone"), `notSuspended` ("Konto nie jest zawieszone").
- `src/shared/lib/events/core-events.ts` (critical): add `users.banned` `{ userId, reason, expiresAt: string | null }`,
  `users.unbanned` `{ userId }`, `users.password-reset-sent` `{ userId }`, `users.sessions-revoked` `{ userId }` (all `z.string()`).
- `src/features/users/extension-points.json`: the four events (stability `stable`, one-line descriptions).

### Behaviors

1. `isSuspended({ banned: true, banExpires: null }, any date)` → `true`. `{ banned: true, banExpires: 2026-12-05T10:00:00.000Z }` at
   `…09:59:59.999Z` → `true`; at `…10:00:00.000Z` → `true`; at `…10:00:00.001Z` → `false`. `{ banned: false, banExpires: future }` → `false`;
   `{ banned: null, banExpires: null }` → `false`.
2. `accountActionRefusal`: actor `a1` admin and target `a1` → `"self"`; admin → superadmin `s1` → `"superadmin-target"`; admin → admin `a2` → `null`;
   admin → user → `null`; superadmin `s1` → superadmin `s2` → `null`; superadmin `s1` → `s1` → `"self"`; superadmin → user → `null`.
3. `banUserSchema.parse({ userId: "u1", reason: "  spam  ", duration: "7d" })` → `{ userId: "u1", reason: "spam", duration: "7d" }`;
   without `duration` → `duration: "indefinite"`; `reason: "   "` invalid with message "Podaj powód zawieszenia"; a 500-character reason valid, 501
   invalid with "Powód może mieć najwyżej 500 znaków"; `duration: "2d"` invalid; `userId: ""` invalid. Parsing its own output succeeds (ADR-62 double parse).
4. `banDurationSeconds("1d")` → `86400`; `"7d"` → `604800`; `"30d"` → `2592000`; `"indefinite"` → `null`.
5. The other three schemas accept `{ userId: "u1" }` and reject `{}` and `{ userId: "" }`.
6. `coreEvents["users.banned"]` accepts `{ userId: "u1", reason: "spam", expiresAt: null }` and `{ …, expiresAt: "2026-12-05T10:00:00.000Z" }`, rejects a
   missing `reason`; parsing `{ userId: "u1", reason: "spam", expiresAt: null, email: "a@b.c" }` returns no `email` key. The other three accept `{ userId: "u1" }`.

### Mutations to kill

`>=` changed to `>`; a `null` `banExpires` treated as expired; `"self"` and `"superadmin-target"` order swapped; the superadmin-actor
exemption dropped; the trim or the 500 limit moved (499/501); a duration second count changed; an event payload gaining a field.

## T2. `users.ban`, `users.unban` and closed admin endpoints

**Branch:** `feat/suspension-ban-commands` · **Depends on:** T1 · **Versions:** `core` patch.

Seams:

- `src/shared/lib/auth/admin-access.ts`: `CLOSED_ADMIN_PATHS: readonly string[]` = `/admin/ban-user`, `/admin/unban-user`,
  `/admin/revoke-user-sessions`, `/admin/set-user-password`; `assertAdminActionAllowed` throws
  `forbidden("Ta akcja jest dostępna tylko w panelu użytkowników")` for these paths for every actor **before** the superadmin early return (no new
  parameter, no `AsyncLocalStorage`). `src/shared/lib/auth/index.ts` sets
  `admin({ …, bannedUserMessage: "Konto jest zawieszone. Skontaktuj się z administratorem." })`.
- `src/features/users/services/commands/resolve-account-action.ts` (plain module, not `"use server"`):
  `resolveAccountAction(input: { userId: string; context: CommandContext }): Promise<{ ok: false; error: string } | { ok: true; target: AccountActionTarget }>`,
  `AccountActionTarget = { id: string; email: string; role: UserRole; banned: boolean | null; banExpires: Date | null }`. Order (spec D3): impersonation
  session (`getImpersonatedByUserId()` non-null), `isGlobalAdmin(context.userRole)`, target lookup `prisma.user.findUnique` by id, `accountActionRefusal`
  mapped to `ACCOUNT_ACTION_MESSAGES`. Reused by T5.
- `src/features/users/services/commands/account-write.ts` (plain module, Prisma I/O only): `applyBan(input: { userId: string; reason: string; banExpires: Date | null; now: Date; actorIsSuperadmin: boolean }): Promise<boolean>`,
  `applyUnban(input: { userId: string; now: Date }): Promise<boolean>`, `purgeSessions(userId: string): Promise<void>`; `applyBan` is the `$transaction` of spec D3b (updateMany compare-and-set, then `session.deleteMany` only when `count === 1`) and returns whether this call applied it.
- `src/features/users/services/commands/ban-user-command.ts` (`"use server"`): `banUserCommand(input: unknown, confirmation?: unknown): Promise<OperationResult<{ userId: string; banExpires: string | null }>>`,
  key `users.ban`, `events: ["users.banned"]`, `failureMessage` "Nie udało się zawiesić konta", `deniedMessage` "Brak uprawnień", `invalidInputMessage` first
  issue message else "Nieprawidłowe dane". `run`: `resolveAccountAction`, refuse `isSuspended` (`alreadySuspended`, friendly pre-check), refuse when `auth.options.secondaryStorage` is set, then `applyBan`;
  `false` → re-read for the message (D3b Rule A), no event; `true` → `emit("users.banned", { userId, reason, expiresAt })` with `expiresAt` the ISO of the computed `banExpires` (or `null`), the `info` log, `revalidatePath("/users")`.
- `src/features/users/services/commands/unban-user-command.ts`: `unbanUserCommand(input: unknown, confirmation?: unknown): Promise<OperationResult<{ userId: string }>>`,
  key `users.unban`, `events: ["users.unbanned"]`; pre-check `notSuspended`; `applyUnban`, `false` → `notSuspended`, no event.
- `src/features/users/module.ts`: `commands: ["users.invite", "users.ban", "users.unban"]`; `extension-points.json` command rows.

### Behaviors

Actors: `A` admin `a1`, `S` superadmin `s1`, `M` member `m1`, `O` org owner `o1`; organization `org-1` active; target `u1` role user.

1. `A` bans `u1` with `{ userId: "u1", reason: "chargeback abuse", duration: "7d" }` at `now = 2026-12-04T10:00:00.000Z` → `{ success: true, data: { userId: "u1", banExpires: "2026-12-11T10:00:00.000Z" } }`;
   integration: the row is `{ banned: true, banReason: "chargeback abuse", banExpires: 2026-12-11T10:00:00.000Z }` and every `Session` of `u1` is gone, in one transaction; one `users.banned` event
   `{ userId: "u1", reason: "chargeback abuse", expiresAt: "2026-12-11T10:00:00.000Z" }` with origin `{ organizationId: "org-1", actorUserId: "a1", serviceMode: false }`.
2. `duration: "indefinite"` → row `banExpires: null`; event `expiresAt: null`; result `banExpires: null`.
3. Target `a1` (self) → `{ success: false, error: "Nie możesz wykonać tej akcji na własnym koncie" }`; no write, no event. Same for `S` on `s1`.
4. `A` → superadmin `s2` → `"Konto serwisowe może zmieniać tylko superadmin"`; `S` → `a2` (admin) and `S` → `s2` → success; `A` → `a2` (admin) → success.
5. Unknown id → `"Nie znaleziono użytkownika"`. Target `{ banned: true, banExpires: null }` → `"Konto jest już zawieszone"`; `{ banned: true, banExpires: <past> }` → ban succeeds.
6. `M` or `O` (no global admin role) → `{ success: false, error: "Brak uprawnień" }`, nothing called, one `warn` `{ userId }` from `getAdminUserOrNull`.
7. Stale role: `getAdminUserOrNull` mocked to pass but `context.userRole` is `"user"` → `"Brak uprawnień"`, nothing called.
8. Impersonated session (`getImpersonatedByUserId` → `"s1"`) → `"Zakończ podszywanie się, aby zarządzać kontami"`, nothing called.
9. Service mode: `S` without membership in `org-1`, no confirmation → `"Potwierdź zmianę w trybie serwisowym"`, nothing called; with
   `{ serviceModeConfirmed: true, organizationId: "org-1" }` → success and the event origin has `serviceMode: true`; a confirmation for `org-2` → the same error.
10. Input `{}` → `{ success: false, error: "Nieprawidłowe dane" }`; `reason: ""` → `"Podaj powód zawieszenia"`; no calls. The transaction rejecting (for example the session purge) →
    `{ success: false, error: "Nie udało się zawiesić konta" }`, no event.
10b. Atomicity (integration, a forced failure of `session.deleteMany`): `{ success: false, error: "Nie udało się zawiesić konta" }`, the user row is unchanged (`banned: false`), no event, no `info` log.
10d. Concurrent ban (integration): `A` and `S` call `users.ban` on `u1` at once with different reasons → exactly one `{ success: true }` and one `{ success: false, error: "Konto jest już zawieszone" }`;
    exactly one `users.banned` event, whose `actorUserId` and `reason` equal the winner's; the row holds the winner's reason; no event and no log line for the loser.
10e. Ban vs unban (integration): `u1` suspended; `A` calls `users.unban` while `S` calls `users.ban` → whichever commits first wins: unban first (`banned: false`) then the ban applies and purges (`count === 1`),
    or ban's compare-and-set finds `count === 0` against a still-suspended row and returns "Konto jest już zawieszone" with no purge and no event. A session created after the unban commit
    survives a ban that lost; the number of `users.banned` events equals the number of `{ success: true }` ban results.
10f. Role race: the target is promoted to superadmin between the pre-check and the write; a non-superadmin actor's `users.ban` → "Konto serwisowe może zmieniać tylko superadmin", row unchanged.
10g. `auth.options.secondaryStorage` set (test double) → `{ success: false, error: "Nie udało się zawiesić konta" }`, no write, one `error` log.
10c. Every success writes one `logger.info` `{ action: "users.ban", actorUserId: "a1", userId: "u1" }` with no reason and no email; a refusal writes none.
11. A `before` hook registered for `users.ban` that throws `DomainError("Konto rozliczeniowe")` → that message, no write.
12. `unban`: suspended `u1` → `{ success: true, data: { userId: "u1" } }`, row `{ banned: false, banReason: null, banExpires: null }`, sessions untouched, event `users.unbanned { userId: "u1" }`;
    a non-suspended `u1` (or an expired ban) → `"Konto nie jest zawieszone"`, no call, no event; self, superadmin target, `M`, `O`, stale role, impersonated, service mode as in 3 to 9.
13. `assertAdminActionAllowed` with path `/admin/ban-user`, `/admin/unban-user`, `/admin/revoke-user-sessions` or `/admin/set-user-password`, any actor (user, admin, superadmin), any target → throws
    "Ta akcja jest dostępna tylko w panelu użytkowników"; `/admin/set-role` and `/admin/impersonate-user` follow their existing rules.
15. Integration with the real `auth`: `auth.api.banUser({ body, headers: adminHeaders })` rejects `FORBIDDEN`; the same through `POST /api/auth/admin/ban-user`;
    `auth.options.plugins` admin `bannedUserMessage` equals the literal above (the sign-in error text is T6).

### Mutations to kill

A path removed from `CLOSED_ADMIN_PATHS`; the closed check moved after the superadmin early return; the compare-and-set `where` weakened (the not-suspended or the suspended
predicate, `lt` vs `lte`/`gte` vs `gt`); the session purge outside the transaction or run when `count === 0`; the event or log emitted when `count === 0` or before commit; the superadmin exclusion
dropped; the secondary-storage refusal dropped; any of the five refusals dropped or reordered; `access` changed to `"member"`; `banExpires` computed with a wrong factor or from the wrong clock; `isGlobalAdmin(context.userRole)` dropped; the
impersonation refusal dropped; every message literal.

## T3. Audit subscribers (optional module `audit-logs`)

Audit is conditional on this module (spec D3c, Q16); without it the commands still emit events and write the `info` log line.

**Branch:** `feat/suspension-audit` · **Depends on:** T1 · **Versions:** `audit-logs` minor.

Seams: in `src/features/audit-logs/services/organization-audit-subscribers.ts` four subscribers on `users.banned`, `users.unbanned`, `users.sessions-revoked`,
`users.password-reset-sent` with ids `audit-logs.user-suspended`, `audit-logs.user-unsuspended`, `audit-logs.user-sessions-revoked`, `audit-logs.user-password-reset-sent`;
`module.ts` `auditActions` + `action-user-suspended`, `action-user-unsuspended`, `action-user-sessions-revoked`, `action-user-password-reset-sent` in `i18n/{pl,en}.json`
(pl "Konto zawieszone", "Konto odwieszone", "Sesje unieważnione", "Wysłano link do resetu hasła"; en "User suspended", "User restored", "Sessions revoked", "Password reset link sent");
the audit actions are not listed in audit-logs `extension-points.json` today, so no row there.

### Behaviors

1. `users.banned` `{ userId: "u1", reason: "spam", expiresAt: null }` from origin `{ organizationId: "org-1", actorUserId: "a1", serviceMode: false }` → one `trackAudit`
   `{ organizationId: "org-1", actorUserId: "a1", serviceMode: false, action: "user.suspended", entityType: "user", entityId: "u1", newData: { reason: "spam", expiresAt: null } }`.
2. `users.unbanned` → `action: "user.unsuspended"`, `entityId: "u1"`, no `newData`; `users.sessions-revoked` → `user.sessions_revoked`; `users.password-reset-sent` → `user.password_reset_sent`; no payload field beyond ids.
3. Service-mode origin → row has `serviceMode: true`.
4. Every `auditActions` entry has its `labelKey` in both `pl.json` and `en.json`; the four actions are present.
5. Integration (real Postgres, two organizations): an event from `org-1` writes one row visible only in `org-1`'s audit log; `org-2` has none. Tests live in `src/features/audit-logs/__tests__`;
   the `users` tests do not import `audit-logs`.

### Mutations to kill

An action string or `entityType` changed; the reason moved out of `newData`; `organizationId` taken from the target instead of the event origin; a subscriber missing.

## T4. Queries: status on the list item, a badge flag for members

**Branch:** `feat/suspension-queries` · **Depends on:** T1 · **Versions:** `core` patch.

Seams: `src/features/users/contracts/user-account.types.ts`: `UserAccountListItem` gains `suspended: boolean`, `banReason: string | null`, `banExpires: Date | null`.
`getUserAccountsQuery` (first `getOrgContext()`, then `notFound()` unless `isGlobalAdmin(context.userRole)`, so the role is read authoritatively, not from the cookie cache; `getAdminUserOrNull` is no longer the only check) selects `banned, banReason, banExpires` and maps with `isSuspended(user, new Date())`; when not
suspended `banReason` and `banExpires` are `null`. `OrganizationMemberRow` in `src/features/organizations/contracts/organization-members.types.ts` gains `suspended: boolean`;
`getOrganizationMembersQuery` selects `banned`, `banExpires` on the user and returns only the boolean.

### Behaviors

1. Users `{ banned: true, banReason: "spam", banExpires: null }` → `suspended: true, banReason: "spam", banExpires: null`; `{ banned: true, banReason: "old", banExpires: <past> }` →
   `suspended: false, banReason: null, banExpires: null`; `{ banned: false, banReason: "x" }` → `suspended: false, banReason: null`.
2. A caller without a global admin role, or whose `getAdminUserOrNull` passes on a stale cached role while `context.userRole` is `"user"` → `notFound()` before `prisma.user.findMany`.
3. `getOrganizationMembersQuery` for an owner of `org-1`: a suspended member of `org-1` → `suspended: true`; `JSON.stringify(result)` contains neither `"spam"` nor a date of the ban;
   a suspended user who is only a member of `org-2` is absent (integration, two organizations).
4. Existing fields of both queries are unchanged (the current tests stay green).

### Mutations to kill

`suspended` computed from `banned` alone; the reason or date returned to the members query; the not-suspended nulling dropped; the global-admin guard dropped; the `context.userRole` check dropped.

## T5. `users.send-password-reset` and `users.revoke-sessions`

**Branch:** `feat/suspension-reset-revoke` · **Depends on:** T2 · **Versions:** `core` patch.

Seams:

- `src/shared/lib/auth/password-reset-url.ts` (critical): `createPasswordResetUrl(userId: string): Promise<string>`, mirroring `createWelcomeSetPasswordUrl`: a verification value
  `{ identifier: "reset-password:<24-char token>", value: userId, expiresAt: now + resetPasswordTokenExpiresIn }` and `${context.baseURL}/reset-password/<token>?callbackURL=%2Freset-password`.
- `src/features/users/services/commands/send-password-reset-command.ts`: `sendPasswordResetCommand(input: unknown, confirmation?: unknown): Promise<OperationResult<{ userId: string }> & { warning?: "mail-failed" }>`,
  key `users.send-password-reset`, `events: ["users.password-reset-sent"]`, failure "Nie udało się wysłać linku do resetu hasła". `run`: `resolveAccountAction`, `createPasswordResetUrl(target.id)`,
  `sendPasswordResetEmail({ to: target.email, resetUrl })`; an `{ error }` delivery → success with `warning: "mail-failed"` and no event.
- `src/features/users/services/commands/revoke-user-sessions-command.ts`: `revokeUserSessionsCommand(input: unknown, confirmation?: unknown): Promise<OperationResult<{ userId: string }>>`,
  key `users.revoke-sessions`, `events: ["users.sessions-revoked"]`, failure "Nie udało się unieważnić sesji"; `resolveAccountAction`, then `purgeSessions(userId)` (T2 `account-write.ts`), the same secondary-storage refusal as T2.
- `module.ts` `commands` and `extension-points.json` rows for both.

### Behaviors

1. `createPasswordResetUrl("u1")` at fixed time `2026-12-04T10:00:00.000Z` with `resetPasswordTokenExpiresIn` 172 800 → URL starts with `http://localhost:3000/api/auth/reset-password/`, ends with `?callbackURL=%2Freset-password`,
   the token is 24 characters; one verification row `{ value: "u1", expiresAt: 2026-12-06T10:00:00.000Z }`; two calls give two different tokens.
2. `A` sends a reset to `u1` (email `ann@example.com`) → `{ success: true, data: { userId: "u1" } }`; `sendPasswordResetEmail` called once with `{ to: "ann@example.com", resetUrl: <that URL> }`; one event
   `users.password-reset-sent { userId: "u1" }`; neither the result nor the event contains `ann@example.com`.
3. Mail returns `{ error: "x" }` → `{ success: true, data: { userId: "u1" }, warning: "mail-failed" }`, no event. A suspended target is allowed.
4. `revoke`: `A` → `u1` → `{ success: true, data: { userId: "u1" } }`, `Session` rows of `u1` deleted and no other user's, event `users.sessions-revoked { userId: "u1" }`; a failing purge →
   "Nie udało się unieważnić sesji", no event.
5. Both commands: refusals, stale role, impersonation, `M`/`O`, service mode and `before` hooks behave as T2 behaviors 3 to 11 (same literals).
6. Integration: after `revoke` the target's `Session` rows are gone and a request with the old session token and `disableCookieCache: true` returns no session.

### Mutations to kill

The expiry or the callback URL changed; the token reused; mail sent to a different address; the `{ error }` branch treated as success without the warning; the event emitted on the warning path;
the purge filtered by the wrong user; any T2 refusal dropped.

## T6. Sign-in experience for a suspended user

**Branch:** `feat/suspension-sign-in` · **Depends on:** T1 · **Versions:** `core` patch (T2 sets `bannedUserMessage`; this task only reads the code).

Seams: `src/features/auth/components/sign-in-form.tsx`: when `result.error?.code === "BANNED_USER"` call `toast.error(t("error-suspended"))`, other errors keep `t("error-sign-in")`, a thrown error keeps
`te("connection")`. `src/features/auth/i18n/{pl,en}.json`: `error-suspended` pl "Twoje konto jest zawieszone. Skontaktuj się z administratorem.", en "Your account is suspended. Contact an administrator."

### Behaviors

1. `authClient.signIn.email` resolves `{ error: { code: "BANNED_USER", message: "x", status: 403 } }` → `toast.error` called once with the active locale's `error-suspended` text; no redirect.
2. `{ error: { code: "INVALID_EMAIL_OR_PASSWORD" } }` → `toast.error("Could not sign in")` (en) and the router is not called; a rejected promise → the `errors.connection` text.
3. Success → `router.push("/dashboard")`.
4. Both locale files have `error-suspended` and the key sets of `pl.json` and `en.json` stay identical (`src/__tests__/architecture/i18n-keys-exist-in-every-locale.test.ts`).
5. Integration (real auth, Postgres): `u1` banned through `users.ban`; `auth.api.signInEmail` with the right password rejects with status `FORBIDDEN`, `body.code` `"BANNED_USER"`; with a wrong password rejects with
   `INVALID_EMAIL_OR_PASSWORD` (the ban is not revealed); with `banExpires` one second in the past and the right password it succeeds and the row becomes `{ banned: false, banReason: null, banExpires: null }`.

### Mutations to kill

The code comparison inverted or removed; the wrong i18n key; the generic branch swallowing the code; the right-password-first order (covered by 5).

## T7. UI: status column, row menu, dialogs, members badge

**Branch:** `feat/suspension-ui` · **Depends on:** T2, T4, T5 · **Versions:** `core` patch.

Seams (client components; every command call through `useServiceModeAction().run`, render its `dialog`):

- `src/features/users/components/user-status-badge.tsx`: `UserStatusBadge(props: { row: UserAccountListItem; timeZone: string })`.
- `src/features/users/components/suspend-user-dialog.tsx`: `SuspendUserDialog(props: { user: Pick<UserAccountListItem, "id" | "name">; open: boolean; onOpenChange(open: boolean): void })`;
  form with a required `Textarea` and a duration `Select`; calls `banUserCommand({ userId, reason, duration })`.
- `src/features/users/components/user-account-actions.tsx`: `UserAccountActions(props: { user: UserAccountListItem; viewer: UserAccountViewer })` renders the dropdown menu (`action-menu`);
  hides every entry when `user.id === viewer.userId` or `accountActionRefusal(...) !== null` (the pure helper, shared with the server); shows `action-suspend` or `action-unsuspend` by `user.suspended`;
  `action-send-reset` and `action-revoke-sessions` open `AlertDialog` confirms.
- `user-account-columns.tsx`: new sortable `col-status` column after `role`; the "Sign in as" button hidden when `row.original.suspended`; the menu rendered next to it; slot rendering unchanged.
- `users-manager.tsx`: client-side status filter (`filter-status-all` / `filter-status-suspended`).
- `src/features/organizations/components/organization-members.tsx`: a `Badge` with tooltip when `member.suspended`.
- i18n: all keys of spec section 8 in `src/features/users/i18n/{pl,en}.json` and `src/features/organizations/i18n/{pl,en}.json`.

### Behaviors (Testing Library, command modules mocked)

1. A row `suspended: true, banReason: "spam", banExpires: null` renders the badge "Suspended" (en) and its tooltip "Suspended until restored" and "Reason: spam"; with `banExpires: 2026-12-11T10:00:00.000Z` in
   `Europe/Warsaw` the tooltip reads "Suspended until" followed by the date formatted by `formatDateTime`; an active row renders "Active" and no tooltip.
2. Viewer admin on a superadmin row, and any viewer on their own row: no actions menu. Viewer superadmin on a user row: menu has "Suspend account", "Send password reset link", "Sign out everywhere".
   A suspended row: "Restore access" replaces "Suspend account" and "Sign in as" is absent.
3. Submitting the suspend dialog empty shows "Enter a reason" (pl "Podaj powód zawieszenia") and does not call the command; with reason `"spam"` and duration `"7d"` → `banUserCommand` called once with
   `{ userId: "u1", reason: "spam", duration: "7d" }` (second argument undefined outside service mode); success → `toast.success`, `router.refresh` once, dialog closed.
4. `{ success: false, error: "Konto jest już zawieszone" }` → `toast.error("Konto jest już zawieszone")`, dialog stays open. A `null` result (service-mode cancel) → no toast, no refresh.
5. In service mode the confirmation dialog shows before the command; cancel → the command is not called; confirm → called with `{ serviceModeConfirmed: true, organizationId }`.
6. Reset: confirm → `sendPasswordResetCommand({ userId: "u1" })`; result with `warning: "mail-failed"` → `toast.warning` of `toast-reset-mail-failed`. Revoke and unsuspend confirms call their commands with `{ userId: "u1" }`.
7. The status filter "Suspended" leaves only suspended rows; "All" restores them. The status column sorts suspended last on ascending.
8. Organization members: a `suspended: true` member shows "Suspended" and the hint tooltip; `queryByText("spam")` is `null`; no actions render.
9. `pl` and `en` files have identical key sets; the dialog description states the suspension applies in every organization.

### Mutations to kill

The self or superadmin hiding dropped; `suspended` ignored for the menu or for "Sign in as"; the command called without `run`; the cancel path calling the command; the reason validation removed; the reason rendered
in the members list; the filter inverted.

## T8. Isolation and security suite (integration), cookie-cache gate

**Branch:** `feat/suspension-hardening` · **Depends on:** T2, T5 · **Versions:** `core` patch (only if the gate lands).

Tests (`*.integration.test.ts` under `src/features/users/__tests__/` and `src/shared/lib/auth/__tests__/`, real Postgres and the real `auth`, helpers from `src/test/integration/`; two organizations `org-1`, `org-2`;
users: superadmin `s1`, admin `a1` (member of `org-1`), owner `o1` and member `m1` of `org-1`, owner `o2` of `org-2`, target `u1` member of both).

### Behaviors

1. Matrix: each of the four commands called by `m1`, `o1`, `o2` → `{ success: false, error: "Brak uprawnień" }`, `u1`'s row unchanged, sessions intact; by `a1` → success on `u1`; by `a1` on `s1` → the superadmin refusal,
   `s1` unchanged; by `s1` on `a1` → success; any actor on itself → the self refusal.
2. Ban then `u1`'s existing session token is gone; `getOrgContext()` for the old cookie redirects to sign-in; `u1` cannot create a session by sign-in (T6) nor through `auth.api.impersonateUser` as `s1`
   (rejects; no session row created for `u1`).
3. API key: an `ApiKey` of `org-1` with `createdById: "u1"` still authenticates (`authenticateApiKey(request, scope)` → `{ ok: true }`) after the ban (documents Q8).
4. Direct endpoints: `auth.api.banUser`, `unbanUser`, `revokeUserSessions`, `setUserPassword` with an admin's or superadmin's headers reject `FORBIDDEN` "Ta akcja jest dostępna tylko w panelu użytkowników", also over
   `POST /api/auth/admin/<path>`; `auth.api.setRole` and `auth.api.revokeUserSession` still work for `a1` on a user.
5. Query isolation: `getOrganizationMembersQuery` as `o1` omits a user of `org-2` only; `getUserAccountsQuery` as `m1` or `o1` → `notFound`; neither returns a reason to a non-global-admin.
6. Event origin and audit (skipped with `describe.skipIf` when `src/features/audit-logs` is absent): a ban by `a1` while `org-1` is active writes one `user.suspended` row in `org-1`, none in `org-2`.
7. Expired ban: `banned: true, banExpires: <past>` → the users query shows `suspended: false`, `users.ban` succeeds on it, `users.unban` answers "Konto nie jest zawieszone".
8. Cookie-cache window, observed first on four paths (expected red where the window exists): `o1` holds a session cookie with the 5-minute cache; a ban deletes the session; with the old cookie
   `POST /api/auth/organization/invite-member`, `POST /api/auth/update-user`, `GET /api/auth/list-accounts` and `GET /api/auth/get-session` are called and the status of each is recorded. After the gate,
   the first three reject `UNAUTHORIZED`; `get-session` is pinned to its observed behavior (accepted per D9). A path that is already rejected before any change drops its gate entry.
9a. Users query with a demoted admin: `a1` demoted to `user` with the cache still valid → `getUserAccountsQuery` → `notFound()`, no ban reason returned.
9. Stale role: after `a1` is demoted to `user` (role write, cookie cache not yet expired), `sendPasswordResetCommand` as `a1` → `"Brak uprawnień"` and no mail.
10. Concurrency: the T2 behaviors 10d and 10e run here at integration level with 20 repetitions each (no flaky outcome: the invariant "events equal successes" always holds).

### Implementation (conditional, after the red run of 8)

`src/shared/lib/auth/index.ts` `before` hook: for `ctx.request` set and `ctx.path` starting with `/organization/` or equal to `/update-user` or `/list-accounts`, `const session = await getAuthoritativeSessionFromCtx(ctx)`; `if (!session) throw new APIError("UNAUTHORIZED", { message: "Sesja wygasła" })`.
Put the path predicate in a named pure function `requiresAuthoritativeSession(path: string): boolean` in `admin-guard.ts`-style file `session-gate.ts` (`/organization/` prefix, `/update-user`, `/list-accounts` → `true`; `/sign-in/email`, `/admin/ban-user`, `/get-session`, `/change-password` → `false`).

### Mutations to kill

The prefix check loosened or tightened; the `ctx.request` condition dropped (server-side calls break); the throw replaced by a return; the matrix row of any role; the event-origin organization.

## T9. End to end

**Branch:** `feat/suspension-e2e` · **Depends on:** T7 · **Versions:** none.

`e2e/user-suspension.spec.ts`, project `core-auth` (`MULTI_ORG=false`, port 3000): a `test.describe` that needs only core (the users module is always installed); the audit assertion is guarded by
`existsSync(path.resolve(process.cwd(), "src/features/audit-logs"))` and skips itself, like `e2e/jobs-admin.spec.ts`. Tests under `src/` never assume an optional module; the e2e specs only skip cleanly when one is absent.

### Behaviors

1. Setup: the admin (`E2E_ADMIN`) invites `ann@example.com` through the UI, the spec reads the mail with `getLastMail` and sets a password with `setNewPassword` (helpers in `e2e/helpers.ts`).
2. The admin opens `/users`, opens "Suspend account" on Ann, enters `"spam"`, picks "7 days", submits; the row badge reads "Zawieszone" (default `pl` locale) and "Sign in as" is gone.
3. Ann signs in with the right password and sees "Twoje konto jest zawieszone. Skontaktuj się z administratorem."; with a wrong password sees "Nie udało się zalogować" (existing `error-sign-in` text).
4. The admin opens "Restore access", confirms; the badge reads "Aktywne"; Ann signs in and lands on `/dashboard`.
5. The admin sends a reset link to Ann; `getLastMail("ann@example.com")` contains a link with `/reset-password/`.
6. Audit (when `audit-logs` is installed): `/audit-log` shows rows "Konto zawieszone" and "Konto odwieszone".
7. `multi-org` project (port 3001): an organization owner viewing members sees "Zawieszony" for a suspended member and no reason text.

Run locally on an isolated Compose project (a distinct project name and ports, see `docs/lessons/parallel-worktrees-need-their-own-ports-and-dirs.md`); the owner's consent is needed for the isolated setup, as for jobs T16.

## T10. Docs, ADR, lesson, release note

**Branch:** `docs/suspension` · **Depends on:** T1..T9 merged · **Versions:** none.

- `docs/adrs/82-account-suspension-uses-the-native-better-auth-ban-and-admin-account-actions-are-audited-commands.md` (next free number at merge; 77 and 79 are reserved) from `docs/adrs/TEMPLATE.md`: decisions D1, D2, D3,
  D3b, D7, D8, D9 with the final answers to Q1..Q17; row in `docs/adrs/README.md`; amendments to ADR-62 (the four `global-admin` commands and `CLOSED_ADMIN_PATHS`) and ADR-61 (the four core events).
- Lesson `docs/lessons/a-ban-deletes-sessions-but-the-cookie-cache-keeps-get-session-answering.md` (front matter `areas: [architecture]`), one line under `### architecture` in `docs/lessons.md`.
- `EXTENSION_POINTS.md` regenerated by `npm run gato -- generate` (no hand edit); `AGENTS.md` Task Router unchanged unless the owner asks (the budget test limits it).
- Release note: the squash commits use `feat(users): ...` and `feat(audit-logs): ...`; the release workflow's changelog carries the wording of spec section 10.
- Docs-site list for the milestone PR to gatojs-docs: users module page (suspension, reset link, sign out everywhere), commands and events reference (four rows each), auth and roles (who may suspend whom, the command-only
  endpoints), multi-org (a ban is global; owners see a badge), upgrade note (direct `/admin/ban-user` and `/admin/set-user-password` calls are refused).
- Follow-up issues (not tasks): per-organization suspension spec (spec section 12); `users.expire-bans` schedule; an opt-in `api-keys` subscriber of `users.banned`; self-service "sign out other devices";
  `revokeSessionsOnPasswordReset`; a sessions list dialog.

## Gates for the whole plan

`npm run verify`, `npm run test:integration` (T2, T3, T4, T5, T6, T8), strict mutation run on every changed source file and `npm run test:mutation:gate`, `gato-code-review`, e2e T9. Never lower the mutation threshold.

## Decisions to flag in the PRs

- The write path is Prisma with a compare-and-set, not the plugin API (spec D3b, Q17).
- The direct better-auth admin endpoints for the four actions are closed for every caller (D7), which changes behavior for any project that calls them.
- `users.send-password-reset` builds its own reset URL (D8) instead of `requestPasswordReset`, to report mail failure.
- Command result messages stay Polish literals (Q14).
- The audit row is filed in the acting admin's active organization (Q15).
