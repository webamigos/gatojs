# ADR-85: A project's AI workflow is conventions, skills and checks, not a runner

**Status:** Accepted
**Date:** 2026-12-05
**Decided by:** Patryk, written up by an agent (spec `docs/specs/2026-12-04-software-factory.md`)

## Context

GatoJS projects are built largely by AI agents: Claude Code, Codex, Cursor and others. By ADR-81 a project already
runs `gato-task` in light mode, but several pieces were missing: nothing helped an agent turn an idea into a spec and
a plan, a project had no file for its own rules, the test lock worked only in Claude Code (a hook), and there was no
agreed way to end a task with a pull request. One option was a runtime, `gato factory run <plan>`, that spawns agents
in worktrees. Agent CLIs change monthly, so a spawn layer inside `gato-cli` would be the first part of GatoJS that
breaks without a GatoJS change.

## Decision

- The workflow is conventions, skills, small scripts and documents that any agent can follow. GatoJS ships no runner,
  no hosted service and no workflow that runs an agent on issues.
- Core ships five workflow skills in `.agents/skills/` (it ships eight skills in all; the others are `gato-extend`,
  `gato-new-module` and `gato-upgrade-dependency`): `gato-spec` (idea to spec), `gato-plan` (spec to phased tasks with
  Behaviors), `gato-task` (tests first, locked tests, review), `gato-ship` (one plan task to a branch, gates, review
  and a pull request that is never merged by the agent) and `gato-code-review` (the invariants `npm run verify`
  cannot check). Specs and plans live in `docs/specs/` and `docs/plans/` of the project.
- The test lock has two parts. The `.claude/hooks/protect-tests.mjs` hook prevents an edit in Claude Code only.
  `npm run task:guard -- --base <sha>` (`scripts/lib/task-guard.ts`) lists the test paths and the lock-adjacent files
  changed since the tests commit, for every agent, and exits 1 on a test path.
- `gato create` writes `AGENTS.project.md` once, with no hash, so `gato update` never touches it. It holds the line
  `Task mode: light`. A project is light unless the file says `Task mode: strict`; the GatoJS repository is always strict.
- The local CodeRabbit review before a pull request is optional (ADR-55): `gato-code-review` stays the only required
  review, and the CodeRabbit step is a documented procedure, not a wrapper script.

## Rejected alternatives

- A runner (`gato factory run`): ties GatoJS releases to agent CLIs that change monthly. Revisit after the skills have
  been used in two real projects.
- A `factory` module chosen in the wizard: the skills are passive and small, and a module owning part of
  `.agents/skills/**` would make the skills differ per project, which the shared `gato-task` text cannot assume.
- A wizard question for the task mode: a one-line edit, and the question would nudge projects towards strict.
- A `Bash` matcher in the hook to guard test paths: fragile (`sed -i`, `tee`, heredocs, `node -e`).
- An agent that works on labelled issues in a workflow: it feeds attacker-controlled text to an agent with shell access
  and credentials; a separate spec would have to design the gate.

## Consequences

- Skills, `AGENTS.md`, `CLAUDE.md` and `npm run task:guard` work in every agent. Hooks and the `test-writer` and
  `test-reviewer` subagents work only in Claude Code; other agents follow the same rules by hand.
- The hook prevents, `task:guard` detects: an agent that rewrites history or edits through a path the guard does not
  see is not stopped by either. The lock is advisory against a determined agent, and the reviewer still reads the diff.
- `gato-ship` pushes and opens a pull request. The "never merge" rule is the skill's text, not a technical block.
- A project's rules go in `AGENTS.project.md`, which wins over generic advice and never over the hard rules.

## Enforcement

- `src/__tests__/architecture/agent-files-name-the-task-mode.test.ts`: the `gato-new-module` skill opens with the
  task mode line and keeps mutation testing scoped to strict mode, section 5 of the `gato-code-review` skill scopes its
  gate and Stryker lines to strict mode and says light mode has no `mutation-gate.json`, and `AGENTS.md` cites no
  `docs/` path and links the AI agents guide.
- `src/__tests__/architecture/task-mode-is-documented.test.ts`: `AGENTS.md`, the `gato-task` skill and the `test-reviewer`
  agent name the mode command, and `CLAUDE.md` scopes the mutation review to strict mode.
- `src/__tests__/architecture/agent-spec-plan-skills.test.ts`: `gato-spec` and `gato-plan` exist with their templates and
  `gato-task` points to `gato-plan`.
- `src/__tests__/architecture/agent-ship-skill.test.ts`: `gato-ship` keeps its steps, forbids merging and force-pushing
  and keeps the CodeRabbit step optional.
- `scripts/lib/task-guard.ts`: the `task:guard` classification of test and lock-adjacent paths.
- `packages/gato-cli/src/doctor/agents.ts`: `gato doctor --agents` fails when `.claude/settings.json` has no `PreToolUse`
  hook running the shipped hook scripts (matched by script path), when it sets `disableAllHooks`, or when `AGENTS.md`
  is over the byte budget; it warns about a stale `.gato/phase` and a skill without its Claude link. Not part of
  `npm run verify`, which legitimately runs while the phase says `implement`.

## Sources

- `docs/specs/2026-12-04-software-factory.md` (decisions D1 to D12, section 9) and `docs/plans/2026-12-04-software-factory.md`.
- ADR-55, ADR-81.
- Pull requests 230, 231, 232, 234, 235 and 236.
