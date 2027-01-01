---
name: gato-task
description: Run a GatoJS task that changes code with tests (a feature, a fix, a module) end to end - in a light or a strict mode - plan with behaviours, tests by `test-writer` before the code, an implementer with locked tests, `test-reviewer`, mutation testing in strict mode, then the gates. Use when starting or orchestrating any such task. Triggers - "implement this task", "run the plan", "fix this bug with a test", "new feature", "zadanie z testami", "wykonaj plan", "popraw błąd z testem".
---

# A GatoJS task with tests

A test written by the code's author, after the code, repeats the author's assumptions and passes trivially. So the tests are written by a different agent than the code, before it, and the implementer cannot edit them. The rules are in `AGENTS.md` ("Tests that try to break the code"); the reasons and the full walk-through are in at https://docs.gatojs.com/guides/ai-agents.

You are the **orchestrator**: the main agent session. You don't write the task's tests or code yourself; you run subagents, write and remove the phase file, and decide when a subagent reports a problem.

## Step 0: the mode

Run `npm run task:mode`. It prints `light` or `strict`. The GatoJS repository is always strict; a project is light unless `AGENTS.project.md` has the line `Task mode: strict`. Follow the matching path below.

Light path: steps 1 to 7 with the "Light" notes. Strict path: the same steps with the "Strict" notes.

## Steps

1. **Plan.** Write the plan with the `gato-plan` skill (`.agents/skills/gato-plan/SKILL.md`) when none exists. Save the task as a spec or plan file with a "Behaviours" section (input → expected result as a literal). Name the files and signatures. Light: no "Mutations to kill" section, unless a person asks for mutation tests. Strict: it is required (code changes a test must catch, e.g. "removing the `organizationId` filter", "the `member` role gets access").

   **Skeleton first.** When a task in a project starts a new feature, model, query, command or page, run its `npx gato new` command now (`.agents/skills/gato-new-module/SKILL.md`) and commit what it wrote. It is generated code without the logic of the task, so the tests still come before the implementation, and their author gets real paths and names.

2. **Tests first.** Run `test-writer` (`.claude/agents/test-writer.md`; another tool runs it as a separate session with that file as its prompt) with the plan and signatures, not the implementation. It shows a red run for the right reason: a missing export or a wrong value, not a syntax or import error. For integration tests give it `npm run test:integration -- <files>` and the `_test` database. Commit the tests.
3. **Lock the tests.** Write `implement` to `.gato/phase` in the implementer's working copy: its worktree when it has one (`mkdir -p .gato && printf 'implement\n' > .gato/phase`). The `.claude/hooks/protect-tests.mjs` hook then blocks `Edit`/`Write` on `__tests__/`, `*.test.*`, `*.spec.*` and `e2e/`. Agents without Claude Code hooks follow the same rule themselves.
4. **Implement.** Run an implementer subagent with the plan and the test files. It makes the tests green without touching them; a test it thinks is wrong is reported, not fixed, and a changed test goes back to `test-writer`.
5. **Unlock.** Remove the phase file (`rm .gato/phase`), then run `npm run task:guard -- --base <tests-commit>`; it exits 1 when the implementation changed a test file, whatever agent wrote it.
6. **Review the tests.** Run `test-reviewer` (`.claude/agents/test-reviewer.md`). Light: its checklist only, no Stryker. It takes longer than the task itself, so run it only when a person asks, and only on the files they name. Strict: it also runs `npm run test:mutation:task -- <files>` on the task's changed production files only (never the full `npm run test:mutation` suite) and `npm run test:mutation:gate`, then classifies every surviving mutant as a gap, an equivalent mutant or message text. Gaps go back to `test-writer`; security logic (auth, organizations, roles, guards, sign-up) has no gaps. New `allowed` entries (`mutation-gate.json`; a project: `mutation-gate.project.json`) are only proposed in the report; a human adds them.
7. **Gates.** `npm run verify`; `npm run test:integration` when the task touches data code (every new query or command has an organization isolation test); then the `gato-code-review` skill (`.agents/skills/gato-code-review/SKILL.md`). Report the results with numbers, and say what was not run.

## Optional helpers

The superpowers plugin (`superpowers@superpowers-marketplace`, recommended in `.claude/settings.json`) has generic skills that fit around these steps: brainstorming and writing-plans for step 1, subagent-driven-development for running steps 2–6 task by task. They are optional. Nothing in GatoJS needs them, and when one of them disagrees with this skill, this skill wins: it knows the phase file, the agents and the gates.
