# Review findings from the first project in a subfolder: plan

Source: the review of the first real pull request that used `npx gato subfolder`. Every finding was checked in the code. Follows `2026-12-28-project-in-a-subfolder.md` (T1–T4).

Integration branch: none. One pull request, `fix/subfolder-ci-and-generate`. Version: core patch, `gato-cli` patch.

## Verified current state

| #   | Problem                                                                                                                        | Evidence                                                                                                                                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | In a subfolder a docs-only pull request is never recognised, so the integration tests always run                               | `.github/workflows/ci.yml`, step "Classify docs-only changes": `git diff --name-only` prints paths from the repository root (`frontend/docs/x.md`), the pattern is `^docs/`             |
| 2   | In a subfolder the step "Decide whether the tests of GatoJS run" always answers `true`                                         | `git show "$1:.gato/state.json"` reads from the repository root and fails; `$1:./.gato/state.json` works                                                                                |
| 3   | The first `gato generate` after a module adds `ciSteps` writes stale root copies                                               | `generate()` computes `rootWorkflowsPlanOf` (which renders the copies from the files on disk) before it writes the `ci-integration` regions (`packages/gato-cli/src/generate/index.ts`) |
| 4   | A failed `gato subfolder` cannot be repeated after the project moved to another folder                                         | `packages/gato-cli/src/commands/subfolder.ts` writes the new `repositoryPath` before the copies; a second run then takes the copies with the old header for foreign files               |
| 5   | The hint for a broken state file works only from the project folder                                                            | `.claude/hooks/protect-gato-files.mjs`, `UNREADABLE_STATE_MESSAGE`: `git checkout -- .gato/state.json`                                                                                  |
| 6   | A reusable run of `docker-publish.yml` with `ref` can combine two commits in one image and tags it with the caller's commit    | every build job checks out `inputs.ref` by itself; `type=sha` of `docker/metadata-action` takes the commit of the workflow                                                              |
| 7   | `npm run test:mutation:task -- --config stryker.integration.config.json` runs without the setup files, aliases and environment | `relatedVitestConfigSource` (`scripts/lib/mutation-task.ts`) spreads the default export; `vitest.integration.config.ts` exports an async function                                       |

## Decisions

1. **Docs-only:** compare with the prefix of the project (`git rev-parse --show-prefix`), not `--relative`: a pull request that also changes a file outside the project stays "not docs-only". The prefix is compared as text, not as a pattern.
2. **State path:** `./` in the revision path. It works at the root too.
3. **Generate:** check the location first, as today, and render the root copies after the regions are written. Nothing else in the order changes. A problem that today stops `generate` before any write (a location mismatch) still does.
4. **Subfolder:** write the state after the copies. The message order on the screen may change with it.
5. **Hint:** `git -C '<project folder>' checkout -- .gato/state.json`, with the detected folder.
6. **Docker:** a first job resolves the commit once; every checkout uses it, the `sha-` tag and the revision label come from it. Without `ref` the tags are the same as today: `sha-` and the first 7 characters.
7. **Mutation task:** the generated config resolves the export: an object, a promise, or a function (also async), which is called with Vitest's config environment. Another kind of export stops with an error that names the config file.

## Behaviors

**1. Docs-only** (the real shell of the step, run in a temporary repository, as in `scripts/gato/__tests__/ci-docs-only.test.ts`)

- project at the root, changed `docs/a.md` → `docs_only=true`
- project in `frontend`, changed `frontend/docs/a.md` → `docs_only=true`
- project in `frontend`, changed `frontend/docs/a.md` and `frontend/src/a.ts` → `docs_only=false`
- project in `frontend`, changed `frontend/docs/a.md` and `backend/a.py` → `docs_only=false`
- project in `frontend`, changed `frontend/docs/a.md` and `docs/b.md` → `docs_only=false`
- project in `app.web`, changed `app.web/docs/a.md` → `true`; changed `appXweb/docs/a.md` and nothing else → `false`

**2. All tests** (the real shell of the step)

- project in `frontend`, same `gatoVersion` and lockfile in base and head → `all_tests=false`
- project in `frontend`, `gatoVersion` `0.1.0` → `0.2.0` → `all_tests=true`
- project in `frontend`, changed `frontend/package-lock.json` → `true`
- project at the root, nothing relevant changed → `false`
- a state file that is not JSON in the base → `true`

**3. Generate**

- a project with `repositoryPath: "frontend"` whose module gets a new `ciSteps` step: after one `generate`, `../.github/workflows/gato-ci.yml` contains that step, and a second `generate` reports no change
- the same for a removed step
- a location mismatch still throws before any file changes
- a `ciSteps` file that makes `ci.yml` invalid YAML: `generate` throws before it writes any file and `ci.yml` is unchanged; after the file is repaired the next `generate` succeeds

**4. Subfolder**

- a project moved from `frontend` to `web`, and writing one copy fails (its path is a folder): the command rejects, `.gato/state.json` still says `"repositoryPath": "frontend"`; after the obstacle is gone a second run leaves every copy with the header `# generated by GatoJS from web/.github/workflows/…`, and state says `web`
- a successful first run records the path, as today

**5. Hint**

- a broken `<repo>/frontend/.gato/state.json`, session in `<repo>`: the reason contains `git -C '<repo>/frontend' checkout -- .gato/state.json` with the real path
- the printed command works in a real shell for a folder name with a space, `$HOME`, `"`, `'` and backticks: the path is in single quotes, an apostrophe is `'\''`

**6. Docker** (a structural test of the YAML)

- one job resolves the revision; `build`, `build-worker` and every other job with a checkout need it and check out its output; no other `ref: ${{ inputs.ref }}` stays
- both merge jobs make the `sha-` tag from that output, with 7 characters
- the root copy of `gato subfolder` for this workflow is valid too (`defaults.run.working-directory` and the new job work together)

**7. Mutation task**

- the generated source, loaded by Node with a base config that exports `{ test: { setupFiles: ["a.ts"], include: ["x"] } }` / a promise of it / a function returning it / an async function returning it → `test.setupFiles` is `["a.ts"]` and `test.include` is the given list
- the function receives `{ command: "serve", mode: "test" }`
- a base that exports `42` → the load fails with a message that contains the config's import path
- a base with `projects` keeps the behavior of today
- a base project `{ resolve: { alias: { "@": "/src" } }, test: { include: ["x"] } }` still has `resolve.alias["@"]` = `/src`

## Mutations to kill

- the prefix left out of the docs comparison; the comparison as a pattern
- the root plan computed before the regions are written
- the state written before the copies
- the call of a function export, or the await, removed
