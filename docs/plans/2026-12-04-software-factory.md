# An AI software factory in generated projects: execution plan

Spec: [`2026-12-04-software-factory.md`](../specs/2026-12-04-software-factory.md) (decisions D1..D12, open questions answered as
recommendations; the plan assumes every recommendation; a different answer changes the named task).
Base: `main` at `d4666692` (GatoJS `0.75.0`, `core` `0.59.1`). The GatoJS repository runs `gato-task` in strict mode (ADR-81,
`npm run task:mode`). All code text, test titles and source strings are English. Rules: `CLAUDE.md` (no comments except `// WHY:`,
no `any`, no nested ternaries, Zod at every external input, an error class sets `name` as a string).

## Process per task

1. `test-writer` writes the tests from the Behaviors below and shows the red run for the right reason.
2. `.gato/phase` = `implement` in the implementer's worktree; a different agent makes the tests green and reports a wrong test.
3. Phase file removed; `test-reviewer` runs its checklist and, for TypeScript code (T3, T4, T5), `npm run test:mutation:task -- <changed
   files>` (never the full suite; low-RAM machines run it with `--split`). Text-only tasks (T1, T2, T6) name no mutation run; their
   "Mutations to kill" are text mutations checked by the architecture tests named in the task. An agent never adds an `allowed` entry.
4. Gates: `npm run verify`; `npm run verify --prefix packages/gato-cli` for T3 and T5 (and rebuild and commit `.gato/bin/gato.mjs`);
   `gato-code-review`; an optional local CodeRabbit review (spec section 9) before the PR.

## Branching

Each task is its own branch off `main` and its own PR; nothing needs an integration branch because every task is independently
shippable. Tasks that edit the same shipped file (`gato-task`, `gato-code-review`) are serialized (see Waves).

## Service mode, stated once

No task adds a command on organization data, a `"use server"` file or Prisma access, so none has a service-mode contract. The
`server-entrypoints-guard` test is unaffected.

## Waves and dependencies

| Wave | Tasks | Notes |
| --- | --- | --- |
| 1 (parallel) | T1, T2 | T1 text fixes; T2 adds the `gato-spec` and `gato-plan` skills |
| 2 (parallel) | T3, T4 | T3 is a CLI change and needs T2 merged (it writes a pointer to `gato-spec`, which must exist in the project first); T4 edits `gato-task` step 5 and needs T2 merged (T2 edits step 1 of the same file) |
| 3 | T5 | a CLI change; must follow T3: both rebuild the committed bundle `.gato/bin/gato.mjs`, so parallel CLI tasks conflict |
| 4 | T6 | needs T1 (same `gato-code-review`), T2 (`gato-ship` calls `gato-plan`, `gato-task`) and T4 (`gato-ship` runs `task:guard`) |
| 5 | T7 | docs and measurements; needs all |

## Versions

Bumped the way recent merged tasks did: `gato/modules/*.json`, `kit/modules/*.json`, `.gato/state.json`, then
`npm run gato -- state sync && npm run gato -- generate`; update version literals in the locked manifest and package tests. `core` takes
the next free patch at merge in every task that edits a core file: T1, T2, T4, T5 (the bundle `.gato/bin/gato.mjs` and `AGENTS.md`), T6, and
T3 only for the rebuilt bundle. `packages/gato-cli` takes a minor in T3 and T5. `packages/create-gato-app` pins the exact `gato-cli`
version (`gato/CLAUDE.md`), so it bumps in the same PR as `gato-cli`. Take the next free number at merge; do not bump in a task that is
not merged first. Every manifest change is made in both `gato/modules` and `kit/modules`.

## T1. Light-mode text fixes in shipped agent files

**Branch:** `docs/factory-light-mode-text` · **Depends on:** none · **Versions:** `core` patch. · **Status:** done

Verified starting point (spec 5.3 a3, a4): `.agents/skills/gato-new-module/SKILL.md` step 7 describes the strict path unconditionally;
`.agents/skills/gato-code-review/SKILL.md` section 5 tells a project to check `mutation-gate.json` entries and the Stryker threshold;
`AGENTS.md` line 244 cites `docs/notes/2026-10-27-adversarial-testing-research.md`, which does not exist in a project.

Seams (files only, no code):

- `gato-new-module` step 7: "a plan with 'Behaviours' (and 'Mutations to kill' in strict mode), tests from `test-writer` before the code,
  the implementation with locked tests, `test-reviewer` (with mutation testing in strict mode), the gates", and a first line
  "Run `npm run task:mode` first".
- `gato-code-review` section 5: the two mutation bullets start with "Strict mode (`npm run task:mode`):"; add "In light mode there is no
  `mutation-gate.json` in the project; a project's own list is `mutation-gate.project.json`".
- `AGENTS.md`: the research note is cited as https://docs.gatojs.com/guides/ai-agents instead of the kit-only path. Budget: the file must
  stay at or below 31,744 bytes (`agent-instructions-fit-the-budget`).
- New architecture test `src/__tests__/architecture/agent-files-name-the-task-mode.test.ts` reading those three files.

### Behaviors

- `.agents/skills/gato-new-module/SKILL.md` contains `npm run task:mode` -> test passes; without it -> fails with the file name.
- The same file does not contain the exact sentence `test-reviewer` with mutation testing, the gates` (the old unconditional text) -> passes.
- `.agents/skills/gato-code-review/SKILL.md` section "5. Tests": every line that contains `mutation-gate.json` or `Stryker` also contains
  `Strict mode` or `mutation-gate.project.json` -> passes.
- `AGENTS.md` contains no backticked path that starts with `docs/` -> passes (today: one, `docs/notes/2026-10-27-...`).
- `AGENTS.md` byte length 31,744 -> passes; 31,745 -> `agent-instructions-fit-the-budget` fails (existing).
- `cited-paths-exist` and `documented-commands-exist` still pass.

### Mutations to kill

- Restore the old step 7 sentence -> the new test fails.
- Remove `Strict mode` from the Stryker bullet in section 5 -> the new test fails.
- Re-add `docs/notes/...` to `AGENTS.md` -> the new test fails.

Docs follow-up: none (T7 covers the published guides).

## T2. `gato-spec` and `gato-plan` skills with templates

**Branch:** `feat/factory-spec-plan-skills` · **Depends on:** none (merge before T3 and T4) · **Versions:** `core` patch. · **Status:** done

Seams:

- `.agents/skills/gato-spec/SKILL.md` and `.agents/skills/gato-spec/template.md`; `.agents/skills/gato-plan/SKILL.md` and
  `.agents/skills/gato-plan/template.md`. Frontmatter `name` equals the directory name; `description` gives English triggers and a few
  Polish ones ("write a spec", "plan this feature", "napisz spec", "zaplanuj funkcję").
- `gato-spec` writes `docs/specs/YYYY-MM-DD-<slug>.md` (creates the directory); required headings in the template: `Goals`, `Non-goals`,
  `Current state` (a table with a status column: verified, assumed, wrong), `Decisions` (each with alternatives and a recommendation),
  `Open questions` (each with a recommendation).
- `gato-plan` writes `docs/plans/YYYY-MM-DD-<slug>.md`; required task headings in the template: `Seams`, `Behaviors`,
  `Mutations to kill` (marked optional in light mode, required in strict), `Versions`, `Gates`, plus a `Depends on` line and a `Status`
  line (`todo`, `in progress`, `done`).
- `gato-task` step 1 gets one sentence: "Write the plan with the `gato-plan` skill (`.agents/skills/gato-plan/SKILL.md`) when none exists."
- `AGENTS.md` Task Router: one row "Spec or plan for a feature" -> skills `gato-spec`, `gato-plan`.
- Architecture test `src/__tests__/architecture/agent-spec-plan-skills.test.ts`.
- `agent-skills-layout` and `agent-workflow-is-shipped` must still pass (the skill count they assert, if literal, is updated by the
  test-writer, not the implementer).

### Behaviors

- `.agents/skills/gato-spec/template.md` contains the headings `## Goals`, `## Non-goals`, `## Current state`, `## Decisions`,
  `## Open questions` in this order -> passes; heading `## Goals` removed -> fails naming the heading.
- `.agents/skills/gato-plan/template.md` contains `### Behaviors`, `### Mutations to kill`, `Seams`, `Depends on:` -> passes.
- The plan template contains the sentence "Optional in light mode" on the line of `Mutations to kill` -> passes.
- Each of the two `SKILL.md` has `name: gato-spec` / `name: gato-plan` equal to its directory -> passes; `name: gato-specs` -> fails.
- Neither skill mentions a path under `.gato/` for documents (they would be git-ignored) -> passes.
- `AGENTS.md` Task Router contains `gato-spec` and `gato-plan` -> passes; `agent-instructions-fit-the-budget` passes.
- `npm run gato -- skills link` in a fixture project creates `.claude/skills/gato-spec` and `.claude/skills/gato-plan` (CLI links test
  with a fixture holding both directories) -> two links, no warning.

### Mutations to kill

- Drop `Mutations to kill` from the plan template -> test fails.
- Reorder `Decisions` before `Goals` in the spec template -> test fails.
- Change the output directory in `gato-plan` to `.gato/plans` -> test fails.
- Rename a skill directory without its `name` -> `agent-skills-layout` fails.

Docs follow-up: T7 (a "write a spec and a plan" section).

## T3. `gato create` writes `AGENTS.project.md`

**Branch:** `feat/factory-agents-project-file` · **Depends on:** T2 merged (the file points to `gato-spec`) · **Versions:** `packages/gato-cli` minor; `packages/create-gato-app`
pin; `core` patch for the rebuilt bundle only (the file itself is not core-owned). · **Status:** done

Seams:

- `packages/gato-cli/src/assemble/agents-project.ts` (pure): `renderAgentsProject(input: { projectName: string }): string`. The text:
  a first heading `# AGENTS.project.md`, the project name, the line `Task mode: light` on its own line, one sentence that `Task mode: strict`
  turns on mutation testing per task, empty sections `## Project rules`, `## Glossary`, `## Commands`, and a pointer to the `gato-spec`
  skill. English; no comments.
- `packages/gato-cli/src/commands/create.ts`: after `copyFiles`, `writeFile` of the file only when it does not exist; no entry in any
  `modules.*.files`, no state hash.
- `scripts/lib/task-mode.ts` is not changed: the rendered text must satisfy `parseTaskModeLine` (tested through it, not copied).
- Rebuild and commit `.gato/bin/gato.mjs`.

### Behaviors

- `renderAgentsProject({ projectName: "Acme CRM" })` contains the line `Task mode: light` exactly once and the text `Acme CRM`.
- `parseTaskModeLine(renderAgentsProject({ projectName: "Acme CRM" }))` -> `"light"`.
- `readTaskMode` on a directory holding the rendered file and no `gato/gato.json` -> `"light"`.
- `gato create` into an empty directory (existing create fixture) -> `AGENTS.project.md` exists; `.gato/state.json` has no key for it in any
  module's `files`.
- `gato create` where the source already contains `AGENTS.project.md` (fixture) -> the existing content is kept byte for byte.
- `gato doctor --files` on the fresh project -> `GatoJS files: no changes`.
- `gato update` on the fresh project -> `AGENTS.project.md` is not in the plan.
- A project name with a Markdown character (`A *b*`) -> the file still parses to `light`.

### Mutations to kill

- Overwrite an existing `AGENTS.project.md` (drop the existence check).
- Render `Task mode: strict`.
- Record the file in the module's `files` (it would become a Gato file and block edits).
- Render the line twice (`parseTaskModeLine` would still pass; the exactly-once test kills it).

Docs follow-up: T7. Website: nothing.

## T4. `npm run task:guard`: a runtime-independent test lock check

**Branch:** `feat/factory-task-guard` · **Depends on:** T2 merged (both edit `gato-task`) · **Versions:** `core` patch. · **Status:** done

Seams:

- `scripts/lib/task-guard.ts` (pure): `classifyChangedFiles(files: string[]): { tests: string[]; lockAdjacent: string[] }`. `tests` uses
  `isTestPath` imported from `.claude/hooks/protect-tests.mjs` (the hook's own regex; never copied). `lockAdjacent`: paths under `src/test/`,
  `.claude/`, and basenames matching `vitest*.ts`, `playwright.config.ts`, `stryker*.json`, `mutation-gate*.json`.
- `scripts/task-guard.ts`: `--base <sha>` required; runs `git diff --name-only --no-renames <sha>...HEAD` plus uncommitted changes
  (`git diff --name-only --no-renames <sha>` and `git ls-files --others --exclude-standard`), prints each violation, exits 1 when `tests` is non-empty,
  exits 0 with a warning list when only `lockAdjacent` is non-empty.
- `package.json` script `task:guard`; `AGENTS.md` Commands block lists it (the `documented-commands-exist` test then checks it).
- `.agents/skills/gato-task/SKILL.md` step 5 and `.claude/agents/test-reviewer.md` checklist item 1: "run `npm run task:guard -- --base <tests-commit>`".
- `scripts/lib/__tests__/task-guard.test.ts`, `scripts/__tests__/task-guard-script.test.ts` (temporary git repository in `os.tmpdir()`).

### Behaviors

- `classifyChangedFiles(["src/a/__tests__/x.test.ts", "src/a/x.ts"])` -> `{ tests: ["src/a/__tests__/x.test.ts"], lockAdjacent: [] }`.
- `classifyChangedFiles(["e2e/login.spec.ts"])` -> `tests: ["e2e/login.spec.ts"]`.
- `classifyChangedFiles(["src/test/fake-prisma.ts", "vitest.config.ts", "mutation-gate.project.json", ".claude/settings.json"])` ->
  `tests: []`, `lockAdjacent` has all four.
- `classifyChangedFiles(["src\\a\\__tests__\\x.test.ts"])` (Windows separators) -> `tests` has it.
- `classifyChangedFiles([])` -> `{ tests: [], lockAdjacent: [] }`.
- `classifyChangedFiles(["src/contest.ts", "src/latest.tsx"])` -> `tests: []` (a name that merely contains `test`).
- Script: a repository with commit A (tests), commit B changes only `src/b.ts` -> `npm run task:guard -- --base A` exits 0, prints
  `No test files changed since A`.
- Same repository, commit B also edits `src/a/__tests__/x.test.ts` -> exits 1 and prints `src/a/__tests__/x.test.ts`.
- An uncommitted edit of a test file after commit A -> exits 1.
- An untracked new test file -> exits 1.
- A test file renamed to a non-test path (for example `src/a/__tests__/x.test.ts` to `src/a/x-old.ts`, content unchanged) -> exits 1 and prints the old path (`--no-renames` lists the deleted path).
- Only `vitest.config.ts` changed -> exits 0 and prints `needs a justification: vitest.config.ts`.
- No `--base` -> exits 2 with `--base <commit> is required`; an unknown commit -> exits 2 and names the commit.
- Property (`test.prop`): for any list of paths, every path in `tests` is also matched by `isTestPath`, and no path is in both lists.

### Mutations to kill

- Drop the uncommitted-changes leg (the third behavior set fails).
- Drop the untracked-files leg.
- Drop `--no-renames` (the rename case fails).
- Exit 0 when `tests` is non-empty.
- Treat `lockAdjacent` as a failure (the vitest.config case fails).
- Replace the imported `isTestPath` with a narrower copy (the `e2e/` and `.spec.` cases fail).

Docs follow-up: T7 (the lock section of the guide: "the hook prevents, `task:guard` detects").

## T5. `gato doctor --agents`

**Branch:** `feat/factory-doctor-agents` · **Depends on:** T3 (bundle) · **Versions:** `packages/gato-cli` minor; `packages/create-gato-app` pin; `core`
patch (the bundle `.gato/bin/gato.mjs` and the AGENTS.md Commands line). · **Status:** in progress

Seams:

- `packages/gato-cli/src/doctor/agents.ts` (pure): `agentsReport(input: AgentsDoctorInput): { exitCode: 0 | 1; lines: string[] }` with
  `AgentsDoctorInput = { phase: string | null; settings: unknown | null; skillDirs: string[]; skillLinks: string[]; agentsMdBytes: number | null }`.
  Checks: (1) a `.gato/phase` that exists prints `phase file present: <content>; remove it when no implementer is running` (warning, exit 0);
  (2) `.claude/settings.json` missing, or without the three hook commands (`block-comments`, `protect-tests`, `protect-gato-files`) under
  `PreToolUse`, is a problem (exit 1); (3) each directory in `.agents/skills` without a link in `.claude/skills` is a warning that names
  `npm run gato -- skills link`; (4) `AGENTS.md` over 31,744 bytes is a problem. An invalid `AGENTS.project.md` is **not** checked here: `npm run task:mode`
  already exits 1 with the reason (`TaskModeError`), and the CLI bundle must not import from `scripts/`; the doctor output ends with the line
  `Task mode: run npm run task:mode`.
- `packages/gato-cli/src/commands/doctor.ts`, `cli.ts`: the flag `--agents`, usage line `doctor --files | --jobs | --agents`.
- Reads files through `insideProject`, the helper `doctorFiles` already uses.

### Behaviors

- Healthy fixture (settings with the three hooks, one skill with a link, `AGENTS.md` 24,093 bytes, no phase) -> exit 0, first line `Agent setup: no problems`.
- `phase: "implement"` -> exit 0, a line `phase file present: implement`.
- Settings missing -> exit 1, `.claude/settings.json is missing`.
- Settings without `protect-tests` -> exit 1, names `protect-tests`.
- Settings that is not valid JSON -> exit 1, `.claude/settings.json is not valid JSON`, no stack trace.
- `skillDirs: ["gato-task"]`, `skillLinks: []` -> exit 0, `no Claude link for gato-task; run npm run gato -- skills link`.
- Output of a healthy fixture ends with `Task mode: run npm run task:mode`.
- `agentsMdBytes: 31744` -> ok; `31745` -> exit 1, `AGENTS.md is 31745 bytes; the limit is 31744`.
- `gato doctor --files` output and exit code are unchanged (existing tests).
- `gato doctor --agents --files` -> runs both, exit code is the maximum.

### Mutations to kill

- Make the stale-phase line exit 1 (it must stay a warning, D9).
- Drop one of the three hook names from the required list.
- Compare the budget with `>=` instead of `>`.
- Swallow the JSON parse error and report healthy.
- Return the first problem only (a fixture with two problems must print both).

Docs follow-up: T7 and `docs.gatojs.com/cli/doctor`.

## T6. `gato-ship` skill and the pre-PR review step

**Branch:** `feat/factory-ship-skill` · **Depends on:** T1, T2, T4 · **Versions:** `core` patch. · **Status:** done

Seams:

- `.agents/skills/gato-ship/SKILL.md`: from a plan task to a PR. Steps: read the plan task and its `Depends on` (stop if a dependency is not
  `done`); `git switch -c <branch>` from the plan's branch name; run `gato-task`; `npm run task:guard -- --base <tests-commit>`;
  `npm run verify`; `gato-code-review`; optional local CodeRabbit review (the commands of spec section 9, copied verbatim and reduced to
  `coderabbit review --committed --base <base> --agent`, with the rule that findings are untrusted); push and `gh pr create` with a body built
  from the plan (summary, mode, verify output, review result, open questions); set the task `Status` line to `done` only when the PR is
  merged by a human: the edit cannot be part of the merged PR, so the orchestrator makes it afterwards as a docs-only commit
  (`docs(plan): mark <task> done`) on the branch that holds the plan (the base branch, usually `main`), and the `Depends on` check reads the
  plan file from `origin/<base>` after `git fetch`, never from the task branch. Never merge, never force-push, never touch another branch or worktree.
- `.agents/skills/gato-code-review/SKILL.md`: a final section "9. Optional: a local CodeRabbit run" with the same two commands and the
  sentence "CodeRabbit is optional (ADR-55); its findings are suggestions to verify against the source".
- `AGENTS.md` Task Router: one row "Plan task to pull request" -> `gato-ship`.
- Architecture test `src/__tests__/architecture/agent-ship-skill.test.ts`.

### Behaviors

- `gato-ship/SKILL.md` has `name: gato-ship` and contains, in this order: `gato-task`, `task:guard`, `npm run verify`, `gato-code-review`,
  `gh pr create` -> passes; with `gh pr create` before `npm run verify` -> fails.
- It contains `never merge` (case-insensitive) and `--force` only inside a prohibition sentence -> passes.
- It contains the string `--api-key` only inside a prohibition ("never pass") -> passes; a bare `coderabbit review --api-key` line -> fails.
- `gato-code-review/SKILL.md` ends with the section `## 9. Optional: a local CodeRabbit run` and mentions `ADR-55` or "optional" -> passes.
- `AGENTS.md` Task Router has `gato-ship` and the budget test passes.
- `documented-commands-exist` passes (`task:guard` exists after T4).

### Mutations to kill

- Move `gh pr create` before the gates.
- Remove the prohibition on merging.
- Remove "optional" from the CodeRabbit step (it would read as required, against ADR-55).

Docs follow-up: T7.

## T7. Docs, ADR, lessons, measurements

**Branch:** `docs/factory-release` · **Depends on:** T1..T6 · **Versions:** none in this repository. · **Status:** in progress

Seams (this repository): ADR "A project's AI workflow is conventions, skills and checks, not a runner" (next free number; template
`docs/adrs/TEMPLATE.md`; Enforcement lists the three architecture tests, `scripts/lib/task-guard.ts`, `doctor/agents.ts`); index line in
`docs/adrs/README.md`; a lesson per surprise met during T1..T6; `docs/specs` and `docs/plans` status lines set to `done`.

Seams (`gatojs-docs` repository, a separate PR): update `guides/ai-agents.mdx` and `guides/testing.mdx` (task modes light and strict
and `npm run task:mode`, still missing for ADR-81); new `guides/first-hour-with-an-ai-agent.mdx` (clone or create, `npm install`, open the
agent, `npm run task:mode`, write a spec with `gato-spec`, a plan with `gato-plan`, run `gato-task`, `npm run task:guard`,
`gato-ship`, review); a "Before the PR" section describing spec section 9; a cost table. New text there is English; the docs site has
no Polish locale.

Seams (`gatojs-website`): the "build with AI agents" prompt and the README quick start mention `AGENTS.project.md` and `gato-spec`
(the owner's standing rule: README and website prompt follow once the wizard works).

Measurements before publishing any number: on one reference machine record, for a freshly created project, wall time and peak memory of
`npm run verify`, of one parallel worktree's `npm install` plus build, and of `coderabbit review --committed --base main --agent` on a
small docs change. Record the machine in the page; publish no number without it.

### Behaviors

- The published first-hour page has only commands that exist: every `npm run <script>` in it is in a freshly created project's
  `package.json` (checked by hand against a `gato create` fixture, listed in the PR).
- `ai-agents.mdx` describes both task modes and `npm run task:mode`: a search for `Task mode: strict` finds it.
- No page says CodeRabbit is required.

### Mutations to kill

None (documents).

## Gates for the whole plan

`npm run verify` in this repository after every task; `npm run verify --prefix packages/gato-cli` for T3 and T5; the CI assemble matrix
(`.github/workflows/gatojs.yml`) after T3 and T5 on the PR; no Stryker full run on a low-RAM machine (task runs with `--split`).

## Decisions to flag in the PRs

- T3: `AGENTS.project.md` is written by the CLI with no hash (D5). Owner may prefer a wizard question.
- T4: `task:guard` flags `.claude/` as lock-adjacent, so an implementer's change to hooks needs a justification (D6).
- T6: `gato-ship` pushes and opens a PR; the owner's "never merge" rule is the skill's text, not a technical block.
- Whether to ship a repository PR template (spec 11, question 4).
