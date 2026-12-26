# ADR-31: File hashes ignore region content; `package.json` and `package-lock.json` are managed; generated files have no owner

**Status:** Accepted
**Date:** 2026-10-28
**Decided by:** Jakub (decision D5 of plan 2)

## Context

`wa remove` must refuse to delete a file changed locally ([ADR-34](34-wa-remove-is-all-or-nothing-and-local-changes-need-force.md)), so a project must remember what each copied file looked like. But some files are changed by automation: `wa generate` rewrites `wa:*` regions, and `package.json` and the lockfile are changed by CLI commands and `npm install`.

## Decision

- `wa create` and `wa add` record in the project's `.wa/kit.json`, in a module's `files` field, the SHA-256 of each copied file (`fileHash` in `packages/gato-cli/src/assemble/hash.ts`).
- In files with regions (`REGION_FILES` in `packages/gato-cli/src/generate/targets.ts`) the hash is computed from the content without the lines between markers (`stripRegions`), so a `wa generate` run does not change the hash.
- Files in `managedFiles` in `kit/kit.json` (`package.json`, `package-lock.json`) get a `managed` marker in `files` instead of a hash.
- Files in `generatedFiles` in `kit/kit.json` (the generated files, [ADR-04](04-generated-files-are-committed-and-byte-equal-to-the-generator-output.md)) belong to no manifest and have no hash: `wa create` generates them instead of copying.

## Amendment: the project owns the env examples

Recorded on 2026-12-26 (core 0.100.0, decided by the owner). `managedFiles` in `gato/gato.json` also has `.env.example` and `.env.selfhost.example`, so a project sets its own defaults there without an eject.

- `gato doctor --files` and the `protect-gato-files` hook ignore changes in both files. `gato update` still merges new variables into them, and reports a conflict when the project and GatoJS changed the same or neighbouring lines.
- The part between `gato:modules:start` and `gato:modules:end` still belongs to `gato generate`, which overwrites it. A project's default for a module's variable goes below `gato:modules:end`: the last value of a repeated name wins.
- `gato update` removes the `ejected` entries of files that are managed in the target version, also when the update ends in a conflict, and prints one line per file.
- Tests of the values that GatoJS ships are in `scripts/gato/__tests__/`, which projects do not get. The tests a project gets check that the files are valid for its installed modules and mail transports, and that `.env.example` has `TARGET_ENV=local`.

This replaces the mention of `.env.example` under "Consequences". Tests: `packages/gato-cli/src/commands/__tests__/update-managed-env-example.test.ts` and `scripts/gato/__tests__/project-owns-env-example.test.ts`. Plan: [a smoother first run](../plans/2026-12-26-first-project-run.md), T3.

## Rejected alternatives

None recorded. Merging changes in managed files during a GatoJS update was left for later by plan 2; `wa update` does it ([ADR-47](47-update-moves-the-whole-project-to-one-kit-version-with-a-three-way-merge-and-conflicts-in-files.md)), comparing files with the same hash.

## Consequences

- All files in `REGION_FILES` belong to `core`, and the core cannot be removed. For the files of a removed module, every byte change counts.
- A change outside a region in `.env.example`, `docker-compose.yml`, `.github/workflows/ci.yml` or the core schema counts as a local change of a core file.

## Enforcement

CLI gate: `packages/gato-cli/src/assemble/__tests__/hash.test.ts` and, in `packages/gato-cli/src/commands/__tests__/remove.test.ts`, the tests "a change only in the content of a wa:* region does not count as a change" and "a change outside a region in a regions file counts as a change".

## Sources

- [Plan 2](../plans/2026-10-27-wa-kit-plan-2-cli.md), decision D5; commit `d3bbfce`.
