# ADR-30: npm dependencies have owners like files; a project's `package.json` is the sum of manifests; on a conflict in `wa add` the project's version wins

**Status:** Accepted
**Date:** 2026-10-28
**Decided by:** Jakub (decision D4 of plan 2); comparing dependencies per section and the version conflict warning were added by the "drobiazgi" fix plan (tasks 3 and 4), whose author the sources do not record

## Context

A project with only the core should not install dependencies of modules it does not have, and `wa remove` must know which packages it may remove from `package.json`. Without a recorded owner of a dependency this cannot be decided.

## Decision

- Each manifest lists its `dependencies` and `devDependencies` as `name → version`. `kit/modules/core.json` lists all core dependencies.
- In GatoJS every dependency in the root `package.json` has an owner that declares it in the same section and the same version ([ADR-38](38-file-and-dependency-ownership-lives-in-module-manifests-and-a-test-checks-it.md)).
- `wa create` writes into the project's `package.json` the sum of the dependencies of the chosen manifests, sorted by name (`projectPackageJson`).
- `wa add` appends the module's dependencies (`addDependencies`). When the project already has the dependency at another version in the same section, the project's version stays and the CLI prints a warning (`dependencyConflicts`).
- `wa remove` removes the module's dependencies that no remaining GatoJS or project module declares (`removeDependencies`).

## Rejected alternatives

None recorded. The plan consciously accepted the cost: upgrading a dependency in GatoJS is a change to `package.json` and to the owner's manifest.

## Consequences

- When upgrading a dependency in GatoJS, change it in `package.json` and in the owner's manifest; the ownership test does not let you forget.
- The warning in `wa add` does not stop the command. You check the module's compatibility with the project's version yourself.
- A dependency the project has in a different section than the module is not a conflict: it goes into both sections with no warning.
- `wa remove` removes a module's dependency even when the project had it earlier or changed its version, unless another manifest (including `projectModules`, [ADR-36](36-project-features-are-project-modules-in-project-modules.md)) declares it.

## Enforcement

- The CLI gate and the `cli` job in `.github/workflows/kit.yml`: the test "every file and every dependency has exactly one owner" in `packages/gato-cli/src/kit/__tests__/ownership.test.ts`.
- `packages/gato-cli/src/assemble/__tests__/package-json.test.ts` and `packages/gato-cli/src/commands/__tests__/add.test.ts` (conflict warnings).
- In a client project nothing checks that `package.json` agrees with the manifests: the ownership test does not reach a project.

## Sources

- [Plan 2](../plans/2026-10-27-wa-kit-plan-2-cli.md), decision D4; the ["drobiazgi" plan](../plans/2026-10-28-wa-kit-cli-drobiazgi.md), tasks 3 and 4.
