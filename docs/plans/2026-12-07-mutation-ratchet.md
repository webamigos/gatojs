# A ratchet for the mutation gate and exception lists: plan

Spec: [`2026-12-07-mutation-ratchet.md`](../specs/2026-12-07-mutation-ratchet.md) (status draft: every decision is `[open]`; the plan follows the recommendations and must be revisited if the owner chooses differently). Base: `main` at `1253453f`. Task mode: strict (`npm run task:mode`; the GatoJS repository is always strict).

Integration branch: none (3 tasks).

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked (`.gato/phase` = `implement`).
3. `test-reviewer` runs its checklist and `npm run test:mutation:task -- <task files>`; `scripts/lib/mutation-gate.ts` and the new files under `scripts/gato/ratchet/` are not on `critical` by default, but T1 adds `scripts/gato/ratchet/` to `critical` in `mutation-gate.json` because they decide what may loosen.
4. Gates, as listed in each task.

## Messages and locale

No user-visible app messages: these are developer scripts whose output is English console text, and the skill is a document. No i18n keys.

## Waves

| Wave | Tasks | Notes                                                                                                   |
| ---- | ----- | ------------------------------------------------------------------------------------------------------- |
| 1    | T1    | floor, pure comparison logic, architecture test; makes loosening impossible before anything can tighten |
| 2    | T2    | picker and applier; edits `ratchet-floor.json` writer, so after T1                                      |
| 3    | T3    | skill, docs, ADR; describes what T2 does                                                                |

## T1. Floor file and the never-looser test

**Branch:** `feat/ratchet-floor` · Depends on: none · Status: todo

Versions: none. Every new file is `gatoOnly` (`scripts/gato/**`, `ratchet-floor.json` is added to `gatoOnly` in `gato/gato.json`); no `gato/modules/*.json` file changes.

Seams:

- `ratchet-floor.json`: `{ "strykerBreak": number, "critical": string[], "allowedPerFile": Record<string, number>, "legacyAllowlist": string[] }`, generated from the current state of `main`.
- `scripts/gato/ratchet/floor.ts`: `parseFloor(text: string, path: string): Floor`; `compareToFloor(current: CurrentState, floor: Floor): string[]` (violations, empty = not looser); `readCurrentState(root: string): CurrentState` (reads `mutation-gate.json`, `stryker.config.json`, the `ALLOWLIST` export of `scripts/gato/legacy-names.ts`); `tightenFloor(floor: Floor, current: CurrentState): Floor`; `class FloorError extends Error` with `name = "FloorError"`.
- `scripts/gato/__tests__/ratchet-floor.test.ts`: the architecture test over the real files.
- `gato/gato.json`: `ratchet-floor.json` in `gatoOnly`. `mutation-gate.json`: prefix `scripts/gato/ratchet/` in `critical`.

### Behaviors

1. Floor `{strykerBreak: 75, critical: ["src/a/"], allowedPerFile: {"src/a/x.ts": 2}, legacyAllowlist: ["kit"]}` and current `{strykerBreak: 75, critical: ["src/a/"], allowedPerFile: {"src/a/x.ts": 2}, legacyAllowlist: ["kit"]}` -> `compareToFloor` returns `[]`.
2. Same floor, current `strykerBreak: 74` -> `["stryker break 74 is below the floor 75"]`.
3. Same floor, current `critical: []` -> `["critical prefix src/a/ is no longer covered"]`.
4. Floor `critical: ["src/a/b/"]`, current `critical: ["src/a/"]` (a parent prefix) -> `[]`.
5. Floor `allowedPerFile: {"src/a/x.ts": 2}`, current `{"src/a/x.ts": 3}` -> `["src/a/x.ts has 3 allowed entries, the floor allows 2"]`.
6. Floor `allowedPerFile: {}`, current `{"src/a/y.ts": 1}` -> `["src/a/y.ts has 1 allowed entries, the floor allows 0"]`.
7. Floor `legacyAllowlist: ["kit"]`, current `["kit", "docs/new"]` -> `["legacy allowlist path docs/new is not in the floor"]`.
8. Current stricter than the floor (`strykerBreak: 80`, one `allowed` entry fewer, one more `critical` prefix, one allowlist path fewer): `compareToFloor` returns `[]` and `tightenFloor` returns a floor with `strykerBreak: 80`, the smaller count, the added prefix and the smaller allowlist.
9. `tightenFloor` with a current that is looser in any field keeps the floor's value for that field (`strykerBreak: 74` on floor `75` -> `75`).
10. `parseFloor("{", "ratchet-floor.json")` -> throws `FloorError` with message starting `Invalid ratchet-floor.json:`; a floor with `strykerBreak: "75"` -> throws `FloorError`.
11. Architecture test over the repository: `compareToFloor(readCurrentState("."), parseFloor(<ratchet-floor.json>))` -> `[]` today (the floor is generated from `main`: `strykerBreak: 75`, 19 + 1 critical prefixes, 74 allowed entries over 30 files, 62 allowlist paths).
12. `readCurrentState` on a fixture directory whose `stryker.config.json` has `"break": null` -> throws `FloorError` `stryker break must be a number`.

### Mutations to kill

- Changing `<` to `<=` or removing the strictness check on `strykerBreak` -> behaviors 1, 2.
- Treating a prefix as covered when it merely shares the first characters (`src/ab/` vs `src/a/`) -> add the case floor `src/a/` and current `src/ab/` -> `["critical prefix src/a/ is no longer covered"]` (behavior 3 variant).
- Ignoring files absent from the floor (removing the new-file check) -> behavior 6.
- `tightenFloor` taking the current value unconditionally -> behavior 9.
- Dropping the `allowlist` subset check -> behavior 7.

Gates: `npm run verify`; `npm run test:mutation:task -- scripts/gato/ratchet/floor.ts` then `npm run test:mutation:gate`; the `gato-code-review` skill.

## T2. The picker and the applier

**Branch:** `feat/ratchet-next` · Depends on: T1 · Status: todo

Versions: none (`scripts/gato/**` is `gatoOnly`; `package.json` gets a script `ratchet:next`, check whether `package.json` is a core file whose version-bearing region changes; if a core file changes, bump `gato/modules/core.json` by a patch and say so in the PR).

Seams:

- `scripts/gato/ratchet/sources.ts`: `interface RatchetSource { id: string; candidates(state: RatchetInput): Candidate[]; apply(candidate: Candidate, root: string): void }`; `type Candidate = { source: string; id: string; label: string; cost: number; ageDays: number; killable: boolean; securitySensitive: boolean }`; sources `allowedEntrySource`, `criticalPrefixSource`, `strykerBreakSource`, `legacyAllowlistSource`.
- `scripts/gato/ratchet/pick.ts`: `rankCandidates(candidates: Candidate[]): Candidate[]` (order: killable first, security-sensitive first, lower `cost`, larger `ageDays`; skipped items removed by `excludeSkipped`); `classifyReason(reason: string): "equivalent" | "log" | "config" | "killable"`.
- `scripts/gato/ratchet/brakes.ts`: `canStart(input: { openRatchetPrs: number; lastPrDate: string | undefined; today: string }): { ok: true } | { ok: false; reason: string }`; `registerFailure(skip: SkipFile, itemId: string): SkipFile` (limit 2).
- `scripts/gato/ratchet.ts`: entry (`--list`, `--item <id>`, `--dry-print`), `npm run ratchet:next`; it only edits the files in the working tree and `ratchet-floor.json`; it never runs `git commit`, never adds an `allowed` entry.

### Behaviors

1. `classifyReason("equivalent: the query result is only checked for null")` -> `"equivalent"`; `"log only: the log text is not a contract"` -> `"log"`; `"deliberate config constant"` -> `"config"`; `"covered by a new test"` -> `"killable"`; `""` -> `"killable"`.
2. `rankCandidates` over `[{id:"a",killable:false,cost:1},{id:"b",killable:true,cost:9},{id:"c",killable:true,cost:2}]` -> ids `["c","b","a"]`.
3. Same cost and killable, `securitySensitive` true on `"s"`, false on `"t"` -> `["s","t"]`; same cost, `ageDays` 400 on `"old"`, 3 on `"new"` -> `["old","new"]`.
4. `allowedEntrySource.candidates` for a gate with entries for `src/shared/lib/auth/org-context.ts` (reason `"equivalent: x"`) and `src/shared/lib/timezone/timezone.ts` (reason `"killable"`) marks only the first `killable: false`, and `securitySensitive: true` for the `auth` file.
5. `allowedEntrySource.apply` removes exactly the chosen entry from `mutation-gate.json` (a gate with 3 entries -> 2 left, the other two byte-identical) and lowers that file's count in `ratchet-floor.json`.
6. `criticalPrefixSource.apply` adds the prefix `src/features/foo/services/` to `critical` (once; applying twice leaves one) and to the floor.
7. `strykerBreakSource.candidates` with a full report score `78.4` and `break: 75` -> one candidate `break 75 -> 76`; score `77.9` -> no candidate (needs `break + 3`, so `78`); a report older than the newest commit touching `mutate` paths -> throws `stale mutation report`.
8. `strykerBreakSource.apply` writes `"break": 76` in `stryker.config.json` and `strykerBreak: 76` in the floor; it never writes a smaller number (`apply` with target 74 on `75` throws `would loosen`).
9. `legacyAllowlistSource.apply` removes one `{path, ...}` object from `ALLOWLIST` in `scripts/gato/legacy-names.ts` and the path from the floor; then `npm run test -- scripts/gato/__tests__/no-legacy-names.test.ts` is the person's check (the picker prints it).
10. `canStart({openRatchetPrs: 1, ...})` -> `{ok: false, reason: "a ratchet pull request is already open"}`; `{openRatchetPrs: 0, lastPrDate: "2026-12-07", today: "2026-12-07"}` -> `{ok: false, reason: "a ratchet pull request was opened today"}`; `{openRatchetPrs: 0, lastPrDate: "2026-12-06", today: "2026-12-07"}` -> `{ok: true}`.
11. `registerFailure` called twice for `"allowed:src/a.ts:StringLiteral"` -> the item is in the skip file after the second call, not after the first; `rankCandidates` after `excludeSkipped` omits it.
12. Running `ratchet.ts --list` with a corrupt `.gato/ratchet-skip.json` -> exit code 1 and `Invalid .gato/ratchet-skip.json`, not a silent empty list.

### Mutations to kill

- Removing the `killable` ordering term -> behavior 2.
- `apply` removing a different entry (index off by one) -> behavior 5.
- `apply` of the threshold without the `would loosen` guard -> behavior 8.
- `canStart` comparing dates with `<=` instead of equality on the same day -> behavior 10.
- Retry limit `>= 2` mutated to `> 2` -> behavior 11.
- Skipping the stale-report check -> behavior 7.

Gates: `npm run verify`; `npm run test:mutation:task -- scripts/gato/ratchet/sources.ts,scripts/gato/ratchet/pick.ts,scripts/gato/ratchet/brakes.ts`; `npm run test:mutation:gate`; the `gato-code-review` skill.

## T3. Skill, ADR and docs

**Branch:** `docs/ratchet-skill` · Depends on: T2 · Status: todo

Versions: none, when `gato.json` `gatoOnly` keeps the skill out of projects (verify first, see spec open question 3); if the skill would ship, bump `gato/modules/core.json` a minor version and say so in the PR.

Seams:

- `.agents/skills/gato-ratchet/SKILL.md`: steps: run `npm run ratchet:next -- --list`; take the first item; apply; for an `allowed` entry, `test-writer` writes a test that kills the mutant, `test-reviewer` verifies with `npm run test:mutation:task -- <file> --all-lines` and the gate; open a PR labelled `ratchet`; on an equivalent mutant stop and write the proposal in the PR description; never add an `allowed` entry; never merge.
- `gato/CLAUDE.md`: a line pointing to the skill.
- `docs/adrs/NN-*.md` (next free number at merge): the ratchet, the floor file, the brakes.
- `gato/gato.json`: `.agents/skills/gato-ratchet/**` in `gatoOnly` if the check passes.

### Behaviors

1. The architecture test `src/__tests__/architecture/agent-skills-layout.test.ts` keeps passing with the new skill folder (a `SKILL.md` with `name: gato-ratchet` and a `description`).
2. A test in `scripts/gato/__tests__/ratchet-skill.test.ts` reads the skill and asserts the literal commands it names exist: `npm run ratchet:next` is a `package.json` script; `npm run test:mutation:task` and `npm run test:mutation:gate` exist.
3. The same test asserts the skill contains the sentences `Never add an allowed entry` and `Never merge`.
4. `documented-commands-exist.test.ts` and `cited-paths-exist.test.ts` pass with the new documents.

### Mutations to kill

- Deleting the `Never add an allowed entry` sentence from the skill -> behavior 3.
- Renaming the `package.json` script `ratchet:next` -> behavior 2.

Gates: `npm run verify`; the `gato-code-review` skill; `npm run gato -- doctor --files`.

## Versions

None expected: every file is under `gatoOnly` globs. If T2's `package.json` script or T3's skill turns out to be shipped, bump `gato/modules/core.json` once (`0.60.27` -> next patch for the script, next minor for a shipped skill) in the task that ships it. No GatoJS kit release is bumped by hand.

## DX

- One command lists the next steps: `npm run ratchet:next -- --list`; no flags needed for the common case.
- The floor file is plain JSON and the failing test names the exact line that is looser than the floor.
- The picker prints the exact commands to run next (Stryker per file, the gate) so a contributor does not read the plan.
