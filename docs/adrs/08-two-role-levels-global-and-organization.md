# ADR-08: Two role levels: global and per organization

**Status:** Accepted
**Date:** 2026-10-26 (the `superadmin` role was added 2026-10-27, [ADR-19](19-superadmin-is-a-service-role-and-its-accounts-are-untouchable-for-admin.md))
**Decided by:** the author of the design doc (§3.1 and §9)

## Context

A client app has two kinds of permission. Someone manages the accounts of the whole app, and within a company someone else manages its members. One role cannot describe both.

## Decision

- The global role is stored in `user.role` (the better-auth `admin` plugin): `user`, `admin`, `superadmin`. `admin` is the app administrator on the client's side, `superadmin` is the Web Amigos service.
- The organization role is stored in `member.role` (the `organization` plugin): `owner`, `admin`, `member`.
- Constants and types are in `src/shared/lib/auth/roles.ts` (`USER_ROLES`, `ORG_ROLES`). A module's `roles` field narrows access to organization roles, and a global `admin` or `superadmin` (`isGlobalAdmin`) passes every such check.

## Amendment: custom roles

Recorded in [ADR-108](108-organization-roles-are-built-in-roles-plus-static-project-roles-built-on-a-base-and-one-rule-decides-who-may-assign-them.md) (2026-12-21). `member.role` may also hold a project role declared under `organizationRoles` in `src/gato.config.ts`, built on a base (`member` or `admin`). `getOrgContext()` resolves the stored name with `resolveMemberRole` (`src/shared/lib/auth/role-catalog.ts`): `orgRole` is the base, so every check on built-in roles answers for a custom role as for its base, and the new `memberRole` carries the stored name (`"owner"` in service mode). A stored role that is not declared (a removed role, a comma list, an empty value) still narrows to `member` with no grants, and now logs `ORGANIZATION_ROLE_UNKNOWN` once per process and name and records `roleKnown: false` in the dev console. Global roles are unchanged. Tests: `src/shared/lib/auth/__tests__/org-context-member-role.test.ts`, `org-context-member-role.integration.test.ts`, `role-catalog.test.ts`.

## Rejected alternatives

None recorded.

## Consequences

- The name `admin` exists on both levels. In code and conversation say "global `admin`" or "organization `admin`".
- An unknown role value narrows to the lowest: `toUserRole` → `user`, `toOrgRole` → `member`.
- Two functions read the global role: `toUserRole` (exact match) and `roleFromStored` in `src/shared/lib/auth/admin-guard.ts` (splits the value on commas). An account with the role `admin,superadmin` is therefore protected like a superadmin but gets no service mode. The inconsistency is a conscious deferral.

## Enforcement

- `src/shared/lib/auth/__tests__/roles.test.ts`, `permissions.test.ts`, `access-matrix.test.ts`.
- Permissions of global roles in the `admin` plugin are built by `createAdminRoles` (`createAccessControl`) in `src/shared/lib/auth/admin-access.ts`: tests `admin-access.test.ts` and `auth-config.test.ts`.

## Sources

- [Design doc](../specs/2026-10-26-wa-kit-design.md) §3.1 and §9; `AGENTS.md`, "Auth".
