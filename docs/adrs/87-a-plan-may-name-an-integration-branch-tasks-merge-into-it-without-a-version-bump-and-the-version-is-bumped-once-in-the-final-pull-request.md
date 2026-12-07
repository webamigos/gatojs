# ADR-87: A plan may name an integration branch; tasks merge into it without a version bump and the version is bumped once in the final pull request

**Status:** Proposed
**Date:** 2026-12-06
**Decided by:** Patryk, written up by an agent (plan `docs/plans/2026-12-06-integration-branch-mode.md`)

## Context

Plans serialize their tasks mostly because every task bumps the same version files (`gato/modules/*.json`,
`kit/modules/*.json`, `.gato/state.json`, version literals in tests). Two tasks of one wave then conflict even when
their code is independent, and each task costs its own CI round plus a rebase. A feature of several tasks also reaches
`main` as many small pull requests, with no single review of the whole.

## Decision

- Plan level: one line `Integration branch: none` or `Integration branch: feat/<feature>` (default `none`). A branch
  other than `none` is created from `origin/main` by a human or the orchestrator before the first task.
- Tasks on an integration branch do not bump versions; each task's `Versions:` line says `none (integration branch)`,
  and the plan's `## Versions` section lists the one bump made in the final pull request.
- `Depends on:` per task stays; the Waves table may run tasks of one wave in parallel.
- `gato-ship`: `<base>` is the integration branch when the plan names one, else `main`. Task branches start from
  `origin/<base>`, task pull requests use `--base <base>`, `Depends on` and `Status` are read from `origin/<base>`.
  After every task is done: merge `origin/main` into the integration branch through a small pull request when `main`
  moved (never rebase, never force-push), bump versions once through a small pull request, then open the final pull
  request `--base main` with `npm run verify` and `gato-code-review` on the whole diff. A human merges it.
- `gato-task` is unchanged. Exploration notes may live outside the repository and are never committed.
- Guidance and skill text only: no CLI or tooling change.

## Rejected alternatives

- A version-bump bot: new moving part and a release-flow change for a problem text can solve.
- Per-task version fragments merged later: needs a merge tool and still conflicts in the end.
- A stacked-pull-request chain: every rebase of a lower pull request rewrites the ones above it.
- Always serializing: what happens today; it costs one CI round and one bump per task.

## Consequences

- One full review of the whole branch before it reaches `main`.
- A longer-lived branch that must merge `main` regularly, or the final pull request grows conflicts.
- A task pull request into the integration branch is not a release: nothing ships until the final pull request merges.
- The first user is the storage module plan, as a pilot; the rule is revisited after it.
- Whether an agent follows the text is convention and review; the text is pinned by a test.

## Amendment (2026-12-07): checks on integration branches

The workflows that gate pull requests (`ci.yml`, `gatojs.yml`, `packages.yml`, `e2e.yml`, `security-secret-scan.yml`,
`workflow-lint.yml`, `security-audit.yml`, `helm.yml`, `docker-platforms.yml`, `egress-check.yml`) trigger on
`pull_request` into `main` and `feat/**`, so a task pull request into an integration branch is checked like one into
`main`. Docs-only detection and the dependabot manifest check diff against the pull request's base branch. `push`
triggers stay on `main` only: release, image and package publishing never run for `feat/**`.

## Enforcement

`src/__tests__/architecture/agent-integration-branch-mode.test.ts` pins the plan template line, the `gato-plan` rules,
the `gato-ship` section, its order and its `--base` literals.

## Sources

- Plan: `docs/plans/2026-12-06-integration-branch-mode.md`.
- ClickUp task 86bd8rh0c.
- Pilot: `docs/plans/2026-12-04-storage-module.md`.
