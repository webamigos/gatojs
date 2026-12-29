# gato/CLAUDE.md

`gato/` to katalog tego repozytorium (pliki tylko GatoJS); `.gato/` to katalog projektu (stan i bundel). Zasady dla plików tylko GatoJS (`gato/`, pakiety narzędzi `packages/gato-cli` i `packages/create-gato-app`). Nie trafiają do projektów (`.dockerignore`, własny workflow).

## Bramka GatoJS

- `npm run verify --prefix packages/gato-cli` (lint → typecheck → testy → build bundla); w CI job `cli` w `.github/workflows/gatojs.yml`.
- Instalacja: `npm ci` w korzeniu (CLI to workspace, wspólny `package-lock.json`); nowe zależności CLI:
  `npx -y npm@11.21.1 install <pakiet> --workspace gato-cli`.
- Mutacje CLI: `npm run test:mutation:task --prefix packages/gato-cli -- <pliki>` i `npm run test:mutation:gate --prefix packages/gato-cli`;
  wpisy do `packages/gato-cli/mutation-gate.json` dopisuje człowiek.

## Bundel CLI

- Po każdej zmianie w `packages/gato-cli/src` uruchom `npm run build --prefix packages/gato-cli` i zacommituj `.gato/bin/gato.mjs` razem ze zmianą.
- Projekt uruchamia CLI jako `npx gato <komenda>` po `npm install`, a bez `node_modules` jako `node .gato/bin/gato.mjs <komenda>`; bez budowania.
- W tym repozytorium `npm install`/`npm ci` uruchamia `prepare` (`link-workspace-bin.mjs`; npm 10 także z `--ignore-scripts`): zapisuje `dist/gato.mjs`
  jako przekierowanie do zacommitowanego bundla, więc `npx gato` działa; po `npm run build` w `dist` jest prawdziwy build npm do następnej instalacji.
- CI sprawdza `git diff --exit-code -- .gato/bin/gato.mjs`: nieaktualny bundel zatrzymuje job.
- Ten sam build tworzy `packages/gato-cli/dist/gato.mjs` (pakiet npm `gato-cli`, komenda `gato`; nie commitujemy go). Bundle różnią się
  tylko w `create` (źródło GatoJS i wpis `gato-cli` w `devDependencies`); wersja z `packages/gato-cli/package.json` jest wbudowana w oba. Job `cli-package` w `gatojs.yml` pakuje CLI
  (`npm pack`) i uruchamia `gato` z tarballa. Publikacja: `packages/gato-cli/README.md` („Publishing”).

## create-gato-app

- Bramka: `npm run verify --prefix packages/create-gato-app` (lint → typecheck → testy → build `dist/`); w CI job
  `create-gato-app` w `.github/workflows/packages.yml`. Mutacje: `npm run test:mutation:task --prefix packages/create-gato-app -- <pliki>`.
- `create-gato-app` zależy od `gato-cli` w dokładnej wersji (bez zakresu) i uruchamia jego `dist/gato.mjs create`;
  pin musi równać się `version` w `packages/gato-cli/package.json` (test `package.test.ts` i CI). Podbijasz `gato-cli` →
  podbij pin w tym samym PR. Eksport biblioteczny `createProject` z `gato-cli` może później zastąpić uruchamianie bina.
- Smoke test na spakowanych tarballach (nigdy z rejestru): `SMOKE_INSTALL=1 bash packages/create-gato-app/scripts/smoke-pack.sh "$PWD"`;
  w CI job `smoke` w `packages.yml`. `npm pack --pack-destination` nie tworzy katalogu: utwórz go wcześniej.

## Publikacja na npm (`gato-cli`, `create-gato-app`)

- Workflow `.github/workflows/publish-packages.yml` publikuje na tag ustawiony przez człowieka: `gato-cli@<x.y.z>` albo
  `create-gato-app@<x.y.z>`, przez npm trusted publishing (OIDC, bez sekretu `NPM_TOKEN`) z `--provenance`. Tag musi
  wskazywać commit na `main`, w którym `version` pakietu równa się wersji z tagu.
- Workflow publikuje przez `npm stage publish` (staged), bo trusted publisher pakietu ma uprawnienie „npm stage publish”;
  zwykłe `npm publish` z OIDC kończy się 403 „OIDC permission denied for this action”.
- Tag nie może wskazywać commitu wydania `chore(release): … [skip ci]`: GitHub nie uruchamia wtedy workflow. Wskaż commit
  merge'a PR z daną wersją pakietu (`git tag gato-cli@<v> <sha> && git push origin gato-cli@<v>`).
- **Kolejność:** gdy zmieniają się oba, najpierw `gato-cli` (tag, publikacja, zatwierdzenie na npmjs.com), dopiero potem
  `create-gato-app`. Workflow odmawia publikacji `create-gato-app`, dopóki przypięta wersja `gato-cli` nie jest dostępna
  w rejestrze.
- **Wydanie GatoJS czeka na oba pakiety** ([ADR-119](../docs/adrs/119-a-gatojs-release-waits-until-its-packages-are-on-npm.md)):
  merge → tagi → zatwierdzenia na npmjs.com → GatoJS wydaje się samo. Dopóki npm nie ma wersji `gato-cli`
  i `create-gato-app` z `main`, `release.yml` nie wydaje niczego, także pilnych poprawek; ostrzeżenie „Release held”
  w runie podaje brakujące tagi. Sprawdza ponownie co 15 minut, a od razu po „Run workflow”. Wyjście z blokady:
  zatwierdź pakiet albo cofnij zmianę jego wersji.
- **Staged publishing** (konto Patryka): publikacja czeka na zatwierdzenie na npmjs.com, a do tego czasu rejestr serwuje
  tylko zaślepkę `0.0.0-stage`. Runbook wydania:
  1. Push tagu → job `publish` publikuje wersję (staged).
  2. Patryk zatwierdza ją na npmjs.com: menu profilu → „Staged Packages”
     (`https://www.npmjs.com/settings/<login>/staged-packages`) → wersja → „Approve”. Albo w terminalu z npm 11:
     `npx --yes npm@11 stage approve <staged-id>` (id jest w logu joba `publish`: „staged with id …”). Wersja zatwierdzona
     w przeglądarce znika z listy, więc `stage approve` zwraca potem 404.
     Zaraz po publikacji npm automatycznie sprawdza paczkę (żółta ramka „Validating”, przycisk „Approve”
     nieaktywny); zatwierdzenie jest możliwe dopiero po kilku minutach.
  3. Job `confirm` czeka do 10 minut, aż `npm view <pakiet>@<v> version` zwróci `<v>`, a `dist-tags.latest` wskaże `<v>`.
     Po dłuższym czasie: „Re-run failed jobs” albo ręcznie „Run workflow” z polem `tag` (np. `gato-cli@0.2.0`).
  - Publikacja przez trusted publishing jest staged (sprawdzone przy `gato-cli` 0.2.2 i `create-gato-app` 0.1.1,
    2026-11-23). Gdy zatwierdzenie przyjdzie po 10 minutach, job `confirm` pada: uruchom ręcznie „Run workflow”
    z polem `tag`.
  - Zaślepka `0.0.0-stage` zostaje na liście wersji; `latest` przechodzi na pierwsze prawdziwe wydanie.
- **Jednorazowa konfiguracja na npmjs.com** (Patryk, dla `gato-cli` i dla `create-gato-app`):
  1. npmjs.com → zaloguj się → avatar → „Packages” → pakiet → „Settings”.
  2. Sekcja „Trusted Publisher” → „GitHub Actions”: Organization or user `webamigos`, Repository `gatojs`,
     Workflow filename `publish-packages.yml`, Environment puste → zapisz („Set up connection”).
  3. Po pierwszej udanej publikacji z CI: w „Publishing access” wybierz „Require two-factor authentication and disallow
     tokens”, żeby publikować dało się tylko z workflow albo z 2FA.
  4. Drugi właściciel obu nazw (decyzja Patryka), żeby zatwierdzenie nie zależało od jednego konta:
     `npm owner add <login> gato-cli` i `npm owner add <login> create-gato-app`.

## Moduły i manifest

- Zmieniasz pliki modułu: podbij jego `version` w manifeście (`gato/modules/<x>.json`).
- Zmieniasz kontrakt, który czyta CLI (schemat `.gato/state.json` albo manifestu, regiony `gato:*`, układ plików generowanych,
  słownik hashy jak `managed`/`seed`): podbij `gatoFormat` w `gato/gato.json` i dopisz nową wartość do `SUPPORTED_GATO_FORMATS`
  w `packages/gato-cli/src/source/format.ts` ([ADR-59](../docs/adrs/59-gato-files-are-protected-and-ejected-with-a-reason.md)).
  Projekt bez pola to format 1. Wypełnienie listy (`seedFiles`, `managedFiles`) nie zmienia formatu.
- Plik, który projekt dostaje raz i potem zmienia jak własny (`README.md`, `src/theme.css`), to wpis w `seedFiles`
  w `gato/gato.json` (hash `"seed"`: `gato update`, `doctor --files` i hook `protect-gato-files.mjs` go pomijają), nigdy wyjątek
  w ochronie plików. Plik nadal potrzebuje właściciela w `files` modułu.
- Projects edit `.env.example` and `.env.selfhost.example` (`managedFiles`, [ADR-31](../docs/adrs/31-file-hashes-ignore-region-content-and-generated-files-have-no-owner.md)). Do not add a new variable
  directly next to `MULTI_ORG` or `AUTH_PUBLIC_SIGNUP`, which projects change most often: `gato update` reports a change on a neighbouring
  line as a merge conflict. A test that pins a shipped value goes to `scripts/gato/__tests__/`, never to a test that projects get.
- Moduł GatoJS nie zmienia plików rdzenia w swoich commitach. Zmianę rdzenia, której moduł wymaga (szew w `src/shared/`,
  `src/test/integration/setup-env.ts`, `e2e/env.ts`, `mutation-gate.json`, `stryker.integration.config.json`), rób
  osobnym commitem z podbiciem `version` w `gato/modules/core.json`; projekt dostaje ją z rdzeniem także bez modułu.
- `gato/modules/*.json` opisują moduły (pliki, schemat, env); `gato/gato.json` opisuje stan GatoJS. Oba są źródłem dla generatora i projektów.

## Dependabot PRs

- Dependabot updates `package.json` and `package-lock.json` only, but the module manifests pin the same versions, so the
  ownership check (`dependencyMismatch`) and the `state sync` diff stay red until the manifests follow.
- Fix on the PR branch: `npm ci && npx tsx scripts/gato/sync-manifest-deps.ts`, then
  `git commit -am "chore(kit): sync manifests with the dependency bumps"` and push. The script copies every root version
  into the owning manifest (same section), bumps each changed module's `version` by a patch once, then runs
  `gato generate` and `gato state sync`. A second run changes nothing.
- The bump is decided against `git merge-base origin/main HEAD` (`--base <ref>` for another base): a module whose
  `version` already differs from the merge base is not bumped again. A workspace package a module owns
  (`packages/env/**`, `packages/observability/**` in core) bumps its owner when its dependency pins changed; the script
  never edits workspace `package.json` files and warns when one still pins the old version.
- CI: job `dependabot-manifests` in `gatojs.yml` runs `--check` on PRs opened by `dependabot[bot]` and prints the exact
  command. It is read-only on purpose: no write-back, no secret, `npm ci --ignore-scripts`.
- The script lives in `scripts/gato/` (GatoJS-only, `gatoOnly` in `gato/gato.json`) and has no root `npm run` entry, because the
  root `package.json` is copied into projects.

## Składanie i wydanie

- Job `assemble` w `.github/workflows/gatojs.yml` składa projekt z GatoJS (`gato create`) dla każdej kombinacji modułów z macierzy `combo` i uruchamia w nim `verify`, testy integracyjne oraz `docker build`. Nowy moduł kitu dopisz do macierzy.
- Workflow `.github/workflows/docker-platforms.yml` buduje obraz z `Dockerfile` natywnie na amd64 (`ubuntu-latest`) i arm64 (`ubuntu-24.04-arm`) i uruchamia w nim `prisma --version`, bo silniki Prismy są per architektura. Zmiana `Dockerfile`, `.dockerignore` albo zależności go uruchamia.
- Egress check ([ADR-66](../docs/adrs/66-the-app-calls-only-configured-endpoints-and-the-build-fetches-only-packages.md)):
  paczka `gato/egress-check/` (nie workspace; `npm ci --prefix gato/egress-check`, testy `npm test --prefix gato/egress-check`,
  typy `npm run typecheck --prefix gato/egress-check`). Lokalnie: `npm run check --prefix gato/egress-check -- --storage local`
  (albo `s3`); buduje obraz z checkoutu, uruchamia `docker-compose.selfhost.yml` w sieci `internal: true` we własnym
  projekcie Compose z katalogu tymczasowego i kończy się kodem 1, gdy któryś kontener próbował wyjść z sieci. `--keep`
  zostawia stos, `--image`/`--tools-image` używają gotowych obrazów. CI: `.github/workflows/egress-check.yml` na PR-ach,
  które zmieniają `Dockerfile`, `docker-compose.selfhost.yml`, `.env.selfhost.example`, mailer, `src/features/uploads/**`,
  `packages/env/**`, `package-lock.json` albo sam check, oraz ręcznie (`workflow_dispatch`); dwie nogi: `local` i `s3`.
- Przykład usługi `gato/examples/service/` (Python, FastAPI): pliki, które przewodnik „external backend” każe skopiować.
  Testy: `npm run test:python --prefix gato/examples/service` i `npm run test:client --prefix gato/examples/service`
  (potrzebne `uv`; job `service-example` w `gatojs.yml`). Po zmianie plików zaktualizuj przewodnik w `gatojs-docs`.
- Fixture modułu projektu (`packages/gato-cli/src/__tests__/fixtures/project-module/`) jest używane przez `assemble`; zmiana kontraktu `projectModules` wymaga jego aktualizacji.
- Fixture `invoices` (`packages/gato-cli/src/__tests__/fixtures/invoices-module/`, manifest w `manifest.json`) to test kontraktu punktów rozszerzeń: `assemble` dla kombinacji `uploads` i `all` kopiuje go do projektu, uruchamia `generate`, migrację, `doctor --files` (bez zmienionych plików Gato), testy jednostkowe i integracyjne fixture'u oraz `build`. Zmiana albo usunięcie klucza `stable`, którego używa (`dashboard.sections`, `uploads.delete`, `organizations.member-removed`, `dashboard.home`), wymaga aktualizacji fixture'u w tym samym PR.
- Fixture `people` (`packages/gato-cli/src/__tests__/fixtures/people-module/`) adds one `users.table.columns` column and one `users.table.row-actions` action; `scripts/gato/ci/assemble-fixtures.sh` copies it into a generated project and runs its test there. Update it when either slot, its props or the props of `UsersManager` change.
- Wydanie robi semantic-release (`.github/workflows/release.yml`, paczka `gato/release/`, [ADR-54](../docs/adrs/54-kit-releases-are-cut-by-semantic-release.md)) z Conventional Commits przy pushu na `main`, gdy npm ma już wersje obu pakietów (sprawdza `gato/release/npm-ready.mjs`, [ADR-119](../docs/adrs/119-a-gatojs-release-waits-until-its-packages-are-on-npm.md)): `feat` → minor, `fix`/`perf` → patch, breaking poniżej 1.0 → minor, `[no release]` w temacie → bez wydania. Zapisuje wersję w `gato/gato.json`, uruchamia `state sync`, commituje `chore(release): <wersja> [skip ci]` i ustawia tag `v<wersja>` na tym commicie.
- After a release, `release.yml` runs `scripts/gato/release-body-cli.ts`, which removes false "closes" from the GitHub Release and adds the changed module and tool versions and the docs release notes link; `gato/release/closing-references.mjs` keeps only references that follow a closing keyword (`closes`, `fixes`, `resolves`) in the semantic-release notes.
- A pull request with a breaking change adds an entry with `"release": "next"` (`module`, `change`, `action`) to `gato/breaking-changes.json`; `gato update` prints it, and the release writes the number
  ([ADR-121](../docs/adrs/121-breaking-changes-are-entries-in-one-file-that-gato-update-reads-from-the-target.md)). The `Breaking change note` workflow checks it: any line of the pull request text that starts with the words of the footer counts, also after GitHub wraps the text at 72 characters.
- Po wydaniu `release.yml` wywołuje `.github/workflows/docker-publish.yml` (`workflow_call`) z wydaną wersją i publikuje obraz `ghcr.io/webamigos/gatojs` (`X.Y.Z`, `X.Y`, `latest`); sam tag `v<wersja>` niczego nie uruchamia, bo wskazuje commit `[skip ci]` ([ADR-67](../docs/adrs/67-projects-publish-their-own-multi-arch-image.md)).
- `version` w `gato/gato.json` (i `gatoVersion` w `.gato/state.json`) zmienia tylko wydanie; nie edytuj ich ręcznie. `version` zmienionych modułów w `gato/modules/*.json` podbijasz ręcznie, potem `npx gato state sync`.
- Paczka `gato/release/`: `npm ci --prefix gato/release`, testy `npm test --prefix gato/release` (job `release-scripts` w `gatojs.yml`). Nie dodawaj semantic-release do root `package.json`: trafiłby do projektów.
- Opis dla użytkowników CLI: `gato/README.md`.

## Agent skills

### Layout

Skills shipped to projects live in `.agents/skills/<name>/SKILL.md` (owned by `core`, read natively by Codex and Cursor).
`.claude/skills/<name>` is a git-ignored link created by `npx gato skills link`, `generate` and `postinstall`
([ADR-72](../docs/adrs/72-project-skills-live-in-agents-skills-and-claude-gets-links.md)). Edit skills only in `.agents/skills/`.

### Issue tracker

Issues live in GitHub Issues of `webamigos/gatojs` (`gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

Default roles: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` at the root (created lazily), decisions as ADR files in `docs/adrs/` (ADR-01 to ADR-52 are the former D01–D52 log; new ones continue from ADR-53). See `docs/agents/domain.md`.

## Decisions and lessons

- A new decision is an ADR file in `docs/adrs/NN-<decision-as-a-title>.md`, in English, from `docs/adrs/TEMPLATE.md`, with the next free number. Format and numbering: `docs/adrs/README.md`.
- Before nontrivial work, skim the titles in `docs/lessons.md` for the area you touch and read the matching lessons.
- After a nontrivial correction or a non-obvious gotcha, add or extend a lesson in `docs/lessons/` and its line in `docs/lessons.md` (format in that file).

- One mutation ratchet step (a stricter gate in one small PR): skill `gato-ratchet` (`.agents/skills/gato-ratchet/SKILL.md`, `gatoOnly`), `npx tsx scripts/gato/ratchet.ts`; ADR-90.
