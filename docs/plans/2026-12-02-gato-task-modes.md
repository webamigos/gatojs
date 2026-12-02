# `gato-task` light and strict modes: execution plan

Date: 2026-12-02, against `origin/main` after the GatoJS 0.60.0 release (`gatoFormat` 13, `core` 0.50.0). Source:
`docs/specs/2026-12-02-gato-task-modes.md` (direction decided) and ADR-81. This plan runs in the GatoJS repository, so
every task below uses the **strict** workflow: plan, `test-writer` first with a red run, locked tests
(`.gato/phase` = `implement`), implementer, `test-reviewer` with mutation testing, gates.

## Decisions carried over (do not re-open)

Owner's answers to spec section 6 (2026-12-02):

1. **Mode switch.** A project opts in to strict with one line `Task mode: strict` in `AGENTS.project.md`; without it a
   project is light. The GatoJS repository is detected by `gato/gato.json` and is always strict, whatever
   `AGENTS.project.md` says. No `.gato/state.json` change, no `gatoFormat` bump.
2. **No scheduled mutation workflow in projects.** `.github/workflows/mutation.yml` (shipped, `workflow_dispatch`)
   stays manual and unchanged.
3. **`test-writer` stays a separate agent in light mode**, for every change.

Also fixed by ADR-81: light mode has no Stryker step unless the plan names Mutations to kill; the repository's own
`mutation-gate.json` keeps its lists and entries unchanged.

## Findings on `main` (2026-12-02)

1. **Projects already have their own list.** `mutation-gate.json` is a `core` file (`gato/modules/core.json`, hash
   protected) and ships the GatoJS critical list into every project; the project's own list is the companion file
   `mutation-gate.project.json`, merged by `scripts/mutation-gate.ts` (`mergeGateConfigs`). So the spec's "project's own
   list, empty by default" is `mutation-gate.project.json` (absent = empty). This plan moves `mutation-gate.json` to
   `gatoOnly`: it stops shipping, and `gato update` reports it `removed` in existing projects (an edited copy becomes a
   conflict the owner resolves).
2. **`scripts/**` is `core`-owned** and ships: `scripts/mutation-gate.ts`, `scripts/lib/mutation-gate.ts` and the new
   scripts below run in projects too. `scripts/lib/mutation-gate.ts` is itself on the repository's `critical` list.
3. **AGENTS.md cites `mutation-gate.json`**, and `src/__tests__/architecture/cited-paths-exist.test.ts` (shipped) checks
   that cited root files exist. Once the file stops shipping, `scripts/lib/architecture/cited-paths.ts` must treat it as
   repository-only (like `OPTIONAL_COMPANION_FILES`), or the test fails in every project (lesson A).
4. **Stale entries on scoped runs.** `checkMutationGate` marks an `allowed` entry stale when its file is in the report
   and no surviving mutant used it. A run scoped to line ranges reports the file but not the entry's line, so the entry
   looks stale and the gate stops (seen in the rename, T4/T5b).
5. **`test:mutation:task`** is `stryker run --force --mutate` in both `package.json` and `packages/gato-cli/package.json`:
   whole files, the root config's `checkers: ["typescript"]` (false `CompileError`, lesson D), `incremental: true`, and
   the dry run executes the whole Vitest suite. `packages/gato-cli/stryker.config.json` already sets
   `vitest.related: false`.
6. `.claude/agents/test-reviewer.md` and `test-writer.md` are written in Polish; the repository is English-first, so the
   task that rewrites them (T4) writes English.
7. `.github/workflows/gatojs-mutation.yml` is already `gatoOnly`; `mutation.yml` ships and runs `test:mutation` and
   `test:mutation:gate`. In a light project with no critical files its gate step now passes with the message below.

## Repository lessons that bind every task

The letters of `docs/plans/2026-12-01-gato-rename.md` apply; the ones that matter here:

- **(A) Shipped tests.** Tests under `scripts/__tests__/`, `scripts/lib/__tests__/` and `src/**` ship into projects.
  Anything that reads `gato/**`, `docs/**` or the repository's `mutation-gate.json` is guarded by
  `describe.runIf(existsSync("gato/gato.json"))`. Script tests that need "a project" or "the repository" build a
  temporary directory (with or without `gato/gato.json`) and run the script there with `cwd`, as
  `scripts/__tests__/mutation-gate-script.test.ts` does.
- **(B) Typecheck the tests** (`npm run typecheck`), not only Vitest.
- **(C) Clean diff after sync and generate.** A task that changes a `core` file or a manifest runs
  `npm run gato -- state sync && npm run gato -- generate && git diff --exit-code` and commits the hashes.
- **(D) Stryker checker.** Until T3 lands, the reviewer runs task mutations with `--checkers ""` (and
  `--concurrency 2` under load) and a scoped Vitest config. From T3 on, `npm run test:mutation:task` does that itself.

## Model assignment

Sonnet for text and mechanical work with literal Behaviours; Opus for the gate script, the mutation runner and every
review. The orchestrator is Opus throughout and resolves tests the implementer reports as wrong.

## Setup (orchestrator)

1. This plan is committed on `feat/gato-task-modes` (from `origin/main` after 0.60.0).
2. Open a **draft** pull request `feat/gato-task-modes` → `main`, title `feat: gato-task light and strict modes`, so
   merges into the branch get the full CI. One merge into `main` at the end, one release.
3. Task branches start from the tip of `feat/gato-task-modes` and merge back with a merge commit.

---

## T1: task-mode reader

**Branch:** `feat/gato-task-modes-reader` · **Depends on:** Setup · **Versions:** `core` 0.50.0 → 0.51.0 (first task
that changes `core` files; later tasks keep 0.51.0).

**Model:** test-writer Opus (property tests); implementer Sonnet; test-reviewer Opus.

**Files:**

- `scripts/lib/task-mode.ts` (new, pure): `type TaskMode = "light" | "strict"`;
  `parseTaskModeLine(agentsProject: string): TaskMode | undefined`;
  `resolveTaskMode({ isGatoRepository: boolean, agentsProject: string | undefined }): TaskMode`;
  `class TaskModeError extends Error` (`name = "TaskModeError"`).
- `scripts/lib/read-task-mode.ts` (new, I/O): `readTaskMode(root: string): TaskMode` (checks
  `<root>/gato/gato.json`, reads `<root>/AGENTS.project.md` when present).
- `scripts/task-mode.ts` (new): prints the mode and exits 0; on `TaskModeError` prints the message to stderr, exits 1.
- `package.json`: `"task:mode": "tsx scripts/task-mode.ts"`.
- Tests: `scripts/lib/__tests__/task-mode.test.ts`, `scripts/__tests__/task-mode-script.test.ts`.

**Line grammar:** a line, after trimming, that matches `Task mode: <value>` with an optional leading list marker
(`- ` or `* `); key case-insensitive, any spaces after the colon; value `light` or `strict`, case-insensitive. Other
lines are ignored. Fenced code blocks are not special (documented, not parsed).

**Behaviours** (input → expected):

- `resolveTaskMode({ isGatoRepository: true, agentsProject: undefined })` → `"strict"`; with
  `agentsProject: "Task mode: light"` → `"strict"`.
- `isGatoRepository: false`: `undefined` → `"light"`; `""` → `"light"`; `"# Rules\n\nUse pnpm.\n"` → `"light"`;
  `"Task mode: strict"` → `"strict"`; `"Task mode: light"` → `"light"`; `"- Task mode: strict"` → `"strict"`;
  `"  task MODE:   Strict  "` → `"strict"`; `"Task mode: strict\r\n"` → `"strict"`;
  `"The task mode: strict is described in AGENTS.md"` → `"light"` (not a whole line).
- `"Task mode: fast"` → `TaskModeError` `AGENTS.project.md: unknown task mode "fast"; use light or strict`.
- `"Task mode: strict\nTask mode: light"` → `TaskModeError`
  `AGENTS.project.md names more than one task mode (strict, light); keep one line`. The same value twice → that value.
- Script: in a temp dir with `gato/gato.json` → stdout `strict\n`, exit 0; temp dir without it and without
  `AGENTS.project.md` → `light\n`; with `AGENTS.project.md` = `Task mode: strict\n` → `strict\n`; with
  `Task mode: fast` → stderr contains `unknown task mode "fast"`, exit 1.
- Properties (`test.prop`): for any list of lines none of which contains `task mode` (case-insensitive) →
  `"light"`; inserting one valid line (random case, marker, spacing, value) at any position into such a list → that
  value; `parseTaskModeLine(x)` equals `parseTaskModeLine(x.replace(/\n/g, "\r\n"))`.

**Mutations to kill:** the repository check skipped or inverted; `strict` as the project default; a mid-sentence
match accepted (anchoring removed); case sensitivity added; unknown value falling back to light silently; conflicting
lines resolved by first or last wins instead of an error.

**Gates:** (A), (B), (C); `npm run test:mutation:task -- scripts/lib/task-mode.ts,scripts/lib/read-task-mode.ts`
with (D); `npm run verify`. `scripts/lib/task-mode.ts` is proposed for `critical` in the repository's
`mutation-gate.json` (a human adds it).

---

## T2: the gate per mode, `mutation-gate.json` stops shipping, scoped stale entries

**Branch:** `feat/gato-task-modes-gate` · **Depends on:** T1 · **Versions:** `core` stays 0.51.0.

**Model:** test-writer Opus; implementer Opus; test-reviewer Opus.

**Files:** `scripts/mutation-gate.ts`, `scripts/lib/mutation-gate.ts`, their tests
(`scripts/__tests__/mutation-gate-script.test.ts`, `scripts/lib/__tests__/mutation-gate.test.ts`);
`gato/modules/core.json` (drop `mutation-gate.json` from `files`); `gato/gato.json` (add `mutation-gate.json` to
`gatoOnly`); `scripts/lib/architecture/cited-paths.ts` and `src/__tests__/architecture/cited-paths-exist.test.ts`
(finding 3).

**Config source:** repository (`gato/gato.json` present) → `mutation-gate.json`, plus `mutation-gate.project.json` if
present (today's merge; the repository has none). Project → `mutation-gate.project.json` only; a leftover
`mutation-gate.json` is ignored with the stderr line `mutation-gate.json is the GatoJS repository's list and is ignored
in a project; put your own list in mutation-gate.project.json`.

**Behaviours** (literal stdout/stderr, exit code):

- Project, light, no `mutation-gate.project.json`, no report → exit 0, stdout
  `Mutation gate: no critical files in mutation-gate.project.json (task mode: light); nothing to check.`
- Project, strict, `{ "critical": [] }`, no report → exit 0, the same line with `(task mode: strict)`.
- Project, light, `critical: ["src/project/"]`, no report → exit 0, stdout
  `Mutation gate: no mutation report (task mode: light); run npm run test:mutation:task -- <files> to check src/project/.`
- Project, strict, `critical: ["src/project/"]`, no report → exit 1, stderr
  `No mutation report. Run npm run test:mutation first.` (today's text).
- Project, either mode, `critical: ["src/project/"]`, a report with a surviving mutant in `src/project/x.ts` → exit 1,
  stderr `Untested mutant in a critical file: src/project/x.ts:2 ConditionalExpression „a > 0” → „true” (Survived)`.
- Project with a leftover `mutation-gate.json` listing `src/shared/lib/auth/` and a report with a survivor in
  `src/shared/lib/auth/a.ts` → exit 0 (not judged) and the "ignored in a project" line on stderr.
- Repository: today's script tests pass unchanged (a survivor in a `critical` file without an entry → exit 1; with an
  entry → `Mutation gate: OK (reports: …).`).
- Stale entries, `checkMutationGate` (file source `"const a = 1;\nreturn a > 0;\nreturn b;"`, entry
  `ConditionalExpression` `"a > 0"` → `"true"`): report with mutants only on line 3 → `stale: []` (the entry's line 2
  was not mutated); report with a killed matching mutant on line 2 → `stale: [<entry>]`; report with mutants on line 2
  but none matching → `stale: [<entry>]`; entry whose `original` no longer occurs in the source and the file has
  mutants → `stale: [<entry>]`.
- Ownership: `core.json` `files` has no `mutation-gate.json`; `gato.json` `gatoOnly` has it; in an assembled project
  (`npm run gato -- create` into a temp dir, existing CLI test helpers) the file is absent and
  `cited-paths-exist` passes.

**Mutations to kill:** the project reading `mutation-gate.json`; the repository ignoring it; light mode failing
without a report; strict mode passing without a report when the list is not empty; an empty list requiring a report;
the stale rule ignoring line scope (old behaviour) or never reporting stale; the mode word in the message hard-coded.

**Gates:** (A) (temp dirs for "project" and "repository"), (B), (C); `npm run test:mutation:task --
scripts/lib/mutation-gate.ts,scripts/mutation-gate.ts` with (D), then `npm run test:mutation:gate` (the file is
`critical`: no gaps); `npm run verify`; `npm run verify --prefix packages/gato-cli` (an assemble test, lesson F).

---

## T3: `test:mutation:task` mutates changed lines with a related-tests config

**Branch:** `feat/gato-task-modes-stryker` · **Depends on:** Setup (parallel with T1/T2; merge after T2 to keep
`package.json` conflicts small) · **Versions:** `core` stays 0.51.0; `gato-cli` none (only its dev scripts change).

**Model:** test-writer Opus; implementer Opus; test-reviewer Opus.

**Files:**

- `scripts/lib/mutation-task.ts` (new, pure): `parseDiffRanges(diff: string): Map<string, LineRange[]>` (unified diff
  with `-U0`), `mutateSpecs(files, ranges, { allLines }): string[]`, `taskStrykerConfig(base, { mutate, testFiles,
checkers, concurrency, reportDir }): object`, `splitIntoGroups(files, size): string[][]`.
- `scripts/mutation-task.ts` (new): reads the base config (`stryker.config.json`, or `--config`), runs
  `git diff -U0 <base>` where `<base>` is `git merge-base HEAD origin/main` (override `--base <ref>`), finds related
  test files through the Vitest Node API (`createVitest` + related-file lookup; the implementer pins the call that
  works on the installed Vitest 4), writes `reports/mutation-task/stryker.config.json` and
  `reports/mutation-task/vitest.related.config.ts` (`test.include` = the related test files), runs Stryker with it.
  Options: `--all-lines`, `--checkers typescript`, `--concurrency <n>`, `--split <n>` (one Stryker run per group of
  `n` files, reports in `reports/mutation-task/<i>/mutation.json`; prints the `npm run test:mutation:gate -- <reports>`
  line to run next).
- `package.json`: `"test:mutation:task": "tsx scripts/mutation-task.ts"`; `packages/gato-cli/package.json`:
  `"test:mutation:task": "tsx ../../scripts/mutation-task.ts --config stryker.config.json"`.
- `scripts/mutation-gate.ts`: default reports also include `reports/mutation-task/mutation.json` when present.
- Tests: `scripts/lib/__tests__/mutation-task.test.ts`, `scripts/__tests__/mutation-task-script.test.ts` (temp git
  repo; Stryker itself replaced by a `--dry-print` flag that prints the generated config instead of running).

**Behaviours:**

- `parseDiffRanges` of a diff with `@@ -10,0 +11,3 @@` and `@@ -40 +43 @@` in `src/a.ts` →
  `src/a.ts: [{ start: 11, end: 13 }, { start: 43, end: 43 }]`; a pure deletion `@@ -5,2 +4,0 @@` → no range; a
  renamed file → ranges under the new path; `/dev/null` → new file.
- `mutateSpecs(["src/a.ts"], ranges)` → `["src/a.ts:11-13", "src/a.ts:43-43"]`; a file with no diff (untracked or
  unchanged) → `["src/a.ts"]` (whole file); `{ allLines: true }` → whole file; a file with only deletions →
  `[]` and the script prints `src/a.ts: no added or changed lines; nothing to mutate` (exit 0 when all files are so).
- `taskStrykerConfig` sets `incremental: false`, `checkers: []` (or `["typescript"]` with `--checkers typescript`),
  `force: true`, `vitest.configFile` = the generated file, `vitest.related: false`, `jsonReporter.fileName` under
  `reportDir`, keeps `ignorePatterns`/`timeoutMS` from the base; never writes to the base file.
- `splitIntoGroups(["a","b","c","d","e"], 2)` → `[["a","b"],["c","d"],["e"]]`; size `0` → error
  `--split needs a positive number`. Property: groups concatenated equal the input; every group is at most `size`.
- Script, `--dry-print`, one changed file `scripts/lib/x.ts` with a test `scripts/lib/__tests__/x.test.ts` and an
  unrelated test → generated `test.include` lists only `scripts/lib/__tests__/x.test.ts`; `mutate` is
  `["scripts/lib/x.ts:<changed range>"]`.
- No files given → exit 1, `Usage: npm run test:mutation:task -- <file>[,<file>…] [--all-lines] [--split <n>]`.

**Mutations to kill:** off-by-one in the range end (`start + count - 1`); pure deletions producing a range; a file
without a diff mutated as nothing instead of whole; `incremental` left on; the checker kept by default; the related
filter dropped (all tests included); groups losing the last remainder.

**Gates:** (A), (B), (C); dogfood: the reviewer runs the new `npm run test:mutation:task -- scripts/lib/mutation-task.ts`
(no hand-made config) and reports its wall time next to a `--all-lines` run; `npm run test:mutation:gate`;
`npm run verify`; `npm run verify --prefix packages/gato-cli`.

---

## T4: instructions in two modes (AGENTS.md, CLAUDE.md, skill, agents)

**Branch:** `feat/gato-task-modes-docs-in-repo` · **Depends on:** T1, T2, T3 · **Versions:** `core` stays 0.51.0.

**Model:** test-writer — (text only; one architecture check below by Sonnet); implementer Sonnet; reviewer Opus
(`gato-code-review` plus a read-through against ADR-81).

**Files:** `AGENTS.md`, `CLAUDE.md`, `.agents/skills/gato-task/SKILL.md`, `.claude/agents/test-reviewer.md`,
`.claude/agents/test-writer.md` (rewritten in English, finding 6); `src/__tests__/architecture/` one new test
(`task-mode-is-documented.test.ts`).

**Content:**

- `AGENTS.md` "Tests": a short "Task mode" subsection: light/strict, the rule (repository by `gato/gato.json` always
  strict; project light unless `AGENTS.project.md` has the line `Task mode: strict`), `npm run task:mode` prints it.
  Rules **in both modes**: plan with Behaviours, tests first by `test-writer`, tester ≠ implementer, locked tests via
  `.gato/phase`, literals as expected values, negative tests at boundaries, mock only I/O, `test.prop` for pure
  invariants, a bugfix comes with a failing test, integration isolation tests. Rules **strict only**: Mutations to kill
  in every plan, `test-reviewer` with `test:mutation:task` and `test:mutation:gate`, critical-file gate, `allowed`
  entries by a human, thresholds. Light note: a plan may name Mutations to kill for the project's own security code;
  the reviewer then runs Stryker on those files only. "Commands" lists `task:mode` and the new `test:mutation:task`
  options (`--all-lines`, `--split <n>`, `--checkers typescript`). `mutation-gate.json` mentions become "the
  repository's list"; projects use `mutation-gate.project.json`.
- `CLAUDE.md` "Tests": three bullets → tests first by a different agent (both modes); literals (both modes); mutation
  review and the gate "in strict mode (the GatoJS repository, or a project with `Task mode: strict`)".
- `gato-task` skill: step 0 `npm run task:mode`; two paths. Light: plan with Behaviours → `test-writer` red run →
  lock → implementer → unlock → `test-reviewer` checklist (no Stryker unless the plan names Mutations to kill; then
  only on those files) → `npm run verify` → `gato-code-review`. Strict: today's steps. Description line updated.
- `test-reviewer`: reads the mode; checklist in both; Stryker only in strict or when the plan names Mutations to kill;
  uses `npm run test:mutation:task` without hand-made configs; re-checks a suspected type-only survivor with
  `--checkers typescript` before calling it a gap; `--split` for large runs.
- `test-writer`: unchanged duties; "Mutations to kill" section optional in light mode.

**Behaviours** (architecture test, literal substrings): `AGENTS.md` contains `Task mode: strict` and
`npm run task:mode`; `CLAUDE.md` contains `strict mode`; the skill contains `npm run task:mode`, `Light` and `Strict`;
`test-reviewer.md` contains `npm run task:mode`. No file under these paths contains `stryker run --force --mutate`.

**Gates:** (A), (C); cited-paths test green; `npm run verify`; `gato-code-review`.

---

## T5: gatojs-docs and website

**Branch:** in `gatojs-docs` and `gatojs-website`, after the release that merges `feat/gato-task-modes` ·
**Depends on:** T4 merged into `main` and released.

**Model:** implementer Sonnet; reviewer Opus.

**Files:** gatojs-docs `guides/testing` (the two modes, the line, `task:mode`, `mutation-gate.project.json`, the new
`test:mutation:task` options and splitting large runs), `guides/ai-agents` (the two `gato-task` paths);
gatojs-website: one sentence that projects get tests-first without mutation runs by default.

**Gates:** the docs repository's own build/lint; links to `docs.gatojs.com` pages resolve.

## Order and parallelism

```
Setup → T1 → T2 ─┐
Setup → T3 ──────┴→ T4 → merge to main (release) → T5
```

T3 runs in parallel with T1 and T2 (different files except `package.json` and `scripts/mutation-gate.ts`; T3 rebases
its small `mutation-gate.ts` change on T2). Each task merges into `feat/gato-task-modes` only after its local gates and
the draft pull request's CI is green. Release: semantic-release, GatoJS 0.61.0 (`feat`), `core` 0.51.0; no
`gatoFormat` bump; `gato-cli` and `create-gato-app` unchanged.

## Model summary

| Task                               | Test-writer       | Implementer | Test-reviewer |
| ---------------------------------- | ----------------- | ----------- | ------------- |
| T1 task-mode reader                | Opus              | Sonnet      | Opus          |
| T2 gate per mode, ownership, stale | Opus              | Opus        | Opus          |
| T3 `test:mutation:task` runner     | Opus              | Opus        | Opus          |
| T4 AGENTS/CLAUDE/skill/agents      | Sonnet (one test) | Sonnet      | Opus          |
| T5 docs and website                | —                 | Sonnet      | Opus          |

## Open questions

1. A project that edited its shipped `mutation-gate.json` gets a conflict on `gato update` when the file leaves
   `core`. Acceptable as is, or should `update` print a hint to move entries to `mutation-gate.project.json`
   (a `gato-cli` change, not planned here)?
2. The full-run `stryker.config.json` keeps `checkers: ["typescript"]` (only task runs default to `[]`). Change it too?
