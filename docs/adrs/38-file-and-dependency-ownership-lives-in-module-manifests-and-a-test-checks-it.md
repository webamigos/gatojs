# ADR-38: The reference app is at the repository root; file and dependency ownership lives in `kit/modules/*.json` manifests, checked by a test

**Status:** Accepted (supersedes [ADR-02](02-the-reference-app-lives-at-the-repository-root-with-ownership-in-kit-json.md))
**Date:** 2026-10-28
**Decided by:** the author of the design doc (§4.2 and §7: every file has exactly one owner, checked in CI; §9: one app with ownership manifests); the manifest location in `kit/modules/`, `wa kit sync` and the ownership test: plan 2 (architecture, tasks 2-3)

## Context

GatoJS must be developed and tested like an ordinary app, and at project creation it must split into a core and modules. That needs full information about which file and which dependency belongs to which module. In plan 1 the manifest lived only in `.wa/kit.json`, did not cover all core files, and nothing checked its completeness ([ADR-02](02-the-reference-app-lives-at-the-repository-root-with-ownership-in-kit-json.md)).

## Decision

- GatoJS holds one working reference app with all modules, at the repository root, with the same directory layout as a client project.
- Each GatoJS module has a manifest `kit/modules/<name>.json` (schema `moduleManifestSchema` in `packages/gato-cli/src/manifest/schema.ts`) with file patterns (`files`) and dependencies ([ADR-30](30-npm-dependencies-have-owners-and-the-project-version-wins-on-a-conflict-in-wa-add.md)). `kit/kit.json` describes GatoJS itself: version, repository, GatoJS-only files (`kitOnly`), placeholders, generated and managed files.
- `wa kit sync` (`packages/gato-cli/src/commands/kit-sync.ts`) rewrites the manifests into the repository's `.wa/kit.json` as `modules.<name>.manifest`, with an empty `files`. A project gets in its `.wa/kit.json` the manifests of the installed modules and the hashes of copied files ([ADR-31](31-file-hashes-ignore-region-content-and-generated-files-have-no-owner.md)).
- `checkOwnership` (`packages/gato-cli/src/kit/ownership.ts`) takes files from the git index (`git ls-files`) without `kitOnly` and `generatedFiles` and reports: a file with no owner, a file with several owners, a pattern with no matches (`empty`) or with `{` (`brace`), a dependency with no owner or in another version or section than in `package.json`, and a `compose` file outside the module's files.
- Patterns in `files` know only `**` (any number of segments, also zero) and `*` (characters other than `/`); other characters, including `[locale]` and `(app)`, are literals (`globToRegExp` in `packages/gato-cli/src/kit/files.ts`).

## Rejected alternatives

- A manifest only in the repository's `.wa/kit.json`, with no completeness check (the state of [ADR-02](02-the-reference-app-lives-at-the-repository-root-with-ownership-in-kit-json.md)).
- Separate module directories instead of one app with manifests (design doc §9).
- The app in an `app/` subdirectory (the original design doc §6): nested npm workspaces do not work, and the same layout as a project simplifies copying.

## Consequences

- A new file in GatoJS is added to its owner's manifest (for the core, `kit/modules/core.json`), and after changing a manifest you run `npm run wa -- kit sync`. A change to a module's files requires bumping its `version` (`kit/CLAUDE.md`).
- Each feature needs its own pattern without braces. In GatoJS manifests a pattern with `{` or with no matches stops the test; the generator skips it without an error (R5 and R14), which matters for `projectModules` ([ADR-36](36-project-features-are-project-modules-in-project-modules.md)).
- The test sees only files in the git index: a new file before `git add` is invisible to it. It runs on the real GatoJS repository, not on a copy.
- The test does not check a `ciSteps` file for an owner module, unlike `compose` ([ADR-45](45-the-wa-ci-integration-region-and-the-ci-steps-manifest-field.md)).
- The ownership test lives in the CLI package and does not reach a project: in a client project nothing checks manifest completeness.

## Enforcement

- The CLI gate and the `cli` job in `.github/workflows/kit.yml`: the test "every file and every dependency has exactly one owner" in `packages/gato-cli/src/kit/__tests__/ownership.test.ts` and tests on the fixtures `ownership-broken`, `ownership-order` and `ownership-sections`.
- Agreement of the repository's `.wa/kit.json` with the manifests: the step "Kit state and generated files are up to date" in the `cli` job (`kit sync`, `generate` and `git diff --exit-code`).
- `readKitState` (`packages/gato-cli/src/manifest/kit-state.ts`) checks `.wa/kit.json` with a Zod schema on every command that reads it.
- Bumping `version` after changing a module's files: convention only; releases are now cut by semantic-release ([ADR-54](54-kit-releases-are-cut-by-semantic-release.md)).

## Sources

- [Design doc](../specs/2026-10-26-wa-kit-design.md) §4.1, §4.2, §6, §7 and §9; [plan 2](../plans/2026-10-27-wa-kit-plan-2-cli.md), architecture and tasks 2-3; the ["drobiazgi" plan](../plans/2026-10-28-wa-kit-cli-drobiazgi.md), task 3; `kit/CLAUDE.md`, "Moduły i manifest".
