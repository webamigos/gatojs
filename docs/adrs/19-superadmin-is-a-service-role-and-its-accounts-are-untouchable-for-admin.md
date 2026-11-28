# ADR-19: `superadmin` is a service role; its accounts are untouchable for `admin`

**Status:** Accepted
**Date:** 2026-10-27
**Decided by:** Jakub (decision 1 in the superadmin spec); the role design was accepted by Jakub

## Context

Web Amigos hands the app over to a client but needs service access during the support period. The administrator on the client's side (the global `admin` role) manages users and must not be able to delete, block or change Web Amigos accounts. Web Amigos decides when its access ends.

## Decision

- The global role `superadmin` is the Web Amigos service. It has everything `admin` has, plus impersonation ([ADR-20](20-impersonation-depends-on-the-role-and-admin-impersonation.md)) and entry into every organization ([ADR-21](21-a-superadmin-enters-any-organization-one-at-a-time-with-no-aggregate-views.md)).
- Only a superadmin can act on a superadmin account. The better-auth `before` hook in `src/shared/lib/auth/index.ts`, for paths in `ADMIN_TARGET_PATHS` and `/admin/create-user`, calls `assertAdminActionAllowed` (`src/shared/lib/auth/admin-access.ts`):
  - a non-superadmin actor acting on a superadmin account (role, ban and unban, removal, password, account data with email, sessions) gets 403 "Only a superadmin can change a service account"; when the target cannot be determined, 403 "No permission for this account";
  - only a superadmin can grant the `superadmin` role;
  - impersonation is decided by a separate rule ([ADR-20](20-impersonation-depends-on-the-role-and-admin-impersonation.md)).
- The hook reads the target's role from the database (`targetRoleOf` in `src/shared/lib/auth/admin-guard.ts`, by `userId` or session token) and the actor's role from the database session, not from the cookie cache.
- Superadmin accounts are visible to `admin` in the list with a "Service (Web Amigos)" label and no actions.
- A superadmin account is created deliberately: `npm run admin:create -- --email <email> --role superadmin`.

## Rejected alternatives

- Only the `user` and `admin` roles, with no override by a superadmin (the original design doc §3.1 in commit `13f3549`, changed by Jakub's decision of 2026-10-27).
- The client removing or changing Web Amigos accounts after the support period (decision 1: only a superadmin cuts Web Amigos access).

## Consequences

- At handover Web Amigos gets a `superadmin` account and the client gets `admin`. After the support period Web Amigos removes its own accounts. The last superadmin cannot delete itself, because better-auth does not let an account delete itself, so it loses its role and memberships and the client's admin removes the remaining account.
- The hook skips calls from server code with no headers and no session, so `admin:create` can create a superadmin through `auth.api.createUser`. The exception applies to every such call, so a command that calls the `admin` plugin API for a signed-in user passes `headers`.
- A superadmin may act on another superadmin's account, except for impersonation.

## Enforcement

- A code guard: the `before` hook in `src/shared/lib/auth/index.ts`.
- `src/shared/lib/auth/__tests__/admin-access.test.ts` (including that `ADMIN_TARGET_PATHS` holds exactly the admin plugin paths that act on a given user), `admin-guard.test.ts`, `auth-config.test.ts` (a real better-auth instance).
- `src/features/users/components/__tests__/user-account-columns.test.tsx` (label, no button), `scripts/lib/__tests__/admin-create.test.ts`.
- The mutation gate covers `src/shared/lib/auth/` ([ADR-26](26-mutation-testing-and-a-gate-for-critical-files.md)).

## Sources

- The superadmin spec (sections "Global roles", "Permissions in the /users panel", "Handing the app to the client", decision 1; a local file, not in the repository; [plan](../plans/2026-10-27-wa-kit-superadmin.md)); `AGENTS.md`, "Auth"; commits `c902661`, `836835b`, `d7d9266`, `4a6ffcb`.
