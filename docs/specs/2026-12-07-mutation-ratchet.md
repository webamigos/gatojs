# A ratchet for the mutation gate and exception lists: spec

Status: **implemented** (#286 spec, T1 #303, T2 #304, T3 #305; ADR-90). Checked 2026-12-11.

Date: 2026-12-07 · Status: accepted
Decided by: owner, 2026-12-07

Source: ClickUp DEV-949, pattern "Ratchet task" from the mattpocock/skills software-factory (each day remove one item from an exception list and open a small PR; the check only gets stricter). Base: `main` at `1253453f` (`core` `0.60.27`). Plan: [`2026-12-07-mutation-ratchet.md`](../plans/2026-12-07-mutation-ratchet.md).

## Goals

1. Replace rare, large gate PRs (DEV-834, #252: about 230 lines, multi-hour Stryker) with small daily steps, each one PR with one change that makes a check stricter: one `allowed` entry fewer, one more prefix in `critical`, `thresholds.break` one point higher, one legacy-names allowlist entry fewer.
2. A script picks the next item and prepares the change, so nobody chooses by hand.
3. An architecture test makes loosening impossible by accident: the threshold, the `critical` list and the exception lists never get weaker than a committed floor.
4. The mechanism is generic: a new exception list (for example the Polish-text guard in commands, plan `2026-12-05-command-error-codes.md`, T6, whose allowlist is empty by design) registers as a source instead of getting its own tooling.

## Non-goals

- Changing the rule that a human approves every new `allowed` entry. The ratchet never adds one; it proposes in the PR description.
- Running Stryker in `npm run verify` or in automatic CI.
- Ratcheting the integration threshold (`stryker.integration.config.json` has `break: null` on purpose) or `packages/gato-cli` in v1 (it has its own `mutation-gate.json` and config; same shape, later source).
- Supporting projects (`mutation-gate.project.json`) in v1; see D7.

## Current state

| Claim                                                                                                                                                                                                                                           | Status   | Evidence or correction                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mutation-gate.json` has `critical` (19 prefixes) and `allowed` (74 entries over 30 files, each `{file, mutator, original, replacement, reason}`)                                                                                               | verified | `mutation-gate.json`; counted with node                                                                                                                   |
| The gate logic lives in `scripts/lib/mutation-gate.ts` (`parseGateConfig`, `mergeGateConfigs`, `checkMutationGate`); a stale entry also fails the gate; the script is `scripts/mutation-gate.ts` and it is itself on `critical`                 | verified | files read                                                                                                                                                |
| In a project the shipped `mutation-gate.json` is ignored; the list is `mutation-gate.project.json`; `mutation-gate.json` is `gatoOnly`                                                                                                          | verified | `scripts/mutation-gate.ts` (`isRepository`), `gato/gato.json`                                                                                             |
| `stryker.config.json` `thresholds` are `{high: 85, low: 75, break: 75}`; `stryker.integration.config.json` has `break: null`; `packages/gato-cli/stryker.config.json` has `break: 75`                                                           | verified | files read                                                                                                                                                |
| `npm run test:mutation:task -- <files>` mutates only the changed lines (`--all-lines` for the whole file, `--split <n>`, `--checkers`), writes `reports/mutation-task/mutation.json`, and `test:mutation:gate` merges it with the other reports | verified | `scripts/mutation-task.ts`, `scripts/lib/mutation-task.ts`, `scripts/mutation-gate.ts` (`DEFAULT_REPORTS`)                                                |
| `.github/workflows/mutation.yml` runs only on `workflow_dispatch` (Postgres service, 360 min timeout); there is no Redis service block, yet `INTEGRATION_REDIS_URL` is set                                                                      | verified | `.github/workflows/mutation.yml`                                                                                                                          |
| The legacy-names allowlist is `ALLOWLIST: AllowEntry[]` (`{path, kind, reason}`, 62 entries) in `scripts/gato/legacy-names.ts`; the test is `scripts/gato/__tests__/no-legacy-names.test.ts`                                                    | verified | file read, `grep -c "path:"`                                                                                                                              |
| `UNGUARDED_ALLOWED` in `src/__tests__/server-entrypoints-guard.test.ts` is a third exception list, already guarded against stale entries                                                                                                        | verified | file read, test at the end of the file                                                                                                                    |
| The Polish-text guard `src/__tests__/architecture/command-error-codes.test.ts` does not exist yet; the plan declares its allowlist empty                                                                                                        | verified | `ls`; plan line 317                                                                                                                                       |
| Existing architecture tests that guard repository files live in `src/__tests__/architecture/`; repository-only tests are listed in `gatoOnly` in `gato/gato.json` (`src/__tests__/readme-modules.test.ts`); `scripts/gato/**` is `gatoOnly`     | verified | `gato/gato.json`                                                                                                                                          |
| No test compares the threshold, the `critical` list or the exception lists with any previous state                                                                                                                                              | verified | `ls src/__tests__ src/__tests__/architecture scripts/**/__tests__`                                                                                        |
| The Stryker fix for `packages/*` is merged (#247) and DEV-834 landed as #252                                                                                                                                                                    | verified | `gh pr list --state merged`                                                                                                                               |
| Most `allowed` entries are equivalent mutants or log-text only, so only a minority can be removed by a new test                                                                                                                                 | assumed  | classify by `reason` prefix in T2 (`equivalent:`, `log only:`, `deliberate config`); the spec's D3 depends on the share                                   |
| `gatoOnly` globs also exclude files that a module's `files` glob (`.agents/skills/**`) would ship                                                                                                                                               | assumed  | check in `packages/gato-cli` assemble code in T3 before placing the skill; otherwise the skill is documented from `gato/CLAUDE.md` only (open question 3) |

## Decisions

### D1. Trigger: what starts a ratchet step

Alternatives: (a) a local skill `gato-ratchet` driven by a script (`npm run ratchet:next`), run by a person or an agent when they have time; (b) a scheduled GitHub Actions workflow that opens the PR; (c) both, with CI only reporting the next candidate.
Recommendation: (a). Killing a mutant needs a new test, which in this repository means `test-writer` and `test-reviewer` (Claude Code subagents) and a local Stryker run; CI has no agent, and part of the tests need Redis/DB that the mutation workflow does not provide fully. A scheduled run would also spend hours of runner time daily. (c) can follow once (a) proves useful; the picker script is the same.
Decided by: owner, 2026-12-07 (recommendation accepted)
### D2. Item kinds in v1

Alternatives: (a) all four: kill one `allowed` entry, add one `critical` prefix, raise `thresholds.break`, remove one legacy-names allowlist entry; (b) only `allowed` and `critical` (the DEV-834 pain); (c) one registered "source" interface, with the four above as the first sources and the Polish-text guard registering when its allowlist is non-empty.
Recommendation: (c) with the four sources, because the cost of the interface is one small type and it satisfies goal 4. `UNGUARDED_ALLOWED` is not a v1 source (its test already prunes stale entries and entries need a code change, not a one-line removal); it may register later.
Decided by: owner, 2026-12-07 (recommendation accepted)
### D3. How the next item is picked

Alternatives: (a) fewest mutants first (cheapest Stryker run); (b) oldest entry first (git history of the line); (c) killable before equivalent, then (a), ties by (b).
Recommendation: (c). Classify an `allowed` entry by its `reason` prefix: `equivalent:` and `log only:` entries cannot be killed by a test, so the step for them is a re-check (the mutant may have become killable or the code may have changed) and the picker offers them last; a `deliberate config constant` is skipped. For `critical` additions the candidates are files matched by `mutate` in `stryker.config.json` and not under any `critical` prefix, ordered by fewest mutants in the last full report, then by smallest file. Legacy-names entries are ordered by oldest line. The picker prints the top 5 with the reason for the order and takes the first, unless `--item` names another.
Decided by: owner, 2026-12-07 (recommendation accepted)
### D4. Brakes

Alternatives: (a) one open ratchet PR at a time, at most one new PR per calendar day, a per-item retry limit of 2, items that exhausted retries go to a local skip file; (b) only "one PR per day"; (c) no limits.
Recommendation: (a). The script refuses to start when `gh pr list --label ratchet --state open` is not empty or a ratchet PR was created today. After 2 failed attempts (the mutant would not die, the equivalent verdict is not clear) the item is written to `.gato/ratchet-skip.json` (git-ignored, local) and the PR description lists it as "needs a human". The skip file is local on purpose: a committed skip list would be one more exception list.
Decided by: owner, 2026-12-07 (recommendation accepted)
### D5. Who approves what

Alternatives: (a) the ratchet only makes the checks stricter and only proposes new `allowed` entries as text in the PR; a human adds them (rule unchanged); (b) the ratchet may add entries marked `equivalent` with a justification the agent writes; (c) a human approves every ratchet PR, an agent never merges.
Recommendation: (a) plus (c). Concretely: a removal of an `allowed` entry, an added `critical` prefix with all mutants killed, a threshold raise and a legacy-names removal are mechanical and a human only reviews and merges. A prefix whose mutants cannot all be killed ends as a PR comment proposing entries, never as entries.
Decided by: owner, 2026-12-07 (recommendation accepted)
### D6. How "never looser" is enforced

Alternatives: (a) a committed floor file `ratchet-floor.json` (`gatoOnly`) with the current `break` threshold, the `critical` prefixes, the `allowed` entry count and the legacy allowlist paths; an architecture test fails when the current values are weaker; the ratchet script rewrites the floor in the same PR when it tightens; (b) the test compares with `origin/main` via `git show` (no extra file, but fails offline and in shallow clones); (c) only a code-owner rule on the three files.
Recommendation: (a), with (b) not needed: the floor is a visible diff in every PR, so a loosening needs an explicit floor edit that a reviewer sees. The test checks: `break >= floor.break`; every floor `critical` prefix is still covered by a current prefix (equal or a parent); the number of `allowed` entries per file does not exceed the floor's, and no file has entries the floor did not know (a new entry shows as a floor change, so it is a human's explicit act); the set of legacy allowlist paths is a subset of the floor's set (removing one is fine, adding one fails). The test ships in `scripts/gato/__tests__/` (`gatoOnly`).
Decided by: owner, 2026-12-07 (recommendation accepted)
### D7. Repository only or also projects

Alternatives: (a) GatoJS repository only in v1 (files under `scripts/gato/`, which is `gatoOnly`); (b) also projects, working on `mutation-gate.project.json` (needs the scripts in core files, a core version bump, light-mode handling); (c) repository first, shape the code so a project mode is a later task.
Recommendation: (c). The pain is in the GatoJS gate lists; projects start with empty lists and a light mode. Pure logic lives in `scripts/gato/ratchet/` taking the gate config as input, so project support later is a new entry script, not a rewrite.
Decided by: owner, 2026-12-07 (recommendation accepted)
### D8. Threshold ratchet rule

Alternatives: (a) raise `thresholds.break` by 1 when the last full unit report's score is at least `break + 3`; (b) set it to `floor(score) - 2` in one jump; (c) never automatic, only a person edits it.
Recommendation: (a). The step is small, leaves a 2-point margin against flaky runs, and needs a full unit run (about 12 minutes) that the person already has when they run `npm run test:mutation`. The picker reads `reports/mutation/mutation.json` and refuses a stale report (older than the newest commit touching `mutate` paths). Lowering is never allowed (D6).
Decided by: owner, 2026-12-07 (recommendation accepted)
## Decisions on the open questions (owner, 2026-12-07)

1. Daily cadence is a ceiling, not a goal (decided): a ceiling ("at most one per day"); the owner runs it when there is time, so the exception lists shrink without a promise of a streak.
2. Security files (auth, tenant-scope, crypto) come first among killable entries (decided): a surviving mutant there is a possible security gap, so these go first among the killable ones.
3. The skill lives at (decided): `.agents/skills/gato-ratchet/` listed in `gatoOnly` so it does not ship to projects (verify in T3 that `gatoOnly` wins over the `.agents/skills/**` glob; if not, document the flow in `gato/CLAUDE.md` and ship no skill).
4. `packages/gato-cli` (own gate and `break: 75`) is not included yet (decided): a follow-up task after the root one proves out.
5. A scheduled workflow (D1 option c) is decided after 2 weeks (decided): of local use, based on how many steps were skipped.
