# Replace the two published-CLI jobs with a local update test

Strict mode (the GatoJS repository). All text in code and tests is English. Branch `ci/update-from-previous-release`.

**Problem.** The jobs `old-clis-stop` ("Old CLIs stop on the gato layout") and `migrate-0-59` ("Migrate a 0.59 project") in
`.github/workflows/gatojs.yml` download published packages and fetch `package.json` of kit v0.59.0 anonymously from GitHub.
They failed with HTTP 403 (rate limit) on PRs #218, #220 and #222, so a green CI needs manual reruns. The owner approved
removing both (the rename plan's decision 18 "stay until 1.0" is overridden) and adding a light replacement that needs no
network call to GitHub.

**Replacement.** One job `update-from-previous-release` (display name "Update from the previous release"): it builds a project
from the previous release's tree and moves it to the checked-out tree with the checked-out CLI, using only the checkout
(`actions/checkout` with `fetch-depth: 0`, which brings tags) and `git archive`; no `npx` of published packages, no GitHub API.

## Seams

- `.github/workflows/gatojs.yml`: delete the jobs `old-clis-stop` and `migrate-0-59` together with their comments; add the job
  `update-from-previous-release` (`runs-on: ubuntu-latest`, `actions/checkout@v7` with `persist-credentials: false` and
  `fetch-depth: 0`, `actions/setup-node@v7` with `node-version-file: .nvmrc` and the npm cache, `npm ci`, git identity, then one
  step per phase below calling `bash scripts/gato/ci/update-previous-release.sh <phase>`).
- `scripts/gato/ci/update-previous-release.sh` (`#!/usr/bin/env bash`, `set -euo pipefail`, sources `lib.sh`), phases:
  1. `prepare`: pick the previous release tag = the newest `v<major>.<minor>.<patch>` tag reachable from `HEAD` that does not
     point at `HEAD` (`git tag --merged HEAD --list 'v[0-9]*' --sort=-v:refname`); fail with a clear message when there is none;
     `git archive <tag> | tar -x -C "$PREVIOUS_SOURCE"`; create a project in `$OLD_PROJECT` from that source with the
     checked-out CLI (the repository's own `packages/gato-cli`, `create <dir> --kit "$PREVIOUS_SOURCE" --yes --no-install
     --no-git`; read `packages/gato-cli/src/commands/create.ts` for the real flags and how the CLI is run from the checkout,
     and use what exists); `git init`, commit. Clone the checkout into `$SOURCE`, bump it to the next version with
     `node gato/release/set-gato-version.mjs <next>`, commit and tag `v<next>`.
  2. `update`: in `$OLD_PROJECT` run the checked-out CLI's `update <next> --kit "$SOURCE" --no-install` and assert exit 0.
  3. `verify`: install dependencies in `$OLD_PROJECT`, then `npm run gato -- generate && git diff --exit-code`,
     `npm run gato -- doctor --files`, `npm run typecheck` (build and unit tests are not run: this is the light variant).
- `scripts/gato/ci/lib.sh`: keep only what the new script uses (`fail`, `expect_failure`/`assert_*` only if used, the
  `OLD_PROJECT`, `SOURCE`, `PREVIOUS_SOURCE` variables, a `next_version` helper); remove `GATO_REPO` if unused.
- Delete `scripts/gato/ci/old-clis.sh` and `scripts/gato/ci/migrate-0-59.sh`.
- `docs/plans/2026-12-01-gato-rename.md` (line about decision 18 and task T7b): add one sentence saying the two jobs were
  replaced by `update-from-previous-release` on 2026-12-04 (do not rewrite history of the plan).
- Verify every flag and path against the real code before writing the script; if the checked-out CLI cannot create or update
  a project from a local `--kit` directory without a published package or network access to GitHub, stop and report what is missing.

## Behaviors

Tests: `scripts/gato/__tests__/ci-update-from-previous-release.test.ts` (Vitest, `// @vitest-environment node`, parses the
workflow with `yaml` like `src/__tests__/gatojs-workflow-matrix.test.ts`; expected values are literals).

1. The workflow has no job named `old-clis-stop` and no job named `migrate-0-59`; no step of any job runs a command containing
   `old-clis.sh` or `migrate-0-59.sh`; the text of the workflow has no `create-gato-app@` and no `gato-cli@`.
2. The workflow has the job `update-from-previous-release` with `name` equal to `Update from the previous release`; its checkout
   step uses `fetch-depth: 0` and `persist-credentials: false`; its steps run the script phases `prepare`, `update` and
   `verify` in this order (each exactly once).
3. The files `scripts/gato/ci/old-clis.sh` and `scripts/gato/ci/migrate-0-59.sh` do not exist; `scripts/gato/ci/update-previous-release.sh`
   and `scripts/gato/ci/lib.sh` exist.
4. The script starts with the `#!/usr/bin/env bash` shebang, has `set -euo pipefail`, contains `git archive`, contains
   `--merged HEAD`, and contains none of `api.github.com`, `GITHUB_TOKEN`, `GH_TOKEN`, `npx -y`, `--kit-version`, `curl`; its
   `case` handles exactly the phases `prepare`, `update` and `verify` and the usage message lists the same three.
5. `lib.sh` defines no function that nothing sources or calls: every function name it defines (`name()` at line start) appears
   in the new script.
6. The job does not need a token: no `GITHUB_TOKEN`/`secrets.` in the job's steps and no `permissions` write scope.

## Mutations to kill

Reintroducing a published-package call (`npx -y gato-cli@...`) or a GitHub API fetch into the script; a step order swap
(update before prepare); `fetch-depth` removed (no tags); an old job or script left behind; a dead helper left in `lib.sh`.
The tests are structural, so Stryker does not apply (no production TypeScript changes); the reviewer checks that each
behaviour fails for the mutation named here by editing the workflow or script by hand once, then restoring.

## Gates

`npm run verify`; CI of the PR must run the new job green (it is the proof that the script works end to end: the implementer
cannot run it locally without heavy installs, so it may run `prepare` and `update` locally in a temp dir with its own
`RUNNER_TEMP`/`GITHUB_WORKSPACE`, one heavy process at a time); `gato-code-review`; no version bumps (CI and scripts only,
`scripts/gato/**` and `.github/workflows/gatojs.yml` are `gatoOnly`/kit-only; confirm against `gato/gato.json`).
