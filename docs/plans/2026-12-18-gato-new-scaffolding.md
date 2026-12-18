# Scaffolding commands `gato new ...`: plan

Spec: [`2026-12-18-gato-new-scaffolding.md`](../specs/2026-12-18-gato-new-scaffolding.md) (decided by the owner on 2026-12-18: D1 to D16 and open questions 1 to 5 as recommended; the command is `gato new`). Base: `origin/main` at `1af561b1` (GatoJS 0.119.0, core 0.74.0, `packages/gato-cli` 0.35.0, `create-gato-app` 0.6.0 pinning `gato-cli` 0.35.0, `gatoFormat` 21, latest ADR on `main` 102; ADR 101 is reserved by the user events plan and ADR 103 and 104 by the DX 5 plan, so this plan uses ADR 105 as the spec does). Task mode: strict (the GatoJS repository has `gato/gato.json`).

Status: accepted; open questions 1 to 14 decided by the owner on 2026-12-18, as proposed. Tasks: todo.

Integration branch: `feat/gato-new`, created from `origin/main` before T1. Each task is one branch and one PR into it. Why an integration branch: every merge to `main` is released (semantic-release), and a release with `gato new` but no kinds, or with kinds but a skill that does not name them, would ship a half feature in the core bundle. Versions are bumped once, in T7.

## Who this plan is for

A developer joining in January 2027 should be able to pick any task below without reading this whole file. Each task says why it exists, which files it touches, which spec section decides it, what "done" means and how to check it yourself. Read these first, once:

- `AGENTS.md` (hard rules, the "Tests that try to break the code" section) and `.agents/skills/gato-task/SKILL.md` (how a task runs: tests first, then code).
- The spec sections [GatoJS terms used here][terms] and [Current state][current]. The rows this plan relies on were checked again on `origin/main` at `1af561b1`; what changed since the spec is listed under "State checked for this plan" below.
- How the CLI is built: `packages/gato-cli/src/cli.ts` (command list and usage), `packages/gato-cli/src/bin.ts` (dispatch), `packages/gato-cli/src/args.ts` (option parsing on `node:util` `parseArgs`), `packages/gato-cli/bundle.mjs` (one esbuild file, written to `.gato/bin/gato.mjs` for projects and `packages/gato-cli/dist/gato.mjs` for npm).
- What a hand-written feature looks like: the fixture `packages/gato-cli/src/__tests__/fixtures/invoices-module/` (module, contracts, query, command, page, isolation test) and the guide https://docs.gatojs.com/guides/build-a-feature.

## State checked for this plan

| Item                                     | Value on `origin/main` at `1af561b1`                                                                                                                                                                                                                                                                                          |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Versions                                 | core 0.74.0 (`gato/modules/core.json`), `gato-cli` 0.35.0, `create-gato-app` 0.6.0 with `"gato-cli": "0.35.0"`, `gatoFormat` 21 (`gato/gato.json`); the mail transports release (#507) took these after the spec was written                                                                                                  |
| ADRs                                     | 100 and 102 exist; 101, 103, 104 are reserved by other plans; 105 is free                                                                                                                                                                                                                                                     |
| CLI commands                             | `COMMANDS` in `packages/gato-cli/src/cli.ts:15-25`, `SUBCOMMANDS` at `:57-60`, usage at `:27-52`; `bin.ts` dispatches with `if (command === ...)` blocks; `packages/gato-cli/src/commands/` holds one file per command                                                                                                        |
| `featureNameFromGlob`                    | `packages/gato-cli/src/manifest/feature-glob.ts`: `/^src\/features\/([^/*]+)\//`, rejects `.` and `..`; used by `generate/index.ts:138`, `locales/files.ts:71`, `commands/remove.ts:208`                                                                                                                                      |
| Project name rule                        | `SLUG_PATTERN = /^[a-z][a-z0-9-]{1,49}$/` in `packages/gato-cli/src/assemble/project-names.ts:5`                                                                                                                                                                                                                              |
| Command error code shape                 | `CODE_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/` in `src/shared/lib/commands/error-code-shape.ts`: a trailing or double hyphen is not a valid code name, so command names use this stricter pattern (open question 1)                                                                                                            |
| Generated files and regions              | `GENERATED_FILES` exported from `packages/gato-cli/src/generate/index.ts:39`; `REGION_FILES` from `packages/gato-cli/src/generate/targets.ts:186`; hashed Gato files are the keys of `modules.<x>.files` in `.gato/state.json`                                                                                                |
| State writing                            | `writeState(projectDir, state)` in `packages/gato-cli/src/manifest/state.ts:99` sorts modules and writes `gatoVersion`, `gatoFormat`, ...; `validateProjectModules` (`:63-97`) is the rule a new entry must pass                                                                                                              |
| Rollback precedent                       | `restoreFile` and `rollbackAdd` in `packages/gato-cli/src/commands/add.ts:94-140`                                                                                                                                                                                                                                             |
| Assemble CI                              | job "Assemble" in `.github/workflows/gatojs.yml:174-340`, `core` combo has `modules: ""`; steps after create: placeholders check, `prisma validate`, `prisma migrate dev`, `gato generate` + `git diff --exit-code`, `npm run verify`, `npm run test:integration`; the workflow runs on pull requests to `main` and `feat/**` |
| CI scripts                               | repository-only CI scripts live in `scripts/gato/ci/` (`assemble-fixtures.sh`, `update-previous-release.sh`, `lib.sh`); the separate job "Assemble fixtures" already applies a hand-written `notes` fixture in its own project, so the scaffold smoke run in "Assemble" does not clash with it                                |
| Architecture checks a scaffold must pass | `src/__tests__/server-entrypoints-guard.test.ts`, `src/__tests__/architecture/{prisma-ids-are-native-uuids,module-entry-points-check-enabled,command-error-codes,extension-points-exist,i18n-keys-exist-in-every-locale,gato-nav-items-have-ids}.test.ts`                                                                     |
| Mutation gate of the CLI                 | `packages/gato-cli/mutation-gate.json` `critical`: `src/generate/`, `src/manifest/`, `src/assemble/`, `src/commands/`, `src/update/`, `src/migrate/`, `src/source/`; `test:mutation:task` excludes tests under `src/commands/__tests__/`, so scaffold tests live in `src/scaffold/__tests__/`                                 |
| `defineModule` nav icon                  | `icon: string` in `src/shared/lib/modules/define-module.ts:8`; an unknown lucide name type checks and renders no icon (open question 10)                                                                                                                                                                                      |

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked (`.gato/phase` = `implement` in its worktree).
3. `test-reviewer` runs its checklist, then `npm run test:mutation:task -- <task files>` from `packages/gato-cli` for CLI code; every surviving mutant in changed lines is killed or justified.
4. Gates, as listed in each task.

Rules for every task:

- **Expected values are literals.** File contents, report lines, refusal messages and JSON reports are typed in the test. Never the output of a template function, `renderState`, `camelCase` or any other production function.
- **CLI output is developer text in English** (spec [Decisions][decisions], first paragraph). Text that generated code shows to app users is an i18n key (see "Messages and locale").
- **Tests that read repository-only files go to `scripts/gato/__tests__/`, never `src/__tests__/`.** `src/__tests__/` ships into every project and runs in every Assemble job; a test there that reads `packages/gato-cli/**`, `.github/workflows/gatojs.yml`, `docs/**` or `gato/**` fails in projects. Tests of the CLI itself live in `packages/gato-cli/src/**/__tests__/`.
- **Never write the literals `Gato Project`, `gato-project` or `gato_project` in non-test source** (templates included). They are assembly placeholders: `gato create` replaces them in `placeholderFiles`, and the Assemble step "No placeholders left in the project" fails when one survives.
- **Templates emit Prettier-formatted code** (`.prettierrc`: double quotes, semicolons, trailing commas, 80 columns), so a scaffolded file passes `npx prettier --check` and lint-staged does not rewrite it on the first commit. T6 checks this in a real project.
- **Generated code has no comments** (`CLAUDE.md` "No comments in code"): templates cannot carry "fill this in" hints. What is left to do goes into the report (`nextSteps`, `tests`).
- **The bundle is rebuilt, never merged by hand.** Every task that changes `packages/gato-cli/src/**` runs `npm run build --prefix packages/gato-cli` and commits `.gato/bin/gato.mjs`; CI fails on a stale bundle (`.github/workflows/gatojs.yml:67-68`). On a rebase conflict in `.gato/bin/gato.mjs`, take either side and rebuild.
- **The repository squash-merges pull requests.** A task that starts before its dependency is merged branches from the dependency's task branch; once the dependency is squash-merged into `feat/gato-new`, move the task onto the integration branch by cherry-picking only the task's own commits onto a fresh branch from `origin/feat/gato-new` (or `git rebase --onto origin/feat/gato-new <dependency-branch>`). Never merge the dependency branch itself: its commits would come back next to their squashed copy.
- **Never run `prettier --write` on `AGENTS.md`**: it reflows the Task Router table (#494 had to restore it). Edit the one row by hand and check it with `npm run gato -- doctor --agents`.
- At most two lanes run at once.

## Messages and locale

GatoJS gains no app keys: the CLI output is developer text. The generated code gets keys in the generated feature's own `src/features/<x>/i18n/<locale>.json`, one file per locale in `locales` of `.gato/state.json`. Every locale receives the English text (spec [D9][d9]); the report lists every non-`en` file under `toTranslate`. The texts below are the literals the tests assert, for the feature `notes`, the model `Note` and the commands `create-note` and `delete-note`:

| Key (in `notes` namespace)     | Written by                                    | Text (every locale)                   |
| ------------------------------ | --------------------------------------------- | ------------------------------------- |
| `nav`                          | `new feature notes`                           | Notes                                 |
| `title`                        | `new feature notes`                           | Notes                                 |
| `empty`                        | `new feature notes`                           | No notes yet                          |
| `errors.create-note-failed`    | `new command notes create-note`               | Could not create note                 |
| `errors.create-note-denied`    | `new command notes create-note`               | You do not have access to this action |
| `errors.create-note-invalid`   | `new command notes create-note`               | Check the entered data                |
| `errors.delete-note-not-found` | `new command notes delete-note --kind delete` | Note not found                        |
| `page-notes-id`                | `new page notes 'notes/[id]'`                 | Notes                                 |

Rules behind the texts: the display name is the feature name with hyphens as spaces and the first letter capitalised (`time-off` -> `Time off`); `empty` is `No <display name in lower case> yet`; `<name>-failed` is `Could not <name with hyphens as spaces>`; `<name>-not-found` is `<model name split at capitals, first word capitalised> not found` (`ApiKey` -> `Api key not found`); a page heading key is `page-<path segments without brackets, joined by ->`.

## Overlaps with other lanes

| File                                                                                                | Other lane                                         | This plan                                                                |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------ |
| `gato/modules/core.json`, `packages/gato-cli/package.json`, `packages/create-gato-app/package.json` | user events (T10), DX 5 (T14) bump the same        | T7 takes the next free values at merge time; no `gatoFormat` change here |
| `AGENTS.md` Task Router, Commands block                                                             | user events, DX 5 add rows                         | T7 edits only the "New feature or module" row and adds one Commands line |
| `docs/adrs/README.md`                                                                               | ADR 101 (user events), 103 and 104 (DX 5)          | ADR 105 in T7; if 105 is taken at merge time, take the next free number  |
| `.github/workflows/gatojs.yml` "Assemble" job                                                       | none in flight                                     | T6 adds one step to the `core` combo                                     |
| `.agents/skills/gato-new-module/SKILL.md`                                                           | user events, DX 5 may add a line about new files   | T7 rewrites section 2 only; rebase, keep their lines                     |
| `packages/gato-cli/src/args.ts`, `cli.ts`, `bin.ts`                                                 | DX 5 T10 (registry kinds) touches `generate/` only | T1 adds `new`; T2 to T5 add one usage line each                          |

## Waves

| Wave | Tasks  | Notes                                                                                                                                                          |
| ---- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | T1     | the scaffold core every kind plugs into                                                                                                                        |
| 2    | T2     | a feature must exist before any other kind can run                                                                                                             |
| 3    | T3, T5 | disjoint templates (`model`, `page`); both add one entry to `scaffold/kinds/index.ts` and one usage line (the second rebases two lines) and rebuild the bundle |
| 4    | T4     | query and command bodies are bound to a model (T3's Prisma reader)                                                                                             |
| 5    | T6     | the CI smoke run needs every kind                                                                                                                              |
| 6    | T7     | skill, `AGENTS.md`, README, ADR 105, versions, release note, PR `feat/gato-new` -> `main`                                                                      |
| 7    | T8     | gatojs-docs pages, after the release is on `main`                                                                                                              |

The spec ran T2 to T5 after T1 with only T2 as a shared dependency. This plan adds T4 after T3 (query and command bodies need the feature's model, read with T3's `prisma-models.ts`) and lets T5 run next to T3: `page --query` detects a query's kind from the generated file's signature line, so T5's tests write that file by hand and do not need T4's code. Critical path: T1, T2, T3, T4, T6, T7 (about 5 working days).

## Task table

| Task | Title                                                   | Branch                      | Depends on   | Model  | Estimate      |
| ---- | ------------------------------------------------------- | --------------------------- | ------------ | ------ | ------------- |
| T1   | Scaffold core: names, paths, atomic plan, report, `new` | `feat/gato-new-t1-core`     | none         | opus   | L (8 to 10 h) |
| T2   | `gato new feature`                                      | `feat/gato-new-t2-feature`  | T1           | opus   | M (5 to 6 h)  |
| T3   | `gato new model`                                        | `feat/gato-new-t3-model`    | T2           | sonnet | M (4 to 5 h)  |
| T5   | `gato new page`                                         | `feat/gato-new-t5-page`     | T2           | sonnet | M (4 to 5 h)  |
| T4   | `gato new query` and `gato new command`                 | `feat/gato-new-t4-data`     | T3           | opus   | L (8 to 10 h) |
| T6   | CI smoke run in a created project                       | `ci/gato-new-t6-smoke`      | T2 to T5     | opus   | M (5 to 6 h)  |
| T7   | Skill, `AGENTS.md`, README, ADR 105, versions, release  | `chore/gato-new-t7-release` | T1 to T6     | sonnet | M (3 to 4 h)  |
| T8   | gatojs-docs pages                                       | gatojs-docs `docs/gato-new` | T7 on `main` | sonnet | M (3 to 4 h)  |

Total: about 40 to 50 hours of agent work.

## T1. Scaffold core: names, paths, atomic plan, report, `new`

**Branch:** `feat/gato-new-t1-core` · Depends on: none · Status: todo · Model: opus · Estimate: L (8 to 10 h)

Versions: none (integration branch).

Why: every kind shares the same safety rules: strict names, no write outside the project, no write to a Gato file, a generated file or a test path, refuse instead of overwrite, all or nothing, a preview and a machine-readable report. Building them once, with no kind yet, lets T2 to T5 be small template tasks. Spec: [D1][d1], [D6][d6], [D7][d7], [D8][d8], [D12][d12], [D13][d13], [Security analysis][security].

Seams:

- `packages/gato-cli/src/scaffold/types.ts` (new):
  - `export type ScaffoldKindName = "feature" | "model" | "query" | "command" | "page"`.
  - `export type PlannedCreate = { path: string; content: string }` (path relative to the project, `/` separators).
  - `export type PlannedEdit = { path: string; previous: string; next: string }`.
  - `export type SkippedEntry = { path: string; reason: string }`, `export type TranslateEntry = { path: string; keys: string[] }`, `export type TestHint = { kind: "isolation" | "unit" | "page"; path: string; subjects: string[] }`.
  - `export type ScaffoldPlan = { creates: PlannedCreate[]; edits: PlannedEdit[]; problems: string[]; skipped: SkippedEntry[]; toTranslate: TranslateEntry[]; nextSteps: string[]; tests: TestHint[]; generate: boolean }`.
  - `export type ProjectFacts = { projectDir: string; state: GatoState; gatoFiles: ReadonlyMap<string, string>; generatedFiles: readonly string[] }` (`gatoFiles`: path -> owning module).
  - `export type ScaffoldKind = { name: ScaffoldKindName; usage: string; positionals: readonly string[]; options: ParseArgsOptionsConfig; plan(input: { facts: ProjectFacts; positionals: string[]; values: Record<string, string | boolean | undefined>; distribution: CliDistribution }): Promise<ScaffoldPlan> }`.
  - `export type ScaffoldReport = { ok: true; dryRun: boolean; created: string[]; updated: string[]; skipped: SkippedEntry[]; toTranslate: TranslateEntry[]; nextSteps: string[]; tests: TestHint[] } | { ok: false; problems: string[] }`.
- `packages/gato-cli/src/scaffold/names.ts` (new): `export const KEBAB_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/` (2 to 50 characters checked separately); `export const MODEL_NAME = /^[A-Z][A-Za-z0-9]{1,49}$/`; `export function featureNameProblem(name: string, facts: ProjectFacts, mode: "new" | "existing"): Promise<string | null>`; `export function kebabNameProblem(label: "Command" | "Query", name: string): string | null`; `export function modelNameProblem(name: string): string | null`; `export function pagePathProblem(path: string): string | null`; `export function camelCase(kebab: string): string`; `export function pascalCase(kebab: string): string`; `export function displayName(kebab: string): string`.
- `packages/gato-cli/src/scaffold/paths.ts` (new): `export function isTestPath(path: string): boolean`; `export async function targetProblems(facts: ProjectFacts, path: string): Promise<string[]>` (outside the project after `realpath` of the nearest existing ancestor, Gato file, generated file or `REGION_FILES` entry, test path).
- `packages/gato-cli/src/scaffold/project.ts` (new): `export async function readProjectFacts(projectDir: string): Promise<ProjectFacts>`; refuses in the GatoJS repository and outside a project.
- `packages/gato-cli/src/scaffold/apply.ts` (new): `export type ScaffoldFs = { readFile; writeFile; mkdir; rm }` (the `node:fs/promises` subset, injectable for failure tests); `export async function applyPlan(facts: ProjectFacts, plan: ScaffoldPlan, options: { dryRun: boolean; fs?: ScaffoldFs }): Promise<{ problems: string[] }>` (validates every path, refuses existing create targets, edits whose `previous` no longer matches the file, then writes; on a write error deletes created files and directories it made and restores edited files from memory).
- `packages/gato-cli/src/scaffold/report.ts` (new): `export function humanReport(report: ScaffoldReport): { stdout: string; stderr: string }`; `export function jsonReport(report: ScaffoldReport): string`.
- `packages/gato-cli/src/scaffold/index.ts` (new): `export async function runNew(input: { argv: string[]; projectDir: string; distribution: CliDistribution; kinds: readonly ScaffoldKind[]; runGenerate: (projectDir: string) => Promise<void>; fs?: ScaffoldFs }): Promise<{ exitCode: number; stdout: string; stderr: string }>`.
- `packages/gato-cli/src/scaffold/kinds/index.ts` (new): `export const SCAFFOLD_KINDS: readonly ScaffoldKind[] = []` (T2 to T5 append).
- `packages/gato-cli/src/args.ts`: `export function parseNewArgs(argv: string[], kind: Pick<ScaffoldKind, "positionals" | "options">): { positionals: string[]; values: Record<string, string | boolean | undefined>; dryRun: boolean; json: boolean; generate: boolean }` (common flags `--dry-run`, `--json`, `--no-generate`; reuses `parseOptions` and `assertMaxPositionals`).
- `packages/gato-cli/src/manifest/state.ts`: `export function renderState(state: GatoState): string`, extracted from `writeState` (which now writes `renderState(state)`; its output is byte-identical to today).
- `packages/gato-cli/src/cli.ts`: `"new"` in `COMMANDS`; usage line `${name} new <kind> <args> [--dry-run] [--json] [--no-generate]`.
- `packages/gato-cli/src/bin.ts`: `if (command === "new")` calls `runNew` with `SCAFFOLD_KINDS` and `runGenerate: (dir) => generate(dir).then(() => undefined)`, prints `stdout` and `stderr`, returns `exitCode`.
- Tests: `packages/gato-cli/src/scaffold/__tests__/{names,paths,apply,report,run-new}.test.ts`, `packages/gato-cli/src/__tests__/cli-new.test.ts`. A test-only kind `thing` (in the test file) plans `src/features/<x>/thing.ts` with content `export const thing = 1;\n` and an edit of `.gato/state.json`.

Fixture project used below (`P`): a temp directory with `.gato/state.json` (locales `["pl", "en"]`, module `core` whose `files` hold `src/features/dashboard/module.ts` and whose manifest `files` include `src/features/dashboard/**`, module `api-keys` with `src/features/api-keys/**`, `projectModules.notes` with `files: ["src/features/notes/**"]`) and `src/features/notes/module.ts`.

### Behaviors

1. `featureNameProblem` with `mode: "new"`: `"billing"` -> `null`; `"Notes"`, `"n"`, `"9lives"`, `"notes-"`, `"no--tes"`, `"a".repeat(51)` -> `'Feature name "<input>": use lowercase letters, digits and single hyphens, start with a letter, 2 to 50 characters'`; `"app"` -> `'Feature name "app" is reserved'`; `"api-keys"` -> `'Feature name "api-keys" belongs to the GatoJS module api-keys'`; `"dashboard"` -> `'Feature name "dashboard" belongs to the GatoJS module core'`; `"notes"` -> `"Feature notes already exists in projectModules"`; `"reports"` when only the folder `src/features/reports/` exists -> `"Folder src/features/reports already exists"`.
2. `featureNameProblem` with `mode: "existing"`: `"notes"` -> `null`; `"billing"` -> `"Feature billing is not a project feature; run: npm run gato -- new feature billing"` (`gato new feature billing` in the `npm` distribution).
3. `kebabNameProblem("Command", "createNote")` -> `'Command name "createNote": use lowercase letters, digits and single hyphens, start with a letter, 2 to 50 characters'`; `kebabNameProblem("Query", "list-notes")` -> `null`.
4. `modelNameProblem("note")` -> `'Model name "note": start with a capital letter, then letters and digits, 2 to 50 characters'`; `"Note"`, `"ApiKey"` -> `null`; `"N"` -> the same message as `"note"`.
5. `pagePathProblem`: `"notes/[id]"`, `"notes/archive"` -> `null`; `"notes/../admin"`, `"./notes"`, `"/notes"`, `"notes//x"`, `""`, `"notes/[...slug]"`, `"Notes"` -> `'Page path "<input>": use segments of lowercase letters, digits and hyphens, or [param]'`.
6. `camelCase("list-notes")` -> `"listNotes"`; `pascalCase("create-note")` -> `"CreateNote"`; `displayName("time-off")` -> `"Time off"`.
7. `isTestPath`: `"src/features/notes/__tests__/a.ts"`, `"src/x.test.ts"`, `"src/x.spec.tsx"`, `"e2e/notes.ts"` -> `true`; `"src/features/notes/testing.ts"` -> `false`.
8. `targetProblems` in `P`: `"../outside.ts"` -> `["Refusing to write outside the project: ../outside.ts"]`; `src/features` a symbolic link to a directory outside `P`, target `src/features/notes/thing.ts` -> `["Refusing to write outside the project: src/features/notes/thing.ts resolves to <real path>"]` (the test builds `<real path>` from its own temp directory string, not from production code); `"src/features/dashboard/module.ts"` -> `["Refusing to write a GatoJS file: src/features/dashboard/module.ts (owned by core)"]`; `"src/modules.generated.ts"` -> `["Refusing to write a generated file: src/modules.generated.ts (run npm run gato -- generate instead)"]`; `"src/features/notes/__tests__/a.test.ts"` -> `["Refusing to write a test file: src/features/notes/__tests__/a.test.ts (tests are written by the test-writer)"]`.
9. `runNew` with `argv: ["thing", "notes"]` in `P` -> exit 0, `src/features/notes/thing.ts` equals `export const thing = 1;\n`, stdout `"created src/features/notes/thing.ts\nupdated .gato/state.json\n"` followed by the next steps block of the kind, `runGenerate` called once with `P`.
10. The same run again -> exit 1, stderr `"Nothing was written:\n- File exists: src/features/notes/thing.ts\n"`, every file in `P` byte-identical to before (snapshot with `snapshotDir` from `packages/gato-cli/src/__tests__/helpers.ts`), `runGenerate` not called.
11. A kind whose plan has two problems (`"a"`, `"b"`) and one create -> exit 1, stderr `"Nothing was written:\n- a\n- b\n"`, the create target does not exist.
12. A failing `fs.writeFile` on the second of two creates, with one edit planned before them -> exit 1; the first created file and the directories the run made are gone; the edited file holds its previous bytes; stderr starts with `"Could not write src/features/notes/b.ts: "` and ends with `"; the run was rolled back\n"`.
13. The same, and `fs.rm` also fails -> stderr contains `"Rollback failed; restore these paths by hand: src/features/notes/a.ts"`.
14. `--dry-run` -> exit 0, no file changed in `P`, stdout `"would create src/features/notes/thing.ts\nwould update .gato/state.json\n"` plus the next steps block, `runGenerate` not called; `--dry-run` on a plan with a conflict -> exit 1 with the same refusal as behavior 10.
15. `--json` -> stdout is one line that `JSON.parse`s to `{ ok: true, dryRun: false, created: ["src/features/notes/thing.ts"], updated: [".gato/state.json"], skipped: [], toTranslate: [], nextSteps: [], tests: [] }` and nothing else is printed on stdout; refusal with `--json` -> stdout `{ ok: false, problems: ["File exists: src/features/notes/thing.ts"] }`, exit 1, stderr empty.
16. `--no-generate` -> `runGenerate` not called and `nextSteps[0]` is `"npm run gato -- generate"`; a plan with `generate: false` -> `runGenerate` not called and no such step.
17. `runGenerate` rejects with `Error("boom")` after a successful write -> exit 1, files stay written, stderr `"Files written; gato generate failed: boom. Fix it and run npm run gato -- generate\n"` (open question 8).
18. A directory with `gato/gato.json` -> exit 1, stderr `"Nothing was written:\n- gato new creates project features; in the GatoJS repository write a GatoJS module by hand: https://docs.gatojs.com/contributing/new-kit-module\n"`; a directory without `.gato/state.json` -> `"- No .gato/state.json here: run gato new inside a GatoJS project"`.
19. `argv: []` -> exit 1, stderr `"Specify what to create: thing\n"` (the registered kinds, comma separated); `argv: ["widget"]` -> `"Unknown kind: widget. Kinds: thing\n"`; `argv: ["thing", "notes", "--force"]` -> `"Unknown option: --force\n"`; `argv: ["thing"]` -> `"Specify the feature\n"` (the kind's first positional name).
20. `usage("bundle")` contains `"npm run gato -- new <kind> <args> [--dry-run] [--json] [--no-generate]"`; `usage("npm")` contains `"gato new <kind> <args>"`; `runMetaCommand(["new", "thing"], identity)` -> `null`.
21. `writeState` on a fixture state writes the same bytes as before the refactor (the expected file is typed in the test), and `renderState` of that state returns those bytes.
22. Property (`test.prop`): any string matching `KEBAB_NAME` with length 2 to 50 that is not reserved gives `featureNameProblem(..., "new") === null`; any string containing `/`, `.`, `\`, a quote, a backtick, `$`, a space or a newline gives a non-null problem.

### Mutations to kill

- The pattern check removed or loosened (trailing hyphen, upper case, length) -> behaviors 1, 3, 22.
- The `..` / empty segment / absolute path check of page paths removed -> behavior 5.
- The `realpath` check removed (symbolic link followed outside) -> behavior 8.
- A Gato file, a generated file or a test path accepted -> behavior 8.
- An existing file overwritten instead of refused -> behavior 10.
- A partial write after one problem (writes before validation) -> behaviors 10, 11.
- Rollback skipping created files or restored edits -> behavior 12.
- `--dry-run` writing a file or calling generate -> behavior 14.
- Human text on stdout with `--json` -> behavior 15.
- `--no-generate` ignored -> behavior 16.
- The GatoJS repository check removed -> behavior 18.

Gates: `npm run verify` (runs the `packages/gato-cli` tests, the bundle build and the CLI lint); `npm run test:mutation:task -- <files>` in `packages/gato-cli`; the `gato-code-review` skill; the `gato-security-review` skill (path traversal, symbolic links).

Done when: every behavior is green, the bundle is rebuilt, and `node .gato/bin/gato.mjs new` in a created project prints `Specify what to create: ` with an empty kind list (kinds arrive in T2 to T5).

How to verify yourself: `npm test --prefix packages/gato-cli -- src/scaffold`; then `node .gato/bin/gato.mjs create /tmp/try-gato --yes --source "$PWD" --modules "" --no-install` and, inside `/tmp/try-gato`, `node .gato/bin/gato.mjs new widget` (expect `Unknown kind: widget. Kinds: `) and `node .gato/bin/gato.mjs help` (expect the `new` line). In this repository `node .gato/bin/gato.mjs new feature x` must refuse with the GatoJS repository message.

## T2. `gato new feature`

**Branch:** `feat/gato-new-t2-feature` · Depends on: T1 · Status: todo · Model: opus · Estimate: M (5 to 6 h)

Versions: none (integration branch).

Why: the first five manual steps of the guide (module, i18n, `projectModules` entry, catalogue, page, `gato generate`) are where newcomers lose the most time, and each has a rule a test enforces late. After this task `npm run gato -- new feature notes` gives a registered, protected, empty feature and `npm run verify` passes. Spec: [D3][d3] (first bullet), [D6][d6], [D9][d9]; goal 1.

Seams:

- `packages/gato-cli/src/scaffold/kinds/feature.ts` (new): `export const featureKind: ScaffoldKind` (positionals `["feature"]`; options `icon` (string, default `box`, pattern `^[a-z0-9]+(-[a-z0-9]+)*$`), `no-page` (boolean)).
- `packages/gato-cli/src/scaffold/templates/module.ts` (new): `export function moduleTemplate(input: { feature: string; icon: string; withPage: boolean }): string`.
- `packages/gato-cli/src/scaffold/templates/i18n.ts` (new): `export function addMessages(previous: string | null, path: string, messages: Record<string, string | Record<string, string>>): { next: string; skipped: SkippedEntry[] }` (adds missing keys, keeps existing ones, reports a different text as skipped; output `JSON.stringify(value, null, 2) + "\n"`). T4 and T5 reuse it.
- `packages/gato-cli/src/scaffold/templates/extension-points.ts` (new): `export function addCatalogEntries(previous: string | null, input: { feature: string; nav?: Record<string, string>; commands?: Record<string, string> }): string` (T4 reuses it for commands).
- `packages/gato-cli/src/scaffold/templates/page.ts` (new): `export function pageTemplate(input: { feature: string; segments: string[]; titleKey: string; query: null | { kind: "list" | "get"; exportName: string; fileName: string } }): string` (T2 uses `query: null`, `segments: ["notes"]`, `titleKey: "title"`; T5 adds the rest).
- `packages/gato-cli/src/scaffold/state-edit.ts` (new): `export function addProjectModule(state: GatoState, entry: { name: string; description: string; files: string[] }): GatoState`; `export function addManifestEntries(state: GatoState, feature: string, add: { files?: string[]; schemaRelations?: { model: string; field: string }[] }): GatoState` (T3 and T5 reuse it).
- `scaffold/kinds/index.ts`: `SCAFFOLD_KINDS = [featureKind]`.
- `cli.ts` usage: `${name} new feature <name> [--icon <lucide-name>] [--no-page]`.
- Tests: `packages/gato-cli/src/scaffold/__tests__/feature-kind.test.ts`, `templates-module.test.ts`, `templates-i18n.test.ts`, `feature-generate.test.ts` (one real `generate` run in a project made with `createProject` from `src/__tests__/helpers.ts`).

### Behaviors

1. `new feature notes` in a project with locales `["pl", "en"]` -> creates exactly `src/features/notes/module.ts`, `src/features/notes/i18n/en.json`, `src/features/notes/i18n/pl.json`, `src/features/notes/extension-points.json`, `src/app/[locale]/(app)/notes/page.tsx`; updates `.gato/state.json`; exit 0.
2. `src/features/notes/module.ts` equals:

   ```ts
   import { defineModule } from "@/shared/lib/modules/define-module";

   export default defineModule({
     key: "notes",
     nav: [
       {
         id: "notes.home",
         href: "/notes",
         labelKey: "nav",
         icon: "box",
         order: 100,
       },
     ],
     routePrefixes: ["/notes"],
     commands: [],
   });
   ```

3. `i18n/en.json` and `i18n/pl.json` both equal `{\n  "nav": "Notes",\n  "title": "Notes",\n  "empty": "No notes yet"\n}\n`; the report's `toTranslate` is `[{ path: "src/features/notes/i18n/pl.json", keys: ["nav", "title", "empty"] }]`; with locales `["de", "en", "fr"]` it lists `de.json` and `fr.json`, never `en.json`.
4. `extension-points.json` parses to `{ stability: "experimental", description: "Notes", nav: { "notes.home": { stability: "experimental", description: "Notes link in the sidebar" } } }`.
5. `readState` after the run -> `projectModules.notes.manifest` has `name: "notes"`, `version: "0.1.0"`, `description: "Notes"`, `requires: []`, `files: ["src/features/notes/**", "src/app/[locale]/(app)/notes/**"]`, `schemaRelations: []`.
6. `page.tsx` contains, in this order, `setRequestLocale(locale);`, `await requireModuleAccess("notes");`, `getTranslations("notes")`, `{t("title")}`, `{t("empty")}`; exports `default async function NotesPage`; contains no `organizationId` and no `prisma`.
7. `--icon notebook-pen` -> `icon: "notebook-pen",`; `--icon "Box!"` -> refusal `'Icon "Box!": use a lucide icon name such as box or notebook-pen'`.
8. `--no-page` -> `nav: [],` in `module.ts`, no `page.tsx`, no `nav` key in `extension-points.json`, `files: ["src/features/notes/**"]`, and the i18n files hold only `title` and `empty`.
9. `new feature time-off` -> `key: "time-off"`, nav id `"time-off.home"`, `href: "/time-off"`, `"nav": "Time off"`, `"empty": "No time off yet"`, page component `TimeOffPage`.
10. `new feature notes` when `notes` exists -> refusal `"Feature notes already exists in projectModules"` and nothing written; `new feature dashboard` -> `'Feature name "dashboard" belongs to the GatoJS module core'`.
11. A folder `src/features/notes/` that exists without a `projectModules` entry -> refusal `"Folder src/features/notes already exists"`. `addMessages` on `{ "title": "My notes" }` with the feature messages -> keeps `"My notes"`, adds `nav` and `empty`, and returns skipped `[{ path: "src/features/notes/i18n/en.json", reason: 'key title has different text: kept "My notes"' }]`.
12. In a project created from this repository (`createProject`), after `new feature notes` with the real `generate`: `src/modules.data.generated.ts` contains `import notesModule from "@/features/notes/module";` and `src/extension-points.generated.ts` contains `key: "notes.home"`; a second `npm run gato -- generate` prints `No changes`.
13. The report's `tests` -> `[{ kind: "page", path: "src/app/[locale]/(app)/notes/__tests__/page.test.tsx", subjects: ["NotesPage"] }]`; `nextSteps` -> `["npm run gato -- new model notes <Name>", "npm run verify"]`.
14. No written file contains `Gato Project`, `gato-project` or `gato_project`, nor a path under `__tests__/`.

### Mutations to kill

- `requireModuleAccess` missing from the page template -> behavior 6.
- The nav item kept with `--no-page` -> behavior 8.
- `en` listed under `toTranslate`, or a non-`en` locale missing -> behavior 3.
- The page glob missing from `files` (the `module-entry-points-check-enabled` test would fail in the project) -> behavior 5.
- An existing i18n text overwritten -> behavior 11.
- `generate: false` in the plan -> behavior 12.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill.

Done when: behaviors green, bundle rebuilt, and in a created project `npm run gato -- new feature notes && npm run verify` passes.

How to verify yourself: create `/tmp/try-gato` as in T1 (with install this time, without `--no-install`), run `npm run gato -- new feature notes --dry-run`, then without `--dry-run`, then `npm run verify` and `npm run dev`: the sidebar shows "Notes" and `/notes` shows the heading and "No notes yet".

## T3. `gato new model`

**Branch:** `feat/gato-new-t3-model` · Depends on: T2 · Status: todo · Model: sonnet · Estimate: M (4 to 5 h)

Versions: none (integration branch).

Why: the model shape (native uuid id, required `organizationId`, index, cascade relation, back-relation through `schemaRelations`) is enforced by `prisma-ids-are-native-uuids` and the runtime tenant-scope guard, and is easy to get subtly wrong. Spec: [D3][d3] (second bullet), [D6][d6], [D10][d10].

Seams:

- `packages/gato-cli/src/scaffold/kinds/model.ts` (new): `export const modelKind: ScaffoldKind` (positionals `["feature", "Name"]`; option `table` (string)).
- `packages/gato-cli/src/scaffold/templates/prisma-model.ts` (new): `export function modelTemplate(input: { model: string; table: string }): string`; `export function snakePlural(model: string): string`; `export function relationFieldName(model: string): string`.
- `packages/gato-cli/src/scaffold/prisma-models.ts` (new, line scan, no Prisma parser): `export type PrismaModelBlock = { name: string; file: string; fields: { name: string; type: string; attributes: string }[] }`; `export async function readPrismaModels(projectDir: string): Promise<PrismaModelBlock[]>` (every `prisma/schema/*.prisma`); `export function requiredColumns(block: PrismaModelBlock, knownModels: readonly string[]): string[]` (no `?`, no `[]`, no `@default`, no `@updatedAt`, not a relation, not `id`, `organizationId`, `createdAt`, `updatedAt`). T4 uses both.
- `scaffold/kinds/index.ts`: appends `modelKind`; `cli.ts` usage `${name} new model <feature> <Name> [--table <name>]`.
- Tests: `packages/gato-cli/src/scaffold/__tests__/{model-kind,prisma-models,templates-prisma-model}.test.ts`.

### Behaviors

1. `new model notes Note` with no `prisma/schema/notes.prisma` -> creates it with exactly:

   ```prisma
   model Note {
     id             String   @id @default(uuid(7)) @db.Uuid
     organizationId String   @map("organization_id") @db.Uuid
     createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
     updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz

     organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

     @@index([organizationId])
     @@map("notes")
   }
   ```

   (the layout `npx prisma format` prints) and `readState` shows `projectModules.notes.manifest.schemaRelations` `[{ model: "Organization", field: "notes Note[]" }]` and `files` ending with `"prisma/schema/notes.prisma"`.

2. A second `new model notes Tag` -> `notes.prisma` keeps the `Note` block byte for byte, then one empty line, then the `Tag` block with `@@map("tags")`; `schemaRelations` gains `{ model: "Organization", field: "tags Tag[]" }`; `files` lists `prisma/schema/notes.prisma` once.
3. `snakePlural`: `"Note"` -> `"notes"`, `"ApiKey"` -> `"api_keys"`, `"Category"` -> `"categories"`, `"Day"` -> `"days"`, `"Box"` -> `"boxes"`, `"Match"` -> `"matches"`, `"Status"` -> `"statuses"`; `relationFieldName("ApiKey")` -> `"apiKeys"`, `"Category"` -> `"categories"`.
4. `--table note_items` -> `@@map("note_items")`; `--table "Notes"` -> refusal `'Table name "Notes": use lowercase letters, digits and underscores, start with a letter'`.
5. `new model notes Organization` (exists in `prisma/schema/organizations.prisma`) -> refusal `"Model Organization already exists in prisma/schema/organizations.prisma"`; `new model notes note` -> the T1 model name message.
6. `new model billing Invoice` where `billing` is not a project feature -> the T1 "existing" message.
7. A `schemaRelations` entry `{ model: "Organization", field: "notes Memo[]" }` declared by another module -> refusal `'Relation field Organization.notes is already declared by module <module>; pass another model name'`.
8. `nextSteps` -> `["npx prisma migrate dev --name add-note", "npm run db:generate"]`; `tests` -> `[]`; the report says nothing about running the migration itself, and no process is spawned (the test injects no runner and asserts `node:child_process` is not imported by `scaffold/`).
9. `requiredColumns` on a block with `title String`, `body String?`, `done Boolean @default(false)`, `tags String[]`, `authorId String @db.Uuid`, `author User @relation(fields: [authorId], references: [id])` and the fixed columns -> `["title", "authorId"]`.
10. `readPrismaModels` on two files -> every `model X {` block with its file; `enum`, `view` and comment lines (`//`) are ignored.

### Mutations to kill

- `@db.Uuid` missing on `id` or `organizationId` -> behavior 1.
- `onDelete: Cascade` or `@@index([organizationId])` missing -> behavior 1.
- The `schemaRelations` entry missing (the back-relation would never be generated) -> behavior 1.
- Appending replaces the file -> behavior 2.
- A `?` or `@default` column reported as required -> behavior 9.
- The existing-model check removed -> behavior 5.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill.

Done when: behaviors green, bundle rebuilt, and in a created project `new feature notes`, `new model notes Note`, `npx prisma migrate dev --name add-note`, `npm run db:generate` and `npm run verify` pass (`migrate dev` does not regenerate the Prisma Client in Prisma 7, so without `db:generate` the typecheck runs against a client with no `prisma.note`).

How to verify yourself: in `/tmp/try-gato` (T2, which already ran `new feature notes`), start the database (`docker compose up -d db`), run the other four commands above, then open `prisma/schema/organizations.prisma`: the `gato:relations` region holds `notes Note[]`.

## T5. `gato new page`

**Branch:** `feat/gato-new-t5-page` · Depends on: T2 · Status: todo · Model: sonnet · Estimate: M (4 to 5 h)

Versions: none (integration branch).

Why: a page outside a module's `files`, or without `requireModuleAccess`, fails `module-entry-points-check-enabled` or leaks a disabled module. Spec: [D3][d3] (last bullet), [D6][d6] (page path rule).

Seams:

- `packages/gato-cli/src/scaffold/kinds/page.ts` (new): `export const pageKind: ScaffoldKind` (positionals `["feature", "path"]`; option `query` (string)).
- `packages/gato-cli/src/scaffold/module-file.ts` (new, line scan): `export function readRoutePrefixes(source: string): string[] | null` (`null` when `routePrefixes` is not a plain array of string literals); T4 adds the `commands` edit to the same file.
- `packages/gato-cli/src/scaffold/query-file.ts` (new): `export function detectQuery(source: string, exportName: string): { kind: "list" | "get" } | null` (`get` when the export's parameter list is `(id: string)`, `list` when empty).
- `templates/page.ts`: the `segments`, `titleKey` and `query` cases.
- `scaffold/kinds/index.ts`: appends `pageKind`; `cli.ts` usage `${name} new page <feature> <path> [--query <name>]`.
- Tests: `packages/gato-cli/src/scaffold/__tests__/{page-kind,module-file,query-file,templates-page}.test.ts`. Query files in these tests are written by hand in the fixture (T4's generator is not needed).

### Behaviors

1. `new page notes 'notes/[id]'` after `new feature notes` -> creates `src/app/[locale]/(app)/notes/[id]/page.tsx` with the props type `params: Promise<{ locale: string; id: string }>`, component `NotesByIdPage`, `await requireModuleAccess("notes");`, `{t("page-notes-id")}`; adds `"page-notes-id": "Notes"` to every locale file; updates no `files` entry (the path is under `src/app/[locale]/(app)/notes/**`).
2. `new page notes 'billing/x'` with `routePrefixes: ["/notes"]` -> refusal `'Page path "billing/x" is outside the routes of feature notes (/notes)'`; `'notes-extra'` -> the same message (a prefix matches only at a segment boundary).
3. `routePrefixes: ["/notes", "/memos"]` (edited by hand) and `new page notes memos` -> creates `src/app/[locale]/(app)/memos/page.tsx` and adds `src/app/[locale]/(app)/memos/**` to `files`.
4. `routePrefixes: ROUTES` (not a literal) -> refusal `"Cannot read routePrefixes in src/features/notes/module.ts; keep it a plain array of strings"`.
5. `--query get-note` with `services/queries/get-note-query.ts` exporting `getNoteQuery(id: string)` and path `notes/[id]` -> the page imports `getNoteQuery` from `@/features/notes/services/queries/get-note-query`, calls it with `id`, calls `notFound()` from `next/navigation` when the result is `null`, and renders `{note.id}`.
6. `--query get-note` on path `notes/archive` (no param) -> refusal `"Query get-note takes an id; use a page path that ends with a [param] segment"`.
7. `--query list-notes` exporting `listNotesQuery()` -> the page renders `t("empty")` when the list is empty and a `<ul>` with one `<li key={note.id}>{note.id}</li>` per row otherwise.
8. `--query missing` -> refusal `"Query missing not found: src/features/notes/services/queries/missing-query.ts"`; a file whose export has another signature -> `"Cannot read the signature of listNotesQuery in src/features/notes/services/queries/list-notes-query.ts"`.
9. `new page notes notes` when the index page exists -> refusal `"File exists: src/app/[locale]/(app)/notes/page.tsx"`.
10. `tests` -> `[{ kind: "page", path: "src/app/[locale]/(app)/notes/[id]/__tests__/page.test.tsx", subjects: ["NotesByIdPage"] }]`.

### Mutations to kill

- `requireModuleAccess` missing from the page template -> behavior 1.
- The route prefix check removed or matching `notes-extra` -> behavior 2.
- The `files` glob not added for a new prefix -> behavior 3.
- `notFound()` missing for a `get` query -> behavior 5.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill.

Done when: behaviors green, bundle rebuilt, and in a created project `new feature notes`, `new page notes 'notes/[id]'` and `npm run verify` pass.

How to verify yourself: in `/tmp/try-gato`, run the two commands and open `/notes/0192f0b4-0000-7000-8000-000000000000` with `npm run dev`: the heading "Notes" shows; disable the module in `src/gato.config.ts` and the page returns 404.

## T4. `gato new query` and `gato new command`

**Branch:** `feat/gato-new-t4-data` · Depends on: T3 · Status: todo · Model: opus · Estimate: L (8 to 10 h)

Versions: none (integration branch).

Why: queries and commands carry the rules that matter most: the `organizationId` filter, the guard before Prisma, the service mode confirmation through `runCommand`, the `commands` declaration, the catalogue entry and coded errors. A template that gets them right once removes the most common review findings. Spec: [D3][d3] (third and fourth bullets), [D4][d4], [D5][d5], [D10][d10].

Seams:

- `packages/gato-cli/src/scaffold/kinds/query.ts` (new): `export const queryKind: ScaffoldKind` (positionals `["feature", "name"]`; options `kind` (`list` | `get`, default `list`), `model` (string)).
- `packages/gato-cli/src/scaffold/kinds/command.ts` (new): `export const commandKind: ScaffoldKind` (positionals `["feature", "name"]`; options `kind` (`create` | `update` | `delete` | `custom`, default `create`), `model` (string), `permission` (string)).
- `packages/gato-cli/src/scaffold/templates/query.ts` (new): `export function queryTemplate(input: { feature: string; name: string; kind: "list" | "get"; model: string }): string`.
- `packages/gato-cli/src/scaffold/templates/command.ts` (new): `export function commandTemplate(input: { feature: string; name: string; kind: "create" | "update" | "delete" | "custom"; model: string | null; permission: string | null }): string`.
- `packages/gato-cli/src/scaffold/templates/contracts.ts` (new): `export function addRowType(previous: string | null, model: string): string` (`contracts/<feature>.types.ts`: `export type <Model>Row = { id: string; createdAt: Date; updatedAt: Date };`); `export function addInputSchema(previous: string | null, input: { schemaName: string; withId: boolean }): string` (`contracts/<feature>.schemas.ts`, adds `import { z } from "zod";` and, with an id, `import { idSchema } from "@/shared/lib/ids";` when missing).
- `scaffold/module-file.ts`: `export function addCommandKey(source: string, key: string): { next: string } | { problem: string }` (only a plain array literal of strings; one line when `  commands: [<items>],` fits in 80 columns, else one item per line, as Prettier prints it); `export function declaredPermissions(source: string): string[] | null`.
- `scaffold/kinds/index.ts`: appends `queryKind`, `commandKind`; `cli.ts` usage lines `${name} new query <feature> <name> [--kind list|get] [--model <Name>]` and `${name} new command <feature> <name> [--kind create|update|delete|custom] [--model <Name>] [--permission <key>]`.
- Tests: `packages/gato-cli/src/scaffold/__tests__/{query-kind,command-kind,module-file-commands,templates-query,templates-command,templates-contracts}.test.ts`.

Fixture: `P2` = `P` after `new feature notes` and `new model notes Note`.

### Behaviors

1. `new query notes list-notes` in `P2` -> creates `src/features/notes/services/queries/list-notes-query.ts` which starts with `import "server-only";`, exports `async function listNotesQuery(): Promise<NoteRow[]>`, contains `await requireModuleAccess("notes")` before `prisma.note.findMany(`, `where: { organizationId },`, `orderBy: { createdAt: "desc" },`, `select: { id: true, createdAt: true, updatedAt: true },`; creates `contracts/notes.types.ts` equal to `export type NoteRow = {\n  id: string;\n  createdAt: Date;\n  updatedAt: Date;\n};\n`.
2. `new query notes get-note --kind get` -> `export async function getNoteQuery(id: string): Promise<NoteRow | null>`, `idSchema.safeParse(id)` returning `null` when invalid, `prisma.note.findFirst(` with `where: { id: parsed.data, organizationId },`; `contracts/notes.types.ts` keeps one `NoteRow`.
3. `new command notes create-note` in `P2` -> creates `services/commands/create-note-command.ts` whose first line is `"use server";`, which contains `key: "notes.create-note",`, `module: "notes",`, `access: "module",`, `input: createNoteSchema,`, `failureCode: "notes.create-note-failed",`, `deniedCode: "notes.create-note-denied",`, `invalidInputCode: () => "notes.create-note-invalid",`, `data: { organizationId: context.organizationId },`, and exports `async function createNoteCommand(\n  input: unknown,\n  confirmation?: unknown,\n): Promise<CreateNoteResult>` returning `runCommand(createNote, input, confirmation)`; `contracts/notes.schemas.ts` gains `export const createNoteSchema = z.object({});`.
4. The same run edits `module.ts` from `commands: [],` to `commands: ["notes.create-note"],`; `extension-points.json` gains `commands: { "notes.create-note": { stability: "experimental", description: "Create note" } }`; every locale file gains `errors` with `create-note-failed`, `create-note-denied`, `create-note-invalid` and the texts of "Messages and locale"; `toTranslate` lists `pl.json` with keys `["errors.create-note-failed", "errors.create-note-denied", "errors.create-note-invalid"]`.
5. A third command whose key makes the one-line array longer than 80 columns -> `commands: [\n    "notes.create-note",\n    "notes.delete-note",\n    "notes.archive-notes-older-than-a-year",\n  ],`.
6. `commands: COMMANDS` in `module.ts` -> refusal `'Cannot edit commands in src/features/notes/module.ts; add "notes.create-note" to its commands array by hand'`, nothing written (the plan is refused as a whole).
7. `--kind delete` (`delete-note`) -> `export const deleteNoteSchema = z.object({ id: idSchema });`, `prisma.note.deleteMany({\n      where: { id, organizationId: context.organizationId },\n    })`, `failure("notes.delete-note-not-found")` when `count === 0`, i18n `errors.delete-note-not-found` = `"Note not found"`.
8. `--kind update` (`update-note`) -> `z.object({ id: idSchema })`, `prisma.note.updateMany(` with `where: { id, organizationId: context.organizationId }` and `data: { updatedAt: new Date() }`, `failure("notes.update-note-not-found")` when `count === 0`.
9. `--kind custom` (`archive-notes`) -> no `prisma` import, `run: async (): Promise<ArchiveNotesResult> => ({ success: true, data: null })`, `export const archiveNotesSchema = z.object({});`, still `runCommand` and the `commands` entry.
10. A feature without a model: `new command notes create-note` -> refusal `"Feature notes has no model; run: npm run gato -- new model notes <Name>, or use --kind custom"`; `new query notes list-notes` -> `"Feature notes has no model; run: npm run gato -- new model notes <Name>"`; with two models and no `--model` -> `"Feature notes has several models (Note, Tag); pass --model <Name>"`; `--model Memo` -> `"Model Memo is not in prisma/schema/notes.prisma"`.
11. Model `Note` with `title String` added by hand: `--kind create` and `--kind update` -> refusal `"Model Note has required columns: title. Use --kind custom, or write the command by hand"`; `--kind delete` -> no refusal.
12. `--permission notes.manage` with `permissions: { "notes.manage": ... }` declared in `module.ts` -> the command has `permission: "notes.manage",`; undeclared -> `"Permission notes.manage is not declared in src/features/notes/module.ts"`; `--permission billing.manage` -> `'Permission "billing.manage" must start with "notes."'`.
13. `new command notes create-note` twice -> the second refuses with `"File exists: src/features/notes/services/commands/create-note-command.ts"` and `module.ts` is unchanged (no duplicate key).
14. `tests` for `create-note` -> `[{ kind: "isolation", path: "src/features/notes/services/__tests__/notes-isolation.integration.test.ts", subjects: ["createNoteCommand"] }, { kind: "unit", path: "src/features/notes/services/commands/__tests__/create-note-command.test.ts", subjects: ["createNoteCommand"] }]`; for `list-notes` -> one isolation hint with `subjects: ["listNotesQuery"]`; `nextSteps` -> `["npm run verify"]`.
15. Property (`test.prop`): for any valid kebab `name`, the output of `addCommandKey(source, "notes.<name>")` contains `"notes.<name>"` exactly once, and `addCommandKey` on that output with the same key returns the output unchanged, never a duplicate.

### Mutations to kill

- `organizationId` missing from a query template's `where` -> behaviors 1, 2.
- `requireModuleAccess` moved after the Prisma call or removed -> behavior 1.
- `runCommand` replaced by a direct `run` call (no guard, no service mode confirmation) -> behavior 3.
- `"use server"` missing -> behavior 3.
- The `commands` edit skipped (runtime `command not declared by module`) -> behavior 4.
- The catalogue entry skipped (`missing from EXTENSION_POINTS.md`) -> behavior 4.
- `{ id, organizationId }` reduced to `{ id }` in `get`, `update`, `delete` -> behaviors 2, 7, 8.
- The required-column check removed -> behavior 11.
- A duplicate key written on a retry -> behaviors 13, 15.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill; the `gato-security-review` skill (generated tenant code).

Done when: behaviors green, bundle rebuilt, and in a created project the first seven commands of the T6 list (all but `new page`, which T5 adds and which may not be merged yet), `npx prisma migrate dev --name add-note`, `npm run db:generate` and `npm run verify` pass. T6 runs all eight.

How to verify yourself: in `/tmp/try-gato` after T3's steps, run `npm run gato -- new query notes list-notes`, `npm run gato -- new command notes create-note --json`, then `npm run verify`; read the JSON `tests` list and check the files it names do not exist (the generator writes no tests).

## T6. CI smoke run in a created project

**Branch:** `ci/gato-new-t6-smoke` · Depends on: T2, T3, T4, T5 · Status: todo · Model: opus · Estimate: M (5 to 6 h)

Versions: none (integration branch).

Why: unit tests prove the templates print what this plan says; only a real project proves the output passes the rules core enforces today, and keeps passing when a core rule changes later. Spec: [D14][d14], goal 6, open question 5.

Seams:

- `scripts/gato/ci/scaffold-smoke.sh` (new; the spec said `scripts/gato/`, this plan follows the existing `scripts/gato/ci/` layout, open question 2): runs in the created project, `set -euo pipefail`, then:
  1. `npm run gato -- new feature notes`, `new model notes Note`, `new query notes list-notes`, `new query notes get-note --kind get`, `new command notes create-note`, `new command notes delete-note --kind delete`, `new command notes archive-notes --kind custom`, `new page notes 'notes/[id]' --query get-note`;
  2. `npx prisma generate`: the project installed (and ran `postinstall`'s `prisma generate`) before `Note` existed, and in Prisma 7 the job's later `prisma migrate dev` does not regenerate the client, so without it `npm run verify` typechecks against a client with no `prisma.note` (the "Assemble fixtures" job does the same in `scripts/gato/ci/assemble-fixtures.sh`);
  3. refusal checks: `new feature notes` exits 1; `new query notes list-notes --dry-run` exits 1; `git status --porcelain` is unchanged by both;
  4. `new command notes rename-note --kind custom --dry-run --json` prints JSON whose `ok` is `true` and changes no file;
  5. `npx prettier --check src/features/notes "src/app/[locale]/(app)/notes"`;
  6. copies `scripts/gato/ci/scaffold-fixture/notes-isolation.integration.test.ts` to `src/features/notes/services/__tests__/`;
  7. `git add -A` (the job's later diff check compares the working tree with the index).
- `scripts/gato/ci/scaffold-fixture/notes-isolation.integration.test.ts` (new; modelled on `packages/gato-cli/src/__tests__/fixtures/invoices-module/src/features/invoices/__tests__/invoices-isolation.integration.test.ts`): two organizations; `createNoteCommand({})` as a member of A creates a note in A only; `listNotesQuery()` as A returns only A's notes; `getNoteQuery(<B's note id>)` as A -> `null`; `deleteNoteCommand({ id: <B's note id> })` as A -> `{ success: false, code: "notes.delete-note-not-found" }` and B's note still exists; a superadmin in service mode without confirmation -> `createNoteCommand({})` fails with the service mode code and creates nothing.
- `.github/workflows/gatojs.yml`, job "Assemble": a step `Scaffold every kind` with `if: matrix.combo.name == 'core'`, working directory the created project, `run: bash "$GITHUB_WORKSPACE/scripts/gato/ci/scaffold-smoke.sh"`, placed after "No placeholders left in the project" and before "Validate schema", so the existing migrate, generate diff, verify and integration steps run on the scaffold.
- `scripts/gato/__tests__/gatojs-workflow-scaffold-smoke.test.ts` (new; repository-only, so not in `src/__tests__/`): reads the workflow and the script.
- PR body: proposes `"src/scaffold/"` for `critical` in `packages/gato-cli/mutation-gate.json`; the owner adds it (spec D14), unless already added at T1's merge (open question 13).

### Behaviors

1. The workflow's Assemble job has a step named `Scaffold every kind` whose `if` is `matrix.combo.name == 'core'` and whose `run` is `bash "$GITHUB_WORKSPACE/scripts/gato/ci/scaffold-smoke.sh"`; its index is greater than that of `No placeholders left in the project` and less than that of `Validate schema`.
2. `scaffold-smoke.sh` contains each of the eight `npm run gato -- new ...` lines of the seam, `npx prisma generate` after them, `git add -A` after that, and `set -euo pipefail` as its first command line.
3. The `core` combo of Assemble on the T6 pull request is green: `prisma validate`, `prisma migrate dev --name init` (the `notes` table is created), `gato generate` with `git diff --exit-code`, `npm run verify` (including `server-entrypoints-guard`, `command-error-codes`, `extension-points-exist`, `prisma-ids-are-native-uuids`, `i18n-keys-exist-in-every-locale`), and `npm run test:integration` with the fixture test.
4. A deliberate break proves the gate (done once on a scratch commit, reverted before review, linked in the PR body): removing `organizationId` from the list query template makes the integration step fail; removing `runCommand` from the command template makes `npm run verify` fail.
5. The other combos of Assemble do not run the step (their logs show it skipped).

### Mutations to kill

- The `if` condition dropped or misspelt (the step runs everywhere or nowhere) -> behaviors 1, 5.
- `git add -A` removed (the diff check fails on the scaffold's own changes) -> behaviors 2, 3.
- `npx prisma generate` removed (the typecheck in `npm run verify` fails on `prisma.note`) -> behaviors 2, 3.

Gates: `npm run verify`; the GatoJS workflow on the PR (Assemble `core` green); the `gato-code-review` skill.

Done when: the Assemble `core` job is green with the step, the scratch-commit run of behavior 4 is linked in the PR body, and the critical-list proposal is in the PR body.

How to verify yourself: with `GATO=<path to your GatoJS checkout>` and a fresh `/tmp/try-gato` (with install, database up), run `GITHUB_WORKSPACE="$GATO" bash "$GATO/scripts/gato/ci/scaffold-smoke.sh"` inside the project, then `npx prisma migrate dev --name init`, `npm run gato -- generate && git diff --exit-code`, `npm run verify`, and `INTEGRATION_DATABASE_URL=<your own test database> npm run test:integration`.

## T7. Skill, `AGENTS.md`, README, ADR 105, versions, release note

**Branch:** `chore/gato-new-t7-release` · Depends on: T1 to T6 · Status: todo · Model: sonnet · Estimate: M (3 to 4 h)

Versions: the one bump (see Versions).

Why: agents find features through the Task Router and the `gato-new-module` skill; without them the commands stay unused. The decision needs an ADR, and the CLI, core and `create-gato-app` versions must move together so `gato update` delivers the new bundle with the skill that names it. Spec: [D15][d15], [Versions and ADR][versions], [Docs to update][docs] (repository bullet).

Seams:

- `.agents/skills/gato-new-module/SKILL.md` section 2: leads with the commands (`npm run gato -- new feature <x>`, `new model`, `new query`, `new command`, `new page`, with `--dry-run` and `--json`), then a short "What each command writes" list, then the rules as today (the tests, `gato-task`, isolation tests). Keeps every sentence the tests `mail-api-docs.test.ts`, `agent-workflow-is-shipped.test.ts`, `agent-files-name-the-task-mode.test.ts` and `only-owners-write-the-user-model.test.ts` look for.
- `AGENTS.md`: the Task Router row "New feature or module" starts with `npm run gato -- new feature <x>` (then the skill, as today); the Commands block gains `npm run gato -- new <kind> <args>   # scaffold a feature, model, query, command or page (--dry-run, --json)`. Edited by hand, no `prettier --write`.
- `packages/gato-cli/README.md`: a `gato new` section in "Commands inside a project".
- `docs/adrs/105-gato-new-scaffolds-project-building-blocks-from-templates-in-the-cli-bundle.md` (new) and its row in `docs/adrs/README.md`.
- `gato/modules/core.json`, `packages/gato-cli/package.json`, `packages/create-gato-app/package.json` (version and the exact `gato-cli` pin), `npm run gato -- state sync`, rebuilt `.gato/bin/gato.mjs`, `package-lock.json`.
- `scripts/gato/__tests__/gato-new-release.test.ts` (new, repository-only; modelled on `scripts/gato/__tests__/mail-transports-release.test.ts`).
- Release note (the final PR body, merged with a `feat(cli):` subject): new `gato new feature|model|query|command|page`; generators write no tests and never overwrite files; `--dry-run` and `--json`; the skill and the router lead with the commands.

### Behaviors

1. `npm run gato -- doctor --agents` -> passes (`AGENTS.md` within its size budget); `src/__tests__/architecture/documented-commands-exist.test.ts` and `cited-paths-exist.test.ts` pass.
2. `gato-new-release.test.ts`: `gato/modules/core.json` version is `"0.75.0"`, `packages/gato-cli/package.json` `"0.36.0"`, `packages/create-gato-app/package.json` `"0.6.1"` with `dependencies["gato-cli"]` `"0.36.0"`, `gato/gato.json` `gatoFormat` still `21` (values adjusted to the next free ones if another lane released first; the test is then updated in the same PR).
3. `docs/adrs/README.md` has the row `| [105](105-gato-new-scaffolds-project-building-blocks-from-templates-in-the-cli-bundle.md) | gato new scaffolds project building blocks from templates in the CLI bundle; generators write no tests and never overwrite files | Accepted |`.
4. `git diff origin/feat/gato-new -- AGENTS.md` touches only the Task Router row and one Commands line.
5. `npm run test:e2e` on the integration branch -> green (nothing in the app changed; the check guards the bundle rebuild).

### Mutations to kill

None (documentation and versions; behavior 2 is the version check).

Gates: `npm run verify`; `npm run test:integration`; the whole-branch `gato-code-review` and `gato-security-review` skills; the PR from `feat/gato-new` to `main` (a human merges).

Done when: the PR to `main` is green and its body holds the release note and the task table.

How to verify yourself: `npm run gato -- doctor --agents`; `npx vitest run scripts/gato/__tests__/gato-new-release.test.ts`; read the skill as a newcomer and check every command it names runs in `/tmp/try-gato`.

## T8. gatojs-docs pages

**Branch:** gatojs-docs `docs/gato-new` · Depends on: T7 on `main` · Status: todo · Model: sonnet · Estimate: M (3 to 4 h)

Versions: none (separate repository).

Why: the public guide builds `notes` by hand in nine steps and names no command (spec [Current state][current], guide row). Spec: [Docs to update][docs] (gatojs-docs bullet), [D15][d15].

Seams:

- `guides/build-a-feature.mdx`: part 1 runs `npm run gato -- new feature notes`, `new model notes Note`, `new query notes list-notes`, `new command notes create-note`, then a "What the commands wrote" box per file, then the tests through `gato-task` as today; the hand-written stubs (`"use server"; export {};`) are replaced by the generated files.
- `guides/finish-a-feature.mdx`: the page with `new page notes 'notes/[id]' --query get-note`.
- `cli/overview.mdx`: a `gato new` section (kinds, arguments, `--dry-run`, `--json` report fields, refusals, no tests, no overwrite).
- Release notes page for the core minor and `gato-cli`.

### Behaviors

1. The docs build and link check pass.
2. Every command and every output line quoted in the docs equals a literal from T1 to T5 behaviors (refusal messages, `nextSteps`, file contents).

### Mutations to kill

None (documentation only).

Gates: the gatojs-docs build and link check; a human review.

Done when: the gatojs-docs PR is merged; the gatojs-website needs no change unless its features page lists CLI commands (check it).

How to verify yourself: follow the updated guide from a fresh `npx create-gato-app` project, command by command, and compare each output with the page.

## Versions (the one bump, in T7)

| Item                          | Change                                                              | Why                                                                                         |
| ----------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `gato/modules/core.json`      | minor, next free (0.74.0 -> 0.75.0)                                 | the bundle `.gato/bin/gato.mjs`, the `gato-new-module` skill and `AGENTS.md` are core files |
| `packages/gato-cli`           | minor, next free (0.35.0 -> 0.36.0)                                 | new command `new`                                                                           |
| `packages/create-gato-app`    | patch, next free (0.6.0 -> 0.6.1), exact pin `"gato-cli": "0.36.0"` | the exact `gato-cli` pin (`gato/CLAUDE.md` "create-gato-app")                               |
| `gato/gato.json` `gatoFormat` | unchanged (21)                                                      | state and manifest shapes do not change (spec non-goal)                                     |
| other modules                 | unchanged                                                           | no module file changes                                                                      |
| ADR                           | 105                                                                 | `gato new` scaffolds from templates in the CLI bundle; no tests, no overwrite; CI smoke     |
| GatoJS version                | minor via semantic-release                                          | `feat(cli):`                                                                                |

If another lane bumps core, `gato-cli` or `create-gato-app` first, take the next free value. Verified on `origin/main` at `1af561b1`: core 0.74.0, `gato-cli` 0.35.0, `create-gato-app` 0.6.0, `gatoFormat` 21, latest ADR 102.

## Open questions

Decisions this plan had to make that the spec did not settle. The owner accepted every one of them on 2026-12-18, as proposed.

1. [decided by the owner, 2026-12-18, as proposed] **Name pattern.** D6 reuses the project-name rule `^[a-z][a-z0-9-]{1,49}$`, which accepts `notes-` and `no--tes`; a command name like that gives an error code core rejects (`CODE_NAME` in `error-code-shape.ts`). Plan: every kebab name (feature, query, command) uses `^[a-z][a-z0-9]*(-[a-z0-9]+)*$` with 2 to 50 characters.
2. [decided by the owner, 2026-12-18, as proposed] **Smoke script path.** Plan: `scripts/gato/ci/scaffold-smoke.sh` and `scripts/gato/ci/scaffold-fixture/`, next to the other CI scripts, instead of the spec's `scripts/gato/scaffold-smoke.sh`.
3. [decided by the owner, 2026-12-18, as proposed] **Integration branch.** The spec says each task is one PR; plan: one PR each into `feat/gato-new`, versions once in T7, because every merge to `main` is released.
4. [decided by the owner, 2026-12-18, as proposed] **Task split and order.** The spec's T7 becomes T7 (repository docs, versions, release) and T8 (gatojs-docs). T4 runs after T3 (bodies need the model reader); T5 runs next to T3 and detects a query's kind from the file's signature.
5. [decided by the owner, 2026-12-18, as proposed] **Defaults the spec did not give:** nav `order: 100`; manifest `description` = the display name; catalogue entries `stability: "experimental"`; page heading key `page-<segments>`; command error texts as in "Messages and locale"; `delete` and `update` return `<feature>.<name>-not-found` when nothing matched; `update` writes `updatedAt` so the generated call has data.
6. [decided by the owner, 2026-12-18, as proposed] **Reserved feature names.** Besides `app` and GatoJS module keys, the names of core features (from `featureNameFromGlob` over installed modules' `files`, e.g. `dashboard`) and any existing `src/features/<name>/` folder are refused.
7. [decided by the owner, 2026-12-18, as proposed] **JSON report.** The spec's six fields plus `ok` and `dryRun`; a refusal is `{ ok: false, problems }`; `skipped`, `toTranslate` and `tests` are objects (`{ path, reason }`, `{ path, keys }`, `{ kind, path, subjects }`), not strings.
8. [decided by the owner, 2026-12-18, as proposed] **`gato generate` failing after the writes.** The scaffold is not rolled back (its files are correct; the failure is elsewhere); exit 1 with `Files written; gato generate failed: <message>. Fix it and run npm run gato -- generate`.
9. [decided by the owner, 2026-12-18, as proposed] **State edits rewrite `.gato/state.json` canonically** through `renderState` (extracted from `writeState`), the same output `state sync` gives.
10. [decided by the owner, 2026-12-18, as proposed] **`--icon` is checked by pattern only.** `icon` is typed `string` and the bundle has no lucide list; an unknown name renders no icon. A later step could check against the project's `lucide-react`.
11. [decided by the owner, 2026-12-18, as proposed] **The page kind extends `files`** with `src/app/[locale]/(app)/<first segment>/**` when the page is under a route prefix that no glob covers.
12. [decided by the owner, 2026-12-18, as proposed] **`--permission`** must start with `<feature>.` and appear in `permissions` of `module.ts` (line scan); the command keeps `access: "module"` and adds `permission`.
13. [decided by the owner, 2026-12-18, as proposed] **Mutation gate entry timing.** The spec has T6 propose `src/scaffold/` for the CLI `critical` list. T1 already holds the path checks; plan: the owner adds the entry when T1 merges, and T6 only checks it is there.
14. [decided by the owner, 2026-12-18, as proposed] **Relation field clash.** `new model` refuses when `Organization.<field>` is already declared by any module's `schemaRelations`, instead of picking another name.

[terms]: ../specs/2026-12-18-gato-new-scaffolding.md#gatojs-terms-used-here
[current]: ../specs/2026-12-18-gato-new-scaffolding.md#current-state
[decisions]: ../specs/2026-12-18-gato-new-scaffolding.md#decisions
[security]: ../specs/2026-12-18-gato-new-scaffolding.md#security-analysis
[versions]: ../specs/2026-12-18-gato-new-scaffolding.md#versions-and-adr
[docs]: ../specs/2026-12-18-gato-new-scaffolding.md#docs-to-update
[d1]: ../specs/2026-12-18-gato-new-scaffolding.md#d1-command-name-and-shape
[d3]: ../specs/2026-12-18-gato-new-scaffolding.md#d3-what-each-kind-writes
[d4]: ../specs/2026-12-18-gato-new-scaffolding.md#d4-query-and-command-bodies
[d5]: ../specs/2026-12-18-gato-new-scaffolding.md#d5-which-command-form
[d6]: ../specs/2026-12-18-gato-new-scaffolding.md#d6-names-and-paths
[d7]: ../specs/2026-12-18-gato-new-scaffolding.md#d7-tests
[d8]: ../specs/2026-12-18-gato-new-scaffolding.md#d8-existing-files-partial-edits-and-atomicity
[d9]: ../specs/2026-12-18-gato-new-scaffolding.md#d9-messages-in-generated-code
[d10]: ../specs/2026-12-18-gato-new-scaffolding.md#d10-fields-on-models-and-contracts
[d12]: ../specs/2026-12-18-gato-new-scaffolding.md#d12-project-mode-and-gatojs-repository-mode
[d13]: ../specs/2026-12-18-gato-new-scaffolding.md#d13-output-for-people-and-agents
[d14]: ../specs/2026-12-18-gato-new-scaffolding.md#d14-keeping-templates-in-sync-with-the-rules
[d15]: ../specs/2026-12-18-gato-new-scaffolding.md#d15-skills-guide-and-router
