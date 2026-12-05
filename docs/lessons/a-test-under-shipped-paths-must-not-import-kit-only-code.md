---
title: 'Tests and imports under `scripts/**`, `src/**` and `.claude/**` ship into projects, so they must not import from `packages/gato-cli` or other kit-only paths; put such a test under `scripts/gato/`'
areas: ['testing', 'ci']
topics: ['assemble', 'shipped-files', 'gato-only', 'agents-project']
---

# Tests and imports under `scripts/**`, `src/**` and `.claude/**` ship into projects, so they must not import from `packages/gato-cli` or other kit-only paths; put such a test under `scripts/gato/`

**In short**: A test in `scripts/lib/__tests__/` that imported the `AGENTS.project.md` parser from `packages/gato-cli` passed in the GatoJS repository and failed every `assemble` job, because `scripts/lib` is copied into a created project and `packages/gato-cli` is not. `scripts/gato/**` is `gatoOnly`, so a test there stays in the repository.

**Context**: 2026-12-05, factory T3 (`gato create` writes `AGENTS.project.md`, PR 234). The test checks that the CLI's template yields `Task mode: light` when read by the parser the agents use.

**Problem**:

- The import resolves in the repository and breaks the typecheck and test run of a freshly assembled project, in every `assemble` matrix job.
- Nothing in the repository's own `npm run verify` shows it.

**Rule**:

- A file under a shipped path (`scripts/**`, `src/**`, `.claude/**`) imports only shipped files.
- A test that must read kit-only code lives under `scripts/gato/` (or another `gatoOnly` path).
- Fix: commit `3edc975e` moved `agents-project-task-mode.test.ts` from `scripts/lib/__tests__/` to `scripts/gato/__tests__/`.

**Applies to**: any new test or helper whose subject lives in `packages/gato-cli` or another path the manifest does not ship.
