# ADR-23: No comments in code

**Status:** Accepted
**Date:** 2026-10-26
**Decided by:** not recorded; the rule and the hook come from another Web Amigos project, ragen-rejestrio (commit `4e2c32b`), and entered the constraints of plan 1

## Context

The sources justify the rule in one sentence: code should explain itself through names, not comments (`CLAUDE.md`, plan 1). Plan 1 ported code from the source repositories and required removing comments on the way, and a hook was to stop them from coming back.

## Decision

In `.ts/.tsx/.js/.jsx/.mjs/.cjs/.mts/.cts` files no comments are written, and code explains itself through names. Allowed are only `// WHY: …` (at most 3 lines) for a non-obvious reason the code cannot show, and tool directives (`@ts-expect-error`, `eslint-disable…`, `@vitest-environment`, `prettier-ignore`, shebang). Comments are removed when code is ported from the sources.

## Rejected alternatives

None recorded.

## Consequences

- Instead of a comment: a better name, an extracted function or a named constant (the hook's message suggests it).
- Mutation exceptions are set in `mutate` in the Stryker configuration, not by a `// Stryker disable` comment ([ADR-26](26-mutation-testing-and-a-gate-for-critical-files.md)).
- The hook skips files in `node_modules/`, `generated/` and `components/ui/` (shadcn components) and lets through a few forms outside the list in `CLAUDE.md`, such as `/// <reference`.

## Enforcement

- The hook `.claude/hooks/block-comments.mjs`, registered in `.claude/settings.json` as `PreToolUse` for `Edit|Write`. It blocks an edit that adds a comment (exit code 2, a list of the lines found). Hook tests: `.claude/hooks/block-comments.test.mjs` (`npm run test:hooks`, part of `npm run verify`).
- The hook works only in Claude Code. Changes made by hand, by other agents or by a shell write are stopped by nothing: there is no ESLint rule and no CI check.

## Sources

- `CLAUDE.md` and `AGENTS.md`, "No comments in code"; [plan 1](../plans/2026-10-26-wa-kit-plan-1-core.md), "Global Constraints"; commit `4e2c32b`.
