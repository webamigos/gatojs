# Page measurement

Two commands that show what a page costs: SQL statements, HTML size, time to first byte and JavaScript of the first load. They work against any GatoJS app, here or in a project made by `gato create`. The scripts themselves stay in this repository.

## Rules

- The name of the database must end with `_perf`. Both commands refuse any other database.
- Use a database that nobody else uses during the measurement. `measure.ts` closes the connections of the app, so that the app opens new ones with logging on, and closes them again at the end.
- The database user must be a superuser, because only a superuser can change logging.
- Trust the counts and the bytes. The times depend on the machine and on what else runs on it.

## Settings

Both commands read two environment variables, so no credentials are in the command line:

- `PERF_DATABASE_URL`: the address of the `_perf` database.
- `PERF_ADMIN_PASSWORD`: the password that the seed gives to its two accounts. At least 8 characters.

## Steps

1. Create the database and its tables. In a generated project, run this in the project's directory:

   ```bash
   DATABASE_URL="$PERF_DATABASE_URL" npx prisma migrate deploy
   ```

   This repository has no migrations, so here use:

   ```bash
   DATABASE_URL="$PERF_DATABASE_URL" npx prisma db push
   ```

2. Seed it, from this repository:

   ```bash
   npx tsx scripts/gato/perf/seed.ts
   ```

   The seed makes one organization of 5,000 people (50 suspended) and two of 10. `admin@perf.example` is the global admin and owns the large organization. `manager@perf.example` is an admin of the large organization only, for the members page. A second run replaces the data of the first one and leaves other people alone.

3. Build the app (`npm run build`) and start it with `DATABASE_URL` set to the same database:

   ```bash
   rm -rf .next/standalone/.next/static
   cp -R .next/static .next/standalone/.next/static
   PORT=4100 node .next/standalone/server.js
   ```

   `APP_URL` must be the address you pass as `--app-url`; otherwise the sign-in is refused. With `MULTI_ORG=true` the numbers can be compared with the audit in `docs/notes/2026-12-23-app-performance-audit.md`.

4. Measure, from this repository:

   ```bash
   npx tsx scripts/gato/perf/measure.ts \
     --app-url http://localhost:4100 \
     --next-dir .next \
     --postgres-container my-db
   ```

For a generated project, do steps 1 and 3 in the project and pass its build with `--next-dir ../my-app/.next`.

## Options

| Option                 | Meaning                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| `--app-url`            | Address of the running app                                                                 |
| `--next-dir`           | The `.next` directory of the build that runs. Default: `.next`                             |
| `--postgres-container` | Docker container of the database; its log is read with `docker logs`                       |
| `--postgres-log`       | Log file of the database, instead of a container                                           |
| `--runs`               | How many times each page opens with a fresh and with an expired session cache. Default: 20 |
| `--page "Name=/path"`  | One more page, opened as the global admin. Can be repeated                                 |

A page that answers 404, for example of a module that is not installed, is listed under the tables and not measured.

## What the numbers mean

- **SQL, fresh**: statements of one page with a valid session cache cookie (a sign-in less than 5 minutes old).
- **SQL, expired**: the same page without that cookie, as after 5 minutes.
- **HTML**: the size of the page, and its size after gzip.
- **TTFB**: time to first byte with a fresh cookie, 50th and 95th percentile.
- **JavaScript, gzip**: the scripts in the HTML of the page, each compressed on its own. The `nomodule` file for old browsers is not included.

Statements come from the Postgres log. The script turns on `log_min_duration_statement = 0` for the measured database only, writes a mark before and after each request and counts the lines between the marks. Its own queries are not logged. Transaction control such as `BEGIN` is not counted. The log must be in English (`lc_messages`), and no other database of the server may log its statements at the same time.

## If the script is killed

The earlier settings come back at the end, also after an error or Ctrl+C. After `kill -9` they stay on. Turn them off by hand:

```sql
ALTER DATABASE gato_perf RESET log_min_duration_statement;
ALTER DATABASE gato_perf RESET log_statement;
ALTER DATABASE gato_perf RESET log_duration;
ALTER DATABASE gato_perf RESET log_parameter_max_length;
```
