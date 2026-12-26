# `--skip-install` leaves a complete lockfile: plan

Source request: the maintainer reported that a project made by `create-gato-app --skip-install` has a `package-lock.json` without `gato-cli`, so `npm ci` fails. Base: `main` at `82439c6`. Task mode: strict.

Integration branch: none.

## Reproduction

`npx create-gato-app@0.6.24 my-app --yes --skip-install --modules none --source <checkout>`, then `npm ci` in `my-app` (npm 10.9.9) exits 1: `Missing: gato-cli@0.47.0 from lock file`. `package.json` asks for `gato-cli@^0.47.0`; `projectPackageLock` drops the workspace link and nothing adds the registry package until the first `npm install`.

## Decision

| Option                                                                           | Result                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`npm install --package-lock-only --ignore-scripts` after assembling (chosen)** | About 1 s. Complete lockfile with `resolved` and `integrity`, `npm ci` passes, `npx gato` works, a later `npm install` changes nothing. Works for `--cli-source` too. Needs the registry; a failure leaves the lockfile as it was. |
| `gato create` writes a `node_modules/gato-cli` entry itself                      | No network, but the CLI cannot know its own `integrity`, and npm never adds it later, so the default path would commit a weaker lockfile too. `bin` has to be copied by hand, or `npx gato` is not linked.                         |
| Only a message to run `npm install` first                                        | The next steps already say it. `npm ci` in CI or a Docker build still fails.                                                                                                                                                       |

When npm fails, the wizard falls back to the message: it warns and still exits 0, because `--skip-install` worked without the registry before.

## T1. Complete the lockfile when the install is skipped

**Branch:** `claude/kind-feynman-c6gmic` · Depends on: none · Status: in progress

Versions: `create-gato-app` 0.6.24 → 0.6.25 (`packages/create-gato-app/package.json`, `package-lock.json`). `gato-cli` stays 0.47.0. No module manifest changes.

Seams:

- `packages/create-gato-app/src/wizard.ts`: `setUp` runs the new step where `args.install` is false; no exported signature changes. Commands go through `deps.spawn(command, args, { cwd, stdio: "pipe" })`.
- `packages/create-gato-app/scripts/smoke-pack.sh`: checks on packed tarballs.

### Behaviors

1. `my-app --source <kit> --yes --skip-install` (and `--no-install`) → exactly one `npm` spawn: `npm install --package-lock-only --ignore-scripts --no-audit --no-fund`, `cwd` the project directory, `stdio: "pipe"`, after `gato create`. It runs in a task labelled `Completing package-lock.json`. Exit code 0.
2. The same with `--no-git` → the same npm spawn.
3. The step exits 1 with stderr `npm error code ENOTFOUND` → exit code 0, no `ui` error, one warning: `Could not complete package-lock.json, so npm ci will fail until you run npm install:\nnpm error code ENOTFOUND`. The next steps still list `npm install`.
4. The npm process cannot start (spawn rejects with `spawn npm ENOENT`) → exit code 0 and the warning ends with `spawn npm ENOENT`.
5. The step succeeds → no such warning; the next steps still list `npm install`; no first commit.
6. Without `--skip-install` → `npm install` runs as before, and no spawn has `--package-lock-only`.
7. `gato create` fails → no npm spawn.
8. Smoke: a `--skip-install --cli-source <tarball>` project passes `npm ci --dry-run --ignore-scripts`. The lockfile check rejects links and paths into the tool workspaces (`packages/gato-cli`, `packages/create-gato-app`) but allows `node_modules/gato-cli` from the registry.
9. `create-gato-app` version is `0.6.25`, in its `package.json` and the root `package-lock.json`.

### Mutations to kill

- The step runs also with an install, or never → 1, 6.
- `--package-lock-only` or `--ignore-scripts` dropped → 1.
- `cwd` is not the project → 1.
- A failure sets exit code 1, or is silent → 3, 4.
- The warning is printed on success → 5.
- `installed` set to true by the step → 5.

Gates: `npm run verify`; `npm run verify --prefix packages/create-gato-app`; `SMOKE_INSTALL=1` smoke script; the `gato-code-review` skill. No data code, so no integration tests.
