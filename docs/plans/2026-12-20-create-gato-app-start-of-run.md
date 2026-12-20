# create-gato-app: ask for the name, check Docker first, one API call for the version (DEV-1085)

Status: in progress (branch `feat/dev-1085-wizard-start`, one PR to main). Task mode: strict.

**Why (audit 2026-12-19).** `npx create-gato-app` without a directory prints "Missing project directory." plus the whole
help and exits 1. The wizard asks "Start the database with Docker…?" (default yes) without knowing whether Docker is
there; `docker info` runs only after assembly and install. Resolving the latest GatoJS version walks every tag (3+
GitHub API pages a run against the anonymous limit of 60/hour), and "Downloading GatoJS v…" is a plain line printed
before the intro, with no spinner for about 13 s.

**Versions:** create-gato-app 0.6.9. Core unchanged.

## T1. Ask for the project directory

- `args.ts`: `CreateCliArgs.target: string | null`; no positional → `null` (no error in the parser). A second positional
  is still `Unexpected argument: <x>`.
- `project-name.ts`: `projectNameProblem(cwd, target): string | null` returns the message `assertProjectName` throws today
  (`assertProjectName` keeps throwing it).
- `cli.ts` `create`: target `null` with `--yes` or without a terminal → throws `Missing project directory.\n${USAGE}` (today's
  text). Otherwise `ui.intro("create-gato-app")`, then `prompter.text({ message: "Project directory", defaultValue: "my-gato-app",
  placeholder: "my-gato-app", validate })` where `validate` returns `projectNameProblem` for the trimmed value (empty =
  the default) or `Directory <dir> exists and is not empty; choose another name or empty it.` (the absolute path, as today)
  for a non-empty existing directory. The answer (trimmed, or the default) is the target from then on.
- The intro is printed once per run, before the first prompt, spinner or step (moved out of `runWizard`).

### Behaviors (T1)

1. `parseCliArgs([])` → `target: null`; `parseCliArgs(["a", "b"])` throws `Unexpected argument: b`.
2. `run([], deps)` without a terminal → exit 1, the error starts with `Missing project directory.`; with a terminal and
   `--yes` → the same.
3. With a terminal, `run(["--source", kit], deps)` and the prompt answered `shop-app` → the project is created in
   `<cwd>/shop-app`; the prompt had message `Project directory` and default `my-gato-app`; `ui.intro` was called exactly once,
   before the prompt.
4. The prompt answered `""` → `<cwd>/my-gato-app`.
5. The prompt's validate: `"Shop App"` → the project-name message with `Try: shop-app`; an existing non-empty `taken` →
   `Directory <cwd>/taken exists and is not empty; choose another name or empty it.`; `"good-name"` → `undefined`.
6. With a directory argument the run asks no `Project directory` question and calls `ui.intro` once.

## T2. Check Docker before asking about it

- `wizard.ts`: before the questions, when `args.install && args.docker && args.database !== "own"`, run `docker info`
  (quiet). Not available → `ui.warn("Docker not found (docker info failed): the database will not be started with Docker.")`.
  `collectAnswers` gets `dockerAvailable` (`true` when not checked).
- `questions.ts`: with `dockerAvailable: false`
  - the `Database` select's initial value is `own`;
  - Docker database and asking → the setup confirm's initial value is `false`;
  - Docker database and not asking (`--yes`) → `setup: false` unless `--setup` was given (then `true`, and the later
    `docker info` reports the error as today).
- The later `docker info` in `startDocker` stays.

### Behaviors (T2)

1. `--yes`, `docker info` exits 1 → the warning literal above; `setup: false`; no `docker compose`, no migrate; next steps
   contain `docker compose up -d`; exit 0 and the outro `Created … Finish the setup with the steps below.`
2. `--yes --setup`, `docker info` exits 1 → setup runs, `startDocker` reports `Docker is not available …` as today, exit 1.
3. Interactive, `docker info` exits 1 → the Database select has `initialValue: "own"`; answering `docker` → the setup confirm
   has `initialValue: false`.
4. `docker info` exits 0 → no warning; Database `initialValue: "docker"`, setup confirm `initialValue: true` (today).
5. `--skip-docker`, `--skip-install` or `--database own` → `docker info` is not run before the questions.

## T3. One GitHub API call for the latest version; a spinner for the download

- `github.ts`: `latestReleaseUrl()` = `https://api.github.com/repos/webamigos/gatojs/releases/latest`.
  `resolveKitVersion` without a requested version: GET it; 200 with a `tag_name` matching `v<x.y.z>` → that version (the same
  form `highestSemverTag` returns, without `v`); 404, or a `tag_name` that is not `v<x.y.z>` → today's tag walk. Other
  errors behave as today (401 → the token retry, offline → the offline hint).
- `cli.ts`: the download runs in `ui.task("Downloading GatoJS v<version>", …)` after the intro; the plain
  `Downloading GatoJS v…` log line goes away.

### Behaviors (T3)

1. Fake API: `releases/latest` → 200 `{ "tag_name": "v0.124.0" }` → version `0.124.0`, exactly one fetch (no tags URL).
2. `releases/latest` → 404, tags page with `v0.9.0`, `v0.10.1` → `0.10.1`.
3. `releases/latest` → 200 `{ "tag_name": "nightly" }` → falls back to the tags.
4. `releases/latest` → 401 with a token → `GitHubTokenRejectedError` (the existing retry without the token).
5. `--gato-version 0.9.0` → no release or tag request.
6. A download run: `ui.task` called with `Downloading GatoJS v0.9.0`, after `ui.intro`; no `Downloading GatoJS` log line.

### Mutations to kill

The name prompt shown with `--yes` or without a terminal; an empty answer not taking the default; validation skipping the
non-empty directory; intro printed twice or after the prompt; `docker info` skipped or run with `--database own`; the
Database default not `own` without Docker; `--yes` still setting up Docker without Docker; the release lookup skipped or
its tag not checked; falling back on errors other than 404.

## Gates

`npm test --workspace=create-gato-app`; `npm run test:mutation:task` from `packages/create-gato-app` on `args.ts`,
`project-name.ts`, `cli.ts`, `wizard.ts`, `questions.ts`, `github.ts`; `npm run verify`; README of create-gato-app (the
name prompt, Docker check); a manual run of the built wizard without a directory argument.
