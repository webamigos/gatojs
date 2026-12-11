# Last active admin guard: plan

Source request: Patryk Omiotek (ClickUp 86bd8v866; ADR-82 D3 "known limit"): two admins banning each other at the same moment both commit and the app is left with no active admin. Base: `main` at `1253453f`. Task mode: strict (`npm run task:mode`).

Integration branch: none.

Status: accepted
Decided by: owner, 2026-12-07

## Findings (read before planning)

- There is **no last-admin count today**. `users.ban` only refuses self and requires the actor to be a live admin when the command starts (`resolveAccountAction`, ADR-82 D3). The "last-admin error" the request mentions does not exist yet: this plan adds it (`error-last-admin`).
- The ban write is ours, not better-auth's: `applyBan` in `src/features/users/services/commands/account-write.ts` runs `prisma.$transaction` with a compare-and-set `tx.user.updateMany` plus `tx.session.deleteMany`. Each racing ban updates a different user row, so READ COMMITTED never makes them conflict.
- Set-role has the same race, and worse: `/admin/set-role` and `/admin/remove-user` are open better-auth endpoints (`ADMIN_TARGET_PATHS` in `src/shared/lib/auth/admin-access.ts`, only the ban/unban/revoke/set-password paths are in `CLOSED_ADMIN_PATHS`). They have no admin-count check at all, and a `before` hook cannot hold a transaction lock across the later better-auth write.

## Decision

**D-lock (decided: option a): serialize "count active admins + write" with a transaction-scoped Postgres advisory lock. **

| Option                                                                                                                     | Verdict                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (a) `pg_advisory_xact_lock(<fixed key>)` as the first statement inside the existing `$transaction`, then count, then write | Recommended. One extra statement via `tx.$executeRaw`; works with Prisma interactive transactions; released automatically at commit or rollback; a single key taken first by every writer means no lock-ordering deadlock; does not touch tenant-scope (raw call, no model query; the count reads `User`, which has no `organizationId`). Only admin-affecting writes contend, so the cost is negligible. |
| (b) SERIALIZABLE with retry                                                                                                | Rejected: the retry loop must wrap `$transaction` and `runCommand` events (emit only after commit), serialization failures surface as P2034 under load, and the count predicate lock is broader than needed.                                                                                                                                                                                              |
| (c) `SELECT ... FOR UPDATE` on admin rows                                                                                  | Rejected: locks only rows that exist at read time, two writers locking rows in different order can deadlock (A locks A then B, B locks B then A), and a promoted user is not covered.                                                                                                                                                                                                                     |
| (d) deferred constraint trigger on `User`                                                                                  | Not now: covers every write path (also better-auth set-role), but needs a raw-SQL migration, error mapping from a DB exception, and role is a comma-separated string. Revisit if more write paths appear.                                                                                                                                                                                                 |

Definitions: an **active admin** is a user whose stored role contains `admin` or `superadmin` (`roleFromStored` is admin or superadmin) and who is not suspended at `now` (`isSuspended`, ADR-82 D2). Decided: `superadmin` service accounts count as active admins (a service account can restore access), and `admin:create` stays the recovery path.

Rule: inside the lock, a write that would suspend or demote a global admin is refused when no other active admin remains after it.

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked.
3. `test-reviewer` runs its checklist and `npm run test:mutation:task -- <files>`; `npm run test:mutation:gate`.
4. Gates, as listed in each task.

## Messages and locale

| Key                | pl                                                                      | en                                                         |
| ------------------ | ----------------------------------------------------------------------- | ---------------------------------------------------------- |
| `error-last-admin` | Nie możesz zawiesić ani zdegradować ostatniego aktywnego administratora | You cannot suspend or demote the last active administrator |

`error-last-admin` is added to `USERS_MESSAGE_KEYS` and `ACCOUNT_ACTION_MESSAGES` (`src/features/users/contracts/user-suspension.messages.ts`) and to `src/features/users/i18n/{pl,en}.json`.

## Waves

| Wave | Tasks | Notes                                                                                               |
| ---- | ----- | --------------------------------------------------------------------------------------------------- |
| 1    | T1    | Ban path, the reported race, shared lock helper                                                     |
| 2    | T2    | set-role through a command that reuses the helper, plus `/admin/remove-user` closed (stays in this plan) |

## T1. Guard the last active admin in `users.ban`

**Branch:** `fix/ban-last-active-admin` · Depends on: none · Status: done (#301)

Versions: `gato/modules/core.json` patch bump, next free version at merge (fix; do not touch the kit release, semantic-release owns it).

Seams:

- `src/features/users/services/commands/last-admin-guard.ts` (new): `lockAdminSet(tx: Prisma.TransactionClient): Promise<void>` (runs `pg_advisory_xact_lock` with a named constant key) and `remainingActiveAdmins(tx: Prisma.TransactionClient, input: { excludeUserId: string; now: Date }): Promise<number>`.
- `src/features/users/services/commands/account-write.ts`: `applyBan` input gains `targetIsGlobalAdmin: boolean`; result becomes `"applied" | "lost-write" | "last-admin"`. Order inside the `$transaction`: `lockAdminSet`, then (when the target is a global admin) `remainingActiveAdmins`, then the existing compare-and-set write and session purge.
- `src/features/users/services/commands/ban-user-command.ts`: maps `"last-admin"` to `error-last-admin`; no event, no log line, no `revalidatePath` on refusal.
- `src/features/users/contracts/user-suspension.messages.ts`, `src/features/users/i18n/{pl,en}.json`: the new key.
- `gato/modules/core.json`: version bump.

### Behaviors

1. Admins A and B (the only active admins), A bans B and B bans A concurrently on real Postgres, 8 rounds, each round resets both -> exactly one result has `success: true`; the other is `{ success: false, error: "Nie możesz zawiesić ani zdegradować ostatniego aktywnego administratora" }` (pl request) or `"You cannot suspend or demote the last active administrator"` (en request); exactly one `users.banned` event; exactly one of A and B has `banned: true`; the other is still active.
2. Admins A, B and C active, A bans B -> `success: true`, `banned: true` on B.
3. A (admin) bans a plain `user` while A is the only admin -> `success: true` (the guard applies to global-admin targets only).
4. A superadmin bans the only other active admin B; the superadmin is active -> `success: true` (superadmin counts as an active admin).
5. C is suspended with `banExpires` in the past (lapsed), A bans B -> `success: true`, because lapsed C counts as an active admin.
6. A was suspended by a committed ban just before A's write (A is no longer active); C is suspended with no expiry; A's ban of B (the only active admin) reaches the write -> `error-last-admin`, B unchanged, B's sessions intact, no event.
7. Negative: no session -> `error-denied`; role `user` -> `error-denied`; `User` is global (no `organizationId`), so there is no isolation case; a superadmin in service mode without confirmation -> "Potwierdź zmianę w trybie serwisowym"; invalid input -> `error-invalid-input`; self -> `error-self` (unchanged order: self refusal precedes the guard).
8. Existing behaviors (already suspended -> `error-already-suspended`, superadmin target by admin -> `error-superadmin-target`) keep their literals; the same-target concurrency test stays green.

### Mutations to kill

- Removing the `lockAdminSet` call -> Behavior 1 yields two successes in some round.
- Removing the `remainingActiveAdmins` check or comparing `> 0` as `>= 0` -> Behaviors 1 and 6 fail.
- Counting suspended users as active (dropping the `banned` / `banExpires` filter) -> Behavior 6 fails; treating an expired ban as suspended -> Behavior 5 fails.
- Dropping `superadmin` from the counted roles -> Behavior 4 fails.
- Checking the guard only when the target is not an admin (inverting `targetIsGlobalAdmin`) -> Behaviors 1 and 3 fail.
- Running the count before the lock -> Behavior 1 fails (needs enough rounds; the test uses 8).
- Emitting the event or the log line on `"last-admin"` -> Behavior 6 fails.
- Swapping the pl/en texts of `error-last-admin` -> the i18n test fails.

Integration test (`ban-unban-commands.integration.test.ts`, new `describe`): real Postgres on its own port, never 5432-5434 or 5441. Locally: `DB_PORT=5466 docker compose -p last-admin up -d db`, then `INTEGRATION_DATABASE_URL=postgresql://postgres:postgres@localhost:5466/gato_project_test npm run test:integration -- ban-unban`.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- src/features/users/services/commands/account-write.ts,src/features/users/services/commands/last-admin-guard.ts,src/features/users/services/commands/ban-user-command.ts`; `npm run test:mutation:gate`; the `gato-code-review` skill.

## T2. Guard demotion and removal (set-role, remove-user)

**Branch:** `fix/set-role-last-active-admin` · Depends on: T1 · Status: done (#302)

Versions: `gato/modules/core.json` patch bump, next free version at merge.

A `before` hook cannot keep the lock across better-auth's own write, so the endpoint cannot be guarded in place. Approach (decided): a `users.set-role` command through `runCommand` that writes the role with `tx.user.updateMany` after `lockAdminSet`, and `/admin/set-role` joins `CLOSED_ADMIN_PATHS` (ADR-82 D7 pattern; upgrade note). `/admin/remove-user` has no caller in the product; decided: it is closed too (it joins `CLOSED_ADMIN_PATHS`), in the same ADR amendment. T2 stays in this plan.

Seams:

- `src/features/users/services/commands/set-user-role-command.ts` (new): `setUserRoleCommand(input: unknown, confirmation?: unknown): Promise<OperationResult<{ userId: string; role: UserRole }>>`.
- `src/features/users/services/commands/account-write.ts`: `applyRole(input)` using the T1 helper.
- `src/shared/lib/auth/admin-access.ts`: `CLOSED_ADMIN_PATHS` adds `/admin/set-role` and `/admin/remove-user`.
- Contracts, schema, i18n and the module's command list as T1.

### Behaviors

1. Admins A and B only, A sets B to `user` and B sets A to `user` concurrently, 8 rounds -> exactly one `success: true`, the other `error-last-admin` with the T1 literals (pl and en); exactly one admin remains.
2. A demotes B while C is also an active admin -> `success: true`, B's stored role is `user`.
3. Admin tries to grant `superadmin` -> `error-superadmin-target`-style refusal unchanged from `assertAdminActionAllowed` ("Rolę superadmin może nadać tylko superadmin" on the direct endpoint).
4. Negative: no session -> `error-denied`; role `user` -> `error-denied`; self-demotion -> `error-self`; service mode without confirmation -> "Potwierdź zmianę w trybie serwisowym"; direct POST to `/admin/set-role` -> forbidden "Ta akcja jest dostępna tylko w panelu użytkowników"; a direct POST to `/admin/remove-user` -> `403` with the same message, like the other closed paths.

### Mutations to kill

- Removing `lockAdminSet` or the count in `applyRole` -> Behavior 1 fails.
- Removing `/admin/set-role` or `/admin/remove-user` from `CLOSED_ADMIN_PATHS` -> Behavior 4 (direct POST) fails.
- Treating a demotion to `admin` (no change in adminness) as a loss of an admin -> a Behavior 2 variant (admin to admin) fails.

Gates: as T1.

## Versions

Core patch only: `gato/modules/core.json` next free patch version at merge for T1, and the next one for T2. No migration, no new env variable, no new dependency.

## Docs

- ADR-82 D3: replace the "known limit" sentence with the shipped guard (advisory lock, definition of active admin, `error-last-admin`) as an amendment dated on merge; the `users.set-role` and closed endpoint note goes to D7 when T2 ships.
- Close ClickUp 86bd8v866 when T1 merges.
- Add a lesson only if the mutation run shows a surprising gap.

## DX note

The concurrent test needs a real Postgres. Contributors run `npm run dev:local` for the stack and the integration run reuses the same database settings; the plan's own port (5466) is for an isolated local check and nothing in the repository hardcodes it.
