# ADR-24: An architecture test requires a session guard and a service-mode confirmation in server entry points

**Status:** Accepted
**Date:** 2026-10-27
**Decided by:** not recorded; the session guard rule was introduced by commit `6d05826`, the service-mode rule by commit `a81b392`

## Context

A server action is a `POST` endpoint that can be called around the UI, and a query reads data for a page. A missing session guard in such a place is a security bug that mutation testing ([ADR-26](26-mutation-testing-and-a-gate-for-critical-files.md)) cannot find: if the guard call is not in the code, there is nothing to mutate (commit `6d05826`).

## Decision

`src/__tests__/server-entrypoints-guard.test.ts` analyses the syntax of files in `src/` (without `__tests__/` and `generated/`) and checks two rules:

1. Every exported function in a file with `"use server"` and in `services/queries/` calls a session guard (`getOrgContext`, `requireModuleAccess`, `getAdminUserOrNull`, `requireUser`, `getCurrentUser`, `getImpersonatedByUserId`, `getSession`) before the first Prisma access. Exceptions are in the `UNGUARDED_ALLOWED` map with a reason.
2. Every exported function in a `"use server"` file that calls `getOrgContext` or `requireModuleAccess` (directly, through a local helper, an import alias or a constant declared in the file) also calls `assertServiceModeConfirmed` before the first Prisma access ([ADR-22](22-service-mode-confirms-in-a-dialog-and-again-in-the-command.md)).

The analyser has its own tests on hostile examples (aliases, `export { x as y }`, a forged confirmation, Prisma hidden in a helper).

## Rejected alternatives

None recorded.

## Consequences

- The test checks only that a guard is called. It does not check roles or the `organizationId` filter ([ADR-07](07-domain-queries-filter-by-organization-id-from-get-org-context.md)).
- The analysis is syntactic and has deliberate limits: it catches mistakes, not deliberate masking. The full list is in `AGENTS.md`, section "Tests".
- An exception to rule 1 is added to `UNGUARDED_ALLOWED` with a reason. The only entry is `getDefaultActiveOrganizationId`, which the `session.create.before` hook calls with the `userId` of the session being created. Rule 2 has no exception map.

## Enforcement

The test runs in `npm test`, so in `npm run verify` and in the `verify` job in `.github/workflows/ci.yml`. The test "exceptions from UNGUARDED_ALLOWED still exist" stops a stale entry.

## Sources

- Commits `6d05826` and `a81b392`; `AGENTS.md`, "Tests".
