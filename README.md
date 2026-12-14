# Gato Project

Aplikacja Next.js zbudowana na **GatoJS**: logowanie i zaproszenia (better-auth), organizacje
(`MULTI_ORG`), zarządzanie użytkownikami, konto, dashboard i moduły z rejestru `.gato/state.json`.

Stos: Next.js 16 · React 19 · TypeScript · Tailwind v4 · shadcn/ui (base-ui) · Prisma 7 + PostgreSQL ·
better-auth · next-intl (pl/en) · Vitest · Playwright. Node 22 (`.nvmrc`).

Dokumentacja: https://docs.gatojs.com. Opisuje najnowszą wersję GatoJS; wersję projektu podaje `.gato/state.json`.

## Start

Wymagania: Node 22, npm, Docker.

```bash
npm install
cp .env.example .env
docker compose up -d
npx prisma migrate dev --name init
npm run admin:create -- --email <email>
npm run dev
```

Jedna komenda zamiast powyższych kroków: `npm run dev:local` (własny projekt Compose, wolne porty, schemat bazy i aplikacja).

1. `cp .env.example .env` — ustaw `BETTER_AUTH_SECRET` (min. 32 znaki, np. `openssl rand -base64 32`).
   Zrób to przed `docker compose up -d`, bo Compose czyta z `.env` porty (`DB_PORT`, `MAILPIT_UI_PORT`, `MAILPIT_SMTP_PORT`).
2. `docker compose up -d` — PostgreSQL 16 (`localhost:5432`) i mailpit (UI `http://localhost:8025`, SMTP `localhost:1025`).
   Zajęty port zmienisz przez `DB_PORT`, `MAILPIT_UI_PORT`, `MAILPIT_SMTP_PORT` (wtedy popraw też `DATABASE_URL` / `SMTP_URL` w `.env`).
   Na macOS kontener startuje także przy lokalnym Postgresie na `127.0.0.1:5432`, a `localhost:5432` trafia wtedy do lokalnego serwera;
   `npm create gato-app` sam przenosi zajęte porty i zapisuje je w `.env`.
3. `npx prisma migrate dev --name init` — tworzy pierwszą migrację i schemat bazy. Projekt nie zawiera gotowych migracji: zacommituj katalog `prisma/migrations`,
   bo `npx prisma migrate deploy` (Railway, usługa `migrate` w self-hostingu) tylko stosuje istniejące migracje i bez nich zgłasza "No pending migrations".
4. `npm run admin:create -- --email <email>` — tworzy administratora i pierwszą organizację.
   Bez `--password` hasło jest generowane i wypisywane raz. Opcje: `--password`, `--name`, `--org-name`, `--yes`,
   `--role admin|superadmin` (domyślnie `admin`; `superadmin` to konto serwisowe Web Amigos). Skrypt nigdy nie obniża roli.
5. `npm run dev` — aplikacja na `http://localhost:3000`. Otwieraj ją pod adresem z `APP_URL`: `127.0.0.1` to inny origin i logowanie
   kończy się wtedy `403 INVALID_ORIGIN`. Maile (zaproszenia, reset hasła) zobaczysz w mailpit.

## Zmienne środowiskowe

| Zmienna                         | Opis                                                                    |
| ------------------------------- | ----------------------------------------------------------------------- |
| `DATABASE_URL`                  | Połączenie z PostgreSQL                                                 |
| `BETTER_AUTH_SECRET`            | Sekret better-auth, min. 32 znaki                                       |
| `APP_URL`                       | Publiczny adres aplikacji (better-auth, linki w mailach)                |
| `MAIL_PROVIDER`                 | `smtp`, `resend` albo `console`; puste: wykrywanie z danych poniżej     |
| `RESEND_API_KEY`                | Klucz Resend                                                            |
| `SMTP_URL`                      | SMTP (dev/e2e: mailpit); ma pierwszeństwo przed Resend                  |
| `SMTP_HOST`, `SMTP_PORT`, …     | Własny serwer SMTP (zamiast `SMTP_URL`); produkcja wymaga dostawcy      |
| `EMAIL_FROM`                    | Nadawca maili                                                           |
| `AUTH_PUBLIC_SIGNUP`            | `true` — publiczna rejestracja; domyślnie `false` (tylko z zaproszenia) |
| `MULTI_ORG`                     | `true` — wiele organizacji i `OrgSwitcher`; domyślnie `false`           |
| `ADMIN_IMPERSONATION`           | `true` — admin klienta może podszyć się pod zwykłego użytkownika        |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Domyślne wartości dla `admin:create` (opcjonalne)                       |
| `LOG_LEVEL`                     | Poziom logowania: `debug`, `info` (domyślny), `warn`, `error`, `silent` |
| `LOG_FORMAT`                    | Wyjście logów: `pretty`, `json` lub `none` (domyślnie JSON na stdout)   |
| `OTEL_EXPORTER_OTLP_ENDPOINT`   | Eksport logów OpenTelemetry (opcjonalne)                                |

Zmienne modułów są dopisywane przez `gato generate` w regionie `# gato:modules:start/end` pliku `.env.example`.

## Komendy

```bash
npm run verify        # lint, typecheck, testy, build, turbo (zadania `test` i `typecheck` w workspace; bez pakietów nic nie robi) oraz testy hooków
npm test              # Vitest
npm run test:e2e      # build + Playwright (wymaga docker compose up -d)
npm run gato -- generate   # odśwież pliki generowane przez gato
```

### E2E

`npm run test:e2e` buduje aplikację i uruchamia dwa serwery standalone (`node .next/standalone/server.js`) z różnym env:

- projekt `core-auth` — port `E2E_CORE_PORT` (3000), `MULTI_ORG=false`, `AUTH_PUBLIC_SIGNUP=false`;
- projekt `multi-org` — port `E2E_MULTI_ORG_PORT` (3001), `MULTI_ORG=true`, `AUTH_PUBLIC_SIGNUP=true`.

`globalSetup` **czyści bazę** wskazaną przez `DATABASE_URL` (domyślnie `postgresql://postgres:postgres@localhost:${DB_PORT:-5432}/gato_project_e2e`),
uruchamia `admin:create --yes` i czyści skrzynkę mailpit (`MAILPIT_URL`, domyślnie `http://localhost:8025`).
Reset odbywa się tylko wtedy, gdy nazwa bazy kończy się na `_e2e` — inaczej `globalSetup` przerywa test.
`docker compose up -d` uruchamia tylko serwer Postgres (i mailpit) — nie zakłada bazy `gato_project_e2e`.
Tworzy ją Prisma (`prisma db push` / `prisma migrate reset`) przy pierwszym uruchomieniu `globalSetup`:

```bash
docker compose up -d
npm run test:e2e
```

## Railway

1. Utwórz projekt z usługą PostgreSQL i usługą aplikacji z tego repozytorium. Build: `Dockerfile` (`railway.toml`).
2. Ustaw zmienne: `DATABASE_URL` (referencja do Postgresa), `BETTER_AUTH_SECRET`, `APP_URL`
   (publiczny adres), `RESEND_API_KEY`, `EMAIL_FROM`, `AUTH_PUBLIC_SIGNUP`, `MULTI_ORG`.
3. Zacommituj katalog `prisma/migrations` — przed każdym wdrożeniem Railway uruchamia `node_modules/.bin/prisma migrate deploy`.
   Healthcheck: `/api/healthcheck`.
4. Po pierwszym wdrożeniu utwórz administratora:

   ```bash
   railway run npm run admin:create -- --email <email>
   ```

   `railway run` uruchamia skrypt **na Twoim komputerze** ze zmiennymi z Railway, więc `DATABASE_URL` musi być
   osiągalny z zewnątrz (publiczny URL Postgresa, np. `DATABASE_PUBLIC_URL`), a nie wewnętrzny adres `*.railway.internal`:

   ```bash
   railway run sh -c 'DATABASE_URL="$DATABASE_PUBLIC_URL" npm run admin:create -- --email <email>'
   ```

5. Konta przy przekazaniu aplikacji: Web Amigos dostaje `--role superadmin`, zleceniodawca domyślne `admin`.
   Konta superadmina może zmienić lub usunąć tylko superadmin, więc po okresie wsparcia usuwamy je sami.

## Moduły GatoJS

```bash
npm run gato -- list                       # zainstalowane moduły i dostępne w GatoJS
npm run gato -- add <moduł>                # dodaj moduł z GatoJS
npm run gato -- remove <moduł> [--force]   # usuń moduł (--force: także pliki zmienione lokalnie)
```

- `add` i `list` pobierają GatoJS z repozytorium `webamigos/gatojs`, więc wymagają dostępu do niego (zalogowany `git`). Źródło można zmienić opcją `--source <url|ścieżka>` albo zmienną `GATO_SOURCE`: dozwolone są `https://`, `ssh://`, `file://`, `git@` i ścieżka lokalna.
- `add` i `remove` domyślnie uruchamiają `npm install`; opcja `--no-install` to pomija.
- Po `add` i `remove` zmienia się schemat bazy: utwórz i zacommituj migrację (`npx prisma migrate dev --name <nazwa>`).
- Moduły z usługami wymagają osobnego profilu lub dodatkowego procesu:
  - jeśli masz moduł `storage` z magazynem S3, uruchom `docker compose --profile s3 up -d`;
  - jeśli masz moduł `jobs`, worker działa jako osobny proces: zbuduj go skryptem `worker:build` i uruchom skryptem `worker:start` w drugim terminalu (oba skrypty są w `package.json` modułu); strona administratora to `/admin/jobs` (globalny admin), a `npm run gato -- doctor --jobs` sprawdza Redisa i workera. Szczegóły: https://docs.gatojs.com/modules/jobs
- Moduły projektu (funkcje napisane w projekcie) są w `projectModules` w `.gato/state.json`; `remove` ich nie usuwa.

## GatoJS

Kod rdzenia i modułów pochodzi z GatoJS (`.gato/state.json`); poprawki ogólne zgłaszaj do repo `webamigos/gatojs`.
