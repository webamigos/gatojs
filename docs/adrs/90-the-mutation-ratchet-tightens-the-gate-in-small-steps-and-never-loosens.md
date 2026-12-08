# ADR-90: The mutation ratchet tightens the gate in small steps and never loosens

**Status:** Proposed
**Date:** 2026-12-07
**Decided by:** an agent with Patryk Omiotek (spec accepted 2026-12-07)

## Context

The mutation gate and its exception lists (`allowed` entries, `critical` prefixes, `thresholds.break`, the legacy-names allowlist) were tightened in rare, large pull requests (DEV-834, #252: about 230 lines and a multi-hour Stryker run). Nothing stopped a later change from quietly loosening them again.

## Decision

- **D1. A floor file.** `ratchet-floor.json` records the strictest state reached: `strykerBreak`, `critical`, `allowedPerFile`, `legacyAllowlist`. `scripts/gato/ratchet/floor.ts` compares the current state with it; the architecture test `scripts/gato/__tests__/ratchet-floor.test.ts` fails on any field looser than the floor and names the line.
- **D2. A picker.** `npm run ratchet:next` (`scripts/gato/ratchet/`) ranks candidates from registered sources (a new exception list registers a source) and applies one with `--item <id>`; security files come first among killable entries.
- **D3. Brakes.** At most one open ratchet PR (label `ratchet`), at most one per day as a ceiling, a retry limit of 2 recorded in `.gato/ratchet-skip.json`.
- **D4. Humans add exceptions.** The skill never adds an `allowed` entry and never merges; for an equivalent mutant a code change is preferred over an entry.
- **D5. Not shipped.** The skill `gato-ratchet`, the floor file and the scripts are `gatoOnly`; `assemblableFiles` subtracts `gatoOnly` from every module glob, so `.agents/skills/**` does not ship the skill.

## Rejected alternatives

- A scheduled workflow opening the PRs: decided after two weeks of local use, from how many steps were skipped.
- Including `packages/gato-cli` (own gate, `break: 75`): a follow-up once the root gate proves out.
- Lowering the floor by hand when a step is hard: the floor only tightens, through `tightenFloor`.

## Consequences

- Loosening a gate setting fails a test, not a review comment.
- Each step is a small PR a human can review in minutes.
- A new exception list registers as a ratchet source instead of getting its own tooling.

## Enforcement

`scripts/gato/__tests__/ratchet-floor.test.ts` (never looser than the floor); `scripts/gato/ratchet/brakes.ts` (PR and retry limits); `scripts/gato/__tests__/ratchet-skill.test.ts` (the skill names real commands and its two rules).

## Sources

- `docs/specs/2026-12-07-mutation-ratchet.md`, `docs/plans/2026-12-07-mutation-ratchet.md`.
- PRs #303 (floor), #304 (picker).
