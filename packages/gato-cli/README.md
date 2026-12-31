# gato-cli

The command line for [GatoJS](https://gatojs.com) ([documentation](https://docs.gatojs.com), [example apps](https://github.com/webamigos/gatojs-examples)), an open-source Next.js starter kit (boilerplate) for business apps (internal tools, customer portals and replacements for old systems), built for development with AI coding agents such as Claude Code, Codex and Cursor.
A GatoJS project is a core (auth, organizations, users, account, dashboard) plus modules you add and remove. `gato` assembles a
project from GatoJS and keeps it in shape afterwards. It is project tooling, not a client for a
running application. Source: [webamigos/gatojs](https://github.com/webamigos/gatojs).

```bash
npx gato-cli@latest help      # no install
npm install -g gato-cli       # or install it, then just `gato`
```

Reach for `npx` for a one-off `create`. A global install goes stale without saying so; upgrade it
yourself (`npm install -g gato-cli@latest`).

`gato create` reads GatoJS from a local clone of the public `webamigos/gatojs` repository, passed with `--source`;
`create-gato-app` downloads one for you. `add`, `list` and `update` clone GatoJS themselves (see `gato help`).

## The package is `gato-cli`; the command is `gato`

`gato` on npm is an unrelated package. `bin` is independent of `name`, so the command you type is
still `gato`.

The split only bites with `npx`, which runs an installed command first and otherwise downloads the **package**
of that name:

- In a project, after `npm install`, `npx gato <command>` runs the project's own CLI from `node_modules`.
- Outside a project, or before the install, `npx gato <command>` would download the stranger's package. Use
  `npx --yes gato-cli@latest <command>` there.

`gato doctor` (in every mode) and `gato update` print a line when `gato-cli` is missing from the project's
`package.json` or is not installed. The line does not change the exit code.

## Commands

```
gato create <dir> [options]   assemble a new project from a GatoJS checkout (--source is required)
gato add <module...>          copy one or more GatoJS modules into the project, add their npm deps, regenerate
gato remove <module>          remove a module's files and unused deps, regenerate
gato list                     installed modules, modules available in GatoJS, project modules
gato update <version|latest>  move core and GatoJS modules to tag v<version>, merging local changes
gato generate                 rewrite generated files and gato:* regions from .gato/state.json
gato new <kind> <args>        scaffold a feature, model, query, command, page, MCP tool or workflow (--dry-run, --json)
gato locales [<codes>]        list or change the project's languages; gato locales fill <code> fills missing texts
gato doctor                   check the GatoJS files, the agent setup and, with --jobs, Redis and the worker
gato eject <file> --reason "<why>"  take over a GatoJS file; --undo restores it
gato skills link              refresh the .claude/skills links
gato state sync               refresh .gato/state.json from gato/ (only inside the GatoJS repository)
gato help                     also --help, -h
gato version                  also --version, -v
```

An unknown command, or no command, prints the usage to stderr and exits with code 1.

### `gato create`

```bash
git clone https://github.com/webamigos/gatojs.git ~/gatojs
gato create ./my-app --source ~/gatojs
gato create ./my-app --source ~/gatojs --yes --modules audit-logs,api-keys --no-install
```

| Option | Meaning |
| --- | --- |
| `--source <path>` | Local GatoJS checkout the project is assembled from. Required for `gato`. |
| `--modules a,b` | GatoJS modules to install. `--modules ""` (and `--yes` without this option) means core only. |
| `--locales <codes>` | App languages, for example `en,pl,de` (default `en`). |
| `--default-locale <code>` | The default language (default: the first of `--locales`). |
| `--title <text>` | Display name (default: from the project name). |
| `--name <slug>` | Project name (`package.json`, Docker, database) when it differs from the directory name. |
| `--admin-email <email>` | First admin's address. |
| `--yes` | No questions; options you did not give get defaults. Required without a terminal. |
| `--setup` | After install, start Docker, migrate and create the admin. Not with `--no-install`. |
| `--no-install` | Skip `npm install`. |
| `--no-git` | Skip `git init` and the first commit. `git` is still needed to read the GatoJS files. |
| `--cli-source <tarball>` | Write `"gato-cli": "file:<absolute path>"` instead of the version range into the project's `devDependencies` (CI: test a packed CLI). The file must exist. |

`gato create` adds `"gato-cli": "^<its own version>"` to the project's `devDependencies`, so
`npx gato` in the project runs a matching CLI after `npm install`. From a GatoJS checkout,
`npm run gato -- create` writes `"gato-cli": "*"` instead, because the checkout's version may not be on npm yet.

The directory must be missing, empty or a freshly cloned repository: `.git` alone, or with `README.md`, `LICENSE` and
`.gitignore`, all committed and unchanged. `create` then replaces `README.md` and `.gitignore`, keeps `LICENSE` and adds
its commit to the present branch without `git init`. When the assembly fails, it brings the replaced files back.

`create` copies the files git tracks in the checkout, so the checkout must be a git repository. Without
`--no-git` the project gets a first commit, so `git` needs `user.name` and `user.email`.

`npm create gato-app@latest <dir>` (package `create-gato-app`) downloads GatoJS itself and runs this
`gato create` from the `gato-cli` version it pins exactly.

### Commands inside a project

Run them in the project root (the directory with `.gato/state.json`):

```bash
gato list
gato add uploads webhooks
gato remove uploads --force
gato generate
```

`gato new` scaffolds the boilerplate of a project feature; the logic stays yours:

```bash
gato new feature <name> [--icon <lucide-name>] [--no-page]
gato new model <feature> <Name> [--table <name>] [--archivable] [--archive-reason]
gato new query <feature> <name> [--kind list|get] [--model <Name>]
gato new command <feature> <name> [--kind create|update|delete|archive|restore|custom] [--model <Name>] [--permission <key>] [--event <name>] [--reason required|optional]
gato new page <feature> <path> [--query <name>]
gato new mcp-tool <feature> <name> [--kind list|get] [--model <Name>] [--query <name>] [--permission <key>]
gato new workflow <feature> <name> [--model <Name>]
```

- `--dry-run` prints what would be written and changes nothing; `--json` prints the report as JSON.
- `--no-generate` skips the `gato generate` run after a kind that changes the module registry.
- `feature` writes the module, locale files, extension points file, the `projectModules` entry and a page; `model` writes a Prisma model with `organizationId`; `query` and `command` write a guarded read and a `"use server"` command; `page` writes a route with its heading messages.
- `command` declares and emits an event after the write, with its schema in `events.ts`: `<feature>.created` when the model is the feature's own entity, `<feature>.<model>-created` otherwise (`updated`, `deleted` by `--kind`). `--event <feature>.<name>` overrides the name; `--kind custom` gets an event only with `--event`.
- `model --archivable` adds the columns `archivedAt` and `archivedById`, so queries skip archived records unless they ask for them; `--archive-reason` next to it adds `archiveReason`. `--kind delete` for such a model deletes archived records too.
- `command --kind archive` and `--kind restore` write the command, its event and, once, the definition `<model>-archive.ts` in the feature folder. `--reason required|optional` goes with `--kind archive` and needs the column `archiveReason`; without it a model with the column gets `optional`. When the definition exists, set the reason there.
- `mcp-tool` writes a read-only tool for AI apps in the feature's `mcp-tools.ts`, with a new guarded query, and lists it in the extension points file. A new list reads one page at a time (`limit`, `offset`). `--query <name>` uses a query you already have, with the parameters `()`, `(limit)`, `(limit, offset)` or `(id)`; such a tool returns only `id` until you add fields. The tools reach AI apps through the `mcp` module.
- `workflow` gives a model statuses with rules: draft, submitted, approved and rejected. It needs the module `workflows` (`gato add workflows`). It writes the definition, the command that changes the status, its event, two permissions, the registration in `workflows.ts` and the texts, and adds `status`, `statusSince` and an index to the model when they are missing. The `id` of the model must be a UUID. A model that already has a workflow is refused. The report lists the steps left for you, the migration first.
- Generators write no tests (the report lists the tests to write), except one that `workflow` writes: every status, transition, permission and kind of record has a text in every language. They never overwrite a file: an existing file, a Gato file, a generated file or a path outside the project is refused and nothing is written.
- It refuses inside the GatoJS repository itself.

After `add` and `remove` the database schema changes: create and commit a migration. `add` does not
touch `.env`; copy the module's new variables from the `gato:modules` region of `.env.example`.

`gato update <version|latest> [--source <source>] [--dry-run] [--no-install]` needs a clean git tree (except
with `--dry-run`, which only prints the plan). Conflicts leave markers and exit with code 1; details in
[gato/README.md](../README.md).

`latest` is the newest stable version among the `v<version>` tags of the source, never a release candidate. A project
that is already on it, or on a newer version, stays as it is and the exit code is 0. A project whose CLI is older than
0.55.0 runs `npx --yes gato-cli@latest update latest` once.

The end of the output, after `npm install`, has in this order:

- `Texts to translate:` the keys filled from English in the other languages of the project, and `old English` texts: exact
  copies of an English text that this update changes. `update` never changes an existing text, and reports an old copy only
  in the update that changes the English one. A translation spelled like the old English is reported too; leave it as it is;
- `Breaking changes since <version>:` what changed in the modules you had before the update, and what to do;
- `Release notes:` the address of the releases page;
- `Next steps:` for example a migration, new variables, translations and `npm run test:all`, which can take 20 minutes.

More than 10 `updated`, `added` or `removed` files become one line with their number, and more than 10 keys of one file
become the first 10 and a number. `--dry-run` lists everything, without the next steps.

`update` also keeps `gato-cli` in `package.json` in step with the CLI that runs it: a missing entry is added to
`devDependencies` as `"*"`, and a range that excludes the running version becomes `"^<that version>"`. An entry in
`dependencies` stays as it is. A `"*"` range never excludes a version, so `update` does not move it: run
`npm update gato-cli` to install a newer one. With `--no-install`, run `npm install` afterwards.

## Where `add`, `list` and `update` find GatoJS

In this order:

1. `--source <source>`;
2. the `GATO_SOURCE` environment variable (an empty value counts as unset);
3. `gatoRepo` from `.gato/state.json`, cloned at the tag `v<gatoVersion>` with `git clone --depth 1`.

`update` clones its source at two tags, `v<gatoVersion>` (the base of the merge) and `v<version>`, so its
source must be a git repository with both tags.

A source is a local path or a `https://`, `ssh://`, `file://` or `git@` URL. A local checkout must have
the same GatoJS version as the project (`gato/gato.json` vs `gatoVersion` in `.gato/state.json`).

## `npx gato` and `npm run gato`

Projects created from GatoJS also carry the same CLI as a committed bundle, `.gato/bin/gato.mjs`. Where there is
no `node_modules` (CI steps before the install, hooks, a fresh clone), run it as `node .gato/bin/gato.mjs <command>`;
the package script `npm run gato` does the same. Both CLIs are built from the same source in one build. Inside a GatoJS
checkout, the bundle's `create <dir>` uses that checkout without `--source`.

In the GatoJS repository `npx gato` works after `npm install` or `npm ci`: the package's `prepare` script runs
`link-workspace-bin.mjs`, which writes `dist/gato.mjs` as a shim to the committed bundle. npm 10 runs the `prepare` of a
workspace even with `--ignore-scripts`. Where only the `package.json` files are there, as in the `deps` stage of the
Dockerfiles, `prepare` does nothing and the bin is not linked.
After `npm run build`, `dist/` holds the real npm build until the next install.

## Node

`engines` asks for Node 22 or newer. The CLI is a single ESM file with its dependencies bundled, so
the package has no runtime dependencies.

## Versioning

`gato-cli` has its own semver, independent of the GatoJS version a project uses. `gato --version` prints
the CLI's version.

## Publishing

CI publishes from a tag a human pushes; there is no publish from a laptop.

1. On a branch: `npm version <patch|minor|major> --no-git-tag-version --workspace gato-cli`
   (with the pinned npm, `npx -y npm@11.21.1 …`), `npm run build --prefix packages/gato-cli` (the
   bundle `.gato/bin/gato.mjs` embeds the version), and the matching `gato-cli` pin in
   `packages/create-gato-app/package.json`. Merge to `main`.
2. Tag the merge commit `gato-cli@<version>` and push the tag. `.github/workflows/publish-packages.yml`
   verifies the package and runs `npm publish --provenance --access public` through npm trusted
   publishing (no token).
3. Approve the staged version on npmjs.com; the workflow's `confirm` job waits for it, or run the
   workflow by hand with the tag afterwards.

npm versions are immutable, and `npm unpublish` is limited to 72 hours and burns the version number.
`prepack` copies `LICENSE` and `NOTICE` from the repository root and runs the build, so the tarball
holds exactly `dist/gato.mjs`, `README.md`, `LICENSE`, `NOTICE` and `package.json`
(`.github/workflows/packages.yml` checks the list). Details and the one-time npm setup:
`gato/CLAUDE.md`.

## Licence

Apache-2.0.
