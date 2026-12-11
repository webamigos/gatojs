# `gato-code-review` reviews along two axes: plan

Source: owner decision 2026-12-06 (ClickUp 86bd8rh0t), pattern from `mattpocock/skills` `code-review`. Base: `main` at `2bf1c336` (`core` `0.60.15`). Task mode: strict (`npm run task:mode`; the GatoJS repository has `gato/gato.json`, ADR-81). All text, test titles and source strings are English. Rules: `CLAUDE.md` (no comments except `// WHY:`, no `any`, no nested ternaries).

The deliverable is text and architecture tests only: one edited skill, one new test file. No application code, no CLI change, no npm release. No user-visible app message, no `pl`/`en` keys. No command on organization data, no Prisma, so no service-mode contract; the skill edits nothing, so the test lock is untouched.

## Process

1. `test-writer` writes the tests from the Behaviors below and shows the red run for the right reason.
2. `.gato/phase` = `implement` in the implementer's worktree; a different agent makes them green and reports a wrong test instead of editing it.
3. Phase file removed; `test-reviewer` runs its checklist. No TypeScript logic changes (the new test file holds only test helpers), so no mutation run is named; the "Mutations to kill" are text mutations the named architecture test must catch. An agent never adds an `allowed` entry to `mutation-gate.json`.
4. Gates: `npm run verify`; the `gato-code-review` skill; `npm run gato -- generate` leaves no diff.
5. One branch, one PR (`gato-ship`); nothing is merged by an agent.

## Versions

Text-only change to a core file (`.agents/skills/**`, `src/__tests__/architecture/**`): `core` takes the next free patch at merge. Bump the way recent merged tasks did: `gato/modules/core.json`, `kit/modules/core.json`, `.gato/state.json`, then `npm run gato -- state sync && npm run gato -- generate`; update version literals in the locked manifest and package tests. No change in `packages/gato-cli` or `packages/create-gato-app`.

## T1. Two axes, two parallel sub-agents

**Branch:** `feat/code-review-two-axes` · Depends on: none · Status: done (#259)

Versions: `core` patch.

Seams (files only, no code bodies):

- `.agents/skills/gato-code-review/SKILL.md`. Frontmatter `name` and the single-line `description` stay (a trigger for the two axes may be appended). The nine numbered headings stay with their exact titles and order; section 9 stays last; sections 2 to 7 keep their bullets (they are the Standards invariants); the `## 8. Result` security-review pointer line stays the only line naming `gato-security-review`; the `## 5. Tests` light-mode sentence and strict-mode bullets stay verbatim.
- New content, inside the existing numbered sections (no new top-level numbered heading, so no renumbering):
  - `## 1. The gate` gains the fixed point: `git fetch origin <base>`, then `git diff origin/<base>...HEAD`; fail early and stop with the git error when the ref does not resolve (`git rev-parse --verify origin/<base>`) or the diff is empty (`no changes against origin/<base>`). Replaces `git diff main...HEAD --stat`; every later step and both sub-agents read this one diff.
  - A short intro paragraph after the title and a `### Two axes` block under `## 1.`: two sub-agents run in parallel, each with fresh context (no shared conversation, only the pinned diff and the task's plan path); axis `Standards` runs sections 2 to 7, axis `Spec` runs the new `### Spec axis` block.
  - `### Standards axis, smell baseline` under `## 6. Code`: the twelve smells by name (Mysterious Name, Duplicated Code, Feature Envy, Data Clumps, Primitive Obsession, Repeated Switches, Shotgun Surgery, Divergent Change, Speculative Generality, Message Chains, Middle Man, Refused Bequest); each a judgement call, never a gate; a documented repo rule (`AGENTS.md`, `CLAUDE.md`, `AGENTS.project.md`, an ADR) always overrides a smell; skip what tooling enforces (lint, typecheck, `npm run verify`).
  - `### Spec axis` under `## 8. Result`, before the security pointer: find the plan or spec (`docs/plans/...` Behaviors, `docs/specs/...`; the PR body or task text if none); judge the diff against it as `missing or partial`, `out of scope`, `implemented wrongly`; each finding quotes the plan line; no spec found -> the axis says `no spec found` and reports nothing else.
  - `## 8. Result` report shape: two headings `## Standards` and `## Spec`, side by side in one report, each with its own findings (most severe first) and its own `Not checked` list; never merge, de-duplicate across axes or re-rank between them. Read-only: the skill suggests fixes in words and applies none.
- `src/__tests__/architecture/agent-code-review-two-axes.test.ts` (new file; helpers modelled on `agent-security-review-code-review-pointer.test.ts`: `betweenHeadings`, `linesMentioning`, `lastHeadingOf`, each with a passing and a failing literal). `agent-ship-skill.test.ts`, `agent-security-review-code-review-pointer.test.ts` and `agent-files-name-the-task-mode.test.ts` are not edited.

Existing tests that must keep passing unchanged:

- `agent-ship-skill.test.ts`, `describe("gato-code-review skill")`: last heading is `## 9. Optional: a local CodeRabbit run`; section 9 mentions ADR-55/optional and the sentence `CodeRabbit is optional (ADR-55); its findings are suggestions to verify against the source`; section 9 has `coderabbit review --committed --base`. Also its order check `gato-task`, `task:guard`, `npm run verify`, `gato-code-review`, `gh pr create` (gato-ship, unaffected).
- `agent-security-review-code-review-pointer.test.ts`: exactly one line mentions `gato-security-review`, and it sits between `## 8. Result` and `## 9. Optional: a local CodeRabbit run`; no line starts with a heading of the security skill (so the new text must not copy `## When to run` or `1. Scope and baseline` at line start).
- `agent-files-name-the-task-mode.test.ts`: `## 5. Tests` of the skill keeps the light-mode sentence and scopes every gate and Stryker line to strict mode.
- `agent-security-review-skill.test.ts`: steps 2 and 4 of the security skill name `gato-code-review` (the file must stay named and located as is).
- `agent-skills-layout.test.ts`: `name` equals the directory, single-line `description`, English body (no `ąćęłńóśźż`).
- `cited-paths-exist`: every backticked path in the skill exists; the new text cites only existing paths (`docs/plans/`, `docs/specs/` as directories are written without a trailing file name or as `docs/plans/...` prose, not a backticked non-existent file).

### Behaviors

1. `## 1. The gate` contains `git diff origin/` and `...HEAD` and does not contain `main...HEAD` -> passes; the old `git diff main...HEAD --stat` back -> fails.
2. `## 1. The gate` contains `git rev-parse --verify` and the literal `no changes against origin/` (fail early on a bad ref or an empty diff) -> passes; either removed -> fails naming it.
3. The skill states that the two axes run as parallel sub-agents with fresh context (contains `parallel`, `sub-agent` and `fresh context`) -> passes; `fresh context` removed -> fails.
4. The body contains the headings `## Standards` and `## Spec` (in the report description), `## Standards` before `## Spec`, both between `## 8. Result` and `## 9. Optional: a local CodeRabbit run` -> passes; `## Spec` first, or one missing -> fails naming it.
5. The report text says the axes are reported side by side and `never merge` and `re-rank` (case-insensitive) -> passes; `re-rank` removed -> fails.
6. All twelve smell names appear in `## 6. Code`, in the owner's order (`Mysterious Name` ... `Refused Bequest`) -> passes; `Message Chains` removed -> fails naming it.
7. `## 6. Code` says the smells are judgement calls, that a documented repo rule overrides them and that tooling-enforced items are skipped (contains `judgement call`, `documented repo rule` and `overrides`) -> passes; `overrides` removed -> fails.
8. The Spec axis block names the three verdicts `missing or partial`, `out of scope`, `implemented wrongly` and says each quotes the plan line (contains `quote`) -> passes; one verdict removed -> fails naming it.
9. The Spec axis block contains `no spec found` -> passes; removed -> fails.
10. The Standards axis still cites `getOrgContext()`, `assertServiceModeConfirmed`, `npm run gato -- generate`, `test-writer` and `locales` (invariants kept) -> passes; section 3 emptied -> fails.
11. The skill states `Never edit` or `suggest` for fixes and contains no `auto-fix` or `apply the fix` as an action (Not taken) -> passes; `Apply the fix to the file.` added -> fails.
12. The heading list of the skill is exactly `## 1. The gate` ... `## 9. Optional: a local CodeRabbit run`, nine numbered headings in order, no tenth -> passes; a renumbered or inserted top-level numbered heading -> fails.
13. `lastHeadingOf(skill)` is `## 9. Optional: a local CodeRabbit run`; exactly one line mentions `gato-security-review` and sits in section 8 (the existing tests above still pass).
14. Body outside the frontmatter has no letter in `ąćęłńóśźż` -> passes; one `ł` -> fails.

### Mutations to kill

- Restore `git diff main...HEAD --stat` in section 1 -> behavior 1 fails.
- Drop the empty-diff or bad-ref failure sentence -> behavior 2 fails.
- Drop `fresh context` or `parallel` -> behavior 3 fails.
- Swap `## Standards` and `## Spec` -> behavior 4 fails.
- Drop `re-rank` or `never merge` -> behavior 5 fails.
- Delete one smell or reorder two -> behavior 6 fails.
- Drop the repo-rule override -> behavior 7 fails.
- Drop a Spec verdict, the quote rule or `no spec found` -> behaviors 8 and 9 fail.
- Add a tenth numbered section or move the security pointer out of section 8 -> behavior 12 and the pointer test fail.
- Add an automatic fix step -> behavior 11 fails.

Gates: `npm run verify`; the `gato-code-review` skill; `npm run gato -- generate` leaves no diff.

## Not taken

- No automatic fix step: the skill stays read-only and suggests fixes in words (the reader or `gato-ship` applies true, in-scope findings in follow-up commits). An auto-fix pass would let an agent change tests or generated files during a review.
- No merged or re-ranked verdict across axes: a Spec miss and a Standards smell are different kinds of finding; one list would hide which axis a problem came from.
- No new top-level numbered section: renumbering would break the section-5 and section-9 lookups of existing tests; the new content lives inside sections 1, 6 and 8.
- No change to `gato-ship`, `AGENTS.md` or the security skill: the `gato-code-review` name, path and the security-review pointer are unchanged, so no other file moves.
