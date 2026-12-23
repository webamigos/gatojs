# ADR-21: A superadmin enters any organization, always one at a time, with no aggregate views

**Status:** Accepted
**Date:** 2026-10-27
**Decided by:** Jakub (decision 3 in the superadmin spec); the model "entry into any organization" was accepted by Jakub

## Context

The Web Amigos service must see and fix client data in each of its organizations, also one it is not a member of. A "data of all organizations at once" view would have to be designed separately by every module, and each such view is a chance to leak data between organizations. In another Web Amigos project an admin without an active organization received the data of all organizations, because a missing context disabled the filter.

## Decision

- A superadmin can set any existing organization as active. The switcher shows all organizations sorted by name (`getSwitchableOrganizationsQuery`; the query also returns `isMember`, which no component shows). The choice is stored by `enterOrganizationCommand` (`canEnterOrganization`: superadmin → the organization exists; others → membership).
- `getOrgContext()` for a superadmin with no membership in an existing active organization returns `orgRole: "owner"` and `serviceMode: true` ([ADR-22](22-service-mode-confirms-in-a-dialog-and-again-in-the-command.md)). With membership it returns the membership role and `serviceMode: false`.
- Data is always read in the context of one organization with an `organizationId` filter ([ADR-07](07-domain-queries-filter-by-organization-id-from-get-org-context.md)). A superadmin with no active organization, or with one missing from the database, gets `NoOrganizationError`, never an empty filter.
- A superadmin with no memberships gets the oldest organization as active after sign-in (`getDefaultActiveOrganizationId`), so with `MULTI_ORG=false` they enter the only organization.
- The global `admin` role does not have these permissions: without membership in the active organization it gets `NoOrganizationError`.

## Rejected alternatives

- Aggregate views with the data of all organizations at once.
- A filter disabled by a missing context, as in an earlier Web Amigos project (a "do not carry over" risk in the superadmin spec).
- Entry through a separate organization page instead of a switcher, as in an earlier Web Amigos project.
- No "all organizations" view and no override by a superadmin (the original design doc §3.1 in commit `13f3549`).

## Consequences

- The rule of [ADR-07](07-domain-queries-filter-by-organization-id-from-get-org-context.md) and the isolation tests apply unchanged to a superadmin.
- `getSwitchableOrganizationsQuery` reads the role for the list from the database (since 2026-12-23, [ADR-109](109-the-session-and-the-organization-context-are-read-once-per-request.md)), so an account that lost the `superadmin` role stops seeing the names of all organizations at the next render. Entering an organization is checked on fresh data.

## Enforcement

- A code guard: `getOrgContext()` and `canEnterOrganization` (`src/features/organizations/services/organization-access.ts`).
- `src/shared/lib/auth/__tests__/org-context.test.ts`, `src/features/organizations/services/commands/__tests__/enter-organization-command.test.ts`, `src/features/organizations/services/queries/__tests__/switchable-organizations-query.test.ts` and `default-organization-query.test.ts`.
- `src/features/organizations/services/__tests__/organization-isolation.integration.test.ts` (the `integration` job in `.github/workflows/ci.yml`).
- No aggregate views in new code: convention only.

## Sources

- The superadmin spec (decision 3, sections "Superadmin and organizations" and "The pattern of an earlier Web Amigos project"; [plan](../plans/2026-10-27-wa-kit-superadmin.md)); `AGENTS.md`, "Auth"; commit `270a171`.
