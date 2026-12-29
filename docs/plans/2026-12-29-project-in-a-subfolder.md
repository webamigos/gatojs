# A project in a subfolder of a bigger repository: plan

Source request: the owner, 2026-12-28. A real project keeps its GatoJS app in `frontend/` and its own backend in a sibling folder (`backend/`, a Python service) of one git repository. Several GatoJS guards assume that the project is the root of the repository: the agent hooks protect nothing, the git hooks are not installed, and GitHub runs none of the shipped workflows. Plan the fixes. No spec. Base: `main` at `1f099799b` (`core` 0.109.4, `gato-cli` 0.51.0, `create-gato-app` 0.6.32). Task mode: strict (`npm run task:mode`).

Integration branch: none. Status: proposed.

## Goal

- Every GatoJS guard works the same in `<repo>/frontend` as in `<repo>`: the agent hooks, the git hooks, the task scripts and CI.
- A guard that cannot find what it protects says so instead of allowing everything in silence.
- `create-gato-app` can create a project inside an existing repository, with a name that is not the folder's name.

The plan adds one optional key to `.gato/state.json` (`repositoryPath`), one CLI command (`npx gato subfolder`) and one flag (`--name`). No environment variable.

## Verified current state

| #   | Problem                                                                    | Verdict                                                               | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --- | -------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `protect-gato-files` allows every edit in a subfolder project              | Confirmed, for both places where a session can start                  | The project is the nearest folder with `.git` above the file (`.claude/hooks/protect-gato-files.mjs:109-111`). That is `<repo>`, which has no `.gato/state.json`, so `readState` returns `null` (`:113-117`) and the hook allows (`:163-167`). The session folder is used only when the file has no git folder above it (`:151-155`, `??`), so starting the session in `frontend/` does not help. An existing test fixes this behavior on purpose for a fixture: "the CLI ignores the state of a fixture nested inside a working copy without state" (`.claude/hooks/protect-gato-files.test.mjs:664`)                                                                                                                                                                                                              |
| 1b  | `protect-gato-files` allows in silence when `.gato/state.json` is broken   | Confirmed                                                             | A `SyntaxError` gives `null` (`:120-123`), then allow. Test: "the CLI allows the edit silently when .gato/state.json is not valid JSON" (`.test.mjs:469`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 1c  | `block-comments`                                                           | Not affected                                                          | It reads only the edited file (`.claude/hooks/block-comments.mjs:117`), never the project                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 1d  | `SessionStart` (skills link)                                               | Works only when the session starts in the project                     | `cd "$CLAUDE_PROJECT_DIR" && node .gato/bin/gato.mjs skills link` (`.claude/settings.json:27`). The `PreToolUse` hooks are also addressed through `$CLAUDE_PROJECT_DIR` (`:42`, `:46`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2   | `protect-tests` reads the phase only at the git root or the session folder | Confirmed                                                             | `phaseDirs` = the git folder of the file, else the session folder, plus the session folder (`.claude/hooks/protect-tests.mjs:52-57`, `workingCopyOf` `:38-44`). `<repo>/frontend/.gato/phase` is read only when the session started in `frontend/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 3   | Husky in a subfolder                                                       | Confirmed                                                             | `"prepare": "husky"` (`package.json:35`). Husky 9.1.7 returns `.git can't be found` when the current folder has no `.git` (`node_modules/husky/index.js:11`) and installs nothing; `npm install` still succeeds, so nobody notices. The hooks run from the repository root, so `lint-staged` (`.husky/pre-commit`) and `commitlint --edit $1` (`.husky/commit-msg`) would also run in the wrong folder. `.husky/**` is a core file (`gato/modules/core.json:27`)                                                                                                                                                                                                                                                                                                                                                    |
| 4   | CI in a subfolder                                                          | Confirmed                                                             | Ten workflows are core files (`gato/modules/core.json:16-25`). GitHub reads only `<repo>/.github/workflows`. The files name paths relative to the project: `node-version-file: .nvmrc` (`.github/workflows/ci.yml:88`), `cache: npm` (root `package-lock.json`), `context: .` and `file: docker/worker.Dockerfile` (`docker-publish.yml:75`, `:226-227`), `hashFiles('docker/worker.Dockerfile')` (`:178`), `paths`/`paths-ignore` filters (`e2e.yml:8`, `helm.yml:6`, `security-audit.yml:6`, `workflow-lint.yml:6`), `path: playwright-report/` (`e2e.yml:100`)                                                                                                                                                                                                                                                   |
| 5   | `.env.example` cannot hold project settings                                | Already fixed in #690 (`core` 0.101.0)                                | `.env.example` and `.env.selfhost.example` are `managedFiles` (`gato/gato.json:83-88`), recorded as `managed`; `gato update` merges them three-way (`packages/gato-cli/src/update/merge.ts:32`, `commands/update.ts:274-283`). Test: "passes doctor --files with its own MULTI_ORG in both files" (`scripts/gato/__tests__/project-owns-env-example.test.ts:178`). The project in the report was older. No task; the documentation says it (T5)                                                                                                                                                                                                                                                                                                                                                                     |
| 6   | An empty URL with an empty secret fails the env test of the example        | Not reproduced                                                        | `allOrNone` passes when all or none are set (`packages/env/src/rules.ts:12-25`); blank counts as unset (`isSet`, `:8`). Test: "all three variables set to %j pass" with `""` and `"  "` (`packages/env/src/__tests__/external-service.test.ts:82`). What fails is a **set** secret with an empty URL: `<NAME> service is half-configured: <NAME>_SERVICE_URL, <NAME>_SERVICE_SECRET must all be set or all be omitted (missing: <NAME>_SERVICE_URL)`, reported by `src/__tests__/architecture/env-example-passes-validation.test.ts:316` ("przechodzi walidację środowiska z rejestrem modułów"), which validates project modules too (`scripts/lib/architecture/env-example.ts:11-25`). The installation page tells people to keep the URL next to the secret. No code task; the documentation names the rule (T5) |
| 7   | `create-gato-app` inside an existing repository                            | Confirmed: nested repository, and the folder name as the project name | The name is `basename(target)` (`packages/create-gato-app/src/project-name.ts:20`, `packages/gato-cli/src/assemble/project-names.ts:18`), so `frontend`. It becomes the package name (`assemble/package-json.ts:36`), `project.slug` and the prefix of `COMPOSE_PROJECT_NAME` (`create-gato-app/src/env-file.ts:63-65`, `scripts/lib/dev-local/compose-project.ts:7`). There is no `--name` (`create-gato-app/src/args.ts:26-55`). With git on, it runs `git init -q` in the target (`wizard.ts:443-451`) and commits with `--no-verify` (`:310-329`), which makes a repository inside the outer one                                                                                                                                                                                                                |
| 8   | `gato doctor` from a subfolder                                             | Works inside the project, not above it                                | `findProjectDir` walks up to `.gato/state.json` (`packages/gato-cli/src/manifest/project-dir.ts:11-21`). From `<repo>` it prints `No .gato/state.json in <repo>; this is not a GatoJS project` (`manifest/state.ts:52`) and does not point at `frontend/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 9   | Task scripts                                                               | One bug, one inconsistency                                            | `mutation-gate` reads the task mode at the git root (`scripts/mutation-gate.ts:37-47`), so a strict project in `frontend/` counts as light and skips a missing report with exit 0 (`:94-99`), while `npm run task:mode` reads the current folder (`scripts/task-mode.ts:5`) and says strict. `task-guard` mixes paths from the root (`git diff --name-only`) and from the current folder (`ls-files --others`) (`scripts/task-guard.ts:34-41`). `mutation-task` already handles the prefix (`scripts/mutation-task.ts:158`)                                                                                                                                                                                                                                                                                         |

## Decisions with options

1. **How a hook finds the project of a file.** (a) The nearest `.gato/state.json` above the file. (b) The outermost `.gato/state.json` between the file and its git root, else the git root. (c) The session folder first. **Chosen: (b).** (a) makes every fixture with a state file inside the GatoJS repository a project of its own (`packages/gato-cli/src/generate/__tests__/fixtures/minimal/.gato/state.json`), so the repository's own files there would be judged by the fixture. (c) is the bug of row 1. The walk stops at the git root, so a state file above the repository never counts. The same function serves both hooks (`.claude/hooks/project-dir.mjs`).
2. **What "no project found" does.** A file outside every GatoJS project (`backend/app/main.py`) is not a GatoJS file, so the hook allows it in silence; a message on every edit of the backend would teach people to ignore it. A project whose state file cannot be read asks, with the reason (row 1b). A hook that is not registered at all is the case that fails open in silence; `gato doctor --agents` reports it (T3). Question 1.
3. **Git hooks.** (a) Docs only. (b) A `prepare` script that finds the repository root and installs Husky there with the subfolder's `.husky` (Husky supports `cd .. && husky frontend/.husky`). **Chosen: (b)**, a plain Node script in `scripts/` (a core file), and hook bodies that change to their own project folder first, so the same `.husky` files work at the root and in a subfolder.
4. **CI.** (a) Docs and a doctor check. (b) `gato generate` writes a copy of each project workflow to `<repo>/.github/workflows/gato-<name>.yml` with the project's paths prefixed. **Chosen: (b)**, opt-in through `repositoryPath` in `.gato/state.json`. The project's `.github/workflows/*.yml` stay the source: `gato update` keeps updating them as core files, and `gato generate` (which CI already runs and diffs, `ci.yml:94-98`) refreshes the copies. Detection by `git rev-parse --show-prefix` alone is not enough: the fixtures of `gato-cli` would then write into the GatoJS repository's own `.github`.
5. **`.env.example` (row 5) and the half-configured example (row 6):** no code change; documented in T5.

## Decisions (owner delegated: "best for both repositories")

All three questions take the recommended option: (1) files outside every GatoJS project stay silent; (2) `create-gato-app` inside an existing repository writes `repositoryPath` and the root workflows itself and lists them in its summary; (3) the command is `npx gato subfolder`.

Original questions:

1. Should an edit of a file outside every GatoJS project (the backend) stay silent (recommended), or should the hook add a one-line note to every such edit?
2. Should `create-gato-app`, when the target is inside an existing repository, write `repositoryPath` and the root workflows by itself and list them in its summary (recommended), or only print `npx gato subfolder` as a next step?
3. Command name: `npx gato subfolder` (recommended), or a flag on another command such as `npx gato generate --repository-path frontend`?

## Pull requests

| Task | Repository              | Branch                                        |
| ---- | ----------------------- | --------------------------------------------- |
| T1   | `webamigos/gatojs`      | `fix/hooks-in-a-subfolder`                    |
| T2   | `webamigos/gatojs`      | `fix/git-hooks-and-task-scripts-in-subfolder` |
| T3   | `webamigos/gatojs`      | `feat/gato-subfolder`                         |
| T4   | `webamigos/gatojs`      | `feat/create-in-an-existing-repository`       |
| T5   | `webamigos/gatojs-docs` | `docs/project-in-a-subfolder`                 |

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked (`.gato/phase` = `implement` in its worktree).
3. `test-reviewer` runs its checklist and `npm run test:mutation:task -- <files>` on the changed files; the hook files run under `node --test` (`npm run test:hooks`), so their mutants are checked by hand against the listed "Mutations to kill" when Stryker does not reach them.
4. Gates, as listed in each task.

## Messages and locale

No message is shown to users of the app. All new texts are CLI, hook and script output in English, asserted as literals below. No i18n keys.

## Waves

| Wave | Tasks | Notes                                                                                                      |
| ---- | ----- | ---------------------------------------------------------------------------------------------------------- |
| 1    | T1    | The guard that fails open today; smallest; ships alone                                                     |
| 2    | T2    | `core` again; serialized after T1 because both bump `gato/modules/core.json`                               |
| 3    | T3    | Needs T1 and T2 merged: `npx gato subfolder` prints the hook settings of T1 and checks the git hooks of T2 |
| 4    | T4    | Calls the code of T3                                                                                       |
| 5    | T5    | After T4 is released                                                                                       |

## T1. The agent hooks find the project of the edited file

**Branch:** `fix/hooks-in-a-subfolder` · Depends on: none · Status: done (#719, `core` 0.110.0)

Versions: `core` minor.

Seams:

- `.claude/hooks/project-dir.mjs` (new, core file through `.claude/hooks/**`): `export function gitRootOf(path: string): string | null` (nearest folder with `.git`, a folder or a worktree file, above `path`, after resolving symlinks); `export function projectDirOf(path: string): string | null` (decision 1: the outermost folder with `.gato/state.json` between `path` and its git root, inclusive; `null` without one); `export function phaseDirOf(path: string): string | null` (`projectDirOf(path) ?? gitRootOf(path)`).
- `.claude/hooks/protect-gato-files.mjs`: `decisionFor(input)` uses `projectDirOf(file)`, then `projectDirOf(sessionDir)` only when the file has no git root (keeps the tests at `.test.mjs:602`, `:613`, `:717`). `readState` returns `{ unreadable: true }` instead of `null` for a `SyntaxError`. New exported constant `UNREADABLE_STATE_MESSAGE`.
- `.claude/hooks/protect-tests.mjs`: `phaseDirs = [phaseDirOf(file) ?? sessionDir, sessionDir]`.
- Tests: `.claude/hooks/project-dir.test.mjs` (new; add it to `test:hooks` in `package.json:26`), `.claude/hooks/protect-gato-files.test.mjs`, `.claude/hooks/protect-tests.test.mjs`.

Two existing tests change their expected result, written by `test-writer` before the implementation: `.test.mjs:664` (the fixture-only layout is the subfolder layout: it now blocks) and `.test.mjs:469` (a broken state now asks).

### Behaviors

The layout in the hook tests: `<tmp>/repo/.git/` (a folder), `<tmp>/repo/frontend/.gato/state.json` with `{"modules":{"core":{"version":"0.109.4","files":{"src/shared/lib/audit.ts":"0f1e"}}}}`, `<tmp>/repo/frontend/src/shared/lib/audit.ts`, `<tmp>/repo/backend/app/main.py`.

1. Session `CLAUDE_PROJECT_DIR=<tmp>/repo`, edit `<tmp>/repo/frontend/src/shared/lib/audit.ts` → exit 2, stdout `""`, stderr `src/shared/lib/audit.ts is a Gato file (owned by core). Use an extension point from EXTENSION_POINTS.md, or run: npm run gato -- eject src/shared/lib/audit.ts --reason "<why>"\n`.
2. The same edit with `CLAUDE_PROJECT_DIR=<tmp>/repo/frontend` → the same exit 2 and stderr (today: exit 0).
3. Edit `<tmp>/repo/backend/app/main.py` with either session folder → exit 0, stdout `""`, stderr `""`.
4. Edit `<tmp>/repo/frontend/.gato/state.json` with session `<tmp>/repo` → exit 0, stdout one JSON object with `hookSpecificOutput.permissionDecision` `"ask"` and `permissionDecisionReason` `.gato/state.json is written by the CLI (gato add, remove, update, eject, generate). Edit it by hand only for projectModules or ejected reasons.`
5. `<tmp>/repo/frontend/.gato/state.json` holds `{ "modules": ` → edit of `frontend/src/shared/lib/audit.ts` gives exit 0 and `permissionDecision` `"ask"` with the reason `.gato/state.json in <tmp>/repo/frontend is not valid JSON, so GatoJS cannot tell which files it owns. Fix the file (for example: git checkout -- .gato/state.json), then edit again.` (replaces the silent allow of `.test.mjs:469`).
6. GatoJS repository layout: `<tmp>/repo/.gato/state.json` with `{"modules":{"core":{"version":"1","files":{"src/a.ts":"aa"}}}}` and a fixture `<tmp>/repo/packages/cli/fixtures/app/.gato/state.json` recording `src/shared/lib/audit.ts` → edit `<tmp>/repo/packages/cli/fixtures/app/src/shared/lib/audit.ts` → exit 0, no output (the outer state wins, and it does not record that path).
7. A state above the git root: `<tmp>/.gato/state.json` recording `repo/src/shared/lib/audit.ts`, `<tmp>/repo/.git/`, no state in `repo` → edit `<tmp>/repo/src/shared/lib/audit.ts` → exit 0, no output.
8. The fixture-only layout of `.test.mjs:664` (`repo/.git`, state only in `repo/packages/cli/fixtures/app`) → exit 2 with the Gato message for `src/shared/lib/audit.ts` (the new expected result of that test).
9. The worktree test "the CLI uses the worktree state when the session started in a main checkout without state" (`.test.mjs:642`) still blocks: a worktree's `.git` file is its git root.
10. `protect-tests`: `<tmp>/repo/frontend/.gato/phase` = `implement\n`, session `<tmp>/repo`, edit `<tmp>/repo/frontend/src/x/__tests__/a.test.ts` → exit 2, stderr `Blocked: implementation phase (.gato/phase = implement), tests are read-only.\nIf a test is wrong or contradicts the spec, stop and report it instead of changing it.\n`.
11. The same with only `frontend/.superpowers/phase` = `implement` → exit 2, stderr starts with `Blocked: implementation phase (.superpowers/phase = implement)`.
12. `frontend/.gato/phase` = `implement`, edit `<tmp>/repo/frontend/src/x/a.ts` → exit 0, stderr `""`.
13. `frontend/.gato/phase` = `implement`, edit `<tmp>/repo/backend/tests/__tests__/x.test.ts` → exit 0 (no project above it; `<tmp>/repo` has no phase).
14. `projectDirOf("<tmp>/repo/frontend/src/new-dir/new-file.ts")` for a folder that does not exist yet → `"<tmp>/repo/frontend"` (realpath of `<tmp>`).
15. The existing worktree tests of `protect-tests` (`.test.mjs:253-316`) pass unchanged.

### Mutations to kill

- `projectDirOf` returns the nearest state instead of the outermost → Behavior 6 fails.
- The walk does not stop at the git root → Behavior 7 fails.
- `decisionFor` prefers the session folder over the file's project → Behavior 1 fails.
- `readState` returns `null` again for a `SyntaxError` → Behavior 5 fails.
- `protect-tests` keeps `workingCopyOf(file)` (git root) → Behavior 10 fails.
- `phaseDirOf` drops the git-root fallback → Behavior 15 (worktree without state) fails.

Gates: `npm run verify` (includes `npm run test:hooks`); the `gato-code-review` skill. No data code.

## T2. Git hooks and task scripts in a subfolder

**Branch:** `fix/git-hooks-and-task-scripts-in-subfolder` · Depends on: T1 (version file) · Status: done (#723, `core` 0.112.0)

Versions: `core` minor.

Seams:

- `scripts/install-git-hooks.mjs` (new; plain Node, no `tsx`, because `prepare` runs before anything is built): reads `git rev-parse --show-toplevel` and `--show-prefix` in the current folder; prefix `""` → runs Husky's `bin.js` with no argument in the current folder; prefix `frontend/` → runs `bin.js frontend/.husky` with `cwd` = the toplevel. Exported `export function huskyInvocation(prefix: string, toplevel: string): { cwd: string; args: string[] }` for the unit test.
- `package.json`: `"prepare": "node scripts/install-git-hooks.mjs"`.
- `.husky/pre-commit`: `cd "$(dirname -- "$0")/.."` then `lint-staged`. `.husky/commit-msg`: turns `$1` into an absolute path before the `cd`, then `npx --no -- commitlint --edit "$message"`.
- `scripts/mutation-gate.ts`: the task mode from `process.cwd()` (the project folder, where npm runs the script), not from the git root. `isRepository` stays on the git root, so a package folder of the GatoJS repository still counts as the repository (Behavior 13; changed in the implementation).
- `scripts/task-guard.ts`: every `git diff` with `--relative`, so all paths are relative to the project and files outside it are left out.
- Tests: `scripts/__tests__/install-git-hooks.test.ts` (new, shipped to projects), `scripts/__tests__/husky-hooks.test.ts` (new; real `git` in a temporary repository, fake `lint-staged` and `commitlint` in `node_modules/.bin` that write their working folder and arguments to a file), `scripts/__tests__/mutation-gate-script.test.ts`, `scripts/__tests__/task-guard-script.test.ts`.

### Behaviors

1. `huskyInvocation("", "/r")` → `{ cwd: ".", args: [] }`; `huskyInvocation("frontend/", "/r")` → `{ cwd: "/r", args: ["frontend/.husky"] }`; `huskyInvocation("apps/web/", "/r")` → `{ cwd: "/r", args: ["apps/web/.husky"] }`.
2. A project at the root of a fresh repository, `node scripts/install-git-hooks.mjs` → exit 0; `git config core.hooksPath` → `.husky/_`.
3. A project in `frontend/` of a fresh repository, run in `frontend/` → exit 0; `git -C <repo> config core.hooksPath` → `frontend/.husky/_`; `<repo>/frontend/.husky/_/pre-commit` exists.
4. No git repository → exit 0, stdout `No git repository: git hooks are not installed.\n`.
5. `HUSKY=0` → exit 0, `core.hooksPath` not set.
6. Subfolder layout, a commit of a staged `frontend/src/a.ts` → the fake `lint-staged` records cwd `<repo>/frontend`; the fake `commitlint` records cwd `<repo>/frontend` and arguments `--edit <repo>/.git/COMMIT_EDITMSG` (absolute).
7. Root layout, the same commit → `lint-staged` cwd `<repo>`; `commitlint` arguments `--edit <repo>/.git/COMMIT_EDITMSG`.
8. Subfolder layout, a fake `lint-staged` that exits 1 → `git commit` exits non-zero and no commit is created.
9. `mutation-gate` in `<repo>/frontend` with `frontend/AGENTS.project.md` containing the line `Task mode: strict`, `frontend/mutation-gate.project.json` with `{"critical":["src/a.ts"],"allowed":[]}` and no report → exit 1, stderr `No mutation report. Run npm run test:mutation:task -- <files> or npm run test:mutation first.\n` (today: exit 0 with the light-mode line).
10. The same with `Task mode: strict` only in `<repo>/AGENTS.project.md` (outside the project) → exit 0, stdout `Mutation gate: no mutation report (task mode: light); run npm run test:mutation:task -- <files> to check src/a.ts.\n`.
11. `task-guard --base <tests-commit>` in `<repo>/frontend` after a change of `frontend/src/a/__tests__/b.test.ts` → exit 1, stdout `Test file changed since <tests-commit>: src/a/__tests__/b.test.ts\n`.
12. The same after a change of `<repo>/backend/tests/__tests__/x.test.ts` only → exit 0, stdout `No test files changed since <tests-commit>\n`.
13. The existing tests of `mutation-gate-script` and `task-guard-script` (root layout) pass unchanged.

Added from the review of #719 (T1), same hook files. Seams: a shared `.claude/hooks/hook-failure.mjs` (new) that each hook's entry point uses, so any error and any input that is not a JSON object end in a block; `realPathOf` in `.claude/hooks/project-dir.mjs` resolves with `realpathSync.native` and takes a base folder for relative paths; `block-comments` and `protect-tests` judge the resolved path. `scripts/mutation-task.ts` reads `vitest.configFile` of the Stryker config it is given.

14. A hook that fails blocks with the reason (Claude Code treats exit 1 as non-blocking, so a crash let the edit through). `protect-gato-files`: `<project>/.gato/state.json` is a folder, edit of `src/shared/lib/audit.ts` → exit 2, stdout `""`, stderr starts with `The protect-gato-files hook could not check this edit: ` and contains `EISDIR`, ends with `. Fix the cause, then edit again.\n`. The same with a state file without read permission (`chmod 000`; skipped when the tests run as root) → stderr contains `EACCES`.
15. `protect-tests`: `<project>/.gato/phase` is a folder, edit of `src/x/__tests__/a.test.ts` → exit 2, stderr starts with `The protect-tests hook could not check this edit: ` and contains `EISDIR`.
16. Each of `block-comments`, `protect-tests`, `protect-gato-files` with stdin `not json`, `null`, `[]` or `"x"` → exit 2, stdout `""`, stderr `The <hook> hook could not check this edit: its input is not a JSON object. Fix the cause, then edit again.\n` (replaces the silent allow for `not json` and `null` in `protect-gato-files.test.mjs`). A JSON object without a string `tool_input.file_path` (`{}`, `{"tool_input":{}}`, `file_path: 42`) still → exit 0, no output, in all three.
17. A path in another letter case, on a case-insensitive file system (the tests detect it in `<tmp>` and are skipped on a case-sensitive one, such as Linux CI): edit of `<project>/SRC/shared/lib/audit.ts` (on disk `src/shared/lib/audit.ts`, recorded in the state) → exit 2 with the Gato message for `src/shared/lib/audit.ts`; edit of `<project>/.GATO/STATE.JSON` → `ask` with the state-edit reason of Behavior 4 of T1; `realPathOf("<tmp>/REPO/frontend/src/a.ts")` with `<tmp>/repo/frontend/src/` on disk → `<real tmp>/repo/frontend/src/a.ts`.
18. Letter case on every file system: `isTestPath` is true for `src/x/__TESTS__/a.ts`, `src/x/a.TEST.TS`, `src/x/a.Spec.tsx` and `E2E/a.ts`; `block-comments` blocks a `Write` of `src/a.TS` whose content is `// note\nexport const a = 1;\n` (exit 2, the usual "Blocked: this edit adds code comments" message).
19. A relative `file_path` is resolved against the `cwd` of the hook input, not the hook process's folder. Process folder: an unrelated temporary folder outside git; `CLAUDE_PROJECT_DIR` `<tmp>/repo`; input `cwd` `<tmp>/repo/frontend`. `protect-gato-files` with `file_path` `src/shared/lib/audit.ts` → exit 2 with the Gato message for `src/shared/lib/audit.ts`. `protect-tests` with `frontend/.gato/phase` = `implement` and `file_path` `src/x/__tests__/a.test.ts` → exit 2 with the phase message.
20. `block-comments`: input `cwd` is a folder holding `src/a.ts` = `// old note\nexport const a = 1;\n`, process folder elsewhere, `Write` of `src/a.ts` with the same content → exit 0, stderr `""` (the existing comment is not counted as added). Without an input `cwd`, a relative path still resolves against the process folder, as before.
21. `npm run test:mutation:task -- --config stryker.integration.config.json` used the unit Vitest config to pick the tests, so it never ran an integration test. In a temporary project with `vitest.config.ts` (include `**/*.test.ts`, exclude `**/*.integration.test.ts`), `vitest.integration.config.ts` (include `**/*.integration.test.ts`), `stryker.integration.config.json` with `"vitest": { "configFile": "vitest.integration.config.ts" }`, `scripts/lib/x.ts` and both `scripts/lib/__tests__/x.test.ts` and `scripts/lib/__tests__/x.integration.test.ts` importing it: `scripts/mutation-task.ts scripts/lib/x.ts --dry-print --config stryker.integration.config.json` → exit 0; `reports/mutation-task/vitest.related.config.ts` contains `import base from "../../vitest.integration.config";` and `const include = ["scripts/lib/__tests__/x.integration.test.ts"];`. Without `--config` → `import base from "../../vitest.config";` and `const include = ["scripts/lib/__tests__/x.test.ts"];` (unchanged).

Added after the code review of T2:

22. `core.hooksPath` of the repository is already set to another value (`.githooks`) → `node scripts/install-git-hooks.mjs` in `<repo>/frontend` (and at the root of a repository) → exit 0, stdout `core.hooksPath is already set to ".githooks"; git hooks are not installed. Unset it (git config --unset core.hooksPath) to let GatoJS install them.\n`, `core.hooksPath` still `.githooks`. Already set to the value it would write (`frontend/.husky/_`, `.husky/_`) → installs as usual, exit 0. Only the repository's own (`--local`) value counts: a `core.hooksPath` in the global git config (`GIT_CONFIG_GLOBAL` pointing at a file with `hooksPath = /x/hooks`) → installs as usual, local `core.hooksPath` `.husky/_` (as Husky did before).
23. A git repository without `node_modules/husky` (an install with `--omit=dev`) → exit 0, stdout `husky is not installed: git hooks are not installed.\n`, `core.hooksPath` not set.
24. `.husky/commit-msg` run with the argument `C:/r/.git/COMMIT_EDITMSG` (a Windows absolute path) → the fake `commitlint` gets `--edit C:/r/.git/COMMIT_EDITMSG` unchanged.
25. A symlink does not hide a test file: `.gato/phase` = `implement`, `src/x/a.test.ts` is a symlink to `src/x/lib.ts` → edit of `src/x/a.test.ts` → exit 2 with the phase message. `block-comments`: `src/a.ts` is a symlink to `notes/a.txt` → `Write` of `src/a.ts` with `// note\nexport const a = 1;\n` → exit 2.
26. An empty `tool_input.file_path` (`""`) → exit 0, no output, in all three hooks, whatever the input `cwd` (also a `cwd` ending in `/e2e` with `.gato/phase` = `implement`).
    Gap round after the test review: `protect-tests` with `.gato/phase` = `implement`, `file_path` `""` and input `cwd` `<project>/e2e/fixtures` → exit 0, no output.
27. A symlink in the other direction, and the exempt rule of `block-comments`: `.gato/phase` = `implement`, `src/x/lib.ts` is a symlink to `src/x/__tests__/a.test.ts` → edit of `src/x/lib.ts` → exit 2 with the phase message. `notes/a.txt` is a symlink to `src/a.ts` → `Write` of `notes/a.txt` with `// note\nexport const a = 1;\n` → exit 2. `src/components/ui/a.ts` is a symlink to `src/lib/a.ts` → the same `Write` of `src/components/ui/a.ts` → exit 2 (exempt only when both the given and the resolved path are exempt).
28. Edges: `.husky/commit-msg` with a POSIX absolute message path (a linked worktree passes `<repo>/.git/worktrees/wt/COMMIT_EDITMSG`) → `commitlint --edit` gets it unchanged. `frontend/.husky` is a regular file → `node scripts/install-git-hooks.mjs` in `frontend/` exits non-zero (the failure is visible). Input `cwd` `42` with a relative `file_path` → the path is judged against the process folder, no `TypeError` (`protect-gato-files` blocks a recorded Gato file there). `vitest.configFile` `""` in the Stryker config → `vitest.related.config.ts` imports `../../vitest.config`.

### Mutations to kill

- `huskyInvocation` keeps `cwd: "."` for a prefix → Behavior 3 fails.
- The `.husky/pre-commit` `cd` removed → Behavior 6 fails (cwd `<repo>`).
- `commit-msg` passes `$1` as given → Behavior 6 fails (relative path).
- `mutation-gate` reads the git root again → Behavior 9 fails.
- `--relative` dropped in `task-guard` → Behaviors 11 and 12 fail.
- An entry point without the failure guard (any of the three hooks) → Behaviors 14 to 16 fail (exit 1).
- `realPathOf` with `realpathSync` instead of `realpathSync.native` → Behavior 17 fails.
- The `i` flag dropped from `TEST_PATH` or `CODE_FILE` → Behavior 18 fails.
- A relative path resolved against the process folder again → Behaviors 19 and 20 fail.
- `mutation-task` ignores `vitest.configFile` → Behavior 21 fails.
- The `core.hooksPath` check removed → Behavior 22 fails (the value is overwritten).
- The check of the resolved path only (not the path as given) → Behavior 25 fails.

Gates: `npm run verify`; `packages/create-gato-app/scripts/smoke-pack.sh` (run by `.github/workflows/packages.yml:94`) (a generated project runs `prepare`); the `gato-code-review` skill.

## T3. `npx gato subfolder`, workflows at the repository root, and doctor checks

**Branch:** `feat/gato-subfolder` · Depends on: T1, T2 · Status: todo

Versions: `gato-cli` minor; `create-gato-app` patch (it pins `gato-cli`); `core` minor (the rebuilt `.gato/bin/gato.mjs` is a core file, `core.json:33`). `gatoFormat` stays: the new key is optional, and only this CLI writes it.

Seams:

- `packages/gato-cli/src/manifest/schema.ts`: `stateObjectSchema` gets an optional `repositoryPath`: a relative POSIX path of one or more segments, each without `/`, `\` or a line break and not `.` or `..` (Behavior 27).
- `packages/gato-cli/src/commands/subfolder.ts` (new): `export async function subfolder(input: { projectDir: string; log: (line: string) => void; runGit: GitRunner }): Promise<number>`; registered in `packages/gato-cli/src/cli.ts` and the usage text.
- `packages/gato-cli/src/generate/root-workflows.ts` (new): `export function rootWorkflow(source: string, sourcePath: string, repositoryPath: string): string` (pure YAML transform with the `yaml` package, bundled) and `export async function writeRootWorkflows(input: { projectDir: string; repositoryPath: string }): Promise<{ written: string[]; removed: string[]; skipped: string[] }>`; called from `gato generate` when `repositoryPath` is set.
- `packages/gato-cli/src/doctor/repository-layout.ts` (new): `export async function repositoryLayoutReport(input: { projectDir: string; runGit: GitRunner }): Promise<{ lines: string[]; exitCode: 0 | 1 }>`, part of `gato doctor --files`; `packages/gato-cli/src/doctor/agents.ts`: one more line in `agentsReport`.
- `packages/gato-cli/src/manifest/state.ts:52`: one more line when no state is found. `renderState` writes `repositoryPath` right after `project` when it is set, and leaves the key out otherwise.
- `packages/gato-cli/src/process/git.ts` (new): `export type GitRunner = (args: string[], cwd: string) => Promise<{ exitCode: number; stdout: string }>` (resolves on a non-zero exit; a missing `git` binary resolves with exit code 127); `export const execGit: GitRunner`; `export async function repositoryLocation(dir: string, runGit: GitRunner): Promise<{ root: string; prefix: string } | null>` (`git rev-parse --show-toplevel --show-prefix` in `dir`; `null` when git fails; `prefix` without the trailing slash: `"frontend"`, `""` at the root).
- `generate(projectDir: string, options?: { runGit?: GitRunner })`: root files written go to `changed` as `../.github/workflows/gato-<name>.yml`; removed and skipped ones go to `notes` as `Removed ../.github/workflows/gato-<name>.yml` and `Skipped ../.github/workflows/gato-<name>.yml: not written by GatoJS`. `doctorFiles` and `doctorAgents` options get `runGit?: GitRunner` (default `execGit`). `AgentsDoctorInput` gets `repository: { prefix: string; rootSettings: unknown | null } | null` (`null` at the root of a repository or outside one; `rootSettings` parsed like `settings`).
- A root file belongs to this project when its first line is the generated header naming `<repositoryPath>/.github/workflows/`. Only such files are overwritten or removed; any other `gato-*.yml` is skipped (so two GatoJS projects in one repository do not overwrite each other).
- `rootWorkflow` rules, for a repository path `R`: a value is relative unless it starts with `/`, `~` or `$`; prefixing joins `R` and the value (`.` → `R`, `./docker` → `R/docker`, a trailing slash stays, `!x` → `!R/x`). Triggers `push`, `pull_request` and `pull_request_target` in the mapping form of `on`: `paths` and `paths-ignore` prefixed; a trigger with neither gets `paths: ["R/**"]`; any other form of `on` stays. `defaults.run.working-directory` of the workflow: `R` when absent, prefixed when set; of a job and of a step (`working-directory`): prefixed. Step `with`: `node-version-file`, `cache-dependency-path`, `context`, `file` prefixed; `path` prefixed line by line, except `.` and `./`; an `actions/setup-node` step with `cache` and without `cache-dependency-path` gets `cache-dependency-path: R/package-lock.json`. `hashFiles(...)` arguments in any string are prefixed. Comments of the source stay; the output is stable (a second transform of the same source gives the same bytes).

### Behaviors

`<repo>` has `.git/`, the project is `<repo>/frontend`.

1. `npx gato subfolder` in `<repo>/frontend` → exit 0; `.gato/state.json` has `"repositoryPath": "frontend"`; stdout starts with `Recorded repositoryPath "frontend" in .gato/state.json.\n` and lists each written file as `Wrote ../.github/workflows/gato-ci.yml\n`; then prints the `.claude/settings.json` block for the repository root with the commands `cd "$CLAUDE_PROJECT_DIR/frontend" && node .gato/bin/gato.mjs skills link`, `node "$CLAUDE_PROJECT_DIR/frontend/.claude/hooks/block-comments.mjs"`, `.../protect-tests.mjs` and `.../protect-gato-files.mjs`.
2. `npx gato subfolder` in a project at the root of its repository → exit 0, stdout `The project is at the root of its git repository; nothing to do.\n`, state unchanged.
3. Outside a git repository → exit 1, stderr `No git repository around <dir>. Run git init in the repository root first.\n`.
4. `rootWorkflow` of `on:\n  push:\n    branches: [main]\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/setup-node@v7\n        with:\n          node-version-file: .nvmrc\n          cache: npm\n      - run: npm ci\n` from `frontend/.github/workflows/ci.yml` with `"frontend"` → first line `# generated by GatoJS from frontend/.github/workflows/ci.yml: edit that file and run npx gato generate`; `on.push.paths` = `["frontend/**"]`; `defaults.run.working-directory` = `frontend`; the step `with` = `{ node-version-file: frontend/.nvmrc, cache: npm, cache-dependency-path: frontend/package-lock.json }`; the `run` step keeps its command (its job has no checkout, so Behavior 22 adds `working-directory: .`).
5. `rootWorkflow` prefixes: `paths: ["src/**"]` → `["frontend/src/**"]`; `paths-ignore: ["docs/**"]` → no `paths-ignore` key and `paths: ["frontend/**", "!frontend/docs/**"]` (GitHub forbids both keys on one event; without this the copy would run on every change outside the project) (changed after the code review); `context: .` → `context: frontend`; `file: docker/worker.Dockerfile` → `file: frontend/docker/worker.Dockerfile`; `hashFiles('docker/worker.Dockerfile')` → `hashFiles('frontend/docker/worker.Dockerfile')`; `path: playwright-report/` → `path: frontend/playwright-report/`; `working-directory: e2e` → `working-directory: frontend/e2e`.
6. `rootWorkflow` leaves alone: `path: ~/.cache/ms-playwright`, `path: ${{ runner.temp }}/digests`, `working-directory: ${{ runner.temp }}/digests`, `path: ./` of a secret scan (→ stays `./`, the scan covers the whole repository), absolute paths.
7. `gato generate` with `repositoryPath` writes one root file per `frontend/.github/workflows/*.yml`, named `gato-<name>.yml`; a second run changes no byte.
8. A root file `gato-ci.yml` without the generated first line → not overwritten; stdout `Skipped ../.github/workflows/gato-ci.yml: not written by GatoJS\n`; exit 0.
9. A source workflow removed from `frontend/.github/workflows/` → its generated root copy is deleted; a root file of the backend (`<repo>/.github/workflows/backend.yml`) is never touched.
10. `repositoryPath` `"frontend"` but the project now sits at `app/` of the repository → `gato generate` exit 1, stderr `repositoryPath is "frontend", but the project is at "app" in its git repository. Run npx gato subfolder.\n`.
11. `gato doctor --files` with `repositoryPath` and a hand-edited root copy → the line `Root workflow ../.github/workflows/gato-ci.yml is out of date; run npx gato generate`, exit 1.
12. `gato doctor --files` in `<repo>/frontend` without `repositoryPath` → the line `The project is in frontend/ of its git repository; GitHub runs no workflow from frontend/.github. Run npx gato subfolder.`, exit 0 (a warning: `npm run verify` stays green).
13. `gato doctor --agents` in `<repo>/frontend` when `<repo>/.claude/settings.json` is missing or does not name `frontend/.claude/hooks/protect-gato-files.mjs` → the line `A session started in the repository root does not run the hooks of frontend/.claude/settings.json. Start the agent in frontend/, or add the block that npx gato subfolder prints to ../.claude/settings.json.`
14. `gato doctor` in `<repo>` (no state; `frontend/.gato/state.json` exists) → `No .gato/state.json in <repo>; this is not a GatoJS project\nFound a GatoJS project in frontend/. Run the command there: cd frontend\n`. With two such child folders: no second line.
15. `.gato/state.json` with `"repositoryPath": "../x"` → every command exits 1 with the schema error for `repositoryPath`.
16. A project without `repositoryPath` at the root of its repository: `gato generate` writes nothing outside the project (the existing generate tests pass).
17. `npx gato subfolder` in `<repo>/frontend` when `git -C <repo> config --local core.hooksPath` is not `frontend/.husky/_` → the last stdout line is `Git hooks are not installed in the repository: run npm run prepare in frontend/.`; when it is `frontend/.husky/_` → no such line.
18. A project at the root of its repository with `"repositoryPath": "frontend"` in its state: `npx gato subfolder` → exit 0, stdout `Removed repositoryPath "frontend" from .gato/state.json: the project is at the root of its git repository.\n`, the key gone; `gato generate` → exit 1, stderr `repositoryPath is "frontend", but the project is at the root of its git repository. Run npx gato subfolder.\n`; `gato doctor --files` → the same line, exit 1.
19. `repositoryPath` `"frontend"` and no git repository around the project (a copy without `.git`): `gato generate` → exit 0, writes nothing outside the project, prints `repositoryPath is "frontend", but <projectDir> is not in a git repository; root workflows are not written.`; `gato doctor --files` → the same line, exit 0.
20. The block printed in Behavior 1, after the `Wrote` lines: `A session started in the repository root reads only ../.claude/settings.json. Add these hooks to it:` and then `JSON.stringify({ hooks: { SessionStart: [{ hooks: [<skills link command>] }], PreToolUse: [{ matcher: "Edit|Write", hooks: [<the three hook commands>] }] } }, null, 2)`, each command as `{ "type": "command", "command": "..." }`.
21. `gato doctor --agents` with the hooks of Behavior 13 present in `<repo>/.claude/settings.json` (all three `frontend/.claude/hooks/<hook>.mjs`) → no such line; the check needs all three. The line is a warning: exit code unchanged. At the root of a repository or outside one: no check.

Added after the code review of T3:

22. A `run` step runs in `R` only after the job has checked out the repository. `rootWorkflow`: a `run` step without its own `working-directory` that comes before the first `actions/checkout` step of its job, or sits in a job without one, gets `working-directory: .` (the docker-publish jobs `build`/`merge` set `IMAGE` before or without a checkout; a missing working folder fails the step). A `run` step after the checkout keeps no own key (the workflow default `R` applies). A `uses` step gets no `working-directory`.
23. Short forms of `on`: `on: push` → `on: { push: { paths: ["frontend/**"] } }`; `on: [push, workflow_dispatch]` → `on: { push: { paths: ["frontend/**"] }, workflow_dispatch: null }`.
24. A project workflow that is not valid YAML (`on: [push\n`) → `gato generate` exit 1, stderr starts with `frontend/.github/workflows/ci.yml is not valid YAML: `, and no file is written (neither the root copies nor the generated files of the project); `npx gato subfolder` → exit 1 with the same message, `.gato/state.json` unchanged.
25. A root copy whose content differs from the expected one only by CRLF line endings (Git for Windows checks files out with `core.autocrlf`) counts as up to date: `gato generate` does not rewrite it, `gato doctor --files` prints no line for it.
26. A moved project: `.gato/state.json` records `"repositoryPath": "frontend"`, the project now sits at `app/`, the root has `gato-ci.yml` and `gato-e2e.yml` with the `frontend/` header, the project has only `ci.yml` → `npx gato subfolder` records `app`, prints `Wrote ../.github/workflows/gato-ci.yml` (now with the `app/` header) and `Removed ../.github/workflows/gato-e2e.yml`. A project moved to the root of its repository (Behavior 18): `subfolder` also deletes the files in `<project>/.github/workflows/` named `gato-*.yml` whose first line is the header of the recorded path, and prints `Removed .github/workflows/gato-e2e.yml` for each.
27. `repositoryPath` accepts only relative segments joined by single slashes: `frontend`, `apps/web` pass; `.`, `..`, `a//b`, `a/./b`, `frontend/`, `/abs`, `a\b`, `"a\n.."` and `""` fail.
28. Behavior 13 also accepts the braces form `${CLAUDE_PROJECT_DIR}/frontend/.claude/hooks/<hook>.mjs`.
29. `gato doctor --files` with a root `gato-ci.yml` that the project wrote itself (no generated header) → the line `Root workflow ../.github/workflows/gato-ci.yml is not written by GatoJS; npx gato generate leaves it alone`, exit 0.

Added after the mutation run of T3:

30. Several GatoJS projects in one repository share one `core.hooksPath`, so only one project's git hooks run. `gato doctor --files` in `<repo>/frontend` with `repositoryPath` `frontend`: `core.hooksPath` unset → the line `Git hooks are not installed in the repository: run npm run prepare in frontend/.`; set to `admin/.husky/_` → the line `Git hooks of frontend/ do not run: core.hooksPath of the repository is "admin/.husky/_". One repository runs the git hooks of one project.`; set to `frontend/.husky/_` → no line. Both lines are warnings (exit code unchanged). A real fix (one dispatcher at the root) is a follow-up.
31. A workflow that GitHub would reject or that has no steps to rewrite passes through: `on: workflow_dispatch`, `on: [workflow_dispatch, repository_dispatch]`, `paths: "src/**"` (a scalar), a job that calls a reusable workflow (`uses:` without `steps`), a non-map step, a file with only a comment → no throw, the value unchanged. Files other than `*.yml` in `.github/workflows/` (`README.md`) are not copied.

Owner decision on #726:

32. The root copies of `pr-title.yml` and `security-secret-scan.yml` run on every pull request and push: `rootWorkflow` adds no `paths` filter to their triggers (a backend-only pull request still gets its title check and its secret scan). An existing `paths`/`paths-ignore` filter in them is still rewritten as in Behavior 5. The choice is by file name of the source (`<R>/.github/workflows/pr-title.yml`, `<R>/.github/workflows/security-secret-scan.yml`); every other copy keeps the added `paths: ["R/**"]`. The rest of the transform (working directory, prefixes, header) is unchanged for these two.
33. Triggers without a map of their own, source `frontend/.github/workflows/ci.yml`: `on: {push, workflow_dispatch}` → `push` gets `paths: ["frontend/**"]` and `workflow_dispatch` stays `null`; `on: {push: main}` (a scalar GitHub would reject) → `push` stays `"main"`. For the source `frontend/.github/workflows/pr-title.yml`, `on:` with an empty `pull_request:` → `pull_request` stays `null`.
34. Entries that are not strings: `paths-ignore: ["docs/**", 5]` of `push` → `paths: ["frontend/**", "!frontend/docs/**"]` and no `paths-ignore`; `on: [push, 5]` → the value stays the list `["push", 5]`.
35. `<R>/.github/workflows` that is a file and not a folder: `writeRootWorkflows` rejects with the code `ENOTDIR` instead of reporting nothing to write.
36. `readState` of a folder without `.gato/state.json` whose listing fails with `EACCES` rejects with that error, not with `No .gato/state.json in …`.
37. `generate` that only reports a problem with `repositoryPath` (git missing) lists no changed file for it: a second run gives `changed: []` next to the note.

### Mutations to kill

- `rootWorkflow` without `cache-dependency-path` → Behavior 4 fails.
- No prefix for `hashFiles` → Behavior 5 fails.
- Prefix applied to `~`, `${{` or absolute paths → Behavior 6 fails.
- The header check removed (overwrite every `gato-*.yml`) → Behavior 8 fails.
- The removal of stale copies limited to nothing, or extended to every root file → Behavior 9 fails.
- The prefix check removed → Behavior 10 fails.
- Doctor exit 0 on a stale copy → Behavior 11 fails.
- `working-directory: .` not set on a `run` step before the checkout → Behavior 22 fails.
- `paths-ignore` only prefixed again → Behavior 5 fails.
- A short `on` form left as it is → Behavior 23 fails.
- CRLF compared as a difference → Behavior 25 fails.
- The old header not treated as own when the project moved → Behavior 26 fails.
- The two whole-repository workflows filtered again, or every workflow left unfiltered → Behavior 32 fails.

Gates: `npm run verify` (includes `turbo run test` for `gato-cli`); `packages/create-gato-app/scripts/smoke-pack.sh`; the `gato-code-review` skill.

## T4. `create-gato-app` inside an existing repository, and `--name`

**Branch:** `feat/create-in-an-existing-repository` · Depends on: T3 (merged, GatoJS 0.161.0) · Status: in progress

Versions: `create-gato-app` 0.7.0; `gato-cli` 0.53.0 (`gato create --name`); `core` 0.113.2 for the rebuilt bundle.

### Decisions (2026-12-29, before the tests)

1. **What counts as an enclosing repository.** `enclosingRepository` walks up from the parent of the target to the nearest folder with a `.git` entry (a folder, or a file in a worktree). Without one it returns `null` and starts no process, so a run outside a repository spawns the same commands as today. With one it asks git, from the nearest existing folder (`apps/` of `apps/web` may not exist yet). Git failing or missing → `null`.
2. **Two repositories do not count:** one whose root is the home folder (dotfiles in git; both paths are compared after `realpath`), and one that ignores the target (`git check-ignore -q <target>/`; without the slash a rule such as `frontend/` does not match a folder that does not exist yet). There the run stays as it is today: its own `git init` and first commit.
3. **`--no-git` skips the lookup.** The run is exactly as today, also the name from the folder.
4. **The name.** `--name`, else the name of the enclosing repository's folder made valid with `suggestProjectName`, else the folder of the target. The wizard asks for the name only inside an enclosing repository and without `--name` and `--yes`. With `--name`, or a name from the repository, the folder of the target may have any name. The `Project directory` question keeps today's rule for a folder unless `--name` is given: it runs before the repository is known.
5. **`gato subfolder` takes the place of the first commit,** at the end of the run (after the migration and the admin). An interrupted run therefore leaves no workflows in the repository root. It runs with the pinned `gato-cli`, also with `--skip-install`.
6. **An older GatoJS.** A project below 0.161.0 has a bundled CLI that drops `repositoryPath`. The run skips `gato subfolder` and warns.
7. **`gato subfolder` failing** warns and adds a next step; the exit code does not change, as for `git init` today. It also runs after a failed `npm install`. The line `The project is in …` is shown for `done`, `failed` and `unsupported`; only `failed` adds the step `npx gato subfolder`, because an unsupported GatoJS has no such command yet and the warning says what to do.
8. **The hook block** is not printed by the wizard, because a framed note breaks copying JSON. A next step names the command that prints it.
9. Out of scope: `git init` of `gato create` alone inside a repository.

Seams:

- `packages/create-gato-app/src/args.ts`: `CreateCliArgs.name: string | null`; `OPTIONS.name`; in `USAGE`, right after `--title`: `  --name <slug>                project name when it differs from the folder (package.json, Docker, database)`.
- `packages/create-gato-app/src/project-name.ts`: `projectNameProblem(cwd: string, target: string, name?: string | null): string | null` and `assertProjectName(cwd, target, name?)` check `name` when it is given and not `null`, else the folder.
- `packages/create-gato-app/src/enclosing-repository.ts` (new): `export type GitRunner = (args: string[], cwd: string) => Promise<{ code: number; stdout: string }>`; `export type EnclosingRepository = { root: string; prefix: string }`; `export async function enclosingRepository(input: { projectDir: string; homeDir: string; runGit: GitRunner }): Promise<EnclosingRepository | null>`. `root` is what git prints; `prefix` is the path of the target from the root, with `/` and no slash at the end.
- `packages/create-gato-app/src/cli.ts`: `CliDeps.homeDir: string`; finds the repository before the name check and passes `project: { slug: string; repository: EnclosingRepository | null }` to `runWizard` as its last argument.
- `packages/create-gato-app/src/wizard.ts`: uses `project.slug` wherever it used `basename(projectDir)`; no `git init` and no commit with a repository.
- `packages/create-gato-app/src/questions.ts`: `export async function askProjectName(prompter: Prompter, suggested: string): Promise<string>`: `prompter.text({ message: "Project name", defaultValue: suggested, placeholder: suggested, validate })`; an empty answer gives `suggested`; `validate` returns the text of `projectNameProblem`.
- `packages/create-gato-app/src/next-steps.ts`: `Outcome.repository: { root: string; prefix: string; subfolder: "done" | "failed" | "unsupported" } | null`.
- `packages/create-gato-app/src/delegate.ts`: `gatoCreateCommand` input gets `slug: string`; the arguments get `--name=<slug>` right after `--title=<title>`.
- `packages/gato-cli/src/args.ts`: `--name <slug>` of `gato create`; `packages/gato-cli/src/commands/create.ts`: `CreateOptions.name?: string | null`; the usage line in `cli.ts` gets `[--name <slug>]` after `[--title <title>]`.
- `packages/gato-cli/src/assemble/project-names.ts`: `projectNames(target: string, title: string | null, name?: string | null): ProjectNames`.

### Behaviors

1. `create-gato-app frontend --name acme-portal --yes --no-install --skip-docker` in an empty folder → `frontend/package.json` `name` `"acme-portal"`; `.gato/state.json` `project` `{ "name": "Acme Portal", "slug": "acme-portal" }`; `.env` `COMPOSE_PROJECT_NAME` starts with `acme-portal-`.
2. `--name Bad_Name` → exit 1, stderr `Project name "Bad_Name": use lowercase letters, digits and hyphens, start with a letter, 2-50 characters\nTry: bad-name\n`, nothing written and nothing downloaded. `--name` without a value and `--name=` → exit 1, `--name needs a value`.
3. Target `<tmp>/acme/frontend` where `<tmp>/acme/.git` exists, no `--name`, `--yes` → slug `acme`; no `<tmp>/acme/frontend/.git`; `git -C <tmp>/acme log` shows no new commit; `.gato/state.json` has `"repositoryPath": "frontend"`; `<tmp>/acme/.github/workflows/gato-ci.yml` exists.
4. The next steps of the same run contain `The project is in frontend/ of the repository at <root>. Review and commit it there.` and `Agent sessions started in <root> need the hooks of the project: npx gato subfolder prints them for <root>/.claude/settings.json.`, and no `git add -A` line. Both come before `npm run dev`.
5. The same run with install → `git -C <tmp>/acme config core.hooksPath` → `frontend/.husky/_` (T2's `prepare`).
6. Target outside any repository → unchanged: `git init`, the first commit `chore: initial commit from GatoJS v<version>`, the same spawned commands in the same order as before.
7. `--no-git` inside a repository → no `repositoryPath`, no root workflows, no commit, slug from the target's folder.
8. `gato create frontend --name acme-portal --yes` (gato-cli alone) → `package.json` name `acme-portal`, `.gato/state.json` slug `acme-portal`; `--name Bad_Name` → exit 1 with `Project name "Bad_Name": use lowercase letters, digits and hyphens, start with a letter, 2–50 characters`, nothing written.
9. The wizard inside `<tmp>/acme` asks `Project name` with the default `acme`; the answer `acme-portal` gives the slug `acme-portal`. It does not ask outside a repository, with `--name`, or with `--yes`.
10. `enclosingRepository`: target `<repo>/apps/web` with no `<repo>/apps` → `prefix` `apps/web`; the nearest of two nested repositories wins; a `.git` file counts; `root` equal to `homeDir` → `null`; an ignored target → `null`; git exiting with an error → `null`; no `.git` above → `null` and `runGit` is not called. A symlink in the path of the target does not change the result.
11. Repository folder `Acme_Portal` → slug `acme-portal`; repository folder `123` → slug from the target's folder (`frontend`). Target folder `Frontend` inside `<tmp>/acme` with `--yes` → allowed, slug `acme`.
12. GatoJS `0.160.1` as the source → `gato subfolder` is not run; warning `GatoJS 0.160.1 cannot run its workflows from a subfolder. Update to 0.161.0 or newer, then run npx gato subfolder.`; no step about agent sessions; exit code 0. `0.161.0` runs it.
13. `gato subfolder` exits with 1 and `boom` → warning `gato subfolder failed (boom); run npx gato subfolder in the project.`; the next steps contain `npx gato subfolder`; exit code 0; no step about agent sessions.
14. `git add` and `git commit` are never spawned with a repository, also after a successful install.

### Second round, after the review (2026-12-29)

The review ran the wizard against real repositories. It must not change somebody's repository in silence.

15. **Hooks of the repository stay.** `scripts/install-git-hooks.mjs`, project in a subfolder, `core.hooksPath` not set, and the hooks folder (`<git common dir>/hooks`) has a file whose name does not end in `.sample` → `core.hooksPath` stays unset, husky does not run, exit 0, output `The repository has its own git hooks in <folder>; git hooks of GatoJS are not installed. Remove them and run npm run prepare to install the GatoJS hooks.\n`. Only `*.sample` files, an empty or a missing folder → installed as today. At the root of a repository nothing changes. `core.hooksPath` already `frontend/.husky/_` → installed as today. In a linked worktree the hooks folder of the main checkout counts. Seam: `export function ownGitHooks(names: string[]): boolean`.
16. **The wizard passes on what `gato subfolder` skipped.** Each line of its output that starts with `Skipped ` or `Git hooks ` becomes one warning, unchanged and in order; exit code 0. Other lines are not shown.
17. **The wizard says when its hooks run for the whole repository.** `gato subfolder` succeeded, the project is installed, and no line starts with `Git hooks ` → the next steps contain `The git hooks of the project now run for every commit in <root>. To turn them off: git config --unset core.hooksPath.`, after the line about agent sessions. Otherwise the line is not there. Field: `RepositoryOutcome.gitHooks: boolean`.
18. **Files hidden by a rule of the repository.** After `gato create` and before the install the wizard asks git which files of the project are ignored by a rule outside the project folder (`git -c core.quotePath=false check-ignore -v -- <paths>` in the repository root; `-z` works only with `--stdin`, at most 1000 paths per call; a pattern that starts with `!` does not count, nor does a rule file under `<prefix>/`). With `lib/` in the root `.gitignore` the next steps contain, right before `The project is in …`: `<n> files of the project are ignored by git, for example <prefix>/src/shared/lib/audit.ts (.gitignore:1: lib/). Change that rule before you commit, or the project is incomplete for everybody else.` One file: `1 file of the project is ignored by git, for example …`. The example is the first path in sorted order. No such file → no line. Git failing here (exit code above 1) → no line. New module `packages/create-gato-app/src/ignored-files.ts`: `export async function ignoredByRepository(input: { repository: EnclosingRepository; files: string[]; runGit: GitRunner }): Promise<{ count: number; path: string; rule: string } | null>` (`files` relative to the project, `rule` is `.gitignore:1: lib/`). Field: `RepositoryOutcome.ignored`.
19. **An interrupted run cleans up the hooks.** The wizard removes the partly created folder and `core.hooksPath` of the repository is `<prefix>/.husky/_` → `git config --local --unset core.hooksPath` runs in the root. Any other value stays. No repository → no git call.
20. **An interruption during `gato subfolder` keeps the project,** which is complete by then: the message is the one for a kept project, the folder stays.
21. **npm workspaces.** Inside a repository, after `gato create` and before anything runs in the project, `npm prefix` in the project folder gives another folder → the folder is removed when the run created it, exit 1, stderr `npm treats apps/web as a workspace of <npm prefix>, and a GatoJS project needs its own package-lock.json. Add "!apps/web" to workspaces in <npm prefix>/package.json, then run create-gato-app again.` The path is relative to that npm folder, with `/`; both sides are compared after `realpath`. Nothing in the repository changes: no install, no Docker, no hooks. `npm prefix` failing → the run goes on. Not called outside a repository.
22. **A linked worktree** takes the name from the main checkout: `EnclosingRepository` gets `name: string`, the folder that holds the common git folder when that is called `.git`, else the folder of `root` (a submodule). Repository `acme`, worktree `acme-feature`, target `frontend` → slug `acme`.

Third round, after the second review (2026-12-30):

23. **Behavior 19 unsets only what this run set.** Inside a repository the wizard reads `git config --local core.hooksPath` in the root right before `npm install`. After an interruption it unsets the value only when nothing was set at that point and the value is now `<prefix>/.husky/_`. A value that was there before stays, also when it is `<prefix>/.husky/_`: another checkout of the same repository may use it. Interrupted before `npm install` → no `--unset`. Git failing at that read (an exit code other than 0 and 1) → the earlier value is unknown → no `--unset`.
24. **A global `core.hooksPath` stays in charge in a subfolder.** `scripts/install-git-hooks.mjs`, project in a subfolder, nothing set with `--local`, `git config core.hooksPath` gives a value → husky does not run, no local value is written, exit 0, output `core.hooksPath is set to "<value>" outside this repository; git hooks of GatoJS are not installed.\n`. An empty value printed with exit code 0 counts as a value. This comes before the check of Behavior 15. At the root of a repository nothing changes.
25. **The npm workspace refusal leaves the target as it was.** The target existed and was empty → its contents are removed and the folder itself stays, so the next run is not refused.
26. **An interruption during `gato subfolder`** prints `Stopped. The project in <dir> is complete, but it may not be connected to its repository. Run npx gato subfolder there.` (with the Docker hint when Docker was started) instead of the message about a partly created project. Exit code 130 as before.

Known limits, documented in the README: git failing on an existing `.git` gives the project its own repository; `--no-git` does not stop `npm install` from installing the git hooks; two projects in one repository share the names of the root workflows, so the second gets none (Behavior 16 shows it).

### Mutations to kill

- `git init` still runs inside an enclosing repository → Behavior 3 fails (`frontend/.git` exists).
- The commit still runs → Behaviors 3 and 14 fail.
- `--name` ignored by `projectNames` → Behaviors 1 and 8 fail.
- The repository folder's name not used as the default → Behavior 3 fails (slug `frontend`).
- The home-folder or the ignored-target check removed → Behavior 10 fails.
- The version check of Behavior 12 removed or off by one.
- The `.sample` filter, the root-of-repository exception or the filter for rules of the project removed (Behaviors 15, 18).
- The comparison of `core.hooksPath` before `--unset` removed (Behavior 19): it would delete a setting of the user.
- The `npm prefix` comparison without `realpath`, or run after the install (Behavior 21).

Gates: `npm run verify`; `packages/create-gato-app/scripts/smoke-pack.sh`, extended with one project inside a repository; the `create-gato-app` and `gato-cli` package tests; Stryker and the mutation gate of both packages; the `gato-code-review` skill.

## T5. Documentation in `gatojs-docs`

**Branch:** `docs/project-in-a-subfolder` in `webamigos/gatojs-docs` · Depends on: T4 released · Status: todo

Versions: none. One pull request.

- `installation.mdx`: "Create a project inside an existing repository" under "Create a project" (`--name`, what `create-gato-app` does and does not do there: no `git init`, no commit, root workflows, git hooks).
- `guides/external-backend.mdx`: a new section "A project in a subfolder, next to your own backend": the layout `frontend/` + `backend/`, `dev.processes` with `cwd: "../backend"`, the root workflows, starting the agent in `frontend/` or adding the hook block to the root `.claude/settings.json`, and the `.env.example` rules: the project owns `.env.example` (`MULTI_ORG=true` and its own service variables belong there, `gato update` merges them), and a service's URL and secret are both set or both empty.
- `cli/` pages: a new page for `gato subfolder`; `gato doctor` (the new lines); `create-gato-app` (`--name`).
- `guides/ai-agents.mdx`: where to start the agent in a subfolder project.
- `guides/external-backend.mdx`, root CI (from T3): only `.github/workflows/gato-*.yml` belong to GatoJS; `gato generate` never touches another root file and skips a `gato-*.yml` without its header. The project writes its own root workflow (for example `ci.yml`) with a `changes` job (`dorny/paths-filter` pinned to a SHA, `permissions: pull-requests: read`), its backend job, and an aggregate job `CI` with `needs: [...]` and `if: always()` that fails when a needed job failed or was cancelled; that aggregate is the required status check, because the `gato-*` copies run only when `frontend/**` changes (a path-filtered required check never reports on a backend-only pull request). Several GatoJS projects in one repository: one `core.hooksPath`, so only one project's git hooks run (`gato doctor --files` says which); the root copies of two projects share names (`gato-ci.yml`) and the second is skipped. A project's `*.yaml` workflows and local `uses: ./...` references are not rewritten.
- `guides/ai-agents.mdx`: a GatoJS project nested inside another GatoJS checkout (a `.gato/state.json` in both, one git root) is judged by the outer state in the agent hooks (decision 1: the outermost state up to the git root wins), while the CLI's `findProjectDir` picks the nearest. Give the inner project its own git repository, or start it outside the outer checkout. Found in the review of #719; kept on purpose.
- `release-notes.mdx`: one entry per released task.

Gates: the checks of the `gatojs-docs` repository.

## Gates

- `npm run verify` before every pull request.
- `packages/create-gato-app/scripts/smoke-pack.sh` for T2 to T4 (a packed `create-gato-app` makes a real project).
- No integration tests: no data code in this plan.

## Versions

The numbers are examples: each pull request takes the next free ones when it merges.

| Pull request | `core`  | `gato-cli` | `create-gato-app` |
| ------------ | ------- | ---------- | ----------------- |
| T1           | 0.110.0 | -          | -                 |
| T2           | 0.111.0 | -          | -                 |
| T3           | 0.113.0 | 0.52.0     | 0.6.33 (pin)      |
| T4           | 0.113.2 | 0.53.0     | 0.7.0             |

Every change of `core` also changes `.gato/state.json` (`gato state sync`) and the version literals in `scripts/gato/__tests__/*-release.test.ts`. `gatoFormat` stays.

## Sizes

| Task | Size | Why                                                                                                                       |
| ---- | ---- | ------------------------------------------------------------------------------------------------------------------------- |
| T1   | S    | Three hook files, one shared helper, about 20 hook tests                                                                  |
| T2   | L    | A new script, two hook bodies, three script fixes, a shared failure guard for the agent hooks; the tests drive real `git` |
| T3   | L    | A new command, a YAML transform with many path keys, generate and doctor changes                                          |
| T4   | M    | Flags and a branch in the wizard; the smoke test covers it end to end                                                     |
| T5   | S    | Documentation only                                                                                                        |

## Not checked

- ~~That Claude Code started in `<repo>` does not load `<repo>/frontend/.claude/settings.json` and does not find `frontend/.claude/skills`.~~ Checked 2026-12-29 in the Claude Code documentation, before T3. **Settings: not loaded.** "Claude Code reads the shared `.claude/settings.json` from the session's primary working directory, so to use a file committed at the repository root, start Claude Code there" (https://code.claude.com/docs/en/settings.md), and "Project settings in `.claude/settings.json` aren't inherited from parent directories the way CLAUDE.md files are" (https://code.claude.com/docs/en/large-codebases.md). So the `PreToolUse` and `SessionStart` hooks of `frontend/.claude/settings.json` do not run in a session started in `<repo>` (after `/cd frontend`, Claude Code v2.1.345 or later runs them, per https://code.claude.com/docs/en/hooks.md). **Skills: loaded later.** "Skills in a `.claude/skills/` directory below where you started don't load at startup. They load the first time Claude reads or edits a file in that subdirectory" (https://code.claude.com/docs/en/skills.md, "Load skills in monorepos and subdirectories"); `frontend/CLAUDE.md` loads the same way (https://code.claude.com/docs/en/memory.md). `$CLAUDE_PROJECT_DIR` is "the directory the session started in" (hooks.md). Design: the doctor check of Behavior 13 looks only at the hooks in `<repo>/.claude/settings.json`; skills need no check, but the block keeps the `skills link` command so that `frontend/.claude/skills` exists when Claude reaches `frontend/`. Not run against a live Claude Code session.
- How `lint-staged` 15.5 treats staged files outside its own folder (`backend/app/main.py`). Behavior 6 of T2 checks only the working folder; add a case if it passes them to `eslint`.
- Third-party actions with other path inputs in a project's own workflows. `rootWorkflow` handles the keys listed in T3 Behaviors 4 to 6; an unknown key stays as it is.
