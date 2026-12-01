# Renaming `wa` and project-facing `kit` names to `gato`

Date: 2026-12-01, against `main` at `df9cf82` (GatoJS `0.59.0`, `kitFormat` 12, `core` 0.49.0, `gato-cli` 0.20.0,
`create-gato-app` 0.3.19). Drafted by an agent for Patryk. **Status: draft.** The five owner decisions of 2026-12-01
are recorded as decided (section 2); every other name and mechanism is a proposal until the owner answers section 14.
No plan file yet; section 12 is the outline the plan will expand.

Owner's brief (Patryk, 2026-12-01): finish the move from the working name `wa-kit` to GatoJS. The project state file,
the bundled CLI, the npm alias and the generated region markers still say `wa`; state keys, CLI commands, flags and
messages still say `kit`. Rename them in one change, with a hard switch in the CLI and a one-time migration in
`gato update`. Historical documents stay as written; living documents are updated; a new ADR records the change.

Sources read for this spec (all on `main` at `df9cf82` unless stated):

- `CLAUDE.md`, `AGENTS.md`, `kit/CLAUDE.md`, `kit/README.md`, `docs/adrs/README.md` (index, numbering rule), ADR-28,
  ADR-47, ADR-59; `docs/specs/2026-11-29-dev-console.md` (format, section 14 for ADR numbers),
  `docs/specs/2026-11-21-gato-cli-design.md` (section 12, open question 1: "`.gato/` and `gato:*` before the first
  public release"), `docs/plans/2026-11-28-jobs-module.md` (T3, T9, the `kitFormat` rule).
- `packages/gato-cli/`: `bundle.mjs`, `package.json`, `src/{bin,cli,args}.ts`, `src/manifest/{kit-state,schema}.ts`,
  `src/kit/{kit-config,kit-format,source,files}.ts`, `src/commands/{create,update,kit-sync,eject,doctor,add}.ts`,
  `src/generate/{regions,targets,index,registry,extension-points}.ts`, `src/assemble/{hash,package-json}.ts`,
  `src/update/{plan,merge,snapshot}.ts`, `src/process/runner.ts`, `README.md`.
- `packages/create-gato-app/`: `package.json`, `src/{args,cli,delegate,gato-bin,wizard,github,kit-download}.ts`,
  `scripts/smoke-pack.sh`, `README.md`.
- `.wa/kit.json`, `kit/kit.json`, `kit/modules/core.json`, `kit/release/{release.config.mjs,set-kit-version.mjs}`,
  `kit/egress-check/src/run.mts`, `scripts/kit/sync-manifest-deps.ts`, `scripts/lib/architecture/*.ts`,
  `package.json`, `.gitignore`, `.dockerignore`, `.prettierignore`, `eslint.config.mjs`, `Dockerfile`,
  `.claude/settings.json`, `.claude/hooks/{protect-gato-files,protect-tests}.mjs` and their tests,
  `.agents/skills/*/SKILL.md`, `.github/workflows/{kit,ci,mutation,packages,release}.yml`, the
  `src/__tests__/architecture/` tests that name `.wa/` or `wa:`.
- Branches `origin/feat/gato-auth-plugins-array`, `origin/feat/mcp-request-principal` (paused MCP lane, 2026-11-28).
- `webamigos/gatojs-docs` at `origin/main` `abb9660` (page list in 13.3); `webamigos/gatojs-website` at `origin/main`
  (no matches).

Counts come from `git grep -P` on `main` at `df9cf82`. "Living" means every tracked file outside the historical set of
section 2, decision 5.

---

## 1. Why

GatoJS is public under that name, but a project still meets the working name on day one:

- the state file is `.wa/kit.json` (`packages/gato-cli/src/manifest/kit-state.ts:8`, `KIT_STATE_PATH`), read by the
  CLI, the `protect-gato-files` hook (`.claude/hooks/protect-gato-files.mjs:9`), three architecture checks in
  `scripts/lib/architecture/` and seven tests in `src/__tests__/`;
- the bundled CLI is `.wa/bin/wa.mjs` (`packages/gato-cli/bundle.mjs:23`), run as `npm run wa --`
  (`package.json:28`), by `postinstall` (`package.json:29`) and by the Claude Code `SessionStart` hook
  (`.claude/settings.json:27`);
- the generator's regions are `wa:<name>:start/end` (`packages/gato-cli/src/generate/regions.ts:7-8`), in ten region
  files;
- every generated file starts with `Run: npm run wa -- generate` (`packages/gato-cli/src/generate/registry.ts:22`,
  `extension-points.ts:352`);
- state keys (`kitVersion`, `kitRepo`, `kitFormat`), the command `kit sync`, the flags `--kit`, `--kit-version`,
  `--from-kit`, the variable `GATO_KIT_SOURCE` (with the fallback `WA_KIT_SOURCE`, `packages/gato-cli/src/cli.ts:97`)
  and messages ("Specify the kit version", "Target kit has version …") say `kit`.

The gato-cli design spec deferred the rename "before the first public release" (`2026-11-21-gato-cli-design.md`,
section 12, question 1). Every in-flight lane writes "existing spellings stay until the rename plan" (jobs plan line
88, dev console spec, front matter). This spec is that plan's design.

## 2. Owner decisions (2026-12-01, decided)

1. **State file:** `.wa/kit.json` → `.gato/state.json`. The `.gato/` directory becomes tracked by git; only local
   files stay ignored. Today the whole `.gato/` is ignored (`.gitignore:12`) because of the local test lock
   `.gato/phase` (`.claude/hooks/protect-tests.mjs:7`), which must stay ignored.
2. **Bundle, alias, markers:** `.wa/bin/wa.mjs` → `.gato/bin/gato.mjs`; `npm run wa --` → `npm run gato --`;
   `wa:<name>:start/end` → `gato:<name>:start/end` for every region (`relations`, `modules`, `services`,
   `ci-integration`, `workspaces`).
3. **Compatibility:** a hard switch in the CLI (no projects exist yet on GatoJS). `gato update` recognises an old
   `.wa/` project and migrates it once: moves the state file, renames the bundle and the alias, rewrites the region
   markers, updates `.gitignore`.
4. **The word "kit"** in project-facing names is renamed in the same change: state keys, CLI commands, flags of
   `gato-cli` and `create-gato-app`, user-facing messages. Exact names are proposals for the owner (section 4).
   Section 5 decides, with reasons, what is project-facing and what is internal to the GatoJS repository.
5. **Documents:** historical documents (`docs/plans/`, `docs/adrs/`, `docs/lessons/`, `docs/notes/`) stay as written.
   Living documents (`AGENTS.md`, `CLAUDE.md`, `README.md`, `.agents/skills/`, `.claude/hooks/` and `.claude/agents/`,
   `docs/self-hosting.md` and the other current guides) are updated. A new ADR records the change: **ADR-80**
   (13.1). This spec also treats `docs/specs/` and the catalog `docs/lessons.md` as historical (open question 11).

## 3. Inventory

Pattern for the totals: `\.wa/`, `npm run wa`, `wa:<name>:start|end`, `wa:*`, `wa <command>`, `kitFormat`,
`kitVersion`, `kitRepo`, `kit sync`, `kitOnly`, `kit.json`, `--kit`, `--kit-version`, `--from-kit`,
`GATO_KIT_SOURCE`/`WA_KIT_SOURCE`. Totals: **164 living files (1,442 lines)** and **117 historical files
(1,366 lines)**. The totals include repo-internal hits (`kit/kit.json`, `kitOnly`) that section 5 keeps.

### 3.1 By pattern

| Pattern                                      | Living files | Living lines | Historical files |
| -------------------------------------------- | -----------: | -----------: | ---------------: |
| `.wa/`                                       |           67 |          270 |               77 |
| `npm run wa`, `"wa":` script                 |           45 |          122 |               57 |
| `wa:<name>:start/end`, `wa:*`, `` `wa:x` ``  |           56 |          265 |               50 |
| `wa <command>` in prose and messages         |           15 |           50 |               86 |
| `kitVersion`, `kitRepo`                      |           40 |          163 |               18 |
| `kitFormat`                                  |           32 |          135 |               28 |
| `kit sync`                                   |           14 |           21 |               45 |
| `GATO_KIT_SOURCE`, `WA_KIT_SOURCE`           |            9 |           35 |                8 |
| `--kit`, `--kit-version`, `--from-kit`       |           26 |          300 |               28 |
| `kitOnly` (repo-internal, section 5)         |           23 |           49 |               24 |

### 3.2 Living files by area

| Area | Files / lines | Files |
| --- | ---: | --- |
| `.wa/` itself | 2 / 83 | `.wa/kit.json`, `.wa/bin/wa.mjs` (built, 72 hits) |
| gato-cli source, README, bundle step | 18 / 103 | `bundle.mjs` (output `../../.wa/bin/wa.mjs`, `CLI_NAME` `wa`/`gato`); `src/bin.ts` (`kit` subcommand, "Updated .wa/kit.json", temp prefixes `wa-list-`, `wa-eject-`); `src/cli.ts` (`CliName = "gato" \| "wa"`, usage, `commandPrefix` → `npm run wa --`, `GATO_KIT_SOURCE`/`WA_KIT_SOURCE`); `src/args.ts` (`--kit`, `--from-kit`, "Specify the kit version", "Only wa doctor --files …"); `src/manifest/kit-state.ts` (`KIT_STATE_PATH`, "No .wa/kit.json in …"); `src/manifest/schema.ts` (`kitVersion`, `kitRepo`, `kitFormat`, `DEFAULT_KIT_REPO = …/wa-kit.git`, default project `WA App`); `src/kit/kit-config.ts`, `kit-format.ts`, `source.ts`, `files.ts`; `src/commands/{create,update,kit-sync,eject,doctor,add}.ts` (messages with `npm run wa --`, `.wa/kit.json`, `wa update`; `update.ts:427` delegates to `<target>/.wa/bin/wa.mjs`; temp prefixes `wa-update-`, `wa-add-`, `wa-merge-`); `src/generate/{regions,targets}.ts` (`wa:` tokens and errors), `registry.ts`, `extension-points.ts` (generated headers); `src/assemble/hash.ts` (`REGION_START = /wa:…:start/`), `package-lock.ts`; `README.md` (21) |
| gato-cli tests and fixtures | 61 / 804 | `src/__tests__/{cli,args,helpers}.test.ts`, `src/commands/__tests__/*` (14 files, `update.test.ts` 69, `create.test.ts` 37, `eject.test.ts` 35, `kit-sync.test.ts` 30, `add.test.ts` 30), `src/generate/__tests__/*` (9 files incl. `regions.test.ts` 36), `src/manifest/__tests__/kit-state.test.ts` (75), `src/kit/__tests__/*` (4), `src/assemble/__tests__/*` (3), `src/update/__tests__/*` (3), `src/doctor/__tests__/files.test.ts`; fixtures `src/__tests__/fixtures/kit/` (has its own `.wa/bin/wa.mjs`), `kit-bad-name/`, `ownership-*/`, `src/generate/__tests__/fixtures/{minimal,broken-marker}/` (each with `.wa/kit.json` and `wa:` markers) |
| create-gato-app source, README, scripts | 7 / 39 | `src/args.ts` (`--kit`, `--kit-version`, usage "Kit source:", "kit modules besides the core"), `src/wizard.ts:280` (reads `.wa/kit.json` → `kitVersion` for the first commit message), `src/github.ts` ("pass --kit <path>"), `src/cli.ts` ("Downloading GatoJS kit v…"), `src/delegate.ts` (`--kit=` to `gato create`), `scripts/smoke-pack.sh` (`test -f "$app/.wa/kit.json"`), `README.md` |
| create-gato-app tests | 6 / 147 | `src/__tests__/{args,cli,delegate,github,questions}.test.ts`, `kit-fixture.ts` (`wa:services` markers) |
| Region files (kit's own, shipped) | 10 / 20 | `prisma/schema/auth.prisma`, `prisma/schema/organizations.prisma` (`// wa:relations`), `.env.example`, `.env.selfhost.example` (`# wa:modules`), `docker-compose.yml`, `docker-compose.selfhost.yml` (`# wa:services`), `.github/workflows/ci.yml`, `.github/workflows/mutation.yml` (`# wa:ci-integration`), `Dockerfile` (`# wa:workspaces`); `docker/worker.Dockerfile` is a region target (`targets.ts:180`) but does not exist yet (jobs T9) |
| Other root files | 7 / 40 | `package.json` (scripts `wa`, `postinstall`, `verify`), `AGENTS.md` (22), `CLAUDE.md` (3), `README.md` (seed, Polish, 10, still says `wa-kit`), `SECURITY.md`, `CONTRIBUTING.md`, `EXTENSION_POINTS.md` (generated), `.prettierignore` (`.wa/bin`, `.wa/kit.json`), `eslint.config.mjs` (`.wa/**`) |
| `.claude/` | 3 / 20 | `hooks/protect-gato-files.mjs` (`STATE_FILE`, two messages with `npm run wa --`), `hooks/protect-gato-files.test.mjs` (14), `settings.json` (two allow entries, `SessionStart` command) |
| `.agents/skills/` | 4 / 19 | `gato-code-review`, `gato-extend`, `gato-new-module`, `gato-upgrade-dependency` |
| Workflows | 5 / 24 | `kit.yml` (bundle check `git diff -- .wa/bin/wa.mjs`, `kit sync`, create with `node .wa/bin/wa.mjs create`, `test -f …/.wa/kit.json`, the invoices fixture writes `.wa/kit.json`, `npm run --silent wa -- doctor --files`), `ci.yml` (`npm run wa -- generate`, region), `mutation.yml` (region), `packages.yml` (message), `release.yml` |
| `.github/` templates | 2 / 3 | `PULL_REQUEST_TEMPLATE.md`, `ISSUE_TEMPLATE/bug_report.md` ("`kitVersion` in `.wa/kit.json`") |
| `scripts/` | 6 / 11 | `scripts/kit/sync-manifest-deps.ts` (spawns `.wa/bin/wa.mjs`), `scripts/kit/__tests__/run-manifest-sync.test.ts`, `scripts/lib/architecture/{module-entry-points,selfhost}.ts` (read `.wa/kit.json`), `workspaces.ts` (`wa:workspaces` tokens), `extension-points.ts` |
| `src/` tests | 16 / 59 | `src/__tests__/architecture/{agent-skills-layout,dockerfile-installs-every-workspace,documented-commands-exist,env-example-passes-validation,extension-points-exist,module-entry-points-check-enabled,one-test-runner-for-every-workspace,seed-files-are-declared,selfhost-stack,target-env-defaults,target-env-is-the-only-environment-switch}.test.ts`, `src/__tests__/{env-example,instrumentation,theme-css}.test.ts`, `src/features/uploads/__tests__/env-example.test.ts`, `src/features/legal/content/__tests__/content.test.tsx`, `src/features/api-keys/services/__tests__/authenticate-api-key.test.ts` (`WA_APP_LIVE_ABC`, a placeholder-derived prefix, section 5) |
| Generated files | 7 / 7 | `src/{modules,modules.client,modules.data,server-registry,extension-points}.generated.ts`, `src/i18n/locales.generated.ts`, `EXTENSION_POINTS.md` (header only; regenerated) |
| `kit/` (repo-internal) | 8 / 54 | `kit/kit.json` (`kitFormat`, `kitOnly` incl. `.gato/**` and `.wa/kit.json`), `kit/modules/core.json` (`.wa/bin/wa.mjs` in `files`), `kit/release/release.config.mjs` (`node .wa/bin/wa.mjs kit sync`, asset `.wa/kit.json`), `kit/release/set-kit-version.mjs` and its test, `kit/egress-check/src/run.mts:257` (reads `.wa/kit.json`), `kit/README.md` (23, still says `create-wa-app`, `webamigos/wa-kit`), `kit/CLAUDE.md` (14, Polish) |
| Living docs | 4 / 10 | `docs/self-hosting.md`, `docs/17-encryption-module.md`, `docs/18-legal-module.md`; `docs/lessons.md` (catalog, treated as historical) |

### 3.3 Historical files (stay as written)

`docs/plans/` 41 files (594 lines), `docs/adrs/` 40 (175), `docs/specs/` 17 (251), `docs/lessons/` 11 (26),
`docs/notes/` 8 (320, of which 250 in `docs/notes/2026-10-30-docs-part-2-cli-draft/`). They describe what was true when
written. ADR-80 states once that names in ADR-02, 03, 04, 28, 33, 34, 35, 45, 47 and 59 read as the new names
(13.1); the ADRs themselves are not edited (`docs/adrs/README.md`, "An ADR is not edited after it is accepted").

### 3.4 Outside this repository

- `webamigos/gatojs-docs` (`origin/main` `abb9660`): 39 pages match (13.3).
- `webamigos/gatojs-website` (`origin/main`): no matches.

## 4. Rename table

"Facing": **P** = a project or its developer sees it; **R** = only the GatoJS repository and its CI see it.
"Status": **D** = decided (section 2); **P?** = proposal for the owner (open question 1 unless noted).

| # | Old | New | Where it appears | Facing | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | `.wa/kit.json` | `.gato/state.json` | CLI (`KIT_STATE_PATH`), hook `protect-gato-files`, `scripts/lib/architecture/`, `src/__tests__/`, `create-gato-app` `wizard.ts`, `kit.yml`, `release.config.mjs`, egress check, docs | P | D |
| 2 | `.wa/bin/wa.mjs` | `.gato/bin/gato.mjs` | `bundle.mjs`, `kit/modules/core.json` `files`, `package.json`, `.claude/settings.json`, `release.config.mjs`, `scripts/kit/sync-manifest-deps.ts`, `kit.yml`, `update.ts` delegation | P | D |
| 3 | script `wa`, `npm run wa --` | script `gato`, `npm run gato --` | `package.json` (`wa`, `postinstall`, `verify`), messages, generated headers, docs, `.claude/settings.json` allow list | P | D |
| 4 | `wa:<name>:start/end` | `gato:<name>:start/end` | 10 region files, `regions.ts`, `targets.ts`, `hash.ts`, `scripts/lib/architecture/workspaces.ts`, tests, docs | P | D |
| 5 | `.gitignore` line `.gato/` | `/.gato/*`, `!/.gato/state.json`, `!/.gato/bin/` | `.gitignore` (a core file) | P | D (form: open question 5) |
| 6 | state key `kitVersion` | `gatoVersion` | `.gato/state.json`, schema, every reader, issue template, `SECURITY.md` | P | P? |
| 7 | state key `kitRepo` | `gatoRepo` | `.gato/state.json`, schema, `source.ts` | P | P? |
| 8 | state key `kitFormat` | `gatoFormat` | `.gato/state.json`, schema, `kit-format.ts`, `EXTENSION_POINTS.md` text, skill `gato-extend` | P | P? |
| 9 | `kitFormat` in `kit/kit.json` | stays `kitFormat` | `kit/kit.json`, `kitConfigSchema` | R | P? (keep; 5.2) |
| 10 | `wa kit sync` / `gato kit sync` | `gato state sync` | `cli.ts`, `bin.ts`, `commands/kit-sync.ts`, `kit.yml`, `release.config.mjs`, `CONTRIBUTING.md`, PR template, `kit/README.md` | P (listed in `gato help`; works only in a GatoJS checkout) | P? |
| 11 | `--kit <path\|url>` (`create`, `add`, `list`, `update`, `eject --undo`) | `--source <path\|url>` | `args.ts`, `cli.ts` usage, README, docs | P | P? |
| 12 | `--from-kit <dir>` (internal, passed by delegation) | `--from-source <dir>` | `args.ts`, `update.ts:430` | P (hidden) | P? |
| 13 | `GATO_KIT_SOURCE`, fallback `WA_KIT_SOURCE` | `GATO_SOURCE`, no fallback | `cli.ts:97`, usage, docs | P | P? |
| 14 | `create-gato-app --kit <path>` | `--source <path>` | `create-gato-app/src/args.ts`, `github.ts` messages, `smoke-pack.sh`, `packages.yml`, README, docs | P | P? (aliases: question 4) |
| 15 | `create-gato-app --kit-version <x.y.z>` | `--gato-version <x.y.z>` | same | P | P? (aliases: question 4) |
| 16 | `CliName = "gato" \| "wa"` | `CliDistribution = "npm" \| "bundle"`, both named `gato`; prefix `gato` (npm) or `npm run gato --` (bundle) | `cli.ts`, `bin.ts`, `bundle.mjs` | R | P? |
| 17 | `DEFAULT_KIT_REPO = https://github.com/webamigos/wa-kit.git` | `DEFAULT_GATO_REPO = https://github.com/webamigos/gatojs.git` | `manifest/schema.ts:35` | P (default of a state key) | P? |
| 18 | temp prefixes `wa-list-`, `wa-eject-`, `wa-update-`, `wa-add-`, `wa-merge-`, clone dir `wa-kit` | `gato-…`, `gato` | `bin.ts`, `commands/*.ts`, `merge.ts`, `source.ts:98` | R | P? |
| 19 | `KitState`, `readKitState`, `writeKitState`, `KIT_STATE_PATH`, `kitStateSchema`, `manifest/kit-state.ts`, `commands/kit-sync.ts` | `GatoState`, `readState`, `writeState`, `STATE_PATH`, `stateSchema`, `manifest/state.ts`, `commands/state-sync.ts` | gato-cli source and tests | R | P? |
| 20 | messages: "Specify the kit version", "Target kit has version …", "Kit in … has version …", "Invalid kit source", "could not fetch the kit", "This project uses kit format N", "is both a kit module and a project module", "remove only handles kit modules", "Downloading GatoJS kit v…", "kit modules besides the core", "Kit source:" | "Specify the GatoJS version", "Target GatoJS checkout has version …", "GatoJS checkout in … has version …", "Invalid GatoJS source", "could not fetch GatoJS", "This project uses GatoJS format N", "is both a GatoJS module and a project module", "remove only handles GatoJS modules", "Downloading GatoJS v…", "GatoJS modules besides the core", "GatoJS source:" | gato-cli, create-gato-app | P | P? |
| 21 | "kit module" (prose) | "GatoJS module" (vs "project module") | `AGENTS.md`, skills, READMEs, docs | P | P? |
| 22 | generated header `Run: npm run wa -- generate` | `Run: npm run gato -- generate` | `registry.ts`, `extension-points.ts`, 7 generated files | P | D (follows 3) |
| 23 | `kit/`, `kit/kit.json`, `kit/modules/*.json`, `kitOnly`, `kit/release/`, `kit/egress-check/`, `scripts/kit/`, `src/kit/` in gato-cli | stay | repository layout and CLI internals | R | P? (keep; 5.2, question 2) |
| 24 | workflows `kit.yml`, `kit-mutation.yml` | stay (their display name is already "GatoJS", commit `9e5151a`) | `.github/workflows/` | R | P? (question 7) |
| 25 | placeholders `WA App`, `wa-app`, `wa_app` (`kit/kit.json` `placeholders`; default `project` in the state schema) | `Gato App`, `gato-app`, `gato_app` in a follow-up | 79 living files (database names in CI, Helm chart, compose, `.env.example`) | R (replaced in every project) | open question 6 |

## 5. Project-facing or repository-internal

### 5.1 The rule

A name is **project-facing** when a GatoJS project contains it after `gato create` or `gato update`, when the project's
developer types it, or when a published CLI prints it. A name is **repository-internal** when only the GatoJS
repository, its CI and its contributors meet it: every path under `kitOnly` (`kit/kit.json:5-33`) never reaches a
project (`assemblableFiles`, `packages/gato-cli/src/kit/files.ts`), and CLI identifiers are not printed.

Project-facing names are renamed now (decision 4). Repository-internal names are renamed only when the cost is low and
nothing reads them across versions.

### 5.2 What stays, and why (proposal)

- **`kit/`, `kit/kit.json`, `kit/modules/*.json`, `kitOnly`** stay. Every published CLI reads these paths and keys from
  a GatoJS checkout, across versions:
  - `gato update` reads the **base** snapshot from the project's current tag (`update.ts:315`, `readKitSnapshot`), so a
    new CLI reads `kit/kit.json` of every old tag forever. Moving the directory means a dual-path reader with no end.
  - Old CLIs read the newest kit: `create-gato-app` 0.3.19 pins `gato-cli` 0.20.0 exactly
    (`packages/create-gato-app/package.json`) and downloads the **highest** tag by default (`github.ts:157`). Its
    `readKitConfig` reads `kit/kit.json` and stops on an unknown format (`kit-format.ts`) with "This project uses kit
    format 13; update gato-cli". That message is the only clean failure an old CLI can give on a new kit.
  - **`kitFormat` in `kit/kit.json` must keep its name.** `kitConfigSchema` declares `kitFormat:
    z.number().int().positive().default(1)` (`kit-config.ts:11`), and Zod strips unknown keys. If the key were renamed,
    `gato-cli` 0.20.0 would read format `1`, accept the kit and assemble a project from the new files with an old
    state file: a broken project instead of an error. Renaming `kitOnly` would turn the same case into a raw Zod error
    (`kitOnly` is required).
  - None of these paths reach a project (`kit/**` is in `kitOnly`).
- **`kit.yml`, `kit-mutation.yml`** stay: required checks are named by the workflow's `name:` ("GatoJS") and job, not
  the file; the files are in `kitOnly`.
- **`src/kit/` in gato-cli** (the code that reads a GatoJS checkout) stays; it mirrors `kit/`.
- **Placeholders** (`WA App`, `wa-app`, `wa_app`) are repository-internal, but they surface as defaults (database
  `wa_app`, `JOBS_PREFIX=wa-app`, the Helm chart name, the `project` default in `kitStateSchema`). Renaming them is
  mechanical but touches 79 files, CI database names (`wa_app_test`, `wa_app_e2e`) and the "no placeholders left"
  check in `kit.yml:206`. Proposed as a separate follow-up (open question 6) so this change stays reviewable.

### 5.3 What moves although it is internal

Identifiers tied to the state file (row 19) and the temp prefixes (row 18) move with it, so a `git grep kit-state` or a
stray `wa-update-` directory in `/tmp` does not contradict the docs. `kit sync` (row 10) is printed by `gato help` in
every project, so it is project-facing even though it only works in a GatoJS checkout; proposal: rename it to
`gato state sync` and say in the help line "(GatoJS repository only)".

## 6. Layout after the change

### 6.1 `.gato/`

```
.gato/
├── state.json      tracked; written only by the CLI (was .wa/kit.json)
├── bin/gato.mjs    tracked; the bundled CLI, a core file with a content hash (was .wa/bin/wa.mjs)
└── phase           ignored; the local test lock of the gato-task flow (unchanged)
```

- `.gitignore` (proposal, open question 5), replacing `.gato/` at line 12:

  ```
  /.gato/*
  !/.gato/state.json
  !/.gato/bin/
  ```

  An allowlist keeps every future local file under `.gato/` ignored by default (the dev console or a cache may add
  one). The alternative is a denylist, `/.gato/phase` only: simpler, but a new local file would show up in
  `git status` until someone adds a line.
- `kit/kit.json` `kitOnly`: `.gato/**` (line 11) becomes `.gato/state.json` (the repository's own state, as
  `.wa/kit.json` is today at line 14); `.wa/kit.json` is removed. **Leaving `.gato/**` in `kitOnly` would drop the
  bundle from every assembled project.** `packages/gato-cli/src/kit/__tests__/kit-config.test.ts:46` asserts
  `.gato/**` today and changes with it.
- `kit/modules/core.json` `files`: `.wa/bin/wa.mjs` → `.gato/bin/gato.mjs`. The `protect-gato-files` hook then treats
  the bundle as a Gato file, as it does today. `.gato/state.json` stays a project file: the hook does not guard it,
  exactly as it does not guard `.wa/kit.json` today (open question 8).
- `.dockerignore` keeps `.gato` (line 10): the image needs neither the CLI nor the state (`Dockerfile` runs
  `npm ci --ignore-scripts`, so `postinstall` does not run). `.prettierignore` keeps `.gato` and drops `.wa/bin`,
  `.wa/kit.json`. `eslint.config.mjs` keeps `.gato/**` and drops `.wa/**`.
- `package.json`: `"gato": "node .gato/bin/gato.mjs"`, `postinstall` `node .gato/bin/gato.mjs skills link && prisma
  generate`, `verify` ends with `npm run gato -- doctor --files`.
- `.claude/settings.json`: allow `Bash(npm run gato -- generate)` and `Bash(npm run gato -- doctor --files)`;
  `SessionStart` runs `node .gato/bin/gato.mjs skills link`.

### 6.2 Effect on the test lock and its tests

- `.claude/hooks/protect-tests.mjs` keeps `PHASE_FILE = join(".gato", "phase")`; no code change. Its tests
  (`protect-tests.test.mjs`) do not read `.gitignore` and stay green.
- The lock stays per working copy: ignored, so never committed, and a new worktree starts unlocked, as today.
- Risk: with `.gato/` tracked, a `git add -A` in a copy whose `.gitignore` lacks the new lines would commit
  `.gato/phase`. Guard: a new architecture test (12, T7) runs `git check-ignore --no-index` and asserts
  `.gato/phase` and `.gato/anything-local` are ignored while `.gato/state.json` and `.gato/bin/gato.mjs` are not.
  No test asserts the `.gato/` line today (`git grep gitignore` in `src/`, `scripts/`, `packages/`, `.claude/`:
  only `agent-skills-layout.test.ts:93` for `/.claude/skills/`).
- `src/__tests__/architecture/agent-workflow-is-shipped.test.ts` asserts `mkdir -p .gato` and `rm .gato/phase` in the
  `gato-task` skill; both stay true.

## 7. CLI changes

### 7.1 Identity and bundle

`bundle.mjs` builds two outputs that differ only in distribution: `.gato/bin/gato.mjs` (bundle) and
`dist/gato.mjs` (npm). `CliIdentity` becomes `{ distribution: "bundle" | "npm", version }` (row 16):

- `commandPrefix`: `npm run gato --` for the bundle, `gato` for npm.
- `createKitDir`: the bundle defaults to its own checkout (`resolve(bundleDir, "../..")`, same depth as today); npm
  still needs `--source`.
- `cliDependency`: unchanged rules keyed on the distribution.

### 7.2 State

- `STATE_PATH = ".gato/state.json"`; `LEGACY_STATE_PATH = ".wa/kit.json"` exists only in `src/migrate/`.
- Keys written in this order: `gatoVersion`, `gatoRepo`, `gatoFormat`, `project`, `locales`, `modules`,
  `projectModules`, `ejected` (today's order with new names, `kit-state.ts:84-93`).
- `readState` on a directory with `.wa/kit.json` and no `.gato/state.json` stops every command except `update` with:
  `This project uses the .wa/ layout of GatoJS 0.59 or older. Migrate it: npx gato-cli@latest update <version>`.
  Without either file: `No .gato/state.json in <dir>; this is not a GatoJS project`.

### 7.3 Format

- `kitFormat` 12 → **13** in `kit/kit.json` (next free number at merge; open the plan by reading `kit/kit.json`,
  because the paused MCP branch `feat/gato-auth-plugins-array` also claims a number, 10.2).
- Supported formats of the new CLI: a project state at `.gato/state.json` must be 13; a target kit (`create`,
  `update`, `add`, `list`, `eject --undo`) must be 13; a **base** kit of `update` may be any of 1 to 13 (it is only
  read as the merge base); a legacy state is accepted only by the migration (1 to 12).
- Old CLIs and a new kit or project: section 9.

### 7.4 Regions and hashing

- `replaceRegion`, `renderRegionTarget` and their errors use `gato:` (`missing region gato:modules; add lines with the
  markers gato:modules:start and gato:modules:end`).
- `stripRegions` (`assemble/hash.ts:5`) recognises both `gato:` and `wa:` start tokens, and pairs a start only with an
  end of the same prefix. Reason: `update` hashes and merges the **base** snapshot of an old tag, whose region files
  still carry `wa:` markers (`merge.ts:19-30`, `plan.ts:121`). Without this the base's filled regions would count as
  content and every region file would merge with spurious hunks. Writing never uses `wa:`.
- `scripts/lib/architecture/workspaces.ts` tokens → `gato:workspaces:start/end`.

### 7.5 Commands, flags, environment

As rows 10 to 13: `gato state sync`; `--source` on `create`, `add`, `list`, `update`, `eject --undo`;
`--from-source` on `update`; `GATO_SOURCE`. No alias for the old spellings in `gato-cli` (hard switch, decision 3);
`parseArgs` already rejects an unknown option with `Unknown option: --kit` (`args.ts:51`). Open question 4 covers
`create-gato-app`.

### 7.6 Delegation in `update`

`delegateToTarget` (`update.ts:411-449`) runs `node <target>/.wa/bin/wa.mjs update <v> --from-kit … --kit …`. It
becomes `node <target>/.gato/bin/gato.mjs update <v> --from-source … --source …`. These flags are a contract between
CLI versions from now on: a later CLI delegates into a later bundle with them, so they get a test that reads the
target bundle's `parseUpdateArgs` contract (12, T5).

## 8. Migration in `gato update`

### 8.1 When it runs

Only in `update`, only through the new CLI, and only towards a target of format 13 or later. The user runs
`npx gato-cli@latest update <version>` (the project's own `npm run wa -- update` is the old CLI; section 9).

The migration is a set of independent steps. Each step has its own detector, so a step runs whenever its old form is
present, not only when the state file is still at `.wa/`. Running `update` again after a success detects nothing and
does nothing (idempotent).

### 8.2 How it fits the update transaction

The migration does not write ahead of the update. It produces **planned writes** that join the update's own:

1. `readProjectState` resolves the state (8.4) and maps legacy keys in memory.
2. The migration steps compute new contents for the files they touch. They form an **overlay**: the planner's
   `readProject(path)` (`update.ts:332`) returns the overlay content when a step changed that path.
3. `planUpdate` runs against the overlay. A migrated file (for example `.env.example` with `gato:` markers) then
   differs from the base only where the kit changed it too, so the marker lines are an identical change on both sides,
   which `git merge-file` takes without conflict.
4. `writeUpdate` applies overlay writes and plan writes in one pass (a plan write wins on the same path), writes
   `.gato/state.json` and removes `.wa/kit.json`. The rollback (`rollbackUpdate`, `update.ts:179`) remembers and
   restores every touched path, including `.wa/kit.json`, and removes `.gato/state.json` when it did not exist.
5. `--dry-run` prints the migration steps first ("migrate: move .wa/kit.json to .gato/state.json", …), then the plan,
   and writes nothing.

`assertCleanTree` (`update.ts:70`) runs before anything, as today, so the undo is still `git restore . && git clean
-fd`, plus one line for the migration because `git clean` skips ignored files and the restored `.gitignore` ignores
`.gato/` again: `rm -f .gato/state.json && rm -rf .gato/bin`.

### 8.3 Steps

| Step | Detector | Action | Already done |
| --- | --- | --- | --- |
| M1 state | `.wa/kit.json` exists | read it with the legacy schema (`kitVersion`, `kitRepo`, `kitFormat` 1–12); map keys to `gatoVersion`, `gatoRepo`, `gatoFormat`; if `kitRepo` equals the old default `https://github.com/webamigos/wa-kit.git`, write `https://github.com/webamigos/gatojs.git`; the state is written at the end by `nextState` with the target's format | `.wa/kit.json` absent |
| M2 markers | any `REGION_FILES` path (`targets.ts:186`) that exists contains `wa:<name>:start` or `wa:<name>:end` for a known region name (`relations`, `modules`, `services`, `ci-integration`, `workspaces`) | replace exactly those tokens with `gato:<name>:…`; nothing else in the file changes; other files that mention `wa:` in prose are left to the three-way merge | no legacy token in any region file |
| M3 scripts | `package.json` has a `wa` script, or any script value contains `node .wa/bin/wa.mjs` or `npm run wa --` / `npm run --silent wa --` | rename the `wa` script to `gato`; in every script value replace `node .wa/bin/wa.mjs` with `node .gato/bin/gato.mjs` and `npm run wa --` with `npm run gato --` (also with `--silent`). If a `gato` script already exists with another value, stop: `package.json already has a "gato" script; rename it and run update again` | no legacy string in scripts |
| M4 CLI dependency | `devDependencies["gato-cli"]` exists and its range does not include the running CLI's version | set it to `^<running version>`. Without this, `npx gato` in the project keeps running 0.20.x, which looks for `.wa/kit.json`. Today `update` never touches this entry: `withCliDependency` runs only in `create` (`create.ts:162`), and the snapshots' `package.json` do not contain it | range includes the running version, or no entry |
| M5 gitignore | `.gitignore` has a line `.gato/`, `.gato`, `/.gato/` or `/.gato` | replace it with the three lines of 6.1, in place; if `.gitignore` is missing, nothing (the core `.gitignore` arrives through the plan) | no such line |
| M6 bundle | handled by the plan, not by a step: the base kit lists `.wa/bin/wa.mjs` and the target `.gato/bin/gato.mjs` in `core` `files`, so an unchanged old bundle is `removed` and the new one `added`; a changed old bundle is `needs decision` as for any Gato file. After writing, empty `.wa/bin/` and `.wa/` are removed (`removeEmptyParents`) | — | — |
| M7 check | after writing | `git check-ignore -q .gato/state.json` must fail (not ignored); otherwise stop with the rule that ignores it (`git check-ignore -v`), for example a global excludes file | — |
| M8 leftovers | after writing | list, without failing, project files that still contain `.wa/`, `npm run wa`, or a `wa:<region>:` token (for example a conflicted `.claude/settings.json`, project docs). Exit code stays as the plan decides | — |

Files that the three-way merge updates without a step: `.claude/settings.json`, `.claude/hooks/protect-gato-files.mjs`,
`scripts/lib/architecture/*.ts`, `AGENTS.md`, `CLAUDE.md`, the architecture tests, the generated files (regenerated by
`generate` after the update). If one conflicts, M8 names it.

### 8.4 Which state file wins

| `.wa/kit.json` | `.gato/state.json` | Result |
| --- | --- | --- |
| present | absent | M1 runs (normal migration) |
| absent | present | no M1; M2 to M5 still run if their detectors fire (a hand-migrated or half-migrated project) |
| present | present, same content after key mapping | `.wa/kit.json` is removed; continue |
| present, tracked in `HEAD` | present, untracked | the legacy file wins and the untracked one is overwritten. This is the leftover of an undone migration: `git restore . && git clean -fd` restores `.wa/kit.json` and `.gitignore`, and `git clean` keeps the then-ignored `.gato/state.json` |
| present, untracked | present, tracked | the new file wins; `.wa/kit.json` is removed |
| both tracked and different | | stop: `Both .wa/kit.json and .gato/state.json exist and differ; keep the right one, commit, and run update again` |
| absent | absent | `No .gato/state.json …` (7.2) |

`update` needs git (`assertCleanTree`), so "tracked" is always answerable (`git ls-files --error-unmatch`).

### 8.5 A project that already has `.gato/phase`

The old `.gitignore` ignores the whole `.gato/`, so a project that ran the `gato-task` flow may hold an ignored
`.gato/phase`. The migration does not read, move or delete it. M5 keeps it ignored (it matches `/.gato/*`), the
`protect-tests` hook keeps reading it, and M7 and the architecture test of 6.2 prove both. If the phase says
`implement`, the migration is unaffected: the hook blocks agent `Edit`/`Write` calls, not the CLI. A leftover
`.gato/bin/gato.mjs` from an undone run equal to the target's is `UNCHANGED` in `decideAdded` (`plan.ts:51-75`);
a different one is a conflict, as for any project file on the path of a new kit file.

## 9. The format bump and how old CLIs fail

| Who | Situation | What happens (verified in code) |
| --- | --- | --- |
| `npm run wa -- <cmd>` | migrated project | `npm error Missing script: "wa"`; the bundle `.wa/bin/wa.mjs` is gone |
| `npm run wa -- update <new>` | old project (old bundle) | `bundleKitVersion` finds no `kit/kit.json` in the project, so it delegates (`update.ts:476-491`) to `node <clone>/.wa/bin/wa.mjs`, which no longer exists; node prints `Cannot find module …/.wa/bin/wa.mjs`, `spawnRunner` rejects without a string `code`, and the command exits 1 (`update.ts:433-447`). Release note and docs: use `npx gato-cli@latest update <version>`; open question 3 offers a forwarding shim |
| `gato-cli` ≤ 0.20 (`npx gato`) | migrated project | `No .wa/kit.json in <dir> — this is not a GatoJS project` (`kit-state.ts:17`). M4 bumps the project's own `gato-cli` so `npx gato` resolves the new one |
| `gato-cli` ≤ 0.20 `create` (incl. `create-gato-app` ≤ 0.3.19, which picks the highest tag) | new kit | `This project uses kit format 13; update gato-cli …` (`kit-format.ts:7`), because `kit/kit.json` keeps the key `kitFormat` (5.2) |
| new CLI | old project, any command but `update` | the message of 7.2 |
| new CLI `update` | target older than the first format-13 release | `GatoJS <v> uses the .wa/ layout; update to <first gato version> or later` |
| new `create-gato-app --gato-version <v>` | a version older than format 13 | proposal: `create-gato-app` stops before assembling: `GatoJS <v> needs create-gato-app 0.3.x; run npx create-gato-app@0.3 …` (it already reads the kit's `package.json` from GitHub first, `cli.ts:98`; the format check reads `kit/kit.json` the same way) |

The `kitFormat` text in `EXTENSION_POINTS.md` and the skill `gato-extend` ("A `stable` key changes only with a
`kitFormat` bump") becomes `gatoFormat`; no stable extension point changes in this release.

## 10. Interaction with in-flight work

### 10.1 Jobs (T9 and later)

T9 (`docs/plans/2026-11-28-jobs-module.md:606-660`) adds `docker/worker.Dockerfile` with a `wa:workspaces` region
(already a region target, `targets.ts:180`), `worker:*` scripts in `kit/modules/jobs.json`, and runs
`npm run wa -- kit sync && npm run wa -- generate` in its gates.

- **Recommended: the rename lands first.** T9 then writes `# gato:workspaces:start/end`, `npm run gato --` and
  `gato state sync`; the legacy-name check (11.3) fails the T9 branch if it slips. The rebase cost for T9 is a handful
  of lines.
- If T9 lands first, the rename's kit commit rewrites `docker/worker.Dockerfile` with the other region files, and M2
  already covers it (it is in `REGION_FILES`). `jobs` then gets a version bump in the rename.
- T11 to T19 are unaffected beyond names in their docs and gates.

### 10.2 MCP lane (paused 2026-11-28)

- `origin/feat/gato-auth-plugins-array` (7 commits, 180 behind): changes `.wa/kit.json` and `kit/kit.json` to
  `kitFormat` 12, which jobs T3 already took, and adds tests that assert format 12 and 13
  (`kit-format.test.ts`, `kit-state.test.ts`). On resume it rebases onto the renamed `main`: state at
  `.gato/state.json`, bundle at `.gato/bin/gato.mjs`, the next free format (14 if this change takes 13), `gato:` in any
  region it touches.
- `origin/feat/mcp-request-principal` (3 commits): one plan document mentions `.wa/bin/wa.mjs` and `kitFormat`; plans are
  historical, no change.
- The MCP plan's numbering table (`docs/plans/2026-11-28-mcp-module.md:73`) expects ADR-77; this spec takes ADR-80
  (13.1).

### 10.3 `TARGET_ENV` (merged in 0.57.0 to 0.59.0, PRs #168, #170, #171)

Files it added that contain the old names: `src/__tests__/architecture/target-env-defaults.test.ts:19`
(`# wa:modules:start`), `target-env-is-the-only-environment-switch.test.ts` (reads `.wa/kit.json`), `packages/gato-cli/src/commands/__tests__/doctor-target-env.test.ts`. They are in the inventory and
move with the rest. ADR-78 (`TARGET_ENV`) is not on `main` yet; no number conflict.

### 10.4 Dev console

Its spec (section 14) reserves ADR-78 and ADR-79 and says "existing spellings stay until the rename plan". It names a
possible future `wa inspect` (decision 15); with this change that becomes `gato inspect`.

## 11. Risks and tests

### 11.1 Risks

| Risk | Mitigation |
| --- | --- |
| `.gato/**` left in `kitOnly` drops the bundle from projects | `kit.yml` `cli-package` and `assemble` jobs assert `test -f "$app/.gato/bin/gato.mjs"`; `kit-config.test.ts` asserts `kitOnly` contains `.gato/state.json` and not `.gato/**` |
| `.gato/state.json` still ignored after an update (merge conflict in `.gitignore`, global excludes) and the user commits without it | M5 rewrites the line before planning; M7 stops when the file is ignored |
| Renaming `kitFormat` in `kit/kit.json` lets old CLIs assemble a broken project | key stays (5.2); a test asserts `kit/kit.json` has `kitFormat` |
| Old `npm run wa -- update` dies with `Cannot find module` | release note; open question 3 |
| Projects keep `gato-cli@^0.20` and `npx gato` fails | M4 |
| Region files merge with spurious hunks against an old base | legacy-aware `stripRegions` (7.4); a test merges a `wa:` base, a `gato:` project and a `gato:` target without conflict |
| A stale `protect-gato-files` hook (conflicted update) reads `.wa/kit.json`, finds nothing and allows every edit (it fails open: `readState` returns `null` when the file is missing, `protect-gato-files.mjs:112-115`) | M8 names the conflicted hook; `doctor --files` still reports changed Gato files |
| Intermediate merges to `main` release half-renamed kits (semantic-release cuts a version on every merge, `kit/release/release.config.mjs`) | an integration branch (open question 10) |
| `.gato/phase` committed by accident | the allowlist `.gitignore` and the test of 6.2 |
| A delegation flag rename breaks later CLIs | the delegation contract test (7.6) |

### 11.2 Tests per migration step (gato-cli unit tests, written first by `test-writer`)

- M1: legacy state → mapped keys with literal values; `kitRepo` old default rewritten, any other value kept; format 13
  rejected at the legacy path; malformed legacy JSON → the parse error names `.wa/kit.json`.
- M2: each of the five regions in each comment style (`#`, `//`, indented YAML) rewritten; a `wa:other:start` token,
  a prose mention and a token outside `REGION_FILES` untouched; CRLF kept; property test (`test.prop`): applying M2
  twice equals applying it once, and M2 changes only lines that contain a known legacy token.
- M3: the three default scripts rewritten to literal new values; a project script `"db": "npm run wa -- generate &&
  prisma migrate dev"` rewritten; an existing different `gato` script stops with the literal message; idempotent.
- M4: `^0.20.0` → `^0.21.0`; `^0.21.0` unchanged; absent entry not added.
- M5: each of the four line forms replaced in place; surrounding lines and order kept; idempotent; a `.gitignore`
  without the line unchanged.
- M7: a fixture repo with `core.excludesFile` ignoring `.gato/` → stop naming that file.
- M8: lists a conflicted `.claude/settings.json`, exit code unchanged.
- 8.4: one test per row of the table, in a temporary git repo.
- Update end to end in a fixture: kit tags `v1.0.0` (format 12, `.wa/` layout) and `v2.0.0` (format 13, `.gato/`
  layout); a project assembled from `v1.0.0` with an ignored `.gato/phase`; `update 2.0.0` → literal list of
  `.gato/state.json` keys, no `.wa/`, `.gato/phase` content unchanged and ignored, region files reported `merged`
  without conflict, `generate` leaves no diff; a second `update 2.0.0` prints `Project is already on GatoJS 2.0.0`;
  `--dry-run` writes nothing; a failure injected after the first write restores `.wa/kit.json` byte for byte.

### 11.3 Guards in the repository

- **Legacy-name check** (`scripts/kit/__tests__/no-legacy-names.test.ts`, in `kitOnly`, so it does not ship): over
  `git ls-files`, no file contains `.wa/`, `npm run wa`, `npm run --silent wa`, a `"wa":` script, or
  `wa:(relations|modules|services|ci-integration|workspaces):(start|end)`. Allowlist, with a reason per entry:
  `docs/{plans,adrs,lessons,notes,specs}/**`, `docs/lessons.md`, `packages/gato-cli/src/migrate/**` and its tests and
  fixtures, `packages/gato-cli/src/assemble/hash.ts` (legacy-aware `stripRegions`), the CI migration script
  (`scripts/kit/migration-smoke.sh`). The check also runs on the T9 and MCP branches once they rebase.
- **`.gitignore` test** (6.2), shipped in `src/__tests__/architecture/` so projects keep it.
- **CI migration job** (`kit.yml`, new job `migrate-0-59`), the assemble-in-CI check of a migrated old project:
  1. `npx -y create-gato-app@0.3.19 "$RUNNER_TEMP/old" --kit-version 0.59.0 --yes --skip-install --no-git
     --modules audit-logs,api-keys,uploads,encryption,legal,jobs`, then `git init`, `git add -A`, `git commit`;
     assert `.wa/kit.json` exists (a baseline that fails loudly if the published 0.3.19 changes behaviour).
  2. Make the checkout a target: a temporary clone of `$GITHUB_WORKSPACE` with `kit/kit.json` set to the next minor
     (`node kit/release/set-kit-version.mjs <next>` and a commit), because on a pull request the checkout still says
     0.59.0 and `update` would report "already on".
  3. `node "$TARGET/.gato/bin/gato.mjs" update <next> --from-source "$TARGET" --source
     https://github.com/webamigos/gatojs.git --no-install` (the base `v0.59.0` comes from GitHub).
  4. Assert: `.gato/state.json` with `gatoFormat` 13, no `.wa/`, `git check-ignore` as in 6.2, M8 printed nothing.
  5. `git add -A && git commit`, `npm install`, `npm run gato -- generate && git diff --exit-code`,
     `npm run --silent gato -- doctor --files` prints `GatoJS files: no changes`, `npm run typecheck`, `npm test`,
     `npm run build`.
  6. Run `update <next>` again: `Project is already on GatoJS <next>`, no diff.
  The job pins 0.3.19 and 0.59.0 on purpose; it stays until the owner drops `.wa/` support (open question 3).
- Existing CI steps change paths: `kit.yml` bundle check `git diff --exit-code -- .gato/bin/gato.mjs`, `gato state
  sync && gato generate`, `test -f …/.gato/state.json`, the invoices fixture writes `.gato/state.json`;
  `create-gato-app/scripts/smoke-pack.sh` checks `.gato/state.json`.

## 12. Phased plan outline

Work on an integration branch `feat/gato-rename`; each task is a pull request into it, run through the `gato-task`
flow; one merge to `main` gives one kit release (open question 10). Each task keeps `npm run verify` green.

### T1: migration steps as pure functions (gato-cli, not wired)

`packages/gato-cli/src/migrate/` with M1 to M5 and the 8.4 resolver as pure functions over file contents, plus M8's
scanner.
**Behaviours:** the literal cases of 11.2 for M1 to M5 and 8.4.
**Mutations to kill:** M2 rewriting an unknown region name; M2 rewriting prose outside region files; M3 replacing
`wa` inside another word (`swap`); M4 adding an absent entry; M5 dropping neighbouring lines; the resolver preferring
the untracked file; idempotence broken by a second pass.

### T2: CLI reads and writes both layouts (transitional, gato-cli only)

A `layout` module: the CLI reads `.gato/state.json` or `.wa/kit.json`, renders regions with the prefix the file
already has, keeps writing the layout it found. Bundle output moves to `.gato/bin/gato.mjs`, and `.wa/bin/wa.mjs`
stays as a second output until T3. Lets T3 switch the kit with CI green.
**Behaviours:** generate on a `wa:` fixture keeps `wa:`; on a `gato:` fixture writes `gato:`; a file with both
prefixes for one region stops; `stripRegions` pairs only same-prefix markers.
**Mutations to kill:** pairing a `wa:` start with a `gato:` end; preferring `.wa/kit.json` when both exist.

### T3: the kit switches (no CLI logic change)

Move `.wa/kit.json` → `.gato/state.json` (new keys, `kitFormat` 13 in `kit/kit.json`), drop the `.wa/` bundle
output, rewrite the ten region files, `package.json`, `.gitignore`, `kitOnly`, `core.json`, `.prettierignore`,
`eslint.config.mjs`, `.claude/settings.json`, `.claude/hooks/protect-gato-files.mjs` and test,
`scripts/lib/architecture/*`, `scripts/kit/sync-manifest-deps.ts`, `src/__tests__/*`, workflows, `release.config.mjs`
(`node .gato/bin/gato.mjs state sync`, asset `.gato/state.json`), `kit/egress-check/src/run.mts`,
`create-gato-app` `wizard.ts` and `smoke-pack.sh`; regenerate. `core` minor.
**Behaviours:** a project assembled from the checkout has `.gato/state.json` and `.gato/bin/gato.mjs` and no `.wa/`;
`git check-ignore` as in 6.2; the hook blocks an edit of a Gato file using `.gato/state.json`.
**Mutations to kill:** `.gato/**` left in `kitOnly`; the hook reading the old path; `postinstall` pointing at the old
bundle.

### T4: hard switch and migration wired into `update`

Remove the transitional reading from T2 (legacy only in `src/migrate/`), the legacy-layout error of 7.2, format rules
of 7.3, the overlay and transaction of 8.2, M6 to M8, the new undo hint.
**Behaviours:** the end-to-end fixture of 11.2; every non-update command on a `.wa/` project prints the 7.2 message;
`update` to a format-12 target stops with the 9 message.
**Mutations to kill:** migration writing before `assertCleanTree`; rollback forgetting `.wa/kit.json`; the overlay
ignored by the planner; M7 skipped; dry run writing.

### T5: the "kit" names

Rows 10 to 20: `state sync`, `--source`, `--from-source`, `GATO_SOURCE`, messages, identifiers, temp prefixes,
`DEFAULT_GATO_REPO`; `create-gato-app` `--source`, `--gato-version` (and aliases if question 4 says so), its usage
and messages; the delegation contract test (7.6).
**Behaviours:** `gato update 1.0.0 --kit x` → `Unknown option: --kit`; `GATO_KIT_SOURCE` set and `GATO_SOURCE` unset →
the state's repo is used; usage lists `state sync`.
**Mutations to kill:** `WA_KIT_SOURCE` fallback kept; `--from-source` not passed by delegation.

### T6: living documents and ADR-80

`AGENTS.md` (including the region list at lines 125-129, which today omits `ci-integration` and `workspaces`),
`CLAUDE.md`, `README.md` (seed), `.agents/skills/*`, `.github` templates, `SECURITY.md`, `CONTRIBUTING.md`,
`kit/README.md`, `kit/CLAUDE.md`, `docs/self-hosting.md`, `docs/17-*`, `docs/18-*`, both package READMEs, ADR-80 and
its index row. No test (documentation), but the legacy-name check of T7 must pass.

### T7: guards

The legacy-name check, the `.gitignore` architecture test, the `migrate-0-59` CI job (11.3).
**Behaviours:** a planted `npm run wa` in a living file fails the check with its path; the same line in
`docs/plans/` passes.
**Mutations to kill:** allowlist matching by substring (`docs/plansX`); the check skipping untracked-but-added files.

### T8: release

Versions (13.2), the `create-gato-app` pin, release note, merge `feat/gato-rename` to `main`, publish the packages
(staged approval), then the `gatojs-docs` pull request (13.3).

## 13. Docs, ADRs, versions

### 13.1 ADR

Numbers already claimed: ADR-73 to ADR-76 (jobs), ADR-77 (MCP), ADR-78 (`TARGET_ENV`) and ADR-79 (dev console, its
spec section 14). This change takes **ADR-80**: "The project's GatoJS files live in a tracked `.gato/` directory, the
CLI and its regions are named `gato`, and `gato update` migrates a `.wa/` project once". Status
`Accepted (partly supersedes ADR-28)`: the bundle path of ADR-28 changes. It states that ADR-02, 03, 04, 28, 33, 34,
35, 45, 47 and 59 keep their old spellings and read as the new names. Rejected alternatives: a dual-read CLI with no
end date; renaming `kit/` and `kitFormat` in `kit/kit.json` (5.2); `.gato/` fully ignored with the state elsewhere.
Enforcement: the legacy-name check, the `.gitignore` test, the `migrate-0-59` job. If another lane merges an ADR with
that number first, the second to merge renumbers (`docs/adrs/README.md`).

### 13.2 Versions

Expected on `main` at `df9cf82`; take the next free ones at merge time.

| Package | Now | After | Why |
| --- | --- | --- | --- |
| kit (`kit/kit.json` `version`) | 0.59.0 | 0.60.0 | semantic-release; a `feat!:` commit is a minor (`releaseRules` `breaking: true → minor`) |
| `kitFormat` | 12 | 13 | new state path, keys, regions, bundle |
| `core` (`kit/modules/core.json`) | 0.49.0 | 0.50.0 | core files change |
| `jobs` | 0.3.0 | 0.3.0, or a minor if T9 lands first (10.1) | `docker/worker.Dockerfile` markers |
| `gato-cli` | 0.20.0 | 0.21.0 | new format, renamed command and flags |
| `create-gato-app` | 0.3.19 | 0.4.0 | renamed flags; pins `gato-cli` 0.21.0 exactly |

### 13.3 Release note (outline) and docs site

Release note for GatoJS 0.60.0, `gato-cli` 0.21.0, `create-gato-app` 0.4.0:

- What changed: the table of section 4 (decided rows and the owner's answers).
- Migrating: `npx gato-cli@latest update 0.60.0`, commit; what the migration does (8.3); what to check (M8 output,
  `npm run gato -- doctor --files`); the undo line.
- Breaking: `npm run wa` is gone; `--kit` → `--source`, `--kit-version` → `--gato-version`; `GATO_KIT_SOURCE` →
  `GATO_SOURCE`; `create-gato-app` ≤ 0.3.19 cannot create 0.60.0 or later (use `npx create-gato-app@latest`).
- For contributors: `gato state sync`, the bundle path, the legacy-name check.

`webamigos/gatojs-docs` pages to update (39, `origin/main` `abb9660`, matches in brackets):

- CLI: `cli/overview` (17), `cli/update` (26, plus a "Migrating a `.wa/` project" section), `cli/create` (16),
  `cli/exit-codes` (16), `cli/kit-source` (15, rename to `cli/source` with a redirect), `cli/eject` (13), `cli/add`
  (12), `cli/kit-json` (12, rename to `cli/state-json` with a redirect), `cli/generate` (11), `cli/create-gato-app`
  (8), `cli/remove` (8), `cli/doctor` (7), `cli/list` (6).
- Concepts and guides: `concepts/module-registry` (17), `concepts/extension-points` (2), `concepts/architecture` (1),
  `guides/working-with-the-kit` (12, consider renaming the page), `guides/build-a-feature` (11), `guides/ai-agents`
  (8), `guides/finish-a-feature` (5), `guides/i18n` (4), `guides/database-and-migrations` (2), `guides/code-patterns`
  (1), `guides/testing` (1).
- Contributing: `contributing/kit-repository` (22), `contributing/new-kit-module` (7), `contributing/releases` (5),
  `contributing/overview` (4).
- Other: `release-notes` (11, new entry; old entries stay), `project-structure` (6), `installation` (5),
  `configuration/environment-variables` (5), `deployment/ci` (5), `modules/overview` (5), `deployment/docker` (2),
  `known-limitations` (2), `modules/api-keys` (1), `modules/audit-logs` (1), `AGENTS.md` (2), `README.md` (1).

`webamigos/gatojs-website`: no change found.

## 14. Open questions

1. **Names for the "kit" terms** (section 4, rows 6 to 21): `gatoVersion`, `gatoRepo`, `gatoFormat`; `gato state
   sync`; `--source` and `--from-source`; `GATO_SOURCE`; `create-gato-app --source` and `--gato-version`; "GatoJS
   module" for "kit module". Confirm or replace each.
2. **Does the repository-internal `kit/` directory, `kit/kit.json` and `kitOnly` move now?** Recommendation: no
   (5.2): old tags are read as merge bases forever, and renaming `kitFormat` or `kitOnly` in `kit/kit.json` turns the
   old CLIs' clean format error into a broken project or a Zod error. Revisit before 1.0 if at all.
3. **Does `npm run wa` keep working as a deprecated alias for one release, despite the hard switch?** Options:
   (a) no (recommended while no `.wa/` project exists); (b) the migration keeps a `"wa"` script that prints a
   deprecation line and runs the new bundle, removed in the next minor; (c) a forwarding shim `.wa/bin/wa.mjs` kept
   only in the GatoJS repository (`kitOnly`), so that an old project's `npm run wa -- update <new>` (which delegates
   to `<clone>/.wa/bin/wa.mjs`, 7.6) reaches the new bundle with `--from-kit`/`--kit` translated. (c) is the only
   option that makes the old CLI's own update path work. Recommendation: (a), and (c) if a real `.wa/` project
   appears before the release. Also: how long does the `migrate-0-59` job and the migration code stay?
4. **Do `create-gato-app` flags get aliases?** Recommendation: yes, `--kit` and `--kit-version` accepted for 0.4.x
   with one stderr line naming the new flag, removed in 0.5.0, because the public entry point is in READMEs and CI
   snippets; `gato-cli` gets none (hard switch).
5. **`.gitignore` form:** the allowlist of 6.1 (recommended) or the single line `/.gato/phase`?
6. **Placeholders** `WA App`, `wa-app`, `wa_app`: rename to `Gato App`, `gato-app`, `gato_app` in a separate
   follow-up (recommended), in this change, or never?
7. **Workflow files** `kit.yml`, `kit-mutation.yml`: keep (recommended; display names already say GatoJS) or rename
   to `gatojs.yml`, `gatojs-mutation.yml`?
8. **Hand edits of `.gato/state.json`:** should the `protect-gato-files` hook ask before an agent edits it? Today
   `.wa/kit.json` is unguarded, and `projectModules` entries are added by hand (skill `gato-new-module`), so a block
   would get in the way; an `ask` might not.
9. **Order with jobs T9:** the rename first (recommended, 10.1) or T9 first?
10. **Integration branch** `feat/gato-rename` with one merge to `main` (recommended), or task-by-task merges to
    `main` with `[no release]` in the subjects until the last one?
11. **`docs/specs/` and `docs/lessons.md`:** historical like plans and ADRs (this spec assumes so), or living?
