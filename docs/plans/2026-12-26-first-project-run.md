# A smoother first run of a project: plan

Source request: the owner, 2026-12-26. Building the five projects of [gatojs-examples](https://github.com/webamigos/gatojs-examples) showed problems that everybody meets in a first project. Check each one in the code and plan the fixes that are worth it. No spec. Base: `main` at `d49212e2` (GatoJS 0.144.1). Task mode: strict (`npm run task:mode`).

Integration branch: none. Status: accepted by the owner on 2026-12-26.

## Goal

- A person who creates a first project starts it with one command, and every message says what to do next.
- A person who maintains several projects runs two of them at once, and sets the defaults of a project once for everybody who clones it.

We prefer a better message or a better default. The plan adds no new setting and no new command.

## Verified current state

The numbers are used in the rest of the plan. Number 18 was found while checking the others. Three problems from the same list have their own work and are not here: the release order, `npm ci` after `--skip-install`, and `dev:local -- --reset`.

| #   | Problem                                                    | Verdict                              | Evidence                                                                                                                                                                                                                                                                                                                                            |
| --- | ---------------------------------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 4   | `dev:local` does not look for a free app or worker port    | Confirmed                            | `scripts/lib/dev-local/run.ts:145` takes the port without asking `isFree`; nothing there reads `JOBS_WORKER_PORT` (3100, `src/features/jobs/env.ts:92`). The wizard moves a busy app port only while it creates the project (`packages/create-gato-app/src/wizard.ts:231`, `:495`)                                                                  |
| 5   | No supported way to set defaults such as `MULTI_ORG`       | Confirmed                            | `.env.example` has a content hash, so `gato doctor --files` reports a change (`packages/gato-cli/src/doctor/files.ts:46`). The only way is `gato eject`. The wizard has no flag (`packages/create-gato-app/src/args.ts:26`)                                                                                                                         |
| 6   | Shipped tests fail on valid settings                       | Confirmed                            | `src/__tests__/env-example.test.ts:18` and `:24` expect `false`. `src/__tests__/instrumentation.test.ts:506` expects exactly one warning, but reads the project's `auth` settings: `emailVerification: "required"` adds a second one (`src/shared/lib/auth/auth-startup-checks.ts:59`). The `env-example-*.test.ts` files also pin values           |
| 7   | The `dotenv-quiet` test fails before the files are in git  | Confirmed                            | `src/__tests__/architecture/dotenv-quiet.test.ts:105` runs `git ls-files`, which lists only added files. The wizard makes no first commit with `--skip-install` or `--no-git` (`wizard.ts:531`)                                                                                                                                                     |
| 8   | No convention for demo data                                | Partly true                          | `defineSetup({ seed })` exists (`src/shared/lib/modules/setup.ts:15`) and is in the guide "Organization setup". It runs only when `admin:create` creates the organization (`scripts/lib/admin-create.ts:265`). There is nothing for demo people or a second organization. `server-only` does throw in a script without `--conditions=react-server`  |
| 9   | A script without `.env` gives no hint                      | Confirmed                            | `parseEnv` lists only the variables (`packages/env/src/check-env.ts:140`). `npm run dev` is silent too: `scripts/dev-database-hint.ts:73` returns when `DATABASE_URL` is unset                                                                                                                                                                      |
| 10  | A service URL reaches only child processes; no app secrets | True, by design                      | `scripts/lib/dev-local/dev-processes-plan.ts:36`. The README and the page "Installation" say it: keep the URL in `.env`, and give the service its own secret                                                                                                                                                                                        |
| 11  | `.transform()` in a command input fails at runtime         | True, by design; worse than reported | `src/shared/lib/commands/run-command.ts:242` parses a second time, also without hooks (ADR-62 and the guide "Command hooks" say so). But the message blames "before hooks" when there are none. And a transform that keeps the type runs twice **in silence**: `z.coerce.number().transform((n) => n * 100)` turns `"5"` into `50000`               |
| 12  | `gato new command` does not mention the event              | True for one kind                    | `create`, `update` and `delete` write the event (`packages/gato-cli/src/scaffold/names.ts:133`). `--kind custom` without `--event` writes none and says nothing (`scaffold/kinds/command.ts:320`); this is also the kind that the command recommends for a model with required columns (`:101`)                                                     |
| 13  | Other languages start in English without a warning         | Confirmed                            | 860 texts with the modules of the `saas` example, 515 in the core alone. `gato create` drops the report of `fillLocale` (`packages/gato-cli/src/commands/create.ts:284`), and the wizard never mentions it                                                                                                                                          |
| 14  | `uploads` has no visible page                              | True, by design                      | `src/features/uploads/module.ts:6` (`nav: []`). The docs say "No page or menu". Only the description in the wizard does not (`gato/modules/uploads.json:4`)                                                                                                                                                                                         |
| 15  | The README of a project says it has no migrations          | Confirmed                            | `README.md:47`. The README is a seed file, so nothing corrects it after the first migration                                                                                                                                                                                                                                                         |
| 16  | The first run is noisy                                     | Confirmed, 3 sources                 | Vite prints the same 4-line warning about `configLoader` once per Vitest project (four times in one run here). Prisma prints an update box unless `PRISMA_HIDE_UPDATE_MESSAGE` is set (`node_modules/prisma/build/cli.js`). Husky prints a line only when the project is not the root of a git repository                                           |
| 17  | `dev:local` prints the wrong app address                   | Confirmed                            | `scripts/lib/dev-local/run.ts:142` reads `APP_URL` from the file only, `:145` reads `PORT` from the shell too. The app also gets the old `APP_URL`, so sign-in fails, not only the printed line                                                                                                                                                     |
| 18  | `dev:local` prepares a loss of local data                  | Confirmed, reproduced                | In a project without migrations `dev:local` runs `prisma db push` (`scripts/lib/dev-local/schema.ts:4`, called at `run.ts:134`). The first own `prisma migrate dev --name init` then stops with `We need to reset the "public" schema … All data will be lost.` (PostgreSQL 16, Prisma 7.10.1). A person who follows this text loses the local data |

## What to do and when

| When       | What                                                                             | Why                                                                                                   |
| ---------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Before 1.0 | 18: `dev:local` creates the first migration of a project (T1)                    | The only problem here that ends in lost data, and it hits the recommended command                     |
| Before 1.0 | 4, 17: `dev:local` finds free app and worker ports (T2)                          | Everybody with two projects meets it, and the printed address is wrong                                |
| Before 1.0 | 5, 6: the project owns `.env.example` (T3)                                       | A project with many customers needs an eject and a changed test on day one                            |
| Before 1.0 | 12, 13: two messages in the CLI and the wizard (T3)                              | One line each; they share the CLI release with 5                                                      |
| Before 1.0 | 6, 7, 9, 14, 15, 16: messages, texts and tests (T4)                              | Small, and all of them are in the first hour                                                          |
| Before 1.0 | 11: a clear error for a transform that cannot run twice (T5)                     | Wrong data in silence. It can break a project's command, so it belongs before 1.0                     |
| Before 1.0 | 8, 10: documentation (T6)                                                        | The mechanism exists; the pages do not answer the question                                            |
| After 1.0  | 5: the wizard asks "one organization or many?" and "who can sign up?"            | Useful, but two edited lines do the same after T3                                                     |
| After 1.0  | 8: a shipped `npm run seed:demo`                                                 | Wait until projects outside our examples ask for it                                                   |
| After 1.0  | 10: a list of variables that `dev:local` passes from the app to a service        | A new setting. A service with its own env file works today                                            |
| After 1.0  | 16: `vitest.config.mts` instead of hiding the Vite warning                       | Many files name `vitest.config.ts`. Do it with the Vite version that changes the default              |
| Not at all | 4: moving the database port of a project that already has `COMPOSE_PROJECT_NAME` | Its own running container looks like "busy". T2 makes the error message complete instead              |
| Not at all | 10: giving the whole `.env` of the app to a service                              | The service would get the database password and every other secret                                    |
| Not at all | 14: a page for `uploads`                                                         | The module is a building block for features                                                           |
| Not at all | 16: hiding the Husky line and the Prisma box during `npm install`                | One harmless line in a rare layout; a variable in `postinstall` does not work the same in every shell |

## Decisions with options

### Item 5: defaults for everybody who clones the project

| Option                                                                                                               | For                                                                                                                                                                | Against                                                                                                             |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| **A. `.env.example` and `.env.selfhost.example` become `managed` files, as `package.json` is (recommended)**         | No new concept: one line in `gato/gato.json`. A project edits the file, `gato update` merges new variables into it, and the generated region still works. No eject | The shipped tests may no longer pin values in projects. A conflict is possible when both sides change the same line |
| B. Keys in `src/gato.config.ts`, such as `organizations.multiple` and `auth.publicSignup`; a variable overrides them | Committed and typed, next to the other project settings                                                                                                            | Two sources for one answer. The sign-up gate, the start-up checks and the build check would all have to read both   |
| C. Wizard flags and questions only                                                                                   | Visible at the best moment                                                                                                                                         | Without A they reach only `.env`, which is not in git, so a second person does not get them                         |

`seed` instead of `managed` was rejected: `gato update` never touches a seed file, so new variables would not arrive. C is a good later step on top of A.

These defaults are for local work. In production the platform sets the variables, as today.

### Item 8: demo data

| Option                                                                                                                                    | For                                                                | Against                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| **A. A documented recipe (recommended)**: `scripts/seed-demo.ts`, run with `tsx --conditions=react-server`, based on the example projects | No code to support. The recipe is proven in five projects          | A person copies about 90 lines                                                                                       |
| B. Ship `scripts/seed-demo.ts` with a check that the database is on `localhost`                                                           | The safety check comes for free, one command name in every project | One more file that everybody gets and few use. Fixed demo passwords in every project are a risk we would have to own |
| C. Run the `seed` hook on demand: `npm run setup:organizations -- --seed`                                                                 | Small, and uses an existing hook                                   | No people and no second organization, which is most of what a demo needs. The script also runs in production         |

### Item 18: the schema in a project without migrations

Who decides between `push` and migrations today:

| Place                                                                                                   | Rule                                                                    | Change                                                                |
| ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `scripts/lib/dev-local/schema.ts`                                                                       | A folder in `prisma/migrations` -> `migrate deploy`, else `db push`     | **T1**                                                                |
| `e2e/global-setup.ts:32`                                                                                | The same question, but it resets a database whose name ends with `_e2e` | None                                                                  |
| `src/test/integration/global-setup.ts`                                                                  | Always `db push`, on a `_test` database                                 | None                                                                  |
| The wizard (`packages/create-gato-app/src/wizard.ts:303`), its "Next steps", `gato create`, `README.md` | `prisma migrate dev --name init`                                        | None: already right                                                   |
| `.agents/skills/gato-ui-screenshots/SKILL.md:23`                                                        | The same rule as `e2e`                                                  | T1 adds: in a project create the first migration instead of `db push` |
| Docs: "Database and migrations" (its table advises a reset), "Contributing"                             | Text only                                                               | T6                                                                    |

The GatoJS repository ships no migrations by design ([ADR-13](../adrs/13-the-kit-commits-no-migrations-and-the-project-does.md)): `prisma/migrations/.gitignore` ignores them. It must keep `db push`. `dev:local` does not tell the repository from a project today. Other scripts look for `gato/gato.json`, which projects never get (`scripts/run-tests.ts:120`, `scripts/lib/read-task-mode.ts:8`); T1 uses the same test.

| Option                                                                                                                                                            | For                                                                                           | Against                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. Empty database: create the first migration with `migrate dev --name init`. Database with tables: keep `db push` and print how to baseline it (recommended)** | The same result as the wizard. Nobody's data is touched. New projects never reach the problem | `dev:local` writes a folder that the person has to commit, and the log must say so                                                                                  |
| B. Keep `db push` for everybody and print the baseline steps                                                                                                      | Smallest change                                                                               | Every new project still starts on the wrong path and has to repair it by hand                                                                                       |
| C. As A, but also baseline a database with tables without asking                                                                                                  | Nothing to do by hand                                                                         | Writes to the migration history of an existing database unasked. After a schema change that was not pushed yet, the recorded migration would not match the database |
| D. Only a warning in the docs                                                                                                                                     | No code                                                                                       | The person meets the Prisma message first, and it says "reset"                                                                                                      |

Checked in a temporary PostgreSQL 16 with the GatoJS schema:

- `prisma migrate diff --from-empty --to-config-datasource --exit-code` changes nothing and exits 0 for an empty database, 2 for one with tables, 1 when the database does not answer. For a database that does not exist it exits 1 with `Error: P1003` on stderr; `prisma migrate dev --name init` creates that database, also without a terminal (Prisma 7.10.1).
- After `db push`, a row in `organizations`, `migrate diff … -o prisma/migrations/0_init/migration.sql` and `migrate resolve --applied 0_init`, the next `migrate dev --name add-extra` works, and the row is still there. `migrate deploy` builds a new database from the same two migrations.
- `migrate deploy` on a pushed database fails with `P3005`. This is what a second person gets who used `db push` before the first one committed migrations.

## Questions for the owner

Answered on 2026-12-26: every recommendation below is accepted.

1. **Item 5:** may `.env.example` and `.env.selfhost.example` belong to the project, merged by `gato update` (option A)? Recommended: **yes**. T3 depends on it.
2. **Item 5:** should the wizard ask about organizations and sign-up already before 1.0? Recommended: **no**, after 1.0.
3. **Item 8:** is a documented recipe enough for demo data before 1.0 (option A)? Recommended: **yes**.
4. **Item 11:** may a command fail when its input schema gives another value the second time, also when it "worked" so far? Recommended: **yes**, with a release note. T5 depends on it. Refined on 2026-12-26: it fails in development and tests, and in production only when the command has enabled hooks (T5 has the rule).
5. **Item 4:** may `dev:local` move the app to the next free port for one run, without a change in `.env`? Recommended: **yes**. T2 depends on it. A sign-in through Google or GitHub registered for port 3000 does not work in such a run; the printed line says why.
6. **Item 18:** may `dev:local` create the first migration in a project that has none and an empty database, and ask the person to commit it (option A)? Recommended: **yes**. T1 depends on it.

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked.
3. `test-reviewer` runs its checklist and the mutation tests on the changed files. For a change in a test file itself, the reviewer makes the listed mutation by hand and shows the red run.
4. Gates, as listed in each task.

## Messages and locale

No task adds a text to the user interface. All new texts are for developers, in the terminal or in the log, in English, as the existing ones.

## Waves

| Wave | Tasks              | Notes                                                                                                                               |
| ---- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| 1    | T1, T2, T3, T4, T5 | Run one after another, in this order: all of them change the version of `core` and its test literals, and T1 and T2 change `run.ts` |
| 2    | T6                 | Documentation in `gatojs-docs`, when the releases with T1 to T5 are out                                                             |

T1 to T5 do not need each other's code, so one that waits for an answer does not block the next.

## T1. `dev:local` creates the first migration of a project

**Branch:** `fix/dev-local-first-migration` · Depends on: question 6 · Status: done

Item 18.

Versions: `core` 0.99.7 -> 0.99.8 (#685, still open, takes 0.99.7; the number is the next free one).

Rules:

- Migrations exist -> `prisma migrate deploy`, as today.
- The GatoJS repository (`gato/gato.json` exists) without migrations -> `prisma db push`, as today.
- A project without migrations and with an empty database, or one that does not exist yet -> `prisma migrate dev --name init`.
- A project without migrations and with tables in the database -> `prisma db push`, as today, and then the baseline steps. `dev:local` never runs `migrate dev` or a reset on such a database.

Seams:

- `scripts/lib/dev-local/schema.ts`: `schemaPlan(input: { migrations: string[]; isGatoRepository: boolean; databaseIsEmpty: () => Promise<boolean> }): Promise<{ command: string[]; note: string | null }>` replaces `schemaCommand`.
- `scripts/lib/dev-local/run.ts`: `up` runs the command and logs the note after it succeeded. `DevLocalDeps` gets `databaseIsEmpty: () => Promise<boolean>`.
- `scripts/dev-local.ts`: `databaseIsEmpty` runs `npx prisma migrate diff --from-empty --to-config-datasource --exit-code` without showing its list of tables. Exit 0 -> `true`, 2 -> `false`. Exit 1 with Prisma's error code `P1003` on stderr (`Error: P1003`, also in colour) -> `true`: the database does not exist yet, and `migrate dev` creates it, as `db push` did. This error text is not shown. Anything else rejects with `Cannot read the database`, and the stderr of Prisma is shown.
- `README.md`: one line next to `npm run dev:local`: `In a project without migrations it also creates the first one in prisma/migrations: commit this folder.` The rest of the migration text is item 15 (T4).
- `.agents/skills/gato-ui-screenshots/SKILL.md`: the schema line. `docs/adrs/13-…`: an amendment.

### Behaviors

`<note-new>` is `Created the first migration in prisma/migrations. Commit this folder: other people and the deployment need it.`

`<note-pushed>` is these four lines:

```text
This database was made without migrations. Before your first "prisma migrate dev", record its current state, or Prisma will ask to delete the data:
  npx prisma migrate diff --from-empty --to-schema prisma/schema --script -o prisma/migrations/0_init/migration.sql
  npx prisma migrate resolve --applied 0_init
Then commit prisma/migrations.
```

1. Project, no migrations, empty database -> the schema command is `["prisma", "migrate", "dev", "--name", "init"]`; log `<note-new>`; the app starts.
2. Project, no migrations, database with tables -> `["prisma", "db", "push"]`; log `<note-pushed>`; the app starts. No call contains `migrate dev` or `reset`.
3. Project with `prisma/migrations/20270104000000_init` -> `["prisma", "migrate", "deploy"]`; `databaseIsEmpty` not called; no note.
4. `gato/gato.json` exists, no migrations -> `["prisma", "db", "push"]`; `databaseIsEmpty` not called; no note.
5. `prisma/migrations` has only `.gitignore` or `migration_lock.toml` -> counts as no migrations, as today.
6. The schema command exits 1 in case 1 or 2 -> exit 1, error `Applying the database schema failed`, no note, the app does not start.
7. `databaseIsEmpty` rejects with `Cannot read the database` -> exit 1 with this message; no schema command.
8. `migrate deploy` exits 1 -> exit 1, error `Applying the database schema failed. If Prisma printed P3005, this database was made without migrations. To keep the data, mark each migration whose tables already exist: npx prisma migrate resolve --applied <name>. To start again with an empty database: npm run dev:local -- --reset.`
9. `scripts/dev-local.ts` with a fake `npx` on `PATH`: `migrate diff` exits 0 -> the next call is `prisma migrate dev --name init`; exits 2 -> `prisma db push`; exits 1 -> dev:local exits 1 and output has `Cannot read the database`. The text that the fake `migrate diff` prints to stdout is not in the output. Exit 1 with `Error: P1003` on stderr -> the next call is `prisma migrate dev --name init`, and the output has neither this error nor `Cannot read the database`. Exit 1 with another code or without one (`P1001`, `P1000`, a host named `P1003`, port 1003) -> dev:local exits 1, and the output has the stderr of Prisma and `Cannot read the database`.
10. By hand, with Docker, in a project made with `--skip-install`: `npm install`, `npm run dev:local`, `npm run admin:create`, add a model, `npx prisma migrate dev --name add-note` -> no question about a reset, and the administrator can still sign in.
11. By hand, in a project started with GatoJS 0.144.1 (pushed database, one administrator): update, `npm run dev:local`, run the two commands of `<note-pushed>`, then `npx prisma migrate dev --name add-note` -> the administrator is still there.

### Known limits

- `migrate diff` also calls a database empty when it has only views, tables in another schema or the table `_prisma_migrations`; with old rows in `_prisma_migrations`, `migrate dev` stops with Prisma's advice to reset and deletes nothing itself.

### Mutations to kill

- `migrate dev` also for a database with tables -> 2, 9.
- The check for the repository dropped -> 4.
- The database is asked before the migrations are checked -> 3.
- Exit 2 or 1 of `migrate diff` read as empty -> 9.
- Every exit 1 counts as empty, or `P1003` is looked for anywhere in the text -> 9.
- `P1003` counts as a failure, or its text is shown -> 9.
- The note is printed before the command, or after a failure -> 6.
- The two notes swapped -> 1, 2.

Gates: `npm run verify`; `npm run test:mutation:task -- scripts/lib/dev-local/schema.ts,scripts/lib/dev-local/run.ts`; the `gato-code-review` skill; `npx tsx scripts/gato/verify-assembled.ts`; the two checks by hand.

## T2. `dev:local` finds free ports for the app and the worker

**Branch:** `fix/dev-local-app-ports` · Depends on: none · Status: done

Items 4, 17 and the Prisma part of 16.

Versions: `core` 0.101.0, in one pull request with T3.

Rules:

- The first choice stays as today: `PORT`, then the port of `APP_URL`, then 3000. A value from the shell wins over `.env`.
- When the port is busy, the app takes the next free one, only for this run. `.env` does not change.
- `APP_URL` for the app and the worker always has the port on which the app runs.
- There is no move when the person chose the port in the shell (`PORT`), or when `APP_URL` is not a local `http://` address (a tunnel or a proxy points to that port). Then a busy port is an error, before any container starts.

Decided while doing the task:

- A busy `JOBS_WORKER_PORT` moves too when it comes from the shell, with the note. Only `PORT` of the shell is fixed.
- Without `APP_URL` and with 3000 busy, the app moves but gets no `APP_URL`: the app itself reports the missing variable. The log shows the real address.
- A worker port that becomes busy because the app has just taken it (behavior 14) gets the same note as any busy port.
- `APP_URL` is also corrected without a move: when `PORT` in `.env` names another port, and when a local `http://` address has no port.
- A wrong `JOBS_WORKER_PORT` is left to the worker, which reports it; an empty one means 3100.

Seams:

- `scripts/lib/dev-local/app-ports.ts` (new): `planAppPorts(input: { env: Env; shellEnv: Env; hasWorker: boolean; usedPorts: number[]; isFree: (port: number) => Promise<boolean> }): Promise<{ appPort: number; workerPort: number | null; appUrl: string; appEnv: Record<string, string>; workerEnv: Record<string, string>; notes: string[] }>`. `Env` is `Record<string, string | undefined>`; `env` is `.env` with the shell on top. It uses `takeFreePort` from `ports.ts`.
- `scripts/lib/dev-local/run.ts`: `up` calls it after the Compose ports are known and before `compose`; the port of the worker also counts as used for `planDevProcesses`.
- `scripts/dev.ts`: exports `localAppUrl`. `npm run dev` does not change.
- `scripts/dev-local.ts`: `schema` runs with `PRISMA_HIDE_UPDATE_MESSAGE=1`.
- `README.md`: one sentence next to `npm run dev:local`.

Existing tests in `run.test.ts` and `run-processes.test.ts` that expect `isFree` not to be called, or make every port busy, describe the old rule for the app port. The `test-writer` changes them.

### Behaviors

`.env` has `APP_URL=http://localhost:3000` and `COMPOSE_PROJECT_NAME=acme-x1y2z3`, unless a case says otherwise.

1. All ports free -> the app child is exactly `{ name: "app", command: "npx", args: ["next", "dev", "--port", "3000"] }`; log `App: http://localhost:3000`; no other line about ports.
2. 3000 busy -> `--port 3001`, child `env` `{ APP_URL: "http://localhost:3001" }`; logs `App: http://localhost:3001` and `Port 3000 is busy: the app uses 3001 this time. APP_URL in .env is not changed.`; `.env` has the same bytes as before.
3. 3000 and 3001 busy -> `--port 3002`.
4. `PORT=3005` and `APP_URL=http://localhost:3005` in `.env`, 3005 busy -> `--port 3006`, `APP_URL` `http://localhost:3006`.
5. `PORT=3970` in the shell, free -> `--port 3970`, child `env` `{ APP_URL: "http://localhost:3970" }`, log `App: http://localhost:3970`, no line about a busy port.
6. `PORT=3970` in the shell, busy -> exit 1, error `Port 3970 is busy. Stop the program that uses it, or set another PORT.`; Compose not called.
7. `APP_URL=https://demo.example.test`, 3000 busy -> exit 1, error `Port 3000 is busy. Stop the program that uses it, or set another PORT.`; Compose not called. The same with `APP_URL=https://localhost:3000`.
8. `APP_URL=https://demo.example.test`, 3000 free -> `--port 3000`, no `env`, log `App: https://demo.example.test`.
9. `APP_URL=http://localhost:4000` in the shell -> `--port 4000`, log `App: http://localhost:4000`.
10. `APP_URL=http://127.0.0.1:3000`, 3000 busy -> `APP_URL` `http://127.0.0.1:3001`.
11. No `APP_URL`, 3000 free -> no `env`, log `App: http://localhost:3000` (the app itself reports the missing variable).
12. Module `jobs`, 3100 busy -> the worker child has `env` `{ JOBS_WORKER_PORT: "3101" }`, the app child has no `env`; log `Port 3100 is busy: the worker uses 3101 this time.`
13. Module `jobs`, 3000 busy -> both children have `APP_URL` `http://localhost:3001`; the log has `Jobs admin: http://localhost:3001/admin/jobs`.
14. Module `jobs`, `APP_URL=http://localhost:3099`, 3099 busy -> the app takes 3100 and the worker 3101.
15. `JOBS_WORKER_PORT=abc` -> no `JOBS_WORKER_PORT` in the child `env`, no error here (the worker reports it).
16. No `jobs`, 3100 busy -> 3100 is not checked and not mentioned.
17. `DB_PORT=3001` in `.env`, 3000 busy -> the app takes 3002.
18. A service in `dev.processes` with `urlEnv: "REPORTS_SERVICE_URL"`, 3000 busy -> the app child has `{ APP_URL: "http://localhost:3001", REPORTS_SERVICE_URL: "http://localhost:4100" }`.
19. `docker compose up` fails -> error `docker compose up failed (see its output above). If a port is busy, change DB_PORT, MAILPIT_UI_PORT, MAILPIT_SMTP_PORT or REDIS_PORT in .env, and the same port in DATABASE_URL, SMTP_URL or REDIS_URL.`
20. `scripts/dev-local.ts` with a fake `npx` on `PATH` that writes its environment to a file -> the schema call of Prisma has `PRISMA_HIDE_UPDATE_MESSAGE=1`.
21. 3000 busy, and the merged environment has a non-blank `AUTH_<ID>_CLIENT_ID` -> one more log line right after the line about the busy port: `Sign-in through an outside provider (such as Google or GitHub) works only on the address registered there, so it can fail this time.` One line for any number of providers. No such line when the app did not move, when there is no such variable, or when it is blank.

### Mutations to kill

- The app or the worker port is not checked -> 2, 12.
- `APP_URL` is not passed after a move, or only to the app -> 2, 13.
- A port from the shell moves too -> 6.
- A tunnel address is rewritten, or its port moves -> 7, 8.
- The address comes from the file instead of the merged environment -> 5, 9.
- The check runs after Compose -> 6, 7.
- The ports of the app or of Compose are left out of the used ports -> 14, 17.
- `.env` is written -> 2.
- The line about sign-in is also printed when the app did not move or the client ID is blank, or it is missing after a move -> 21.

Verify by hand: start a project with `npm run dev:local`, start a second one, sign in to both (use a private window for the second, because cookies on `localhost` are shared). Start the same project twice: Next.js itself refuses the second dev server.

Gates: `npm run verify`; `npm run test:mutation:task -- scripts/lib/dev-local/app-ports.ts,scripts/lib/dev-local/run.ts,scripts/dev.ts`; the `gato-code-review` skill; `npx tsx scripts/gato/verify-assembled.ts`.

## T3. The project owns `.env.example`; two messages in the CLI

**Branch:** `feat/project-env-defaults` · Depends on: question 1 · Status: done

Items 5, 12, 13 and the `.env.example` part of 6.

Versions: `core` 0.101.0, in one pull request with T2; `gato-cli` 0.47.0 -> 0.47.1; `create-gato-app` 0.6.25 -> 0.6.26 with the new `gato-cli` pin; `jobs` 0.15.11 -> 0.15.12 (a moved test). A patch of `gato-cli` stays inside `^0.47.0`, so existing projects need no new range. `gatoFormat` stays 27: `managedFiles` is an existing key. After the merge a maintainer publishes both packages, first `gato-cli` (`gato/CLAUDE.md`, "Publikacja na npm").

Seams:

- `gato/gato.json`: `managedFiles` gets `.env.example` and `.env.selfhost.example`; then `gato state sync`.
- `packages/gato-cli/src/commands/update.ts`: `nextState` drops the `ejected` entries of files that are `managed` in the target version. Without this, `gato doctor --files` reports them as stale and `npm run verify` fails in every project that ejected the file.
- `packages/gato-cli/src/scaffold/kinds/command.ts`: one more line in `nextSteps`.
- `packages/create-gato-app/src/locale-code.ts`: `untranslatedLocalesNote(locales: readonly string[], shipped: readonly string[]): string | null`; `wizard.ts` prints it with `ui.info` after the questions.
- `.gato/bin/gato.mjs`: built with `npm run build --prefix packages/gato-cli`.
- Also in 0.47.1: `schemaChanged` in `packages/gato-cli/src/update/report.ts` ignores generated regions, so `gato update` advises a migration only when the schema of the project changed.
- `scripts/lib/architecture/env-example.ts` and `selfhost.ts`: pass `mailTransportDescriptors` to `checkEnv`.
- Tests that pin a value of GatoJS's own `.env.example` move to `scripts/gato/__tests__/`, which projects do not get: the five `src/__tests__/env-example-*.test.ts` files (call log retention, impersonation seconds, logging, mail message bytes, social providers) and `src/__tests__/architecture/env-examples-document-redis-url.test.ts`. The single checks move to `env-example-shipped-values.test.ts` there: `AUTH_PUBLIC_SIGNUP` and `ADMIN_IMPERSONATION` from `env-example.test.ts`, the mail variables from `env-example-passes-validation.test.ts`, `PORT` from `scripts/__tests__/dev-script-config.test.ts`, and the checks of shipped values from the other tests that projects get. Remove the five files from `gato/modules/core.json` (the sixth is covered by a glob). The tests that `.env.example` is valid and has `TARGET_ENV=local` stay in projects.
- `docs/adrs/31-…`: an amendment with the two new managed files. `.agents/skills/gato-extend/SKILL.md`: one row, "defaults of environment variables for everybody who clones the project" -> `.env.example`.

### Behaviors

1. `create` -> `.gato/state.json` records `.env.example` and `.env.selfhost.example` as `"managed"`.
2. A project changes `MULTI_ORG=false` to `MULTI_ORG=true` in `.env.example` -> `gato doctor --files` prints `GatoJS files: no changes`, exit 0.
3. The hook `protect-gato-files` for an edit of a managed `.env.example` -> allowed. For `src/shared/lib/prisma.ts` -> still blocked.
4. `gato update`; the project has `MULTI_ORG=true`; the target adds the line `NEW_LIMIT=5` further down -> the merged file has both `MULTI_ORG=true` and `NEW_LIMIT=5`, exactly once each, and the generated region of the target modules.
5. `gato update` when the state still has a hash for `.env.example` and the project did not change the file -> the file of the target, and `"managed"` in the state.
6. The project changed `MULTI_ORG`, and the target changed the same line -> the file is reported as `conflict`, as for `package.json`.
7. `ejected` has `.env.example` and `src/proxy.ts` -> after the update only `src/proxy.ts` is left; log `.env.example belongs to the project now: removed it from ejected in .gato/state.json`. Then `gato doctor --files` prints no `stale` line.
8. `gato update --dry-run` with the same state -> `.gato/state.json` has the same bytes.
9. `gato eject .env.example --reason "x"` -> error `.env.example is managed by GatoJS (npx gato update merges it); it needs no eject`.
10. A project whose `.env.example` has `MULTI_ORG=true`, `AUTH_PUBLIC_SIGNUP=true`, `ADMIN_IMPERSONATION=true`, `IMPERSONATION_SESSION_SECONDS=600`, `LOG_LEVEL=debug`, `MAIL_PROVIDER=console` and `SMTP_URL=` -> all shipped tests about `.env.example` pass. With `MULTI_ORG=yes` -> `env-example-passes-validation.test.ts` fails and names `MULTI_ORG`.
11. `gato new command invoices approve --kind custom` -> "Next steps" has, before `npm run verify`: `If the command writes data, declare an event in src/features/invoices/events.ts, list it in the command's events and call emit after the write. Without an event npm run verify fails.`
12. The same with `--event invoices.approved`, and `--kind create` -> no such line.
13. `untranslatedLocalesNote(["en", "de"], ["en", "pl"])` -> `These languages start as English copies: de. Translate src/app/messages/<code>.json and src/features/*/i18n/<code>.json.`; `["de", "fr"]` -> the same with `de, fr`; `["en", "pl"]` -> `null`; an empty `shipped` list (unknown) -> `null`.
14. The wizard with `--yes --locales en,de` -> prints the text of 13 once. With `--locales en` -> prints nothing about languages.
15. The checks of `.env.example` and `.env.selfhost.example` (`scripts/lib/architecture/env-example.ts`, `selfhost.ts`) know the mail transports of the installed modules: with `mail-resend`, `MAIL_PROVIDER=resend` and `RESEND_API_KEY=re_own` -> no issue, and `RESEND_API_KEY` alone without `SMTP_URL` and `MAIL_PROVIDER` -> no issue. Without the module, `MAIL_PROVIDER=resend` -> `mail transport "resend" is provided by module "mail-resend"; run npx gato add mail-resend`.

### Mutations to kill

- One of the two files is missing in `managedFiles` -> 1.
- `ejected` is not cleaned, or is cleaned completely -> 7.
- The state is written in a dry run -> 8.
- The hint is printed for every kind, or never -> 11, 12.
- The note lists shipped languages, or appears for an empty list -> 13.
- One of the two checks does not get the mail transports -> 15.

Verify by hand: create a project from the checkout (`--source`), set `MULTI_ORG=true` in `.env.example`, run `npm run verify`. Then update the `saas` example to the new version: its two `ejected` entries can go.

### Defaults of a module's variables (checked 2026-12-26)

- `gato generate`, `add`, `remove` and `update` rewrite the lines between `gato:modules:start` and `gato:modules:end`, so an edit there is lost.
- A second line with the same name below `gato:modules:end` works. The last value wins in `dotenv` (Prisma, scripts), `@next/env`, `node --env-file`, `docker compose` and a shell. A line above the region loses to the region. `add`, `generate` and `update` keep the line, and `gato doctor --files` stays clean.
- No general test forbids a repeated name. In a project with `uploads` and `jobs`, the shipped tests that mention `.env.example` passed with `S3_BUCKET`, `JOBS_CONCURRENCY` and `STORAGE_LOCAL_PATH` repeated.
- The check of the shipped `JOBS_DB_POOL_MAX=20` is in `scripts/gato/__tests__/`, so a project with `jobs` can change this default too (`jobs` 0.15.12).

Gates: `npm run verify`; `npm run verify --prefix packages/gato-cli`; `npm run test:mutation:task --prefix packages/gato-cli -- src/commands/update.ts,src/scaffold/kinds/command.ts`; the same for `packages/create-gato-app` with `src/locale-code.ts`; the `gato-code-review` skill; `npx tsx scripts/gato/verify-assembled.ts`.

## T4. Hints, texts and tests that fit every project

**Branch:** `fix/first-run-hints` · Depends on: none · Status: done

Items 9, 14, 15, 7, the Vite part of 16 and the `emailVerification` part of 6.

Versions: `core` 0.99.8, in one pull request with T1; `uploads` 0.14.1 -> 0.14.2.

Seams:

- `scripts/lib/missing-env-file.ts` (new): `missingEnvFileHint(root: string, env: Record<string, string | undefined>): string | null`.
- `scripts/dev-database-hint.ts`: prints the hint when there is no `DATABASE_URL`. This runs before `npm run dev`. `main` takes the project folder as `root: string` next to `env`, `probe` and `error`.
- `scripts/admin-create.ts`, `admin-remove.ts`, `admin-reset-two-factor.ts`, `setup-organizations.ts`: print the hint after the error, in the existing `catch` of `main` (`scripts/lib/print-script-error.ts`). The `catch` of `admin-create.ts` imports `./lib/admin-create` again, which throws the same error a second time and ends in a stack trace: it must print the message without that import.
- `admin-remove.ts`, `admin-reset-two-factor.ts`, `setup-organizations.ts`: stop when `DATABASE_URL` is unset or blank, before they load Prisma. The check is `requireDatabaseUrl(env)` in `scripts/lib/missing-env-file.ts`. These three do not read `env` first, and without a connection string the PostgreSQL client takes `PGHOST` and `PGPORT` or `localhost:5432`, so `admin:remove --yes` could change a database that the project never named. `admin-create.ts` stops earlier, on its environment check.
- `scripts/run-tests.ts`: starts Vitest with `VITE_CONFIG_NATIVE_IGNORE_WARNING=true`, unless the shell already sets it.
- `src/__tests__/architecture/dotenv-quiet.test.ts`: `git ls-files -z --cached --others --exclude-standard`; the scan of the project is skipped outside a git repository.
- `src/__tests__/instrumentation.test.ts`: the mock of `@/gato.config` leaves out `auth`. `instrumentation-auth-startup-checks.test.ts` already tests the warnings of `auth` with its own values.
- `gato/modules/uploads.json`: the description, then `gato state sync`. The same description in `gato/README.md` and in `src/features/uploads/extension-points.json`; `EXTENSION_POINTS.md` and `src/extension-points.generated.ts` are generated from the latter (`gato generate`).
- `README.md`: step 3 of "Manual setup". The two command blocks ("Manual setup" and "Without Docker") keep `npx prisma migrate dev --name init`: they are for a new project.

### Behaviors

1. `missingEnvFileHint` in a folder without `.env` and `.env.local`, `DATABASE_URL` unset or `""` -> `There is no .env file. Run npm run dev:local (it creates .env and starts the database and the app), or copy .env.example to .env.`
2. `.env` exists -> `null`; only `.env.local` exists -> `null`; no file, but `DATABASE_URL=postgresql://localhost:5432/x` in the shell -> `null`.
3. `npm run dev` without `.env` -> the text of 1 on stderr; the pre-check still exits 0. With a `.env` whose database does not answer -> the existing `No database at …` text, not the text of 1.
4. `admin:create -- --email a@example.com --password long-enough-password` in a folder without `.env` -> exit 1; stderr has the existing `Invalid environment variables: …` line and then the text of 1. The other three scripts do not check the environment: see 12.
5. Each of the four scripts with a `.env` that has a wrong `APP_URL` -> exit 1 without the text of 1.
6. `npm test` -> Vitest gets `VITE_CONFIG_NATIVE_IGNORE_WARNING=true`, and the output has no `configLoader: 'native'`. With `VITE_CONFIG_NATIVE_IGNORE_WARNING=` (empty) in the shell -> it stays empty.
7. A git repository with an untracked `scripts/a.ts` that calls `dotenv.config()` -> the scan reports `scripts/a.ts:2`; the same file in an ignored folder -> not reported.
8. A new project after `git init`, before `git add` -> `dotenv-quiet.test.ts` passes.
9. `src/gato.config.ts` with `auth: { emailVerification: "required", magicLink: true }` -> `instrumentation.test.ts` passes.
10. The description of `uploads` in the wizard and in `gato list` -> `Files for your features: an upload component and API, on disk or in S3 (no page of its own)`. The module tables of `EXTENSION_POINTS.md` and `gato/README.md` have the same text.
11. `README.md` has no text `The project ships without migrations`. Step 3 says: `npx prisma migrate dev` applies the migrations in `prisma/migrations`; when the folder has none yet, add `--name init` to create the first one, and commit the folder.
12. `admin-remove`, `admin-reset-two-factor` and `setup-organizations` without `.env` and without `DATABASE_URL` -> exit 1; stderr is exactly two lines: `DATABASE_URL is not set, so no database was contacted.` and the text of 1.
13. The same scripts with a `.env` that has no `DATABASE_URL`, or a blank one (`DATABASE_URL=`) -> exit 1; stderr is exactly the first line of 12, without the text of 1.
14. All four scripts without `DATABASE_URL`, or with a blank one, while `PGHOST` and `PGPORT` point to a listening server -> exit 1, and the server gets no connection.

### Mutations to kill

- `.env.local` or the shell variable is ignored -> 2.
- The hint is printed for every error of a script -> 5.
- The hint makes the pre-check fail -> 3.
- A value from the shell is overwritten -> 6.
- `--others` or `--exclude-standard` is dropped (by hand) -> 7.
- The mock keeps `auth` (by hand) -> 9.
- The check of `DATABASE_URL` comes after Prisma is loaded and used -> 14.

Verify by hand: `git clone` a project to a new folder, `npm install`, `npm run dev`, and follow only what the terminal says.

Gates: `npm run verify`; `npm run test:mutation:task -- scripts/lib/missing-env-file.ts,scripts/dev-database-hint.ts`; the `gato-code-review` skill; `npx tsx scripts/gato/verify-assembled.ts`.

## T5. A command input that cannot be parsed twice fails with a clear error

**Branch:** `fix/command-input-parsed-twice` · Depends on: question 4 · Status: done

Item 11.

Versions: `core` minor (0.99.9 -> 0.100.0), with a release note: see "Release note" below.

`runCommand` parses the input, lets the hooks of other modules change it, and parses it again. This stays: a hook must not bypass the validation. New is a check **before** the hooks that the schema gives the same value for its own output. It runs in every command, with or without hooks, so the author sees the error during development and not months later, when another module adds a hook.

What a failed check does depends on `NODE_ENV` and on the enabled hooks of the command:

| `NODE_ENV`       | Enabled hooks | Result                                                                                                        |
| ---------------- | ------------- | ------------------------------------------------------------------------------------------------------------- |
| not `production` | any           | The command fails with the `CommandError`, before the first hook                                              |
| `production`     | none          | `run` gets the value of the first parse, the command succeeds, and `logger.warn` is written                   |
| `production`     | at least one  | The command fails with the `CommandError`, before the first hook: the parse after the hooks cannot be skipped |

The exception for production is there because the difference can depend on the data. `z.string().trim().transform((v) => v.slice(0, 5))` works for most texts, but `"abcd efg"` gives `"abcd "` and then `"abcd"`. Such a harmless command must not fail for some users only.

The warning is `logger.warn(message, { command: key })` with the same message as the error, once per command key in a process, and without any input value. A second parse that is refused, or in which the schema throws, counts as a failed check. Fields marked `organizationScoped` are checked in every case.

The alternative was to skip the second parse when a command has no hooks. It hides the problem until the first hook arrives, and then the data changes in silence.

Seams:

- `src/shared/lib/commands/run-command.ts`: `inputAfterHooks`. Compare with `isDeepStrictEqual` from `node:util`. The check is part of the existing `reparse` step when there are no hooks, so the dev console shows the same steps as today. With hooks the check adds no step, and a failed check sets `failedAt` to `reparse`.
- `docs/adrs/62-…`: an amendment.

This file is on the `critical` list of `mutation-gate.json`.

### Behaviors

The command is `probe.price`, and `run` returns its input. `NODE_ENV` is `test` in 1 to 10: the same as `development`.

1. `amount: z.coerce.number().transform((n) => n * 100)`, input `{ amount: "5" }`, no hooks -> the failure result of the command; `run` not called; the log has a `CommandError` with the message `input schema of probe.price does not accept its own output: move the .transform() into run`.
2. `note: z.string().transform((v) => (v === "" ? null : v))`, input `{ note: "" }` -> the same error.
3. The schema of 1 and a hook for `probe.price` -> the same error, and the hook is not called.
4. `name: z.string().trim().toLowerCase()`, input `{ name: " Ada " }` -> `run` gets `{ name: "ada" }`.
5. `limit: z.coerce.number().default(10)`, input `{}` -> `run` gets `{ limit: 10 }`; input `{ limit: "3" }` -> `{ limit: 3 }`.
6. `due: z.coerce.date()`, input `{ due: "2027-01-04" }` -> `run` gets a `Date` with the ISO text `2027-01-04T00:00:00.000Z`.
7. A valid schema, and a hook that returns `{ id: 42 }` for a text field -> the message stays `before hooks returned invalid input for probe.price`.
8. A command with `access: "self"` and the schema of 1 -> the same error with its own key.
9. The dev console steps of a command without hooks -> the same names in the same order as today.
10. Two organizations: a member of organization A sends `organizationId` of B in a field marked `organizationScoped` -> refused, as today. In production too, also when the schema changes its own output.
11. `code: z.string().trim().transform((v) => v.slice(0, 5))`, input `{ code: "abcd efg" }`, `development` or `test`, with and without a hook -> the error of 1.
12. The schema and input of 11, `production`, no hooks -> success; `run` gets `{ code: "abcd " }`.
13. The schema and input of 1, `production`, no hooks -> success; `run` gets `{ amount: 500 }`; `logger.warn` is called with `input schema of probe.price does not accept its own output: move the .transform() into run` and `{ command: "probe.price" }`; `logger.error` is not called.
14. The schemas of 1 and 11, `production`, one enabled hook -> the error of 1; the hook and `run` are not called. A hook of a disabled module does not count: the result of 13.
15. `production`, no hooks: two calls of one command -> one warning; one call each of two commands -> two warnings, each with its own key.
16. `token: z.string().transform((v) => "ref-" + v)`, input `{ token: "hidden-7731" }`, in `production` and `development`, with and without a hook -> no log call contains `hidden-7731`.
17. The schema of 1 with a hook, in the dev console -> `failedAt` is `reparse`, and there is no hook step.
18. `tags: z.any().transform((v) => v.split(","))`, input `{ tags: "a,b" }` -> the error of 1 in `test`; in `production` without hooks `run` gets `{ tags: ["a", "b"] }`.

### Mutations to kill

- The comparison is dropped, so only a failed parse counts -> 1.
- The check runs only without hooks, or only with hooks -> 1, 3.
- The check runs after the hooks -> 3.
- The parse after the hooks is dropped -> 7.
- `===` instead of a deep comparison -> 4, 6.
- Production uses the second parse -> 12, 13.
- The production exception also applies with hooks -> 14.
- The exception also applies outside production -> 1, 11.
- The warning is written on every call, or once for all commands -> 15.
- The log carries the input -> 16.

### Known limits

- A value made on each parse, such as `crypto.randomUUID()` or `new Date()` inside a `.transform()`, counts as a change. It is an error in development, and in production only with an enabled hook. A generated `.default()` keeps working.
- A `.transform()` that changes the object of a `z.date()` in place runs twice in silence, also in production: both parses share one object, so the comparison sees no difference. `z.coerce.date()` makes a new object and is caught.
- The check sees only the value of the call. `0 * 100` is `0`, so the schema of 1 passes for `0`; a hook that then sets `5` gives `500`.
- On Node 22 `isDeepStrictEqual` says that two separate invalid dates differ, wherever they are (a field, a list, a Map key or value, a Set member), so a `.transform()` that makes an invalid `Date` on each parse fails the check; `z.date()` and `z.coerce.date()` refuse an invalid date before that, `NaN` is equal everywhere, and Node 24 says the dates are equal.
- In production without hooks a schema that fails the check keeps working, until a module with a hook for that command is enabled. The warning in the log says so in advance.

### Release note

> A command whose input schema changes its own output now fails in development and in tests, with the error `input schema of <key> does not accept its own output: move the .transform() into run`. Example: `z.coerce.number().transform((n) => n * 100)` used to turn `"5"` into `50000`. Move the conversion into `run`, or write it so that a second pass changes nothing: trim after cutting a text, not before.
>
> In production a command without hooks from other modules does not fail: `run` gets the value of the first parse (`500`), and the log has one warning per command. A command with such a hook fails in production too.
>
> An id or a date made inside a `.transform()` is a change as well: make it in `run`, or use `.default()`. The check does not see a `.transform()` that changes a `z.date()` value in place (return a new `Date`), or a value that happens to stay the same, such as `0 * 100`.

Verify by hand: the full unit and integration suites, because they run every command of GatoJS; start each example project and use its forms.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- src/shared/lib/commands/run-command.ts`; the `gato-code-review` and `gato-security-review` skills.

## T6. Documentation in the repository `gatojs-docs`

**Branch:** `docs/first-project-run` in `webamigos/gatojs-docs` · Depends on: T1, T2, T3, T4, T5 released · Status: todo

Versions: none. One pull request.

| Page                                                              | Change                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `installation.mdx`                                                | "One command: `npm run dev:local`": free ports of the app and the worker, and two projects at once. "Runtime modes": change `.env.example` for everybody and `.env` for yourself                                                                                                                                   |
| `installation.mdx`, "Start your own service"                      | Item 10: `REPORTS_SERVICE_URL` in `.env` is for scripts in a second terminal; 4100 is the first port that `dev:local` tries. Give the service a file with only its own secret, not the `.env` of the app                                                                                                           |
| `configuration/environment-variables.mdx`                         | `.env.example` belongs to the project, `gato update` merges it                                                                                                                                                                                                                                                     |
| `cli/state-json.mdx`, `cli/eject.mdx`, `cli/doctor.mdx`           | The list of managed files                                                                                                                                                                                                                                                                                          |
| `cli/create-gato-app.mdx`, `guides/i18n.mdx`                      | The note about languages that start as English copies                                                                                                                                                                                                                                                              |
| `guides/organization-setup.mdx`                                   | A new section "Demo data" (item 8): the `seed` hook for one organization; for people and more organizations a `scripts/seed-demo.ts` as in gatojs-examples, with the check that the database is on `localhost`. Why a script that imports a file with `import "server-only"` needs `tsx --conditions=react-server` |
| `guides/database-and-migrations.mdx`, `contributing/overview.mdx` | Item 18: what `dev:local` does without migrations, and the two baseline commands before the advice to reset. The repository keeps `db push`                                                                                                                                                                        |
| `guides/command-hooks.mdx`                                        | The new error of T5, with the same command before and after the conversion moved into `run`                                                                                                                                                                                                                        |
| `release-notes.mdx`                                               | T1 to T5; T5 as a change that can need work in a project                                                                                                                                                                                                                                                           |

### Behaviors

1. A reader copies the "Demo data" script into a new project and runs it twice -> two people and one organization after both runs.
2. The same script with `DATABASE_URL` on another host -> it stops before the first write.
3. Every command and file named on the changed pages exists in the released version.

### Mutations to kill

None: this repository has no code. The reviewer runs the three checks above in a new project.

Gates: the checks of the `gatojs-docs` repository.

After T6, `gatojs-examples` can drop its workarounds: the two ejected files of `saas`, and the search for app and worker ports in `scripts/examples.mjs`. It still picks the app port itself if it needs to know the address before the start.

## Versions

Counted from 0.99.7 (`core`, taken by #685, which is still open), 0.47.0 (`gato-cli`), 0.6.25 (`create-gato-app`) and 0.14.1 (`uploads`). The numbers are examples: each task takes the next free one when it merges.

| Task | `core`  | `gato-cli` | `create-gato-app` | Other            |
| ---- | ------- | ---------- | ----------------- | ---------------- |
| T1   | 0.99.8  | -          | -                 | -                |
| T2   | 0.101.0 | -          | -                 | -                |
| T3   | 0.101.0 | 0.47.1     | 0.6.26            | `jobs` 0.15.12   |
| T4   | 0.99.8  | -          | -                 | `uploads` 0.14.2 |
| T5   | 0.100.0 | -          | -                 | -                |
| T6   | -       | -          | -                 | `gatojs-docs`    |

Every change of `core` also changes `.gato/state.json` (`gato state sync`) and the version literals in `scripts/gato/__tests__/*-release.test.ts`.

## Not checked

- Nothing in this plan was tested in a running project. The verdicts come from the code, from one Vitest file listing (the warning of item 16), from a small Zod script (item 11) and from Prisma commands on a temporary database (item 18).
