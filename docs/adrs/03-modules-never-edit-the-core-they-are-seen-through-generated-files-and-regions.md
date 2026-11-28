# ADR-03: A module never edits the core; the core sees modules through generated files and `wa:*` regions

**Status:** Accepted
**Date:** 2026-10-26
**Decided by:** the author of the design doc (§9, "My decisions")

## Context

Modules must be switchable at project creation and addable later without hand-wiring them into the database schema, navigation, translations and environment variables. If a module changed core files, every add, remove or update would mean merging foreign edits into the same files.

## Decision

A module only adds files. The core knows about modules only through seams: generated files and regions between markers, rewritten by `wa generate` (`npm run wa -- generate`). The seams, taken from `packages/gato-cli/src/generate/`:

| Seam                                                                                          | What goes in                                                                                                                                                        | Where it comes from                                                                                               |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `src/modules.generated.ts`                                                                    | the server registry: `modules`, `moduleEnvSchemas`, `authPlugins`, `auditSinks`, `moduleMessages`, plus the event, subscriber, hook and slot registries added later | each feature's `module.ts`, `env.ts`, `auth.ts`, `audit-sink.ts`, `i18n/<locale>.json` and the other entry files  |
| `src/modules.client.generated.ts`                                                             | `clientModules`, `authClientPlugins`, client slots and component overrides                                                                                          | `module.ts`, `auth-client.ts`                                                                                     |
| `src/i18n/locales.generated.ts`                                                               | `locales`                                                                                                                                                           | the `locales` field in `.wa/kit.json` ([ADR-33](33-project-locales-live-in-kit-json-and-a-generated-file.md))     |
| region `wa:relations` in `prisma/schema/auth.prisma` and `prisma/schema/organizations.prisma` | back-relation fields on `User` and `Organization`                                                                                                                   | `schemaRelations` in manifests                                                                                    |
| region `wa:modules` in `.env.example`                                                         | variables of modules other than `core`                                                                                                                              | `env` in the manifest                                                                                             |
| region `wa:services` in `docker-compose.yml`                                                  | Docker services of modules                                                                                                                                          | the `compose` file named in the manifest                                                                          |
| region `wa:ci-integration` in `.github/workflows/ci.yml` and `mutation.yml`                   | steps of the integration jobs                                                                                                                                       | the `ciSteps` file in the manifest ([ADR-45](45-the-wa-ci-integration-region-and-the-ci-steps-manifest-field.md)) |

Later work added regions in the self-hosting files and `Dockerfile` ([ADR-65](65-the-self-hosted-stack-is-a-core-compose-file-with-module-regions.md)); `REGION_FILES` in `targets.ts` is the full list. Besides generated seams the core has entry points that module or project code calls (`trackAudit`, `auditActor`) and data fields in `defineModule` that modules read from each other ([ADR-39](39-modules-plug-in-through-declarations-and-core-entry-points.md), [ADR-40](40-track-audit-works-without-the-module-and-a-sink-failure-never-stops-a-command.md)).

## Rejected alternatives

- Hand-wiring a module into core files (the design doc's own goal excludes it).
- Loading modules and plugins at runtime ([ADR-01](01-gato-code-is-copied-into-the-project-as-plain-code.md), [ADR-39](39-modules-plug-in-through-declarations-and-core-entry-points.md)).

## Consequences

- A new module feature is new files, a pattern in `kit/modules/<x>.json` and a run of `npm run wa -- kit sync` followed by `npm run wa -- generate`. A project feature gets an entry in `projectModules` ([ADR-36](36-project-features-are-project-modules-in-project-modules.md)) and a `generate` run.
- A damaged marker (missing end, double start) or a marker inside region content makes the generator fail with the file and marker name, and no file changes (`replaceRegion` in `packages/gato-cli/src/generate/regions.ts`).
- A target file without markers is skipped when its region would be empty; when a module has something to write, the generator fails with "missing region" ([ADR-45](45-the-wa-ci-integration-region-and-the-ci-steps-manifest-field.md)).

## Enforcement

- A manual change to a generated file or region: the `verify` job in `.github/workflows/ci.yml` ([ADR-04](04-generated-files-are-committed-and-byte-equal-to-the-generator-output.md)).
- Region correctness: generator tests in `packages/gato-cli/src/generate/__tests__/` (`regions.test.ts`, `generate.test.ts`, `ci-steps.test.ts`), run in the CLI gate and the `cli` job of `.github/workflows/kit.yml`.
- That a module does not change core files outside regions: convention only. The ownership test ([ADR-38](38-file-and-dependency-ownership-lives-in-module-manifests-and-a-test-checks-it.md)) stops a file owned by two manifests, not a content change to a core file.

## Sources

- [Design doc](../specs/2026-10-26-wa-kit-design.md) §2, §4.1, §4.3 and §9; `AGENTS.md`, "Modules and generated files"; [plan 3 spec](../specs/2026-10-28-wa-kit-plan-3-modules-design.md) §7 and §8.
