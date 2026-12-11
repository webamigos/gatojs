# `gato-task` modes: strict in GatoJS, light in projects

Status: **implemented** (#183, #193; ADR-81; GatoJS 0.61.0; docs gatojs-docs#15, website gatojs-website#5). Checked 2026-12-11.

Date: 2026-12-02. Drafted by an agent for Patryk. **Status: direction decided** (Patryk, 2026-12-02); the open
questions in section 6 are answered in the plan. Implementation starts after the `gato` rename release (T8, GatoJS
0.60.0), so this spec uses the post-rename names (`.gato/state.json`, `npm run gato --`, `gato/`). ADR-81 records the
decision.

## 1. Problem

Every project created from GatoJS inherits the full task workflow of the GatoJS repository: `CLAUDE.md`, `AGENTS.md`,
the `gato-task` skill, the `test-writer` and `test-reviewer` agents and `mutation-gate.json`. For every feature or fix
that means three agents in sequence, `npm run test:mutation:task` (Stryker) and the critical-file gate.

During the `gato` rename (2026-12-01/02) Stryker alone took 20 minutes to 5 hours per task on a developer machine
(T2b: over an hour at load 12; T4: 869 mutants, a single run stopped at the 2-hour limit and had to be split into four
groups). The TypeScript checker gives false `CompileError` results, so every run needs a scoped Vitest config and
`checkers: []` by hand. In a product built on GatoJS this cost hits every small change and hurts the developer
experience.

Most of what the mutation gate protects in a project is GatoJS code: auth, organizations, service mode, the CLI. That
code is mutation-tested in the GatoJS repository before a release and protected in the project by content hashes
(`protect-gato-files`, `doctor --files`). Re-testing it in every project adds cost and no safety.

## 2. Decision (owner, 2026-12-02)

| Where              | Mode                                   | Per task                                                                                                                                                       |
| ------------------ | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GatoJS repository  | `strict` (today's workflow, unchanged) | plan with Behaviours and Mutations to kill → `test-writer` → locked tests → implementer → `test-reviewer` with Stryker → critical-file gate → `npm run verify` |
| Projects (default) | `light`                                | plan with Behaviours → `test-writer` writes tests first (tester ≠ implementer stays) → locked tests → implementer → `npm run verify` → `gato-code-review`      |
| Projects (opt-in)  | `strict`                               | the full workflow, for a team that wants it                                                                                                                    |

In `light` mode Stryker is not part of a task. It stays available:

- on demand: `npm run test:mutation:task -- <files>` for code the team judges risky;
- in CI: the existing `workflow_dispatch` mutation workflow, or a scheduled (nightly or weekly) run, reporting without
  blocking;
- for the project's own security code (its own access rules, organization isolation in its own modules), the plan of a
  task may still list Mutations to kill; the reviewer then runs Stryker on those files only.

## 3. What changes

1. **Shipped instructions.** `CLAUDE.md` and `AGENTS.md` (core-owned, shipped into projects) say which mode applies:
   strict in the GatoJS repository, light in a project unless it opts in. The "Tests" hard rules keep "tests first,
   by a different agent" and "expected values are literals" in both modes; the mutation rules move under "strict mode".
2. **`gato-task` skill.** One skill, two paths. It reads the mode first (section 4) and skips the mutation steps in
   light mode.
3. **`test-reviewer` agent.** In light mode it runs the checklist (literals, negative tests, mocks only for I/O,
   strict error assertions) without Stryker, unless the plan lists Mutations to kill.
4. **`mutation-gate.json` in projects.** The critical list names GatoJS files today. In a project it becomes the
   project's own list (empty by default), so `npm run test:mutation:gate` only judges project code. The GatoJS
   repository keeps its list.
5. **Faster Stryker where it stays** (both repositories): incremental mode by default; `test:mutation:task` mutates
   the changed lines (`git diff` ranges) and uses a related-tests Vitest config generated for the given files;
   `checkers: []` as the documented default while the TypeScript checker reports false errors; full runs only before a
   release.
6. **Docs.** gatojs-docs: guides/testing and guides/ai-agents describe the two modes; the website mentions that
   projects get tests-first without mutation runs by default.

## 4. How the mode is chosen

Rule: the GatoJS repository is strict; a project is light unless it opts in. Detection must work for agents (they read
text) and for scripts (the gate).

Recommended: the presence of `gato/gato.json` marks the GatoJS repository (already the repository guard since T3b);
a project opts in to strict with one line in `AGENTS.project.md` (`Task mode: strict`) that the skill and the reviewer
read, and the gate script reads the same line. No state-file change, so no `gatoFormat` bump.

Alternative: a `testing: "light" | "strict"` key in `.gato/state.json`. Machine-readable, but it changes the state
schema (format bump, migration) for a team preference.

## 5. Behaviours (for the plan)

- A project created by `create-gato-app` without changes: `gato-task` runs no Stryker step; `npm run verify` is the
  gate; `npm run test:mutation:gate` passes with no critical files.
- The same project with `Task mode: strict` in `AGENTS.project.md`: the skill and the reviewer run the mutation steps.
- The GatoJS repository: unchanged behaviour; the critical-file gate still blocks a surviving mutant without an
  `allowed` entry.
- `npm run test:mutation:task -- <file>` mutates only the changed lines of that file and finishes without a manual
  scoped config.

## 6. Open questions (answered in the plan)

1. Mode switch: `AGENTS.project.md` line (recommended) or a state-file key.
2. Scheduled mutation workflow in projects: off, weekly, or nightly by default.
3. Whether light mode keeps `test-writer` as a separate agent always, or allows the implementer to write tests for
   trivial changes (copy, styles). Recommendation: keep the separate agent; it is cheap compared with Stryker and is
   the main protection against tests that only restate the code.

## 7. Out of scope

- Changing the strict workflow of the GatoJS repository beyond the Stryker speed-ups.
- Removing Stryker from projects; it stays installed and documented.
