# Self-hosting

How to install, back up, restore and upgrade a GatoJS project on your own server with
`docker-compose.selfhost.yml`: one machine, the app next to its PostgreSQL database and its files, and nothing sent
to an outside service unless you configure one. The decision behind the stack is
[ADR-65](adrs/65-the-self-hosted-stack-is-a-core-compose-file-with-module-regions.md); the mail rule is
[ADR-64](adrs/64-production-mail-needs-a-configured-provider-or-explicit-console.md). The page is modelled on Ragen's
appliance runbook.

"Verified" with a date means the step was run on that date. On 2026-11-25 the steps ran on Docker Engine 24.0.2 with
Compose v2.19.1 (macOS arm64), on a project assembled from this repository with the `uploads` module and one
committed `init` migration, each in a fresh clone with its own `COMPOSE_PROJECT_NAME` and `APP_PORT`:

- `docker compose ... config` resolves with both profiles, and an empty `POSTGRES_PASSWORD` stops Compose with
  "set POSTGRES_PASSWORD in .env.selfhost" (verified 2026-11-25);
- [Install](#install): `up -d --build --wait` exits 0 with `migrate` `Exited (0)` and `app` healthy (verified
  2026-11-25);
- [First administrator](#first-administrator): the `tools` profile creates the administrator, who signs in through
  `POST /api/auth/sign-in/email` at `APP_URL` (verified 2026-11-25);
- [Files](#files-storage-used-by-uploads): a file uploaded to the local volume downloads with the same checksum after
  `dc down && dc up --wait` (verified 2026-11-25); with `--profile s3` and `STORAGE_PROVIDER=s3` the file lands in
  the MinIO bucket and not in the volume (verified 2026-11-25). `dc --profile s3 up -d --build --wait` exits 0 now that
  `minio-init` stays up and healthy after it makes the bucket (verified 2026-11-25; before that change `--wait` failed
  on the exited `minio-init` on both v2.19.1 and v2.33.0);
- [Back up](#back-up) and [restore](#restore): a set of the local volume, taken and restored into a fresh clone with
  new volumes, signs the administrator in and downloads the file with the same checksum (verified 2026-11-25). An
  earlier version of the scripts (restore by `dropdb` and `find … -delete`) ran on 2026-11-26 with the app image and
  the `s3` profile.
- The current scripts (the `trap`, the set checks, the scratch database and directories, the move-aside) ran as
  written on 2026-11-26 with `WITH_MINIO=yes`, on Docker Engine 24.0.2 with Compose v2.19.1, without `sudo` (Docker
  Desktop's bind mount belongs to the host user), and with **`app` and `migrate` replaced by `node:22-alpine`
  stand-ins** (an HTTP server answering the healthcheck, and `node -e 0`), because the app image build did not
  finish on the loaded machine. `db`, `minio` and `minio-init` were the real services. Each step was checked against
  a database row, a file in the `uploads` volume and an object in the MinIO bucket:
  - the backup exited 0 with `app` and `minio` running again; a backup made to fail at the MinIO copy exited 1, and
    the `trap` started `minio` and `app` again;
  - a restore from a set without `minio/` stopped at the checks with nothing changed and `app` still running;
  - a restore from a dump truncated to half its size stopped at `pg_restore` with the live row, file and object
    unchanged and an empty scratch database; a re-run then stopped on the `.env.selfhost.before-restore` it left;
  - a full restore brought back the row, the file (owned by UID 1001) and the object, kept the previous ones in
    `<name>_old`, `.restore-old` and `volumes/minio.before-restore`, and the clean-up block removed them;
  - after `down -v` and removing `volumes/` and `.env.selfhost`, the restore brought the stack back the same way.

  The app itself (sign-in, `migrate` on the restored database, downloading the file) was not run against the
  current scripts (not verified). Three changes came after that run and have not been run (not verified): the backup
  folder named to the second with a plain `mkdir "$B"`, the restore's `APP_IMAGE` branch (`dc pull` and
  `--no-build`), and the restore's last start, which stops `app` and exits 1 when `up --wait` fails.

The TLS examples and the upgrade path have not been run (not verified).

| Section                                                                           | State                                                                                                                                                                                               |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Requirements](#requirements)                                                     | written                                                                                                                                                                                             |
| [Install](#install)                                                               | written, verified 2026-11-25                                                                                                                                                                        |
| [First administrator](#first-administrator)                                       | written, verified 2026-11-25                                                                                                                                                                        |
| [Mail](#mail)                                                                     | written                                                                                                                                                                                             |
| [Environment (`TARGET_ENV`)](#environment-target_env)                             | written                                                                                                                                                                                             |
| [Check the environment during the build](#check-the-environment-during-the-build) | written                                                                                                                                                                                             |
| [Files (`storage`, used by `uploads`)](#files-storage-used-by-uploads)            | written, local volume and `s3` profile verified 2026-11-25                                                                                                                                          |
| [TLS](#tls)                                                                       | written, examples not run                                                                                                                                                                           |
| [Back up](#back-up) and [restore](#restore)                                       | written; scripts verified 2026-11-26 with stand-ins for `app` and `migrate` (MinIO path), the app on them not verified; the later folder name, `APP_IMAGE` branch and failed-start handling not run |
| [Upgrade](#upgrade)                                                               | written                                                                                                                                                                                             |
| [Published images](#published-images)                                             | written, not run (the first publish happens on `main` after merge)                                                                                                                                  |
| [Railway](#railway)                                                               | written, not deployed                                                                                                                                                                               |
| [Kubernetes (Helm)](#kubernetes-helm)                                             | written; chart lint, helm-unittest and kubeconform verified 2026-11-26, install on a cluster not verified                                                                                           |
| [Prove nothing leaves the machine](#prove-nothing-leaves-the-machine)             | written, both legs verified 2026-11-27 on Docker 24; Docker 28 runs in CI                                                                                                                           |

## What runs

| Service               | Image                                                           | What it does                                                                                                                                                                     |
| --------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `db`                  | `postgres:16`                                                   | The database, in the named volume `postgres-data`. No published port.                                                                                                            |
| `migrate`             | the app image (`build: .`, or a published one from `APP_IMAGE`) | `prisma migrate deploy` once per start, after `db` is healthy.                                                                                                                   |
| `app`                 | the app image                                                   | The Next.js server on port 3000 inside, `${APP_PORT:-3000}` on the host. Starts after `migrate` exits 0. Healthcheck on `/api/healthcheck`. Files in the named volume `uploads`. |
| `tools`               | the `builder` stage                                             | Profile `tools`, for one-off commands such as `npm run admin:create`.                                                                                                            |
| `minio`, `minio-init` | from the `storage` module                                       | Profile `s3`: a self-hosted S3 store and its bucket. Only in projects with `storage` (`uploads` requires it).                                                                    |

There is no mail relay in the stack (see [Mail](#mail)). Modules add their services and variables through the regions
`# gato:services:start/end` and `# gato:modules:start/end`, which `npx gato generate` fills from the manifests.

## Requirements

- Linux (amd64 or arm64; the `Dockerfile` is built on both architectures in CI by `docker-platforms.yml`) or another
  host with Docker Engine and **Docker Compose v2.20 or newer** for `up --wait` with the one-shot `migrate` service and
  `service_completed_successfully`. The install also ran on v2.19.1 (verified 2026-11-25).
- About 2 GB of memory for the build (`next build`); the running app needs much less.
- Internet once, for the base images and npm packages during the build. A fully offline install bundle does not exist
  yet.
- **Committed migrations.** GatoJS ships no migrations ([ADR-13](adrs/13-the-kit-commits-no-migrations-and-the-project-does.md)); `migrate` applies the project's own
  `prisma/migrations`. Create them with `npx prisma migrate dev --name init` against a development database and
  commit the directory before the first install ([first migration](https://docs.gatojs.com/guides/database-and-migrations#your-first-migration)). Without them `migrate`
  succeeds with "No migration found" and the app answers 503 from `/api/healthcheck`, because the tables are missing.

## Install

All commands run in the project checkout on the server.

### 1. Write the environment

```bash
cp .env.selfhost.example .env.selfhost
```

`.env.selfhost` is read twice: Compose reads it for interpolation (`--env-file`: `POSTGRES_PASSWORD`, `APP_PORT`, the
MinIO keys) and passes it into `migrate`, `app` and `tools` (`env_file`). `DATABASE_URL` is not in the file: Compose
builds it from `POSTGRES_PASSWORD`. `.env.selfhost` is ignored by git and by the Docker build context. Keep it out of
the repository, and in every backup.

Fill every empty value. One command per secret:

| Variable                                                                                | Command                                        | Note                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BETTER_AUTH_SECRET`                                                                    | `openssl rand -base64 32`                      | Signs sessions, invitation links and, with `STORAGE_PROVIDER=local`, storage links, so after a leak replace the secret itself. Changing it signs everyone out and ends open invitation and storage links. |
| `POSTGRES_PASSWORD`                                                                     | `openssl rand -hex 24`                         | Read by PostgreSQL only when it creates the `postgres-data` volume; set it before the first start. Hex, so it needs no escaping in `DATABASE_URL`.                                                        |
| `API_KEY_PEPPER` (`api-keys`)                                                           | `openssl rand -base64 32`                      | Manifest kind `secret-32`. Changing it invalidates every API key.                                                                                                                                         |
| `ENCRYPTION_MASTER_KEY` (`encryption`)                                                  | `openssl rand -hex 32`                         | Manifest kind `hex-32`. **If it is lost, every encrypted value is lost**; it goes into every backup.                                                                                                      |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (`storage`, only with `STORAGE_PROVIDER=s3`) | `openssl rand -hex 16`, `openssl rand -hex 32` | With the `s3` profile they are also MinIO's root user and password.                                                                                                                                       |

The `generate` field of a variable in `.gato/state.json` (`modules.<name>.manifest.env`) names its kind: `secret-32` and
`secret-64` are random strings of that many bytes, `hex-32` is 32 bytes written as 64 hex characters.

Then set:

- `APP_URL`: the address users reach, such as `https://app.example.com`. Invitation links and sign-in redirects are
  built from it.
- `EMAIL_FROM` and the mail variables ([Mail](#mail)).
- `APP_PORT` (optional, default `3000`): the host port of `app`. Put a reverse proxy in front of it ([TLS](#tls)).

### 2. Start

```bash
docker compose -f docker-compose.selfhost.yml --env-file .env.selfhost up -d --build --wait
```

The first start builds the image, starts `db`, runs `migrate` (it exits 0) and waits until `app` is healthy. Check:

```bash
docker compose -f docker-compose.selfhost.yml --env-file .env.selfhost ps -a
docker compose -f docker-compose.selfhost.yml --env-file .env.selfhost logs migrate
```

`migrate` shows `Exited (0)` and the migrations it applied; `app` shows `healthy`.

The commands below shorten the Compose call to `dc`, a shell function (an alias works only in an interactive shell,
not in a backup script):

```bash
dc() { docker compose -f docker-compose.selfhost.yml --env-file .env.selfhost "$@"; }
```

Several installs on one machine need their own project name (`COMPOSE_PROJECT_NAME=<name>` in the environment or
`-p <name>`) and their own `APP_PORT`; volumes are prefixed with the project name.

## First administrator

```bash
dc --profile tools run --rm tools npm run admin:create -- --email admin@example.com
```

`tools` is the `builder` stage of the `Dockerfile`, which has `tsx` and `scripts/`; the `runner` image the app runs
does not. The first run of the profile builds that stage (it is cached from the app build). Without `--password` the
password is generated and printed once, only to a terminal; without one pass `--password` or `ADMIN_PASSWORD`. `--role superadmin` creates a service account
([Auth and roles](https://docs.gatojs.com/concepts/auth-and-roles)). Then sign in at `APP_URL`.

## Mail

The stack has no mail relay: a relay that delivers to the internet is an outside dependency of its own, and a company
that self-hosts already runs one.

- **Your own relay** (the default in `.env.selfhost.example`): keep `MAIL_PROVIDER=smtp` and uncomment `SMTP_HOST`,
  plus `SMTP_PORT` (default 587), `SMTP_SECURE=true` for implicit TLS, and `SMTP_USER` with `SMTP_PASS` when the relay
  needs authentication (both or neither). Do not set `SMTP_URL` next to them; the app refuses that at startup.
- **No mail:** `MAIL_PROVIDER=console`. Messages (invitations, password resets) are only written to the log. Without
  either, a production start stops with "no mail provider configured for production".
- Resend works too, with the optional `mail-resend` module (`MAIL_PROVIDER=resend`, `RESEND_API_KEY`), but it is an outside service.

The rule applies to `TARGET_ENV=production` ([Environment](#environment-target_env)). A `staging` deployment without a
provider starts and prints one warning, "no mail provider configured for staging: mail is only logged".

Details: [Environment variables](https://docs.gatojs.com/configuration/environment-variables).

## Environment (`TARGET_ENV`)

`TARGET_ENV` says where a copy of the app runs: `local`, `test`, `e2e`, `ci`, `staging` or `production`. `NODE_ENV`
only says how the app was built, and every built server has `NODE_ENV=production`, so without `TARGET_ENV` a
staging deployment looks like production. The value is trimmed and lower-cased; an unknown value stops the start with a
report listing the allowed ones. The definition is `packages/env/src/target-env.ts`.

Unset or blank, it is derived from `NODE_ENV`: `development` → `local`, `test` → `test`, `production` → `production`.
A deployment that forgets the variable therefore gets the strict production rules, never the relaxed ones.

| Where                                       | Value                                                                                                               |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| The image (`Dockerfile`, runner stage)      | `ENV TARGET_ENV=production`; a deployment overrides it                                                              |
| Self-hosted stack (`.env.selfhost.example`) | `TARGET_ENV=production`                                                                                             |
| Helm (`deploy/helm/gatojs/values.yaml`)     | `env.TARGET_ENV: production`; a staging release sets `TARGET_ENV: staging` in its own values file                   |
| Railway                                     | a service variable set per environment: `staging` in the staging environment, `production` (or unset) in production |
| Local development (`.env.example`)          | `TARGET_ENV=local`                                                                                                  |

What it changes:

| Behaviour                                                                                                           | `production`    | `staging`                                | `local`, `test`, `e2e`, `ci` |
| ------------------------------------------------------------------------------------------------------------------- | --------------- | ---------------------------------------- | ---------------------------- |
| No mail provider ([Mail](#mail))                                                                                    | the start stops | one startup warning, mail is only logged | mail is only logged          |
| `.env.example` value of `BETTER_AUTH_SECRET`, `API_KEY_PEPPER` (`api-keys`), `ENCRYPTION_MASTER_KEY` (`encryption`) | the start stops | the start stops                          | allowed                      |
| OpenTelemetry `deployment.environment.name`                                                                         | `production`    | `staging`                                | the value                    |
| Seeds (`assertSeedAllowed` in `src/shared/lib/seed/assert-seed-allowed.ts`)                                         | refused         | allowed                                  | allowed                      |

`npm run admin:create` is not a seed and works in every environment. The test suites check it too: the e2e database
reset needs `TARGET_ENV=e2e` and the integration reset needs `test` or `ci`, next to the database name suffix.
`node .gato/bin/gato.mjs doctor --files` prints the resolved value and whether it was derived from `NODE_ENV`.

The development console ([`21-dev-console.md`](21-dev-console.md)) is not part of the image. A production build replaces its client with
a stub, `npm run check:devtools-stripped` fails the image build if any of it remains, and every `/api/gato/devtools/*` route and
`/gato-devtools` answer `404` whatever `TARGET_ENV`, `GATO_DEVTOOLS` or cookies are set. There is nothing to configure or to close.

## Check the environment during the build

The server checks its environment variables when it starts, and stops if one is wrong. On a host that builds the app
from the repository you can run the same check before `next build`, so a wrong value fails the build and the new
version is never started. The check is off by default. Turn it on with a variable at the host:

| `GATO_BUILD_ENV_CHECK`  | A wrong value   | A value that is not set                        |
| ----------------------- | --------------- | ---------------------------------------------- |
| unset, blank or `false` | no check        | no check                                       |
| `true`                  | the build fails | a warning; the server checks it when it starts |
| `strict`                | the build fails | the build fails                                |

Any other value fails the build. Use `true` when the host hides some secrets during the build, and `strict` when the
build sees every variable the server gets.

- The messages and rules are the ones of the startup check. The rules are always those of a built server
  (`NODE_ENV=production`), so set `TARGET_ENV=staging` for a staging build too.
- The check reads the same `.env` files as `next build`. A variable set at the host wins over a file.
- The build command of the host must be `npm run build`. The check is its `prebuild` script, so `next build` alone skips
  it.
- npm's `ignore-scripts=true` skips `prebuild` too, so the check does not run, even with `strict`, and nothing says so.
- A project with its own `prebuild` script must chain the check: `tsx scripts/check-build-env.ts && <own command>`.
  After `gato update`, check that `package.json` has only one `prebuild` key: a merge can leave two, and only the last
  one runs.
- A `Dockerfile` build sees only the variables passed as build arguments (`ARG`), and the `Dockerfile` of the project
  passes none. Do not pass secrets as build arguments: they stay in the image history.
- The rules that come with GatoJS never print a secret or a value typed as free text, only the name of the variable and
  the problem. A message can name an option from a fixed list, such as `TARGET_ENV=production` or the id of a known mail
  transport. A rule in your own module must not put the value in its message either.
- A rule in your own module can name a variable that is set, although the real problem is another variable that is not
  set. Add `params: { missing: ["NAME"] }` to that issue, with the name of the variable that is not set. With `true` it
  is then a warning. `allOrNone` from `@gatojs/env` does this for you.
- A rule over several variables in your own module (`.refine` or `.superRefine` on the object) does not run while a
  required variable of the same object is not set. With `true` the build then shows only the warning, and the server
  reports the wrong value when it starts.
- If the check itself cannot run, for example because the Prisma client is not generated, the build fails and the error
  text is hidden. Set `GATO_BUILD_ENV_CHECK=false` for one build to see it.

The decision is in [ADR-48](adrs/48-env-is-validated-at-process-start-and-a-bad-configuration-stops-the-process.md).

## Logs

The app writes one JSON object per line to stdout, so `docker compose logs`, Railway and `kubectl logs` show it with no
setup. `LOG_LEVEL` (`debug`, `info`, `warn`, `error`, `silent`; default `info`) filters every output, and a bad value stops
startup. `LOG_FORMAT` (`pretty`, `json`, `none`) overrides the output; with `OTEL_EXPORTER_OTLP_ENDPOINT` set the default
is `none` and entries go to OTLP only. Entries are redacted before they are written: secrets, tokens and email addresses.
`LOG_FORMAT=none` without an endpoint writes logs nowhere. The Next app does not flush log sinks on SIGTERM yet.

## Files (`storage`, used by `uploads`)

- **Local volume** (default, `STORAGE_PROVIDER=local`): files live in the named volume `uploads` at
  `/app/volumes/uploads`, which is `STORAGE_LOCAL_PATH` in `.env.selfhost.example`. One `app` instance only.
- **MinIO in the stack:** set `STORAGE_PROVIDER=s3` and both S3 keys, then start with the profile:

  ```bash
  dc --profile s3 up -d --build --wait
  ```

  `minio-init` creates the bucket `S3_BUCKET`, then stays up and reports healthy, so `--wait` returns only once the
  bucket exists. MinIO keeps its data in `./volumes/minio` next to the Compose file (a
  bind mount, because a module region cannot declare a named volume). Every later `dc` command needs `--profile s3`
  too, or it ignores the MinIO services. `npm run dev:local -- --reset` in the same directory empties `./volumes/minio`
  too, when this MinIO is stopped: keep the self-hosted stack in its own checkout.

- **An external S3 store:** set `STORAGE_PROVIDER=s3`, the keys and `S3_ENDPOINT`, `S3_REGION`, `S3_FORCE_PATH_STYLE`
  from the [preset table](https://docs.gatojs.com/deployment/file-storage#s3-presets) (AWS S3, Cloudflare R2, Scaleway, Backblaze B2, MinIO,
  RustFS). `S3_SESSION_TOKEN` takes temporary credentials.

Files are not moved between providers. Choose before the first upload.

With `local`, a link to one object for a service (`createReadLink`, `createWriteLink`) is a URL of the app under
`/api/storage/links/`, signed with a key derived from `BETTER_AUTH_SECRET`. The service must reach `APP_URL`. The token in
the URL opens the object until it expires (15 minutes by default, 6 hours at most), so keep these paths out of the access
log of your reverse proxy. With `s3` the link goes to `S3_ENDPOINT`, and `BETTER_AUTH_SECRET` does not sign it.

## TLS

`app` speaks plain HTTP on `APP_PORT`. Put a reverse proxy with the organization's certificate in front of it and set
`APP_URL` to the `https://` address. Publish the app port on loopback only when the proxy runs on the same host
(`APP_PORT=127.0.0.1:3000` works, because the value is the host side of the port mapping).

Caddy (gets and renews a certificate itself when the name resolves publicly; use `tls <cert> <key>` for an internal
CA):

```caddyfile
app.example.com {
	reverse_proxy 127.0.0.1:3000
}
```

nginx:

```nginx
server {
    listen 443 ssl;
    server_name app.example.com;
    ssl_certificate     /etc/ssl/app.example.com.crt;
    ssl_certificate_key /etc/ssl/app.example.com.key;
    client_max_body_size 25m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
    }
}
```

`client_max_body_size` must be at least the largest upload you allow. `X-Forwarded-For` is set to `$remote_addr`, not
appended to, because a caller that sends its own header would otherwise have no trusted address and escape the limits per
address.

### Without Docker

When you start `node .next/standalone/server.js` yourself, set `HOSTNAME=0.0.0.0` and close the port in the firewall, or
set `HOSTNAME=localhost`. Do not use `HOSTNAME=127.0.0.1` or `::1`: Next.js calls that address `localhost` in one place
and by its number in another, so every page redirects to itself. `localhost` can mean only `::1` on some systems; the
reverse proxy must then call `localhost` too.

## Back up

A backup set is the database, the files and the environment, taken in the same window with `app` stopped:

| Item                | Where it lives                                                                                                                   |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL          | volume `<project>_postgres-data`                                                                                                 |
| Files               | volume `<project>_uploads` (`local`), or the bucket (`s3`; MinIO: `./volumes/minio`)                                             |
| `.env.selfhost`     | the checkout; holds `BETTER_AUTH_SECRET`, `POSTGRES_PASSWORD` and the module secrets (`ENCRYPTION_MASTER_KEY`, `API_KEY_PEPPER`) |
| The project version | the commit of the checkout (`git rev-parse HEAD`)                                                                                |

The scripts start with `set -eu`, which stops at the first failing command, and define `dc` as a shell function,
because aliases do not work in scripts. Set `WITH_MINIO=yes` when the stack runs MinIO (the `s3` profile); `dc` then
passes `--profile s3` to every command.

```bash
set -eu
WITH_MINIO=no
dc() {
  if [ "$WITH_MINIO" = yes ]; then set -- --profile s3 "$@"; fi
  docker compose -f docker-compose.selfhost.yml --env-file .env.selfhost "$@"
}
mkdir -p /var/backups/app
B=/var/backups/app/$(date +%Y%m%d-%H%M%S)
mkdir "$B"

dc stop app
trap 'dc start app' EXIT
dc exec -T db sh -c 'pg_dump -U postgres -d "$POSTGRES_DB" -Fc' > "$B/postgres.dump"
dc run --rm --no-deps -T --user root --entrypoint tar app -C /app/volumes/uploads -cf - . > "$B/uploads.tar"
if [ "$WITH_MINIO" = yes ]; then
  dc stop minio
  trap 'dc start minio app' EXIT
  sudo cp -a volumes/minio "$B/minio"
fi
cp .env.selfhost "$B/"
git rev-parse HEAD > "$B/commit"
```

The set's folder is named after the time to the second, and `mkdir "$B"` (without `-p`) fails when it already exists,
so a second run in the same second stops before `app` is stopped instead of writing into the first set.
The `trap` starts `app` (and `minio`) again when the script ends, also when a step fails, so a failed backup never
leaves the app offline. MinIO is copied in the same window as the database, so the files and the database come from
the same moment. MinIO runs as root, so its files belong to root and need `sudo`.

`$POSTGRES_DB` is expanded inside the `db` container, where it holds the database name the Compose file sets (the
project's name, such as `my_app`). `tar` runs in the app image (BusyBox `tar` in `node:22-alpine`), so nothing else is
needed on the host.

With an external S3 store, use the store's own versioning or replication.

`$B` holds the secrets next to the data. Keep the backup target as protected as the server.

## Restore

Restore onto the same project commit the set was taken from. A newer commit is an upgrade: `migrate` brings the
schema forward. An older one is not supported. On a new machine, first clone the project at the commit in
`$B/commit`.

The restore deletes nothing that is live until the set has been restored next to it. It checks the set first,
restores the database into a scratch database and the files into a scratch directory, and only then swaps them in.
What was live before is kept aside (the database `<name>_old`, the directory `.restore-old` in the `uploads` volume,
`volumes/minio.before-restore`, `.env.selfhost.before-restore`) until you remove it after checking the app.

```bash
set -eu
WITH_MINIO=no
dc() {
  if [ "$WITH_MINIO" = yes ]; then set -- --profile s3 "$@"; fi
  docker compose -f docker-compose.selfhost.yml --env-file .env.selfhost "$@"
}
B=/var/backups/app/<set>

test -s "$B/postgres.dump"
test -s "$B/.env.selfhost"
tar -tf "$B/uploads.tar" > /dev/null
test ! -e .env.selfhost.before-restore
if [ "$WITH_MINIO" = yes ]; then
  sudo test -d "$B/minio"
  test -n "$(sudo ls -A "$B/minio")"
  test ! -e volumes/minio.before-restore
fi

if [ -f .env.selfhost ]; then cp .env.selfhost .env.selfhost.before-restore; fi
cp "$B/.env.selfhost" .
if grep -q '^APP_IMAGE=.' .env.selfhost; then
  dc pull migrate app
  START=--no-build
else
  START=--build
fi
dc stop app
dc up -d --wait db

dc exec -T db sh -c 'dropdb -U postgres --if-exists "${POSTGRES_DB}_restore" && createdb -U postgres "${POSTGRES_DB}_restore"'
dc exec -T db sh -c 'pg_restore -U postgres -d "${POSTGRES_DB}_restore" --no-owner --single-transaction --exit-on-error' < "$B/postgres.dump"
dc run --rm --no-deps -T --user root --entrypoint sh app -c \
  'cd /app/volumes/uploads && rm -rf .restore-new && mkdir .restore-new && tar -C .restore-new -xf -' < "$B/uploads.tar"
if [ "$WITH_MINIO" = yes ]; then
  sudo rm -rf volumes/minio.restore-new
  mkdir -p volumes
  sudo cp -a "$B/minio" volumes/minio.restore-new
fi

dc exec -T db sh -c 'psql -U postgres -d postgres -v ON_ERROR_STOP=1 --single-transaction \
  -c "ALTER DATABASE $POSTGRES_DB RENAME TO ${POSTGRES_DB}_old" \
  -c "ALTER DATABASE ${POSTGRES_DB}_restore RENAME TO $POSTGRES_DB"'
dc run --rm --no-deps -T --user root --entrypoint sh app -c \
  'cd /app/volumes/uploads && mkdir .restore-old &&
   find . -mindepth 1 -maxdepth 1 ! -name .restore-new ! -name .restore-old -exec mv {} .restore-old/ \; &&
   find .restore-new -mindepth 1 -maxdepth 1 -exec mv {} . \; &&
   rmdir .restore-new && chown -R 1001:1001 /app/volumes/uploads'
if [ "$WITH_MINIO" = yes ]; then
  dc stop minio minio-init
  if [ -e volumes/minio ]; then sudo mv volumes/minio volumes/minio.before-restore; fi
  sudo mv volumes/minio.restore-new volumes/minio
fi

if ! dc up -d "$START" --wait; then
  dc stop app
  exit 1
fi
```

- The checks stop the script before anything changes when a part of the set is missing or empty: the dump,
  the environment, an `uploads.tar` that `tar` cannot list, or (`WITH_MINIO=yes`) a missing or empty `$B/minio`.
- `pg_restore --single-transaction --exit-on-error` restores the whole dump or nothing, into `<name>_restore`; a broken
  dump stops the script with the live database untouched. The two renames run in one transaction and fail while
  anything is still connected to the database, which is why `app` is stopped first.
- `.restore-new` and `<name>_restore` are scratch copies that a new run replaces. `.restore-old`, `<name>_old` and
  `volumes/minio.before-restore` and `.env.selfhost.before-restore` hold the live data from before a restore; when one
  is left from a run that stopped, the next run stops rather than overwrite it (`mkdir`, `ALTER DATABASE` and
  `test ! -e` fail). Look at it, put it back
  or remove it, then run again.
- `chown` gives the files to the `nextjs` user (UID 1001) the app runs as. The `uploads` volume is created by the
  first run when it is new.
- `POSTGRES_PASSWORD` comes from the saved `.env.selfhost`; a new `postgres-data` volume is initialised with it.
- When the saved `.env.selfhost` pins `APP_IMAGE` ([Deploying a published image](#deploying-a-published-image-in-the-self-hosted-stack)),
  the script pulls that image before it stops `app` and starts with `--no-build`. `migrate` and `app` have both
  `build: .` and `image: ${APP_IMAGE:-gato-project:local}`, so `--build` (or a `dc run` of a missing image) would build the
  checkout and tag the result with the pinned name. Without `APP_IMAGE` the stack builds from the checkout as at install.
- When the last start fails (`migrate` exits non-zero or `app` does not become healthy), the script stops `app` and
  exits 1, so a half-started app does not serve the restored data. Read `dc logs migrate app`; the data set aside stays
  where it is.
- With an external S3 store, restore the bucket with the store's own tools to the moment of the database dump before
  the last `dc up`.

If a step fails after `dc stop app`, `app` stays stopped and the live data is where it was or set aside as above.
A failed `dc pull` stops the script earlier, with `app` still running on the previous image. Either way the run
leaves `.env.selfhost.before-restore`, which stops the next run: put it back as `.env.selfhost` or remove it, fix the
cause and run the restore again from the start.

When the app is up, sign in and open a file uploaded before the backup. Then remove what the restore set aside:

```bash
dc exec -T db sh -c 'dropdb -U postgres "${POSTGRES_DB}_old"'
dc exec -T --user root app rm -rf /app/volumes/uploads/.restore-old
if [ "$WITH_MINIO" = yes ]; then sudo rm -rf volumes/minio.before-restore; fi
rm -f .env.selfhost.before-restore
```

Run it in the same shell as the restore, or define `dc` and `WITH_MINIO` again first.

## Upgrade

1. Back up ([Back up](#back-up)). This is the set a failed upgrade restores.
2. Move the project to the new GatoJS version in a development checkout, not on the server:
   `npm ci`, `npx gato update <version>`, resolve conflicts, create the migrations the new schema needs
   (`npx prisma migrate dev --name <name>`), run `npm run verify`, commit.
3. Compare the variables: a new line in `.env.selfhost.example` goes into `.env.selfhost` before the start.

   ```bash
   git diff <old commit> -- .env.selfhost.example
   ```

4. On the server, pull the commit and start:

   ```bash
   git pull
   dc up -d --build --wait
   ```

   `migrate` runs first and `app` starts only after it exits 0. If `migrate` fails, `up` stops with an error: read
   `dc logs migrate`, do not run `prisma migrate reset`, and restore the backup if the database is half-migrated.
   Whether the old `app` container keeps serving meanwhile has not been checked (not verified).

## Published images

Every project has `.github/workflows/docker-publish.yml`. It builds the `Dockerfile` natively on amd64 and arm64 and
pushes one multi-arch image to the GitHub Container Registry (GHCR) of the repository, so staging, production and a
rollback run the same tested image instead of a build on each host. The decision is
[ADR-67](adrs/67-projects-publish-their-own-multi-arch-image.md).

| Event                                                   | Tags on `ghcr.io/<owner>/<repo>`         |
| ------------------------------------------------------- | ---------------------------------------- |
| Push to `main`                                          | `edge`, `sha-<short commit>`             |
| Push of a tag `v1.2.3`                                  | `1.2.3`, `1.2`, `latest`                 |
| "Run workflow" (`workflow_dispatch`) without a version  | `edge` (on `main`), `sha-<short commit>` |
| "Run workflow" or `workflow_call` with `version: 1.2.3` | `1.2.3`, `1.2`, `latest`                 |

- The image name is the repository name in lower case (GHCR rejects upper case). Pull requests never publish.
- The workflow uses `GITHUB_TOKEN` only. Each platform image carries SBOM and provenance attestations
  (`sbom: true`, `provenance: mode=max`), and the multi-arch image gets a signed GitHub attestation, except in a
  private repository: GitHub signs attestations for private repositories only on Enterprise Cloud, so the step is
  skipped there.
- In the GatoJS repository, `release.yml` calls the workflow with the released version after semantic-release, because
  the release tag points at a `[skip ci]` commit and starts no workflow. `ghcr.io/webamigos/gatojs` is a demo image and
  the input of the egress check, not something a project deploys.

### Pulling the image on a host

A new package is listed under the repository's (or organization's) "Packages". If it is private, either make it
public in its "Package settings" ("Change visibility"), or log the host in with a token that can read it: a personal
access token (classic) with the `read:packages` scope.

```bash
echo "$GHCR_TOKEN" | docker login ghcr.io -u <github user> --password-stdin
```

### Deploying a published image in the self-hosted stack

`migrate` and `app` use `image: ${APP_IMAGE:-gato-project:local}`. Pin a version in `.env.selfhost` (the commented
`APP_IMAGE` line in `.env.selfhost.example`) and start without building:

```bash
# .env.selfhost
APP_IMAGE=ghcr.io/<owner>/<repo>:1.2.3
```

```bash
dc pull migrate app
dc up -d --wait --no-build
```

`migrate` still runs `prisma migrate deploy` from the new image before `app` starts. The server needs the project
checkout only for the Compose file and `.env.selfhost`; the `tools` profile (`admin:create`) still builds from it.
Pin an exact version (`1.2.3`), not `latest` or `edge`, so a restart never changes the code.

- **Upgrade:** back up ([Back up](#back-up)), change `APP_IMAGE` to the new version, then the two commands above.
- **Rollback:** set `APP_IMAGE` back to the previous version. Migrations only go forward: when the newer version
  migrated the database, restore the backup taken before the upgrade ([Restore](#restore)) together with the old
  version.

### Checking an image

```bash
docker buildx imagetools inspect ghcr.io/<owner>/<repo>:1.2.3
gh attestation verify oci://ghcr.io/<owner>/<repo>:1.2.3 --owner <owner>
```

The first lists `linux/amd64` and `linux/arm64`; the second checks the signed provenance (public repositories).

## Railway

Railway deprecated "Config as Code" (`railway.json`, `railway.toml`) in favour of
[Infrastructure as Code](https://docs.railway.com/infrastructure-as-code) (`.railway/railway.ts`, `railway config migrate`);
according to its [config as code](https://docs.railway.com/config-as-code) documentation, the files stop being read on
2027-01-01. GatoJS therefore ships no Railway config file (core 0.76.1 removed `railway.toml`): enter the
[service settings](#service-settings) below in the Railway dashboard, or write them in your own IaC file
([ADR-67](adrs/67-projects-publish-their-own-multi-arch-image.md)). Nothing in this section was deployed (not
verified); the [Railway guide](https://docs.gatojs.com/deployment/railway#first-deploy) has more detail on the
migration log and on accounts.

### Service settings

| Setting            | Value                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------- |
| Pre-deploy command | `node_modules/.bin/prisma migrate deploy`                                             |
| Healthcheck path   | `/api/healthcheck`                                                                    |
| Restart policy     | On failure, at most 3 retries                                                         |
| Builder            | Dockerfile (`Dockerfile`; the worker service: `docker/worker.Dockerfile`)             |
| Start command      | `node server.js` (what the image runs; empty works too)                               |
| Config file path   | empty; a path to `railway.json`/`railway.toml` can make Railway reject the deployment |

The pre-deploy command applies the committed migrations ([Requirements](#requirements)); without it the database
gets no tables.

### (a) Build from the repository (default)

1. Create a project with a PostgreSQL database service and a service connected to the GitHub repository. Railway
   builds the `Dockerfile` on every push to the connected branch.
2. Enter the [service settings](#service-settings) above.
3. Set the [variables](#variables).

### (b) Deploy the published image

1. Create the service from a Docker image: `ghcr.io/<owner>/<repo>:1.2.3`. For a private package, add registry
   credentials in the service's source settings (a GitHub user and a classic token with `read:packages`), or make the
   package public ([Pulling the image](#pulling-the-image-on-a-host)).
2. Enter the same [service settings](#service-settings) and [variables](#variables).
3. Deploy a new version by changing the image tag; roll back by setting the previous tag (with the database caveat
   from [Rollback](#deploying-a-published-image-in-the-self-hosted-stack)).

### Variables

- `DATABASE_URL`: a reference to the database service, `${{Postgres.DATABASE_URL}}`.
- `BETTER_AUTH_SECRET` (`openssl rand -base64 32`) and `APP_URL` (the `https://` domain from the service's networking
  settings).
- Mail: `EMAIL_FROM` plus `SMTP_HOST` (and its port, user and password) or `RESEND_API_KEY`, or `MAIL_PROVIDER=console`
  ([Mail](#mail)).
- Files (`uploads`): a Railway volume mounted at `/app/volumes/uploads` with `STORAGE_PROVIDER=local` and
  `STORAGE_LOCAL_PATH=/app/volumes/uploads` (one replica only), or `STORAGE_PROVIDER=s3` with a preset from the
  [preset table](https://docs.gatojs.com/deployment/file-storage#s3-presets) for more replicas.
- Module secrets such as `API_KEY_PEPPER` and `ENCRYPTION_MASTER_KEY`, generated as in [Install](#1-write-the-environment).
- `TARGET_ENV` per Railway environment: `staging` in a staging environment; production can keep the image's
  `production` ([Environment](#environment-target_env)).

### Jobs worker (`jobs`)

A project with the `jobs` module runs the worker as a second service in the same Railway project.

1. Add a Redis service to the project (Railway's Redis template).
2. Create a second service from the same repository. Set the Dockerfile path to `docker/worker.Dockerfile`, or deploy
   the published `ghcr.io/<owner>/<repo>-worker` image ([Published images](#published-images)). The publish workflow
   builds that image only when `docker/worker.Dockerfile` exists.
3. Give it the same variables as the web service (`DATABASE_URL`, `BETTER_AUTH_SECRET`, `TARGET_ENV`, module secrets;
   reference the web service's variables rather than copying them), plus `REDIS_URL` as a reference to the Redis service
   (`${{Redis.REDIS_URL}}`) and any `JOBS_*` settings you changed.
4. With `STORAGE_PROVIDER=s3` the worker needs the same `S3_*` variables as the web service, because the uploads orphan
   cleanup runs there. A local volume cannot be shared with the worker, so use `s3` when the `uploads` module is on.
5. Do not generate a public domain for the worker and do not attach a volume: it is stateless and reachable only on
   Railway's private network.
6. Health check path `/health`; the worker listens on `JOBS_WORKER_PORT` (default `3100`).
7. The dashboard (`JOBS_DASHBOARD_USER` and `JOBS_DASHBOARD_PASSWORD`) stays on the private network. Open it through
   `railway connect` or a private-network tunnel; never add a public domain to the worker service.

### First administrator

From a checkout of the project, with the Railway CLI linked to the service. `railway run` runs the script on your
machine with the service's variables, so it needs the database's public address:

```bash
railway run sh -c 'DATABASE_URL="$DATABASE_PUBLIC_URL" npm run admin:create -- --email admin@example.com'
```

`DATABASE_PUBLIC_URL` must be a variable of the app service (a reference to `${{Postgres.DATABASE_PUBLIC_URL}}`).

## Kubernetes (Helm)

The chart in `deploy/helm/gatojs` runs the same image on a cluster: a Deployment of the app, a Service on port 3000,
an optional Ingress, a PersistentVolumeClaim for uploads with local storage, and a Job that runs
`prisma migrate deploy` as a `pre-install,pre-upgrade` hook. The chart is named after the project; its values are
listed in `deploy/helm/gatojs/README.md`. PostgreSQL is not in the chart: use a managed database or one the cluster
already runs.

### 1. Build and push the image

The cluster pulls the image from a registry it can reach:

```bash
docker build -t registry.example.com/my-app:1.0.0 .
docker push registry.example.com/my-app:1.0.0
```

Build on the architecture of the nodes, or build both with `docker buildx build --platform linux/amd64,linux/arm64`.
A private registry needs a pull secret (`kubectl create secret docker-registry`) named in `image.pullSecrets`.

### 2. Create the Secret

Everything secret goes into one Secret that you create; the chart only reads it (`existingSecret`), so a
`helm upgrade` never rotates it. Generate the values with the commands in [Install](#install):

```bash
kubectl create namespace my-app
kubectl -n my-app create secret generic my-app-env \
  --from-literal=DATABASE_URL='postgresql://app:<password>@db.example.internal:5432/my_app' \
  --from-literal=BETTER_AUTH_SECRET="$(openssl rand -base64 32)" \
  --from-literal=SMTP_HOST=relay.example.internal
```

Add the mail credentials (`SMTP_USER` and `SMTP_PASS`, or `RESEND_API_KEY`) and the module secrets the project uses
(`API_KEY_PEPPER`, `ENCRYPTION_MASTER_KEY`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`). Keep a copy of the Secret with
your backups: losing `ENCRYPTION_MASTER_KEY` loses every encrypted value.

### 3. Install

Non-secret variables go in `env`, with the same names as in `.env.selfhost.example`. A values file keeps them in one
place:

```yaml
# my-app.values.yaml
image:
  repository: registry.example.com/my-app
  tag: "1.0.0"
existingSecret: my-app-env
env:
  APP_URL: https://app.example.com
  EMAIL_FROM: "My App <noreply@example.com>"
  MAIL_PROVIDER: smtp
  AUTH_PUBLIC_SIGNUP: "false"
  MULTI_ORG: "false"
  LOG_LEVEL: info
ingress:
  enabled: true
  className: nginx
  host: app.example.com
  tls:
    - secretName: app-example-com-tls
      hosts: [app.example.com]
```

```bash
helm install my-app deploy/helm/gatojs -n my-app -f my-app.values.yaml --wait
```

The migrate Job runs first; the Deployment is created only when it succeeds. A failed Job stays in the namespace
(`kubectl -n my-app logs job/my-app-migrate`) and the release is marked failed.

Storage:

- `storage.provider: local` (default): uploads on a `ReadWriteOnce` PVC at `/app/volumes/uploads`, one replica, and the
  Deployment uses the `Recreate` strategy, so an upgrade has a short gap. The chart refuses `replicaCount` above 1.
  Helm keeps the PVC after `helm uninstall`.
- `storage.provider: s3`: no PVC, any `replicaCount`, rolling updates. Set `S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION`
  and `S3_FORCE_PATH_STYLE` in `env` (the [preset table](https://docs.gatojs.com/deployment/file-storage#s3-presets)) and the keys in the Secret.
- More than one replica: set `REDIS_URL` in the Secret (not in `env`: chart `env` values are literal, so a password there is
  stored in plain text in the release). Put the complete authenticated URL in the Secret, for example
  `redis://:<password>@redis.example:6379`. Without it every replica counts sign-in
  attempts and API calls itself and the limits multiply by `replicaCount` ([Replicas and the auth rate limit](#replicas-and-the-auth-rate-limit)).

A staging release uses its own values file with `TARGET_ENV: staging` in `env`; the chart's default is `production`
([Environment](#environment-target_env)).

The chart sets `STORAGE_PROVIDER` and `STORAGE_LOCAL_PATH` itself; do not put them in `env`. The pod runs as UID 1001
(the `nextjs` user of the image), and `fsGroup: 1001` makes the PVC writable for it.

### 4. First administrator

The app image cannot run `admin:create` (no `tsx`, no `scripts/`). Run it from a checkout of the same commit with
`DATABASE_URL` pointing at the cluster's database, through `kubectl port-forward` when the database runs in the
cluster:

```bash
DATABASE_URL='postgresql://app:<password>@127.0.0.1:5432/my_app' npm run admin:create -- --email admin@example.com
```

### 5. Upgrade

1. Back up the database and, with local storage, the PVC (or rely on the bucket's own versioning with `s3`).
2. Update the project in a development checkout as in [Upgrade](#upgrade) steps 2 and 3, and add new variables to the
   values file or the Secret.
3. Build and push the new image with a new tag, then:

   ```bash
   helm upgrade my-app deploy/helm/gatojs -n my-app -f my-app.values.yaml --set image.tag=1.1.0 --wait
   ```

   The migrate Job runs with the new image before the Deployment changes. If it fails, the old pods keep serving
   the old code on the migrated part of the schema: read the Job's log, do not run `prisma migrate reset`, and
   restore the backup if the database is half-migrated. `helm rollback` rolls the Deployment back but not the
   database.

The chart is checked in CI by `.github/workflows/helm.yml`: `helm lint`, the helm-unittest cases in
`deploy/helm/gatojs/tests/`, and `kubeconform` on three renders (defaults, `s3` with two replicas, Ingress on).
Rendering and validation were verified 2026-11-26 with Helm 4.2.4, helm-unittest 1.2.1 and kubeconform 0.8.0
against Kubernetes 1.31; an install on a live cluster has not been run (not verified).

## Replicas and the auth rate limit

The sign-in rate limit of better-auth (3 attempts per 10 seconds per IP and path in production) is counted in the memory
of each app process. With two or more replicas and no `REDIS_URL`, the limit multiplies by the number of replicas.

- Set `REDIS_URL` (`redis://` or `rediss://`) and the replicas share one counter, kept in Redis under the prefix
  `gato:rate-limit:`. Redis is optional for the core; the `jobs` module requires it anyway.
- If Redis is unreachable the app does not fail: each replica falls back to its own in-process counter, and logs a
  warning at most once a minute.
- A single replica needs no Redis for this.
- Put the complete URL, password included, in `REDIS_URL` (`redis://:<password>@host:6379`). `REDIS_PASSWORD` is
  used only when the URL carries no password; a password in the URL wins.
- Counters are keyed per app: `gato:rate-limit:<project slug>:<ip>|<path>`, so several apps can share one Redis.

### API key limits and the call log

With the `api-keys` module, calls with an API key have two limits. They use the same Redis:

- **Per key:** 300 calls a minute. More get `429` with `Retry-After`.
- **Per address:** 60 calls a minute without a valid key. After that every call from the address gets `429` for up to a
  minute, also with a valid key. The proxy must pass the client address on
  ([Client IP behind a proxy](#client-ip-behind-a-proxy)).

Without `REDIS_URL` each replica counts alone, so N replicas allow up to N times these limits, and a restart clears the
counters. When Redis is down, calls still pass. A call waits at most 100 ms for an answer of Redis (up to 2 seconds while
the client loads after a start), then its replica counts in memory and tries Redis again after 5 seconds. The log says
`[RATE LIMIT] Redis failed, counting in this process`.

Both variables are optional. A value outside the range stops the start:

| Variable                    | Default | Range        | Meaning                                                                                                                                                |
| --------------------------- | ------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `API_RATE_LIMIT_PER_MINUTE` | 300     | 1 to 100,000 | Calls a minute per API key. There is no way to turn the limit off.                                                                                     |
| `CALL_LOG_RETENTION_DAYS`   | 30      | 1 to 365     | Days the log of API calls (`api_call_logs`) is kept. The app deletes older rows itself, but only when API calls come in: without calls, old rows stay. |

The table grows by at least 3 MB a day for a key with 10,000 calls a day. Rows are written about a second after the call: a
normal stop writes the rest, a crash loses them. The log line `[CALL LOG] Rows dropped` means that the database did not
accept them.

### Client IP behind a proxy

The sign-in limit is per client IP. better-auth reads it from `X-Forwarded-For` and trusts it only when the header holds a single
address or when `advanced.ipAddress.trustedProxies` lists the proxies that appended to it. The API limit per address
reads the address in the same way.

**The proxy must set `X-Forwarded-For`.** When the header is missing, Next.js fills in the address of the connection,
which is the address of the proxy. It looks like a normal client address, so no limit switches off and no warning is
logged. All callers then share one address:

- **API:** a stranger who makes 60 calls a minute without a valid key blocks every integration, also those with a valid
  key, for up to a minute, and can do it again.
- **Sign-in:** the 3 attempts per 10 seconds are for all users together.

When the header is there but holds no trustworthy address (it is empty, or it lists several addresses and
`trustedProxies` is not set):

- **API:** the limit per address is off, and the log says
  `[API] No trusted client address, the failure limit per address is off`, once per process. The limit per key still
  works.
- **Sign-in:** every request falls into one shared bucket (`no-trusted-ip`) per path, so unrelated users block each
  other, and a warning is logged.

What to configure:

- Make the reverse proxy or ingress replace `X-Forwarded-For` with the real client address (one value, never the
  client-supplied header appended to). The Caddy and nginx examples in [TLS](#tls) do this when clients connect to them
  directly.
- If a load balancer or another proxy is in front of your proxy, your proxy sees only that address. Pass the client
  address on, for example with `set_real_ip_from` and `real_ip_header` in nginx, or with the PROXY protocol.
- The app's port must be reachable only through the proxy, because a caller who reaches it directly can send any address
  in the header, and so avoid the limits per address or block the address of someone else.
- If your proxy appends to the chain, set `advanced.ipAddress.trustedProxies` (addresses or CIDR ranges of your
  proxies) in the better-auth configuration; the app does not expose it as an environment variable, so it is a
  project change to `src/shared/lib/auth/index.ts` (a Gato file: `gato eject` with a reason).

Check it after the first deploy, and after each change of the proxy:

1. From a machine that is not the server, call the API without a key:
   `curl -i https://app.example.com/api/v1/organization`. The answer is `401`.
2. Find the line `[API] Calls without a valid key` in the log of the app. It comes at most once a minute per address.
   Its `address` must be the address of that machine as the proxy sees it (of an IPv6 address only the first half is
   kept). The address of the proxy, `127.0.0.1` or a container gateway such as `172.18.0.1` means that all callers share
   one address, and `null` means that the header holds no trustworthy one.
3. Without the `api-keys` module, sign in from that machine and read `ip_address` of the newest row in the table
   `sessions` instead. An empty value means that there is no trustworthy address.
4. Look for "falling back to a single shared per-path bucket" in the log. It means that the sign-in limit has no
   trustworthy address.

## Prove nothing leaves the machine

The egress check runs this stack on a Docker network with no way out and fails if any container tries to leave it.
The rule it enforces is [ADR-66](adrs/66-the-app-calls-only-configured-endpoints-and-the-build-fetches-only-packages.md):
at runtime the app connects only to what you configured (database, mail relay, S3 endpoint, OpenTelemetry). It lives
in the GatoJS repository (`gato/egress-check`, not copied into projects) and runs in CI on pull requests that touch the
`Dockerfile`, this Compose file, `.env.selfhost.example`, the mailer, uploads, `packages/env` or the lockfile
(`.github/workflows/egress-check.yml`, legs `local` and `s3`).

Both legs (`--storage local` and `--storage s3`) ended with `no container tried to leave the network` on 2026-11-27,
on Docker Engine 24.0.2 with Compose v2.19.1 (macOS arm64) (verified 2026-11-27). The first `s3` run found MinIO
looking up `dl.min.io` (its update check); `MINIO_UPDATE: "off"` in the `uploads` fragment stopped it. The first
`local` run found a download failing with `TenantScopeError` in the production build, fixed separately. The DNS design
was checked on Docker 28.5.2 in a `docker:28-dind` container; the full run on Docker 28 is the CI job (not verified
locally).

### What it runs

1. While still online: builds the app image and its `builder` stage (`tools`) from the checkout, and a small check
   image (Alpine with `tcpdump` and `curl`).
2. Writes a temporary directory with a sealed copy of `docker-compose.selfhost.yml` and a `.env.selfhost` made from
   `.env.selfhost.example` with fresh secrets (every manifest variable with a `generate` kind), `MAIL_PROVIDER=smtp`,
   `SMTP_HOST=relay`, `SMTP_PORT=1025`. Nothing from your checkout's `.env` reaches it.
3. The sealed copy puts every service on one `internal: true` network with a fixed subnet, removes `build` and
   `ports`, and adds `relay` (mailpit, inside the network, standing in for your relay), `sink` (a resolver address
   inside the network that answers nothing), `canary` and `capture` (tcpdump on the network's bridge). Every service
   resolves names through the sink, so each lookup of a name that is not a container is a packet the capture sees.
4. Starts the capture first, then the canary, which looks up `egress-canary.invalid` and connects to `192.0.2.1:80`.
   If the capture did not see the canary, the run stops with
   `capture saw no canary attempt; refusing to report a clean result`: a capture that cannot see reports nothing,
   and that must not read as a pass.
5. Starts the stack (`up --wait`), creates an administrator with the `tools` profile, signs in, sends an invitation and
   finds it in the relay, uploads an image and downloads it, all over HTTP from a container on the network. It waits
   15 seconds for anything started in the background, then reads the capture.
6. Prints the verdict and removes the stack, its volumes, the images it built and the temporary directory.

### Run it on your own host

From a checkout of the GatoJS repository (or a project into which you copied `gato/egress-check`), with Docker and
Node.js 22:

```bash
npm ci --prefix gato/egress-check
npm run check --prefix gato/egress-check -- --storage local
npm run check --prefix gato/egress-check -- --storage s3
```

`--keep` leaves the stack, images and temporary directory for inspection (the run prints the Compose project name);
`--image <ref>` and `--tools-image <ref>` use prebuilt images instead of building; `--subnet <cidr>` picks another
subnet when `172.29.240.0/24` is taken; `--project <name>` names the Compose project. Run one leg at a time.

### Reading the result

A clean run ends with:

```text
no container tried to leave the network
```

A failing run exits 1 and names each container and what it asked for, a host name for a lookup or an address for a
connection:

```text
1 attempt to leave the network:
  gato-egress-local-app-1 (172.29.240.5) -> example.com (172.29.240.53:53)
```

Find which dependency made the call, turn it off with its own switch (an environment variable in the `Dockerfile`
or the Compose file, named after the host it stopped), and run the check again. A run that prints
`scenario did not complete: …` also exits 1: the stack did not do everything the check exercises, so a clean capture
covers only what ran.

The check covers runtime only: building the image still downloads npm packages and base images (decision 8.4 of the
self-hosting spec). It sees only what the scenario and the containers' start do; a feature with its own outbound path
needs a step in `gato/egress-check/src/scenario.ts`.
