# ADR-02: The reference app lives at the repository root; file ownership lives in `.wa/kit.json`

**Status:** Superseded by [ADR-38](38-file-and-dependency-ownership-lives-in-module-manifests-and-a-test-checks-it.md)
**Date:** 2026-10-26
**Decided by:** the author of the design doc (§9); the root location replaced the `app/` subdirectory while plan 1 was planned

## Context

GatoJS has to be developed and tested like an ordinary app, yet split into a core and modules when a project is created. That needs to know which file belongs to which module.

## Decision

GatoJS holds one working reference app with every module, at the repository root, with the same directory layout as a client project. Each module has a manifest with a list of its files (`files`, glob patterns). In plan 1 the manifest lived in `.wa/kit.json` as `modules.core.manifest`, and nothing checked that every file had an owner.

## Rejected alternatives

- Separate module directories instead of one app with ownership manifests.
- The app in an `app/` subdirectory: nested npm workspaces do not work there, and the same layout as the project simplifies copying and updating.

## Consequences

Superseded. After plan 2 the manifests live in `kit/modules/<name>.json`, `.wa/kit.json` of the repository is their copy written by `wa kit sync`, and a test checks that each file and dependency has exactly one owner. The root layout stays in [ADR-38](38-file-and-dependency-ownership-lives-in-module-manifests-and-a-test-checks-it.md).

## Enforcement

None; superseded.

## Sources

- [Design doc](../specs/2026-10-26-wa-kit-design.md) §4.1, §4.2, §6, §7 and §9; [plan 1](../plans/2026-10-26-wa-kit-plan-1-core.md), "Architecture"; rulings R5 and R14 in the [plan 1 handoff](../notes/2026-10-26-plan-1-handoff.md).
