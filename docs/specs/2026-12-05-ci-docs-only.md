# Skip the heavy CI jobs for docs-only pull requests: spec

Status: **implemented** (T1 #254, T2 #256, T3 #257); the spec text still says draft, and no acceptance run on real pull requests (T4) is recorded (inferred). Checked 2026-12-11.

Date: 2026-12-05
Status: **draft; every decision below is `Decided by: recommendation (owner to confirm)`.**

Base: `main` at `5560d80e` (GatoJS `0.83.0`). Drafted by an agent for Patryk. The plan is [`2026-12-05-ci-docs-only.md`](../plans/2026-12-05-ci-docs-only.md). Source: ClickUp DEV-947 (86bd8qkmk), from the owner.

## Problem

A pull request that changes only files under `docs/` (specs, plans, ADRs) restarts the whole CI on every push. `Assemble (all)` takes about 30 minutes and the whole `Assemble (*)` matrix 30 to 40 minutes, for a change that no assembled project can contain. Separately, `src/__tests__/architecture/extension-points-exist.test.ts` fails with its 5 s default timeouts under CPU load (it failed again during `npm run verify` on 2026-12-05).

## Goals

1. A pull request whose every changed file is under `docs/` skips `Assemble (*)`, `Storage preset (*)`, `Update from the previous release`, `Integration tests (Postgres)`, `Packed tarballs (*)` and `Sealed stack (*)`.
2. It still runs `Generate + verify`, `CLI (verify + bundle)`, `Release scripts`, the secret scan, `workflow-lint` (when workflows change, which a docs-only PR never does) and CodeRabbit.
3. A path list that cannot drift: a repo test fails when the docs-only rule would skip files that ship to projects.
4. Any doubt runs everything: pushes to `main`, an empty or failed diff, a mixed change.
5. `extension-points-exist.test.ts` stops failing under load.

## Non-goals

- Skipping on `*.md` at the root, `.husky/**` or other non-`docs/` paths (`e2e.yml` already ignores `*.md` and `.husky/**`; widening the rule is a later option).
- Making `Generate + verify` faster (it runs the full `npm run verify`, including the build; the owner wants it kept).
- Changing `docker-publish.yml`, `docker-platforms.yml`, `helm.yml`, `egress-check.yml` triggers (see "Current state").
- A product feature or a version bump for the CI part (T1). T2 and T3 touch shipped files; see D6.

## Current state

Checked against `main` at `5560d80e`.

| Claim                                                                                                                                                 | Status                      | Evidence                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`, `gatojs.yml`, `packages.yml` run on every `pull_request` to `main` with no path filter                                                      | verified                    | `on:` blocks of `.github/workflows/ci.yml`, `gatojs.yml`, `packages.yml`                                                                                    |
| `Assemble (*)` is the matrix job `assemble` in `gatojs.yml` (`needs: cli`, nine combos, includes the `Docker image builds` step for `core` and `all`) | verified                    | `.github/workflows/gatojs.yml` lines 144-290                                                                                                                |
| `Storage preset (*)` and `Update from the previous release` are further heavy jobs in `gatojs.yml`                                                    | verified                    | lines 366 and 449                                                                                                                                           |
| `Integration tests (Postgres)` is job `integration` in `ci.yml`; `Generate + verify` is job `verify`                                                  | verified                    | `.github/workflows/ci.yml`                                                                                                                                  |
| `Packed tarballs (*)` is job `smoke` in `packages.yml`                                                                                                | verified                    | `.github/workflows/packages.yml` line 35                                                                                                                    |
| `Sealed stack (*)` lives in `egress-check.yml`                                                                                                        | verified                    | lines 54 and 85. This workflow is path-filtered by `paths:`; `docs/**` is not in the list, so it already does not run on a docs-only PR. Nothing to change. |
| `e2e.yml` already has `paths-ignore: docs/**, *.md, .husky/**` on `pull_request`                                                                      | verified                    | `.github/workflows/e2e.yml`                                                                                                                                 |
| `docker-platforms.yml` and `helm.yml` are path-filtered and do not match `docs/**`; `docker-publish.yml` runs only on `main`, tags and by hand        | verified                    | their `on:` blocks. The "image builds" of a PR are the `Docker image builds` step inside `Assemble`.                                                        |
| Workflow actions are pinned by major tag (`actions/checkout@v7`, `actions/setup-node@v7`), not by SHA; only container images carry digests            | **correction to the brief** | `grep -rn "uses: " .github/workflows`. Any new action would follow the major-tag convention or, preferably, none is added (D1).                             |
| Nothing under `docs/` ships to projects: `gato/gato.json` `gatoOnly` has `docs/**`, and `gato/modules/core.json` `files` has no `docs` entry          | verified                    | `gato/gato.json` line 13; `grep docs gato/modules/core.json` has no match                                                                                   |
| No assemble or CLI code reads `docs/` (the only non-test hits are `scripts/gato/legacy-names.ts` and `scripts/lib/architecture/cited-paths.ts`)       | verified                    | `grep -rn 'docs/' packages/gato-cli/src scripts`                                                                                                            |
| `main` has no branch protection today                                                                                                                 | per the brief               | not checkable from the repo; D1 is written to survive protection                                                                                            |
| `ci.yml` ships to projects (it is in `core.json` `files`); `gatojs.yml`, `packages.yml`, `egress-check.yml` do not (they are in `gatoOnly`)           | verified                    | `gato/gato.json`, `gato/modules/core.json` lines 17-24                                                                                                      |
| `scripts/gato/**` is kit-only (`gatoOnly`); `src/**` ships                                                                                            | verified                    | `gato/gato.json`                                                                                                                                            |

### Tests that read `docs/`

All run inside `Generate + verify` (`npm run verify` runs the whole Vitest suite) and `CLI (verify + bundle)` runs the CLI's own tests, so keeping those two jobs keeps every one of them.

| Test                                                                                                  | What it reads from `docs/`                                                                                                                                                                           |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/__tests__/architecture/cited-paths-exist.test.ts` with `scripts/lib/architecture/cited-paths.ts` | `AGENTS.md`/`CLAUDE.md` cite `docs/` paths; `docs/` is a kit-only directory (line 25), so a citation is accepted or checked against the repo. A docs-only PR can delete a cited file.                |
| `src/__tests__/architecture/documented-commands-exist.test.ts`                                        | `npm run <x>` in agent files and the README, against `package.json`; not `docs/` itself                                                                                                              |
| `src/__tests__/architecture/agent-files-name-the-task-mode.test.ts`                                   | backticked `docs/...` paths in agent files must exist                                                                                                                                                |
| `src/__tests__/architecture/agent-spec-plan-skills.test.ts`, `agent-ship-skill.test.ts`               | the strings `docs/specs/YYYY-MM-DD-<slug>.md` and `docs/plans/...` in the skills                                                                                                                     |
| `scripts/gato/__tests__/no-legacy-names.test.ts` with `scripts/gato/legacy-names.ts`                  | scans for legacy names; `docs/plans`, `docs/adrs`, `docs/lessons`, `docs/notes`, `docs/specs`, `docs/lessons.md` are allowed historical exceptions, so a new file elsewhere under `docs/` is scanned |
| `scripts/gato/__tests__/run-manifest-sync.test.ts`                                                    | mentions `docs` (not re-read here; it stays in the kept jobs either way)                                                                                                                             |

The brief named ADR and lessons tests: no test other than `no-legacy-names` reads `docs/adrs` or `docs/lessons` (`grep -rln "adrs\|lessons"` over the test files). The spec does not invent more.

### Why `extension-points-exist.test.ts` is slow

The file builds a temporary tree per test (`beforeEach`, lines 152-171) and calls `findExtensionPointProblems(root)` (`scripts/lib/architecture/extension-points.ts`), which loads every `module.ts`, `slots.ts` and `client-slots.ts` of the tree through `importModule` (`scripts/lib/architecture/gato-config-keys.ts` line 31: a dynamic `import()` of a file URL). Every one of its roughly 80 tests writes about 12 files and imports freshly written TypeScript through Vite's transform, so each test pays transform and module-graph cost. The last block (`extension points of the repo`, line 959) runs the same function over the real repository, importing every real feature module: the heaviest single test. The suite sets no `testTimeout`, so Vitest's 5 s default applies (`vitest.config.ts` has none). Under a loaded machine with default workers the transforms queue up and a test crosses 5 s. **Not reproduced here** (another heavy job was running); T3 starts by measuring which tests exceed 2 s with `--maxWorkers=2` and with the full pool.

## Decisions

### D1. Mechanism: job-level `if:` behind a `changes` job, not workflow-level `paths-ignore`

Alternatives:

- **A. Workflow-level `paths-ignore: docs/**`** on `ci.yml`, `gatojs.yml`, `packages.yml`. Simplest, and `e2e.yml` already does it. But it skips the whole workflow: `Generate + verify` and `CLI (verify + bundle)` would not run either, which breaks the goal (the architecture tests read docs). It also leaves required checks "not run", which branch rules treat as missing.
- **B. A `changes` job with `dorny/paths-filter`.** Per-job control, but a third-party action in a repo that pins actions by major tag and ships `ci.yml` to projects. Needs a SHA pin and a review per bump.
- **C. A `changes` job with a plain `git diff -z --name-only` shell step** and `needs: changes` plus the fail-open condition below on heavy jobs. No new action. A skipped job (`if:` false) reports "skipped", which branch rules count as passing, so it survives a later branch protection.

Recommendation: **C**. The step, identical in every workflow that uses it (so a test can compare the text):

```yaml
changes:
  name: Changes
  runs-on: ubuntu-latest
  outputs:
    docs_only: ${{ steps.classify.outputs.docs_only }}
  steps:
    - uses: actions/checkout@v7
      with:
        fetch-depth: 0
        persist-credentials: false
    - id: classify
      env:
        EVENT_NAME: ${{ github.event_name }}
        BASE_REF: ${{ github.base_ref }}
      run: |
        docs_only=false
        if [ "$EVENT_NAME" = "pull_request" ]; then
          changed_file="$RUNNER_TEMP/changed-paths"
          if git diff -z --name-only --no-renames "origin/$BASE_REF"...HEAD > "$changed_file" \
            && [ -s "$changed_file" ] \
            && ! grep -zqv '^docs/' "$changed_file"; then
            docs_only=true
          fi
        fi
        echo "docs_only=$docs_only" >> "$GITHUB_OUTPUT"
```

Details that matter: `-z` makes Git emit NUL-delimited, unquoted paths (without it a name such as `docs/café.md` is printed quoted and escaped and would not match `^docs/`), and `grep -z` reads them; `--no-renames` lists the new path of a file moved out of `docs/`; `$BASE_REF` and `$EVENT_NAME` go through `env:` (no expression injection); a failed diff (the `&&` chain), an empty diff and any non-`pull_request` event give `docs_only=false`, so everything runs; `fetch-depth: 0` is needed for the three-dot diff and costs seconds in this job only.

Decided by: recommendation (owner to confirm).

### D2. Which jobs skip and which stay

Skip (`needs: changes` and the condition below): `gatojs.yml` `assemble`, `storage-presets` (Storage preset), `update-from-previous-release` (Update from the previous release); `ci.yml` `integration`; `packages.yml` `smoke` (Packed tarballs). `Sealed stack` and the image builds need no change (see "Current state").

Stay: `ci.yml` `verify`; `gatojs.yml` `cli` and `release scripts`; `packages.yml` `create-gato-app`; `security-secret-scan`, `security-audit` (own path filter), `workflow-lint` (own path filter), `e2e.yml` (already ignores docs), CodeRabbit. Alternative: also skip `Generate + verify`'s build step on docs-only. Rejected: it would fork the one gate that reads docs, and the owner asked to keep it.

Condition (fail-open). With the default success condition a failing `changes` job (for example a checkout error) would skip every dependent job, and a skipped required check passes. So the heavy jobs use `!cancelled()`, which keeps them running when `changes` fails (its `docs_only` output is then empty, not `'true'`):

```yaml
if: ${{ !cancelled() && needs.changes.outputs.docs_only != 'true' }}
```

`assemble` also has `needs: cli` and must still be blocked by a failing `cli`, so it adds that result:

```yaml
needs: [cli, changes]
if: ${{ !cancelled() && needs.cli.result == 'success' && needs.changes.outputs.docs_only != 'true' }}
```

Decided by: recommendation (owner to confirm).

### D3. Exceptions: what must not count as docs-only

Today the exception list is empty: all of `docs/**` is `gatoOnly`, absent from every module's `files`, and unread by `packages/gato-cli`. The rule is the single prefix `docs/`. To keep it honest, the guard test (D4) fails when:

- `docs/**` is removed from `gatoOnly` in `gato/gato.json`; or
- any `files` entry of any `gato/modules/*.json` starts with `docs/` or is a glob that matches a `docs/` path; or
- `packages/gato-cli/src` (non-test code) contains a read of a `docs/` path other than a documented allow-list entry.

A future shipped doc (for example a project-facing guide) must either live outside `docs/` or the test and the shell rule are updated together, with the test naming the file.

Alternatives: an explicit exception list inside the shell step (more moving parts for an empty list) or classifying through `gato`'s ownership code (strongest, but the CLI is not built in the `changes` job and `ci.yml` ships without it). Recommendation: the single prefix plus the guard test.

Decided by: recommendation (owner to confirm).

### D4. Guard test location and what it pins

`scripts/gato/__tests__/ci-docs-only.test.ts` (kit-only: `scripts/gato/**` is `gatoOnly`; `src/**` ships, so the test cannot live there). It parses the four workflow files with `yaml` and asserts:

1. each of `ci.yml`, `gatojs.yml`, `packages.yml` has a `changes` job and its `classify` step `run` text equals one canonical string defined in the test (the YAML block in D1);
2. exactly the jobs of D2 list `changes` in `needs` and carry the exact `if:` of D2 (the `assemble` form includes `needs.cli.result == 'success'`), and every other job in those files has no such `if:` (a heavy job added later without the gate is a conscious test edit, a light job gated by mistake fails);
3. the D3 conditions: `docs/**` in `gatoOnly`, no module `files` entry that starts with `docs/` or is a glob matching a `docs/` path (tested with the repository's own glob matcher, e.g. `**/*.md`), and no non-test read of a `docs/` path in `packages/gato-cli/src` outside a named allow-list;
4. a behavioural check: the classifier `run` text executed with `bash` against a temporary git repository, for the Behaviors table in the plan.

Tests are written before the workflows (the repo's task rules). Alternative: a Node script holding the classifier and used by the workflows; rejected because `ci.yml` ships to projects and would reference a missing kit-only script.

Decided by: recommendation (owner to confirm).

### D5. The timeout fix

Alternatives:

- **A. Raise the timeout for this file** with `describe("...", { timeout: 20_000 }, ...)` (or `vi.setConfig({ testTimeout: 20_000 })` at the top) and a `// WHY:` of at most three lines. One line, no behaviour change.
- **B. Make the work cheaper:** build the base tree once in `beforeAll` and copy it per test, or give the loader a shared module cache. Faster, but touches the shipped scanner or restructures 80 tests; risk of hiding isolation bugs.
- **C. Raise `testTimeout` globally in `vitest.config.ts`.** Hides slow tests everywhere; the config is a shipped file.
- **D. Run the file with fewer workers in CI.** Does not help local `npm run verify`, which is where it failed.

Recommendation: **A**, scoped to the file, after T3's measurement confirms the slow tests are the temp-tree tests and the real-repo block (a different cause would change the recommendation). Use 20 s: four times the default, still failing a real hang quickly; T3 adjusts it to the measured worst case with margin. B is a follow-up if the measurement shows one test dominating.

Decided by: recommendation (owner to confirm).

### D6. Versions and shipped files

`ci.yml` and `src/__tests__/architecture/extension-points-exist.test.ts` are shipped core files, so editing them changes the core content hash and needs a core patch release per the repository's rules (`gato/modules/core.json`, `AGENTS.md` "Modules and generated files"). The kit-only part (T1: `gatojs.yml`, `packages.yml`, the guard test) needs none. Recommendation: three PRs, T1 with no bump, T2 and T3 each a core patch bump, serialized because they edit the same manifest versions. Alternative: one PR for T2 and T3. Rejected: unrelated reviews.

Decided by: recommendation (owner to confirm).

## Risks

- A docs-only PR that edits a path cited by `AGENTS.md` is still caught: `Generate + verify` runs.
- The `changes` job adds roughly 15 seconds to every PR in `ci.yml`, `gatojs.yml` and `packages.yml`.
- `ci.yml` in an existing project does not get the change until the project updates; no project breaks, because nothing in the step depends on a kit-only file.
- If `main` later gets branch protection that requires `Assemble (*)`: skipped-by-`if:` jobs count as passing; a matrix job skipped this way reports one skipped check named `Assemble (${{ matrix.combo.name }})` (unexpanded), so the required-check names need review at that time (noted in T4).
