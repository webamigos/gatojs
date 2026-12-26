# ADR-37: Core tests check only the core modules

**Status:** Accepted
**Date:** 2026-10-28
**Decided by:** Jakub (decision D12 of plan 2; discrepancy R56 from the part 1 note)

## Context

Core tests compare the module registry with a literal: the access matrix, the navigation, the sidebar. If they covered the whole registry, every project feature or new GatoJS module would require a change to core files, which [ADR-03](03-modules-never-edit-the-core-they-are-seen-through-generated-files-and-regions.md) forbids.

## Decision

`src/shared/lib/auth/__tests__/access-matrix.test.ts` and `src/shared/lib/modules/__tests__/nav.test.ts` filter the registry to the five core modules from `src/test/core-modules.ts` (`account`, `auth`, `dashboard`, `organizations`, `users`), and `src/shared/components/__tests__/app-sidebar.test.tsx` to the same five keys written in the test. All modules are guarded by a general registry consistency test, `src/shared/lib/modules/__tests__/registry-consistency.project.test.ts` (unique keys and menu addresses, addresses starting with `/`, translations in every language).

## Rejected alternatives

None recorded.

## Consequences

A project feature and a new GatoJS module need no edits to core tests. You test their access and navigation in their own directories.

## Enforcement

The `assemble` job in `.github/workflows/kit.yml`, the step "Project module is registered without editing core tests" (`npm test` after adding the `notes` fixture), and the consistency test in `npm run verify`.

## Sources

- [Plan 2](../plans/2026-10-27-wa-kit-plan-2-cli.md), decision D12; commit `6f4c758`; `AGENTS.md`, "Modules and generated files".
