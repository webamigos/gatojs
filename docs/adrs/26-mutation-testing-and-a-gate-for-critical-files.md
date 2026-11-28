# ADR-26: Mutation testing and a gate for critical files

**Status:** Accepted
**Date:** 2026-10-27 (a fixed seed for property tests under Stryker since 2026-11-05)
**Decided by:** not recorded; Stryker was introduced by commit `c9d7b25`, the gate by commit `54efbcf`; entries in the gate's `allowed` list are approved by a human (`AGENTS.md`); the fixed seed: an agent session (commits `988a2a4` and `fdf7dbe`), approved in a pull request

## Context

Code coverage does not say whether tests catch a bug. Mutation testing injects small bugs (mutants) into the code and checks whether any test notices. The test author cannot read the result in their own favour: a mutant dies or it does not. The plan 1 test audit (at commit `50a4d9e`) gave a mutation score of 71.75%, and the most serious gaps, for example the missing test of the admin role check in `getAdminUserOrNull`, were found only by it. After the audit, tests killing the reported mutants were added (commit `bb935e6`), and when Stryker entered the repository the baseline was 77% (commit `c9d7b25`). A threshold for all the code still lets single gaps through in files where every gap is a security bug.

## Decision

- Stryker mutates logic, without UI components, in two configurations: unit (`stryker.config.json`) and integration on a real database (`stryker.integration.config.json`). A task reviewer runs it on the task's files (`npm run test:mutation:task -- <files>`).
- The critical-file gate (`npm run test:mutation:gate`, configured in `mutation-gate.json`): in files under the prefixes in the `critical` list (auth, organizations, users, tenant scope, events, audit, API keys, uploads, crypto and the gate itself) every unkilled mutant, with status `Survived` or `NoCoverage`, must have an `allowed` entry with a reason. An entry with an empty reason also stops the gate. Entries are added by a human; an agent only proposes them.
- Mutation testing is not part of `npm run verify`. It runs in a separate workflow, and the unit run fails below `thresholds.break` (75%).
- The gate logic (statuses, merging reports, matching entries, stale entries) is in `scripts/lib/mutation-gate.ts`. `AGENTS.md`, "Tests that try to break the code", gives the rule for merging reports, stale entries and the ban on lowering the threshold.
- Property tests (`test.prop`) have a fixed seed in Stryker processes and a random one in ordinary runs. Stryker picks a mutant's tests by names from the dry run, and `@fast-check/vitest` appends the seed to a test name, so with a random seed the property tests did not run for mutants. The seed is set by `vitest.setup.ts` and `packages/gato-cli/vitest.setup.ts`, only when the variable `STRYKER_MUTATOR_WORKER` exists, which Stryker sets in each of its processes.

## Rejected alternatives

- Stryker in `npm run verify` (research: a full run is a multiple of the time of `npm test`; the advice was "add it, but not to verify").
- Starting with no threshold (`thresholds.break: null`) and a later threshold of about 60 (a proposal of the research). 75 was chosen with a baseline of 77.
- Disabling mutations with a `// Stryker disable` comment (research: it conflicts with the no-comments rule, [ADR-23](23-no-comments-in-code.md), because the hook would block it).
- A fixed seed for property tests in all runs: `npm test` would stop trying new inputs on every run.
- A separate Vitest configuration for Stryker with a setup file that always sets the seed: extra configuration files in the app, in the integration configuration and in the CLI.
- A seed drawn once per Stryker run: it would have to reach all processes of one run, and between runs it would change test names, so the incremental mode would not reuse old results and the mutation score and gate would not be reproducible.

## Consequences

- A full unit run takes about 12 minutes (plan 1 audit, 8 cores). Never run two at once: two `stryker.config.json` runs overwrite `reports/mutation/` and `reports/stryker-incremental.json`; an integration run shares the `_test` database with another integration run and with `npm run test:integration`, so a test whose tables another process cleared yields a falsely killed mutant; with too little CPU tests exceed the time limit and a `Timeout` counts as detected.
- `npm run test:mutation:task` with an existing incremental file (`reports/stryker-incremental.json`) reports and judges against the `break` threshold the whole project: the results of other files come from that file. Read a task file's result from its row in the report.
- A new file under a `critical` directory is covered by the gate at once, because the gate compares path prefixes.
- In Stryker processes a property test checks the same inputs on every run: a mutant it does not detect survives on every run, and only an example test or a better property kills it. The integration run (`vitest.integration.config.ts`) does not load `vitest.setup.ts` and has no fixed seed; integration tests do not use `test.prop`.

## Enforcement

- Locally: `test-reviewer` runs `npm run test:mutation:task -- <files>` and `npm run test:mutation:gate` for each task; a full run before a release. The CLI has its own gate (`packages/gato-cli/mutation-gate.json`, workflow `.github/workflows/kit-mutation.yml`).
- `.github/workflows/mutation.yml` only on manual dispatch (`workflow_dispatch`): `npm run test:mutation`, `npm run test:mutation:integration`, `npm run test:mutation:gate`, with Postgres as a service. It does not run on a pull request or push: a full run takes about an hour locally and longer in GitHub Actions, and uses GitHub Actions minutes. The cost: CI will not stop a weakened test in a critical file; the local process and pull request review do.
- `thresholds.break` in `stryker.config.json`.
- Gate logic (`scripts/mutation-gate.ts`, `scripts/lib/mutation-gate.ts`): `scripts/lib/__tests__/mutation-gate.test.ts` in `npm test`.
- The fixed seed under Stryker: `src/__tests__/vitest-setup.test.ts` in `npm test` and `packages/gato-cli/src/__tests__/vitest-setup.test.ts` in the CLI gate.
- That entries in `allowed` are added by a human: convention only (`test-reviewer` has no `Edit` or `Write`, but it has `Bash`).

## Sources

- Commits `c9d7b25` and `54efbcf`; the fixed seed: commits `988a2a4` and `fdf7dbe`; `AGENTS.md`, "Tests that try to break the code"; `CLAUDE.md`, "Tests"; the [research](../notes/2026-10-27-adversarial-testing-research.md) and the [plan 1 test audit](../notes/2026-10-27-plan-1-adversarial-audit.md).
