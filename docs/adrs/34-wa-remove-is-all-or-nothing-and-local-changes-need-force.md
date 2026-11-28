# ADR-34: `wa remove` is "all or nothing"; local changes need `--force`

**Status:** Accepted
**Date:** 2026-10-28
**Decided by:** Jakub (decision D9 of plan 2)

## Context

GatoJS code in a project is ordinary code that the project may change ([ADR-39](39-modules-plug-in-through-declarations-and-core-entry-points.md)). Removing a module must not delete such changes silently.

## Decision

`remove` (`packages/gato-cli/src/commands/remove.ts`), before it removes anything:

1. refuses to remove the core, a project module, an uninstalled module, and a module required by another GatoJS or project module;
2. checks that every file in the module's `files` lies inside the project, also after resolving symbolic links ("Path outside the project: <file>");
3. compares the hashes of all existing module files with `.wa/kit.json` ([ADR-31](31-file-hashes-ignore-region-content-and-generated-files-have-no-owner.md)). If even one file changed, without `--force` it removes nothing, lists the changed files and exits with code 1.

Only then does it remove the files and empty directories, the dependencies ([ADR-30](30-npm-dependencies-have-owners-and-the-project-version-wins-on-a-conflict-in-wa-add.md)) and the entry in `.wa/kit.json`, run `wa generate` and `npm install` (unless `--no-install`) and print the hint `npx prisma migrate dev --name remove-<module>`.

## Rejected alternatives

None recorded.

## Consequences

- "All or nothing" applies to the check before removal. An error during removal undoes nothing; a partial state is finished by running `wa remove` again.
- `--force` also removes changed files. Move changes you want to keep first.
- A module file that no longer exists on disk does not count as changed.
- `wa remove` does not remove data: the module's tables disappear only after a migration, and files in S3 storage stay.

## Enforcement

CLI gate: tests in `packages/gato-cli/src/commands/__tests__/remove.test.ts`, for example "a changed file without --force ends in an error and does not change the project" and "a change to a module file with --force removes the module despite the changes".

## Sources

- [Plan 2](../plans/2026-10-27-wa-kit-plan-2-cli.md), decision D9; commit `b2128d9`.
