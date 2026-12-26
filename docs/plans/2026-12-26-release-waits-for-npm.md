# A GatoJS release waits for its packages on npm: plan

Source request: the owner, 2026-12-26. Merging to `main` releases GatoJS at once, but `gato-cli` and `create-gato-app` reach npm later, after a tag pushed by hand and an approval on npm. In between, `npx gato update` fails with `ETARGET`. The approval on npm must stay. No spec. Base: `main` at `82439c6`. Task mode: strict.

Integration branch: none. Status: accepted by the owner on 2026-12-26; T1, T2 and T3 done, on one branch and in one pull request.

## Recommendation

**Hold the GatoJS release, not the merge.** `release.yml` asks npm whether the `gato-cli` and `create-gato-app` versions in the checkout are there. If one is missing, it releases nothing and says which tag to push and what to approve. It checks again every 15 minutes, so the release follows the approval by itself. The merge, the tag and the approval stay as they are today.

The cost: while a CLI version waits for approval, no other fix on `main` is released either.

## What happens today

1. A push to `main` runs `.github/workflows/release.yml`. semantic-release writes the version, commits, tags `v<x.y.z>` and publishes the GitHub release, then the image is built. Nothing looks at npm.
2. A maintainer tags the merge commit `gato-cli@<x.y.z>`. `publish-packages.yml` runs `npm stage publish`; the version is public only after the approval on npmjs.com. The same follows for `create-gato-app`, which the workflow refuses until its pinned `gato-cli` is on npm.
3. `gato update <version>` clones the target tag and runs the CLI bundle of the target (`delegateToTarget` in `packages/gato-cli/src/commands/update.ts`). When the project's range excludes that bundle's version, `migrateCliDependency` (`packages/gato-cli/src/migrate/cli-dependency.ts`) writes `^<bundle version>` to `package.json`, and `npm install` fails until npm has it.

The range excludes every new minor version, because `^0.46.0` does not accept `0.47.0`. So this happens on **every** minor bump of `gato-cli`, not only when GatoJS really needs a new CLI feature: `gatoFormat` was 27 both before and after 0.144.0.

It is not a single case. Times are UTC, from the release commits and the npm registry:

| GatoJS  | Released    | Needs `gato-cli` | On npm      | Gap    |
| ------- | ----------- | ---------------- | ----------- | ------ |
| 0.138.0 | 12-25 12:18 | 0.43.0           | 12-25 13:42 | 1 h 24 |
| 0.141.1 | 12-26 00:35 | 0.45.0           | 12-26 07:39 | 7 h 04 |
| 0.143.0 | 12-26 08:54 | 0.46.0           | 12-26 09:32 | 39 min |
| 0.144.0 | 12-26 13:26 | 0.47.0           | 12-26 14:35 | 1 h 09 |

`create-gato-app` has the same gap in another form. GatoJS 0.138.0 raised `gatoFormat` to 27, and the `create-gato-app` on npm (0.6.18) accepted formats up to 26. Until 0.6.19 arrived, it refused the new release and advised `npx create-gato-app@latest`, which was still that old version. The release therefore has to wait for both packages.

0.144.0 itself needs no repair: `gato-cli` 0.47.0 and `create-gato-app` 0.6.24 are on npm now.

## Solutions compared

|                                  | A. Publish the CLI before the merge                                                                                | B. Keep the previous CLI version until the new one is on npm                                     | C. Hold the release (recommended)           |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| How                              | Tag the PR branch, approve on npm, then merge. A required check refuses the merge until npm has the version        | `gato update` writes the new range only when npm has the version; otherwise it keeps the old one | Merge as today; `release.yml` waits for npm |
| Closes the `gato update` gap     | Yes                                                                                                                | Only when the old CLI can read the new `gatoFormat`                                              | Yes                                         |
| Closes the `create-gato-app` gap | Yes                                                                                                                | No                                                                                               | Yes                                         |
| What npm gets                    | Code that is not on `main` yet. A later commit in the PR needs another version, because npm versions are immutable | Code from `main`                                                                                 | Code from `main`                            |
| Approval on npm                  | Stays, but moves before the merge                                                                                  | Stays                                                                                            | Stays                                       |
| Main cost                        | Every CLI pull request waits, and two open at once compete for a version number                                    | A registry request in every update, and a second pull request or update to catch up              | Other fixes on `main` wait too              |
| Size                             | A check, a new tag rule, a new runbook                                                                             | CLI code, its tests and a CLI release                                                            | Two scripts and two workflows               |

**Why not A.** `main` requires an up-to-date branch and pull requests are squash-merged. The published commit is therefore never the commit on `main`, and each merge of another pull request can change what the branch contains after its CLI was published. It also breaks the rule in `gato/CLAUDE.md` that the tag points at a commit on `main`.

**Why not B.** It hides the error and leaves the mismatch. After a `gatoFormat` change the old CLI in `node_modules` refuses the project (`assertSupportedGatoFormat` in `packages/gato-cli/src/source/format.ts`): with 0.138.0, `npx gato` from 0.42.1 would stop with "This project uses GatoJS format 27; update gato-cli", which nobody could do yet. A variant with the published version stored in `gato/gato.json` has the same problem and adds a file to keep in step.

**Why C is safe.**

- Nothing is lost in a hold: semantic-release reads all commits since the last `v` tag, so the next run releases them together, with all their notes.
- A run for an older commit cannot release past the check. semantic-release publishes nothing when its commit is behind `main`.
- During a hold, npm has the new packages and GitHub has the old GatoJS. Checked by hand: `create-gato-app@0.6.24` creates a project from GatoJS 0.143.4, with `gato-cli` `^0.47.0`. T1 keeps this true in CI.
- npm lets caches keep the package list for 5 minutes, so a user can still see `ETARGET` for a few minutes after the release. A second `npm install` fixes it.

## Decisions for the owner

1. **Do urgent fixes wait too?** Decided 2026-12-26: yes. The plan says so and has no override: an override would release exactly the broken combination. The way out is to approve the package, or to revert the CLI change.
2. **Should the tag be pushed automatically?** Not in this plan. A forgotten tag now holds the release instead of breaking updates, and the run prints the commands. It can be a later step.

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked.
3. `test-reviewer` runs its checklist. Stryker does not cover shell scripts, workflows or `gato/release`, so the reviewer makes each change under "Mutations to kill" by hand, in a scratch copy, and shows the failing test.
4. Gates, as listed in each task.

No task has i18n messages: the texts are for maintainers, in English, in workflow logs. No task reads organization data.

## Waves

The three tasks share one branch, one commit each; the order below is the order of the commits.

| Wave | Tasks  | Notes                                                                    |
| ---- | ------ | ------------------------------------------------------------------------ |
| 1    | T1, T2 | Independent, no shared files                                             |
| 2    | T3     | Needs the script of T2; T1 first, because T3 makes the hold a daily case |

## T1. CI: the new packages work with the released GatoJS

**Branch:** `ci/release-waits-for-npm` · Depends on: none · Status: done

Versions: none.

Seams:

- `scripts/gato/ci/create-from-release.sh` (new): `create-from-release.sh <checkout>`. Packs both packages of `<checkout>`, installs the tarballs into an empty prefix, unpacks the newest `v<x.y.z>` tag reachable from `HEAD` with `git archive`, and creates a project from it with `--source`, `--yes`, `--skip-install` and `--no-git`. Fetches neither package from npm.
- `.github/workflows/packages.yml`: job `released-gatojs`, name `New packages with the released GatoJS`, `fetch-depth: 0`, the same docs-only condition as `smoke`.
- `scripts/gato/__tests__/create-from-release.test.ts` (new): runs the script with stub `npm` and `create-gato-app` commands in a temporary repository, and reads the workflow with `yaml`.

### Behaviors

1. Tags `v0.143.4` and `v0.144.0` are reachable -> the source is `v0.144.0`.
2. Tags `v0.9.0` and `v0.10.0` -> the source is `v0.10.0`.
3. Tags `v0.144.0`, `gato-cli@0.47.0` and `v0.145.0-beta.1` -> the source is `v0.144.0`.
4. `HEAD` itself has the tag `v0.144.0` -> the source is `v0.144.0`.
5. No `v` tag is reachable -> exit code 1, stderr contains `no release tag is reachable; the checkout needs fetch-depth: 0`.
6. The created project has `"gatoVersion": "0.144.0"` in `.gato/state.json` and `gato-cli` is `^0.47.0` in `devDependencies`, for a checkout with `gato-cli` 0.47.0 -> exit code 0, last line `create-gato-app 0.6.24 creates GatoJS 0.144.0`.
7. The project has another `gatoVersion` -> exit code 1, stderr contains `expected GatoJS 0.144.0`.
8. `create-gato-app` exits with 1 and prints `needs a newer create-gato-app` -> exit code 1, and that text is in the output.
9. The workflow -> the job `released-gatojs` checks out with `fetch-depth: 0` and has the condition `${{ !cancelled() && needs.changes.outputs.docs_only != 'true' }}`.

### Mutations to kill

- Sorting tags as text -> 2.
- Accepting every tag that starts with `v` -> 3.
- Skipping the tag on `HEAD`, as `update-previous-release.sh` does -> 4.
- Ignoring the exit code of `create-gato-app` -> 8.
- Removing `fetch-depth: 0` -> 9.

### Tests added beyond the behaviors

A newer release that is not reachable from `HEAD` is ignored. The project asks for another `gato-cli` range -> exit code 1. A package that cannot be packed -> exit code 1, no project. `create-gato-app` gets exactly `--source`, `--yes`, `--skip-install`, `--no-git` and one directory. Only the two tarballs are installed. The workflow installs the dependencies first and does not ignore a failure of the script.

Gates: `npm run verify`; the new CI job green on the pull request; actionlint; the `gato-code-review` skill.

## T2. A script that asks npm for both packages

**Branch:** `ci/release-waits-for-npm` · Depends on: none · Status: done

Versions: none. `gato/**` does not reach projects. T3 calls the script.

Seams:

- `gato/release/npm-ready.mjs` (new):
  - `declaredPackages(rootDir: string): { name: string; version: string }[]`: `gato-cli`, then `create-gato-app`, from `packages/<name>/package.json`.
  - `missingOnNpm(packages, fetchImpl = fetch): Promise<{ name: string; version: string }[]>`: reads `https://registry.npmjs.org/<name>` with `Accept: application/vnd.npm.install-v1+json`, the list that `npm install` reads, with a timeout of 10 seconds.
  - `heldMessage(missing, sha: string): string`.
  - `run({ rootDir, env, fetchImpl, log, error }): Promise<0 | 1>`; run directly, the file uses `process.cwd()` and `process.env`. Writes `ready=true` or `ready=false` to `GITHUB_OUTPUT` and the message to `GITHUB_STEP_SUMMARY`.
- `gato/release/__tests__/npm-ready.test.mjs` (new), `node --test`, in the existing CI job `release-scripts`. Only `fetch` is replaced; no test calls npm.

### Behaviors

The checkout has `gato-cli` 0.48.0 and `create-gato-app` 0.6.25, `GITHUB_SHA` is `abc1234`, unless a case says otherwise.

1. `declaredPackages` -> `[{ name: "gato-cli", version: "0.48.0" }, { name: "create-gato-app", version: "0.6.25" }]`.
2. npm has both -> `missingOnNpm` is `[]`; `run` returns `0`, writes `ready=true\n` and logs `gato-cli@0.48.0 and create-gato-app@0.6.25 are on npm.`
3. npm has neither -> `run` returns `0`, writes `ready=false\n`, and the message is:

   ```text
   Release held. Not on npm yet: gato-cli@0.48.0, create-gato-app@0.6.25.
   For each package, in this order: push the tag if it is not pushed yet, then approve the staged version on npmjs.com.
   git tag gato-cli@0.48.0 abc1234 && git push origin gato-cli@0.48.0
   git tag create-gato-app@0.6.25 abc1234 && git push origin create-gato-app@0.6.25
   The Release workflow checks again every 15 minutes.
   ```

4. npm has `gato-cli` 0.48.0 but not `create-gato-app` 0.6.25 -> `ready=false\n`; the first line is `Release held. Not on npm yet: create-gato-app@0.6.25.` and the message has no `git tag gato-cli@0.48.0`.
5. npm has `gato-cli` 0.47.0 and 0.48.1, not 0.48.0 -> `gato-cli` is missing.
6. npm has 0.48.0 and `latest` is 0.49.0 -> `gato-cli` is not missing.
7. The declared version is `constructor` -> it is missing.
8. A held run also logs `::warning title=Release held::Not on npm yet: gato-cli@0.48.0, create-gato-app@0.6.25`.
9. npm answers 404 for `create-gato-app` -> the package is missing, and `run` returns `0`.
10. npm answers 503 for `gato-cli` -> `run` returns `1`, writes no `ready` line, and the error is `npm returned 503 for gato-cli; nothing was released.`
11. The request fails with `ECONNRESET`, or passes the timeout -> `run` returns `1`, no `ready` line, and the error starts with `Could not reach npm for gato-cli`.
12. npm answers 200 with `{}` or with text that is not JSON -> `run` returns `1`, no `ready` line, `npm returned an unexpected answer for gato-cli; nothing was released.`
13. `packages/gato-cli/package.json` has no `version` -> `run` returns `1`, no `ready` line, `packages/gato-cli/package.json has no version`.

### Mutations to kill

- Checking only `gato-cli` -> 4.
- Comparing with `latest` instead of the list of versions -> 6.
- `version in versions` instead of an own-property check -> 7.
- Treating every failed answer as "missing" or as "ready" -> 10, 11, 12.
- Swapping the order of the packages -> 1, 3.

### Tests added beyond the behaviors

The address and the `Accept` header of both requests. `GITHUB_OUTPUT` and `GITHUB_STEP_SUMMARY` are appended to. A 503 fails the run even when the body holds the version, and a 503 for `create-gato-app` even when `gato-cli` is missing. A connection lost in the middle of the answer fails the run. `null` and `{"versions":null}` are unexpected answers. A missing version is found before any request. The timeout ends after 10 seconds and not earlier. Run directly, the file exits with 0 or 1.

Gates: `npm test --prefix gato/release`; `npm run verify`; the `gato-code-review` skill.

## T3. `release.yml` waits for npm

**Branch:** `ci/release-waits-for-npm` · Depends on: T1, T2 · Status: done; the checks on GitHub after the merge are open

Versions: none. The pull request title is `ci: …`, so the merge itself releases nothing.

Seams:

- `.github/workflows/release.yml`:
  - a step `npm_ready`, `node gato/release/npm-ready.mjs`, after "Test release scripts";
  - `if: steps.npm_ready.outputs.ready == 'true'` on the step "Release";
  - `if: github.repository == 'webamigos/gatojs'` on the job, so that the schedule does nothing in a fork;
  - `schedule` with `7,22,37,52 * * * *`, next to `push` and `workflow_dispatch`. GitHub can start scheduled runs late; "Run workflow" does the same check at once.
- `scripts/gato/__tests__/release-workflow.test.ts` (new): reads the workflow with `yaml`.
- `docs/adrs/119-a-gatojs-release-waits-until-its-packages-are-on-npm.md` (new; 118 is taken by an open pull request), a pointer to it in ADR-54, and a line in `gato/CLAUDE.md`: the order is merge, tags, approvals, then GatoJS releases itself.

`publish-packages.yml`, the npm settings and the required checks do not change.

### Behaviors

1. The triggers of `release.yml` -> `push` to `["main"]`, `workflow_dispatch`, and `schedule` with exactly `7,22,37,52 * * * *`.
2. The step order -> `npm_ready` runs after `npm ci --prefix gato/release` and before `npm run release --prefix gato/release`.
3. The step "Release" -> its condition is exactly `steps.npm_ready.outputs.ready == 'true'`.
4. The step `npm_ready` -> has no `continue-on-error` and no `if`.
5. The job `image` -> its condition is still `${{ needs.release.outputs.version != '' }}`.
6. The concurrency group -> still `release` with `cancel-in-progress: false`.
7. The permissions of the job `release` -> still only `contents: write`, `issues: write` and `pull-requests: write`.

### Checked once on GitHub, after the merge

The next pull request that bumps `gato-cli` is the real test. Record the links in this plan.

1. After its merge -> the Release run is green, has the warning "Release held", and there is no new `v` tag and no new image.
2. A `fix` merged during the hold -> it is held too.
3. After both approvals, with nobody starting anything -> one release with the notes of both pull requests, and its image.
4. `npx gato update <that version>` in a project of the release before -> `npm install` ends with code 0.
5. A pull request that does not change the package versions -> released at once, as today.

### Mutations to kill

- Removing the condition of "Release" -> 3.
- Moving the check after the release -> 2.
- `continue-on-error: true` on the check -> 4.
- Removing `schedule` -> 1.

### Tests added beyond the behaviors

The check runs exactly `node gato/release/npm-ready.mjs`, after the tests of the release scripts. Only one step of the workflow releases.

Gates: `npm run verify`; actionlint; the `gato-security-review` skill, because the workflow holds the deploy key; the `gato-code-review` skill.

**Undo:** revert the pull request of T3. Releases then run at once again.

## Versions

No package, module or `gatoFormat` changes. Existing projects need nothing.

## Not in this plan

- Pushing the tags automatically (decision 2).
- A change of `gato update` or of the range it writes.
- A check that a change in `packages/gato-cli/src` bumps the version. The release check compares versions, not contents.
