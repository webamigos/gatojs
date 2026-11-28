# ADR-25: Adversarial tests: the tester is not the implementer, and tests are read-only for the implementer

**Status:** Accepted
**Date:** 2026-10-27
**Decided by:** not recorded; the system was introduced by commits `0650fc4` and `e40c0e8` after the research of 2026-10-27

## Context

An adversarial test is meant to break the code, not to confirm what its author assumed. Research on tests written by AI agents collected three observations:

- assertions a model generates reflect what the code does, not what it should do;
- tests written after faulty code found 14% of bugs, tests written independently 25%, because the bug carries from the code into the test and they agree;
- agents with access to tests can change them instead of fixing the code.

The plan 1 test audit confirmed this in the repository: tests were weak where they mocked the file holding a security rule or checked two examples of a longer list.

## Decision

- A task's tests are written by a different agent than the code: the `test-writer` subagent (`.claude/agents/test-writer.md`), a separate agent session with its own context. It writes them from the plan and signatures, before implementation, without reading the implementation.
- The implementer cannot change tests: in the implementation phase the hook `.claude/hooks/protect-tests.mjs` blocks edits to test files, and a wrong test is reported by the implementer.
- The strength of the tests is judged by the `test-reviewer` subagent (`.claude/agents/test-reviewer.md`), with no `Edit` and `Write` tools, by measuring them with mutations ([ADR-26](26-mutation-testing-and-a-gate-for-critical-files.md)).
- The rules for writing tests (literals as expected values, negative tests on boundaries, mocking only I/O, property tests for pure functions) and the task flow are in `AGENTS.md`, "Tests that try to break the code".
- The phase marker is the file `.gato/phase` containing `implement`; the hook still reads the older `.superpowers/phase` for compatibility (`LEGACY_PHASE_FILE` in `.claude/hooks/protect-tests.mjs`). The agent task workflow that writes it is [ADR-57](57-the-agent-workflow-is-shipped-by-gatojs.md).

## Rejected alternatives

- A bare instruction "write good tests" (the research: it is not enough).
- The phase marker as an environment variable `WA_PHASE=implement` (the research names both options; a phase file was chosen).

## Consequences

- The block works when the orchestrator (the agent that runs the task and launches the subagents) writes `implement` to the phase file. The file is in `.gitignore`, so the block covers the working copy where it was set and, when that is the project directory of the Claude Code session (`$CLAUDE_PROJECT_DIR`), also the other working copies edited in that session.
- The hook does not catch a write through the shell (for example a heredoc in Bash).

## Enforcement

- The hook `.claude/hooks/protect-tests.mjs` (registered in `.claude/settings.json`), tests `.claude/hooks/protect-tests.test.mjs` in `npm run test:hooks`.
- Agent definitions in `.claude/agents/`.
- Separating tester and implementer, literals and a red run before implementation: a process convention, checked by the reviewer and measured by mutations ([ADR-26](26-mutation-testing-and-a-gate-for-critical-files.md)).

## Sources

- Commits `0650fc4` and `e40c0e8`; `AGENTS.md`, "Tests that try to break the code"; `CLAUDE.md`, "Tests"; the [research](../notes/2026-10-27-adversarial-testing-research.md) and the [plan 1 test audit](../notes/2026-10-27-plan-1-adversarial-audit.md).
