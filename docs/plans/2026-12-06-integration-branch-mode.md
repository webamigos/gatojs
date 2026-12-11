# An optional integration branch for plans: plan

Source request: the owner (ClickUp 86bd8rh0c, pattern from the `implement-spec` skill of `mattpocock/skills`). Plans serialize tasks today only because every task bumps the same version manifests (`gato/modules/*.json`, `kit/modules/*.json`, `.gato/state.json`, version-literal tests). An optional integration branch removes that: tasks merge into it without a bump, the version is bumped once, and one PR to `main` gets one full review of the whole branch. Base: `main` at `a4bd66d7` (GatoJS `0.86.1`, `core` `0.60.16`). Task mode: strict (`npm run task:mode`; the GatoJS repository has `gato/gato.json`, ADR-81). All text, test titles and source strings are English. Rules: `CLAUDE.md` (no comments except `// WHY:`, no `any`, no nested ternaries).

The deliverable is text and one architecture test: edits to two shipped skills and the plan template, and an ADR. No application code, no CLI change, no npm release. The mode is opt-in: a plan without an `Integration branch:` line behaves exactly as today.

## Process per task

1. `test-writer` writes the tests from the Behaviors below and shows the red run for the right reason.
2. `.gato/phase` = `implement` in the implementer's worktree; a different agent makes them green and reports a wrong test instead of editing it.
3. Phase file removed; `test-reviewer` runs its checklist. No TypeScript logic changes (the new test file holds only test helpers), so no mutation run is named; the "Mutations to kill" below are text mutations the named architecture test must catch. An agent never adds an `allowed` entry to `mutation-gate.json`.
4. Gates: `npm run verify`; the `gato-code-review` skill; `npm run gato -- generate` leaves no diff.
5. One branch, one PR per task (`gato-ship`); nothing is merged by an agent.

## Messages and locale

No user-visible app message is added; skill text is English. No `pl`/`en` keys.

## Service mode, stated once

No task adds a command on organization data, a `"use server"` file or Prisma access; `server-entrypoints-guard.test.ts` is unaffected.

## Branching

This plan itself runs the old way (no integration branch): T1 changes core files, so it bumps `core`; T2 is docs only. Pilot of the new mode: the storage module (`docs/plans/2026-12-04-storage-module.md` already names the integration branch `feat/storage-module`; T1 gives that line its canonical form `Integration branch: feat/storage-module`, done by the storage plan's own task or an owner edit, not here).

## Design (what T1 writes)

- Plan level: one line `Integration branch: none` or `Integration branch: feat/<feature>` (default `none`). A branch other than `none` is created from `origin/main` by a human or the orchestrator before the first task.
- Dependency graph: `Depends on:` per task stays as is; with an integration branch the Waves table may run tasks of one wave in parallel even when they edit the same version files, because tasks on it do not bump versions.
- Rule for plans: tasks on an integration branch do not bump versions; each task's `Versions:` line says `none (integration branch)`; the plan's `## Versions` section lists the one bump made in the final PR.
- `gato-ship`: `<base>` is the plan's integration branch when it names one, else `main`. Task branch from `origin/<base>`, task PR `--base <base>`, `Depends on` and `Status` read from `origin/<base>`, no version bump. After every task is `done` on `origin/<base>`: merge `origin/main` into the integration branch through a small PR when `main` moved (never rebase, never force-push), bump the versions once through a small PR into the integration branch (the same pattern as the `Status` edit), then open the final PR `--base main` from the integration branch: `npm run verify`, `gato-code-review` on the whole diff against `origin/main`, `gato-security-review` when triggered, body built from the plan (tasks and their PRs, the one bump, review result). Never merge it.
- `gato-task`: unchanged (step 1 literal pinned by `agent-spec-plan-skills.test.ts`).
- Guidance only, no tooling: exploration notes may live in a directory outside the repository; the orchestrator passes the path to agents as a pointer, and the notes are never committed.

## Waves and dependencies

| Wave | Tasks | Notes                                                                               |
| ---- | ----- | ----------------------------------------------------------------------------------- |
| 1    | T1    | `gato-plan` skill and template, `gato-ship` skill, the architecture test            |
| 2    | T2    | ADR-87 (ADR-86 is taken, from the security-review plan), index row; needs T1 merged |

## Versions

T1 edits core files (`.agents/skills/**`, `src/__tests__/architecture/**`): `core` takes the next free patch at merge. T2 edits only `docs/**` (`gatoOnly`) and does not bump. Bump as recent tasks did: `gato/modules/core.json`, `kit/modules/core.json`, `.gato/state.json`, then `npm run gato -- state sync && npm run gato -- generate`; update version literals in the locked manifest and package tests. No change in `packages/gato-cli` or `packages/create-gato-app`.

## T1. Integration branch mode in `gato-plan` and `gato-ship`

**Branch:** `feat/integration-branch-mode` · Depends on: none · Status: done (#262)

Versions: `core` patch.

Seams (files only):

- `.agents/skills/gato-plan/SKILL.md`: step 3 "Split" gains the integration-branch rule; step 8 "Versions and gates" gains the single-bump rule. Existing step numbers, the `## Output` and `## Steps` headings stay.
- `.agents/skills/gato-plan/template.md`: a plan-level line `Integration branch: none | feat/<feature>` right after the first paragraph's line (the line must not contain the word `Status` nor the phrase `Mutations to kill`, because existing tests find the first line with each); the `Versions:` line of T1 gains `none (integration branch)` as an alternative.
- `.agents/skills/gato-ship/SKILL.md`: a new `## Integration branch` section between `## Steps` and `## After the merge` (the numbered steps keep their numbers); steps 1, 2 and 8 say `<base>` is the integration branch when the plan names one. Do not use the word `parent` anywhere in the file.
- `src/__tests__/architecture/agent-integration-branch-mode.test.ts` (new file; helpers modelled on `agent-ship-skill.test.ts`, each helper with a passing and a failing literal; existing test files are not edited).

### Behaviors

1. `gato-plan/template.md` contains the line `Integration branch: none` as the default form and mentions `feat/<feature>` on that line -> passes; line removed -> fails.
2. The template line that contains `Integration branch` does not contain `Status` and does not contain `Mutations to kill` -> passes; adding `Status` to it -> fails (and the existing "Status line" test would break).
3. `gato-plan/SKILL.md` step 3 contains `Integration branch:` and the sentence `Tasks on an integration branch do not bump versions.` -> passes; sentence removed -> fails.
4. `gato-plan/SKILL.md` step 8 contains `bumped once, in the final pull request` -> passes; removed -> fails.
5. `gato-plan/SKILL.md` still says `Depends on:` in step 3 and the template still has a `Depends on:` line -> passes (existing tests stay green).
6. `gato-ship/SKILL.md` has a `## Integration branch` heading between `## Steps` and `## After the merge` -> passes; placed after `## After the merge` -> fails naming the heading.
7. `sectionAfter(ship, "## Integration branch")` contains, in this order, `--base main`, `gato-code-review`, `Never merge` -> passes; any order change or missing needle -> fails.
8. That section contains `never rebase` and `never force-push` (case-insensitive, each in a sentence that starts with `Never` or contains `never`) and does not contain `--force` outside a sentence with `never` (the existing `--force` rule holds for the whole file) -> passes; a bare `git push --force` -> fails.
9. That section contains `bump` and `once` and the phrase `no version bump` for task PRs; `stepOf(ship, 8)` contains `--base <base>` -> passes; `--base main` in step 8 -> fails.
10. `stepOf(ship, 1)` and `stepOf(ship, 2)` each contain `integration branch` -> passes; removed from step 2 -> fails.
11. The order `gato-task`, `task:guard`, `npm run verify`, `gato-code-review`, `gh pr create` still holds and the numbered steps are still 1 to 8 (`stepOf(ship, 9)` is `""`) -> passes (existing `agent-ship-skill.test.ts` unchanged and green).
12. `gato-ship` lowercased does not contain `parent` -> passes (existing test); adding `parent branch` -> fails.
13. A plan without the `Integration branch:` line behaves as before: the section's first sentence says `When the plan has no Integration branch line or says none, <base> is main and nothing in this section applies.` -> passes; sentence removed -> fails.
14. The new test file holds no letter in `ąćęłńóśźż` in the two skill files and neither skill names a client project (deny-list literals in the test) -> passes; one `ł` -> fails.
15. Every backticked path in the changed skill text exists (`cited-paths-exist.test.ts`) -> passes; a typo -> fails.
16. The guidance sentence `Exploration notes may live in a directory outside the repository; pass the path to agents as a pointer, and never commit the notes.` is in `gato-plan/SKILL.md` -> passes; removed -> fails.

### Mutations to kill

- Remove `Tasks on an integration branch do not bump versions.` -> behavior 3 fails.
- Put `--base main` into step 8 -> behavior 9 fails.
- Move `## Integration branch` below `## After the merge` -> behavior 6 fails.
- Add `git push --force` to the section -> behavior 8 and the existing `--force` test fail.
- Drop the `no Integration branch line or says none` sentence -> behavior 13 fails.
- Add `Status` to the template's `Integration branch` line -> behavior 2 and the existing Status-line test fail.

Gates: `npm run verify`; the `gato-code-review` skill; `npm run gato -- generate` leaves no diff.

## T2. ADR-87

**Branch:** `docs/integration-branch-adr` · Depends on: T1 · Status: done (#262, ADR-87)

Versions: none (`docs/**` is `gatoOnly`).

Seams:

- `docs/adrs/87-<kebab-title>.md` from `docs/adrs/TEMPLATE.md` (ADR-86 is the last on `main`; take the next free number at merge): title "A plan may name an integration branch; tasks merge into it without a version bump and the version is bumped once in the final pull request". Context (serialization caused by shared version files), Decision (the Design section above), Rejected alternatives (a version-bump bot, per-task fragments merged later, a stacked-PR chain, always serializing), Consequences (one full review of the whole branch, a longer-lived branch that must merge `main` regularly, the pilot), Enforcement (`src/__tests__/architecture/agent-integration-branch-mode.test.ts`), Sources (this plan, the ClickUp task, the storage plan).
- `docs/adrs/README.md`: one index row.

### Behaviors

1. The ADR has every field of `docs/adrs/README.md` (Status, Date, Decided by, Context, Decision, Rejected alternatives, Consequences, Enforcement, Sources) -> checked by `test-reviewer`.
2. The index row links an existing file -> passes.
3. Every path cited in the ADR exists -> `cited-paths-exist` passes.
4. The ADR names no client project -> a grep for the deny-list in the T1 test is clean.

### Mutations to kill

Not applicable (documents only).

Gates: `npm run verify`; the `gato-code-review` skill.
