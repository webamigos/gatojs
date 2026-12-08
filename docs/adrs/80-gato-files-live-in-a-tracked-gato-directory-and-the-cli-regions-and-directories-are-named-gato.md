# ADR-80: GatoJS files live in a tracked `.gato/` directory, the CLI, its regions and the repository's own directories are named `gato`, old CLIs meet compatibility stubs, and `gato update` migrates a `.wa/` project once

**Status:** Accepted (partly supersedes [ADR-28](28-the-cli-ships-as-a-committed-bundle-and-the-kit-is-fetched-by-git-tag.md): the bundle path changes)
**Date:** 2026-12-02
**Decided by:** Patryk (spec [2026-12-01-gato-rename.md](../specs/2026-12-01-gato-rename.md)), written up by an agent

## Context

The product is called GatoJS, but its machinery kept the names of the internal predecessor: the state file `.wa/kit.json`,
the bundle `.wa/bin/wa.mjs`, the script `wa`, the regions `wa:<name>:start/end`, the keys `kitVersion`, `kitRepo` and
`kitFormat`, the flags `--kit` and `--kit-version`, the variables `GATO_KIT_SOURCE` and `WA_KIT_SOURCE`, and in the
repository the directories `kit/` and `scripts/kit/` and the workflows `kit.yml` and `kit-mutation.yml`. Every project
and every agent read two names for one thing. Old CLIs read `kit/kit.json` and `kit/modules/*.json` from the repository
they create a project from, so a rename without a plan would make them build broken projects.

## Decision

- A project keeps its GatoJS state in `.gato/`: `.gato/state.json` (keys `gatoVersion`, `gatoRepo`, `gatoFormat`) and
  the bundle `.gato/bin/gato.mjs` are tracked; the rest of `.gato/` (for example `phase`) is ignored through
  `/.gato/*`, `!/.gato/state.json`, `!/.gato/bin/`, `/.gato/bin/*`, `!/.gato/bin/gato.mjs`.
- The CLI, the npm script and the regions are named `gato`: `npm run gato --`, `gato:<name>:start/end`, generated headers
  `Run: npm run gato -- generate`, `gato state sync` in place of `kit sync`, `--source` and `--from-source`,
  `GATO_SOURCE` without a fallback. "Kit module" becomes "GatoJS module".
- The repository's own directories follow: `gato/` (`gato/gato.json` with `gatoOnly` and `gatoFormat`,
  `gato/modules/*.json`, `gato/release/`, `gato/egress-check/`), `scripts/gato/`, the workflows `gatojs.yml` and
  `gatojs-mutation.yml`. The default repository is `https://github.com/webamigos/gatojs.git`.
- Old CLIs meet compatibility stubs in every tag from GatoJS 0.60.0 until 1.0: `kit/kit.json`, `kit/modules/*.json` and an
  error-only `.wa/bin/wa.mjs`. They are in `gatoOnly`, never reach a project, and tell the user to upgrade `gato-cli`.
  `create-gato-app` 0.4.0 refuses GatoJS versions before 0.60.0 and accepts `--kit` and `--kit-version` as deprecated
  aliases until 0.5.0.
- `gato update` (gato-cli 0.21.0) migrates a `.wa/` project once, inside the update transaction: the state file, the
  region markers, the `package.json` scripts, the `gato-cli` dependency range and the `.gitignore` lines, as planned
  writes that join the update's own, with a rollback and a printed undo line. Which state file wins when both exist is
  fixed by the table in spec 8.4.
- ADR-02, 03, 04, 28, 33, 34, 35, 45, 47 and 59 keep their old spellings and read as the new names. Other historical
  documents (`docs/plans/`, `docs/specs/`, `docs/lessons/`, `docs/notes/`) stay as written.
- The placeholders `WA App`, `wa-app` and `wa_app` are not part of this change.

## Rejected alternatives

- A dual-read CLI with no end date: two names forever, and every reader keeps both code paths.
- Keeping `kit/` and `kitFormat` unrenamed (the first draft's recommendation): the repository would keep the old name
  while projects carry the new one; the owner decided to rename both.
- Renaming without stubs: an old CLI would read a missing `kit/kit.json` or a half-renamed one and build a broken
  project instead of stopping with a clear error.
- A forwarding `npm run wa` alias in projects: it keeps the old name alive and hides which bundle runs.
- A fully ignored `.gato/` with the state kept elsewhere: the state is project history and must be tracked.

## Consequences

- A project on a GatoJS version before 0.60.0 moves with `gato update` from gato-cli 0.21.0 or later; an old CLI stops
  with the stub's error. An old `gato kit sync` may write an untracked `.wa/kit.json`; it is safe to delete.
- Anything that reads the state file, a region token or the old script name outside the CLI (project docs, CI, hooks)
  is reported by the migration's final leftovers list and fixed by hand.
- The stubs are removed at 1.0 together with `create-gato-app`'s deprecated flags.

## Enforcement

- The legacy-name check (task T7) over `git ls-files` with an allowlist and a reason per entry (spec 11.3).
- The `.gitignore` test for the five `.gato/` lines; `src/__tests__/architecture/region-markers-use-the-gato-token.test.ts`.
- CI jobs `old-clis-stop` and `migrate-0-59` in `.github/workflows/gatojs.yml` (added with the guards and the release, tasks T7 and T8 of the plan).

## Sources

- Spec [2026-12-01-gato-rename.md](../specs/2026-12-01-gato-rename.md) and plan [2026-12-01-gato-rename.md](../plans/2026-12-01-gato-rename.md).
- If another lane merged an ADR with this number first, the later one renumbers (`docs/adrs/README.md`).

## Amendment

2026-12-08, owner: the stubs (`kit/kit.json`, `kit/modules/*.json`, `.wa/bin/wa.mjs`) are removed before 1.0. Old `gato-cli` versions
(pre-rename) now fail on a missing `kit/kit.json` instead of printing the upgrade message. `create-gato-app` 0.4.0 and later already
refuses GatoJS older than 0.60.0. `gato-cli` still reads old sources and migrates old projects.
