---
title: "A Vitest timeout sized for an idle machine fails when several worktrees run `npm run verify`; the project default is 15 s"
areas: ["testing"]
topics: ["vitest", "timeout", "flaky", "worktrees"]
---

# A Vitest timeout sized for an idle machine fails when several worktrees run `npm run verify`; the project default is 15 s

**In short**: Tests that import the registry or render a panel timed out on a loaded machine on the old limit and passed on a rerun.

**Context**: Dev console lane, 2026-12-09 to 2026-12-10, several worktrees and the heavy-gate lock in use.

**Problem**:

- A red run that goes green on retry teaches agents to ignore red runs.
- Raising a single test's timeout hides the cause for the next one.

**Rule**: Keep `testTimeout` at 15 s in `vitest.config.ts` (20 s for integration) and run `npm run verify` under the shared heavy-gate lock; do not add per-test timeouts to pass a loaded run.

**Applies to**: `vitest.config.ts`, `vitest.integration.config.ts`.
