# Renaming `wa` and `kit` names to `gato`

Status: **implemented** (#173, #174, #178-#192, #311; ADR-80; released as GatoJS 0.60.0); the compatibility stubs were removed in #311. Checked 2026-12-11.

Date: 2026-12-01, against `main` at `df9cf82` (GatoJS `0.59.0`, `kitFormat` 12, `core` 0.49.0, `gato-cli` 0.20.0,
`create-gato-app` 0.3.19). Drafted by an agent for Patryk. **Status: decided.** The owner's brief and
the owner's answers to the first draft's eleven questions and the second draft's three (all 2026-12-01) are recorded in
section 2; no question is open (section 14). No plan file yet; section 12 is the outline the plan will expand.

Owner's brief (Patryk, 2026-12-01): finish the move from the working name `wa-kit` to GatoJS. The project state file,
the bundled CLI, the npm alias and the generated region markers still say `wa`; state keys, CLI commands, flags and
messages still say `kit`. Rename them in one change, with a hard switch in the CLI and a one-time migration in
`gato update`. Historical documents stay as written; living documents are updated; a new ADR records the change.
Revision the same day: the repository-internal `kit` names move too (a hybrid), with compatibility stubs at the old
paths so that old CLIs stop with their own clean error instead of building a broken project.

Sources read for this spec (all on `main` at `df9cf82` unless stated):

- `CLAUDE.md`, `AGENTS.md`, `kit/CLAUDE.md`, `kit/README.md`, `docs/adrs/README.md` (index, numbering rule), ADR-28,
  ADR-47, ADR-59; `docs/specs/2026-11-29-dev-console.md` (format, section 14 for ADR numbers),
  `docs/specs/2026-11-21-gato-cli-design.md` (section 12, open question 1: "`.gato/` and `gato:*` before the first
  public release"), `docs/plans/2026-11-28-jobs-module.md` (T3, T9, the `kitFormat` rule).
- `packages/gato-cli/`: `bundle.mjs`, `package.json`, `src/{bin,cli,args}.ts`, `src/manifest/{kit-state,schema}.ts`,
  `src/kit/{kit-config,kit-format,source,files,ownership}.ts`,
  `src/commands/{create,update,kit-sync,eject,doctor,add,list}.ts`,
  `src/generate/{regions,targets,index,registry,extension-points}.ts`, `src/assemble/{hash,package-json}.ts`,
  `src/update/{plan,merge,snapshot}.ts`, `src/process/runner.ts`, `README.md`; the same files at `5f13525` (the commit
  that set `gato-cli` 0.2.2, the shape of 0.2.x) and at `951f05b` (where `kit-format.ts` and `kitFormat` first appear,
  `gato-cli` 0.3.0).
- `packages/create-gato-app/`: `package.json`, `src/{args,cli,delegate,gato-bin,wizard,github,kit-download,
  kit-modules}.ts`, `scripts/smoke-pack.sh`, `README.md`.
- `.wa/kit.json`, `kit/kit.json`, `kit/modules/core.json`, `kit/release/{release.config.mjs,set-kit-version.mjs}`,
  `kit/egress-check/src/run.mts`, `scripts/kit/sync-manifest-deps.ts`, `scripts/lib/architecture/*.ts`,
  `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `.dockerignore`, `.prettierignore`,
  `eslint.config.mjs`, `Dockerfile`, `.claude/settings.json`, `.claude/hooks/{protect-gato-files,protect-tests}.mjs`
  and their tests, `.agents/skills/*/SKILL.md`,
  `.github/workflows/{kit,kit-mutation,ci,mutation,packages,release,egress-check}.yml`, the
  `src/__tests__/architecture/` tests that name `.wa/`, `wa:` or `kit/`.
- npm registry (2026-12-01): published `gato-cli` versions `0.0.1, 0.2.2, 0.2.3, 0.3.0, 0.4.0, 0.7.0, 0.9.0, 0.14.0,
  0.16.0, 0.19.0, 0.20.0`; `create-gato-app` `0.0.1, 0.1.1, 0.1.2, 0.2.0, 0.3.1, 0.3.4, 0.3.7, 0.3.12, 0.3.15, 0.3.18,
  0.3.19`; `create-gato-app` 0.1.1 and 0.1.2 pin `gato-cli` 0.2.2 and 0.2.3, 0.2.0 pins 0.3.0, 0.3.19 pins 0.20.0.
- Branches `origin/feat/gato-auth-plugins-array`, `origin/feat/mcp-request-principal` (paused MCP lane, 2026-11-28).
- `webamigos/gatojs-docs` at `origin/main` `abb9660` (page list in 13.3); `webamigos/gatojs-website` at `origin/main`
  (no matches).

Counts come from `git grep -P` on `main` at `df9cf82`. "Living" means every tracked file outside the historical set of
decision 5.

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
  and messages ("Specify the kit version", "Target kit has version …") say `kit`;
- contributors meet `kit/`, `kit/kit.json`, `kitOnly`, `kit/modules/*.json`, `scripts/kit/` and the workflows
  `kit.yml`, `kit-mutation.yml`.

The gato-cli design spec deferred the rename "before the first public release" (`2026-11-21-gato-cli-design.md`,
section 12, question 1). Every in-flight lane writes "existing spellings stay until the rename plan" (jobs plan line
88, dev console spec, front matter). This spec is that plan's design.

## 2. Decisions

### 2.1 Owner's brief (2026-12-01)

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
   `gato-cli` and `create-gato-app`, user-facing messages.
5. **Documents:** historical documents (`docs/plans/`, `docs/adrs/`, `docs/lessons/`, `docs/notes/`) stay as written.
   Living documents (`AGENTS.md`, `CLAUDE.md`, `README.md`, `.agents/skills/`, `.claude/hooks/` and `.claude/agents/`,
   `docs/self-hosting.md` and the other current guides) are updated. A new ADR records the change: **ADR-80** (13.1).

### 2.2 Owner's answers to the first draft (2026-12-01)

6. **Project-facing "kit" names** (first-draft question 1), accepted as proposed: state keys `gatoVersion`,
   `gatoRepo`, `gatoFormat`; `gato state sync`; `--source` and `--from-source`; `GATO_SOURCE`;
   `create-gato-app --source` and `--gato-version`; "GatoJS module" for "kit module".
7. **Repository-internal names move now too** (question 2), a hybrid: the `kit/` directory, `kit/kit.json`, `kitOnly`,
   `kit/modules/*.json` and the rest of section 5 get `gato` names in this change, and `gato-cli` and
   `create-gato-app` that read the new names are published in the same release. **Compatibility stubs** stay at the old
   paths in every new tag so that old CLIs stop with their own "update gato-cli" error (section 9). The exact new
   names are decision 17.
8. **No `npm run wa` alias** (question 3). The `.wa/bin/wa.mjs` file that section 9 keeps in the GatoJS repository is
   not an alias: it never reaches a project and only prints an error.
9. **`create-gato-app` flag aliases** (question 4): `--kit` and `--kit-version` are accepted in 0.4.x with one stderr
   line naming the new flag, and removed in 0.5.0. `gato-cli` gets no aliases.
10. **`.gitignore` form** (question 5): the allowlist of 6.1.
11. **Placeholders** `WA App`, `wa-app`, `wa_app` (question 6): renamed in a separate follow-up, not here.
12. **Workflow files** (question 7): renamed with the repository-internal names (row 28, decision 17).
13. **Hand edits of `.gato/state.json`** (question 8): the `protect-gato-files` hook **asks** before an agent edits it
    (6.1).
14. **Order with jobs T9** (question 9): the rename lands first (10.1).
15. **Integration branch** (question 10): `feat/gato-rename`, task pull requests into it, one merge to `main`.
16. **`docs/specs/` and `docs/lessons.md`** (question 11): historical, like plans and ADRs.

### 2.3 Owner's answers to the second draft (2026-12-01)

17. **Repository-internal names** (second-draft question 1), confirmed as proposed in section 4, rows 21 to 28:
    `gato/` for `kit/`, `gato/gato.json`, `gatoOnly` (not `repoOnly`), `gatoFormat` in `gato/gato.json`,
    `gato/modules/*.json`, `gato/release/` with `set-gato-version.mjs`, `gato/egress-check/`, `scripts/gato/`, gato-cli
    `src/source/` with the `Source*` identifiers, create-gato-app `source-*.ts`, workflows `gatojs.yml` and
    `gatojs-mutation.yml`.
18. **The compatibility stubs stay until 1.0** (question 2): `kit/kit.json`, `kit/modules/*.json`, `.wa/bin/wa.mjs`,
    the `old-clis-stop` and `migrate-0-59` CI jobs and the `.wa/` migration code.
19. **The error-only `.wa/bin/wa.mjs` stub is confirmed** (question 3): it lives only in the GatoJS repository, never
    reaches a project and is not an alias (decision 8 stands).

## 3. Inventory

Pattern for the totals: `\.wa/`, `npm run wa`, `wa:<name>:start|end`, `wa:*`, `wa <command>`, `kitFormat`,
`kitVersion`, `kitRepo`, `kit sync`, `kitOnly`, `kit.json`, `--kit`, `--kit-version`, `--from-kit`,
`GATO_KIT_SOURCE`/`WA_KIT_SOURCE`. Totals: **164 living files (1,442 lines)** and **117 historical files
(1,366 lines)**. Repository-internal paths (`kit/…`, `scripts/kit/`, the workflow names) add the files of 3.5.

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
| `kitOnly`                                    |           23 |           49 |               24 |

### 3.2 Living files by area

| Area | Files / lines | Files |
| --- | ---: | --- |
| `.wa/` itself | 2 / 83 | `.wa/kit.json`, `.wa/bin/wa.mjs` (built, 72 hits) |
| gato-cli source, README, bundle step | 18 / 103 | `bundle.mjs` (output `../../.wa/bin/wa.mjs`, `CLI_NAME` `wa`/`gato`); `src/bin.ts` (`kit` subcommand, "Updated .wa/kit.json", temp prefixes `wa-list-`, `wa-eject-`); `src/cli.ts` (`CliName = "gato" \| "wa"`, usage, `commandPrefix` → `npm run wa --`, `GATO_KIT_SOURCE`/`WA_KIT_SOURCE`); `src/args.ts` (`--kit`, `--from-kit`, "Specify the kit version", "Only wa doctor --files …"); `src/manifest/kit-state.ts` (`KIT_STATE_PATH`, "No .wa/kit.json in …"); `src/manifest/schema.ts` (`kitVersion`, `kitRepo`, `kitFormat`, `DEFAULT_KIT_REPO = …/wa-kit.git`, default project `WA App`); `src/kit/kit-config.ts`, `kit-format.ts`, `source.ts`, `files.ts`; `src/commands/{create,update,kit-sync,eject,doctor,add}.ts` (messages with `npm run wa --`, `.wa/kit.json`, `wa update`; `update.ts:427` delegates to `<target>/.wa/bin/wa.mjs`; temp prefixes `wa-update-`, `wa-add-`, `wa-merge-`); `src/generate/{regions,targets}.ts` (`wa:` tokens and errors), `registry.ts`, `extension-points.ts` (generated headers); `src/assemble/hash.ts` (`REGION_START = /wa:…:start/`), `package-lock.ts`; `README.md` (21) |
| gato-cli tests and fixtures | 61 / 804 | `src/__tests__/{cli,args,helpers}.test.ts`, `src/commands/__tests__/*` (14 files, `update.test.ts` 69, `create.test.ts` 37, `eject.test.ts` 35, `kit-sync.test.ts` 30, `add.test.ts` 30), `src/generate/__tests__/*` (9 files incl. `regions.test.ts` 36), `src/manifest/__tests__/kit-state.test.ts` (75), `src/kit/__tests__/*` (4), `src/assemble/__tests__/*` (3), `src/update/__tests__/*` (3), `src/doctor/__tests__/files.test.ts`; fixtures `src/__tests__/fixtures/kit/` (has its own `kit/kit.json` and `.wa/bin/wa.mjs`), `kit-bad-name/`, `ownership-*/`, `src/generate/__tests__/fixtures/{minimal,broken-marker}/` (each with `.wa/kit.json` and `wa:` markers) |
| create-gato-app source, README, scripts | 7 / 39 | `src/args.ts` (`--kit`, `--kit-version`, usage "Kit source:", "kit modules besides the core"), `src/wizard.ts:280` (reads `.wa/kit.json` → `kitVersion` for the first commit message), `src/github.ts` ("pass --kit <path>"), `src/cli.ts` ("Downloading GatoJS kit v…"), `src/delegate.ts` (`--kit=` to `gato create`), `scripts/smoke-pack.sh` (`test -f "$app/.wa/kit.json"`), `README.md`; also `src/kit-modules.ts` (reads `kit/modules`, 3.5) |
| create-gato-app tests | 6 / 147 | `src/__tests__/{args,cli,delegate,github,questions}.test.ts`, `kit-fixture.ts` (`wa:services` markers) |
| Region files (kit's own, shipped) | 10 / 20 | `prisma/schema/auth.prisma`, `prisma/schema/organizations.prisma` (`// wa:relations`), `.env.example`, `.env.selfhost.example` (`# wa:modules`), `docker-compose.yml`, `docker-compose.selfhost.yml` (`# wa:services`), `.github/workflows/ci.yml`, `.github/workflows/mutation.yml` (`# wa:ci-integration`), `Dockerfile` (`# wa:workspaces`); `docker/worker.Dockerfile` is a region target (`targets.ts:180`) but does not exist yet (jobs T9) |
| Other root files | 7 / 40 | `package.json` (scripts `wa`, `postinstall`, `verify`), `AGENTS.md` (22), `CLAUDE.md` (3), `README.md` (seed, Polish, 10, still says `wa-kit`), `SECURITY.md`, `CONTRIBUTING.md`, `EXTENSION_POINTS.md` (generated), `.prettierignore` (`.wa/bin`, `.wa/kit.json`), `eslint.config.mjs` (`.wa/**`) |
| `.claude/` | 3 / 20 | `hooks/protect-gato-files.mjs` (`STATE_FILE`, two messages with `npm run wa --`), `hooks/protect-gato-files.test.mjs` (14), `settings.json` (two allow entries, `SessionStart` command) |
| `.agents/skills/` | 4 / 19 | `gato-code-review`, `gato-extend`, `gato-new-module`, `gato-upgrade-dependency` |
| Workflows | 5 / 24 | `kit.yml` (bundle check `git diff -- .wa/bin/wa.mjs`, `kit sync`, create with `node .wa/bin/wa.mjs create`, `test -f …/.wa/kit.json`, the invoices fixture writes `.wa/kit.json`, `npm run --silent wa -- doctor --files`), `ci.yml` (`npm run wa -- generate`, region), `mutation.yml` (region), `packages.yml` (message), `release.yml` |
| `.github/` templates | 2 / 3 | `PULL_REQUEST_TEMPLATE.md`, `ISSUE_TEMPLATE/bug_report.md` ("`kitVersion` in `.wa/kit.json`") |
| `scripts/` | 6 / 11 | `scripts/kit/sync-manifest-deps.ts` (spawns `.wa/bin/wa.mjs`), `scripts/kit/__tests__/run-manifest-sync.test.ts`, `scripts/lib/architecture/{module-entry-points,selfhost}.ts` (read `.wa/kit.json`), `workspaces.ts` (`wa:workspaces` tokens), `extension-points.ts` |
| `src/` tests | 16 / 59 | `src/__tests__/architecture/{agent-skills-layout,dockerfile-installs-every-workspace,documented-commands-exist,env-example-passes-validation,extension-points-exist,module-entry-points-check-enabled,one-test-runner-for-every-workspace,seed-files-are-declared,selfhost-stack,target-env-defaults,target-env-is-the-only-environment-switch}.test.ts`, `src/__tests__/{env-example,instrumentation,theme-css}.test.ts`, `src/features/uploads/__tests__/env-example.test.ts`, `src/features/legal/content/__tests__/content.test.tsx`, `src/features/api-keys/services/__tests__/authenticate-api-key.test.ts` (`WA_APP_LIVE_ABC`, placeholder-derived, decision 11) |
| Generated files | 7 / 7 | `src/{modules,modules.client,modules.data,server-registry,extension-points}.generated.ts`, `src/i18n/locales.generated.ts`, `EXTENSION_POINTS.md` (header only; regenerated) |
| `kit/` (repository-internal) | 8 / 54 | `kit/kit.json` (`kitFormat`, `kitOnly` incl. `.gato/**` and `.wa/kit.json`), `kit/modules/core.json` (`.wa/bin/wa.mjs` in `files`), `kit/release/release.config.mjs` (`node .wa/bin/wa.mjs kit sync`, asset `.wa/kit.json`), `kit/release/set-kit-version.mjs` and its test, `kit/egress-check/src/run.mts:257` (reads `.wa/kit.json`), `kit/README.md` (23, still says `create-wa-app`, `webamigos/wa-kit`), `kit/CLAUDE.md` (14, Polish) |
| Living docs | 3 / 9 | `docs/self-hosting.md`, `docs/17-encryption-module.md`, `docs/18-legal-module.md` |

### 3.3 Historical files (stay as written, decisions 5 and 16)

`docs/plans/` 41 files (594 lines), `docs/adrs/` 40 (175), `docs/specs/` 17 (251), `docs/lessons/` 11 (26),
`docs/notes/` 8 (320, of which 250 in `docs/notes/2026-10-30-docs-part-2-cli-draft/`), and the catalog
`docs/lessons.md`. They describe what was true when written. ADR-80 states once that names in ADR-02, 03, 04, 28, 33,
34, 35, 45, 47 and 59 read as the new names (13.1); the ADRs themselves are not edited (`docs/adrs/README.md`, "An
ADR is not edited after it is accepted").

### 3.4 Outside this repository

- `webamigos/gatojs-docs` (`origin/main` `abb9660`): 39 pages match (13.3).
- `webamigos/gatojs-website` (`origin/main`): no matches.

### 3.5 Repository-internal paths (decision 7)

Pattern: `kit/kit.json`, `kit/modules`, `kit/release`, `kit/egress-check`, `kit/CLAUDE.md`, `kit/README.md`,
`kit/**`, `scripts/kit/`, `kit.yml`, `kit-mutation`. **65 living files, 234 lines.** The largest:
`scripts/kit/__tests__/run-manifest-sync.test.ts` (18), `kit/CLAUDE.md` (18),
`packages/gato-cli/src/kit/__tests__/kit-config.test.ts` (15),
`src/__tests__/architecture/seed-files-are-declared.test.ts` (11), `scripts/kit/__tests__/manifest-deps.test.ts`
(10), `packages/gato-cli/src/commands/__tests__/update.test.ts` (10),
`packages/create-gato-app/src/__tests__/kit-modules.test.ts` (8), `kit/README.md` (8),
`.github/workflows/egress-check.yml` (8), `src/__tests__/architecture/third-party-telemetry-stays-off.test.ts` (7),
`docs/self-hosting.md` (6), `.github/workflows/release.yml` (6: `require('./kit/kit.json').version` at lines 48 and
64, `kit/release` paths). Configuration files that exclude the directory: `tsconfig.json:39` (`"kit/**"`),
`vitest.config.ts:43` (`"kit/**"`), `.dockerignore` (`kit`). Directories that move: `kit/` (with `modules/`,
`release/`, `egress-check/`), `scripts/kit/`, `packages/gato-cli/src/kit/`; files that move: `kit/kit.json`,
`.github/workflows/kit.yml`, `kit-mutation.yml`, `packages/create-gato-app/src/kit-{download,modules,version,engines}.ts`.

## 4. Rename table

"Facing": **P** = a project or its developer sees it; **R** = only the GatoJS repository and its CI see it.
"Status": **D** = decided (section 2). Every row is decided.

| # | Old | New | Where it appears | Facing | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | `.wa/kit.json` | `.gato/state.json` | CLI (`KIT_STATE_PATH`), hook `protect-gato-files`, `scripts/lib/architecture/`, `src/__tests__/`, `create-gato-app` `wizard.ts`, `kit.yml`, `release.config.mjs`, egress check, docs | P | D |
| 2 | `.wa/bin/wa.mjs` | `.gato/bin/gato.mjs` (plus an error-only stub at the old path in the GatoJS repository, 9.2) | `bundle.mjs`, `kit/modules/core.json` `files`, `package.json`, `.claude/settings.json`, `release.config.mjs`, `scripts/kit/sync-manifest-deps.ts`, `kit.yml`, `update.ts` delegation | P | D |
| 3 | script `wa`, `npm run wa --` | script `gato`, `npm run gato --` | `package.json` (`wa`, `postinstall`, `verify`), messages, generated headers, docs, `.claude/settings.json` allow list | P | D |
| 4 | `wa:<name>:start/end` | `gato:<name>:start/end` | 10 region files, `regions.ts`, `targets.ts`, `hash.ts`, `scripts/lib/architecture/workspaces.ts`, tests, docs | P | D |
| 5 | `.gitignore` line `.gato/` | `/.gato/*`, `!/.gato/state.json`, `!/.gato/bin/`, `/.gato/bin/*`, `!/.gato/bin/gato.mjs` | `.gitignore` (a core file) | P | D |
| 6 | state key `kitVersion` | `gatoVersion` | `.gato/state.json`, schema, every reader, issue template, `SECURITY.md` | P | D |
| 7 | state key `kitRepo` | `gatoRepo` | `.gato/state.json`, schema, `source.ts` | P | D |
| 8 | state key `kitFormat` | `gatoFormat` | `.gato/state.json`, schema, `kit-format.ts`, `EXTENSION_POINTS.md` text, skill `gato-extend` | P | D |
| 9 | `wa kit sync` / `gato kit sync` | `gato state sync` | `cli.ts`, `bin.ts`, `commands/kit-sync.ts`, `kit.yml`, `release.config.mjs`, `CONTRIBUTING.md`, PR template, `kit/README.md` | P (listed in `gato help`; works only in a GatoJS checkout) | D |
| 10 | `--kit <path\|url>` (`create`, `add`, `list`, `update`, `eject --undo`) | `--source <path\|url>` | `args.ts`, `cli.ts` usage, README, docs | P | D |
| 11 | `--from-kit <dir>` (internal, passed by delegation) | `--from-source <dir>` | `args.ts`, `update.ts:430` | P (hidden) | D |
| 12 | `GATO_KIT_SOURCE`, fallback `WA_KIT_SOURCE` | `GATO_SOURCE`, no fallback | `cli.ts:97`, usage, docs | P | D |
| 13 | `create-gato-app --kit <path>` | `--source <path>`; `--kit` accepted in 0.4.x with a stderr line, removed in 0.5.0 | `create-gato-app/src/args.ts`, `github.ts` messages, `smoke-pack.sh`, `packages.yml`, README, docs | P | D |
| 14 | `create-gato-app --kit-version <x.y.z>` | `--gato-version <x.y.z>`; `--kit-version` as for row 13 | same | P | D |
| 15 | messages: "Specify the kit version", "Target kit has version …", "Kit in … has version …", "Invalid kit source", "could not fetch the kit", "This project uses kit format N", "is both a kit module and a project module", "remove only handles kit modules", "Downloading GatoJS kit v…", "kit modules besides the core", "Kit source:" | "Specify the GatoJS version", "Target GatoJS checkout has version …", "GatoJS checkout in … has version …", "Invalid GatoJS source", "could not fetch GatoJS", "This project uses GatoJS format N", "is both a GatoJS module and a project module", "remove only handles GatoJS modules", "Downloading GatoJS v…", "GatoJS modules besides the core", "GatoJS source:" | gato-cli, create-gato-app | P | D |
| 16 | "kit module" (prose) | "GatoJS module" (vs "project module") | `AGENTS.md`, skills, READMEs, docs | P | D |
| 17 | generated header `Run: npm run wa -- generate` | `Run: npm run gato -- generate` | `registry.ts`, `extension-points.ts`, 7 generated files | P | D |
| 18 | `DEFAULT_KIT_REPO = https://github.com/webamigos/wa-kit.git` | `DEFAULT_GATO_REPO = https://github.com/webamigos/gatojs.git` | `manifest/schema.ts:35` | P (default of a state key) | D (follows 7) |
| 19 | `CliName = "gato" \| "wa"` | `CliDistribution = "npm" \| "bundle"`, both named `gato`; prefix `gato` (npm) or `npm run gato --` (bundle) | `cli.ts`, `bin.ts`, `bundle.mjs` | R | D (follows 2, 3) |
| 20 | temp prefixes `wa-list-`, `wa-eject-`, `wa-update-`, `wa-add-`, `wa-merge-`, clone dir `wa-kit` | `gato-…`, `gato` | `bin.ts`, `commands/*.ts`, `merge.ts`, `source.ts:98` | R | D (follows 7) |
| 21 | `kit/` (directory) | `gato/` | repository root; `tsconfig.json:39`, `vitest.config.ts:43`, `.dockerignore`, workflows, docs | R | D (decision 17) |
| 22 | `kit/kit.json` | `gato/gato.json`; a stub stays at `kit/kit.json` (9.2) | CLI, `create-gato-app`, `release.yml`, release scripts, tests | R | D (decision 17) |
| 23 | key `kitOnly` | `gatoOnly` | `gato/gato.json`, `kitConfigSchema`, `files.ts`, `package-lock.ts`, `smoke-pack.sh` | R | D (decision 17) |
| 24 | key `kitFormat` in `kit/kit.json` | `gatoFormat` in `gato/gato.json`; the stub keeps `kitFormat` | `kit-config.ts`, `kit-format.ts` | R | D (decision 17) |
| 25 | `kit/modules/*.json` | `gato/modules/*.json`; stubs stay at `kit/modules/*.json` (9.2) | CLI, `create-gato-app/src/kit-modules.ts`, `scripts/kit/`, tests | R | D (decision 17) |
| 26 | `kit/release/`, `set-kit-version.mjs`, `kit/egress-check/`, `kit/README.md`, `kit/CLAUDE.md`, `scripts/kit/` | `gato/release/`, `set-gato-version.mjs`, `gato/egress-check/`, `gato/README.md`, `gato/CLAUDE.md`, `scripts/gato/` | release, egress check, contributor docs | R | D (decision 17) |
| 27 | gato-cli `src/kit/` (`kit-config.ts`, `kit-format.ts`, `source.ts`, `files.ts`, `ownership.ts`), `KitConfig`, `readKitConfig`, `readKitManifests`, `KitSnapshot`, `readKitSnapshot`, `cloneKitVersion`; `KitState`, `readKitState`, `writeKitState`, `KIT_STATE_PATH`, `kitStateSchema`, `manifest/kit-state.ts`, `commands/kit-sync.ts`; create-gato-app `kit-{download,modules,version,engines}.ts`, `readKitModules` | `src/source/` (`config.ts`, `format.ts`, `fetch.ts`, `files.ts`, `ownership.ts`), `SourceConfig`, `readSourceConfig`, `readSourceManifests`, `SourceSnapshot`, `readSourceSnapshot`, `cloneSourceVersion`; `GatoState`, `readState`, `writeState`, `STATE_PATH`, `stateSchema`, `manifest/state.ts`, `commands/state-sync.ts`; `source-{download,modules,version,engines}.ts`, `readSourceModules` | code identifiers | R | D (decision 17) |
| 28 | `.github/workflows/kit.yml`, `kit-mutation.yml` (concurrency group `kit-mutation-…`, artifact `kit-mutation-report`) | `gatojs.yml`, `gatojs-mutation.yml` (`gatojs-mutation-…`, `gatojs-mutation-report`) | workflows, `gatoOnly`, docs | R | D (decision 17) |
| 29 | placeholders `WA App`, `wa-app`, `wa_app` | follow-up (decision 11) | 79 living files | R | D (not here) |

## 5. Project-facing and repository-internal names

### 5.1 The rule

A name is **project-facing** when a GatoJS project contains it after `gato create` or `gato update`, when the project's
developer types it, or when a published CLI prints it. A name is **repository-internal** when only the GatoJS
repository, its CI and its contributors meet it: every path in `kitOnly` (`kit/kit.json:5-33`) never reaches a
project (`assemblableFiles`, `packages/gato-cli/src/kit/files.ts`), and CLI identifiers are not printed.

Both kinds move in this change (decisions 4 and 7). The difference is who else reads them: project-facing names are
read by the project and the developer; repository-internal names are read **by every published CLI, across
versions**, which is why they need the compatibility design of 5.2 and section 9.

### 5.2 Who reads the repository-internal names

- **The new CLI reads old tags.** `gato update` reads the base snapshot from the project's current tag
  (`update.ts:315`, `readKitSnapshot`). After the rename the base of a migration is a tag with `kit/kit.json` and
  `kit/modules/`. The new CLI therefore reads the new path and falls back to the old one (7.3).
- **Old CLIs read new tags.** `create-gato-app` downloads the **highest** tag by default (`github.ts:157`) and 0.3.19
  pins `gato-cli` 0.20.0 exactly; an old project's `npm run wa -- update <new>` clones the new tag. Both read
  `kit/kit.json`, and some read `kit/modules/`. Without stubs at those paths they would fail with
  `No kit/kit.json in … — this is not a GatoJS repository` (`kit-config.ts:30-36`) or a raw `ENOENT`; with a stub that
  only renamed the key `kitFormat`, `kitConfigSchema` would default the format to `1` (`kit-config.ts:11`,
  `.default(1)`; Zod strips the unknown new key) and the old CLI would assemble a broken project. Section 9 designs the
  stubs so that every old reader reaches its own format error, or fails before it writes anything.
- None of these paths reach a project: the new `gatoOnly` lists `gato/**`, the stubs `kit/**` and `.wa/**`.

### 5.3 Placeholders stay for now

`WA App`, `wa-app`, `wa_app` are replaced in every project, but they surface as defaults (database `wa_app`,
`JOBS_PREFIX=wa-app`, the Helm chart name, the `project` default in the state schema). Renaming them touches 79 files,
CI database names (`wa_app_test`, `wa_app_e2e`) and the "no placeholders left" check in `kit.yml:206`. Decision 11
moves them to a follow-up.

## 6. Layout after the change

### 6.1 `.gato/` in a project and in the repository

```
.gato/
├── state.json      tracked; written only by the CLI (was .wa/kit.json)
├── bin/gato.mjs    tracked; the bundled CLI, a core file with a content hash (was .wa/bin/wa.mjs)
└── phase           ignored; the local test lock of the gato-task flow (unchanged)
```

- `.gitignore` (decision 10), replacing `.gato/` at line 12:

  ```
  /.gato/*
  !/.gato/state.json
  !/.gato/bin/
  /.gato/bin/*
  !/.gato/bin/gato.mjs
  ```

  Every future local file under `.gato/` and under `.gato/bin/` stays ignored by default. The directory itself is
  never ignored with `.gato/` (git cannot re-include a file inside an excluded directory); `/.gato/*` ignores its
  entries, and `!/.gato/bin/` re-includes the directory so that `/.gato/bin/*` and `!/.gato/bin/gato.mjs` can apply.
  Checked with `git check-ignore --no-index -v` in an empty repository: `.gato/phase` → ignored by `/.gato/*`,
  `.gato/state.json` → not ignored, `.gato/bin/gato.mjs` → not ignored, `.gato/bin/other.js` → ignored by
  `/.gato/bin/*`, `.gato/tmp/x` → ignored by `/.gato/*`. Without the last two lines `.gato/bin/other.js` is not
  ignored.
- `gatoOnly` in `gato/gato.json` (row 23): `kit/**` and `.wa/**` (the stubs of 9.2), `gato/**`, `scripts/gato/**`,
  `.gato/state.json` (the repository's own state), the renamed workflows, and the rest of today's list. **`.gato/**`
  (today `kit/kit.json:11`) must not stay: it would drop the bundle from every assembled project.**
  `packages/gato-cli/src/kit/__tests__/kit-config.test.ts:46` asserts `.gato/**` today and changes with it.
- `gato/modules/core.json` `files`: `.wa/bin/wa.mjs` → `.gato/bin/gato.mjs`. The `protect-gato-files` hook treats
  the bundle as a Gato file, as today.
- **`.gato/state.json` and the hook** (decision 13): `protect-gato-files.mjs` returns `ask` with the message
  `.gato/state.json is written by the CLI (gato add, remove, update, eject, generate). Edit it by hand only for
  projectModules or ejected reasons.` A hand edit stays possible (the skill `gato-new-module` adds `projectModules`
  entries by hand); a silent agent edit does not.
- `.dockerignore` keeps `.gato` (line 10) and adds `gato` next to `kit`: the image needs neither the CLI, the state
  nor the repository directories (`Dockerfile` runs `npm ci --ignore-scripts`). `.prettierignore` keeps `.gato` and
  drops `.wa/bin`, `.wa/kit.json`. `eslint.config.mjs` keeps `.gato/**` and drops `.wa/**`. `tsconfig.json` and
  `vitest.config.ts` exclude `gato/**` and keep `kit/**` (the stubs).
- `package.json`: `"gato": "node .gato/bin/gato.mjs"`, `postinstall` `node .gato/bin/gato.mjs skills link && prisma
  generate`, `verify` ends with `npm run gato -- doctor --files`.
- `.claude/settings.json`: allow `Bash(npm run gato -- generate)` and `Bash(npm run gato -- doctor --files)`;
  `SessionStart` runs `node .gato/bin/gato.mjs skills link`.

### 6.2 Effect on the test lock and its tests

- `.claude/hooks/protect-tests.mjs` keeps `PHASE_FILE = join(".gato", "phase")`; no code change. Its tests
  (`protect-tests.test.mjs`) do not read `.gitignore` and stay green.
- The lock stays per working copy: ignored, so never committed, and a new worktree starts unlocked, as today.
- Risk: with `.gato/` tracked, a `git add -A` in a copy whose `.gitignore` lacks the new lines would commit
  `.gato/phase`. Guard: a new architecture test runs `git check-ignore --no-index` and asserts `.gato/phase`,
  `.gato/tmp/x` and `.gato/bin/other.js` are ignored while `.gato/state.json` and `.gato/bin/gato.mjs` are not. No test asserts the
  `.gato/` line today (only `agent-skills-layout.test.ts:93` asserts a `.gitignore` line, `/.claude/skills/`).
- `src/__tests__/architecture/agent-workflow-is-shipped.test.ts` asserts `mkdir -p .gato` and `rm .gato/phase` in the
  `gato-task` skill; both stay true.

### 6.3 The repository

```
gato/                 was kit/
├── gato.json         was kit/kit.json (keys version, repo, gatoFormat, gatoOnly, placeholders, …)
├── modules/*.json    was kit/modules/*.json
├── release/          was kit/release/ (set-gato-version.mjs)
├── egress-check/     was kit/egress-check/
├── README.md, CLAUDE.md
kit/                  compatibility stubs only (9.2): kit.json, modules/*.json
.wa/bin/wa.mjs        compatibility stub only (9.2): prints an error, exits 1
scripts/gato/         was scripts/kit/
```

`git mv` keeps history. `gato/` (repository directory) and `.gato/` (project directory) differ by the dot; the
contributor docs say so in their first line.

## 7. CLI changes

### 7.1 Identity and bundle

`bundle.mjs` builds two outputs that differ only in distribution: `.gato/bin/gato.mjs` (bundle) and
`dist/gato.mjs` (npm). `CliIdentity` becomes `{ distribution: "bundle" | "npm", version }` (row 19):

- `commandPrefix`: `npm run gato --` for the bundle, `gato` for npm.
- `createKitDir` (renamed `createSourceDir`): the bundle defaults to its own checkout (`resolve(bundleDir, "../..")`,
  same depth as today); npm still needs `--source`.
- `cliDependency`: unchanged rules keyed on the distribution.

### 7.2 State

- `STATE_PATH = ".gato/state.json"`; `LEGACY_STATE_PATH = ".wa/kit.json"` exists only in `src/migrate/`.
- Keys written in this order: `gatoVersion`, `gatoRepo`, `gatoFormat`, `project`, `locales`, `modules`,
  `projectModules`, `ejected` (today's order with new names, `kit-state.ts:84-93`).
- `readState` on a directory with `.wa/kit.json` and no `.gato/state.json` stops every command except `update` with:
  `This project uses the .wa/ layout of GatoJS 0.59 or older. Migrate it: npx gato-cli@latest update <version>`.
  Without either file: `No .gato/state.json in <dir>; this is not a GatoJS project`.

### 7.3 Reading a GatoJS source (new path, old tags)

`readSourceConfig(dir)` and `readSourceManifests(dir)` replace `readKitConfig` and `readKitManifests`
(`kit-config.ts:26`, `:41`):

1. If `gato/gato.json` exists, read it with the new schema (`version`, `repo`, `gatoFormat`, `gatoOnly`,
   `placeholders`, `placeholderFiles`, `generatedFiles`, `managedFiles`, `seedFiles`) and the manifests from
   `gato/modules/`. The stubs at `kit/` in the same checkout are never read.
2. Else, if `kit/kit.json` exists, read it with the legacy schema (today's `kitConfigSchema`) and map `kitFormat` →
   `gatoFormat`, `kitOnly` → `gatoOnly`; manifests from `kit/modules/`. This is how a tag up to 0.59.x is read.
3. Else: `No gato/gato.json in <dir>; this is not a GatoJS checkout`.

The returned config is the same type either way, so `assemblableFiles`, `readSourceSnapshot` and the planner do not
know which layout a tag had. A legacy config with format 13 or higher is refused (`kit/kit.json` at format 13 is only
ever a stub, and the stub is never read when `gato/gato.json` exists).

### 7.4 Format

- `kitFormat` 12 → `gatoFormat` **13** (next free number at merge; read `gato/gato.json` when the plan starts, because
  the paused MCP branch `feat/gato-auth-plugins-array` also claims a number, 10.2).
- Supported formats of the new CLI: a project state at `.gato/state.json` must be 13; a target source (`create`,
  `update`, `add`, `list`, `eject --undo`) must be 13; a **base** source of `update` may be any of 1 to 13 (it is only
  read as the merge base, through 7.3 step 2 for older tags); a legacy state is accepted only by the migration
  (1 to 12).
- Old CLIs and a new tag or project: section 9.

### 7.5 Regions and hashing

- `replaceRegion`, `renderRegionTarget` and their errors use `gato:` (`missing region gato:modules; add lines with the
  markers gato:modules:start and gato:modules:end`).
- `stripRegions` (`assemble/hash.ts:5`) recognises both `gato:` and `wa:` start tokens, and pairs a start only with an
  end of the same prefix. Reason: `update` hashes and merges the **base** snapshot of an old tag, whose region files
  still carry `wa:` markers (`merge.ts:19-30`, `plan.ts:121`). Without this the base's filled regions would count as
  content and every region file would merge with spurious hunks. Writing never uses `wa:`.
- `scripts/lib/architecture/workspaces.ts` tokens → `gato:workspaces:start/end`.

### 7.6 Commands, flags, environment

`gato state sync` (reads `gato/gato.json` and `gato/modules/`, writes `.gato/state.json`); `--source` on `create`,
`add`, `list`, `update`, `eject --undo`; `--from-source` on `update`; `GATO_SOURCE`. No alias for the old spellings in
`gato-cli` (decision 9); `parseArgs` already rejects an unknown option with `Unknown option: --kit` (`args.ts:51`).

`create-gato-app` 0.4.x (decision 9): `--kit <path>` and `--kit-version <x.y.z>` parse as `--source` and
`--gato-version` and print once to stderr `--kit is deprecated; use --source (removed in create-gato-app 0.5.0)`
(and the same for `--kit-version` → `--gato-version`). Giving both spellings of one option is an error, like giving one
twice today (`SINGLE_USE_OPTIONS`, `args.ts`). It refuses a `--gato-version` below the first format-13 release before
downloading (`GatoJS <v> needs create-gato-app 0.3.19: npx create-gato-app@0.3.19 <dir> --kit-version <v>`), and,
as a second guard, a downloaded or `--source` checkout without `gato/gato.json` with the same message.

### 7.7 Delegation in `update`

`delegateToTarget` (`update.ts:411-449`) runs `node <target>/.wa/bin/wa.mjs update <v> --from-kit … --kit …`. It
becomes `node <target>/.gato/bin/gato.mjs update <v> --from-source … --source …`. These flags are a contract between
CLI versions from now on (a later CLI delegates into a later bundle with them), so a test asserts the delegated argv
literally (12, T5).

## 8. Migration in `gato update`

### 8.1 When it runs

Only in `update`, only through the new CLI, and only towards a target of format 13 or later. The user runs
`npx gato-cli@latest update <version>`. (The project's own `npm run wa -- update` is the old CLI; it stops cleanly at
the stub of 9.2.)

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
   Before planning, `update` also converts the old-format **base** snapshot (the files of the base tag: markers, scripts,
   `.gitignore`) with the same steps, so the three-way merge compares like with like. Kit files migrated by a step that
   have no planner entry are reported as `merged` (T4).
5. `--dry-run` prints the migration steps first ("migrate: move .wa/kit.json to .gato/state.json", …), then the plan,
   and writes nothing.

`assertCleanTree` (`update.ts:70`) runs before anything, as today, so the undo is still `git restore . && git clean
-fd`, plus one line for the migration, because `git clean` skips ignored files and the restored `.gitignore` ignores
`.gato/` again. The CLI prints that line itself and names only the paths **this run created** under `.gato/`, for
example `rm -f .gato/state.json .gato/bin/gato.mjs && rmdir .gato/bin` (`rmdir` leaves a non-empty directory alone).
Nothing else under `.gato/` is removed.

The migration never overwrites an untracked file that it cannot restore:

- `.gato/bin/gato.mjs` already present and untracked: equal to the target's → `UNCHANGED` in `decideAdded`
  (`plan.ts:51-75`), not written and not in the undo line; different → a conflict without content, which
  `update` does not write (`update.ts:355`: only planned files with content or `removed` are written). Either way the
  file stays as it was.
- `.gato/state.json` present and untracked while `.wa/kit.json` is tracked (8.4): before writing, the CLI moves it to
  `.gato/state.json.bak` (ignored by `/.gato/*`) and prints that path; an existing `.bak` stops the update instead of
  being replaced. `git restore` cannot recover an untracked file, so the backup is the only copy, and the undo line
  says to keep it.

### 8.3 Steps

| Step | Detector | Action | Already done |
| --- | --- | --- | --- |
| M1 state | `.wa/kit.json` exists | read it with the legacy schema (`kitVersion`, `kitRepo`, `kitFormat` 1–12); map keys to `gatoVersion`, `gatoRepo`, `gatoFormat`; if `kitRepo` equals the old default `https://github.com/webamigos/wa-kit.git`, write `https://github.com/webamigos/gatojs.git`; the state is written at the end by `nextState` with the target's format | `.wa/kit.json` absent |
| M2 markers | any `REGION_FILES` path (`targets.ts:186`) that exists contains `wa:<name>:start` or `wa:<name>:end` for a known region name (`relations`, `modules`, `services`, `ci-integration`, `workspaces`) | replace exactly those tokens with `gato:<name>:…`; nothing else in the file changes; other files that mention `wa:` in prose are left to the three-way merge | no legacy token in any region file |
| M3 scripts | `package.json` has a `wa` script, or any script value contains `node .wa/bin/wa.mjs` or `npm run wa --` / `npm run --silent wa --` | rename the `wa` script to `gato`; in every script value replace `node .wa/bin/wa.mjs` with `node .gato/bin/gato.mjs` and `npm run wa --` with `npm run gato --` (also with `--silent`). If a `gato` script already exists with another value, stop: `package.json already has a "gato" script; rename it and run update again` | no legacy string in scripts |
| M4 CLI dependency | `devDependencies["gato-cli"]` exists and its range does not include the running CLI's version | set it to `^<running version>`. Without this, `npx gato` in the project keeps running 0.20.x, which looks for `.wa/kit.json`. Today `update` never touches this entry: `withCliDependency` runs only in `create` (`create.ts:162`), and the snapshots' `package.json` do not contain it. `update` never writes `package-lock.json` (the snapshots skip it, `snapshot.ts:55`); the lock is brought in line by the `npm install` that `update` already runs after `generate` unless `--no-install` (`update.ts:391-400`). When M4 changed the entry and that install does not run (`--no-install`, or the conflict and undecided exits, which already print `npm install`), the CLI prints `Run npm install: package.json now asks for gato-cli ^<version> and package-lock.json does not yet`, because `npm ci` refuses a lock that does not match `package.json` | range includes the running version, or no entry |
| M5 gitignore | `.gitignore` has a line `.gato/`, `.gato`, `/.gato/` or `/.gato` | replace it with the five lines of 6.1, in place; if `.gitignore` is missing, nothing (the core `.gitignore` arrives through the plan) | no such line |
| M6 bundle | handled by the plan, not by a step: the base tag lists `.wa/bin/wa.mjs` and the target `.gato/bin/gato.mjs` in `core` `files`, so an unchanged old bundle is `removed` and the new one `added`; a changed old bundle is `needs decision` as for any Gato file. After writing, empty `.wa/bin/` and `.wa/` are removed (`removeEmptyParents`). The stub `.wa/bin/wa.mjs` of the target tag is in `gatoOnly` and never reaches the project | — | — |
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
| present, tracked in `HEAD` | present, untracked | the legacy file wins; the untracked one is moved to `.gato/state.json.bak` (8.2) and then replaced. This is the leftover of an undone migration: `git restore . && git clean -fd` restores `.wa/kit.json` and `.gitignore`, and `git clean` keeps the then-ignored `.gato/state.json` |
| present, untracked | present, tracked | the new file wins; `.wa/kit.json` is removed |
| both tracked and different | | stop: `Both .wa/kit.json and .gato/state.json exist and differ; keep the right one, commit, and run update again` |
| both untracked and different | | stop with an error: neither file is in `HEAD`, so there is no history to tell which one is the project's; the CLI names both paths and asks to keep one, commit it and run `update` again (T1 behaviour) |
| absent | absent | `No .gato/state.json …` (7.2) |

`update` needs git (`assertCleanTree`), so "tracked" is always answerable (`git ls-files --error-unmatch`).

### 8.5 A project that already has `.gato/phase`

The old `.gitignore` ignores the whole `.gato/`, so a project that ran the `gato-task` flow may hold an ignored
`.gato/phase`. The migration does not read, move or delete it. M5 keeps it ignored (it matches `/.gato/*`), the
`protect-tests` hook keeps reading it, and M7 and the architecture test of 6.2 prove both. If the phase says
`implement`, the migration is unaffected: the hook blocks agent `Edit`/`Write` calls, not the CLI. A leftover
`.gato/bin/gato.mjs` from an undone run equal to the target's is `UNCHANGED` in `decideAdded` (`plan.ts:51-75`);
a different one is a conflict, as for any project file on the path of a new kit file.

## 9. Old CLIs against new tags: the compatibility stubs

### 9.1 What old CLIs read, and in which order (verified)

`kitConfigSchema` (`packages/gato-cli/src/kit/kit-config.ts:8-22`, the same in 0.3.0 at `951f05b` and in 0.20.0):

| Field | Required | Default |
| --- | --- | --- |
| `version` | yes, `string().min(1)` | — |
| `repo` | yes, `string().min(1)` | — |
| `kitFormat` | no | `1` |
| `kitOnly` | yes, `string[]` | — |
| `placeholders` | yes, `{ projectName, projectSlug, projectSnake }`, all `string` | — |
| `placeholderFiles`, `generatedFiles`, `managedFiles` | yes, `string[]` | — |
| `seedFiles` | no | `[]` |

`gato-cli` 0.2.2 and 0.2.3 (`5f13525`) have the same schema without `kitFormat` and `seedFiles`, and **no format
check at all** (`kit-format.ts` first appears in 0.3.0, `951f05b`). `readKitConfig` parses with Zod before anything
else, so a stub must pass the schema; the format assert runs on the parsed value afterwards.

`moduleManifestSchema` (`manifest/schema.ts:3-31`) requires `name`, `version` and `description` and defaults the rest;
`readKitManifests` also requires the file name to equal `name` (`kit-config.ts:54-58`). `create-gato-app`'s
`parseKitModule` (`kit-modules.ts:19-35`) requires only a non-empty `name`.

Every path where a published CLI reads a GatoJS checkout:

| Old reader | Reads | Reaches the format check? | With the stubs of 9.2 |
| --- | --- | --- | --- |
| `gato create` ≥ 0.3.0 (incl. through `create-gato-app` ≥ 0.2.0) | `assertKitDir` (`kit/kit.json` exists), `readKitConfig`, then `assertSupportedKitFormat`, then `readKitManifests` (`create.ts:311-314`); `mkdir` of the project comes after (`create.ts:323`) | yes, before `kit/modules` and before any write | stops with `This project uses kit format 13; update gato-cli (npm i -D gato-cli@latest) or run: npx gato-cli@latest update <version>` (`kit-format.ts:7`); no directory is created |
| `create-gato-app` ≤ 0.3.19 wizard | `readKitModules` (`kit/modules/*.json`) **before** it calls `gato create` (`wizard.ts:301-307`); `--modules` is validated against that list (`withRequired`) | not by itself: without `kit/modules/` it fails with a raw `ENOENT` from `readdir`; with only `core.json`, `--modules uploads` fails with `Unknown module "uploads". Available: .` | the stub manifests mirror every module's `name`, `description`, `requires`, so questions and `--modules` behave as on 0.59, then `gato create` stops as in the row above; the wizard prints `Assembling the project failed (gato create exited with 1):` and that error (`wizard.ts:79-83`); the download sits in a temp directory that is removed (`cli.ts:111-112`), and the project directory was only checked, never created |
| `gato create` 0.2.2, 0.2.3 (through `create-gato-app` 0.1.1, 0.1.2) | `readKitConfig`, `readKitManifests`, no format check (`5f13525`, `create.ts:303-304`); then `mkdir`, assembly, `discardAssembly` on any error (`create.ts:313-324`) | **no** | the stub's `kitOnly` is `["**"]`, so `assemblableFiles` excludes every file; `readFile` of the project's `package.json` then fails with `ENOENT` and `discardAssembly` removes the directory. Not a clean message, but nothing is left. The CI job of 11.3 proves it |
| `npm run wa -- update <new>` and `npx gato-cli@≤0.20 update <new>` in an old project | `bundleKitVersion` finds no `kit/kit.json` in the project (`update.ts:476`), so it clones the tag with `cloneKitVersion`, which only checks `config.version === <new>` (`source.ts:50-65`), then `delegateToTarget` runs `node <clone>/.wa/bin/wa.mjs update …` (`update.ts:411-449`). The format check lives only in `update()` inside the delegated bundle (`update.ts:322`) | **no**: the old code never checks the target's format itself | needs two stubs: `kit/kit.json` with the **real** release `version` (else `Kit in … has version …, expected …`), and an error-only `.wa/bin/wa.mjs` (else node's `Cannot find module …/.wa/bin/wa.mjs`). The stub bundle prints `GatoJS <v> moved to the .gato/ layout. Update with the new CLI: npx gato-cli@latest update <v>` and exits 1; the old CLI exits 1 (`update.ts:440-447`). The project is untouched: the clone is in a temp directory and the old CLI wrote nothing before delegating |
| `add`, `list`, `eject --undo` (old CLI, old project) | `resolveKitSource` with the project's version (`source.ts:82-108`): a remote source is cloned at the project's own old tag; a local `--kit` checkout must have `version` equal to the project's | n/a | unaffected by new tags. A local `--kit <new checkout>` stops with `Kit in … has version 0.60.0, the project uses 0.59.0` (`source.ts:102-106`); `list` prints it as `Available: could not fetch the kit (…)` |
| `doctor --files` (old CLI) | the project only | n/a | unaffected |
| `kit sync` (old CLI inside a new checkout) | `readKitConfig`, `readKitManifests`, no format check (`kit-sync.ts:30-31`) | **no** | a contributor running an old npm `gato kit sync` in a new checkout gets an untracked `.wa/kit.json` built from the stubs. Contributor-only and harmless (nothing tracked changes); the repository's own scripts call the new bundle. Documented in `gato/CLAUDE.md` |
| `.wa/bin/wa.mjs` invoked directly in a new checkout (old docs, `kit/README.md` one-liner) | the stub | n/a | the stub's message |

### 9.2 The stubs (in every tag from the rename on)

- **`kit/kit.json`**: exactly the required fields plus the format:

  ```json
  {
    "version": "<release version>",
    "repo": "https://github.com/webamigos/gatojs.git",
    "kitFormat": 13,
    "kitOnly": ["**"],
    "placeholders": { "projectName": "WA App", "projectSlug": "wa-app", "projectSnake": "wa_app" },
    "placeholderFiles": [],
    "generatedFiles": [],
    "managedFiles": []
  }
  ```

  `kitFormat` equals `gatoFormat` of `gato/gato.json`; `version` equals its `version` (the release script writes both,
  9.3); `kitOnly: ["**"]` makes every CLI without a format check assemble nothing.
- **`kit/modules/<name>.json`**, one per module in `gato/modules/`, each `{ "name", "version", "description",
  "requires" }` copied from the real manifest: enough for `moduleManifestSchema`, the file-name check and
  `create-gato-app`'s question list.
- **`.wa/bin/wa.mjs`**: a dependency-free Node script that prints the message of 9.1 (with the version from
  `kit/kit.json` next to it) and exits 1. It is not an alias (decision 8): it lives only in the GatoJS repository and
  only errors.
- All three are in `gatoOnly` (`kit/**`, `.wa/**`), so `gato create` and `update` never copy them into a project, and
  the legacy-name check (11.3) allowlists them.
- How long they stay: until 1.0 (decision 18).

### 9.3 Keeping the stubs in sync

- The release step writes the version into both files: `gato/release/set-gato-version.mjs <v>` updates the top-level
  `version` of `gato/gato.json` and of `kit/kit.json` (the same text-preserving edit as today's `setKitVersion`,
  `kit/release/set-kit-version.mjs`); `release.config.mjs` runs it, then `node .gato/bin/gato.mjs state sync`, and
  commits `gato/gato.json`, `kit/kit.json`, `.gato/state.json`. `release.yml` reads `gato/gato.json`.
- `gato state sync` also rewrites `kit/modules/*.json` from `gato/modules/*.json` (adding and removing files), so a new
  module or a changed description cannot drift.
- A test (`scripts/gato/__tests__/compat-stubs.test.ts`, in `gatoOnly`) asserts, with literals for the schema:
  `kit/kit.json` has exactly the keys `version, repo, kitFormat, kitOnly, placeholders, placeholderFiles,
  generatedFiles, managedFiles`; `kitOnly` is `["**"]`; `version` and `kitFormat` equal `gato/gato.json`'s `version`
  and `gatoFormat`; the set of `kit/modules/*.json` names equals the set of `gato/modules/*.json` names and each stub
  equals the real manifest's `name`, `version`, `description`, `requires`; `gatoOnly` contains `kit/**` and `.wa/**`;
  running `node .wa/bin/wa.mjs update 9.9.9 --from-kit x --kit y` exits 1 with the literal message.
- The required-field list of 9.1 is the contract: if `kitConfigSchema` ever gained a required field, old CLIs would
  not, so the list never grows.

### 9.4 Other old-CLI situations

| Who | Situation | What happens |
| --- | --- | --- |
| `npm run wa -- <cmd>` | migrated project | `npm error Missing script: "wa"`; the bundle `.wa/bin/wa.mjs` is gone |
| `gato-cli` ≤ 0.20 (`npx gato`) | migrated project | `No .wa/kit.json in <dir> — this is not a GatoJS project` (`kit-state.ts:17`). M4 bumps the project's own `gato-cli` so `npx gato` resolves the new one |
| new CLI | old project, any command but `update` | the message of 7.2 |
| new CLI `update` | target older than the first format-13 release | `GatoJS <v> uses the .wa/ layout; update to <first gato version> or later` |
| new `create-gato-app --gato-version <v>` | a version older than format 13 | 7.6 |

The `kitFormat` text in `EXTENSION_POINTS.md` and the skill `gato-extend` ("A `stable` key changes only with a
`kitFormat` bump") becomes `gatoFormat`; no stable extension point changes in this release.

## 10. Interaction with in-flight work

### 10.1 Jobs (T9 and later): the rename lands first (decision 14)

T9 (`docs/plans/2026-11-28-jobs-module.md:606-660`) adds `docker/worker.Dockerfile` with a `wa:workspaces` region
(already a region target, `targets.ts:180`), `worker:*` scripts in `kit/modules/jobs.json`, and runs
`npm run wa -- kit sync && npm run wa -- generate` in its gates. After the rename T9 writes
`# gato:workspaces:start/end`, edits `gato/modules/jobs.json`, and runs `npm run gato -- state sync && npm run gato --
generate`; the legacy-name check (11.3) fails the T9 branch if an old name slips in. If T9 work already exists on a
branch, it rebases: a handful of lines plus the `kit/` → `gato/` path of its manifest. T11 to T19 are affected only in
names in their docs and gates.

### 10.2 MCP lane (paused 2026-11-28)

- `origin/feat/gato-auth-plugins-array` (7 commits, 180 behind): changes `.wa/kit.json` and `kit/kit.json` to
  `kitFormat` 12, which jobs T3 already took, and adds tests that assert format 12 and 13
  (`kit-format.test.ts`, `kit-state.test.ts`). On resume it rebases onto the renamed `main`: state at
  `.gato/state.json`, `gato/gato.json` with the next free `gatoFormat` (14 if this change takes 13), the stub
  `kit/kit.json` follows through 9.3, bundle at `.gato/bin/gato.mjs`, `gato:` in any region it touches.
- `origin/feat/mcp-request-principal` (3 commits): one plan document mentions `.wa/bin/wa.mjs` and `kitFormat`; plans are
  historical, no change.
- The MCP plan's numbering table (`docs/plans/2026-11-28-mcp-module.md:73`) expects ADR-77; this spec takes ADR-80
  (13.1).

### 10.3 `TARGET_ENV` (merged in 0.57.0 to 0.59.0, PRs #168, #170, #171)

Files it added that contain the old names: `src/__tests__/architecture/target-env-defaults.test.ts:19`
(`# wa:modules:start`), `target-env-is-the-only-environment-switch.test.ts` (reads `.wa/kit.json`),
`packages/gato-cli/src/commands/__tests__/doctor-target-env.test.ts`, `scripts/kit/__tests__/kit-workflow-target-env.test.ts`
(reads `kit.yml`). They are in the inventory and move with the rest. ADR-78 (`TARGET_ENV`) is not on `main` yet; no
number conflict.

### 10.4 Dev console

Its spec (section 14) reserves ADR-78 and ADR-79 and says "existing spellings stay until the rename plan". It names a
possible future `wa inspect` (decision 15); with this change that becomes `gato inspect`.

## 11. Risks and tests

### 11.1 Risks

| Risk | Mitigation |
| --- | --- |
| `.gato/**` left in `gatoOnly` drops the bundle from projects | the `gatojs.yml` `cli-package` and `assemble` jobs assert `test -f "$app/.gato/bin/gato.mjs"`; the config test asserts `gatoOnly` contains `.gato/state.json` and not `.gato/**` |
| Old CLIs assemble a broken project from a new tag | the stubs of 9.2; the compat test of 9.3; the old-CLI CI job of 11.3 |
| The stub `version` drifts from the release, so an old project's update fails with a version mismatch instead of the stub message | the release script writes both (9.3); the compat test |
| The new CLI reads the stub instead of `gato/gato.json` | 7.3 step 1 prefers the new path; a test with both present and different stub values |
| `.gato/state.json` still ignored after an update (merge conflict in `.gitignore`, global excludes) and the user commits without it | M5 rewrites the line before planning; M7 stops when the file is ignored |
| Projects keep `gato-cli@^0.20` and `npx gato` fails | M4 |
| Region files merge with spurious hunks against an old base | legacy-aware `stripRegions` (7.5); a test merges a `wa:` base, a `gato:` project and a `gato:` target without conflict |
| A stale `protect-gato-files` hook (conflicted update) reads `.wa/kit.json`, finds nothing and allows every edit (it fails open: `readState` returns `null` when the file is missing, `protect-gato-files.mjs:112-115`) | M8 names the conflicted hook; `doctor --files` still reports changed Gato files |
| Intermediate merges to `main` release half-renamed tags (semantic-release cuts a version on every merge, `kit/release/release.config.mjs`) | the integration branch (decision 15) |
| `.gato/phase` committed by accident | the allowlist `.gitignore` and the test of 6.2 |
| A delegation flag rename breaks later CLIs | the delegation contract test (7.7) |
| `gato/` and `.gato/` confused by contributors | first line of `gato/README.md` and `gato/CLAUDE.md`; the CLI never reads `gato/` in a project |

### 11.2 Unit tests (gato-cli, create-gato-app; written first by `test-writer`)

- **7.3 source reading:** a checkout with only `gato/gato.json` → new config; only `kit/kit.json` (format 12) →
  mapped config with literal `gatoFormat` 12 and `gatoOnly`; both, with a stub whose `version` differs → the new file's
  values; neither → the literal message; a legacy `kit/kit.json` with format 13 and no `gato/` → refused.
- **M1:** legacy state → mapped keys with literal values; `kitRepo` old default rewritten, any other value kept; format
  13 rejected at the legacy path; malformed legacy JSON → the parse error names `.wa/kit.json`.
- **M2:** each of the five regions in each comment style (`#`, `//`, indented YAML) rewritten; a `wa:other:start`
  token, a prose mention and a token outside `REGION_FILES` untouched; CRLF kept; property test (`test.prop`): applying
  M2 twice equals applying it once, and M2 changes only lines that contain a known legacy token.
- **M3:** the three default scripts rewritten to literal new values; a project script `"db": "npm run wa -- generate &&
  prisma migrate dev"` rewritten; an existing different `gato` script stops with the literal message; idempotent.
- **M4:** `^0.20.0` → `^0.21.0`; `^0.21.0` unchanged; absent entry not added; with `--no-install` and a changed
  entry the literal `Run npm install …` line is printed, without a change it is not. Integration (in the end-to-end
  fixture and in `migrate-0-59`): a project whose `package-lock.json` locks `gato-cli` 0.20.x, `update` with install
  → `npm ci` succeeds afterwards; `update --no-install`, then `npm install`, then `npm ci` succeeds.
- **M5:** each of the four line forms replaced in place; surrounding lines and order kept; idempotent; a `.gitignore`
  without the line unchanged.
- **M7:** a fixture repo with `core.excludesFile` ignoring `.gato/` → stop naming that file.
- **M8:** lists a conflicted `.claude/settings.json`, exit code unchanged.
- **8.4:** one test per row of the table, in a temporary git repo; the untracked-leftover row moves the file to
  `.gato/state.json.bak` with its content byte for byte, and an existing `.bak` stops the update with nothing written.
- **Undo line:** names `.gato/state.json` and `.gato/bin/gato.mjs` only when this run created them; a pre-existing
  untracked `.gato/bin/gato.mjs` (equal or different) is neither written nor named.
- **Update end to end** in a fixture: source tags `v1.0.0` (format 12, `kit/` and `.wa/` layout) and `v2.0.0`
  (format 13, `gato/` and `.gato/` layout, with the 9.2 stubs); a project assembled from `v1.0.0` with an ignored
  `.gato/phase`; `update 2.0.0` → literal list of `.gato/state.json` keys, no `.wa/`, no `kit/` in the project,
  `.gato/phase` content unchanged and ignored, region files reported `merged` without conflict, `generate` leaves no
  diff; a second `update 2.0.0` prints `Project is already on GatoJS 2.0.0`; `--dry-run` writes nothing; a failure
  injected after the first write restores `.wa/kit.json` byte for byte.
- **`create-gato-app` 0.4:** `--kit x` → parsed as `--source x` with the literal stderr line; `--kit x --source y` →
  error; `--gato-version 0.59.0` → the 7.6 refusal before any download (the fake `fetch` is not called); a checkout
  without `gato/gato.json` → the same refusal.
- **`protect-gato-files`:** an `Edit` of `.gato/state.json` → `ask` with the literal message; an `Edit` of
  `.gato/bin/gato.mjs` → `block` (Gato file); an `Edit` of `.gato/phase` → allowed (the hook does not guard it).

### 11.3 Guards in the repository and CI

- **Compat-stub test** (9.3).
- **Legacy-name check** (`scripts/gato/__tests__/no-legacy-names.test.ts`, in `gatoOnly`, so it does not ship): over
  `git ls-files`, no file contains `.wa/`, `npm run wa`, `npm run --silent wa`, a `"wa":` script,
  `wa:(relations|modules|services|ci-integration|workspaces):(start|end)`, `kit/kit.json`, `kitOnly` or `scripts/kit/`.
  Allowlist, with a reason per entry: `docs/{plans,adrs,lessons,notes,specs}/**`, `docs/lessons.md`, the stubs
  (`kit/**`, `.wa/bin/wa.mjs`), `packages/gato-cli/src/migrate/**` and the legacy branch of the source reader (7.3)
  with their tests and fixtures, `packages/gato-cli/src/assemble/hash.ts` (legacy-aware `stripRegions`),
  `gato/release/set-gato-version.mjs` (writes the stub), the compat-stub test, and the CI scripts of the two jobs below.
- **`.gitignore` test** (6.2), shipped in `src/__tests__/architecture/` so projects keep it.
- **CI job `old-clis-stop`** (`gatojs.yml`), against the checked-out tree, which carries the stubs:
  1. `npx -y gato-cli@0.20.0 create "$RUNNER_TEMP/a" --kit "$GITHUB_WORKSPACE" --yes --no-install --no-git` → exit 1,
     stderr contains `This project uses kit format 13`, `$RUNNER_TEMP/a` does not exist.
  2. `npx -y create-gato-app@0.3.19 "$RUNNER_TEMP/b" --kit "$GITHUB_WORKSPACE" --yes --skip-install --no-git
     --modules audit-logs,api-keys` → exit 1, output contains `Assembling the project failed` and
     `This project uses kit format 13`, `$RUNNER_TEMP/b` does not exist.
  3. `npx -y create-gato-app@0.1.2 "$RUNNER_TEMP/c" --kit "$GITHUB_WORKSPACE" --yes --skip-install --no-git`
     (`gato-cli` 0.2.3, no format check) → exit non-zero, `$RUNNER_TEMP/c` does not exist (or is empty).
  4. **Old project, old CLI:** build a 0.59 project (`npx -y create-gato-app@0.3.19 "$RUNNER_TEMP/old" --kit-version
     0.59.0 --yes --skip-install --no-git`, `git init`, commit); make a local source that has the tag the old CLI
     wants: a clone of `$GITHUB_WORKSPACE` with `gato/release/set-gato-version.mjs <next>` committed and tagged
     `v<next>`; in the old project run its own `npm run wa -- update <next> --kit "$SOURCE" --no-install` → exit 1,
     output contains `moved to the .gato/ layout`, `git status --porcelain` is empty.
  The commands use the published versions on purpose; both jobs stay until 1.0 (decision 18).
- **CI job `migrate-0-59`** (`gatojs.yml`), the assemble-in-CI check of a migrated old project, reusing step 4's old
  project and source:
  1. `node "$SOURCE/.gato/bin/gato.mjs" update <next> --from-source "$SOURCE" --source
     https://github.com/webamigos/gatojs.git --no-install` (the base `v0.59.0` comes from GitHub; a pull request's
     checkout still says 0.59.0, so the next version comes from the local source).
  2. Assert: `.gato/state.json` with `gatoFormat` 13, no `.wa/`, no `kit/`, `git check-ignore` as in 6.2, M8 printed
     nothing.
  3. `git add -A && git commit`, `npm install`, `npm run gato -- generate && git diff --exit-code`,
     `npm run --silent gato -- doctor --files` prints `GatoJS files: no changes`, `npm run typecheck`, `npm test`,
     `npm run build`.
  4. Run `update <next>` again: `Project is already on GatoJS <next>`, no diff.
- Existing CI steps change paths: bundle check `git diff --exit-code -- .gato/bin/gato.mjs`,
  `npm run gato -- state sync && npm run gato -- generate`, create with `node .gato/bin/gato.mjs create`,
  `test -f …/.gato/state.json` and `test ! -e …/kit`, the invoices fixture writes `.gato/state.json`;
  `create-gato-app/scripts/smoke-pack.sh` checks `.gato/state.json` and treats `gato`, `kit`, `.wa` as repository-only
  paths that must not reach the project; `egress-check.yml` paths `gato/egress-check/**`; `release.yml` and
  `kit-mutation.yml` → `gatojs-mutation.yml` paths and names.

## 12. Phased plan outline

On the integration branch `feat/gato-rename` (decision 15); each task is a pull request into it, run through the
`gato-task` flow and green on `npm run verify`; one merge to `main` gives one release.

### T1: migration steps and the source reader as pure functions (gato-cli, not wired)

`packages/gato-cli/src/migrate/` with M1 to M5, the 8.4 resolver and M8's scanner; `src/source/config.ts` with the
two-path reader of 7.3 (exported, not yet used).
**Behaviours:** the literal cases of 11.2 for 7.3, M1 to M5 and 8.4.
**Mutations to kill:** the reader preferring `kit/kit.json` when both exist; M2 rewriting an unknown region name; M2
rewriting prose outside region files; M3 replacing `wa` inside another word (`swap`); M4 adding an absent entry; M5
dropping neighbouring lines; the resolver preferring the untracked file; idempotence broken by a second pass.

### T2: CLI reads both layouts (transitional, gato-cli only)

The CLI reads `.gato/state.json` or `.wa/kit.json`, `gato/gato.json` or `kit/kit.json` (through T1's reader), renders
regions with the prefix the file already has, keeps writing the layout it found. Bundle output moves to
`.gato/bin/gato.mjs`, and `.wa/bin/wa.mjs` stays as a second output until T3. Adds the command `gato state sync`
(with `kit sync` kept as a synonym until T5): from a `kit/` checkout it writes `.wa/kit.json` as today; from a `gato/`
checkout it writes `.gato/state.json` with the new keys **and** the 9.2 stubs `kit/kit.json` (version and format from
`gato/gato.json`) and `kit/modules/*.json` (adding and removing files). Lets T3 switch the tree with CI green, using
only this CLI.
**Behaviours:** generate on a `wa:` fixture keeps `wa:`; on a `gato:` fixture writes `gato:`; a file with both prefixes
for one region stops; `stripRegions` pairs only same-prefix markers; `state sync` on a `gato/` fixture writes the
literal stub `kit/kit.json` and one stub per module, removes a stub whose module is gone, and on a second run changes
nothing.
**Mutations to kill:** pairing a `wa:` start with a `gato:` end; preferring `.wa/kit.json` when both exist; the stub
`kitOnly` not `["**"]`; a stale stub manifest kept.

### T3: the tree switches (no CLI logic change)

`git mv kit gato`, `kit.json` → `gato.json` (keys `gatoFormat` 13, `gatoOnly`), `scripts/kit` → `scripts/gato`,
workflows → `gatojs.yml`, `gatojs-mutation.yml`; `.wa/kit.json` → `.gato/state.json` (new keys); the ten region files,
`package.json`, `.gitignore`, `.dockerignore`, `tsconfig.json`, `vitest.config.ts`, `gatoOnly`, `core.json`,
`.prettierignore`, `eslint.config.mjs`, `.claude/settings.json`, `.claude/hooks/protect-gato-files.mjs` (new path,
`ask` on `.gato/state.json`) and test, `scripts/lib/architecture/*`, `src/__tests__/*`, `release.config.mjs`,
`release.yml`, `egress-check.yml`, `gato/egress-check/src/run.mts`, `create-gato-app` `wizard.ts` and `smoke-pack.sh`;
regenerate. Runs T2's `state sync` to create the 9.2 stubs, adds the error-only `.wa/bin/wa.mjs`, `set-gato-version.mjs`
writing both versions, and the compat-stub test. `core` minor. Depends on T2.
**Behaviours:** a project assembled from the checkout has `.gato/state.json` and `.gato/bin/gato.mjs` and no `.wa/`,
`kit/` or `gato/`; `git check-ignore` as in 6.2; the hook asks on `.gato/state.json`; the compat-stub test's literal
cases.
**Mutations to kill:** `.gato/**` left in `gatoOnly`; `kit/**` or `.wa/**` missing from `gatoOnly`; the stub's
`kitOnly` not `["**"]`; the release script writing only one version; the hook reading the old path; `postinstall`
pointing at the old bundle.

### T4: hard switch and migration wired into `update`

Remove T2's transitional reading of the project (legacy only in `src/migrate/`; the source reader keeps its fallback
for old tags), the legacy-layout error of 7.2, format rules of 7.4, the overlay and transaction of 8.2, M6 to M8, the
new undo hint.
**Behaviours:** the end-to-end fixture of 11.2; every non-update command on a `.wa/` project prints the 7.2 message;
`update` to a format-12 target stops with the 9.4 message.
**Mutations to kill:** migration writing before `assertCleanTree`; rollback forgetting `.wa/kit.json`; the overlay
ignored by the planner; M7 skipped; dry run writing.

### T5: the "kit" names in the CLIs

Rows 9 to 20 and 27: removing the `kit sync` synonym of T2, `--source`, `--from-source`, `GATO_SOURCE`, messages, identifiers and file names,
temp prefixes, `DEFAULT_GATO_REPO`; `create-gato-app` `--source`, `--gato-version`, the 0.4.x aliases and refusals of
7.6, its usage and messages; the delegation contract test (7.7).
**Behaviours:** `gato update 1.0.0 --kit x` → `Unknown option: --kit`; `GATO_KIT_SOURCE` set and `GATO_SOURCE` unset →
the state's repo is used; usage lists `state sync`; the `create-gato-app` cases of 11.2.
**Mutations to kill:** `WA_KIT_SOURCE` fallback kept; `--from-source` not passed by delegation; the alias warning
printed twice or not at all; the version refusal after the download.

### T6: living documents and ADR-80

`AGENTS.md` (including the region list at lines 125-129, which today omits `ci-integration` and `workspaces`),
`CLAUDE.md`, `README.md` (seed), `.agents/skills/*`, `.github` templates, `SECURITY.md`, `CONTRIBUTING.md`,
`gato/README.md`, `gato/CLAUDE.md`, `docs/self-hosting.md`, `docs/17-*`, `docs/18-*`, both package READMEs, ADR-80
and its index row. No test (documentation), but the legacy-name check of T7 must pass.

### T7: guards

The legacy-name check, the `.gitignore` architecture test, the `old-clis-stop` and `migrate-0-59` CI jobs (11.3).
**Behaviours:** a planted `npm run wa` in a living file fails the check with its path; the same line in
`docs/plans/` passes; a planted `kitOnly` outside the allowlist fails.
**Mutations to kill:** allowlist matching by substring (`docs/plansX`); the check skipping files added but not
committed.

### T8: release

Versions (13.2), the `create-gato-app` pin, release note, merge `feat/gato-rename` to `main`, publish `gato-cli` and
`create-gato-app` in the same release (staged approval), then the `gatojs-docs` pull request (13.3).

## 13. Docs, ADRs, versions

### 13.1 ADR

Numbers already claimed: ADR-73 to ADR-76 (jobs), ADR-77 (MCP), ADR-78 (`TARGET_ENV`) and ADR-79 (dev console, its
spec section 14). This change takes **ADR-80**: "GatoJS files live in a tracked `.gato/` directory, the CLI, its
regions and the repository's own directories are named `gato`, old CLIs meet compatibility stubs, and `gato update`
migrates a `.wa/` project once". Status `Accepted (partly supersedes ADR-28)`: the bundle path of ADR-28 changes. It
states that ADR-02, 03, 04, 28, 33, 34, 35, 45, 47 and 59 keep their old spellings and read as the new names.
Rejected alternatives: a dual-read CLI with no end date; keeping `kit/` and `kitFormat` unrenamed (the first draft's
recommendation, replaced by decision 7); renaming without stubs (old CLIs would build broken projects, 5.2); a
forwarding `npm run wa` alias (decision 8); `.gato/` fully ignored with the state elsewhere. Enforcement: the compat-stub
test, the legacy-name check, the `.gitignore` test, the `old-clis-stop` and `migrate-0-59` jobs. If another lane
merges an ADR with that number first, the second to merge renumbers (`docs/adrs/README.md`).

### 13.2 Versions

Expected on `main` at `df9cf82`; take the next free ones at merge time.

| Package | Now | After | Why |
| --- | --- | --- | --- |
| GatoJS (`gato/gato.json` `version`, was `kit/kit.json`) | 0.59.0 | 0.60.0 | semantic-release; a `feat!:` commit is a minor (`releaseRules` `breaking: true → minor`, `kit/release/release.config.mjs`) |
| `gatoFormat` (was `kitFormat`); stub `kit/kit.json` `kitFormat` | 12 | 13; 13 | new state path and keys, source layout, regions, bundle |
| `core` (`gato/modules/core.json`) | 0.49.0 | 0.50.0 | core files change |
| `jobs`, other modules | unchanged | unchanged | only their manifest path moves; T9 lands after (decision 14) |
| `gato-cli` | 0.20.0 | 0.21.0 | new format, source layout, renamed command, flags, variable; published in the same release |
| `create-gato-app` | 0.3.19 | 0.4.0 | renamed flags with 0.4.x aliases, new source layout, version refusal; pins `gato-cli` 0.21.0 exactly; published in the same release |

### 13.3 Release note (outline) and docs site

Release note for GatoJS 0.60.0, `gato-cli` 0.21.0, `create-gato-app` 0.4.0:

- What changed: the table of section 4.
- Migrating a project: `npx gato-cli@latest update 0.60.0`, commit; what the migration does (8.3); what to check (M8
  output, `npm run gato -- doctor --files`); the undo line. `npm run wa -- update` stops with a message that says the
  same.
- Breaking: `npm run wa` is gone; `gato --kit` → `--source`; `GATO_KIT_SOURCE` → `GATO_SOURCE`;
  `create-gato-app --kit`, `--kit-version` → `--source`, `--gato-version` (old spellings work in 0.4.x with a
  warning); `create-gato-app` ≤ 0.3.19 and `gato-cli` ≤ 0.20 stop on 0.60.0 and later with "update gato-cli" (use
  `npx create-gato-app@latest`); `create-gato-app` 0.4 creates only 0.60.0 and later.
- For contributors: `kit/` → `gato/`, `kitOnly` → `gatoOnly`, `scripts/gato/`, `gato state sync`, the workflow names,
  the stubs and why they stay, the legacy-name check.

`webamigos/gatojs-docs` pages to update (39, `origin/main` `abb9660`, matches in brackets):

- CLI: `cli/overview` (17), `cli/update` (26, plus a "Migrating a `.wa/` project" section), `cli/create` (16),
  `cli/exit-codes` (16), `cli/kit-source` (15, rename to `cli/source` with a redirect), `cli/eject` (13), `cli/add`
  (12), `cli/kit-json` (12, rename to `cli/state-json` with a redirect), `cli/generate` (11), `cli/create-gato-app`
  (8), `cli/remove` (8), `cli/doctor` (7), `cli/list` (6).
- Concepts and guides: `concepts/module-registry` (17), `concepts/extension-points` (2), `concepts/architecture` (1),
  `guides/working-with-the-kit` (12, rename to `guides/working-with-gatojs` with a redirect), `guides/build-a-feature`
  (11), `guides/ai-agents` (8), `guides/finish-a-feature` (5), `guides/i18n` (4), `guides/database-and-migrations`
  (2), `guides/code-patterns` (1), `guides/testing` (1).
- Contributing: `contributing/kit-repository` (22, rename to `contributing/repository` with a redirect; the `gato/`
  layout and the stubs), `contributing/new-kit-module` (7, rename to `contributing/new-module`), `contributing/releases`
  (5), `contributing/overview` (4).
- Other: `release-notes` (11, new entry; old entries stay), `project-structure` (6), `installation` (5),
  `configuration/environment-variables` (5), `deployment/ci` (5), `modules/overview` (5), `deployment/docker` (2),
  `known-limitations` (2), `modules/api-keys` (1), `modules/audit-logs` (1), `AGENTS.md` (2), `README.md` (1).

`webamigos/gatojs-website`: no change found.

## 14. Open questions

None. Every question of the first and second drafts is answered (section 2.2 and 2.3).
