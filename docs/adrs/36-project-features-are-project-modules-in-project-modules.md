# ADR-36: Project features are project modules in `projectModules`

**Status:** Accepted
**Date:** 2026-10-28
**Decided by:** Jakub (decision D11 of plan 2; discrepancy R3 from the part 1 note)

## Context

A feature written for one client needs an entry in the module registry, because without it there is no navigation, `requireModuleAccess` does not know its key, and its translations do not load. The `modules` section of `.wa/kit.json` describes code from GatoJS, though: versions, hashes, and what `wa add`, `wa remove` and updates may change.

## Decision

A project feature has an entry in a separate section `projectModules`: `{ "<x>": { "manifest": <manifest> } }`, with no entry version and no hashes. The manifest has the same schema as `kit/modules/<x>.json`, so promoting a feature to GatoJS is moving the manifest and the files.

- `wa generate` registers project modules after GatoJS modules, alphabetically (`registeredModules` in `packages/gato-cli/src/manifest/kit-state.ts`), through the same seams: registry, relations, env, compose, CI steps.
- `readKitState` checks that the key equals `name`, the name does not repeat in `modules`, modules in `requires` are installed, and `files` contains a pattern starting with `src/features/<x>/`.
- `wa remove` refuses to remove a project module, `wa add` refuses a GatoJS module of the same name, and `wa kit sync` rewrites `projectModules` unchanged.

## Rejected alternatives

- A project feature entry in `modules`, as a workaround described in the first version of the tutorial (discrepancy R3 of part 1).

## Consequences

- Moving an entry from `projectModules` to `modules` after a feature is promoted to GatoJS is done by hand.
- The generator skips without an error a pattern with braces (`src/features/{a,b}/**`) and a pattern of a directory that does not exist (rulings R14 and R5). In `projectModules` nothing reports it; in GatoJS manifests the ownership test does ([ADR-38](38-file-and-dependency-ownership-lives-in-module-manifests-and-a-test-checks-it.md)).

## Enforcement

- CLI gate: `packages/gato-cli/src/manifest/__tests__/kit-state.test.ts`, `packages/gato-cli/src/commands/__tests__/remove.test.ts`, `add.test.ts`, `kit-sync.test.ts`.
- The `assemble` job in `.github/workflows/kit.yml`, the step "Project module is registered without editing core tests" (the fixture `packages/gato-cli/src/__tests__/fixtures/project-module/`).

## Sources

- [Plan 2](../plans/2026-10-27-wa-kit-plan-2-cli.md), decision D11; commit `1f1ec7f`; `AGENTS.md`, "Modules and generated files".
