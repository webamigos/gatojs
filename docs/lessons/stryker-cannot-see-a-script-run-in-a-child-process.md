---
title: 'Stryker records no coverage for a script that a test runs in a child process; mutate the pure module only and check the script entry with hand mutations'
areas: ['testing']
topics: ['stryker', 'child-process', 'task-guard', 'macos']
---

# Stryker records no coverage for a script that a test runs in a child process; mutate the pure module only and check the script entry with hand mutations

**In short**: A test that spawns `node`/`tsx` on a script exercises the script in another process, where Stryker's instrumentation reports no coverage. Mutants in that script survive as "no coverage" however good the test is. Run Stryker on the pure module the script calls, and prove the entry point with hand mutations.

**Context**: 2026-12-05, factory T3 and T4 (`scripts/lib/task-guard.ts` and its entry script). Stryker on a large file was also slow, and macOS has no `timeout` command to cap a run.

**Problem**:

- A mutation score for the entry script is misleading: the unit tests of the pure functions kill their mutants, while the process-level test cannot.
- A run over a big file with `--split` still takes long; `timeout 600 npx stryker ...` fails on macOS with `command not found`.

**Rule**:

- Keep logic in a pure module with unit tests and mutate that: `npm run test:mutation:task -- scripts/lib/task-guard.ts`.
- For the thin script entry, change one line by hand (flip an exit code, drop an argument), run its tests and see them fail; record that in the PR.
- Cap a run with the tool's own limits or the shell's job control, not `timeout`.

**Applies to**: scripts under `scripts/` and `packages/gato-cli` that are tested by spawning a process.
