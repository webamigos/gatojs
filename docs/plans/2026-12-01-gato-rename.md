# `wa`/`kit` → `gato` rename: execution plan

Date: 2026-12-01, against `main` at `28c7921` (GatoJS 0.59.0, `kitFormat` 12, `core` 0.49.0, `jobs` 0.3.0,
`gato-cli` 0.20.0, `create-gato-app` 0.3.19 pinning `gato-cli` 0.20.0). Source: `docs/specs/2026-12-01-gato-rename.md`
(status: decided; sections 2, 4, 6 to 12 are the contract). This plan expands the spec's outline T1 to T8 (section 12)
into tasks for the `gato-task` skill: `test-writer` writes the tests first and shows a red run, the implementer works
with locked tests (`.gato/phase` = `implement`), `test-reviewer` runs mutation testing, then the gates.

All work happens on the integration branch `feat/gato-rename` (decision 15). Every task branch starts from the current
tip of `feat/gato-rename`, opens a pull request into it, and merges back into it. One merge of `feat/gato-rename` into
`main` (T8) produces one release.

## Decisions carried over (do not re-open)

- Spec section 2, decisions 1 to 19, and the rename table of section 4 (rows 1 to 28 here; row 29, the placeholders
  `WA App`/`wa-app`/`wa_app`, is a separate follow-up, decision 11).
- State file `.gato/state.json` (tracked), bundle `.gato/bin/gato.mjs` (tracked), `.gato/phase` stays ignored; the
  five-line `.gitignore` allowlist of spec 6.1 (decision 10).
- Hard switch in `gato-cli`: no aliases for `--kit`, `--from-kit`, `GATO_KIT_SOURCE`, `WA_KIT_SOURCE`, `kit sync`, no
  `npm run wa` alias (decisions 8, 9). `create-gato-app` 0.4.x accepts `--kit`/`--kit-version` with one stderr line;
  0.5.0 removes them.
- Repository-internal names move too: `gato/`, `gato/gato.json`, `gatoOnly`, `gatoFormat`, `gato/modules/`,
  `gato/release/set-gato-version.mjs`, `gato/egress-check/`, `scripts/gato/`, gato-cli `src/source/`, create-gato-app
  `source-*.ts`, workflows `gatojs.yml` and `gatojs-mutation.yml` (decision 17).
- Compatibility stubs `kit/kit.json`, `kit/modules/*.json`, error-only `.wa/bin/wa.mjs`, the `old-clis-stop` and
  `migrate-0-59` CI jobs and the `.wa/` migration code stay until 1.0 (decision 18).
  On 2026-12-04 the two CI jobs were replaced by `update-from-previous-release` (see `docs/plans/2026-12-04-ci-update-from-previous-release.md`).
- `gatoFormat` 13 (the next free number: `kit/kit.json` and `.wa/kit.json` say 12 at `28c7921`). ADR-80.
- Historical documents stay as written: `docs/plans/`, `docs/adrs/`, `docs/specs/`, `docs/lessons/`, `docs/notes/`,
  `docs/lessons.md` (decisions 5, 16). This plan is historical too once merged.
- Versions (spec 13.2): GatoJS 0.60.0 (semantic-release), `core` 0.50.0, `gato-cli` 0.21.0, `create-gato-app` 0.4.0
  pinning `gato-cli` 0.21.0 exactly. Modules other than `core` keep their versions.

## Differences from the spec found on `main` (2026-12-01, `28c7921`)

Checked against the worktree; the spec was written at `df9cf82`. Versions, `kitFormat`, and the cited line numbers in
`kit-state.ts`, `regions.ts`, `hash.ts`, `targets.ts`, `cli.ts`, `update.ts` and `kit-format.ts` still match.

1. **CI does not run on pull requests into `feat/gato-rename`.** Every workflow (`ci.yml`, `kit.yml`, `packages.yml`,
   `e2e.yml`, `egress-check.yml`) has `pull_request: branches: [main]`, and the ruleset "Protect main" applies only to
   the default branch. Task pull requests into the integration branch therefore get no CI. The plan adds a setup step
   (below): a draft pull request `feat/gato-rename` → `main`, opened once, so every merge into the integration branch
   runs the full CI on the draft. Each task also runs its gates locally before its merge.
2. **Shipped tests detect "am I in the GatoJS repository" through `kit/`, and the stubs keep `kit/` present.**
   `src/features/jobs/__tests__/manifest.test.ts` (`existsSync("kit/modules/jobs.json")`, then parses it),
   `src/__tests__/architecture/gato-nav-items-have-ids.test.ts` (`kit/modules`),
   `src/shared/lib/modules/__tests__/generated-registries-apply-config.test.ts` (`kit/modules`),
   `src/__tests__/architecture/seed-files-are-declared.test.ts` (`runIf(kit/kit.json)`, reads `seedFiles`). After the
   rename `kit/` holds only stubs, so these guards stay true in the repository and would read stub data (no
   `seedFiles`, no `files`, no `jobs`/`navItems`). They must switch to `gato/gato.json` / `gato/modules/` in the same
   task that moves the directory (T3b). The spec inventory (3.2) does not list them.
3. **More living files than the spec inventory lists:** `scripts/lib/architecture/cited-paths.ts` (`"kit/"` in its
   skip lists, lines 20 and 24) and its test `src/__tests__/architecture/cited-paths-exist.test.ts`;
   `scripts/lib/architecture/telemetry.ts:30` (`kit/modules/core.json`) and
   `src/__tests__/architecture/third-party-telemetry-stays-off.test.ts`; `scripts/kit/run-manifest-sync.ts`;
   `eslint.config.mjs:10` (`kit/**`, besides `.wa/**` at line 15); `packages/gato-cli/src/commands/create.ts:294`
   (`assertKitDir` checks `kit/kit.json` exists); `update.ts:405` (`bundleKitVersion` checks `kit/kit.json`);
   `packages/create-gato-app/src/kit-download.ts:44` (names the download directory `kit`, local only).
4. **`packages/gato-cli/mutation-gate.json` is keyed by path.** `critical` lists `src/kit/`; `allowed` has entries for
   `src/kit/files.ts` (3) and `src/commands/kit-sync.ts` (1). Moving the files (T5b) makes those entries stale, and a
   stale entry stops the gate. A human approves the moved entries (AGENTS.md: agents only propose them).
5. **The second bundle output cannot live in `.gato/` before `.gitignore` changes.** Spec T2 has `bundle.mjs` write
   `.gato/bin/gato.mjs` next to `.wa/bin/wa.mjs` "until T3", but `.gitignore:12` ignores the whole `.gato/`, so that
   output could not be committed and the CI check `git diff --exit-code -- <bundle>` would not see it. This plan moves
   the bundle output in T3a together with the `.gitignore` allowlist; T2 keeps the single `.wa/bin/wa.mjs` output.
6. **ADR-78 is on `main` now** (`d0b9bc1`); the spec says it is not. ADR-73 to 77 and 79 are still only reserved.
   ADR-80 stays free.
7. `origin/feat/gato-auth-plugins-array` is now 188 commits behind `main` (spec: 180). Nothing else changes in 10.2.
8. Required status checks on `main` (ruleset "Protect main"): `Generate + verify`, `Integration tests (Postgres)`,
   `CLI (verify + bundle)`, `Scan for committed secrets`. They are **job names**, so renaming `kit.yml` to `gatojs.yml`
   keeps them as long as the job `name:` values do not change. T3b keeps them.
9. The spec's T3 is too large for one implementer and mixes mechanical moves with design work (stubs, release,
   hook behaviour). This plan splits it into T3a (project layout), T3b (repository directories), T3c (hook `ask`),
   T3d (release and stub bundle). T2 is split into T2a (source side) and T2b (project side); T5 into T5a (CLI
   behaviour), T5b (CLI identifiers and files), T5c (`create-gato-app`); T7 into T7a (legacy-name check) and T7b (CI
   jobs).

## Repository lessons that bind every task

Each task's **Gates** refer to these by letter.

- **(A) Shipped tests.** A test under `src/**`, `scripts/lib/**`, `.claude/hooks/**`, `e2e/**` or any other path
  outside `gatoOnly` (today `kitOnly`) ships into every generated project and runs there in `npm run verify` (the CI
  `assemble` matrix of `kit.yml`/`gatojs.yml`) and in the Docker build typecheck. It must not statically import from
  `e2e/`, must not read repository-only files (`gato/**`, `kit/**`, `scripts/gato/**`, `packages/gato-cli/**`,
  `docs/**`, `.gato/state.json` of the repository) without a `describe.runIf(existsSync(<repo>/gato/gato.json))`
  guard, and must not assume every module is installed (`it.skipIf(!hasModule(...))`). After T3b the repository guard
  is `gato/gato.json`, never `kit/kit.json` (the stub exists in the repository too).
- **(B) Typecheck the tests.** `test-writer` runs `npm run typecheck` (root) or `npm run typecheck --prefix
  packages/<pkg>` on the test files it writes, not only ESLint and Vitest (`docs/lessons/vitest-runs-what-tsc-rejects.md`).
- **(C) Clean diff after sync and generate.** CI runs `<cli> kit sync && <cli> generate && git diff --exit-code`
  (renamed `state sync` from T2a/T5a on). Every task that touches a manifest, a region file, a generated file, the
  CLI or its bundle runs that line locally and commits the result; after a commit that lint-staged reformatted, it
  rebuilds the bundle and commits any diff (`docs/lessons/build-the-cli-bundle-after-lint-staged-formats-the-source.md`).
- **(D) Stryker checker.** The Stryker TypeScript checker gives false `CompileError` results in this repository (and
  cannot check `.mjs`). When a mutation run reports `CompileError` mutants or stops on an `.mjs` file, the reviewer
  re-runs with `--checkers ""` (and `--concurrency 2` on a busy machine,
  `docs/lessons/scope-stryker-dry-runs-for-cli-tasks-under-load.md`) and reports from that run. The `.claude/hooks/*.mjs`
  tests run under `node --test`, which Stryker does not drive: the reviewer applies the listed hook mutations by hand in
  a throwaway worktree and runs `npm run test:hooks`.
- **(E) Release tags.** Publishing tags (`gato-cli@x`, `create-gato-app@x`) go on the pull request's **merge
  commit**, never on the `chore(release): <v> [skip ci]` commit: a tag on a `[skip ci]` commit starts no workflow
  (`docs/lessons/a-release-tag-starts-no-workflow.md`). T8 only.
- **(F) New file ownership.** A new file under `src/__tests__/` outside an owned glob, or a new package directory,
  needs a manifest entry; only `packages/gato-cli/src/kit/__tests__/ownership.test.ts` notices
  (`docs/lessons/a-new-file-needs-an-owner-only-the-cli-gate-checks.md`). CLI tasks therefore also run
  `npm run verify --prefix packages/gato-cli`.

## Model assignment

Rule of thumb (owner, 2026-12-01): **Sonnet** for a ready plan with literal Behaviours and a contained, mechanical or
well-specified change (renames, `git mv`, text and doc updates, CLI flag aliases, test-name or fixture updates, version
bumps). **Opus** for design judgement and environment-heavy work (the migration logic and its edge cases, the
compatibility stubs and the old-CLI CI jobs, anything that reasons about how published old CLIs behave,
CI/workflow/Docker changes, security-adjacent hooks, plan-vs-test conflicts) and for the orchestration and review of
every task. Each task below has a **Model:** line per role; the orchestrator (the main session running `gato-task`) is
Opus throughout and resolves any test the implementer reports as wrong.

## Setup (orchestrator, before T1)

1. This plan is committed on `feat/gato-rename` (based on `28c7921`).
2. Open a **draft** pull request `feat/gato-rename` → `main`, title `feat!: rename wa and kit names to gato`. It stays a
   draft until T8. Every merge of a task into `feat/gato-rename` runs the full CI there (difference 1). A task merges
   into the integration branch only after its local gates pass; if the draft's CI goes red after a merge, the next
   task waits until a fix task (same flow) makes it green.
3. Task branches: `git switch -c <branch> origin/feat/gato-rename`; task pull requests target `feat/gato-rename`.
   Merge with a merge commit (no squash), so the integration branch keeps the separate `git mv` commits of T3a, T3b
   and T5b and `git log --follow` keeps history.
4. Keep `feat/gato-rename` current with `main`: merge `origin/main` into it before each task starts (not a rebase:
   task branches are based on it). If `main` gained a `kit/modules/*.json` change, a region or a `kitFormat` bump in the
   meantime, the next task carries the rename of that change.

---

## T1: migration steps and the two-path source reader as pure functions

**Branch:** `feat/gato-rename-migrate-core` · **Depends on:** Setup · **Versions:** none yet (`gato-cli` is bumped once,
in T2a).

**Model:** test-writer Opus (edge cases of M1 to M5 and the 8.4 table, property tests); implementer Opus (migration
logic); test-reviewer Opus.

**Files** (all new, not wired into any command):
- `packages/gato-cli/src/source/config.ts`: `readSourceConfig(dir)`, `readSourceManifests(dir)` (spec 7.3), returning
  one `SourceConfig` type with `gatoFormat` and `gatoOnly` whatever the layout; `legacyKitConfigSchema` is today's
  `kitConfigSchema` copied verbatim.
- `packages/gato-cli/src/migrate/state.ts` (M1: `migrateLegacyState(raw, path)`), `regions.ts` (M2:
  `migrateRegionMarkers(content)`), `scripts.ts` (M3: `migratePackageScripts(pkg)`), `cli-dependency.ts` (M4:
  `migrateCliDependency(pkg, runningVersion)`), `gitignore.ts` (M5: `migrateGitignore(content)`), `resolve-state.ts`
  (the 8.4 table as `resolveStateFiles({ legacy, current })` over `{ present, tracked, content }` inputs, no I/O),
  `leftovers.ts` (M8 scanner: `findLegacyMentions(files: { path, content }[])`), `index.ts`.
- Tests next to them in `__tests__/`.

**Behaviours** (input → expected, literals):
- Source reader: a checkout with only `gato/gato.json` (`gatoFormat: 13`) → `{ gatoFormat: 13, gatoOnly: [...] }`
  from that file; only `kit/kit.json` with `kitFormat: 12`, `kitOnly: ["kit/**"]` → `gatoFormat: 12`,
  `gatoOnly: ["kit/**"]`; legacy without `kitFormat` → `gatoFormat: 1`; both present, stub `version: "0.0.1"`, real
  `version: "0.60.0"` → `version: "0.60.0"`; neither → `No gato/gato.json in <dir>; this is not a GatoJS checkout`;
  only `kit/kit.json` with `kitFormat: 13` → `kit/kit.json in <dir> is a compatibility stub (format 13); this checkout
  has no gato/gato.json`. Manifests come from `gato/modules/` when `gato/gato.json` exists (a stub
  `kit/modules/x.json` with another description is ignored), else from `kit/modules/`; a file name that differs from
  `name` → `gato/modules/x.json: name "y" does not match the file name` (or the `kit/modules/` path for a legacy tag).
- M1: `{ "kitVersion": "0.59.0", "kitRepo": "https://github.com/webamigos/wa-kit.git", "kitFormat": 12, ... }` →
  `gatoVersion: "0.59.0"`, `gatoRepo: "https://github.com/webamigos/gatojs.git"`, `gatoFormat: 12`, other keys
  unchanged; `kitRepo: "https://example.com/fork.git"` → kept; `kitFormat: 13` at the legacy path → error
  `.wa/kit.json has format 13; only formats 1 to 12 use the .wa/ layout`; malformed JSON → an error whose message
  starts with `.wa/kit.json:`.
- M2: `# wa:modules:start` → `# gato:modules:start`; `// wa:relations:end` → `// gato:relations:end`; an indented
  YAML `      # wa:ci-integration:start` keeps its indentation; all five names (`relations`, `modules`, `services`,
  `ci-integration`, `workspaces`); `# wa:other:start` unchanged; the prose line `see wa:modules in the docs` without
  `:start`/`:end` unchanged; CRLF line endings kept. Property (`test.prop`): `m2(m2(x)) === m2(x)`, and every changed
  line contained a legacy token.
- M3: `{ "wa": "node .wa/bin/wa.mjs", "postinstall": "node .wa/bin/wa.mjs skills link && prisma generate", "verify":
  "... && npm run wa -- doctor --files" }` → `{ "gato": "node .gato/bin/gato.mjs", "postinstall": "node
  .gato/bin/gato.mjs skills link && prisma generate", "verify": "... && npm run gato -- doctor --files" }`;
  `"db": "npm run wa -- generate && prisma migrate dev"` → `"db": "npm run gato -- generate && prisma migrate dev"`;
  `"x": "npm run --silent wa -- doctor --files"` → `"x": "npm run --silent gato -- doctor --files"`; `"swap": "swap
  wa"` unchanged; an existing `"gato": "echo hi"` with a `wa` script → error `package.json already has a "gato"
  script; rename it and run update again`; a second pass changes nothing.
- M4: `devDependencies["gato-cli"]: "^0.20.0"`, running `0.21.0` → `"^0.21.0"`, `changed: true`; `"^0.21.0"` →
  unchanged, `changed: false`; no entry → no entry added.
- M5: a `.gitignore` with `node_modules\n.gato/\n.env` → `node_modules\n/.gato/*\n!/.gato/state.json\n!/.gato/bin/\n
  /.gato/bin/*\n!/.gato/bin/gato.mjs\n.env`; the same for `.gato`, `/.gato/`, `/.gato`; no such line → unchanged;
  second pass unchanged.
- 8.4 resolver: one case per table row with the literal result (`"migrate"`, `"use-current"`, `"drop-legacy"`,
  `"backup-current-then-migrate"`, `"drop-legacy"`, the error `Both .wa/kit.json and .gato/state.json exist and differ;
  keep the right one, commit, and run update again`, and `No .gato/state.json in <dir>; this is not a GatoJS project`).
- M8: files with `.wa/`, `npm run wa`, `# wa:modules:start` → their paths, sorted; a file mentioning `swap` or
  `gato:modules` → not listed.

**Mutations to kill:** the reader preferring `kit/kit.json` when both exist; the legacy key mapping dropped
(`kitOnly` not becoming `gatoOnly`); the format-13 legacy refusal removed; M2 rewriting an unknown region name or a
token outside a marker; M3 replacing `wa` inside another word; M3 overwriting an existing `gato` script; M4 adding an
absent entry; M5 dropping or reordering neighbouring lines; the resolver preferring the untracked file; idempotence
broken by a second pass.

**Gates:** (B) on every new test file; `npm run verify --prefix packages/gato-cli` (F); `npm run test:mutation:task
--prefix packages/gato-cli -- src/source/config.ts,src/migrate/*.ts` and `npm run test:mutation:gate --prefix
packages/gato-cli` (D; `src/migrate/` and `src/source/` are added to `critical` in `mutation-gate.json` by a human, as
a proposal in the pull request). No root files change, so (A) and (C) do not apply.

---

## T2a: the CLI reads both source layouts; `gato state sync` writes the stubs

**Branch:** `feat/gato-rename-source-layouts` · **Depends on:** T1 · **Versions:** `gato-cli` 0.20.0 → 0.21.0 (the only
bump in this release).

**Model:** test-writer Opus (the stubs are read by published old CLIs); implementer Opus; test-reviewer Opus.

**Files:**
- `packages/gato-cli/src/commands/{create,add,list,update,eject,kit-sync}.ts`, `src/update/snapshot.ts`,
  `src/kit/source.ts`: use `readSourceConfig`/`readSourceManifests` from T1 instead of `readKitConfig`/
  `readKitManifests`; `assertKitDir` (`create.ts:294`) and `bundleKitVersion` (`update.ts:405`) accept either
  `gato/gato.json` or `kit/kit.json`; `cloneKitVersion` (`source.ts:50-65`) checks the version through the reader.
- `src/kit/kit-format.ts`: transitional supported formats 1 to 13 (T4 narrows them).
- `src/cli.ts`, `src/bin.ts`: the command `state sync`, with `kit sync` kept as a synonym until T5a; usage lists
  `state sync`.
- `src/commands/state-sync.ts` (new; `kit-sync.ts` delegates to it until T5b deletes it): from a `kit/` checkout it
  writes the project state exactly as today; from a `gato/` checkout it also writes the stubs of spec 9.2:
  `kit/kit.json` (keys in the order `version, repo, kitFormat, kitOnly, placeholders, placeholderFiles,
  generatedFiles, managedFiles`; `kitFormat` = `gatoFormat`, `kitOnly: ["**"]`, `placeholderFiles`, `generatedFiles`,
  `managedFiles` = `[]`, `placeholders` copied) and `kit/modules/<name>.json` with `name, version, description,
  requires` per real manifest, adding and removing files.
- Fixtures: `src/__tests__/fixtures/gato-source/` (a minimal `gato/` layout source) next to the existing `kit/`
  fixture.

**Behaviours:**
- `create` from the `kit/` fixture → the same project as before this task (existing `create.test.ts` stays green
  unchanged); from the `gato-source/` fixture → a project, and no `kit/`, `gato/` or `.wa/bin/wa.mjs` stub file in it.
- `create --source` of a directory with neither file → `<dir> is not a GatoJS checkout (no gato/gato.json)`.
- `state sync` on the `gato-source/` fixture (version `2.0.0`, `gatoFormat` 13, modules `core`, `audit-logs`) →
  `kit/kit.json` equals the literal JSON of spec 9.2 with `"version": "2.0.0"`, `"kitFormat": 13`; `kit/modules/` has
  exactly `core.json` and `audit-logs.json`, each with exactly the four keys; a stale `kit/modules/legal.json` is
  removed; a second run reports `changed: false` and leaves every file byte-identical.
- `state sync` on the `kit/` fixture → writes no stub and leaves `kit/modules/*.json` (the real manifests) untouched.
- A target source of format 13 passes `assertSupportedKitFormat`; 14 → `This project uses kit format 14; …` (message
  renamed in T5a).

**Mutations to kill:** the stub `kitOnly` not `["**"]`; the stub `kitFormat` not copied from `gatoFormat`; a stale stub
manifest kept; stubs written from a `kit/` checkout (would overwrite the real manifests); the stub with extra keys; the
reader falling back to `kit/` when `gato/gato.json` exists.

**Gates:** (B); (F) `npm run verify --prefix packages/gato-cli`; (C) rebuild the bundle (`npm run build --prefix
packages/gato-cli`), then `npm run wa -- kit sync && npm run wa -- generate && git diff --exit-code` in the repository
(the repository is still in the `kit/` layout, so nothing but the bundle changes); root `npm run verify`; mutation run
on the changed CLI files with (D).

---

## T2b: the CLI reads and writes both project layouts

**Branch:** `feat/gato-rename-project-layouts` · **Depends on:** T2a · **Versions:** none (0.21.0 from T2a).

**Model:** test-writer Opus (layout detection and same-prefix region pairing decide whether old-base merges work);
implementer Opus; test-reviewer Opus.

**Files:**
- `src/manifest/kit-state.ts`: `readKitState` reads `.gato/state.json` (keys `gatoVersion`, `gatoRepo`, `gatoFormat`)
  or, when absent, `.wa/kit.json` (through T1's `migrateLegacyState` mapping, in memory); `writeKitState` writes back to
  the layout it read. One function `projectLayout(dir): "gato" | "wa"` decides; for `create` (no project yet) the
  layout is `gato` when the source's `core` manifest `files` contains `.gato/bin/gato.mjs`, else `wa`.
- `src/generate/regions.ts`, `targets.ts`: render with the prefix the file already has; a file with both `wa:` and
  `gato:` markers for one region stops.
- `src/assemble/hash.ts`: `stripRegions` recognises `gato:` and `wa:` and pairs a start only with an end of the same
  prefix (spec 7.5).
- `src/cli.ts` `commandPrefix`, `src/generate/registry.ts:22`, `extension-points.ts:352`: the bundle prefix and the
  generated header follow the project layout (`npm run wa --` for `wa`, `npm run gato --` for `gato`), so the
  repository's generated files do not change in this task.
- `kit-sync.ts`/`state-sync.ts`: the checkout's own state is written where `projectLayout` finds it.

**Behaviours:**
- `generate` on the `wa:` fixture (`src/generate/__tests__/fixtures/minimal/`) → output byte-identical to today, header
  `Run: npm run wa -- generate`; on a copy with `.gato/state.json` and `gato:` markers → `gato:` regions filled, header
  `Run: npm run gato -- generate`.
- A file with `# wa:modules:start`, `# gato:modules:end` → `region modules in <file> mixes wa: and gato: markers`.
- `stripRegions("a\n# wa:modules:start\nX\n# wa:modules:end\nb")` → `"a\n# wa:modules:start\n# wa:modules:end\nb"`;
  the same with `gato:`; `# wa:modules:start` … `# gato:modules:end` → returned unchanged (no pairing).
- With both `.gato/state.json` and `.wa/kit.json` present, `readKitState` reads `.gato/state.json`.
- `create` from a source whose `core.json` lists `.gato/bin/gato.mjs` → project has `.gato/state.json` with
  `gatoVersion` first and no `.wa/kit.json`; otherwise `.wa/kit.json` as today.

**Mutations to kill:** pairing a `wa:` start with a `gato:` end; preferring `.wa/kit.json` when both exist; the header
prefix ignoring the layout; `writeKitState` writing the other layout than it read; `create` choosing the layout from
anything but the source's core manifest.

**Gates:** (B); (F); (C) rebuild the bundle, `npm run wa -- kit sync && npm run wa -- generate && git diff
--exit-code` (expect only the bundle diff); root `npm run verify`; mutation run on `regions.ts`, `targets.ts`,
`hash.ts`, `kit-state.ts`, `registry.ts` with (D).

---

## T3a: the project layout switches (`.wa/` → `.gato/`, markers, scripts)

**Branch:** `feat/gato-rename-project-tree` · **Depends on:** T2b · **Versions:** `core` 0.49.0 → 0.50.0 (the only
bump in this release).

**Model:** test-writer Sonnet (path and literal updates in existing tests plus the `.gitignore` test, whose literals are
in spec 6.2); implementer Sonnet (`git mv`, text edits, regenerate); test-reviewer Opus (checks the assembled project and
the shipped-test rules).

**How to keep it reviewable** (one pull request, separate commits in this order, never squashed):
1. `refactor!: move the state file and bundle to .gato` — `git mv .wa/kit.json .gato/state.json` only (and `git rm
   .wa/bin/wa.mjs`, the new bundle comes in commit 4). No content change, so the diff is a pure rename.
2. `refactor!: rename wa region markers to gato` — the ten region files of spec 3.2 (`prisma/schema/auth.prisma`,
   `prisma/schema/organizations.prisma`, `.env.example`, `.env.selfhost.example`, `docker-compose.yml`,
   `docker-compose.selfhost.yml`, `.github/workflows/ci.yml`, `.github/workflows/mutation.yml`, `Dockerfile`), the
   token only (`sed`, reviewed with `git diff --word-diff`).
3. `refactor!: point scripts, hooks and configs at .gato` — `.gato/state.json` keys, `package.json` (`gato`,
   `postinstall`, `verify`), `.gitignore` (the five lines of 6.1 replacing line 12), `.prettierignore` (drop `.wa/bin`,
   `.wa/kit.json`), `eslint.config.mjs` (drop `.wa/**`), `.claude/settings.json` (allow list, `SessionStart`),
   `.claude/hooks/protect-gato-files.mjs` (`STATE_FILE` → `.gato/state.json`, the two messages with `npm run gato --`;
   behaviour unchanged, `ask` is T3c) and its test, `kit/modules/core.json` `files` (`.gato/bin/gato.mjs` instead of
   `.wa/bin/wa.mjs`, version 0.50.0), `kit/kit.json` `kitOnly` (`.gato/state.json` instead of `.gato/**` and
   `.wa/kit.json`), `scripts/lib/architecture/{module-entry-points,selfhost,extension-points,workspaces}.ts`,
   `scripts/kit/sync-manifest-deps.ts`, `kit/release/release.config.mjs` (bundle path and asset), `.github/workflows/
   kit.yml` (bundle check `git diff --exit-code -- .gato/bin/gato.mjs`, `node .gato/bin/gato.mjs create`,
   `test -f …/.gato/state.json`, the invoices fixture writes `.gato/state.json`, `npm run gato --`),
   `kit/egress-check/src/run.mts:257` (reads `.gato/state.json`), `packages/create-gato-app/src/wizard.ts:280` (reads
   `.gato/state.json` → `gatoVersion`, falls back to `.wa/kit.json` → `kitVersion` for a 0.59 checkout until T5c) and
   `scripts/smoke-pack.sh:104`, `packages/gato-cli/bundle.mjs` (outputs `../../.gato/bin/gato.mjs` and `dist/gato.mjs`).
4. `build: regenerate after the .gato move` — `npm run build --prefix packages/gato-cli`, `npm run gato -- kit sync`,
   `npm run gato -- generate` (generated headers become `npm run gato -- generate`), `EXTENSION_POINTS.md`.
5. Tests (written first by `test-writer`, committed before 1 to 4 as the red commit): every `src/__tests__/` and
   `scripts/**/__tests__/` case of spec 3.2 that names `.wa/` or `wa:`; the new
   `src/__tests__/architecture/gato-directory-is-tracked-except-local-files.test.ts`.

**Behaviours:**
- The new `.gitignore` test: in a temporary directory, `git init`, copy the project's `.gitignore`, run
  `git check-ignore --no-index -q <path>` → `.gato/phase`, `.gato/tmp/x`, `.gato/bin/other.js` ignored (exit 0);
  `.gato/state.json`, `.gato/bin/gato.mjs` not ignored (exit 1). It runs in its own temp repository so it does not
  depend on the project having git (A).
- `node .gato/bin/gato.mjs create <tmp> --kit . --yes --no-install --no-git` → `<tmp>/.gato/state.json` and
  `<tmp>/.gato/bin/gato.mjs` exist; `<tmp>/.wa`, `<tmp>/kit` do not; `<tmp>/package.json` script `gato` is
  `node .gato/bin/gato.mjs`; `grep -r "wa:modules" <tmp>/.env.example` finds nothing.
- `protect-gato-files` blocks an `Edit` of `.gato/bin/gato.mjs` and of `src/modules.generated.ts` with messages naming
  `npm run gato --`; with `.gato/state.json` removed it allows edits (today's fail-open, unchanged here).
- With `.gato/phase` = `implement` present in the implementer's worktree, `git status --porcelain` does not list it
  after the `.gitignore` change.
- `npm run gato -- doctor --files` → `GatoJS files: no changes`.

**Mutations to kill:** `.gato/**` left in `kitOnly` (drops the bundle from projects); `!/.gato/bin/` missing (bundle
ignored); `/.gato/bin/*` missing (`.gato/bin/other.js` tracked); the hook still reading `.wa/kit.json`; `postinstall`
pointing at the old bundle; a region file left with `wa:`.

**Gates:** (A) for every touched `src/**` and `scripts/lib/**` test and for the new `.gitignore` test (no `e2e/`
import, no repository-only read, no module assumption); (B); (C) `npm run gato -- kit sync && npm run gato --
generate && git diff --exit-code`; root `npm run verify`; `npm run test:hooks`; `npm run verify --prefix
packages/gato-cli` (F, ownership of the bundle path); `bash packages/create-gato-app/scripts/smoke-pack.sh .` (from the repository root);
a created project checked with its own install (`docs/lessons/check-a-created-project-with-its-own-install.md`):
`create`, `npm ci`, `npm run verify` in it. Mutation run on the changed `scripts/lib/architecture/*.ts` with (D); hook
mutations by hand (D).

---

## T3b: the repository directories switch (`kit/` → `gato/`)

**Branch:** `feat/gato-rename-repo-tree` · **Depends on:** T3a · **Versions:** `gatoFormat` 12 → 13 (in
`gato/gato.json`; the stub `kit/kit.json` follows through `state sync`).

**Model:** test-writer Sonnet (path updates and the switched repository guards; literals given below); implementer
Sonnet for commits 1 to 3; implementer Opus for commit 4 (workflows, `.dockerignore`, `tsconfig.json`, `vitest.config.ts`:
CI and Docker); test-reviewer Opus.

**How to keep it reviewable** (separate commits, never squashed):
1. `refactor!: move kit to gato` — only `git mv kit gato`, `git mv gato/kit.json gato/gato.json`,
   `git mv gato/release/set-kit-version.mjs gato/release/set-gato-version.mjs`, `git mv scripts/kit scripts/gato`,
   `git mv .github/workflows/kit.yml .github/workflows/gatojs.yml`, `git mv .github/workflows/kit-mutation.yml
   .github/workflows/gatojs-mutation.yml`. Zero content change.
2. `refactor!: rename kitFormat and kitOnly in gato.json` — `gato/gato.json` keys `gatoFormat: 13`, `gatoOnly`
   (`gato/**`, `scripts/gato/**`, `kit/**`, `.wa/**`, `.gato/state.json`, the renamed workflows, the rest unchanged).
3. `refactor: point paths at gato/` — `scripts/lib/architecture/{cited-paths,telemetry}.ts`, `scripts/gato/*.ts`,
   `gato/release/release.config.mjs` (`node gato/release/set-gato-version.mjs …`), the shipped repository guards of
   difference 2 (`gato/gato.json`, `gato/modules/`), `packages/create-gato-app/scripts/smoke-pack.sh` (repository-only
   paths `gato kit .wa packages/gato-cli packages/create-gato-app`), every test of spec 3.5.
4. `ci: rename the GatoJS workflows and their paths` — `gatojs.yml` (`npm ci --prefix gato/release`,
   `scripts/gato/sync-manifest-deps.ts`), `gatojs-mutation.yml` (concurrency `gatojs-mutation-…`, artifact
   `gatojs-mutation-report`), `release.yml` (`require('./gato/gato.json').version` at lines 48 and 64, `gato/release`),
   `egress-check.yml` (`gato/egress-check/**`), `.dockerignore` (add `gato`, keep `kit`), `tsconfig.json:39` and
   `vitest.config.ts:43` (exclude `gato/**` and keep `kit/**`), `eslint.config.mjs` (ignore `gato/**`, keep `kit/**`).
   Job `name:` values unchanged (difference 8).
5. `build: sync state and stubs` — `npm run gato -- state sync` (writes `.gato/state.json` with `gatoFormat` 13 and
   creates the stubs `kit/kit.json`, `kit/modules/*.json` through T2a), `npm run gato -- generate`.

**Behaviours:**
- `gato/gato.json` has `"gatoFormat": 13`, `gatoOnly` contains `"kit/**"`, `".wa/**"`, `"gato/**"`,
  `"scripts/gato/**"`, `".gato/state.json"`, `".github/workflows/gatojs.yml"`, `".github/workflows/gatojs-mutation.yml"`
  and does **not** contain `".gato/**"` (`packages/gato-cli/src/kit/__tests__/kit-config.test.ts:46` changes to this).
- `kit/kit.json` equals the 9.2 literal with `"version": "0.59.0"`, `"kitFormat": 13`.
- `create` from the checkout → no `gato/`, `kit/`, `.wa/`, `scripts/gato/` in the project.
- In the repository, `jobs/__tests__/manifest.test.ts`, `gato-nav-items-have-ids`, `generated-registries-apply-config`
  and `seed-files-are-declared` run (guard true via `gato/`) and read the real manifests; in a created project they
  skip.
- `cited-paths` skips `gato/`, `kit/` and `docs/`.

**Mutations to kill:** `kit/**` or `.wa/**` missing from `gatoOnly`; `.gato/**` back in `gatoOnly`; a shipped guard
still on `kit/` (reads a stub); `tsconfig.json` not excluding `gato/**` (Docker typecheck reaches
`gato/egress-check`).

**Gates:** (A) for the four switched guards and every touched shipped test, verified in a created project with all
modules and with none (`--modules ""`), with its own `npm ci` and `npm run verify`; (B); (C) `npm run gato -- state
sync && npm run gato -- generate && git diff --exit-code`; root `npm run verify`; `npm run verify --prefix
packages/gato-cli` (F); `npm test --prefix gato/release`; `bash packages/create-gato-app/scripts/smoke-pack.sh .` (from the repository root);
`docker build .` (the image typecheck) locally or on the draft pull request; after merge, the draft pull request shows
the four required checks by their unchanged names.

---

## T3c: `protect-gato-files` asks before an edit of `.gato/state.json`

**Branch:** `feat/gato-rename-state-hook` · **Depends on:** T3a · **Versions:** none (in `core` 0.50.0).

**Model:** test-writer Opus (security-adjacent hook); implementer Opus; test-reviewer Opus.

**Files:** `.claude/hooks/protect-gato-files.mjs`, `.claude/hooks/protect-gato-files.test.mjs`.

**Behaviours:**
- `Edit` or `Write` of `.gato/state.json` → `permissionDecision: "ask"` with exactly `.gato/state.json is written by
  the CLI (gato add, remove, update, eject, generate). Edit it by hand only for projectModules or ejected reasons.`
- `Edit` of `.gato/bin/gato.mjs` → `block` (Gato file); `Edit` of `.gato/phase` → no decision (allowed).
- `Edit` of `.wa/kit.json` in a migrated project → no decision (the path is no longer special).

**Mutations to kill:** `ask` turned into `allow` or `block`; the state path matched by substring (`x.gato/state.json`);
the phase file guarded.

**Gates:** (A) the hook and its test ship (`.claude/hooks/**` in `core.json`): no repository-only reads; `npm run
test:hooks`; hook mutations by hand (D); root `npm run verify`. Runs in parallel with T3b (different files).

---

## T3d: release script, error-only `.wa/bin/wa.mjs`, compat-stub test

**Branch:** `feat/gato-rename-compat-stubs` · **Depends on:** T3b · **Versions:** none.

**Model:** test-writer Opus (the contract with published old CLIs); implementer Opus; test-reviewer Opus.

**Files:**
- `gato/release/set-gato-version.mjs` (`setGatoVersion`): writes the top-level `version` of `gato/gato.json` **and**
  `kit/kit.json` (text-preserving, as today's `setKitVersion`); its test in `gato/release/__tests__/`.
- `gato/release/release.config.mjs`: `node gato/release/set-gato-version.mjs ${nextRelease.version} && node
  .gato/bin/gato.mjs state sync`; assets `gato/gato.json`, `kit/kit.json`, `kit/modules/*.json`, `.gato/state.json`.
- `.wa/bin/wa.mjs` (new, hand-written, dependency-free, in `gatoOnly` through `.wa/**`): prints `GatoJS <v> moved to
  the .gato/ layout. Update with the new CLI: npx gato-cli@latest update <v>` with `<v>` from `../../kit/kit.json`, exits
  1. `.prettierignore` and `eslint.config.mjs` keep ignoring it if needed (it is plain ESM).
- `scripts/gato/__tests__/compat-stubs.test.ts` (in `gatoOnly`): the assertions of spec 9.3.

**Behaviours:**
- `setGatoVersion("0.60.0")` on both files → both `"version": "0.60.0"`, every other byte unchanged; a `kit/kit.json`
  without a `version` line → error naming `kit/kit.json`.
- Compat test: `kit/kit.json` keys are exactly `["version", "repo", "kitFormat", "kitOnly", "placeholders",
  "placeholderFiles", "generatedFiles", "managedFiles"]`; `kitOnly` equals `["**"]`; `version` and `kitFormat` equal
  `gato/gato.json` `version` and `gatoFormat`; the `kit/modules` name set equals the `gato/modules` name set, each stub
  equals `{ name, version, description, requires }` of the real one; `gatoOnly` contains `"kit/**"` and `".wa/**"`;
  `node .wa/bin/wa.mjs update 9.9.9 --from-kit x --kit y` exits 1 and stderr is exactly `GatoJS 0.59.0 moved to the
  .gato/ layout. Update with the new CLI: npx gato-cli@latest update 0.59.0` (the version read from the stub at test
  time is the literal of the fixture copy the test writes, not the live file).

**Mutations to kill:** the release script writing only one version; the stub bundle exiting 0; the compat test comparing
key sets with `toMatchObject` (extra keys pass).

**Gates:** (B); `npm test --prefix gato/release`; root `npm run verify`; (C) `npm run gato -- state sync && npm run
gato -- generate && git diff --exit-code`; mutation run on `set-gato-version.mjs` with `--checkers ""` (D, `.mjs`).

---

## T4: hard switch and migration wired into `update`

**Branch:** `feat/gato-rename-migration` · **Depends on:** T1, T3b, T3d (the end-to-end fixture needs a format-13 source
with stubs) · **Versions:** none.

**Model:** test-writer Opus (end-to-end fixture, rollback, 8.4 rows in real git repositories); implementer Opus;
test-reviewer Opus.

**Files:** `packages/gato-cli/src/commands/update.ts`, `src/update/{plan,snapshot}.ts`, `src/manifest/kit-state.ts`
(T2b's dual read removed: the project state is only `.gato/state.json`; legacy only in `src/migrate/`), `src/kit/
kit-format.ts` (spec 7.4: project and target 13; base 1 to 13; legacy state 1 to 12), `src/migrate/apply.ts` (new:
overlay, M6 to M8, `.bak` handling, undo line), `src/generate/regions.ts` and `cli.ts` (T2b's `wa` branch removed:
always `gato:` and `npm run gato --`); `assemble/hash.ts` keeps the legacy-aware `stripRegions`. Fixtures: tags
`v1.0.0` (format 12, `kit/` and `.wa/` layout) and `v2.0.0` (format 13, `gato/`, `.gato/`, stubs) built in a temporary
git repository by a test helper.

**Behaviours:** spec 11.2, all with literals: the end-to-end update (`.gato/state.json` keys in the order `gatoVersion,
gatoRepo, gatoFormat, project, locales, modules, projectModules, ejected`; no `.wa/`, no `kit/`; `.gato/phase` content
unchanged and ignored; region files `merged` without conflict; `generate` leaves no diff); second `update 2.0.0` →
`Project is already on GatoJS 2.0.0`; `--dry-run` prints `migrate: move .wa/kit.json to .gato/state.json` first and
writes nothing; a failure injected after the first write restores `.wa/kit.json` byte for byte and removes a
`.gato/state.json` that did not exist; every 8.4 row in a temporary repository (the untracked-leftover row moves the file
to `.gato/state.json.bak` byte for byte; an existing `.bak` stops with nothing written); the undo line names
`.gato/state.json` and `.gato/bin/gato.mjs` only when this run created them; M4 with `--no-install` prints `Run npm
install: package.json now asks for gato-cli ^<version> and package-lock.json does not yet`; M7 with `core.excludesFile`
ignoring `.gato/` stops naming that file; M8 lists a conflicted `.claude/settings.json` and leaves the exit code as the
plan decides. Any command but `update` on a `.wa/` project → `This project uses the .wa/ layout of GatoJS 0.59 or older.
Migrate it: npx gato-cli@latest update <version>`; `update` to a format-12 target → `GatoJS 1.0.0 uses the .wa/ layout;
update to <first gato version> or later`.

**Mutations to kill:** migration writing before `assertCleanTree`; rollback forgetting `.wa/kit.json`; the overlay
ignored by the planner; M7 skipped; dry run writing; the `.bak` overwritten; the undo line naming a pre-existing file;
a format-12 project accepted at `.gato/state.json`.

**Gates:** (B); (F) `npm run verify --prefix packages/gato-cli`; (C) rebuild the bundle, `npm run gato -- state sync &&
npm run gato -- generate && git diff --exit-code`; root `npm run verify`; mutation run on `src/migrate/**`,
`update.ts`, `kit-format.ts`, `kit-state.ts` with (D), `npm run test:mutation:gate --prefix packages/gato-cli`. On a
loaded machine use the scoped Vitest config of the lesson in (D); the git-heavy tests need the raised timeouts that
`5ba261a` introduced.

---

## T5a: the "kit" names in `gato-cli` behaviour (flags, variable, command, messages)

**Branch:** `feat/gato-rename-cli-flags` · **Depends on:** T4 · **Versions:** none.

**Model:** test-writer Sonnet (literal messages and flags from spec rows 9 to 15); implementer Sonnet (flag and message
renames, workflow flag edits); test-reviewer Opus (also reviews the delegation contract and the workflow lines).

**Files:** `src/args.ts` (`--source`, `--from-source`, "Specify the GatoJS version", "Only gato doctor --files …"),
`src/cli.ts` (`GATO_SOURCE` without fallback, usage, `CliDistribution = "npm" | "bundle"` replacing `CliName`),
`bundle.mjs` (`__CLI_DISTRIBUTION__`), `src/bin.ts` (`state sync` only; `kit` removed), `src/commands/*.ts` (messages
of row 15, temp prefixes `gato-…` of row 20), `src/kit/source.ts` (`DEFAULT_GATO_REPO =
"https://github.com/webamigos/gatojs.git"`, clone dir `gato`), `src/manifest/schema.ts`, `update.ts` delegation
(`node <target>/.gato/bin/gato.mjs update <v> --from-source <dir> --source <src>`), `README.md` of the package;
`.github/workflows/gatojs.yml` (`--source "$GITHUB_WORKSPACE"`, `state sync`).

**Behaviours:** `gato update 1.0.0 --kit x` → `Unknown option: --kit`; `--from-kit` → `Unknown option: --from-kit`;
`GATO_KIT_SOURCE=/x` set and `GATO_SOURCE` unset → the state's `gatoRepo` is used; `WA_KIT_SOURCE` likewise ignored;
`gato kit sync` → `Unknown command: kit`; `gato help` lists `state sync`; the delegated argv is exactly
`["<target>/.gato/bin/gato.mjs", "update", "2.0.0", "--from-source", "<target>", "--source", "<src>", "--no-install"]`
for `--no-install`; `create` with a format-14 source → `This project uses GatoJS format 14; update gato-cli (npm i -D
gato-cli@latest) or run: npx gato-cli@latest update <version>`; every message of row 15 with its literal new text; a
bundle build prints usage with `npm run gato --`, the npm build with `gato`.

**Mutations to kill:** the `WA_KIT_SOURCE`/`GATO_KIT_SOURCE` fallback kept; `--from-source` not passed by delegation;
the flags reordered in the delegated argv; the npm and bundle prefixes swapped.

**Gates:** (B); (F); (C) rebuild the bundle and `npm run gato -- state sync && npm run gato -- generate && git diff
--exit-code`; root `npm run verify`; mutation run on `args.ts`, `cli.ts`, `update.ts`, `source.ts` with (D).

---

## T5b: `gato-cli` identifiers and file names

**Branch:** `refactor/gato-rename-cli-identifiers` · **Depends on:** T5a · **Versions:** none.

**Model:** test-writer Sonnet (test file moves and import paths only; no new behaviour); implementer Sonnet (`git mv`
and identifier renames, row 27); test-reviewer Opus (mutation gate path changes).

**Files and commits:** (1) `git mv src/kit/{files,ownership}.ts src/source/`, `src/kit/kit-format.ts` →
`src/source/format.ts`, `src/kit/source.ts` → `src/source/fetch.ts`, `src/kit/kit-config.ts` removed in favour of
T1's `src/source/config.ts` (callers switched in T2a), `src/manifest/kit-state.ts` → `src/manifest/state.ts`,
`src/commands/kit-sync.ts` removed (T2a's `state-sync.ts` stays), test files moved alongside, fixtures `kit/` →
`gato-legacy-source/`; zero content change; (2) identifiers of row 27 (`KitConfig` → `SourceConfig`, `readKitState` →
`readState`, `KIT_STATE_PATH` → `STATE_PATH`, …) and imports; (3) `mutation-gate.json`: `critical` `src/kit/` →
`src/source/`, the four `allowed` entries' `file` paths moved, **proposed in the pull request for a human to approve**
(difference 4); (4) rebuild the bundle.

**Behaviours:** none new; the full CLI suite is green unchanged apart from import paths; `git log --follow
src/source/files.ts` reaches the pre-rename history.

**Mutations to kill:** n/a (no behaviour change); the reviewer runs `npm run test:mutation:gate --prefix
packages/gato-cli` to prove no allowed entry went stale.

**Gates:** (B); (F); (C) the bundle must be byte-identical apart from identifier names (no diff after a second build);
root `npm run verify`.

---

## T5c: `create-gato-app` 0.4.0

**Branch:** `feat/gato-rename-create-gato-app` · **Depends on:** T5a (the delegated `--source=` flag) ; parallel with
T5b · **Versions:** `create-gato-app` 0.3.19 → 0.4.0 (the pin to `gato-cli` 0.21.0 happens in T8).

**Model:** test-writer Sonnet (literal alias and refusal cases of spec 11.2); implementer Sonnet (flag aliases,
`git mv` of `kit-*.ts`); test-reviewer Opus (the refusal reasons about old checkouts).

**Files:** `src/args.ts` (`--source`, `--gato-version`, aliases, `SINGLE_USE_OPTIONS` across both spellings, usage
"GatoJS source:", "GatoJS modules besides the core"), `src/delegate.ts` (`--source=` to `gato create`), `src/cli.ts`
("Downloading GatoJS v…"), `src/github.ts` (messages), `git mv src/kit-{download,modules,version,engines}.ts
src/source-{download,modules,version,engines}.ts` and tests, `readSourceModules` reading `gato/modules/`, `wizard.ts`
(T3a's fallback removed), `scripts/smoke-pack.sh` (`--source`), `.github/workflows/packages.yml`, `README.md`.

**Behaviours:** `--kit x` → parsed as `source: "x"`, stderr exactly once `--kit is deprecated; use --source (removed in
create-gato-app 0.5.0)`; `--kit-version 0.60.0` → `gatoVersion: "0.60.0"` with the matching line; `--kit x --source y`
→ the existing "given twice" error naming `--source`; `--gato-version 0.59.0` → `GatoJS 0.59.0 needs create-gato-app
0.3.19: npx create-gato-app@0.3.19 <dir> --kit-version 0.59.0` and the fake `fetch` is never called; a `--source`
checkout without `gato/gato.json` → the same refusal with its version; `readSourceModules` ignores `kit/modules/`
stubs.

**Mutations to kill:** the alias warning printed twice or not at all; the version refusal after the download; the
modules read from `kit/modules/`; `--source=` not passed to `gato create`.

**Gates:** (B) `npm run typecheck --prefix packages/create-gato-app`; `npm run verify --prefix packages/create-gato-app`;
`bash packages/create-gato-app/scripts/smoke-pack.sh .` (from the repository root); `npm run test:mutation:task --prefix
packages/create-gato-app -- <files>` with (D); root `npm run verify`.

---

## T6: living documents and ADR-80

**Branch:** `docs/gato-rename` · **Depends on:** T5a, T5c (the documented flags) · **Versions:** none.

**Model:** writer Sonnet (text updates from the spec's tables); reviewer Opus (ADR-80 against spec 13.1). No tests, so
no test-writer.

**Files:** `AGENTS.md` (the region list at lines 125-129 gains `ci-integration` and `workspaces`; `npm run gato`;
"GatoJS module"), `CLAUDE.md` (`gato:*:start/end`), `README.md` (seed), `.agents/skills/{gato-code-review,gato-extend,
gato-new-module,gato-upgrade-dependency}/SKILL.md` (`kitFormat` → `gatoFormat` in `gato-extend`), `EXTENSION_POINTS.md`
through its generator text (`gatoFormat`; regenerate, (C)), `.github/PULL_REQUEST_TEMPLATE.md`,
`.github/ISSUE_TEMPLATE/bug_report.md` (`gatoVersion` in `.gato/state.json`), `SECURITY.md`, `CONTRIBUTING.md`,
`gato/README.md`, `gato/CLAUDE.md` (first line: `gato/` is this repository's directory, `.gato/` is a project's; the
stubs and why they stay; old npm `gato kit sync` writes an untracked `.wa/kit.json`), `docs/self-hosting.md`,
`docs/17-encryption-module.md`, `docs/18-legal-module.md`, `packages/gato-cli/README.md`,
`packages/create-gato-app/README.md`, `docs/adrs/80-….md` and its row in `docs/adrs/README.md`.

**Gates:** `src/__tests__/architecture/documented-commands-exist.test.ts`, `cited-paths-exist`,
`agent-skills-layout`, `agent-instructions-budget` (root `npm run verify`); (C) for `EXTENSION_POINTS.md`; T7a's check
must pass on this branch once T7a lands.

---

## T7a: legacy-name check

**Branch:** `test/gato-rename-legacy-names` · **Depends on:** T6 · **Versions:** none.

**Model:** test-writer Sonnet (the check and its allowlist are fully specified in spec 11.3); implementer Sonnet (only
fixes the hits it reports); test-reviewer Opus.

**Files:** `scripts/gato/__tests__/no-legacy-names.test.ts` and `scripts/gato/legacy-names.ts` (in `gatoOnly`, so they
do not ship), allowlist with a reason per entry as in spec 11.3.

**Behaviours:** over `git ls-files`: a planted `npm run wa -- generate` in `AGENTS.md` (fixture list) → fails naming
`AGENTS.md:<line>`; the same in `docs/plans/x.md` → passes; `docs/plansX/x.md` → fails (prefix match on path
segments, not substring); a planted `kitOnly` in `src/x.ts` → fails; `.wa/bin/wa.mjs` and `kit/kit.json` → pass;
`swap wa` → passes; `wa:other:start` → passes.

**Mutations to kill:** the allowlist matching by substring; a pattern dropped from the list; the scan reading only
committed files when a file is staged.

**Gates:** (B); root `npm run verify`; mutation run on `scripts/gato/legacy-names.ts` with (D).

---

## T7b: `old-clis-stop` and `migrate-0-59` CI jobs

**Branch:** `ci/gato-rename-old-clis` · **Depends on:** T3d, T4, T5c · **Versions:** none.

**Model:** Opus for every role (published old CLIs, CI environment, the migration end to end). The "tests" are the CI
jobs; the orchestrator runs each step locally in the scratchpad before pushing.

**Files:** `.github/workflows/gatojs.yml` (two jobs, steps exactly as spec 11.3, with `$RUNNER_TEMP` paths and
published versions `gato-cli@0.20.0`, `create-gato-app@0.3.19`, `create-gato-app@0.1.2`); helper scripts under
`scripts/gato/ci/` if a step needs more than a few lines (allowlisted by T7a).

**Behaviours:** spec 11.3 steps 1 to 4 and the `migrate-0-59` steps 1 to 4, each assertion a literal (`This project
uses kit format 13`, `Assembling the project failed`, `moved to the .gato/ layout`, `GatoJS files: no changes`,
`Project is already on GatoJS <next>`, empty `git status --porcelain`, the `git check-ignore` cases of 6.2).

**Gates:** the jobs green on the draft pull request; `actionlint` (the `workflow-lint.yml` job); each job's runtime
noted in the pull request.

---

## T8: release

**Branch:** none (orchestrator on `feat/gato-rename` and `main`) · **Depends on:** all tasks · **Versions:** GatoJS
0.60.0 (semantic-release), `create-gato-app` pins `gato-cli` `0.21.0` exactly.

**Model:** Opus (publishing order, tags, staged npm approvals).

**Steps:**
1. On `feat/gato-rename`: `packages/create-gato-app/package.json` `dependencies["gato-cli"]: "0.21.0"`; release
   note text for the docs site (spec 13.3) prepared; the commit history contains at least one `!` commit (T3a has
   `refactor!:`), so semantic-release cuts a minor.
2. Full gates on the integration branch: root `npm run verify`, `npm run test:integration`, `npm run verify --prefix
   packages/gato-cli`, `npm run verify --prefix packages/create-gato-app`, `npm run test:smoke --prefix
   packages/create-gato-app -- .`, the draft's CI green (including `old-clis-stop`, `migrate-0-59`, the `assemble`
   matrix), `gato-code-review` skill over the whole diff to `main`.
3. Mark the pull request ready; merge `feat/gato-rename` into `main` with a merge commit. `release.yml` cuts v0.60.0
   (its `chore(release): 0.60.0 [skip ci]` commit updates `gato/gato.json`, `kit/kit.json`, `.gato/state.json`); check
   that `kit/kit.json` says 0.60.0 on the tag.
4. (E) Tag `gato-cli@0.21.0` on the **merge commit** of step 3 (not on the `chore(release)` commit), push, approve the
   staged version on npm; then tag `create-gato-app@0.4.0` on the same merge commit (`publish-packages.yml` refuses it
   until `gato-cli@0.21.0` is live), push, approve.
5. Verify with published artifacts: `npx create-gato-app@0.4.0 <tmp> --yes` creates a 0.60.0 project with
   `.gato/state.json`; `npx create-gato-app@0.3.19 <tmp2> --yes` stops with `This project uses kit format 13`.
6. `webamigos/gatojs-docs` pull request (spec 13.3, 39 pages, redirects for renamed pages), merged after step 4.

---

## In-flight work

- **Jobs T9 starts after this lands on `main`** (decision 14). It then writes `# gato:workspaces:start/end` in
  `docker/worker.Dockerfile` (still absent; a region target at `targets.ts:180`), edits `gato/modules/jobs.json`, and
  runs `npm run gato -- state sync && npm run gato -- generate` in its gates; T7a's legacy-name check fails its branch if
  an old name slips in. T11 to T19 change only names in their gates. The jobs plan (historical) is not edited; the T9
  brief states these names. Existing jobs branches (`origin/feat/jobs-*`) that are not merged rebase onto the renamed
  `main`: `kit/modules/jobs.json` → `gato/modules/jobs.json`, `wa:` → `gato:`, `npm run wa` → `npm run gato`.
- **Paused MCP branches rebase later.** `origin/feat/gato-auth-plugins-array` (188 behind) takes the next free
  `gatoFormat` (14) in `gato/gato.json`, lets `state sync` update the stub, moves its state edits to
  `.gato/state.json` and its bundle to `.gato/bin/gato.mjs`, and renames the format tests it adds.
  `origin/feat/mcp-request-principal` changes only a historical plan; no change.
- **ADR-80** is this change's number. If another lane merges an ADR-80 first, the second to merge renumbers
  (`docs/adrs/README.md`). ADR-73 to 77 (jobs, MCP) and 79 (dev console) stay reserved; ADR-78 (`TARGET_ENV`) is merged.
- **Dev console** (paused): its future `wa inspect` becomes `gato inspect`; its spec stays as written.
- **Placeholders** (`WA App`, `wa-app`, `wa_app`, 112 files at `28c7921`): a follow-up after this release.

## Order and parallelism

```
Setup → T1 → T2a → T2b → T3a ─┬─ T3b → T3d ─┐
                              └─ T3c ────────┤
                                             T4 → T5a ─┬─ T5b ─────────┐
                                                       └─ T5c → T6 → T7a ─┐
                                                       (T3d, T4, T5c) → T7b ┴─ T8
```

- T1 to T3a are strictly sequential: each one changes the CLI or the tree the next one builds on.
- T3c runs in parallel with T3b and T3d (only the hook files).
- T5b and T5c run in parallel (different packages). T6 starts after T5c; T7b can run in parallel with T6 and T7a.
- Every task starts from the current tip of `feat/gato-rename` after its dependencies merged, and the draft pull
  request's CI must be green before the next task branches.

## Model summary

| Task | Test-writer | Implementer | Test-reviewer |
| --- | --- | --- | --- |
| Setup | — | Opus (orchestrator) | — |
| T1 migration functions, source reader | Opus | Opus | Opus |
| T2a source layouts, `state sync`, stubs | Opus | Opus | Opus |
| T2b project layouts, regions, hashing | Opus | Opus | Opus |
| T3a project tree switch | Sonnet | Sonnet | Opus |
| T3b repository tree switch | Sonnet | Sonnet (commits 1–3, 5), Opus (commit 4: CI, Docker, configs) | Opus |
| T3c hook `ask` | Opus | Opus | Opus |
| T3d release script, stub bundle, compat test | Opus | Opus | Opus |
| T4 hard switch and migration | Opus | Opus | Opus |
| T5a CLI flags, variable, messages | Sonnet | Sonnet | Opus |
| T5b CLI identifiers and files | Sonnet | Sonnet | Opus |
| T5c `create-gato-app` 0.4.0 | Sonnet | Sonnet | Opus |
| T6 docs and ADR-80 | — | Sonnet | Opus |
| T7a legacy-name check | Sonnet | Sonnet | Opus |
| T7b old-CLI and migration CI jobs | Opus | Opus | Opus |
| T8 release | — | Opus | — |
