# ADR-46: GatoJS is released by a tag `v<version>`; a project fetches it only in its own version

**Status:** Partly superseded by [ADR-54](54-kit-releases-are-cut-by-semantic-release.md): the release and the tag are cut by semantic-release on `main`, not set by a human. Fetching GatoJS in the project's version stands.
**Date:** 2026-10-30
**Decided by:** the release rule: `kit/CLAUDE.md` (author not recorded); Jakub (the annotated tag `v0.1.0` on `76ca2d7`, published on GitHub 2026-10-30)

## Context

`wa add` and `wa list` in a project need GatoJS in the same version the project came from, because they copy a module's files next to the core copied earlier. GatoJS has no package registry ([ADR-28](28-the-cli-ships-as-a-committed-bundle-and-the-kit-is-fetched-by-git-tag.md)), so a git tag identifies the version.

## Decision

`resolveKitSource` (`packages/gato-cli/src/kit/source.ts`) takes the source from `--kit`, then from `WA_KIT_SOURCE`, then from `kitRepo` in `.wa/kit.json`. A remote address (`https://`, `ssh://`, `file://`, `git@`) is shallow-cloned at the project's tag `v<kitVersion>`. A local path must have the same `version` in `kit/kit.json`, otherwise the command fails with both versions. The original rule that a human bumps the version and sets the tag was replaced by [ADR-54](54-kit-releases-are-cut-by-semantic-release.md).

## Rejected alternatives

None recorded.

## Consequences

- Without a tag for the project's version on GitHub the one-liner and `wa add` with the default source fail on fetching. `wa list` catches the source error: it prints the installed modules and `Available: could not fetch the kit (<reason>)` and exits with code 0.
- A local clone is compared only by `version`, not by commit or tag: a clone with uncommitted changes in the same version will be used.
- A project moves to a newer GatoJS version only as a whole, through `wa update` ([ADR-47](47-update-moves-the-whole-project-to-one-kit-version-with-a-three-way-merge-and-conflicts-in-files.md)); `wa add` and `wa list` still accept only GatoJS in the project's version.

## Enforcement

Source version: a code guard (`resolveKitSource`) and tests in `packages/gato-cli/src/kit/__tests__/source.test.ts` (for example "the tag in the clone follows from the project version", "a local kit in version 0.1.0 with a project 9.9.9 ends in an error with both versions"). Setting a tag at release: now the release workflow ([ADR-54](54-kit-releases-are-cut-by-semantic-release.md)).

## Sources

- `kit/CLAUDE.md`, "Składanie i wydanie"; `packages/gato-cli/src/kit/source.ts`; [plan 2](../plans/2026-10-27-wa-kit-plan-2-cli.md), decision D2.
