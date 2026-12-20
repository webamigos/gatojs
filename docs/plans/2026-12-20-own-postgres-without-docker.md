# create-gato-app: "my own PostgreSQL" without Docker (DEV-1080)

Status: in progress (branch `feat/dev-1080-own-postgres`, one PR to main). Task mode: strict.

**Why (owner question and audit, 2026-12-19).** Users without Docker can run GatoJS on their own PostgreSQL (checked: with
`DATABASE_URL` changed and `MAIL_PROVIDER=console`, `prisma migrate dev`, `admin:create`, `npm run dev` and sign-in work).
Today that path is the hidden `--skip-docker` flag, the run never migrates, the default `SMTP_URL` points to a mailpit that
is not running (invitations and password resets fail silently), and the `predev` hint only says `npm run dev:local`.

**Versions:** create-gato-app 0.6.7; core patch 0.76.5 (T2 changes `scripts/dev-database-hint.ts`; #554 takes 0.76.4).

## T1. The wizard asks Docker or own PostgreSQL

`packages/create-gato-app/src/`:

- `args.ts`: `--database docker|own` and `--database-url <url>` (`CreateCliArgs.database: "docker" | "own" | null`,
  `databaseUrl: string | null`). `--database-url` implies `own`; with `--database docker` it is an error
  `--database-url needs --database own`. Another value: `--database: use docker or own`. A bad URL:
  `--database-url: expected a postgresql:// URL with a host and a database name`. `--setup` with `--database own` is valid
  also with `--skip-docker` (still needs install). `--skip-docker` alone keeps today's meaning.
- `validate.ts`: `databaseUrlError(value: string): string | null` — `null` for a URL whose protocol is `postgres:` or
  `postgresql:`, with a host and a non-empty database path; else `expected a postgresql:// URL with a host and a database name`.
  The URL goes unquoted into `.env`, so a URL containing whitespace, `"`, `'`, `\`, `#`, `$` or a backtick is refused with
  `percent-encode special characters in the URL (for example $ as %24, # as %23)` (checked before the shape).
- `questions.ts`: `Answers.database: { kind: "docker" } | { kind: "own"; url: string }`, asked before the mail question:
  - `askDatabase`: from the flags; else with `--skip-docker` or without install → `{ kind: "docker" }` (nothing starts, as
    today); else not asking (`--yes`) → docker; else a select `Database` with options `docker` ("PostgreSQL, mailpit and
    Redis in containers (recommended)") and `own` ("my own PostgreSQL, no Docker"), initial `docker`; for `own` a text
    `PostgreSQL URL` with default `postgresql://postgres:postgres@localhost:5432/<slug with - replaced by _>`, validated by
    `databaseUrlError`.
  - Mail with an own database: without a provider flag and not asking → `console`; asking → the select's initial value
    is `console`. `smtp` with an own database never means the local mailpit: `127.0.0.1` is a real relay
    (`localMailpit: false`, then port/user are asked); not asking and no `--smtp-host` → error
    `--mail-provider smtp with --database own needs --smtp-host`.
  - Redis with an own database and the `jobs` module: asking → a text `Redis URL (the jobs worker needs Redis)` with default
    `redis://localhost:6379`, valid when it starts with `redis://` or `rediss://`; `Answers.redisUrl: string | null`
    (null otherwise).
  - `askSetup` with an own database (and install): `--setup` or not asking → `true`; asking → confirm
    `Run migrations and create the admin now?` (initial `true`).
- `env-file.ts`: `wizardEnvValues` gets `database` and `redisUrl`: own → `DATABASE_URL=<url>`; `redisUrl` → `REDIS_URL=<url>`.
  Docker writes neither.
- `wizard.ts`: own database → Docker is never started (only the app port is probed, as with `--skip-docker`); with
  setup and install it runs `prisma migrate dev` and `admin:create` like Docker; a failed migrate reports
  `prisma migrate dev failed (is PostgreSQL running at DATABASE_URL in .env?):\n<tail>` and the run ends with the
  "some steps did not finish" message, never "Done". Own database, `jobs` and no Redis answer (not asking) →
  `ui.warn("The jobs worker needs Redis: set REDIS_URL in .env (now redis://localhost:6379).")`.
- `next-steps.ts`: `Outcome.ownDatabase` becomes `"none" | "configured" | "unconfigured"` — `configured` for an own
  database, `unconfigured` for `--skip-docker` without one, else `none`. When not migrated: `configured` → step
  `Start your PostgreSQL (DATABASE_URL in .env), then:`; `unconfigured` → today's `Point DATABASE_URL in .env to your PostgreSQL, then:`.

### Behaviors (T1)

1. `parseArgs(["app", "--database", "own", "--database-url", "postgresql://u:p@db.example.com:5433/app"])` → `database: "own"`,
   `databaseUrl` that URL; `["app", "--database-url", "postgresql://localhost/app"]` → `database: "own"`;
   `["app", "--database", "docker", "--database-url", "postgresql://localhost/app"]` → throws `--database-url needs --database own`;
   `["app", "--database", "mysql"]` → throws `--database: use docker or own`; `--database-url http://x/app` → throws the URL message;
   `["app", "--database", "own", "--skip-docker", "--setup"]` → no error.
2. `databaseUrlError`: `postgresql://localhost:5432/app` → null; `postgres://u@h/app` → null;
   `postgresql://localhost:5432/` → message; `postgresql:///app` → message; `mysql://h/app` → message; `nonsense` → message;
   `postgresql://u:pa$s@h/app`, `postgresql://h/app#x`, `postgresql://h/app name` (and each of the other refused characters)
   → the percent-encode message; `postgresql://u:pa%24s@h/app` → null. Prompt answers are trimmed (`" <url> "` is valid and
   stored without the spaces; `"   "` takes the default); the same for the Redis prompt.
3. Fake prompter, slug `my-app`, database `own`, URL left empty → `Answers.database` is
   `{ kind: "own", url: "postgresql://postgres:postgres@localhost:5432/my_app" }`; the mail select's `initialValue` is `console`.
4. `--yes --database own` → mail `{ provider: "console" }`, `setup: true`; `--yes` alone → `{ kind: "docker" }` and mail smtp mailpit (today).
5. Own database, mail `smtp`, host answered `127.0.0.1` → `localMailpit: false`, port asked; `--yes --database own --mail-provider smtp` →
   throws `--mail-provider smtp with --database own needs --smtp-host`.
6. Own database with `jobs` chosen, Redis answer empty → `redisUrl: "redis://localhost:6379"`; answer `ftp://x` → invalid;
   without `jobs` → `redisUrl: null` and no Redis question; Docker with `jobs` → no Redis question.
7. `wizardEnvValues` with own `postgresql://u:p@h:5433/app` and redis `redis://r:6380` → contains `DATABASE_URL` and `REDIS_URL` with those values;
   docker → no `DATABASE_URL` key.
8. Wizard run, own database, setup, install ok, migrate ok: no `docker` spawn at all; `npx prisma migrate dev --name init` and
   `admin:create` spawned; `.env` has `DATABASE_URL=<url>` and `MAIL_PROVIDER=console`; outro starts with `Done:`; next steps
   have no `docker compose` line and no `Emails:` line.
9. Same with migrate exit 1: error starts with `prisma migrate dev failed (is PostgreSQL running at DATABASE_URL in .env?):`;
   no `admin:create`; exit code 1; outro `The project is in …, but some steps did not finish (see above).`; next steps contain
   `Start your PostgreSQL (DATABASE_URL in .env), then:` and `npx prisma migrate dev --name init`.
10. Own database, `--yes`, `jobs` module → the warn line literal above.
11. `nextSteps` with `ownDatabase: "unconfigured"` → today's `Point DATABASE_URL …` line; `"none"` → `docker compose up -d`.

### Mutations to kill

Docker started for an own database; migrate skipped for an own database; `Done` after a failed migrate; mail default not
`console` with an own database; `127.0.0.1` treated as mailpit with an own database; `DATABASE_URL` not written or written
for Docker; Redis asked without `jobs`; URL validation accepting a missing host or database; `--database-url` with docker accepted.

## T2. The `predev` hint says what to do

`scripts/dev-database-hint.ts` `devDatabaseHint`: the message becomes
`No database at localhost:5432 (DATABASE_URL in .env). Start your PostgreSQL, or run the whole stack in Docker with: npm run dev:local`.

### Behaviors (T2)

1. `devDatabaseHint({ host: "localhost", port: 5432 }, false)` → the literal above; reachable → `null`; `null` target → `null`.

## T3. Docs

- Root `README.md` (the project README): a "Without Docker" section — `DATABASE_URL` to your PostgreSQL,
  `MAIL_PROVIDER=console` or a real SMTP, `REDIS_URL` only with `jobs`; `npx prisma migrate dev`, `admin:create`, `npm run dev`.
- `packages/create-gato-app/README.md`: the Database step and the two flags.
- gatojs-docs `installation`: the same section (separate PR in gatojs-docs).

## Gates

`npm run verify`; `npm test --workspace=create-gato-app`; `npm run test:mutation:task` (create-gato-app from its package) on
`args.ts`, `validate.ts`, `questions.ts`, `env-file.ts`, `wizard.ts`, `next-steps.ts` and on `scripts/dev-database-hint.ts`;
a manual run of the built wizard with `--database own` against a throwaway PostgreSQL container on a free port (never 5432–5434).
