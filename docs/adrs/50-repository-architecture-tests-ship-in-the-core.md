# ADR-50: Repository architecture tests ship in the core

**Status:** Accepted
**Date:** 2026-11-21
**Decided by:** Patryk (moving repository-conformance tests from Ragen into the core, the list of seven tests and the rule "a violation is fixed in the same task": the Ragen harness spec, §2 and §3); the author of the harness plan (the rules for recognising paths, keys, imports and `node-version` literals, Task 1); the executor of Task 1 (the detecting functions in `scripts/lib/architecture/`, bare root file names only with config file extensions, skipping `import type`, three `@/shared/lib/auth` modules allowed in client files)

## Context

The GatoJS harness guards how an agent writes code and tests (hooks, a tester different from the implementer, the mutation gate), but not the consistency of the repository: whether the commands and paths in agent instructions exist, whether translation keys are in both languages, whether `.env.example` passes validation, whether the Node version is one. Ragen's monorepo has about 125 conformance tests for this in `tests/architecture/`. A harness review with Patryk on 2026-11-21 picked seven that fit a project assembled from GatoJS.

## Decision

- The first seven tests in `src/__tests__/architecture/`: the `AGENTS.md` budget (31,744 bytes), existing `npm run` commands, existing cited paths, the same translation keys in every language, `.env.example` agreeing with `checkEnv`, one Node version in `.nvmrc`, the `Dockerfile` and the workflows, and client files with no server imports. Later work added more tests on the same pattern (for example `extension-points-exist`, `gato-config-keys-exist`, `selfhost-stack`, `image-publishing`); the directory is the full list.
- The tests are core files (`src/__tests__/architecture/**` in `files` of the `core` manifest), so they run in every project, and they read only files the project has. Links to `docs/` and `kit/` (`kitOnly`) are skipped.
- Each test has a pure detecting function in `scripts/lib/architecture/`, tested on literals, and one call on the real repository that expects an empty list of violations. The functions are not in `src/__tests__/`, because the `protect-tests` hook blocks writes there in the implementation phase.
- A violation in current code is fixed in the same task. When the tests were introduced there was none. An exception with a reason is allowed only when the fix goes beyond the task, and the task reports it to a human. The only such exception is `CLIENT_SAFE_AUTH_MODULES`: core components import role constants from `@/shared/lib/auth/roles` and `@/shared/lib/auth/permissions`, and those files import no server code.

## Rejected alternatives

- Tests only in the GatoJS repository (for example in the CLI package): they would not check a project that changes `AGENTS.md`, adds translations or changes the `Dockerfile` after `wa create`.
- ESLint rules instead of tests: ESLint checks a single source file, and these invariants join several files of different types (Markdown with `package.json`, `.nvmrc` with the `Dockerfile` and YAML, pairs of JSON files). Imports in client files could be checked with a `no-restricted-imports` rule, but not conditioned on the `"use client"` directive.

## Consequences

- A project that changes a core file in an incompatible way (lengthens `AGENTS.md` past the budget, removes a script from `package.json` mentioned in `CLAUDE.md`, bumps Node only in the `Dockerfile`) gets a red `npm test`. It fixes the file or the test in its repo, and reports a general fix to GatoJS.
- A GatoJS module with translations must have a file for every project language, and a module variable in `.env.example` must pass the module's `env.ts` schema.
- The tests are heuristic: they do not see a relative or indirect import of a server module in a client file, a bare file name with an extension outside the list, or the commands `npm test` or `npm start`.

## Enforcement

- Tests in `npm run verify`: `src/__tests__/architecture/*.test.ts`, for example "AGENTS.md one byte too large reports the size and the limit", "a different shape is a violation both ways" and "a type import is ignored".
- Mutation gate: `scripts/lib/architecture/` is among the `mutate` patterns in `stryker.config.json`, but not in `critical` in `mutation-gate.json`, because it is not security logic.

## Sources

- [Ragen harness spec](../specs/2026-11-21-harness-from-ragen-design.md) §1-§3 and §6; [plan](../plans/2026-11-21-harness-from-ragen.md), Task 1; Ragen's tests in `tests/architecture/` as described in the spec.
