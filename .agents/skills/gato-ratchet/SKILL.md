---
name: gato-ratchet
description: Run one step of the GatoJS mutation ratchet - take the next item from `npx tsx scripts/gato/ratchet.ts`, make one check stricter in one small pull request. GatoJS repository only, not shipped to projects. Triggers - "ratchet step", "next ratchet", "tighten the gate", "zacieśnij bramkę", "kolejny krok ratchet".
---

# One ratchet step

The ratchet makes the repository's exception lists shrink in small steps: one `allowed` entry fewer in `mutation-gate.json`, one more prefix in `critical`, `thresholds.break` one point higher in `stryker.config.json`, one legacy-names allowlist entry fewer. The floor file `ratchet-floor.json` and its architecture test make loosening impossible. Decision: `docs/adrs/90-the-mutation-ratchet-tightens-the-gate-in-small-steps-and-never-loosens.md`; spec: `docs/specs/2026-12-07-mutation-ratchet.md`.

This skill is `gatoOnly` (`gato/gato.json`): it exists in the GatoJS repository and never ships to projects.

## Rules

- One step is one small pull request, opened through the `gato-ship` skill (`.agents/skills/gato-ship/SKILL.md`), labelled `ratchet`.
- At most one open ratchet pull request at a time. One per day is a ceiling, not a goal: run a step when there is time.
- Retry limit 2: an item that failed twice is recorded in `.gato/ratchet-skip.json` and skipped from then on.
- Never add an allowed entry. A human adds every `allowed` entry; an agent only proposes one in the PR description.
- For an equivalent mutant prefer a code change that removes the mutant over an `allowed` entry; propose an entry only when no sensible change exists.
- Never merge. Never lower `thresholds.break`, remove a `critical` prefix or grow an exception list; the floor test fails on it.

## Steps

1. **Check the brakes.** `npx tsx scripts/gato/ratchet.ts --item <id>` refuses to start while a ratchet PR is open or one was opened today. Do not work around the refusal.
2. **List.** `npx tsx scripts/gato/ratchet.ts` prints `<id>` and a label per candidate, best first. Security files (auth, tenant-scope, crypto) come first among killable `allowed` entries. Take the first item.
3. **Apply.** `npx tsx scripts/gato/ratchet.ts --item <id>` applies the change and prints the commands to run next; `--dry-print` shows what would change without writing.
4. **Kill or fix.** For an `allowed` item: `test-writer` writes a test that kills the mutant, `test-reviewer` verifies it with `npm run test:mutation:task -- <file> --all-lines`. A surviving mutant that is equivalent gets a code change first; otherwise stop, leave the entry in place and write the proposal in the PR description.
5. **Gates.** Run the commands the picker printed: `npm run test:mutation:gate` and `npm run verify`. The floor test must pass and the floor file tightens only through `tightenFloor`.
6. **Pull request.** Ship it with `gato-ship`, label `ratchet`, a human merges. If a step fails, count it against the retry limit of the item and stop.
