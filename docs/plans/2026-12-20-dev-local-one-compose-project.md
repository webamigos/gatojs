# dev:local and predev share the project's Compose project (DEV-1083)

Status: in progress (branch `fix/dev-1083-dev-local-compose`, one PR to main). Task mode: strict.

**Why (audit 2026-12-19).** A project created by the wizard runs its containers under `COMPOSE_PROJECT_NAME` from `.env`
(ports 5432/1025/8025 unless the wizard moved them). `npm run dev:local` always uses the Compose project `<slug>-local` with
its own free ports, so next to the wizard's containers it started a second, empty database without the admin, or failed
on a port, and then said "Docker is not running or Compose failed". Both projects bind-mount `./volumes/postgres`, so two
Postgres servers could open the same data directory. The `predev` hint pointed to `dev:local` in exactly that situation.

**Decision: one Compose project per checkout.** `COMPOSE_PROJECT_NAME` in `.env` names it. `dev:local` uses it when it is
set and writes `COMPOSE_PROJECT_NAME=<slug>-local` to `.env` when it is not, so plain `docker compose` and `dev:local` always
address the same containers and only one Postgres mounts `./volumes/postgres`.

**Versions:** core patch (next free at merge). create-gato-app unchanged.

## T1. dev:local reuses the project's Compose project and ports

`scripts/lib/dev-local/`:

- `compose-project.ts`: `composeProjectName(slug, env)` → `env.COMPOSE_PROJECT_NAME` when it is a non-empty string, else
  `<slug>-local` (unchanged fallback).
- `run.ts` (`up`, `down`, `reset`): the project name comes from `.env` merged with the shell env (shell wins).
  - **Reusing** (`COMPOSE_PROJECT_NAME` was set): ports are the `.env`/shell values, else Compose's defaults
    (`DB_PORT` 5432, `MAILPIT_UI_PORT` 8025, `MAILPIT_SMTP_PORT` 1025, `REDIS_PORT` 6379, `MINIO_PORT` 9000,
    `MINIO_CONSOLE_PORT` 9001); nothing is probed and `.env` port lines are not rewritten, because the running
    containers of that project already hold them.
  - **Not set:** today's behaviour (free ports from 5470/8045/1045/6390/9020/9021 written to `.env`), plus
    `COMPOSE_PROJECT_NAME=<slug>-local` written to `.env`.
- Failure messages, replacing the single `Docker is not running or Compose failed …`:
  - a new dep `dockerRunning(): Promise<boolean>` (`docker info` exits 0) runs before Compose; false →
    `Docker is not running: start Docker and run the command again.` and exit 1 without calling Compose;
  - Compose exits non-zero → `docker compose up failed (see its output above). If a port is busy, change DB_PORT,
    MAILPIT_UI_PORT, MAILPIT_SMTP_PORT or REDIS_PORT in .env.` and exit 1.

### Behaviors (T1)

1. `composeProjectName("acme", {})` → `acme-local`; `{ COMPOSE_PROJECT_NAME: "acme-x1y2z3" }` → `acme-x1y2z3`;
   `{ COMPOSE_PROJECT_NAME: "" }` → `acme-local`.
2. `.env` with `COMPOSE_PROJECT_NAME=acme-x1y2z3` and no port lines: `up` calls Compose with
   `["-p", "acme-x1y2z3", "up", "-d", "--wait", "db", "mail"]` and env `{ DB_PORT: "5432", MAILPIT_UI_PORT: "8025", MAILPIT_SMTP_PORT: "1025" }`;
   `isFree` is never called; `.env` is unchanged byte for byte.
3. Same with `DB_PORT=5433` in `.env` → `DB_PORT: "5433"` passed; `.env` unchanged.
4. `.env` without `COMPOSE_PROJECT_NAME`: Compose gets `-p acme-local`, ports picked from 5470 as today, and `.env` afterwards
   contains `COMPOSE_PROJECT_NAME=acme-local` exactly once (a second run does not add another).
5. `down` and `reset` use the same name (`-p acme-x1y2z3` when set).
6. `dockerRunning` false → error `Docker is not running: start Docker and run the command again.`, exit 1, Compose not called.
7. Compose exits 1 → the `docker compose up failed …` literal, exit 1, schema and children not started.
8. A shell `COMPOSE_PROJECT_NAME=other` wins over `.env`.

### Mutations to kill

The `.env` name ignored; the fallback dropped; ports probed or `.env` rewritten while reusing; the Compose defaults wrong;
`COMPOSE_PROJECT_NAME` not written or written twice; the Docker check skipped or Compose called after it failed; one
message for both failures.

## T2. The predev hint says how to start this project's database

`scripts/dev-database-hint.ts` `devDatabaseHint(target, reachable, composeProject)`: unreachable with a
`COMPOSE_PROJECT_NAME` (from `.env`/env) → `No database at localhost:5432 (DATABASE_URL in .env). Start it with: docker compose up -d db`;
without one → today's message (own PostgreSQL or `npm run dev:local`).

### Behaviors (T2)

1. Unreachable `localhost:5432`, project `acme-x1y2z3` → the literal above; without a project → today's literal; reachable → `null`.
2. `main` reads `COMPOSE_PROJECT_NAME` from the env it gets (shell over `.env`).

### Mutations to kill

The project ignored; the Docker hint shown without a project.

## Gates

`npm run verify`; `npm run test:mutation:task -- scripts/lib/dev-local/compose-project.ts,scripts/lib/dev-local/run.ts,scripts/dev-database-hint.ts,scripts/dev-local.ts`;
manual (ports moved off 5432–5434, 6379, 1025, 8025 in that `.env`): a wizard-style `.env` with `COMPOSE_PROJECT_NAME` and containers up, then `npm run dev:local` reuses them (same
database, no port error), then `npm run dev:local -- down`.
