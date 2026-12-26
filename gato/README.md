# gato/README.md

Documentation of the GatoJS-only files (`gato/`). It does not ship to projects. `gato/` is this repository's directory; `.gato/` is a project's (state and bundle). Rules for working on GatoJS: [CLAUDE.md](CLAUDE.md).

## Project bootstrap (`create-gato-app`)

`create-gato-app` is a separate npm package (`npm create gato-app@latest <dir>`): it downloads a tagged GatoJS checkout and runs the bundle `.gato/bin/gato.mjs` from it. GatoJS itself is not published to the npm registry. You need `git` with access to `webamigos/gatojs`. Without the package, from a clone of a tag:

```bash
GATO_DIR=$(mktemp -d) && git clone --depth 1 --branch v0.60.0 https://github.com/webamigos/gatojs.git "$GATO_DIR" && node "$GATO_DIR/.gato/bin/gato.mjs" create <name>
```

Replace `v0.60.0` with the tag of the GatoJS version you want.

## GatoJS modules

Module descriptions: [docs.gatojs.com/modules/overview](https://docs.gatojs.com/modules/overview). The manifests are in `gato/modules/*.json`.

| Module       | What it contains                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core`       | The core: sign-in, organizations, users, account, dashboard. Always installed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `audit-logs` | The organization's event log: the `AuditLog` model, the `/audit-log` page, the `<AuditTrail>` component, membership events. Changes to user accounts go to a separate `AccountAuditLog` table. Retention is a daily schedule, `audit-logs.prune-daily` (365 days by default). It is off by default and needs the `jobs` module; until a project turns it on, both tables grow without limit.                                                                                                                                                                                                                                                                                                                                                                               |
| `api-keys`   | Organization API keys: the `ApiKey` model, the `/api-keys` page for the `owner` and `admin` roles, an activity page per key, `apiKeyRoute` for endpoints (key check, call limits, call log), scopes declared by modules (`apiScopes`), a sample `GET /api/v1/organization` route. Needs the `API_KEY_PEPPER` variable (min. 32 characters); `gato create` writes `.env` with a generated value; for production set your own. `API_RATE_LIMIT_PER_MINUTE` (default 300) is the limit per key.                                                                                                                                                                                                                                                                               |
| `uploads`    | Files for your features: an upload component and API, on disk or in S3 (no page of its own): the `Upload` model, the `POST /api/uploads` (form), `POST /api/uploads/raw` (the file as the body, streamed to storage) and `GET /api/uploads/<id>` routes, the `<FileUpload>` component, upload purposes declared by modules (`uploadPurposes`, with `textFormats` for text files such as CSV), image scaling. `STORAGE_PROVIDER` selects `local` (default, the `STORAGE_LOCAL_PATH` directory) or `s3` (the `S3_*` variables). Locally it needs no extra service; MinIO from `docker-compose.yml` starts only with `--profile s3`. In production `local` needs a durable directory and a single instance ([File storage](https://docs.gatojs.com/deployment/file-storage)). |
| `numbering`  | Document numbers in a format described in code (`defineNumbering`): the `NumberSequence` model with a counter per organization, key and period, `nextNumber` in your transaction, numbers typed by a person, a preview, and `raiseSequence` for an import. The project's model must have `@@unique([organizationId, <field>])`. No page, no variable and no service. See [the guide](../docs/22-numbering-module.md).                                                                                                                                                                                                                                                                                                                                                      |
| `workflows`  | Statuses and transitions of a record described in code (`defineWorkflow`): the `StatusChange` model with the history, `runTransition` for the project's own command, `runSystemTransition` for a job, and the `<StatusBadge>`, `<TransitionActions>` and `<StatusHistory>` components. No page, no variable and no service. Why it works this way: [ADR-118](../docs/adrs/118-a-status-change-is-an-update-with-a-condition-on-the-old-status-made-by-one-engine-through-the-projects-own-command.md).                                                                                                                                                                                                                                                                     |

## `gato create <directory> [options]`

| Option                  | Meaning                                                                                                               |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `--modules a,b`         | GatoJS modules to install. An empty `--modules ""` (and `--yes` without this option) means no modules, only the core. |
| `--locales pl,en`       | App languages; `pl` and `en` are allowed, `pl` is required (default `pl,en`).                                         |
| `--title <text>`        | The project's display name (by default derived from the directory name).                                              |
| `--admin-email <email>` | The first admin's address (with `--setup` it creates the account, otherwise it goes into the printed next steps).     |
| `--yes`                 | No questions: options you did not pass get default values.                                                            |
| `--setup`               | After installation, starts the environment (Docker, migration, admin). Cannot be combined with `--no-install`.        |
| `--no-install`          | Skips `npm install`.                                                                                                  |
| `--no-git`              | Skips `git init` and the project's first commit. `git` is still needed, to read the GatoJS files.                     |
| `--source <path>`       | A local GatoJS clone to create the project from.                                                                      |

Without `--yes` the CLI asks for the missing options. Modules and languages are picked from a list: arrows move the cursor, space selects, Enter confirms. The `pl` language is always selected. Without a terminal you must pass `--yes`.

Without `--no-git` the project gets `git init` and a first commit, so `git` must have `user.name` and `user.email` set. The full description of the commands, the order of checks, rollback and messages: [CLI reference](https://docs.gatojs.com/cli/overview).

## Commands in a project

Run as `npx gato <command>` after `npm install`: it is the project's own CLI, the npm package `gato-cli` (the `gato` command). Before the install npx would download a stranger's package named `gato`; there use the committed bundle, `node .gato/bin/gato.mjs <command>`. More: [packages/gato-cli/README.md](../packages/gato-cli/README.md).

The GatoJS source for `add`, `list` and `update` (`--source` or the `GATO_SOURCE` variable) is `https://...`, `ssh://...`, `file://...`, `git@...` or a local path.

- `gato list [--source <source>]`: installed modules, modules available in GatoJS and project modules.
- `gato add <module...> [--source <source>] [--no-install]`: copies the files of one or more modules (`gato add uploads webhooks`) and of the modules they require, adds the npm dependencies and runs `gato generate` once. One wrong name stops the command before any change. At the end it names the required variables of the added modules that `.env` does not set; it never writes `.env`.
- `gato remove <module> [--force] [--no-install]`: removes the module's files, the npm dependencies no other module uses, and runs `gato generate`. Locally changed files (a different hash than in the state) stop the command until you pass `--force`. A module required by another module, and a project module, will not be removed.
- `gato update <version> [--source <source>] [--dry-run] [--no-install]`: moves the core and all GatoJS modules to the tag `v<version>`, merging GatoJS changes with the project's local changes (`git merge-file`). Needs a clean git tree (except `--dry-run`, which only prints the plan). A conflict leaves markers in the file (a binary-file conflict and a new GatoJS file on a path occupied by a project file leave the project file without markers: merge such files by hand from the target tag's clone), writes the new version to `.gato/state.json`, skips `gato generate` and `npm install` and exits with code 1; a "to decide" file (deleted on one side, changed on the other) also gives code 1. To undo everything: `git restore . && git clean -fd` (files ignored by `.gitignore`, such as `node_modules`, stay; then `npm install`). You change `.env` and `package-lock.json` yourself (`npm install`).
- `gato doctor`: runs `--files` and `--agents`, prints both results and exits with code 1 when either fails. With the `jobs` module it ends with a hint to run `--jobs`, which it does not run itself.
- `gato doctor --files`: lists GatoJS files changed or deleted in the project without an `ejected` entry, ejected files with their reasons, and stale entries. Exits with code 1 for a changed or deleted file without an entry and for a stale entry; `npm run verify` runs it at the end.
- `gato eject <file> --reason "<reason>"`: records a GatoJS file as deliberately changed (`ejected` in `.gato/state.json`); `gato eject --undo <file> [--source <source>]` restores it from GatoJS at the project's version and removes the entry.
- `gato generate`: refreshes the generated files (the module registry, regions in `.env.example`, the schema, `docker-compose.yml` and the `gato:ci-integration` region in `.github/workflows/ci.yml`).
- `gato state sync`: refreshes `.gato/state.json` from `gato/modules/*.json` and `gato/gato.json` (work on GatoJS itself).

The first update of a project from `v0.1.0` (its bundle does not know `update`) is run in the project directory with the bundle from a clone of the target tag:

```bash
GATO_DIR=$(mktemp -d) && git clone --depth 1 --branch v<version> https://github.com/webamigos/gatojs.git "$GATO_DIR" && node "$GATO_DIR/.gato/bin/gato.mjs" update <version>
```

After `add`, `remove` and `update` the database schema may change; you must create and commit a migration. `add` does not change `.env`: a module's new variables (for example `API_KEY_PEPPER`, `STORAGE_PROVIDER`, `S3_*`) go only to the `gato:modules` region of `.env.example`, so copy them to `.env` yourself. `remove` leaves the module's variables in `.env`.

### `gato remove` safety

- It removes only files inside the project (after resolving symlinks). Cleaning up empty directories does not remove symlinks and does not walk through them. A module file that is itself a symlink is removed like a regular file (the link goes, not the target).
- It trusts the contents of `.gato/state.json`: a project file whose hash matches the state will be removed. A `.gato/state.json` from an untrusted source must be reviewed before you use `remove`.
- The operation is not safe against concurrent changes to the project directory by another process.

## GatoJS development

Details: [GatoJS repository](https://docs.gatojs.com/contributing/kit-repository) (manifests, `gato state sync`, file ownership, the bundle, the gate, CI and the release).

- CLI gate: `npm run verify --prefix packages/gato-cli` (lint → typecheck → tests → bundle build). In CI: the `cli` job in `.github/workflows/gatojs.yml`.
- After a change in `packages/gato-cli/src`, build the bundle (`npm run build --prefix packages/gato-cli`) and commit `.gato/bin/gato.mjs` with the change; CI checks that the bundle is up to date.
- After changing module manifests (`gato/modules/*.json`) or `gato/gato.json`, run `npx gato state sync` to refresh `.gato/state.json`.
- The file ownership test (`packages/gato-cli/src/source/__tests__/ownership.test.ts`) ensures every repository file belongs to exactly one module or to `gatoOnly`. Add a new file to the right module's manifest.
- If you change a module's files, bump `version` in its manifest. The GatoJS version (`gato/gato.json`) determines the tag.
- The `assemble` job in `.github/workflows/gatojs.yml` assembles a project from GatoJS for every module combination (the `combo` matrix), runs `verify`, integration tests (for combinations with `uploads`, after starting MinIO and creating the bucket) and a Docker image build (the `core` and `all` combinations) in it, and checks project module registration. The workflow holds the current list of combinations. Add a new GatoJS module to the matrix and to the `all` combination. To check created projects locally before a pull request, run `npx tsx scripts/gato/verify-assembled.ts` (variants `core` and `jobs`; other variants as arguments, for example `jobs+audit-logs`).
- A human sets the `v<version>` tag after the change is merged to `main`.
