# create-gato-app

Create a new [GatoJS](https://gatojs.com) project with one command. GatoJS is an open-source Next.js starter kit (boilerplate) for business apps (internal tools, customer portals and replacements for old systems), built for development with AI coding agents such as Claude Code, Codex and Cursor. Source: [webamigos/gatojs](https://github.com/webamigos/gatojs).

```bash
npx create-gato-app@latest my-app
# or
npm create gato-app@latest my-app
```

Documentation: [docs.gatojs.com](https://docs.gatojs.com). Finished apps with demo data to look at first: [gatojs-examples](https://github.com/webamigos/gatojs-examples).

Without a directory (`npx create-gato-app@latest`) the wizard asks for one first (`Project directory`, default
`my-gato-app`) and checks the name and that the directory is missing, empty or a
[freshly cloned repository](#in-a-freshly-cloned-repository). `--yes` and a run without
a terminal still need the directory: they exit 1 with `Missing project directory.` and the usage.

You need Node.js in the range the chosen GatoJS version declares (`engines.node`; `^22.12.0 || ^24.0.0 || ^26.0.0`
today), `git`, and either Docker (PostgreSQL, mailpit and Redis in containers) or your own PostgreSQL.

Supported systems: macOS or Linux. On Windows, run it inside WSL2 (in a Linux directory such as `~/projects`); the wizard
stops at once on native Windows.

## What it does

The order follows the rule "refuse before anything is written":

1. **Checks the flags, the directory and the project name** (asked for when `<dir>` is missing, see above). The
   last segment of `<dir>` becomes the project
   name (lowercase letters, digits and hyphens, starting with a letter, 2-50 characters; a wrong name gets a
   suggestion such as `Try: my-app`), unless `--name` gives another one; the directory must be missing, empty or a
   [freshly cloned repository](#in-a-freshly-cloned-repository). `--title` and `--admin-email` are validated here.
2. **Picks the GatoJS version** (`--gato-version <x.y.z>`, or the latest release of `webamigos/gatojs` in one GitHub API
   call, `releases/latest`; without a release or with a release tag that is not `v<x.y.z>`, the highest `v<x.y.z>` tag) and
   **checks Node** against that version's `engines.node`, read from GitHub before the download. The refusal says
   whether Node is too old, an unsupported odd-numbered release line, or too new. `--yes` does not bypass it;
   `--skip-install` turns it into a warning. GatoJS versions without `engines.node` are checked against `>=22`.
3. **Downloads GatoJS** tag tarball into a temporary directory (no clone, no history), removed at the end, behind a
   `Downloading GatoJS v<version>` spinner.
4. **Checks Docker** with `docker info` before the questions, unless `--skip-docker`, `--skip-install` or
   `--database own`. Without Docker it warns
   `Docker not found (docker info failed): the database will not be started with Docker.`; the database question
   then defaults to `own`, the Docker setup question to "no", and `--yes` keeps the Docker database without starting it
   (`--setup` still tries, and the run exits 1 when Docker is not available).
5. **Asks the questions** (defaults with `--yes`): modules with their descriptions from that GatoJS version (none is
   fine: add them later in the project, after `npm install`, with `npx gato add <module...>`), locales,
   display name, first admin's email, file storage when `uploads` is chosen (`local`, or `s3` with endpoint and
   keys; the default endpoint `http://localhost:9000` is a local MinIO started with Docker), the database (`docker`:
   PostgreSQL, mailpit and Redis in containers, recommended; `own`: your own PostgreSQL without Docker, then its URL,
   default `postgresql://postgres:postgres@localhost:5432/<project name with _ for ->`), how the app sends mail
   (`smtp`, `resend`, `ses` or `console`; `console` is the default with an own database, and `smtp` there is always a
   real relay, never the local mailpit), the Redis URL when the database is your own and `jobs` is chosen (default
   `redis://localhost:6379`), and whether to set up the database now. A flag skips its question. The database
   question is skipped with `--skip-docker` or `--skip-install` (Docker then, as before) unless `--database` is given.
6. **Assembles the project** with the `gato-cli` version `create-gato-app` pins
   (`node <gato-cli>/dist/gato.mjs create … --yes --no-install --no-git`). The project gets
   `"gato-cli": "^<that version>"` in `devDependencies`.
7. **Writes `.env`**: every manifest variable with a `generate` field (`BETTER_AUTH_SECRET`, `API_KEY_PEPPER`, …)
   gets a random value; `COMPOSE_PROJECT_NAME=<slug>-<6 random characters>` is written once, so two projects in
   directories with the same name never share containers or volumes; the storage and mail answers are filled in.
   Mail: `smtp` with the default host `127.0.0.1` keeps the local mailpit `SMTP_URL` from `.env.example`; another
   SMTP host writes `MAIL_PROVIDER=smtp`, `SMTP_HOST`, `SMTP_PORT` (and `SMTP_USER`/`SMTP_PASS` when a user is
   given); `resend` writes `MAIL_PROVIDER=resend` and `RESEND_API_KEY`; `console` writes `MAIL_PROVIDER=console`
   (no mail is sent). Every answer except the local mailpit empties `SMTP_URL`, so only one SMTP source is set.
   An own database writes `DATABASE_URL` (and `REDIS_URL` when it was asked); with `--yes`, an own database and
   `jobs` the wizard warns that the worker needs Redis and leaves `REDIS_URL` at its default.
8. **Settles the ports, then starts Docker** (no start with `--skip-docker`, `--skip-install`, an own database, a
   Docker that is not running or "no" to setup). It checks the app port and every port `docker-compose.yml` publishes for
   the services it starts (plus the `s3` profile for a local MinIO), also when Docker starts later. With an own
   database only the app port counts. With the `jobs` module it also checks `JOBS_WORKER_PORT` (3100), in every case.
   - **Ports you choose:** set `DB_PORT`, `REDIS_PORT`, `MAILPIT_UI_PORT`, `MAILPIT_SMTP_PORT`, `JOBS_WORKER_PORT` or `PORT` in the shell, e.g.
     `DB_PORT=5470 PORT=3010 npx create-gato-app@latest my-app`. The wizard saves each one that differs from `.env`,
     together with every `.env` value on `localhost:<old port>` or `127.0.0.1:<old port>` (`DATABASE_URL`, `REDIS_URL`,
     `SMTP_URL`, `S3_ENDPOINT`, `APP_URL`), and prints `Saved in .env from your shell: PORT=3010, DB_PORT=5470.`.
     A value that is not a port (1-65535) is not saved; the wizard warns and tells you to unset it.
   - **Busy ports:** a busy port you did not choose moves to the next free one in the same way, with one line per moved
     port (`Port 5432 was taken: the database uses 5434 (saved in .env).`).
   - **Ports that cannot move** (a literal port, a busy port set in the shell, which Compose prefers over
     `.env`, or no free port in the next 100): when the wizard is to start Docker, this step stops with the variables to
     set in `.env` (and the URLs that use them). When Docker starts later, a Compose port is only a warning, and
     the other ports are still saved or moved. The app port is an error in both cases. A busy port you chose is never
     saved; your other chosen ports are. The worker's port never stops the wizard: when it cannot move, nothing is written
     and a warning says what to set.

   Then it runs `docker compose up -d --wait`. The project README says that `npm run test:integration` and
   `npm run test:e2e` read the moved ports from `.env`.

9. **`git init`, `npm install`, `prisma migrate dev --name init`, `admin:create`** (migrate runs after Docker, or
   straight away against an own database; a failed migrate there says
   `prisma migrate dev failed (is PostgreSQL running at DATABASE_URL in .env?)`; admin:create runs when an email was given; the
   generated password is printed once, so without a terminal the wizard skips `admin:create` with an info line,
   unless `ADMIN_PASSWORD` is set in the shell), then **the first commit**. The commit comes last so it holds the lockfile
   `npm install` rewrote and the first migration: the tree is clean when the wizard ends.
   In a subfolder of an existing repository there is no `git init` and no commit; see
   [Inside an existing repository](#inside-an-existing-repository). A freshly cloned repository gets the commit, but no
   `git init`.
10. **Prints the next steps**, listing only what it did not do, then the app address (`Open http://localhost:3000
   and sign in as you@example.com (the password is printed above)` when it created the admin with a generated
    password, `… with the ADMIN_PASSWORD you set.` when the password came from `ADMIN_PASSWORD`) and, when it started
    Docker with the local mailpit, `Emails: http://localhost:8025 (mailpit)`. With an own database that was not
    migrated the next steps say `Start your PostgreSQL (DATABASE_URL in .env), then:`; with `--skip-docker` and no own
    database they begin with `docker compose up -d --wait` (with a local MinIO also
    `&& docker compose --profile s3 up -d`) and name the way without it
    (`DATABASE_URL` of your own PostgreSQL, with `jobs` also `REDIS_URL`). A project with `jobs` also gets
    `The jobs worker, in a second terminal: npm run worker:dev`. Without a migrated database the last line says
    `Created <title> in <dir>. Finish the setup with the steps below.` instead of `Done: … is ready`.

Exit code 1 means a step the run wanted did not finish (a busy port that cannot move, Docker not running, a failed install or
migration); the project stays in place and the next steps say how to continue. Ctrl+C exits with 130. Before the
project is written (the directory question, the download) it prints `Stopped. Nothing was created.`. Later, when the run created the
directory and has not started Docker, it removes the directory and prints `Stopped. Removed the partly created <dir>.`;
otherwise (the directory existed before, Docker was started or the removal failed) it keeps the directory and prints
`Stopped. The partly created project is in <dir>; delete it before running create-gato-app again.`, plus a hint to run
`docker compose down -v` there when Docker was started. A freshly cloned repository
[keeps its `.git`](#in-a-freshly-cloned-repository) in every case. In an existing repository, Ctrl+C during the last step
(`gato subfolder`) keeps the directory and tells you to run `npx gato subfolder` there.

`--skip-install` writes the files and completes `package-lock.json` with `npm install --package-lock-only`, so `npm ci`
works at once. This needs the npm registry; when it fails, the wizard warns, asks you to run `npm install` and still
exits with 0. There is no `node_modules`, Docker, migration or first commit: the commit is left to you. `git init` still runs.

## In a freshly cloned repository

You can create a repository on GitHub, clone it and run the wizard in it (`npx create-gato-app@latest .`, or the folder's
name from outside):

- **What is accepted:** a folder with `.git` and nothing else, or also with `README.md`, `LICENSE` and `.gitignore`, all
  committed and unchanged. Any other, changed, ignored or missing file stops the wizard before it writes anything, and the
  message names the files.
- **What is replaced:** `README.md` and `.gitignore` become those of the project, and the wizard says so. The old versions
  stay in the git history. `LICENSE` stays.
- **Your repository stays:** no `git init`, the same remote and branch, nothing is pushed. The project is one new commit on
  the present branch (none with `--no-git` or `--skip-install`).
- **Ctrl+C** before Docker starts removes the files of the run and brings the replaced files back. After that the wizard
  keeps the project. It never deletes `.git`.

## Inside an existing repository

When the target is in a git repository and has no `.git` of its own (for example `frontend/` next to `backend/`), the project becomes a part of it:

- **No `git init` and no commit:** you review and commit the files in your repository.
- **The project name** comes from the repository's folder (`acme/frontend` gives `acme`; a linked worktree uses the main
  checkout); the wizard asks for it, and `--name` sets it. When that gives no valid name, the target's folder does.
- **Workflows:** at the end it runs `gato subfolder`, which copies the project's workflows to
  `.github/workflows/gato-*.yml` in the repository root, and shows as warnings the files it skipped. When it fails, the
  wizard warns and the next steps contain `npx gato subfolder`. GatoJS versions before 0.161.0 cannot do this: the wizard
  warns and skips it.
- **Git hooks:** `npm install` sets `core.hooksPath` of the repository to the project's hooks, so they run for every
  commit in the repository; the next steps say so and how to turn them off (`git config --unset core.hooksPath`). A
  repository that already sets `core.hooksPath` (also in your global git config) or has its own files in `.git/hooks`
  keeps its hooks (with a GatoJS version whose core is 0.113.2 or newer), and the wizard warns that the project's are
  not installed. Ctrl+C that removes the project also removes the `core.hooksPath` that this run set; a value from
  before `npm install` stays.
- **Ignored files:** when a rule of the repository (such as `lib/` in the root `.gitignore`) hides files of the project,
  the next steps give their number, an example and the rule. Change it before you commit.
- **npm workspaces:** when npm treats the target as a workspace of the repository (`"workspaces": ["apps/*"]`), the
  wizard stops with exit code 1 before it installs anything, because a GatoJS project needs its own
  `package-lock.json`. It removes the files it wrote; an empty folder that you made before stays. Add for example
  `"!apps/web"` to `workspaces` and run it again.
- **Agent sessions:** the next steps name the command that prints the hooks for sessions started in the repository root.

The project still gets its own repository when the enclosing one is your home folder or ignores the target.
`--no-git` skips the lookup: no `git init`, no commit and no workflows in the repository root.

Known limits:

- When git fails on the existing `.git` (for example a folder of another owner), the project gets its own repository.
- `--no-git` does not stop `npm install` from installing the git hooks.
- Two projects in one repository share the names of the root workflows, so the second one gets none; a warning
  `Skipped …` names each file.

## Flags

| Flag                                           | Meaning                                                                                                                                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--modules a,b`                                | GatoJS modules besides the core (`--modules none` or `--modules ""` = core only; list: https://docs.gatojs.com/modules/overview).                                                          |
| `--locales <codes>`                            | App languages, for example `en,pl,de` (default `en`).                                                                                                                                      |
| `--default-locale <code>`                      | The default language (default: the first of `--locales`).                                                                                                                                  |
| `--title <text>`                               | Display name (1-60 characters, no quotes, backslashes, `<`, `>`, `$`, backticks).                                                                                                          |
| `--name <slug>`                                | Project name when it differs from the folder (`package.json`, Docker, the database). The folder may then have any name.                                                                    |
| `--admin-email <email>`                        | First admin's email.                                                                                                                                                                       |
| `--storage local\|s3`                          | File storage when `uploads` is chosen.                                                                                                                                                     |
| `--s3-endpoint <url>`                          | S3 endpoint (default `http://localhost:9000`, local MinIO).                                                                                                                                |
| `--s3-access-key-id <id>`                      | S3 access key id (needed with `--yes` and a non-local endpoint).                                                                                                                           |
| `--s3-secret-access-key <key>`                 | S3 secret access key (same).                                                                                                                                                               |
| `--mail-provider <smtp\|resend\|ses\|console>` | How the app sends mail (default `smtp` with the local mailpit).                                                                                                                            |
| `--smtp-host <host>`                           | SMTP relay host (default `127.0.0.1`, local mailpit); needs `--mail-provider smtp`.                                                                                                        |
| `--smtp-port <port>`                           | SMTP relay port, 1-65535 (default 587).                                                                                                                                                    |
| `--smtp-user <user>`                           | SMTP user; none means no authentication.                                                                                                                                                   |
| `--smtp-pass <pass>`                           | SMTP password (needed with `--yes` and `--smtp-user`).                                                                                                                                     |
| `--resend-api-key <key>`                       | Resend API key (needed with `--yes` and `--mail-provider resend`).                                                                                                                         |
| `--ses-region <region>`                        | Amazon SES region (needed with `--yes` and `--mail-provider ses`).                                                                                                                         |
| `--database docker\|own`                       | PostgreSQL, mailpit and Redis in Docker (default), or your own PostgreSQL without Docker (mail defaults to `console`; `--mail-provider smtp` then needs `--smtp-host` with `--yes`).       |
| `--database-url <url>`                         | Your PostgreSQL URL (`postgres://` or `postgresql://` with a host and a database name); implies `--database own`. Default: `postgresql://postgres:postgres@localhost:5432/<project_name>`. |
| `--yes`                                        | Ask nothing; defaults for everything not given (setup included).                                                                                                                           |
| `--setup`                                      | Set up the database without asking (with `--database own`: migrate and create the admin, no Docker).                                                                                       |
| `--skip-docker`                                | You start Docker later: no migration or admin now (unless `--database own`).                                                                                                               |
| `--skip-install`, `--no-install`               | Write the files and a complete `package-lock.json`, install nothing; an unsupported Node only warns.                                                                                       |
| `--no-git`                                     | No `git init` and no first commit.                                                                                                                                                         |
| `--gato-version <x.y.z>`                       | GatoJS version (tag `v<x.y.z>`, 0.60.0 or newer). Default: the latest release, else the highest tag.                                                                                       |
| `--source <path>`                              | Use a local GatoJS checkout instead of downloading one (development, CI).                                                                                                                  |
| `--cli-source <tgz>`                           | The project's `gato-cli` from a packed tarball (`file:`), for CI.                                                                                                                          |
| `--help`, `-h`                                 | Print usage.                                                                                                                                                                               |
| `--version`, `-v`                              | Print the `create-gato-app` version.                                                                                                                                                       |

Examples:

```bash
npx create-gato-app@latest my-app
npx create-gato-app@latest my-app --yes --modules uploads,api-keys --admin-email you@example.com
npx create-gato-app@latest my-app --yes --modules uploads --storage s3 \
  --s3-endpoint https://s3.example.com --s3-access-key-id AKIA… --s3-secret-access-key …
npx create-gato-app@latest my-app --yes --mail-provider smtp --smtp-host smtp.example.com \
  --smtp-user app --smtp-pass …
npx create-gato-app@latest my-app --yes --database own \
  --database-url postgresql://postgres:postgres@localhost:5432/my_app
npx create-gato-app@latest frontend --name acme-portal
npx create-gato-app@latest my-app --source ../gatojs --yes --skip-install --no-git
```

## GitHub token

`webamigos/gatojs` is public, so `create-gato-app` works without a token. Anonymous requests to the GitHub API are
rate limited (60 per hour); a token raises the limit. A run makes three API calls before the download (the latest
release, then `package.json` and `gato/gato.json` of that version), more only when it falls back to the tag list. `create-gato-app` sends a token from, in order:

1. `GITHUB_TOKEN`,
2. `GH_TOKEN`,
3. `gh auth token`, when the [GitHub CLI](https://cli.github.com) is installed and logged in.

```bash
GITHUB_TOKEN=$(gh auth token) npx create-gato-app@latest my-app
```

The token is only sent to `api.github.com`; it is never printed. When GitHub rejects the token (401),
`create-gato-app` says so and retries once without it. On a 403 or 429 (rate limit or missing access) without a
token, set `GITHUB_TOKEN` (or `GH_TOKEN`) or log in with `gh auth login`; with a token, check that it can read
`webamigos/gatojs`. Either way you can wait for the limit to reset, or pass `--source <path>` to use a local GatoJS
checkout. `--gato-version` does not help here: it still calls the GitHub API.

## Deprecated flags

`--kit` and `--kit-version` still work as aliases of `--source` and `--gato-version`, print a deprecation line on
stderr, and will be removed in a later version. GatoJS versions before 0.60.0 need `create-gato-app@0.3.19`:
`npx create-gato-app@0.3.19 <dir> --kit-version <version>`.

## Not yet

Native Windows (PowerShell or cmd) is not supported yet: the wizard refuses it with a pointer to WSL2.

The default GatoJS version comes from the latest release (or the highest tag); choosing it from GitHub Releases filtered
by `gatoFormat` (spec `docs/specs/2026-11-21-gato-cli-design.md` §5) comes later.

## Development

```bash
npm ci                                              # in the repository root; this package is a workspace
npm run verify --prefix packages/create-gato-app    # lint, typecheck, unit tests, build
SMOKE_INSTALL=1 bash packages/create-gato-app/scripts/smoke-pack.sh "$PWD"
```

The smoke script packs `gato-cli` and `create-gato-app`, installs both tarballs into an empty prefix, creates projects
from this checkout (with and without `--cli-source <gato-cli tarball>`), and checks versions, the `gato-cli` tarball's
file list, the exact pin, generated secrets, `COMPOSE_PROJECT_NAME`, the storage answers and the mail answer in
`.env`, and that ports set in the shell are saved in `.env` with their URLs. It also checks that `npm ci` accepts the lockfile of a `--skip-install` project (`npm ci --dry-run`), and that a project created inside an existing repository gets its
workflows in the repository root, without its own `.git` or a new commit, that files hidden by the root `.gitignore` are
named, that a second project gets the `Skipped` warning, and that a home folder does not count as a repository. With `SMOKE_INSTALL=1` it also creates a project with `--mail-provider console` and checks its `.env` with
`checkEnv` from `@gatojs/env` inside the project.
`SMOKE_INSTALL=1` also lets the wizard install a project with `--skip-docker` (one commit, clean tree, next steps that start Docker), checks that the
projects' `gato` is the packed one, and runs the wizard against a busy `DB_PORT` set in the shell environment. CI runs the same script in `.github/workflows/packages.yml`.

## Publishing

`create-gato-app` depends on `gato-cli` at an exact version, which must equal `packages/gato-cli/package.json`
(a unit test and CI check it). When both change, publish `gato-cli` first and wait until its staged version is
approved and live; `publish-packages.yml` refuses to publish `create-gato-app` before that. The runbook is in
`gato/CLAUDE.md` of the GatoJS repository.

## License

Apache-2.0
