# ADR-105: gato new scaffolds project building blocks from templates in the CLI bundle

**Status:** Accepted
**Date:** 2026-12-18
**Decided by:** an agent with the owner (gato new spec and plan, `docs/plans/2026-12-18-gato-new-scaffolding.md`)

## Context

A new feature in a GatoJS project meant copying a module, a model, a query, a command and a page by hand from the `notes` guide. Every copy carried the same hard rules (an `organizationId` filter, `getOrgContext()`, `assertServiceModeConfirmed`, native uuid ids, i18n in every locale, a `projectModules` entry), and a slip in any of them failed an architecture test late or, worse, passed unnoticed. Agents repeated the same boilerplate on every task. Nothing yet said where such boilerplate is generated or what a generator may not do.

## Decision

`gato new <kind> <args>` creates the building blocks of a project feature from templates that live in the CLI bundle (`packages/gato-cli/src/scaffold/`), so `.gato/bin/gato.mjs` carries them to every project and `gato update` delivers new templates with the bundle. The kinds are `feature`, `model`, `query`, `command`, `page`, since `gato-cli` 0.42.0 `mcp-tool`, and `workflow` (added 2026-12-28).

- **No tests.** Generators write no tests. A test written by the code's author reproduces the author's assumptions, so tests come from `test-writer` before the logic (`AGENTS.md`, "Tests that try to break the code"). Each report lists the tests the new code needs, an isolation test for every query, command and MCP tool among them.
- **One exception to "no tests".** `workflow` writes `src/features/<feature>/__tests__/<name>-workflow.test.ts`. It checks that every status, transition, permission and kind of record has a text in every language file. It repeats no assumption of the template: it compares files that people edit later, and a missing text does not stop the build. The plan marks this one file as `wiringTest`, `paths.ts` accepts only a path of this form, and an existing file is never replaced or edited. Tests of permissions, `refuse` and isolation stay hints for `test-writer`.
- **Never overwrite.** A generator never overwrites a file. An existing file, a Gato file, a generated file, a test path or a path outside the project is refused. The plan is applied all or nothing: when anything is refused, nothing is written.
- **Preview and report.** `--dry-run` prints the plan and writes nothing; `--json` prints the same report for a tool; `--no-generate` skips the `gato generate` run.
- **Strict names.** Names are validated before any path is built, so a name cannot walk out of `src/features/<x>/`.
- **Project only.** The command refuses inside the GatoJS repository. Generated code follows the project rules: queries are guarded by `requireModuleAccess(<feature>)` with an `organizationId` filter, commands are built with `defineCommand`, exported through `runCommand` and registered in the `commands` array of `module.ts` and in `extension-points.json`, messages exist in every locale of the project. An MCP tool is added to the feature's `mcp-tools.ts` and `extension-points.json`; a `mcp-tools.ts` that the command cannot read safely is refused, not rewritten. A workflow is registered in `workflows.ts` in the same way, and the refusal prints the lines to add.
- **Release.** Core 0.75.0, `gato-cli` 0.36.0 and `create-gato-app` 0.6.1 move together, so the skill and the router that name the commands ship with the bundle that has them. `gatoFormat` does not change.

## Rejected alternatives

- Templates in core as files under `src/`: they would be Gato files, hashed and protected, and projects could not change them without an eject.
- A generator that also writes tests: the tests would restate the template's assumptions and pass trivially.
- Overwriting with a merge or a `--force` flag: a silent change of hand-written code is worse than a refusal the developer can read.
- A generic plugin system for kinds: no second user yet; seven built-in kinds are enough, and a registry can come when one is needed.
- Copying the example by hand with a longer guide: it is what produced the drift this ADR removes.

## Consequences

- A feature starts from a module that passes the architecture tests; the developer writes the logic and, through `test-writer`, the tests.
- The skill `gato-new-module` and the Task Router lead with the commands; the hand-written steps remain for what a command does not write.
- Templates are tested in the CLI package and exercised end to end by the "Assemble" CI job, which scaffolds every kind in a created project.
- A change to a template reaches existing projects only for new scaffolds; code already generated is not rewritten.

## Enforcement

- `packages/gato-cli/src/scaffold/__tests__/` for names, paths, the atomic plan, the report and each kind.
- The "Assemble" job in `.github/workflows/gatojs.yml`: every kind runs in a created project, followed by `gato generate`, `npm run verify` and the integration tests.
- `scripts/gato/__tests__/gato-new-docs.test.ts` and `scripts/gato/__tests__/gato-new-release.test.ts` for the documentation and the versions.

## Sources

- `docs/plans/2026-12-18-gato-new-scaffolding.md`
- `docs/specs/2026-12-27-workflow-approvals.md`, D17 and D18, for the kind `workflow` and its test
- [ADR-62](62-gato-commands-run-through-define-command-with-before-hooks-only.md) for hookable commands and [ADR-98](98-database-ids-are-native-uuids.md) for the model template's ids.
