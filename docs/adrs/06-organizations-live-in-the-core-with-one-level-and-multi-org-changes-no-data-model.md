# ADR-06: Organizations live in the core, one level deep; `MULTI_ORG` does not change the data model

**Status:** Accepted
**Date:** 2026-10-26
**Decided by:** the author of the design doc (Jakub was unsure); Jakub confirmed it (handoff of 2026-10-27)

## Context

Seven of fourteen Web Amigos projects with sign-in use organizations. Adding a split of data by organization to a running app costs far more than an `organizationId` column from the start. The UI should still default to a single organization, with no creating of new ones (design doc §3.1).

## Decision

Organizations are in the core: the better-auth `organization` plugin, the models `Organization`, `Member` and `Invitation` (`prisma/schema/organizations.prisma`), and the active organization stored in the session. There is one level: no parent "Tenant" and no organization tree. The data model always allows many organizations, and the `MULTI_ORG` flag (default `false`) changes only flows and permissions:

| Area                                                                                                                             | `MULTI_ORG=false`                                                                | `MULTI_ORG=true`                                           |
| -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Sign-up without invitation (when [ADR-10](10-sign-up-goes-through-a-server-gate-and-is-invitation-only-by-default.md) allows it) | The account joins the oldest organization as `member`.                           | A new organization is created with the account as `owner`. |
| A user creating an organization                                                                                                  | Off (`allowUserToCreateOrganization`).                                           | Allowed.                                                   |
| Organization switcher                                                                                                            | Visible when the account can reach more than one organization.                   | Same.                                                      |
| better-auth endpoints that manage an organization (invitations, members, roles, teams)                                           | Only global `admin` or `superadmin` (`src/shared/lib/auth/single-org-guard.ts`). | By organization role.                                      |
| "Users" page (`users` feature) for organization `owner` and `admin`                                                              | No access.                                                                       | Access, shown in the menu as "Members".                    |

## Rejected alternatives

- A "Tenant" level above the organization, and an organization tree (design doc §3.1).
- Organizations as an optional module (the original v1 scope, design doc §9).

## Consequences

- Switching from `false` to `true` needs no migration.
- Every domain table has `organizationId` even in a single-organization app ([ADR-07](07-domain-queries-filter-by-organization-id-from-get-org-context.md)).

## Enforcement

- The Prisma schema does not depend on `MULTI_ORG`: convention only.
- Both modes: `src/shared/lib/auth/__tests__/access-matrix.test.ts`, `single-org-guard.test.ts` (with a completeness test that lists the `organization` plugin endpoints and requires a guard for each management endpoint), `signup-endpoint.test.ts`, and `src/features/organizations/services/__tests__/organization-isolation.integration.test.ts`.
- E2E in two modes: the `core-auth` (`MULTI_ORG=false`) and `multi-org` (`MULTI_ORG=true`) projects in `playwright.config.ts`, run by `.github/workflows/e2e.yml`.

## Sources

- [Design doc](../specs/2026-10-26-wa-kit-design.md) §3.1 and §9.
