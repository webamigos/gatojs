# ADR-11: Pages are protected by `requireModuleAccess` from the registry; navigation is not protection

**Status:** Accepted
**Date:** 2026-10-26
**Decided by:** the plan 1 executor (ruling R21, a fix after review); Jakub (access matrix decisions 1 and 3)

## Context

The sidebar hides pages the user cannot open, but a page address can be typed by hand. The `(app)` group layout checks only the session and the active organization, not access to a specific page.

## Decision

- Every feature page in `(app)` calls `requireModuleAccess(key)` (`src/shared/lib/auth/require-module-access.ts`) with the key of its module definition. The function takes the context from `getOrgContext()`, finds the definition by `key` in the registry (`clientModules`) and checks access with the same `canAccessModule` as the menu ([ADR-05](05-a-module-definition-is-client-safe-data.md)).
- No access, and a key missing from the registry, end in `notFound()` (a 404 page). No active organization redirects to `/no-organization` ([ADR-12](12-the-no-organization-page-lives-outside-the-app-guard.md)), no session to `/sign-in`.
- The registry `requireModuleAccess` reads already applies the project configuration in `src/gato.config.ts` (a project file that `gato create` writes; the kit repo has none): a module disabled there ends in `notFound()`, and an access policy overridden there (for example `users` restricted to `owner`) replaces the module default ([ADR-60](60-project-configuration-is-applied-by-the-generated-registries.md)).
- A server action is a separate `POST` endpoint and does not pass through a layout or a page, so each one checks permissions itself.

## Rejected alternatives

- Protection by hiding the entry in navigation (R21: "nav hiding is not protection").

## Consequences

- A global `admin` without membership in the active organization also lands on `/no-organization` (decision 1 in `access-matrix.test.ts`). Only a `superadmin` gets in without membership ([ADR-21](21-a-superadmin-enters-any-organization-one-at-a-time-with-no-aggregate-views.md)).
- `canAccessPath` (a check by path) exists in `src/shared/lib/auth/permissions.ts` and has tests, but production code does not call it. Only `requireModuleAccess` protects a route.

## Enforcement

- A code guard: `requireModuleAccess` in every feature page under `src/app/[locale]/(app)/`.
- `src/shared/lib/auth/__tests__/require-module-access.test.ts` and `access-matrix.test.ts`, plus `require-module-access-gato-config.test.ts` for disabled modules and overridden policies; the page test `src/app/[locale]/(app)/users/__tests__/page.test.tsx`.
- Session checks in server actions: `src/__tests__/server-entrypoints-guard.test.ts` ([ADR-24](24-an-architecture-test-guards-session-and-service-mode-checks-in-server-entry-points.md)). The test does not check roles.
- That a new page calls `requireModuleAccess`: convention only; no test walks the pages.

## Sources

- Ruling R21 in the [plan 1 handoff](../notes/2026-10-26-plan-1-handoff.md); commit `48e7f6e`; `AGENTS.md`, "Data and organizations".
