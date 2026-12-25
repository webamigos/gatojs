# `npx` refuses packages that are not installed: plan

Date: 2026-12-25 · Accepted by the owner on 2026-12-25

The npm package named `gato` belongs to somebody outside this project, and our texts say `npx gato`. In a project with its dependencies installed, `npx` runs our own command. Without them it offers to download the foreign package, and a script or an AI agent may accept.

npm reads `yes=false` from the `.npmrc` of the project: `npx` then runs installed tools as before and refuses to download anything. `npx --yes <package>` still downloads. Checked with npm 10.9.8, also from a subfolder.

## T1. A `.npmrc` for new projects

Seams:

- `.npmrc` in the repository root, one line: `yes=false`.
- `seedFiles` in `gato/gato.json` and `files` in `gato/modules/core.json`. A seed file belongs to the project: a new project gets it once, and `gato update` never changes or adds it over an existing one.

### Behaviors

1. `.npmrc` in the repository -> its content is exactly `yes=false\n`.
2. `gato/gato.json` -> `seedFiles` contains `.npmrc`; the recorded hash in `.gato/state.json` is `"seed"`.
3. A project assembled with `core` only -> has `.npmrc` with `yes=false`.
4. `gato update` of a project whose own `.npmrc` holds `registry=https://npm.example.com/` -> the file is unchanged, with no conflict.
5. `gato doctor --files` after the project changed `.npmrc` -> no changed Gato file is reported.
6. Real npm, no network: in a folder with this `.npmrc` and no `node_modules`, `npx gato --version` with a registry that nobody listens on or a local stub that knows the package `gato` -> a non-zero exit, and nothing from the package ran. With a local command `gato` in `node_modules/.bin` -> it runs.
7. Every `npx <tool>` in the shipped workflows, `package.json`, Dockerfiles and hooks -> the tool is in `node_modules/.bin`, or the call has `--yes`.

### Mutations to kill

- `yes=true` or an empty file -> 1, 6.
- Dropping the `seedFiles` entry -> 2, 4, 5.

Version: `core` patch.
