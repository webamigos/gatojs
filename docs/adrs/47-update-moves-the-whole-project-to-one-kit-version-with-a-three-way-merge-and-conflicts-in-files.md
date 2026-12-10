# ADR-47: `wa update`: the whole project moves to one GatoJS version, with a three-way merge and conflicts in files

**Status:** Accepted
**Date:** 2026-11-03
**Decided by:** Jakub (conflict markers in files, a clean git tree requirement and a `--dry-run` preview; updating the whole project to one GatoJS version; the target version as a required argument); the author of the `wa update` spec (the table of cases for a file, merging `package.json`, hashes from GatoJS content, writing `.wa/kit.json` on conflicts, cloning both versions from the tag, computing the update with the target version's bundle, the first update by the one-liner, rollback on a write error, exit code 1 for files "to decide", no `--force`), approved by Jakub with the spec; the `wa update` plan executor (`diff3` style markers, wording of messages, output format)

## Context

Core and module code reaches a project as plain code ([ADR-39](39-modules-plug-in-through-declarations-and-core-entry-points.md)), and a project fetches GatoJS only in its own version ([ADR-46](46-the-kit-is-released-by-a-v-version-tag-and-a-project-fetches-it-only-in-its-own-version.md)). A fix in GatoJS (a security patch, a change to core or module behaviour) did not reach earlier projects: it had to be carried over by hand, file by file, from a diff between tags. A project also changes GatoJS code like its own, so a plain file swap would destroy local changes.

## Decision

- `wa update <version>` (`packages/gato-cli/src/commands/update.ts`) moves the core and all installed GatoJS modules from `kitVersion` to the tag `v<version>`. The version is required and must be higher (a semver comparison in `packages/gato-cli/src/update/version.ts`); an equal one ends with exit code 0 and no changes.
- For each file there are three sides: the base (tag `v<kitVersion>`) and the GatoJS side (tag `v<version>`), both after placeholder substitution with the project's names, and the project file. A file changed only in GatoJS gets GatoJS's content, one changed on both sides is merged with `git merge-file --diff3`, and a conflict leaves markers in the file. A file deleted in the project does not come back, and a project file on the path of a new GatoJS file is not overwritten. The full table is in `planUpdate` in `packages/gato-cli/src/update/plan.ts`.
- "Project equal to the base" requires equality with the base from the tag and with the hash in `.wa/kit.json`. A file matching the hash but different from the base from the tag (a project assembled from a clone's working tree) is treated as changed in the project.
- `package.json` is merged textually with a base and a GatoJS side rebuilt from manifests ([ADR-30](30-npm-dependencies-have-owners-and-the-project-version-wins-on-a-conflict-in-wa-add.md)); `package-lock.json` is outside the plan and only `npm install` changes it. `.env` is not changed.
- The command starts only on a clean git tree (without `--dry-run`), so the whole run is undone by `git restore . && git clean -fd` (except files ignored by `.gitignore`, for example `node_modules` after `npm install`). The content of each file is built in memory before the first write, and a write error undoes changes as in `wa add` ([ADR-34](34-wa-remove-is-all-or-nothing-and-local-changes-need-force.md)).
- `.wa/kit.json` gets the new version, manifests and hashes of the content of **GatoJS** (not the merged one), also on conflicts. On conflicts `wa generate` and `npm install` are skipped; a conflict or a file "to decide" ends the command with code 1.
- The CLI clones both GatoJS versions from the tag, also from a local path. The update is computed by the target version's bundle: the project's bundle clones the target tag and runs its bundle with the internal option `--from-kit`. A project on `v0.1.0`, whose bundle does not know `update`, is updated the first time with the one-liner from a clone of the target tag. Since then the CLI is also published as `gato-cli` ([ADR-56](56-workspace-packages-replace-d29.md)), and [ADR-59](59-gato-files-are-protected-and-ejected-with-a-reason.md) adds a kit-format check before `update` writes anything.

## Rejected alternatives

- Updating a single module (`wa update <module>`): a project has one `kitVersion`, and `wa add` fetches GatoJS in that version (Jakub's decision: the whole is enough).
- A default "latest version" (Jakub's decision: the version is an argument).
- Picking single fixes (cherry-pick); a single file is undone with `git restore <file>`.
- A separate `wa diff` from the design doc: `--dry-run` plays its role.
- A `--force` overwriting local changes: a conflict is a place for a manual merge.
- Computing the plan with the project's bundle: an older bundle does not know the rules of a newer version (the list of files with regions, schemas, how `package.json` is built, the generator).
- Data migrations shipped by GatoJS, as in `ng update`: GatoJS commits no migrations ([ADR-13](13-the-kit-commits-no-migrations-and-the-project-does.md)); the command only suggests `npx prisma migrate dev --name kit-<version>`.

## Consequences

- After `wa update` you review `git diff`, resolve markers and files "to decide", run `npm run wa -- generate` and `npm install` (on conflicts), create a migration and complete `.env`.
- Exit code 1 does not always mean "nothing changed": on a conflict or a file "to decide" the changes are written and `.wa/kit.json` already has the new version.
- A module removed or renamed in GatoJS, and new `requires`, stop the command before any change. `wa add` adds a missing module only when it exists in the project's GatoJS version, so a module that appears only in the target version blocks `wa update`. A release should not add to an existing module a `requires` on a module that is new in the same release.
- A GatoJS release must have a tag for both versions: the project's base and the target ([ADR-46](46-the-kit-is-released-by-a-v-version-tag-and-a-project-fetches-it-only-in-its-own-version.md)).

## Enforcement

CLI gate: `packages/gato-cli/src/commands/__tests__/update.test.ts`, `update-rollback.test.ts` and `update-source.test.ts`, and `packages/gato-cli/src/update/__tests__/` (`plan.test.ts`, `merge.test.ts`, `snapshot.test.ts`, `version.test.ts`) on GatoJS repositories with tags created in the test. `src/update/` and `src/commands/` are on the `critical` list in `packages/gato-cli/mutation-gate.json`. The clean-tree requirement and the ban on lowering the version: code guards (`assertCleanTree`, `checkVersions`).

## Sources

- The [`wa update` spec](../specs/2026-11-03-wa-update-design.md) (§12: the split of decisions between Jakub and Claude); the [`wa update` plan](../plans/2026-11-03-wa-update.md); commits `de54292..cdf13ba`.

## Amendment (modules required by installed modules, 2026-12-09)

Recorded in [ADR-91](91-object-storage-is-its-own-module-and-uploads-is-the-organization-file-feature-built-on-it.md). `gato update` installs a module that an installed module newly `requires` and the project lacks (the plan shows an `Installing module` line; `--dry-run` writes nothing). The consequence above that a release should not add `requires` on a module new in the same release is retired.
