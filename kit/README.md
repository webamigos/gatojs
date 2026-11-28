# kit/README.md

Documentation of the kit-only files (`kit/`). It does not ship to projects. Rules for working on the kit: [kit/CLAUDE.md](CLAUDE.md).

## Project bootstrap (`create-wa-app`)

`create-wa-app` is the name of the one-liner, not a separate package: the CLI bundle lives in the repository (`.wa/bin/wa.mjs`), and the kit is not published to the npm registry. You need `git` with access to `webamigos/wa-kit`.

```bash
KIT_DIR=$(mktemp -d) && git clone --depth 1 --branch v0.1.0 https://github.com/webamigos/wa-kit.git "$KIT_DIR" && node "$KIT_DIR/.wa/bin/wa.mjs" create <name>
```

Replace `v0.1.0` with the tag of the kit version you want.

## Kit modules

Module descriptions: [docs.gatojs.com/modules/overview](https://docs.gatojs.com/modules/overview). The manifests are in `kit/modules/*.json`.

| Module | What it contains |
| --- | --- |
| `core` | The core: sign-in, organizations, users, account, dashboard. Always installed. |
| `audit-logs` | The organization's event log: the `AuditLog` model, the `/audit-log` page, the `<AuditTrail>` component, membership events. The module has no retention (deleting old entries): the log grows without limit. |
| `api-keys` | Organization API keys: the `ApiKey` model, the `/api-keys` page for the `owner` and `admin` roles, `authenticateApiKey` for route authentication, scopes declared by modules (`apiScopes`), a sample `GET /api/v1/organization` route. Needs the `API_KEY_PEPPER` variable (min. 32 characters); `wa create` does not generate it, so set your own in production. |
| `uploads` | Organization files on disk or in S3 storage: the `Upload` model, the `POST /api/uploads` and `GET /api/uploads/<id>` routes, the `<FileUpload>` component, upload purposes declared by modules (`uploadPurposes`), image scaling. `STORAGE_PROVIDER` selects `local` (default, the `STORAGE_LOCAL_PATH` directory) or `s3` (the `S3_*` variables). Locally it needs no extra service; MinIO from `docker-compose.yml` starts only with `--profile s3`. In production `local` needs a durable directory and a single instance ([File storage](https://docs.gatojs.com/deployment/file-storage)). |

## `wa create <directory> [options]`

| Option                  | Meaning                                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `--modules a,b`         | Kit modules to install. An empty `--modules ""` (and `--yes` without this option) means no modules, only the core.  |
| `--locales pl,en`       | App languages; `pl` and `en` are allowed, `pl` is required (default `pl,en`).                                        |
| `--title <text>`        | The project's display name (by default derived from the directory name).                                             |
| `--admin-email <email>` | The first admin's address (with `--setup` it creates the account, otherwise it goes into the printed next steps).    |
| `--yes`                 | No questions: options you did not pass get default values.                                                           |
| `--setup`               | After installation, starts the environment (Docker, migration, admin). Cannot be combined with `--no-install`.       |
| `--no-install`          | Skips `npm install`.                                                                                                 |
| `--no-git`              | Skips `git init` and the project's first commit. `git` is still needed, to read the kit files.                       |
| `--kit <path>`          | A local wa-kit clone to create the project from.                                                                     |

Without `--yes` the CLI asks for the missing options. Modules and languages are picked from a list: arrows move the cursor, space selects, Enter confirms. The `pl` language is always selected. Without a terminal you must pass `--yes`.

Without `--no-git` the project gets `git init` and a first commit, so `git` must have `user.name` and `user.email` set. The full description of the commands, the order of checks, rollback and messages: [CLI reference](https://docs.gatojs.com/cli/overview).

## Commands in a project

Run as `npm run wa -- <command>` (the `.wa/bin/wa.mjs` bundle). The same CLI is the npm package `gato-cli` (the `gato` command): [packages/gato-cli/README.md](../packages/gato-cli/README.md).

The kit source for `add`, `list` and `update` (`--kit` or the `GATO_KIT_SOURCE` variable, formerly `WA_KIT_SOURCE`, which still works) is `https://...`, `ssh://...`, `file://...`, `git@...` or a local path.

- `wa list [--kit <source>]`: installed modules, modules available in the kit and project modules.
- `wa add <module> [--kit <source>] [--no-install]`: copies the module's files and its dependencies, adds the npm dependencies and runs `wa generate`.
- `wa remove <module> [--force] [--no-install]`: removes the module's files, the npm dependencies no other module uses, and runs `wa generate`. Locally changed files (a different hash than in the state) stop the command until you pass `--force`. A module required by another module, and a project module, will not be removed.
- `wa update <version> [--kit <source>] [--dry-run] [--no-install]`: moves the core and all kit modules to the tag `v<version>`, merging kit changes with the project's local changes (`git merge-file`). Needs a clean git tree (except `--dry-run`, which only prints the plan). A conflict leaves markers in the file (a binary-file conflict and a new kit file on a path occupied by a project file leave the project file without markers: merge such files by hand from the target tag's clone), writes the new version to `.wa/kit.json`, skips `wa generate` and `npm install` and exits with code 1; a "to decide" file (deleted on one side, changed on the other) also gives code 1. To undo everything: `git restore . && git clean -fd` (files ignored by `.gitignore`, such as `node_modules`, stay; then `npm install`). You change `.env` and `package-lock.json` yourself (`npm install`).
- `wa doctor --files`: lists GatoJS files changed or deleted in the project without an `ejected` entry, ejected files with their reasons, and stale entries. Exits with code 1 for a changed or deleted file without an entry and for a stale entry; `npm run verify` runs it at the end.
- `wa eject <file> --reason "<reason>"`: records a GatoJS file as deliberately changed (`ejected` in `.wa/kit.json`); `wa eject --undo <file> [--kit <source>]` restores it from the kit at the project's version and removes the entry.
- `wa generate`: refreshes the generated files (the module registry, regions in `.env.example`, the schema, `docker-compose.yml` and the `wa:ci-integration` region in `.github/workflows/ci.yml`).
- `wa kit sync`: refreshes `.wa/kit.json` from `kit/modules/*.json` and `kit/kit.json` (work on the kit itself).

The first update of a project from `v0.1.0` (its bundle does not know `update`) is run in the project directory with the bundle from a clone of the target tag:

```bash
KIT_DIR=$(mktemp -d) && git clone --depth 1 --branch v<version> https://github.com/webamigos/wa-kit.git "$KIT_DIR" && node "$KIT_DIR/.wa/bin/wa.mjs" update <version>
```

After `add`, `remove` and `update` the database schema may change; you must create and commit a migration. `add` does not change `.env`: a module's new variables (for example `API_KEY_PEPPER`, `STORAGE_PROVIDER`, `S3_*`) go only to the `wa:modules` region of `.env.example`, so copy them to `.env` yourself. `remove` leaves the module's variables in `.env`.

### `wa remove` safety

- It removes only files inside the project (after resolving symlinks). Cleaning up empty directories does not remove symlinks and does not walk through them. A module file that is itself a symlink is removed like a regular file (the link goes, not the target).
- It trusts the contents of `.wa/kit.json`: a project file whose hash matches the state will be removed. A `.wa/kit.json` from an untrusted source must be reviewed before you use `remove`.
- The operation is not safe against concurrent changes to the project directory by another process.

## Kit development

Details: [Kit repository](https://docs.gatojs.com/contributing/kit-repository) (manifests, `wa kit sync`, file ownership, the bundle, the gate, CI and the release).

- CLI gate: `npm run verify --prefix packages/gato-cli` (lint → typecheck → tests → bundle build). In CI: the `cli` job in `.github/workflows/kit.yml`.
- After a change in `packages/gato-cli/src`, build the bundle (`npm run build --prefix packages/gato-cli`) and commit `.wa/bin/wa.mjs` with the change; CI checks that the bundle is up to date.
- After changing module manifests (`kit/modules/*.json`) or `kit/kit.json`, run `npm run wa -- kit sync` to refresh `.wa/kit.json`.
- The file ownership test (`packages/gato-cli/src/kit/__tests__/ownership.test.ts`) ensures every repository file belongs to exactly one module or to `kitOnly`. Add a new file to the right module's manifest.
- If you change a module's files, bump `version` in its manifest. The kit version (`kit/kit.json`) determines the tag.
- The `assemble` job in `.github/workflows/kit.yml` assembles a project from the kit for every module combination (the `combo` matrix), runs `verify`, integration tests (for combinations with `uploads`, after starting MinIO and creating the bucket) and a Docker image build (the `core` and `all` combinations) in it, and checks project module registration. The matrix: `core`, `audit-logs`, `api-keys`, `uploads` and `all` (all modules). Add a new kit module to the matrix and to the `all` combination.
- A human sets the `v<version>` tag after the change is merged to `main`.
