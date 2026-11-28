# ADR-20: Impersonation depends on the role; `ADMIN_IMPERSONATION`

**Status:** Accepted
**Date:** 2026-10-27
**Decided by:** Jakub (decision 2 in the superadmin spec)

## Context

Impersonation lets you see the app through a given user's eyes, which helps support, but it gives full access to their account. Web Amigos needs it for service, and some clients want their administrator to be able to use it too.

## Decision

Who may impersonate whom is decided by `canImpersonate` in `src/shared/lib/auth/impersonation-policy.ts`:

| Actor \ target                                     | `user` | `admin` | `superadmin` |
| -------------------------------------------------- | ------ | ------- | ------------ |
| `superadmin`                                       | yes    | yes     | no           |
| `admin` with `ADMIN_IMPERSONATION=false` (default) | no     | no      | no           |
| `admin` with `ADMIN_IMPERSONATION=true`            | yes    | no      | no           |
| `user`                                             | no     | no      | no           |

The rule runs in two places on the server: the `admin` role gets the `impersonate` permission in the `admin` plugin only when the flag is on (`createAdminRoles`), and the `before` hook on `/admin/impersonate-user` checks `canImpersonate` with the target's role from the database. The "Sign in as" button shows only for accounts where `canImpersonate` is true, and never for one's own account.

## Rejected alternatives

- `admin` with no impersonation at all (the permission table in the superadmin spec before decision 2).
- Impersonating `admin` and `superadmin` accounts by `admin` (decision 2: "still no for admin and superadmin").

## Consequences

- During impersonation a bar at the top has a "Back to your own account" button.
- The start and end of impersonation are recorded by `logger` through `logImpersonationStartCommand` and `logImpersonationStopCommand`, called by the browser. In production the records are visible only with an OTLP export set ([ADR-15](15-logging-goes-through-opentelemetry-instead-of-pino.md)).

## Enforcement

- A code guard: the `admin` plugin permissions and the `before` hook in `src/shared/lib/auth/index.ts`.
- `src/shared/lib/auth/__tests__/impersonation-policy.test.ts`, `admin-access.test.ts` (`createAdminRoles` with and without the flag), `auth-config.test.ts`, `src/features/users/components/__tests__/user-account-columns.test.tsx`, and `packages/env/src/__tests__/core-env-schema.test.ts` (flag parsing).

## Sources

- The superadmin spec (decision 2; [plan](../plans/2026-10-27-wa-kit-superadmin.md)); `AGENTS.md`, "Auth"; commits `836835b` and `4a6ffcb`.
