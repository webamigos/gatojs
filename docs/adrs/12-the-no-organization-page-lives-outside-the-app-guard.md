# ADR-12: The `no-organization` page lives outside the `(app)` guard

**Status:** Accepted
**Date:** 2026-10-26
**Decided by:** the plan 1 executor (ruling R19)

## Context

The `(app)` group layout (`src/app/[locale]/(app)/layout.tsx`) redirects to `/no-organization` on a `NoOrganizationError`. If that page lived in `(app)`, the same layout would redirect it to itself forever.

## Decision

The page is in `src/app/[locale]/no-organization/page.tsx`, outside the `(app)` group, and its address does not change. It checks the context itself and moves to `/dashboard` when the user has an organization. It lists the organizations the user can enter (memberships, and for a superadmin all of them), shows a create-organization form with `MULTI_ORG=true`, and a sign-out button.

## Rejected alternatives

None recorded.

## Consequences

The page has no sidebar and no service-mode bar. The `organizations` module definition lists `/no-organization` in `routePrefixes` with `public: true`.

## Enforcement

- `src/app/[locale]/no-organization/__tests__/page.test.tsx` (redirect to `/dashboard`, organization list) and `src/app/[locale]/(app)/__tests__/layout.test.tsx` (a user without membership is redirected to `/no-organization`, not a 500).
- The location of the page outside `(app)`: convention only.

## Sources

- Ruling R19 in the [plan 1 handoff](../notes/2026-10-26-plan-1-handoff.md).
