# `gato update latest`

`npx gato update` needs an exact version, so a person has to look it up first. `latest` finds the newest stable version in the same source the update clones from. One task, one pull request. It works in every project with this version of `gato-cli`; an older project runs `npx gato-cli@latest update latest` once.

## Decisions

1. **`latest` means the newest stable version**, never a release candidate or a beta. It is not a default: `gato update` without a version still stops, and its message names `latest`.
2. **The version comes from the tags of the source** (`git ls-remote --tags --refs`), not from the GitHub API. It needs the same access as the clone, and works for an address, a local checkout and a fork. Only tags of the form `v<version>` count; tags of the npm packages (`gato-cli@…`) do not.
3. **The word is replaced by the version before anything else happens.** The clone, the CLI of the target version and every message get the exact version. The command prints it first when there is something to update.
4. **A project newer than the newest stable version** (a release candidate) is not an error: a message and exit code 0. An explicit older version stays an error.

## Signatures

- `src/source/latest.ts`: `latestStableVersion(tags: readonly string[]): string | null` (tag names without `refs/tags/`), and `readLatestVersion(source: string): Promise<string>`, which runs `git ls-remote --tags --refs -- <source>` itself (the `Runner` shows output and does not return it).
- `src/args.ts`: `parseUpdateArgs(["latest"]).version === "latest"`; `LATEST = "latest"` is exported from `src/update/version.ts`.
- `src/commands/update.ts`: `updateFromSource` replaces `latest`. The signature does not change.

## Behaviors

`latestStableVersion`:

- `["v0.9.0", "v0.10.0", "v0.2.0"]` → `"0.10.0"` (numbers, not text)
- `["v0.10.0", "v1.0.0-rc.1"]` → `"0.10.0"`
- `["v0.10.0", "gato-cli@2.0.0", "create-gato-app@3.0.0", "3.0.0", "v4", "v5.0", "v6.0.0.0", "xv7.0.0"]` → `"0.10.0"`
- `[]` and `["v1.0.0-rc.1"]` → `null`

`readLatestVersion` (real git, a local repository made in the test):

- tags `v0.1.0`, `v0.2.0` and an annotated `v0.3.0` → `"0.3.0"`; the same through a `file://` address
- a source without a stable tag → error `No stable GatoJS version found in <source>`
- a source that git cannot read → error `Could not read GatoJS versions from <source>. Check access (gh auth status) or pass --source <path>`, with the original error as `cause`

`parseUpdateArgs`:

- `["latest"]` → `version: "latest"`, the other fields as for a version; works with `--dry-run`, `--no-install`, `--source`
- `[]` → `Specify the GatoJS version, or use latest: npx gato update latest`
- `["Latest"]`, `["newest"]` → `Invalid version: Latest; use a version like 0.2.0` (and the same for `newest`)

`updateFromSource` with `version: "latest"`, a project on `0.1.0`:

- source with tags `v0.1.0` and `v0.2.0` → the first line of the log is `Latest GatoJS version: 0.2.0 (the project is on 0.1.0)`; the update runs exactly as for `0.2.0`; the CLI of the target gets `update 0.2.0`, never `latest`
- the source also has `v0.3.0-rc.1` → still `0.2.0`
- `--dry-run` → the same first line, no file of the project changes
- project already on the newest version → only `Project is already on GatoJS 0.1.0`, exit code 0, no clone, also with uncommitted changes in the project
- project on `0.3.0-rc.1`, newest stable `0.2.0` → `Project has GatoJS 0.3.0-rc.1, newer than the latest stable version 0.2.0: nothing to update` as the only message, exit code 0, no clone, also with uncommitted changes
- an explicit `0.1.0` for a project on `0.2.0` → the error about a downgrade, as today
- uncommitted changes and a newer version → the error about the git tree, as today
- the source is chosen as today: `--source`, then `GATO_SOURCE`, then the state file

Help: the line is `npx gato update <version|latest> [--source <path|url>] [--dry-run] [--no-install]`.

## Mutations to kill

- comparing versions as text; a release candidate accepted; the `v` prefix not required; a package tag accepted
- `latest` passed on to the CLI of the target
- the check of the git tree before the check "already on"
- the newer project treated as an error, or updated down

## Versions and texts

`gato-cli` 0.55.0 and `create-gato-app` 0.7.5 (it bundles the CLI version). `packages/gato-cli/README.md`, `README.md` and `AGENTS.md` name `latest`. The page `cli/update` of the documentation changes after the release.
