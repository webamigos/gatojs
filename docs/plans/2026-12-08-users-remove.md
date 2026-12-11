# users.remove command: plan

Source request: Patryk Omiotek (ClickUp 86bd913rt), owner decision 2026-12-08, option 1: a `users.remove` command replaces the closed `/admin/remove-user` endpoint (closed in ADR-82 D7 amendment, #301/#302); the handover guide in gatojs-docs already uses `users.remove`. Base: `main` at `59d5275e`. Task mode: strict (`npm run task:mode`).

Integration branch: none.

Status: accepted
Decided by: owner, 2026-12-08 (option 1)

## Findings (read before planning)

- `/admin/remove-user` is closed (`CLOSED_ADMIN_PATHS` in `src/shared/lib/auth/admin-access.ts`); nothing in the product removes a user today.
- better-auth `removeUser` runs `deleteUserSessions` then `deleteUser`, which deletes `session` rows, `account` rows and the `user` row. It does no admin or owner count and cannot hold our advisory lock: the reason the endpoint stays closed.
- What the `user` delete does to the rest (`prisma/schema`): `Member.user` and `Invitation.inviter` are `onDelete: Cascade` (memberships and invitations the user sent are deleted, pending invitations included); `ApiKey.createdBy`, `Upload.uploadedBy` and `AuditLog.user` are `SetNull` (keys, files and history survive, attribution is lost).
- The codebase has **no last-owner protection**: `organization-members.tsx` only hides the remove button on owner rows, and nothing stops a cascade deleting the only `owner` `Member` of an organization. Removing such a user would leave an organization nobody can manage.
- Reusable pieces: `lockAdminSet` and `remainingActiveAdmins` (`last-admin-guard.ts`), `resolveAccountAction` (impersonation, global-admin access, `users.self`, `users.superadmin-target`), the `applyBan` / `applyRole` transaction shape and compare-and-set in `account-write.ts`, `hasSecondaryStorage` (ban refuses when sessions live outside the database).
- Audit subscribers for `users.*` events live in `src/features/audit-logs/services/organization-audit-subscribers.ts` (`users.banned` -> `user.suspended`).

## Decisions

- **D1. Access.** `defineCommand` with `access: "global-admin"`, `runCommand`, `deniedCode: "core.denied"`, key `users.remove`, `failureCode: "users.remove-failed"`, `events: ["users.removed"]`. Service-mode confirmation comes from `runCommand`.
- **D2. Refusals, in this order.** `users.impersonating`, `core.denied` (not a global admin), `users.user-not-found`, `users.self`, `users.superadmin-target` (all from `resolveAccountAction`); then inside the transaction after `lockAdminSet`: `users.last-admin`, then `users.last-owner`. A superadmin may remove an admin or another superadmin, never themselves.
- **D3. Last admin.** When the target is a global admin, `lockAdminSet` then `remainingActiveAdmins(excludeUserId)`; zero remaining refuses. Count and delete share one transaction. The `users.last-admin` text is widened from "suspend or demote" to also cover removal (existing literals in tests change with it).
- **D4. Last owner (recommended, decided).** Refuse with `users.last-owner` when the target is the only `owner` of any organization. Inside the transaction: find the target's `owner` memberships, and for each organization count other `owner` members; any zero refuses. Cascading would orphan the organization, and silently promoting someone else or deleting the organization is a larger, irreversible policy choice. The admin resolves it first (transfer ownership, or delete the organization). `Member` is exempt from the tenant-scope guard, so the read needs no `withoutTenantScope`. Not applicable to superadmin service access (no `Member` row).
- **D5. Write.** Compare-and-set `tx.user.deleteMany({ where: { id, role: <role read>, NOT superadmin unless actor is superadmin } })`; `count === 0` is `users.remove-failed` (user already gone, role changed, or promoted to superadmin meanwhile). `tx.session.deleteMany({ where: { userId } })` runs in the same transaction before the user delete; accounts, memberships and invitations go through the database cascade. Refuse with `users.remove-failed` and an error log when `hasSecondaryStorage()` (cached sessions would outlive the delete), mirroring `users.ban`.
- **D6. Event and audit.** `emit("users.removed", { userId })`, payload `userId` only (no email: PII leaves with the row). The audit-logs subscriber `audit-logs.user-removed` writes action `user.removed`, entityType `user`, entityId `userId`. Event and audit only after commit; none on refusal. Log line `[USERS] account action` with `action: "users.remove"`, `actorUserId`, `userId`.
- **D7. UI.** Out of scope: the command is the contract the handover guide and later UI call. A row action is a follow-up (ClickUp).

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked.
3. `test-reviewer` runs its checklist and `npm run test:mutation:task -- <files>`; `npm run test:mutation:gate`.
4. Gates, as listed in the task.

## Messages and locale

| Key                          | pl                                                                                        | en                                                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `users.remove-failed`        | Nie udało się usunąć użytkownika                                                          | Could not remove the user                                                                                |
| `users.last-owner`           | Nie możesz usunąć jedynego właściciela organizacji. Przekaż własność lub usuń organizację | You cannot remove the only owner of an organization. Transfer ownership or delete the organization first |
| `users.last-admin` (changed) | Nie możesz zawiesić, zdegradować ani usunąć ostatniego aktywnego administratora           | You cannot suspend, demote or remove the last active administrator                                       |

Keys added to `USERS_ERROR_CODES` (`contracts/error-codes.ts`), `ACCOUNT_ACTION_CODES`, and `src/features/users/i18n/{pl,en}.json` under the existing error block.

## Waves

| Wave | Tasks | Notes       |
| ---- | ----- | ----------- |
| 1    | T1    | Single task |

## T1. `users.remove` command

**Branch:** `feat/users-remove-command` · Depends on: none · Status: done (#310)

Versions: `gato/modules/core.json` minor-or-patch bump per release rules (a new command: patch is acceptable as no API break), next free version at merge; do not touch the kit release.

Seams:

- `src/features/users/contracts/user-account.schemas.ts` (or new `user-remove.schemas.ts`): `removeUserSchema = z.object({ userId: z.string().min(1) })`.
- `src/features/users/services/commands/remove-user-command.ts` (new): `removeUserCommand(input: unknown, confirmation?: unknown): Promise<OperationResult<{ userId: string }>>`.
- `src/features/users/services/commands/account-write.ts`: `applyRemove(input: { userId: string; readRole: UserRole; now: Date; actorIsSuperadmin: boolean; targetIsGlobalAdmin: boolean }): Promise<"applied" | "lost-write" | "last-admin" | "last-owner">`.
- `src/features/users/services/commands/last-admin-guard.ts`: `soleOwnerOrganizationCount(tx, userId): Promise<number>`.
- `src/features/audit-logs/services/organization-audit-subscribers.ts`: `users.removed` subscriber; `src/features/users/module.ts` event declaration and command list.
- `src/shared/lib/events` typing for `users.removed` where `users.banned` is declared.
- `src/features/users/contracts/*`, `src/features/users/i18n/{pl,en}.json`: keys above.
- `gato/modules/core.json`: version bump.

### Behaviors

1. Admin A removes plain user U (member of org X with another owner, has 2 sessions, 1 account) -> `{ success: true, data: { userId: "<U>" } }`; `user`, `session`, `account` and `member` rows of U are gone; exactly one `users.removed` event with payload `{ userId: "<U>" }`; one audit row `user.removed`, entityId U.
2. U created an API key and an upload and left audit rows -> after removal `ApiKey.createdById`, `Upload.uploadedById`, `AuditLog.userId` are `null` and the rows remain; invitations U sent are deleted.
3. Admins A and B are the only active admins; A removes B and B removes A concurrently on real Postgres, 8 rounds, each round recreates both -> exactly one `success: true`; the other `{ success: false, error: "Nie możesz zawiesić, zdegradować ani usunąć ostatniego aktywnego administratora" }` (pl) or `"You cannot suspend, demote or remove the last active administrator"` (en); exactly one `users.removed` event; exactly one of A and B exists afterwards and is not suspended.
4. Admins A, B, C active, A removes B -> `success: true`.
5. A removes a plain user while A is the only admin -> `success: true` (guard applies to global-admin targets only). A suspended admin D (no expiry) and lapsed-ban admin C: with only C besides the target, removal succeeds; with only D, `users.last-admin`.
6. A superadmin removes the only other active admin -> `success: true` (superadmin counts); a superadmin removes another superadmin while a third active admin exists -> `success: true`.
7. U is the sole `owner` of org X -> `{ success: false, error: "Nie możesz usunąć jedynego właściciela organizacji. Przekaż własność lub usuń organizację" }` (pl) / `"You cannot remove the only owner of an organization. Transfer ownership or delete the organization first"` (en); U and its sessions still exist; no event, no audit. U is owner of X together with owner O -> success. U owns X alone (last-owner) and is the last admin -> `users.last-admin` wins.
8. Two organizations X and Y; U is sole owner of Y only, X has other owners -> refusal (any organization counts); another user's ownership of Y does not affect U's removal in X (isolation: the owner count is per organization).
9. Compare-and-set: the target row disappears between read and write (deleted by a parallel removal) -> `users.remove-failed` ("Nie udało się usunąć użytkownika" / "Could not remove the user"), no second event; the target is promoted to superadmin between read and write while the actor is an admin -> `users.remove-failed`, user intact.
10. Negative: no session -> `core.denied`; role `user` -> `core.denied`; admin removes self -> `users.self`; admin removes superadmin -> `users.superadmin-target`; superadmin removes self -> `users.self`; unknown userId -> `users.user-not-found`; empty userId -> `core.invalid-input`; superadmin in service mode without confirmation -> "Potwierdź zmianę w trybie serwisowym"; impersonating actor -> `users.impersonating`; secondary storage configured -> `users.remove-failed`, user intact; direct POST `/admin/remove-user` stays 403 "Ta akcja jest dostępna tylko w panelu użytkowników".

### Mutations to kill

- Removing `lockAdminSet` or the count in `applyRemove`, or `> 0` as `>= 0` -> Behaviors 3, 5.
- Running the count before the lock -> Behavior 3 (8 rounds).
- Counting suspended users as active, or an expired ban as suspended -> Behavior 5; dropping `superadmin` from counted roles -> Behavior 6.
- Inverting `targetIsGlobalAdmin` -> Behaviors 3, 5.
- Removing the last-owner check, counting other owners across organizations instead of per organization, counting `admin` members as owners, or checking only the first organization -> Behaviors 7, 8.
- Swapping the order of last-admin and last-owner -> Behavior 7 last case.
- Dropping the compare-and-set `role` or the superadmin `NOT` clause -> Behavior 9.
- Deleting sessions outside the transaction or not at all -> Behavior 1 (sessions gone) and a rollback case in 7 (sessions intact after refusal).
- Emitting the event or audit on refusal, or adding `email` to the payload -> Behaviors 7, 9, 1.
- Dropping the `hasSecondaryStorage` refusal -> Behavior 10.
- Swapping pl/en texts, or removing `users.remove-failed` / `users.last-owner` from `USERS_ERROR_CODES` -> i18n and messages tests.
- Skipping `assertServiceModeConfirmed` (via `runCommand`) -> Behavior 10; removing the `/admin/remove-user` entry from `CLOSED_ADMIN_PATHS` -> its test.

Integration tests (`remove-user-command.integration.test.ts`): real Postgres on its own port, never 5432-5434 or 5441, e.g. `DB_PORT=5467 docker compose -p users-remove up -d db`, `INTEGRATION_DATABASE_URL=postgresql://postgres:postgres@localhost:5467/gato_project_test npm run test:integration -- remove-user`. Unit tests mock only I/O; the audit subscriber gets its own test and an integration check that the audit row exists.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- src/features/users/services/commands/remove-user-command.ts,src/features/users/services/commands/account-write.ts,src/features/users/services/commands/last-admin-guard.ts,src/features/audit-logs/services/organization-audit-subscribers.ts`; `npm run test:mutation:gate`; the `gato-code-review` skill (and `gato-security-review`: destructive account action).

## Versions

`gato/modules/core.json`: next free version at merge. No migration, no env variable, no dependency.

## Docs

- ADR-82: amendment dated on merge (D7: `users.remove` replaces `/admin/remove-user`; D3: removal joins the last-admin guard; last-owner refusal and data effects of removal: cascade for memberships and invitations sent, SetNull for API keys, uploads and audit logs).
- gatojs-docs: the handover guide already names `users.remove`; add the refusals (`users.last-admin`, `users.last-owner`) and the data-effect table; extension-points/events page lists `users.removed`.
- Release note: removal is a command with new error codes; `/admin/remove-user` stays closed.
- Close ClickUp 86bd913rt when merged; open a follow-up for the row action in `/users`.
