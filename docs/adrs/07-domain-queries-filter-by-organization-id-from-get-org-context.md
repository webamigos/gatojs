# ADR-07: Domain queries filter by an explicit `organizationId` from `getOrgContext()`, with no Prisma extension that adds it

**Status:** Accepted
**Date:** 2026-10-26
**Decided by:** the author of the design doc (§3.1)

## Context

The data of all organizations sits in one database. A query that omits the organization condition shows one company's data to another's user. Someone has to own that condition: the code of each query, or a layer underneath that adds it automatically.

## Decision

- Every domain table (also in optional modules) has a required, indexed `organizationId`.
- Queries and commands on domain data take `organizationId` from `getOrgContext()` (`src/shared/lib/auth/org-context.ts`) and filter by it explicitly in every Prisma call. Code never reads `activeOrganizationId` from the session itself.
- `getOrgContext()` returns `{ userId, organizationId, orgRole, userRole, serviceMode }`. It reads the session from the database, bypassing the better-auth cookie cache (a copy of the session in a cookie, valid 5 minutes), because the active organization can change on the server. With no session it redirects to `/sign-in`. Without an active organization or without membership in it, it throws `NoOrganizationError` (the superadmin exception is in [ADR-21](21-a-superadmin-enters-any-organization-one-at-a-time-with-no-aggregate-views.md)). It never returns a context without an organization.
- There is no automatic filtering through a Prisma extension. The extension of [ADR-51](51-the-runtime-tenant-guard-throws-member-and-invitation-are-outside-it-and-without-tenant-scope-is-the-only-exit.md) adds nothing: it rejects a query that has no filter.

## Rejected alternatives

- Automatic filtering through a Prisma client extension (design doc §3.1). The source gives no reason.

## Consequences

- The author of each new query writes the filter. Since [ADR-51](51-the-runtime-tenant-guard-throws-member-and-invitation-are-outside-it-and-without-tenant-scope-is-the-only-exit.md), a missing filter on a model with `organizationId` (except `Member` and `Invitation`) fails with `TenantScopeError`. A filter on the wrong organization passes the guard, so every new query and command gets an isolation test with two organizations (`AGENTS.md`).
- A missing organization ends in an error or a redirect, never in an empty filter that would return every organization's data.
- Accounts (`User`) are global, not domain data. The account list for a global admin (`listUserAccountsQuery`) does not filter by organization.

## Enforcement

- `src/__tests__/server-entrypoints-guard.test.ts` requires every exported function in a `"use server"` file and in `services/queries/` to call a session guard before Prisma ([ADR-24](24-an-architecture-test-guards-session-and-service-mode-checks-in-server-entry-points.md)). It does not check that the query filters by `organizationId`.
- `src/features/organizations/services/__tests__/organization-isolation.integration.test.ts` checks isolation on a real Postgres (the `integration` job in `.github/workflows/ci.yml`).
- The mutation gate covers `src/features/organizations/services/` and `src/shared/lib/auth/` ([ADR-26](26-mutation-testing-and-a-gate-for-critical-files.md)).
- A filter in a new query: the runtime guard ([ADR-51](51-the-runtime-tenant-guard-throws-member-and-invitation-are-outside-it-and-without-tenant-scope-is-the-only-exit.md)) for queries through a model delegate. Raw SQL, nested queries, `Member` and `Invitation`: convention and the isolation test the author writes.
- The required indexed `organizationId` on domain tables: convention only.

## Sources

- [Design doc](../specs/2026-10-26-wa-kit-design.md) §3.1; `AGENTS.md` and `CLAUDE.md`, "Data and organizations".
