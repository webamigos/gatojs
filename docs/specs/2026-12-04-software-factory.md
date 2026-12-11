# An AI software factory in generated projects

Status: **implemented** (T1 #230, T2 #231, T4 #232, T3 #234, T6 #235, T5 #236, T7 #237; ADR-85); the CLI changes shipped in `gato-cli` 0.24.0 (npm, 2026-12-05); docs gatojs-docs#17 and website gatojs-website#7 merged. Checked 2026-12-11.

Date: 2026-12-04, against `main` at `d4666692` (GatoJS `0.75.0`, `core` `0.59.1`). Drafted by an agent for Patryk.
Status: **done with exceptions.** T1 to T6 are implemented (PRs 230, 231, 232, 234, 235 and 236). T7 is the pull request that holds the ADR, the lessons and the statuses, plus the draft docs and website pull requests (gatojs-docs#17, gatojs-website#7). The CLI changes (T3, T5) are on main but wait for the owner's npm release. The owner took the recommendations of section 11 on 2026-12-04.
The plan is [`2026-12-04-software-factory.md`](../plans/2026-12-04-software-factory.md). The ADR number is assigned at merge (the next free one).

## 1. Owner brief

"When someone sets up a project on GatoJS, they can use a software factory with AI agents. I think we already have part of it, but
the assumptions must be validated." This document validates the assumptions against the code, names what is missing, and proposes a
small, shippable path. It also records the procedure for having CodeRabbit review a spec or plan before a PR exists (section 9).

## 2. Sources read

Code and config (all in this repository at the commit above): `gato/gato.json`, `gato/modules/core.json`, `.gato/state.json`,
`.claude/settings.json`, `.claude/hooks/*.mjs`, `.claude/agents/*.md`, `.agents/skills/*/SKILL.md`, `AGENTS.md`, `CLAUDE.md`,
`EXTENSION_POINTS.md`, `.coderabbit.yaml`, `.gitignore`, `package.json`, `scripts/task-mode.ts`, `scripts/lib/read-task-mode.ts`,
`scripts/lib/task-mode.ts`, `scripts/mutation-gate.ts`, `scripts/lib/architecture/cited-paths.ts`,
`packages/gato-cli/src/{assemble,commands,doctor,update,skills}/`, `packages/create-gato-app/src/questions.ts`,
`.github/workflows/{ci,mutation}.yml`, `src/__tests__/architecture/`.
Decisions and specs: ADR-25, 26, 38, 47, 55, 57, 59, 72, 81; `docs/specs/2026-12-02-gato-task-modes.md`;
`docs/plans/2026-11-22-agent-workflow.md`; `docs/plans/2026-11-28-agent-skills-layout.md`.
Published docs (read from the local clone of `gatojs-docs`, `origin/main` at `4b5ebb4`): `guides/ai-agents.mdx`, `guides/testing.mdx`.
CodeRabbit CLI `0.7.6`: `--help` of `coderabbit`, `review`, `auth`, `config`, `doctor`.
Not available to read: vendor documentation of Codex, Cursor and Copilot. Statements about them are marked "assumed".

## 3. Goals and non-goals

Goals:

1. A project created by `create-gato-app` can take an idea to a merged PR with AI agents, following written steps, without kit-only
   files, and without being locked to one agent vendor where that can be avoided.
2. The steps before and after the existing `gato-task` flow exist: how to write a spec and a plan, how a plan becomes a branch and a PR,
   how a change is reviewed before it is pushed.
3. The rules that make agent work safe (tests locked from the implementer, generated and Gato files protected, tenant scope, service
   mode) are checkable by a command that does not depend on Claude Code.
4. The cost of a run is stated: light mode is the default, what is heavy is named.

Non-goals:

- An orchestrator service, a hosted runner, or a `gato factory run` command that spawns agents. Section 6, D1.
- A GitHub Actions bot that turns issues into PRs unattended. It needs its own threat model (section 10). Section 6, D8.
- A UI in the generated app. No end-user text is added, so no `pl`/`en` app messages (section 8).
- Making CodeRabbit required. ADR-55 stays: it is optional and never a status check.
- Changing the strict workflow of the GatoJS repository (ADR-81).

## 4. Prior art in this repository

The agent workflow was built in three steps: ADR-25/26 (adversarial tests, mutation gate), ADR-57 (the workflow ships as the
`gato-task` skill; the superpowers plugin is a recommendation), ADR-72 (skills live in `.agents/skills`, Claude gets links), then
ADR-81 (light mode in projects). Everything below builds on those; none of them is changed except for the stale text found in
section 5.

## 5. Validated current state

Legend: **verified** = read in code or run; **assumed** = not checkable here; **wrong** = a claim in a doc, skill or in the owner's
premise that the code contradicts. "Ships" = reaches a project made by `create-gato-app`, decided from `gato/gato.json`
(`gatoOnly` is never copied) and `gato/modules/core.json` (`files` are copied and hashed).

### 5.1 What a project receives

| Item | Ships? | Evidence | Status |
| --- | --- | --- | --- |
| `AGENTS.md` (24,093 bytes) and `CLAUDE.md` (2,680 bytes) | yes, core, hashed (a Gato file) | `gato/modules/core.json` `files`; `src/__tests__/architecture/agent-instructions-fit-the-budget.test.ts` caps `AGENTS.md` at 31,744 bytes | verified |
| `AGENTS.project.md` | no: not shipped, not created by the CLI. Agents are told to read it "when it exists" | no match in `packages/`; `AGENTS.md`/`CLAUDE.md` header; the published guide says "Not shipped: create it" | verified |
| `.agents/skills/{gato-task,gato-code-review,gato-extend,gato-new-module,gato-upgrade-dependency}/SKILL.md` | yes, core (`.agents/skills/**`) | `gato/modules/core.json`; five directories on disk | verified |
| `.claude/skills/<name>` links | generated at `postinstall`, `gato generate`, `gato skills link` and a `SessionStart` hook; git-ignored | `package.json` `postinstall`; `.claude/settings.json`; `.gitignore` `/.claude/skills/`; `packages/gato-cli/src/skills/links.ts` | verified |
| `.claude/agents/test-writer.md`, `test-reviewer.md` | yes, core | `core.json` | verified |
| `.claude/hooks/*` (block-comments, protect-gato-files, protect-tests, and their `*.test.mjs`) | yes, core (`.claude/hooks/**`); `npm run test:hooks` runs in `verify` | `core.json`; `package.json` `verify` | verified |
| `.claude/settings.json` (three `PreToolUse` hooks on `Edit\|Write`, a `SessionStart` link hook, an exact-string `permissions.allow`, the superpowers marketplace) | yes, core, hashed | file contents | verified |
| `.gato/phase` | not a file in the package: created by the orchestrator, git-ignored by `/.gato/*` | `.gitignore` | verified |
| Task mode (`npm run task:mode`) | yes: `scripts/**` ships. Light unless `AGENTS.project.md` has `Task mode: strict`; the repository (it has `gato/gato.json`) is always strict | `scripts/lib/read-task-mode.ts`, `scripts/lib/task-mode.ts` | verified |
| `mutation-gate.json` | no (`gatoOnly`). A project uses `mutation-gate.project.json`; without critical files the gate prints "nothing to check" and exits 0 | `gato/gato.json`; `scripts/mutation-gate.ts` lines 14-60 | verified |
| `stryker.config.json`, `stryker.integration.config.json`, `scripts/mutation-task.ts` | yes, core (on demand in light mode) | `core.json`; ADR-81 | verified |
| `.coderabbit.yaml` (`auto_review.enabled: false`, assertive profile, `AGENTS.md`/`CLAUDE.md` as code guidelines) | yes, core | `core.json`; file contents; ADR-55 | verified |
| `.github/workflows/ci.yml` (`npm run gato -- generate`, `git diff --exit-code`, `npm run verify`, integration job), `e2e.yml`, `mutation.yml` (`workflow_dispatch` only) | yes, core | `core.json`; the workflow files | verified |
| `.github/PULL_REQUEST_TEMPLATE.md`, `CONTRIBUTING.md`, issue templates | **no** (`gatoOnly`) | `gato/gato.json` | verified |
| `docs/**` (specs, plans, ADRs, notes, `docs/agents/*`) | **no** (`gatoOnly: docs/**`) | `gato/gato.json` | verified |
| `EXTENSION_POINTS.md` | yes, generated by `gato generate` from the modules' `extension-points.json` | `gato/gato.json` `generatedFiles`; `packages/gato-cli/src/generate/index.ts` | verified |
| Module registry for agents (`src/modules.generated.ts`, `projectModules` in `.gato/state.json`) | yes | `gato/gato.json`; `.agents/skills/gato-new-module/SKILL.md` | verified |
| Architecture tests that guard the instructions (`cited-paths-exist`, `documented-commands-exist`, `agent-workflow-is-shipped`, `agent-skills-layout`, `task-mode-is-documented`) | yes, core (`src/__tests__/architecture/**`) | `core.json` | verified |

### 5.2 Does `gato update` keep them current?

Verified. Every shipped agent file is a Gato file with a content hash in `.gato/state.json`. `gato update` merges three-way
(ADR-47, `packages/gato-cli/src/update/plan.ts`): an unchanged file is replaced, a changed one is merged, a conflict is left in the
file. `protect-gato-files` (mode `block`) stops an agent editing such a file, and `gato doctor --files` (part of `verify`) reports
one that changed. Consequence worth stating: a project cannot put its own hooks or `permissions.allow` entries into the shared
`.claude/settings.json` without `gato eject`; the supported places are `AGENTS.project.md`, project skills with their own names, and the
untracked `.claude/settings.local.json` (published guide, "Permissions"). Seed files are skipped by `update` (`isSeed` in `update/plan.ts`).

### 5.3 The owner's key assumptions

| Assumption | Result |
| --- | --- |
| (a) A fresh project can run the whole `gato-task` flow with no kit-only files. | **Mostly verified, with five breaks.** The seven steps run: `npm run task:mode`, `test-writer`, `.gato/phase`, `test-reviewer`, `npm run verify`, `gato-code-review` all ship. Breaks: (1) step 1 says "save the task as a spec or plan file" and names no place, and `docs/` does not exist in a project; (2) there is no spec or plan template and no skill that writes one; (3) `gato-new-module` step 7 still describes the strict path unconditionally ("a plan with Behaviours and Mutations to kill ... `test-reviewer` with mutation testing") and `gato-code-review` section 5 tells a project reviewer to check `mutation-gate.json` entries and the Stryker threshold; the file does not exist in a project, which is **wrong** after ADR-81; (4) `AGENTS.md` cites `docs/notes/2026-10-27-adversarial-testing-research.md`, a path that does not exist in a project (the cited-paths test exempts `docs/`, so nothing fails, an agent following it hits a dead end); (5) no template for the PR body, because the PR template is `gatoOnly`. |
| (b) Several agent runtimes are supported. | **Partly.** Verified: instructions (`AGENTS.md`) and skills (`.agents/skills`) are plain files. Assumed (ADR-72 prior art, vendor docs not re-read): Codex and Cursor read `.agents/skills` natively and Codex, Cursor and Copilot read `AGENTS.md`. **Only Claude Code**: the three hooks (and so the test lock, the comment ban, the Gato-file protection), the `.claude/agents` definitions (`test-writer`, `test-reviewer` as named subagents), `settings.json`. For other agents the lock is a convention: `AGENTS.md` says "follow the same rules yourself". |
| (c) "Part of the software factory already exists." | **True for execution, false for intake and release.** Exists: tests-first workflow, locks, gates, guardrails, project map. Missing: the rest of section 5.4. |
| The published docs describe this. | **Wrong (stale).** `gatojs-docs` `guides/ai-agents.mdx` and `guides/testing.mdx` on `origin/main` do not mention light and strict modes or `npm run task:mode` (the ADR-81 docs task is still open). `AGENTS.md` and the skill do. |
| Hooks make the test lock real. | **Wrong as a guarantee.** The matcher is `Edit\|Write`; `sed -i`, redirects, `cp` and other tools bypass it (stated in the published guide and in `gato-code-review` section 6). `test-reviewer` catches it by reading the diff, which is a convention. |
| `.gato/phase` is safe to leave around. | **Wrong.** A leftover `implement` makes the hook block test edits by Claude Code in that working copy, `test-writer` included (other agents follow the lock only by convention, so for them nothing blocks). Nothing checks for it. |

### 5.4 What a "factory" still lacks

| Need | Today | Status |
| --- | --- | --- |
| Spec and plan authoring | `gato-task` step 1 only; no skill, no template, no location in a project | missing |
| Project companion file | `AGENTS.project.md` is referenced by five files, created by none | missing |
| Task queue, issue to PR | none. The kit's `docs/agents/issue-tracker.md` and `triage-labels.md` are `gatoOnly` | missing |
| Review before the PR | `gato-code-review` skill (works for any agent); `.coderabbit.yaml` (PR-only, `@coderabbitai review`); no local procedure | convention |
| PR description | no template shipped | missing |
| CI gates that mirror `verify` | `ci.yml` runs `generate`, `git diff --exit-code`, `npm run verify`, integration; `e2e.yml`; mutation manual | **exists** |
| Agent-friendly project map | `AGENTS.md` task router, `EXTENSION_POINTS.md`, module registry, `projectModules` | **exists** |
| Guardrails | tenant-scope runtime guard (ADR-51), `server-entrypoints-guard` test (ADR-24), Gato and generated file protection, comment ban | **exists**, hooks Claude-only |
| Runtime-independent test lock | none (`protect-tests` is a Claude Code hook) | missing |
| Health check for the agent setup | `gato doctor --files` only (Gato files); nothing for hooks wiring, links, stale `.gato/phase`, `AGENTS.md` size (an invalid `AGENTS.project.md` is already reported by `npm run task:mode`, exit 1) | missing |
| Observability of agent runs | none; Claude Code keeps its own transcripts, nothing in the project | missing, deferred |
| Cost and RAM guidance | ADR-81 gives Stryker figures (20 minutes to 5 hours per task in the rename work); nothing on `verify` (it includes `npm run build` and `turbo run`), parallel worktrees, or CodeRabbit credits | missing |
| Onboarding "first hour with an AI agent" | the guide `ai-agents` explains the process; there is no first-run path | missing |
| Wizard question | `create-gato-app` asks modules, locales, title, admin email, storage, mail, setup (`questions.ts`); nothing about agents | see D5 |

## 6. Decisions

### D1. What "factory" means

Alternatives: (a) a runtime: `gato factory run <plan>` spawns agents in worktrees; (b) a hosted service; (c) conventions, skills,
small scripts and docs that any agent can follow (recommended).
Recommendation: (c). Agent CLIs change monthly (the CodeRabbit CLI is `0.7.x` and its schema validator already fails on its own
schema, section 9); a spawn layer inside `gato-cli` would be the first part of GatoJS that breaks without a GatoJS change. Revisit (a)
once the skills of D3 and D8 have been used in two real projects.

### D2. Where it ships

Alternatives: (a) core files; (b) a new optional module `factory` chosen in the wizard; (c) docs only.
Recommendation: (a) for skills, templates and scripts (passive, small, no env, no tables). A module owning `.agents/skills/gato-spec/**`
would first require narrowing core's `.agents/skills/**` pattern, because `checkOwnership` rejects a file with two owners (ADR-38) and
the skills would then differ per project, which the shared `gato-task` text cannot assume. Revisit (b) only for an active feature
(the unattended issue loop, D8), which needs secrets and a workflow.

### D3. Where specs and plans live in a project

Alternatives: (a) `docs/specs/` and `docs/plans/` with the GatoJS repository's date-and-slug naming (recommended); (b) `.gato/`
(rejected: `.gitignore` ignores `/.gato/*` except `state.json` and `bin`, so the files would never be committed); (c) the issue tracker only.
Recommendation: (a). The skills create the directories on first use; `docs/` is not Gato-owned in a project, so `update` never touches it.
Language: the project's choice, English by default (the template says so; `locales` in `.gato/state.json` is the app's languages, not the
documents').

### D4. Skills and templates

Add `gato-spec` (idea to spec: goals, non-goals, current state with verified/assumed/wrong, decisions with alternatives, open questions
as recommendations) and `gato-plan` (spec to phased tasks: Seams, Behaviors as literals, Mutations to kill (optional in light mode),
versions, gates). Each skill directory holds `template.md`. `gato-task` step 1 points to `gato-plan`. Alternative: a CLI scaffold
(`gato spec new <slug>`); rejected for now: a skill works in every agent and needs no CLI release.

### D5. Wizard and the project companion file

Alternatives: (a) a wizard question "Task mode: light or strict?"; (b) a wizard confirm "Set up AI agent files?"; (c) no question,
`gato create` always writes `AGENTS.project.md` from a template (recommended).
Recommendation: (c). Task mode is a one-line edit; light is the default (ADR-81) and the question would nudge people towards strict.
A seed file in `gato.json` `seedFiles` cannot be used: seed files are real files of the GatoJS repository, so the repository
would carry a project template as its own `AGENTS.project.md`. The CLI writes it only if absent and never records a hash, so it is a
project file from the first second and `update` never touches it. Contents: the project name, `Task mode: light`, a one-line
explanation, empty sections for project rules, glossary, commands, and a pointer to `gato-spec`. `create-gato-app` delegates to
`gato create`, so its wizard needs no change.

### D6. A runtime-independent test lock

Alternatives: (a) keep the hook only; (b) add a `Bash` matcher to the hook that greps the command for test paths (fragile: `sed -i`,
`tee`, heredocs, `node -e`); (c) `npm run task:guard -- --base <sha>`: a script that lists files changed since the tests commit that
match the test paths (the hook's own `TEST_PATH` regex, imported, not copied) or the lock-adjacent list the published guide already
names (`src/test/`, `vitest*.ts`, `playwright.config.ts`, `stryker*.json`, `mutation-gate*.json`, `.claude/`), and exits 1 on a test
path (recommended). `gato-task` step 5 and `test-reviewer` run it. It turns "the reviewer reads the diff" into a command for every agent.
It is still advisory against a determined agent that rewrites history; that is stated.

### D7. Review before the PR

Alternatives: (a) skill only; (b) skill plus a documented local CodeRabbit run (recommended); (c) a wrapper `npm run review:local`.
Recommendation: (b). `gato-code-review` stays the canonical checklist and the only required review (ADR-55). Section 9 is the CodeRabbit
procedure; the skill gets a short optional step that points to the docs page. No wrapper script: the flags are version dependent.

### D8. Task queue and issue to PR

Alternatives: (a) the plan file is the queue; the orchestrator takes the next task whose dependencies are done (today's practice);
(b) plus a `gato-ship` skill: one plan task to a branch, `gato-task`, gates, review, PR body from the plan, `gh pr create`, never merge
(recommended); (c) a GitHub Actions workflow that runs an agent on labelled issues.
Recommendation: (b) now; (c) is a separate spec. (c) feeds attacker-controlled issue text to an agent that has shell access and repository
credentials; it needs allow-listed authors, a read-only token for the agent job, no secrets in the job, and a human gate before push. None
of that is designed here.

### D9. CI

Verified that `ci.yml` already mirrors `npm run verify`. Recommendation: no workflow change. Do **not** add `doctor --agents` to
`verify`: `verify` legitimately runs while `.gato/phase` says `implement`, so a stale-phase check there would fail every implementer.

### D10. Shared project settings

`.claude/settings.json` is a Gato file, so a team cannot share a project hook or allow-list entry without ejecting it. Recommendation: do
not change now; document `.claude/settings.local.json` (per developer) and raise an extension point (`agents.permissions.allow` in
`src/gato.config.ts`) as a separate issue if two projects ask.

### D11. Observability and cost

Recommendation: guidance only in this spec's plan (T7): a table of what is heavy (Stryker, `verify` with its build, e2e, parallel
worktrees each with `node_modules` and a Next build), light-mode as default, `--light` for CodeRabbit, one worktree per implementer. Run
logs of agent sessions are deferred; if wanted later, the dev console spec (`docs/specs/2026-11-29-dev-console.md`) is the place.
Figures for RAM are **not measured** here; T7 measures them on one reference machine before any number is published.

### D12. Documentation links

`docs/` is not shipped, so every skill links to https://docs.gatojs.com. The `AGENTS.md` cite of `docs/notes/...` (5.3 a4) is changed to
the published page.

## 7. What ships to projects and what stays kit-only

| Artefact | Where | Ships |
| --- | --- | --- |
| `gato-spec`, `gato-plan` skills with `template.md` | `.agents/skills/` | yes, core |
| `gato-ship` skill | `.agents/skills/` | yes, core |
| `scripts/task-guard.ts`, `scripts/lib/task-guard.ts`, `npm run task:guard` | `scripts/` | yes, core (`scripts/**`) |
| `gato doctor --agents` | `packages/gato-cli` | yes, through the bundle `.gato/bin/gato.mjs` (core, `.gato/bin/gato.mjs` in `core.json`) |
| `AGENTS.project.md` template | `packages/gato-cli` (string template) | written at `gato create` only; project-owned |
| Text fixes in `gato-new-module`, `gato-code-review`, `AGENTS.md` | existing core files | yes, via `gato update` three-way merge |
| This spec, the plan, ADR, lessons | `docs/` | no (kit-only) |
| Published guides (first hour, task modes) | `gatojs-docs` repository | no (separate repository) |

Versions: `core` bumps for every task that edits core files; `packages/gato-cli` and `packages/create-gato-app` per their release
convention (the CLI bundle `.gato/bin/gato.mjs` is rebuilt and committed with any change under `packages/gato-cli/src`, `gato/CLAUDE.md`).
`gatoFormat` does not change: no new state field. `AGENTS.md` grows by at most two Task Router rows (budget: 7,651 bytes of headroom).

## 8. i18n

No end-user text in the generated app is added; the wizard and the CLI print English only (`questions.ts`, `next-steps.ts`; there is no
locale mechanism in the CLI, verified). The new skills and templates are English; descriptions of the skills may list Polish trigger
phrases like the existing five. If a later task adds app UI (for example an agent-run page), its messages go into `en` and `pl` from
the first commit (`src/features/<x>/i18n/{pl,en}.json`) and the `i18n-keys-exist-in-every-locale` test applies.

## 9. CodeRabbit before the PR

This section is the procedure. **The run on this spec and plan could not complete** (9.5), so everything marked "from help" is read from
`coderabbit --help`, `review --help`, `auth --help`, `config --help` and `doctor`, and everything marked "observed" happened on this
machine on 2026-12-04 with CLI `0.7.6`. Nothing here claims behaviour of a successful review.

### 9.1 Prerequisites

- The CLI is installed (`coderabbit --version`; `0.7.6` here) and the session is **valid on the server**. `coderabbit auth status` and
  `coderabbit doctor` read the local credential cache: observed, both reported "Signed in" and `doctor` passed 9 of 9 while the service
  rejected the session (9.5). The real check is a call that reaches the service: `coderabbit usage` (read-only; observed to fail with "Failed to
  fetch usage" when the session is dead). Run it before a review.
- Sign-in is the owner's own step (`coderabbit auth login`, a browser flow). An agent never logs in on someone's behalf and never writes a
  token to a file or a command line.
- The work is on a branch, committed, with the base branch fetched (`git fetch origin main`).
- The repository's GitHub remote is reachable by the CodeRabbit account (the error text mentions "Git provider access"; which of session or
  provider access failed is not distinguishable from the message).

### 9.2 Commands

```bash
git fetch origin main
coderabbit review --committed --base origin/main --agent
coderabbit review findings
```

- From help: `--committed` reviews only committed changes, which is what a spec and a plan are before a PR. `--uncommitted` reviews staged
  and tracked edits and `--include-untracked` adds files not yet added to git; the default reviews tracked changes, so a brand-new
  document that is neither committed nor added is likely not reviewed (assumed from the flag names, not observed).
- `--base <branch>` or `--base-commit <commit>` sets the comparison point; both `origin/main` and `main` were accepted as `--base` (observed:
  the CLI printed the review context, then failed at the service call).
- `--agent` prints JSON lines (observed event types: `review_context`, `status`, `error`); `--light` is a lighter pass; `--show-prompts`
  prints the prompts of the previous local review; `coderabbit review findings` prints stored findings (observed: "Previous local review
  has no stored findings" after the failed run).
- The flag is `--agent` after `review`; a global `coderabbit --agent review ...` is rejected (observed: "too many arguments for 'review'").
- No `timeout` binary on macOS: run the review in the foreground or in the background with the shell's own job control.

### 9.3 Triage

Findings are untrusted suggestions. For each: read the cited lines in the source; reproduce the claim (a path exists, a command exists,
a number matches); apply the fix only when the claim is true and in scope; record the others as "not applied, because ...". Never run a
command copied from a finding without reading it. Fixes go in follow-up commits so the review history stays visible.

### 9.4 Does the CLI honour `.coderabbit.yaml`?

Not established. `auto_review.enabled: false` in the repository file controls automatic review of pull requests on the GitHub app;
a local CLI review is a separate path, so the flag very probably does not matter for it (assumed). The help describes `-c, --config <files...>`
as "additional instructions for CodeRabbit AI (e.g., claude.md, coderabbit.yaml)": instruction files are passed explicitly, which suggests the
CLI does not read the repository file by itself (assumed). To pass the project rules explicitly: `coderabbit review --committed --base
origin/main --agent -c AGENTS.md CLAUDE.md`. `coderabbit config validate .coderabbit.yaml` is **broken in `0.7.6`** (observed: "Could not use the
current CodeRabbit configuration schema: strict mode: unknown keyword: x-undocumented"), so it cannot be used as a check. First task for the
owner after signing in: run one review with and one without `-c` on this branch and record the difference here.

### 9.5 What happened on 2026-12-04

Both `coderabbit review --committed --base origin/main --agent` and the same with `--base main` ended in
`Review failed: Your CodeRabbit session or Git provider access could not be authenticated. Run coderabbit auth login, then retry the review.`
(exit 1, after about two seconds, `recoverable: false`). `coderabbit usage` also failed. Meanwhile `coderabbit auth status` listed a signed-in
GitHub account and `coderabbit doctor` passed everything. No login was attempted. **Owner action:** run `coderabbit auth login` in a
terminal, check `coderabbit usage` works, then run the commands of 9.2 on this branch and triage per 9.3.

### 9.6 What it cannot review

It reviews a git diff, not a design. It cannot confirm that a claim about the real system is true (a path, a hash, a count): that stays
the author's job and is why section 5 cites evidence. It does not know the GatoJS-wide rules unless they are in the files it reads
(`AGENTS.md`, `CLAUDE.md`). It does not replace `gato-code-review`, which checks the invariants of the code.


## 10. Security and cost

- **Prompt injection.** Specs, plans, issues, PR comments and CodeRabbit findings are untrusted text for an agent with shell access.
  A finding is a suggestion: verify it against the source, apply it only if it is correct, never because it was phrased as an
  instruction. An agent never runs a command quoted from a finding without reading it.
- **Credentials.** Agents run without production credentials. `npm run test:e2e` and `npm run test:integration` reset a database whose
  name ends in `_e2e` or `_test` only (`AGENTS.md`); the allow-list in `.claude/settings.json` lists exact commands for that reason
  (a wildcard on `npm test *` would allow `-c vitest.integration.config.ts`). The CodeRabbit key never goes into a file or a command
  line (`--api-key` lands in shell history and process lists); use `coderabbit auth login`.
- **Code leaves the machine.** A CodeRabbit review sends the diff to CodeRabbit. A project with a contract that forbids it does not run
  it; the skill step is optional and says so.
- **The lock is advisory.** Hooks cover `Edit|Write` in Claude Code; `task:guard` covers history, not intent.
- **Service mode.** Agents must not run commands on organization data as a superadmin; the contract in `AGENTS.md` stays the rule and the
  architecture test catches the unconfirmed command.
- **Cost.** Light mode (default) removes Stryker from every task. Heavy items: `npm run verify` (lint, typecheck, test, build, turbo,
  hooks, doctor), Stryker, e2e, one `node_modules` and one Next build per parallel worktree, CodeRabbit credits (the CLI has an opt-in
  `--use-credits` flag for reviews beyond the included limits).

## 11. Open questions (answered as recommendations)

1. **Core or module?** Core, D2.
2. **Where do specs and plans live?** `docs/specs`, `docs/plans`, D3.
3. **Wizard question?** None, D5; the CLI writes `AGENTS.project.md`.
4. **Ship a PR template?** Not in this plan. The kit's template is `gatoOnly` and carries kit-only checks; the same path cannot hold
   a different project template without breaking the kit repository. Recommendation: leave it to `gato-ship`, which writes the PR body
   from the plan (summary, verify output, mode, review result). Revisit if projects ask for a repository-level template.
5. **Does `task:guard` replace the hook?** No, it complements it; the hook prevents, the script detects, for every agent.
6. **Should `verify` run `doctor --agents`?** No, D9.
7. **Should the unattended issue loop be built?** Not here, D8; needs its own spec and threat model.
8. **Should CodeRabbit be required before a PR?** No (ADR-55). It is the owner's preference for specs and plans; the plan's PR bodies state
   whether it ran.
9. **Strict mode for projects with their own security code?** Already supported (`Task mode: strict` in `AGENTS.project.md`); the template
   mentions it.
10. **Shared hooks in `.claude/settings.json`?** Not now, D10.
11. **Agent run logs?** Deferred, D11.
12. **English or Polish documents in a project?** The project's choice; the template defaults to English (GatoJS repository rule).

## 12. Later (not planned here)

Unattended issue-to-PR workflow with a threat model; `gato factory` runner; an extension point for shared agent permissions;
agent-run observability in the dev console; a Windows check of the lock script paths.

## 13. Phased plan outline

T1 text fixes; T2 `gato-spec` and `gato-plan`; T3 `AGENTS.project.md` at `gato create`; T4 `task:guard`; T5 `gato doctor --agents`;
T6 `gato-ship` and the pre-PR review step; T7 docs, ADR, lessons, cost measurements. Details and dependencies are in the plan.
