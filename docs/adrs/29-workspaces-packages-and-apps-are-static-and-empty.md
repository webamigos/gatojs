# ADR-29: The `packages/*` and `apps/*` workspaces are static and empty

**Status:** Superseded by [ADR-56](56-workspace-packages-replace-d29.md)
**Date:** 2026-10-28
**Decided by:** Jakub (decision D3 of plan 2)

## Context

Design doc §4.3 expected the `workspaces` field of a project's `package.json` to be generated from modules that bring their own packages (for example a future `worker` in `apps/worker`). No GatoJS module had such a package, and generating `package.json` would be another seam in a managed file ([ADR-31](31-file-hashes-ignore-region-content-and-generated-files-have-no-owner.md)).

## Decision

The root `package.json` had a fixed `"workspaces": ["packages/*", "apps/*"]`, as in plan 1. The directories `packages/` and `apps/` did not exist in GatoJS or in a project. `npm run verify` ran `turbo run test typecheck`, which with no packages ends with exit code 0 (plan 2, D3). A manifest had a `workspaces` field, but no CLI code read it.

## Rejected alternatives

- Generating `workspaces` from manifests (design doc §4.3). The plan gives no reason beyond a static list being enough.

## Consequences

Superseded. `packages/` now holds tool packages and project packages, and `package-lock.json` covers them all; [ADR-56](56-workspace-packages-replace-d29.md) describes the current rule.

## Enforcement

None; superseded.

## Sources

- [Plan 2](../plans/2026-10-27-wa-kit-plan-2-cli.md), decision D3; [design doc](../specs/2026-10-26-wa-kit-design.md) §4.3.
