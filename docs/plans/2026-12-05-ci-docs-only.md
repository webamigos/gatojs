# Skip the heavy CI jobs for docs-only pull requests: plan

Spec: [`2026-12-05-ci-docs-only.md`](../specs/2026-12-05-ci-docs-only.md) (decisions D1 to D6, all pending owner confirmation of the recommendations). Base: `main` at `5560d80e`. Task mode: strict (`npm run task:mode`; the GatoJS repository is always strict).

CI and scripts only: no product feature, no application code.

## Process per task

1. `test-writer` writes the tests from the Behaviors below and shows the red run for the right reason.
2. `.gato/phase` = `implement` in the implementer's worktree; a different agent makes them green and reports a wrong test instead of editing it.
3. Phase file removed; `test-reviewer` runs its checklist; strict mode: `npm run test:mutation:task -- <files>` on the changed TypeScript (T1 and T3 name none beyond test files, see each task).
4. Gates: `npm run verify`; the `gato-code-review` skill; `npm run gato -- generate` leaves no diff.
5. One task, one branch, one PR (`gato-ship`); nothing is merged by an agent.

## Messages and locale

No user-visible app message. No `pl`/`en` keys.

## Service mode, stated once

No task adds a command on organization data, a `"use server"` file or Prisma access.

## Waves

| Wave | Tasks | Notes                                                                            |
| ---- | ----- | -------------------------------------------------------------------------------- |
| 1    | T1    | kit-only: `gatojs.yml`, `packages.yml`, guard test; no version bump              |
| 2    | T2    | `ci.yml` is shipped: core patch bump; extends the guard test from T1             |
| 3    | T3    | shipped test file: core patch bump; serialized after T2 (same version manifests) |
| 4    | T4    | acceptance on real pull requests; no code                                        |

## T1. `changes` job and the guard test for the kit-only workflows

**Branch:** `ci/docs-only-kit-workflows` · Depends on: none · Status: done (#254)

Versions: none (`.github/workflows/gatojs.yml`, `.github/workflows/packages.yml` and `scripts/gato/**` are `gatoOnly`).

Seams:

- `scripts/gato/__tests__/ci-docs-only.test.ts` (new): holds the canonical classifier text (the `run` block of spec D1) as a test constant, and helpers `loadWorkflow(file)` and `runClassifier({ files, eventName, baseRef })` (a temporary git repository: base commit, a branch with the listed files changed, `bash -c` over the canonical text with `EVENT_NAME`, `BASE_REF`, `GITHUB_OUTPUT` set; returns the `docs_only` value).
- `.github/workflows/gatojs.yml`: job `changes`; `assemble` (`needs: [cli, changes]`), `storage-presets`, `update-from-previous-release` get the fail-open `if` of spec D2.
- `.github/workflows/packages.yml`: job `changes`; `smoke` gets the fail-open `if`.

### Behaviors

Classifier (pull request into `main`, files changed against the merge-base):

1. `docs/specs/a.md` only -> `docs_only=true`.
2. `docs/specs/a.md`, `docs/plans/b.md`, `docs/adrs/c.md` -> `true`.
3. `docs/specs/a.md` and `src/app/page.tsx` -> `false`.
4. `README.md` only -> `false` (root markdown is not docs, spec non-goals).
5. `docs-extra/a.md` only -> `false` (prefix is `docs/`, not `docs`).
6. A file moved from `docs/a.md` to `src/a.md` -> `false` (`--no-renames`).
7. A file deleted from `docs/a.md` only -> `true`.
8. No changed files (empty diff) -> `false`.
9. `EVENT_NAME=push` with only `docs/a.md` changed -> `false`.
10. `BASE_REF` names a branch that does not exist (diff fails) -> `false`.
11. A path containing a space, `docs/a b.md`, only -> `true`.
    11a. A non-ASCII path, `docs/café.md`, only -> `true` (NUL-delimited output, spec D1); `docs/café.md` with `src/a.ts` -> `false`.

Workflow structure:

12. `gatojs.yml` and `packages.yml` each have a job `changes` whose step `classify` has `run` text equal to the canonical constant, with `EVENT_NAME` and `BASE_REF` taken from `env:` and no `${{` inside `run:` -> test passes.
13. Jobs `assemble`, `storage-presets`, `update-from-previous-release` (`gatojs.yml`) and `smoke` (`packages.yml`) have `changes` in `needs` and `if` equal to the spec D2 condition (`${{ !cancelled() && needs.changes.outputs.docs_only != 'true' }}`; for `assemble` with `needs.cli.result == 'success'` added) -> passes; removing the `if` from `assemble` in a fixture copy -> the test reports `assemble`.
14. `cli`, `release` scripts job and `create-gato-app` have no such `if` -> passes; adding the `if` to `cli` in a fixture copy -> the test reports `cli`.
15. `assemble` has `needs: [cli, changes]` and its `if` contains `needs.cli.result == 'success'` -> passes; without that term in a fixture -> fails naming `assemble`.
    15a. Every gated `if` contains `!cancelled()` -> passes; the default success condition (no `!cancelled()`) in a fixture -> fails (a failing `changes` job would skip the heavy job).

Exceptions guard (spec D3):

16. `gato/gato.json` `gatoOnly` contains `docs/**` -> passes; with it removed in a fixture -> fails naming `docs/**`.
17. No `files` entry of `gato/modules/*.json` starts with `docs/` or is a glob matching a `docs/` path -> passes; fixtures with `"docs/guide.md"`, `"docs/**"` and `"**/*.md"` (matches `docs/a.md` in the repository's glob matcher) -> each fails naming the entry.
18. `packages/gato-cli/src` non-test code contains no read of a `docs/` path outside the test's named allow-list -> passes; a fixture source file with `readFileSync("docs/x.md")` -> fails naming the file.

### Mutations to kill

- Dropping `--no-renames` from the classifier -> Behavior 6 fails.
- `grep -qv '^docs/'` changed to `'^docs'` -> Behavior 5 fails.
- Removing the `[ -n "$changed" ]` check -> Behavior 8 fails.
- Treating `push` like `pull_request` -> Behavior 9 fails.
- `|| changed=""` removed (a failed diff counts as docs-only under `set -e` variants) -> Behavior 10 fails.
- Dropping `-z` from the `git diff` (a quoted `"docs/caf\303\251.md"` no longer matches) -> Behavior 11a fails.
- Replacing `!cancelled()` with the default condition, or dropping `needs.cli.result == 'success'` from `assemble` -> Behaviors 15 and 15a fail.
- Removing `needs: changes` or the `if` from any gated job -> Behavior 13 fails.
- Gating `cli` -> Behavior 14 fails.
- Dropping `docs/**` from `gatoOnly` -> Behavior 16 fails.
- Matching only literal `docs/` prefixes in `files` -> the `**/*.md` fixture of Behavior 17 fails.
- Skipping the CLI-source scan -> Behavior 18 fails.

Gates: `npm run verify`; `npm run test:mutation:task -- scripts/gato/__tests__/ci-docs-only.test.ts` is not applicable to a test file, so the reviewer instead confirms each mutation above by hand on the classifier text in a scratch copy; the `gato-code-review` skill; `actionlint` through `workflow-lint` on the PR.

## T2. The same gate in the shipped `ci.yml`

**Branch:** `ci/docs-only-ci-yml` · Depends on: T1 · Status: done (#256)

Versions: core patch bump (`gato/modules/core.json`, state and version tests as the repository's release flow requires; follow the neighbouring "bump" commits).

Seams:

- `.github/workflows/ci.yml`: job `changes` (canonical step); `integration` gets `needs: changes` and the fail-open `if`; `verify` untouched.
- `scripts/gato/__tests__/ci-docs-only.test.ts`: extended by `test-writer` (not the implementer) with the `ci.yml` cases.

### Behaviors

1. `ci.yml` has job `changes` with a `classify` `run` text equal to the canonical constant -> passes.
2. `integration` has `changes` in `needs` and the exact `if` -> passes; without the `if` -> fails naming `integration`.
3. `verify` (`Generate + verify`) has no `if` and does not need `changes` -> passes; gating it in a fixture -> fails naming `verify`.
4. The `# gato:ci-integration:start/end` region of `ci.yml` is unchanged -> `npm run gato -- generate` leaves no diff.
5. `ci.yml` references no file under `scripts/gato/` or `gato/` (a project does not have them) -> passes; a fixture step running `node scripts/gato/x.mjs` -> fails.

### Mutations to kill

- Removing `needs: changes` or the `if` from `integration` -> Behavior 2.
- Gating `verify` -> Behavior 3.
- Calling a kit-only script from `ci.yml` -> Behavior 5.

Gates: `npm run verify`; `npm run gato -- doctor --files`; the `gato-code-review` skill.

## T3. Stabilize `extension-points-exist.test.ts`

**Branch:** `fix/extension-points-test-timeout` · Depends on: T2 (version manifests) · Status: done (#257)

Versions: core patch bump (the test file ships in core `src/__tests__/**`).

Sequence (a test-only task): the edit is to a test file, which the implementer lock forbids, so `test-writer` makes it before any lock and there is no implementer step. Order: Step 0 measurement, `test-writer` edits the test file and shows the loaded run, `test-reviewer` checks the diff, then gates. `.gato/phase` is never set to `implement` for this task.

Seams:

- `src/__tests__/architecture/extension-points-exist.test.ts`: the outer `describe("findExtensionPointProblems", ...)` and the block `extension points of the repo` get an explicit timeout option; the test `finishes the scan of a file that ends inside an unterminated quote` carries its own `5000` (end of the test, around line 903) and a per-test timeout takes precedence over the suite option in Vitest 4.1.12, so that value is changed to the same limit (or removed so the suite option applies) when the file-wide timeout is chosen; one `// WHY:` of at most three lines. No change to `scripts/lib/architecture/extension-points.ts`.

Step 0 (before any edit, recorded in the PR description): run `npx vitest run src/__tests__/architecture/extension-points-exist.test.ts --reporter=verbose` alone and with `--maxWorkers=2` while another job saturates the CPU; list the tests over 2 s. If one test or the repo block dominates, apply the timeout to it only; if the whole file is uniformly slow, the file-wide timeout of spec D5 stays.

### Behaviors

1. The file under 4 parallel CPU-bound `node` busy loops (one per core) -> every test passes, none reports `Test timed out in 5000ms`.
2. A deliberately hung scanner (scratch mutation: `importModule` awaiting a never-resolving promise) -> the test fails with a timeout error at the new limit (20 s), not at 5 s and not never.
3. The existing 80 test names and assertions are unchanged (`git diff` shows only the timeout options, including the explicit `5000` of the unterminated-quote test, and the `// WHY:` line) -> reviewer checks the diff.
4. `npm run verify` on a loaded machine passes the file -> the same loaded-run as Behavior 1.

### Mutations to kill

- Lowering the timeout back to the default -> Behavior 1 fails under load.
- Leaving the explicit `5000` on the unterminated-quote test -> Behavior 1 fails for that test under load.
- Removing the timeout from the `extension points of the repo` block only -> Behavior 1 fails for that block under load.

Gates: `npm run verify`; the `gato-code-review` skill.

## T4. Acceptance on real pull requests

**Branch:** none · Depends on: T1, T2 · Status: todo

Versions: none. Runs after T1 and T2 are merged; no code.

Checks, recorded as a comment on the T2 PR or in `docs/notes/`:

1. A throwaway docs-only PR: `Assemble (*)`, `Storage preset (*)`, `Update from the previous release`, `Integration tests (Postgres)` and `Packed tarballs (*)` show "Skipped" (`Dependabot manifests follow package.json` is skipped on any non-dependabot PR and is not part of this check); `Generate + verify`, `CLI (verify + bundle)` and the secret scan run and pass; total wall time is under 15 minutes.
2. A throwaway PR with one docs file and one `src/` file: each of the five newly gated groups runs (the dependabot job's intentional skip is ignored).
3. A push to `main`: each of the five newly gated groups runs.
4. Review the required-check names if branch protection is ever enabled on `main` (a skipped matrix job reports its unexpanded name).

### Behaviors

1. Docs-only PR -> five job groups skipped, two kept groups green.
2. Mixed PR -> none of the five gated groups skipped.
3. Push to `main` -> none of the five gated groups skipped.

### Mutations to kill

Not applicable (no code).

Gates: none beyond the PR checks above.
