# Plan 2: additions that follow from the adversarial testing system

Date: 2026-10-27. Concerns `docs/superpowers/plans/2026-10-27-wa-kit-plan-2-cli.md`.
I did not edit that plan file, because another session maintains it. The points below must be written into it before SDD starts.

## New core files on `refactor/app-url` (they need an owner, D4 / Task 3)

The ownership test from Task 3 will report them as files without an owner. All of them belong to `core`:

- `stryker.config.json`, `stryker.integration.config.json`, `mutation-gate.json`
- `scripts/mutation-gate.ts`, `scripts/lib/mutation-gate.ts` (+ tests)
- `vitest.integration.config.ts`, `src/test/integration/**`
- `src/__tests__/server-entrypoints-guard.test.ts`
- `.claude/hooks/protect-tests.mjs` (+ test), `.claude/agents/test-writer.md`, `.claude/agents/test-reviewer.md`
- `.github/workflows/mutation.yml`, the `integration` job in `.github/workflows/ci.yml`

New root devDependencies (owner `core`, D4): `@stryker-mutator/core`, `@stryker-mutator/vitest-runner`,
`@stryker-mutator/typescript-checker`, `fast-check`, `@fast-check/vitest`.

## Tasks to add

### To Task 1 (the CLI in `kit/cli`)
- `kit/cli` gets its own `stryker.config.json` (mutate: `src/**/*.ts` without tests, `vitest-runner`,
  `typescript-checker`, `incremental`) and the scripts `test:mutation`, `test:mutation:task`. The Stryker and
  `fast-check` devDependencies go into `kit/cli/package.json` and its lockfile.
- `mutation-gate.json` gets the CLI's critical prefixes: `kit/cli/src/generate/`, `kit/cli/src/manifest/`
  and the code that copies and removes files (`create`, `add`, `remove`). A bug there breaks client projects.
- The kit's gate: `npm run verify && npm run verify --prefix kit/cli`. CI gets a mutation job for `kit/cli`.

### To Task 9 (the assembly matrix)
- In the generated project, after `verify`: `INTEGRATION_DATABASE_URL=…/matrix_test npm run test:integration`.
  The `postgres:16` service is already there. This test checks that organization isolation works in an assembled project, not only in the kit.
- An assertion that the project got the test gates: `stryker.config.json`, `mutation-gate.json`, the `protect-tests` hook and the agents are present.

### The SDD process for plan 2 (every task)
- A task's plan has the sections "Behaviors" and "Mutations to kill". The maintainer approves them before the tester.
- Order: `test-writer` → commit of the (red) tests → `.superpowers/phase = implement` → implementer →
  removal of the phase → `test-reviewer` (`test:mutation:task` + `test:mutation:gate`).
- **Check that tests are untouched:** the reviewer runs `git diff --stat <tests-commit>..HEAD -- '**/__tests__/**' '**/*.test.*' 'e2e/**'`.
  Every change needs the maintainer's approval. This is a hard gate, because the hook doesn't catch a write through `Bash`.
  To consider: a `scripts/check-tests-untouched.ts` script and a CI step that reads the `Tests-Commit:` trailer from the PR.
