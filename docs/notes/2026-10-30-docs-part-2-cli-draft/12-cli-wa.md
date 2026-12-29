# The `wa` CLI: creating a project and modules

After reading this you will know:

- how to set up a new project from the kit with `wa create` and what happens, step by step, during assembly;
- how to add, remove and list kit modules in an existing project (`wa add`, `wa remove`, `wa list`);
- where the CLI gets the kit code from and why the kit version must match the project's version;
- what protects the project from a partly executed command and what the CLI does not protect against;
- how to read the CLI's error messages.

Verified against the code: 5b2d308, 2026-10-29

Sources:

- `kit/cli/src/bin.ts`
- `kit/cli/src/args.ts`
- `kit/cli/src/commands/create.ts`
- `kit/cli/src/commands/add.ts`
- `kit/cli/src/commands/remove.ts`
- `kit/cli/src/commands/list.ts`
- `kit/cli/src/assemble/` (copying, hashes, placeholders, `package.json`, project names, module dependencies)
- `kit/cli/src/kit/source.ts`
- `kit/cli/src/kit/files.ts`
- `kit/cli/src/kit/kit-config.ts`
- `kit/cli/src/manifest/kit-state.ts`
- `kit/cli/src/process/prompter.ts`
- `kit/cli/src/process/runner.ts`
- `kit/cli/src/commands/__tests__/` (command tests)
- `kit/kit.json`
- `kit/modules/core.json`
- `kit/README.md`
- `package.json`

This file describes the CLI from the point of view of a person who sets up a project or changes its set of modules. How the manifests, `kit/kit.json`, the hashes and the CLI bundle are built, and how to develop the CLI itself, is described in [12b-gatojs-development.md](12b-gatojs-development.md). The `wa generate` command is described in [02b-rejestr-i-generator.md](02b-rejestr-i-generator.md#wa-generate). The terms module, feature, manifest and module registry are explained in the [glossary](README.md#slownik).

"(verified)" here means that the behaviour was confirmed by running the `.wa/bin/wa.mjs` bundle from the commit in the header on a copy of the kit or on the `kit/cli/src/__tests__/fixtures/kit` fixture saved as a git repository in a temporary directory.

<a id="komendy"></a>

## Commands at a glance

The CLI is a single file, `.wa/bin/wa.mjs`, stored in the kit repository and in every project. In a project it is run by the `wa` script from `package.json` (`node .wa/bin/wa.mjs`), so you call every command as `npm run wa -- <komenda>`. Outside a project, when setting up a new one, you run the bundle directly from a kit clone: `node <klon>/.wa/bin/wa.mjs create <katalog>`.

| Command | Where | What it does |
| --- | --- | --- |
| `wa create <katalog> [opcje]` | from a kit clone | Assembles a new project: the core and the chosen modules ([wa create](#wa-create)). |
| `wa add <moduł> [--kit <źródło>] [--no-install]` | in a project | Copies the files of a kit module and of the modules it requires ([wa add](#wa-add)). |
| `wa remove <moduł> [--force] [--no-install]` | in a project | Removes the files of a kit module and its npm dependencies ([wa remove](#wa-remove)). |
| `wa list [--kit <źródło>]` | in a project | Lists the installed modules, the modules available in the kit and the project modules ([wa list](#wa-list)). |
| `wa generate` | in a project and in the kit | Refreshes the generated files ([02b](02b-rejestr-i-generator.md#wa-generate)). |
| `wa kit sync` | only in the kit | Rewrites the kit's `.wa/kit.json` from the manifests ([12b](12b-gatojs-development.md#kit-sync)). |

Every command works in the process's current directory. Every error ends with a message on stderr and exit code 1; the list of messages is in the [Reference](#referencja-komunikaty). An unknown command prints a `Użycie: …` line with a summary of all commands (verified).

<a id="wa-create"></a>

## `wa create`: a new project

### Running it

`create` needs a clone of the kit repository, because it copies the files tracked by git in that clone (`git ls-files`). The kit is not published to the npm registry ([D28](decyzje.md#d28)), so you set up a project with one line that clones the chosen tag and runs the bundle from the clone:

```bash
KIT_DIR=$(mktemp -d) && git clone --depth 1 --branch v0.1.0 https://github.com/webamigos/wa-kit.git "$KIT_DIR" && node "$KIT_DIR/.wa/bin/wa.mjs" create <nazwa>
```

`kit/README.md` calls this line `create-wa-app`; it is a name in the documentation, not a separate program. Instead of `v0.1.0`, give the tag of the version you want. A human sets the tag after the release is merged into `main` ([12b](12b-gatojs-development.md#wydanie)); until it exists, `git clone` fails, and you set up the project from a local kit clone with the `--kit` option ([znane-ograniczenia.md](znane-ograniczenia.md#tagi-kitu)).

Without `--kit` the CLI takes the kit from the directory where the running bundle lives (two levels above `.wa/bin/wa.mjs`). The bundle in a project has no kit next to it, so `npm run wa -- create …` in a project fails with `Uruchom create z klonu wa-kit albo podaj --kit <ścieżka>`.

### Directory name and options

The last segment of the directory path becomes the project slug. It must match the pattern:

`kit/cli/src/assemble/project-names.ts`

```ts
const SLUG_PATTERN = /^[a-z][a-z0-9-]{1,49}$/;
```

Three names are derived from the slug, and they replace the kit's placeholders ([12b](12b-gatojs-development.md#placeholdery)):

| Name | How it is made | Example for `acme-app` | Example places |
| --- | --- | --- | --- |
| Display name | `--title`, or the slug with a capital letter at the start of each segment | `Acme App` | `src/shared/config/project.ts`, the sender in `EMAIL_FROM` in `.env.example`, `.wa/kit.json` (`project.name`) |
| Slug | the last path segment | `acme-app` | `package.json` (`name`), `src/shared/config/project.ts`, `.wa/kit.json` (`project.slug`) |
| Snake | the slug with `_` instead of `-` | `acme_app` | database names: `acme_app` (`docker-compose.yml`, `.env.example`), `acme_app_test` (integration tests), `acme_app_e2e` (e2e) |

Thanks to this, every project on the same machine has its own databases instead of a shared `wa_app_test` ([D35](decyzje.md#d35)). The full list of files with placeholders is `placeholderFiles` in `kit/kit.json`.

Options (`parseCreateArgs` in `kit/cli/src/args.ts`):

| Option | Meaning | Without the option |
| --- | --- | --- |
| `--modules a,b` | Kit modules besides the core. `--modules ""` means the core only. | A question about modules; with `--yes`, the core only. |
| `--locales pl,en` | The app's languages. `pl` and `en` are allowed, `pl` is required, no repeats. | A question; with `--yes`, `pl,en`. |
| `--title <tekst>` | Display name. | A question with the name from the slug as the default; with `--yes`, the name from the slug. |
| `--admin-email <email>` | The first admin's address: goes to `ADMIN_EMAIL` in `.env` and to `admin:create` with `--setup`. | A question (empty = skip); with `--yes`, none. |
| `--yes` | No questions: missing options get default values. | Questions in the terminal. |
| `--setup` | After the install, starts the database, the migration and `admin:create`. | A `[t/N]` question, asked only when there is an install; with `--yes`, no setup. |
| `--no-install` | No `npm install`. Can't be combined with `--setup`. | `npm install` in the project. |
| `--no-git` | No `git init` and no first commit. | `git init` and a commit. |
| `--kit <ścieżka>` | The kit clone the project is made from. An empty value is an error. | The bundle's directory ([above](#wa-create)). |

The questions are read by `readlinePrompter` from `kit/cli/src/process/prompter.ts`. Without a terminal (for example in CI or with redirected input) the first question fails with `Brak terminala: użyj --yes`, and the project directory is not created (verified). The answers `t`, `tak`, `y` and `yes` (case-insensitive) mean yes.

A module from `--modules` brings along the modules from the `requires` field of its manifest, and the core is always added (`resolveModules` in `kit/cli/src/assemble/resolve-modules.ts`). An unknown name fails with `Nieznany moduł: <nazwa>. Dostępne: <lista>` before anything is created. The kit at the version in the header has only the `core` module, so the list after `Dostępne:` is empty (verified).

<a id="create-przebieg"></a>

### Steps

```mermaid
flowchart TD
    check["katalog pusty albo nie istnieje<br/>klon ma kit/kit.json"] --> ask["pytania albo wartości domyślne"]
    ask --> resolve["resolveModules<br/>core + wybrane + wymagane"]
    resolve --> assemble["składanie: kopiowanie plików z placeholderami,<br/>package.json, .wa/kit.json, wa generate"]
    assemble -->|"błąd"| discard["usunięcie złożonych plików"]
    assemble --> env[".env z losowym BETTER_AUTH_SECRET"]
    env --> gitinit["git init"]
    gitinit --> install["npm install"]
    install --> commit["pierwszy commit"]
    commit --> setup["--setup: docker compose, migracja, admin:create"]
    setup --> steps["wypisanie kolejnych kroków"]
```

1. **Target directory.** A directory that exists and has any entry (also a hidden file) ends the command with the error `Katalog <ścieżka> istnieje i nie jest pusty`, before any question is asked or any command runs. An empty existing directory is accepted. The check is repeated after the questions, so a file that appears while you answer also stops the command.
2. **Assembly.** The CLI copies the files of the chosen modules from the kit clone. It skips kit-only files (`kitOnly` in `kit/kit.json`: `kit/`, `docs/`, `.wa/kit.json`, `prisma/migrations/.gitignore`, the kit's workflows) and generated files, because the generator recreates those. In the files listed in `placeholderFiles` it replaces the placeholders with the project's names, and it records the hash of every copied file ([12b](12b-gatojs-development.md#hashe)). `package.json` gets the slug as `name`, version `0.1.0`, and dependencies that are the union of the chosen manifests' dependencies ([D29](decyzje.md#d29)). Finally the CLI writes `.wa/kit.json` with the kit version, the repository address, the names, the languages and an empty `projectModules`, and then runs `wa generate`.
3. **An error during assembly** removes the project directory, and when the directory existed before (empty), it removes its contents. Test: "nieznany moduł kończy się błędem i nie zostawia katalogu" (an unknown module fails and leaves no directory) in `kit/cli/src/commands/__tests__/create.test.ts`.
4. **`.env`.** A copy of `.env.example` with `BETTER_AUTH_SECRET` set to 32 random bytes in base64url (43 characters) and with `ADMIN_EMAIL`, if an address was given. The file has `0600` permissions (verified). `.env.example` stays without the secret.
5. **`git init`**, unless `--no-git` was given.
6. **`npm install`**, unless `--no-install` was given. The lockfile is copied from the kit, and `npm install` adjusts it to the project's `package.json`. An install error ends the command with the message `Projekt utworzony w <ścieżka>, ale npm install się nie powiódł. Uruchom: cd <ścieżka> && npm install`, and the directory stays.
7. **The first commit** `chore: initial commit from wa-kit v<wersja>` (with `--no-verify`, that is without the husky hooks). A missing `user.name` or `user.email` in the git configuration does not stop the command: the CLI prints `Uwaga: nie utworzono commita (…). Skonfiguruj git i zrób commit ręcznie.`
8. **`--setup`** (or the answer "t" to the question): `docker compose up -d --wait`, `npx prisma migrate dev --name init` and, if an admin address was given, `npm run admin:create -- --email <adres>`. There is no setup by default, because the Postgres and mailpit ports are often taken on developer machines ([D33](decyzje.md#d33), [01-uruchomienie.md](01-uruchomienie.md#typowe-problemy)).
9. **Next steps.** The CLI prints the commands to run: `cd <ścieżka>`, without the setup also `docker compose up -d`, `npx prisma migrate dev --name init` and `npm run admin:create -- --email <adres albo twój-email>`, and finally `npm run dev`.

### What the project gets

The project has the same directory layout as the kit ([D02](decyzje.md#d02)), with these differences (verified on an `acme-app` project):

| In the project | Difference from the kit |
| --- | --- |
| `kit/`, `docs/` | Absent. The documentation lives only in the kit repository, and the project points to it in text in `README.md` and `AGENTS.md`. |
| `prisma/migrations/` | Neither the directory nor the `.gitignore` file that ignores migrations in the kit exists. The project's first migration goes into the repository ([03b](03b-schemat-i-migracje.md#migracje-w-projekcie), [D13](decyzje.md#d13)). |
| `.wa/kit.json` | The project's name and slug, the chosen languages, the chosen modules with file hashes in `files` ([12b](12b-gatojs-development.md#hashe)). |
| `package.json` | `name` equal to the slug, `version` `0.1.0`, the dependencies of the chosen modules. |
| `src/i18n/locales.generated.ts` | Only the chosen languages. With `--locales pl` the `en.json` files stay in the project, but the app does not load them ([D32](decyzje.md#d32)). |
| `.env` | Ready to start, with a random secret. |
| `.wa/bin/wa.mjs` | The same bundle as in the kit: it belongs to the core, so the project runs the generator and `wa add` without building the CLI. |

After `create` you continue as in [01-uruchomienie.md](01-uruchomienie.md#pierwsze-uruchomienie) from the Docker step; `npm install` and `.env` are already done.

<a id="zrodlo-kitu"></a>

## The kit source for `add` and `list`

`wa add` and `wa list` read the manifests and files from the kit repository at the project's version. The source is chosen by `resolveKitSource` in `kit/cli/src/kit/source.ts`, in this order:

1. the `--kit <źródło>` option;
2. the `WA_KIT_SOURCE` environment variable;
3. `kitRepo` from the project's `.wa/kit.json` (by default `https://github.com/webamigos/wa-kit.git`).

`kit/cli/src/kit/source.ts`

```ts
const REMOTE_PREFIXES = ["https://", "ssh://", "file://", "git@"];
```

- **A remote source** (one that starts with one of the prefixes) is cloned by the CLI into a temporary directory with `git clone --depth 1 --branch v<kitVersion>`, where `kitVersion` comes from `.wa/kit.json`. The temporary directory disappears after the command. No access or a missing tag gives the message `Nie udało się pobrać wa-kit v<wersja> z <adres>. Sprawdź dostęp (gh auth status) albo podaj --kit <ścieżka>`. Above it stays git's output, for example `fatal: … v0.1.0 …`, because child commands write straight to the terminal (verified).
- **A local path** must point to a kit clone with `kit/kit.json`, and its `version` must equal the project's `kitVersion`. A different version fails with `Kit w <ścieżka> ma wersję <x>, projekt używa <y>`.
- **Rejected sources:** a value starting with `-` (so that it does not become a git option) and a value with `://` or `::` outside the list of prefixes, for example `ext::sh`. Message: `Nieprawidłowe źródło wa-kit: <źródło>`.

The equal-version requirement follows from the kit's model: a project gets the code of one kit version, and the CLI has no tool to move to a newer version ([README](README.md#plany)). A module from a newer kit would copy files that assume a newer core.

<a id="wa-add"></a>

## `wa add`: adding a kit module

```bash
npm run wa -- add <moduł>
```

1. **Refusals before any change.** The module is already installed (`Moduł <x> jest już zainstalowany`), the name is taken by a project module (`Moduł <x> jest modułem projektu; zmień jego nazwę albo usuń wpis z projectModules`), an unknown name (`Nieznany moduł: …`).
2. **The set of modules.** The module and all the modules from its `requires` that the project does not have.
3. **Collisions.** If something already exists at the path of any file from the set (a file, a directory or a symlink, also a dangling one), the command fails with `Pliki już istnieją, przerwano bez zmian:` and a list of paths, and changes nothing (verified). The CLI does not overwrite the project's files.
4. **Copying** with placeholders according to the names from the project's `.wa/kit.json` and with file hashes, adding the npm dependencies to `package.json`, writing `.wa/kit.json`.
5. **`wa generate`**, then `npm install` (unless `--no-install`).
6. **Migration hint:** the last line of the output is `npx prisma migrate dev --name add-<moduł>`. You create and commit the migration yourself, because the module may add a schema file and relations in the regions ([03b](03b-schemat-i-migracje.md#migracje-w-projekcie)).

**A dependency that the project already has in another version** stays at the project's version. The CLI then prints a warning (verified):

```text
Uwaga: left-pad (dependencies) ma w projekcie ^1.0.0, moduł demo wymaga ^1.3.0; zostaje wersja projektu
```

Versions are compared separately in `dependencies` and `devDependencies`. With several modules in one call, each is compared with `package.json` after the previous ones were added. The warning does not stop the command: check that the module works with the project's version.

**An error during step 4** (for example no disk space, a read-only file, a file in place of a module directory) rolls the changes back: the CLI removes the copied files and the directories it created itself, if they are left empty, and restores `package.json` and `.wa/kit.json` if their content differs from the original. Each cleanup step works independently; a step that fails is printed by the CLI as `Nie udało się posprzątać: <ścieżka> (<kod błędu>)`, and at the end it throws the original error. Tests: `kit/cli/src/commands/__tests__/add-rollback.test.ts` and `add-fs-failures.test.ts`.

**An error in `wa generate` or `npm install`** does not roll the changes back, because the state is already consistent: the files are copied and `.wa/kit.json` describes them. Repeat `npm run wa -- generate` or `npm install`. On an install error the message is `Moduł dodany, ale npm install się nie powiódł. Uruchom: npm install`.

<a id="wa-remove"></a>

## `wa remove`: removing a kit module

```bash
npm run wa -- remove <moduł>
```

1. **Refusals before any change:**
   - `core`: `Nie można usunąć rdzenia`;
   - a project module: `Moduł <x> należy do projektu; wa remove usuwa tylko moduły kitu. Usuń jego pliki i wpis w projectModules ręcznie`;
   - a module that is not installed: `Moduł <x> nie jest zainstalowany`;
   - a module required by another kit or project module: `Moduł <x> jest wymagany przez: <lista>` (verified).
2. **Paths outside the project.** Any path from the module's `files` that, after resolving symlinks, leads outside the project directory ends the command with the error `Ścieżka poza projektem: <ścieżka>` before anything is removed.
3. **Changed files.** The CLI computes the hash of every module file and compares it with the hash from `.wa/kit.json`. If even one differs, without `--force` the command fails with `Zmienione pliki modułu <x> (użyj --force):` and a list of files, and removes nothing ([D31](decyzje.md#d31)). A change only inside a `wa:*` region does not count as a change, because the hash skips the regions' content. A file that no longer exists does not block the command.
4. **Removal** of the module's files and of the empty directories above them, up to the first non-empty one. The directory cleanup does not follow symlinks and never removes the project directory.
5. **`package.json`.** The removed module's dependencies that no remaining kit module or project module declares are dropped.
6. **Writing `.wa/kit.json`** without the module, `wa generate`, `npm install` (unless `--no-install`) and the last line `npx prisma migrate dev --name remove-<moduł>`.

`--force` removes the module's files together with local changes. Before you use it, move the changes you want to keep.

**Security.** `wa remove` trusts the content of `.wa/kit.json`: it will remove every file from the module's `files` whose hash matches the recorded one. Review a `.wa/kit.json` from an untrusted source before using the command. The command is not resistant to concurrent changes of the project directory by another process. A module file that is itself a symlink disappears like a regular file: the link is removed, not its target.

<a id="wa-list"></a>

## `wa list`: module status

```bash
npm run wa -- list
```

Output for a project from a kit that has only the core (verified):

```text
Zainstalowane:
  core 0.1.0
Dostępne: brak
```

- **Zainstalowane** (installed): the kit modules from `.wa/kit.json` with their versions, `core` first.
- **Dostępne** (available): modules from the kit's manifests at the project's version that the project does not have, with a description and the `requires` list. When the kit can't be fetched, the line reads `Dostępne: nie udało się pobrać kitu (<powód>)`, and the command still ends with code 0, because it has printed the project's state.
- **Projektu** (project): modules from `projectModules` with a description. The section appears only when the project has any ([09](09-nowy-modul.md#krok-3)).

<a id="moduly-projektu"></a>

## Project modules and the CLI

A feature written in the project has an entry in `projectModules` in `.wa/kit.json` ([step 3 of the tutorial](09-nowy-modul.md#krok-3), [D34](decyzje.md#d34)). The commands treat it like this:

| Command | Project module |
| --- | --- |
| `wa generate` | Registers it after the kit modules, alphabetically, and fills its regions. |
| `wa add` | Refuses to add a kit module with the same name. |
| `wa remove` | Refuses to remove it; you handle its files and entry by hand. Does not remove a kit module that a project module requires in `requires`, nor the npm dependencies that a project module declares. |
| `wa list` | Lists it in the "Projektu" section. |
| `wa kit sync` | Keeps the entries unchanged. |

<a id="referencja"></a>

## Reference

<a id="referencja-opcje"></a>

### Options and arguments

Each command takes exactly as many positional arguments as the table says. Options are parsed by `node:util` `parseArgs`; the CLI translates its errors into Polish messages (`translateParseError` in `kit/cli/src/args.ts`).

| Command | Positional arguments | Options with a value | Options without a value |
| --- | --- | --- | --- |
| `create` | 1: directory | `--modules`, `--locales`, `--title`, `--admin-email`, `--kit` | `--yes`, `--setup`, `--no-install`, `--no-git` |
| `add` | 1: module | `--kit` | `--no-install` |
| `remove` | 1: module | none | `--force`, `--no-install` |
| `list` | 0 | `--kit` | none |
| `generate` | 0 (extra ones are ignored) | none | none |
| `kit sync` | 0 (extra ones are ignored) | none | none |

The `WA_KIT_SOURCE` environment variable works like `--kit` in `add` and `list` when the option is not given. It does not work in `create`.

<a id="referencja-komunikaty"></a>

### Messages

Every message in this table ends the command with code 1. The `wa generate` messages are in [02b](02b-rejestr-i-generator.md#referencja-komunikaty).

| Command | Situation | Message |
| --- | --- | --- |
| any | missing positional argument | `Podaj katalog projektu` (`create`), `Podaj nazwę modułu` (`add`, `remove`) |
| any | extra argument | `Nieoczekiwany argument: <wartość>` |
| any | unknown option | `Nieznana opcja: <opcja>` |
| any | an option that takes a value without one, also `--kit=` and `--kit ""` | `Opcja <opcja> wymaga wartości` |
| any | a value for an option without a value, for example `--force=1` | `Opcja <opcja> nie przyjmuje wartości` |
| `add`, `remove`, `list` | no `.wa/kit.json` in the directory | `Brak .wa/kit.json w <katalog> — to nie jest projekt wa-kit` |
| `create` | invalid `--locales` | `--locales: dozwolone pl,en; pl jest wymagany` |
| `create` | `--setup` with `--no-install` | `--setup wymaga instalacji zależności (bez --no-install)` |
| `create` | bad directory name | `Nazwa projektu "<slug>": dozwolone małe litery, cyfry i myślniki, pierwsza litera, 2–50 znaków` |
| `create` | non-empty directory | `Katalog <ścieżka> istnieje i nie jest pusty` |
| `create` | no kit clone | `Uruchom create z klonu wa-kit albo podaj --kit <ścieżka>` |
| `create` | a question without a terminal | `Brak terminala: użyj --yes` |
| `create`, `add` | unknown module | `Nieznany moduł: <nazwa>. Dostępne: <lista>` |
| `create` | `npm install` error | `Projekt utworzony w <ścieżka>, ale npm install się nie powiódł. Uruchom: cd <ścieżka> && npm install` |
| `add`, `list` | unacceptable kit source | `Nieprawidłowe źródło wa-kit: <źródło>` |
| `add`, `list` | failed `git clone` | `Nie udało się pobrać wa-kit v<wersja> z <adres>. Sprawdź dostęp (gh auth status) albo podaj --kit <ścieżka>` |
| `add`, `list` | a path without `kit/kit.json` | `Brak kit/kit.json w <ścieżka> — to nie jest repozytorium wa-kit` |
| `add`, `list` | a different version of the local kit | `Kit w <ścieżka> ma wersję <x>, projekt używa <y>` |
| `add` | module installed | `Moduł <x> jest już zainstalowany` |
| `add` | name taken by a project module | `Moduł <x> jest modułem projektu; zmień jego nazwę albo usuń wpis z projectModules` |
| `add` | file collision | `Pliki już istnieją, przerwano bez zmian:` and a list of paths |
| `add` | `npm install` error | `Moduł dodany, ale npm install się nie powiódł. Uruchom: npm install` |
| `remove` | the core | `Nie można usunąć rdzenia` |
| `remove` | project module | `Moduł <x> należy do projektu; wa remove usuwa tylko moduły kitu. Usuń jego pliki i wpis w projectModules ręcznie` |
| `remove` | module not installed | `Moduł <x> nie jest zainstalowany` |
| `remove` | required module | `Moduł <x> jest wymagany przez: <lista>` |
| `remove` | path outside the project | `Ścieżka poza projektem: <ścieżka>` |
| `remove` | changed files without `--force` | `Zmienione pliki modułu <x> (użyj --force):` and a list of files |
| `remove` | `npm install` error | `Moduł usunięty, ale npm install się nie powiódł. Uruchom: npm install` |

Lines that do not end the command with an error:

| Command | Line | When |
| --- | --- | --- |
| `create` | `Uwaga: nie utworzono commita (<powód>). Skonfiguruj git i zrób commit ręcznie.` | `git commit` failed. |
| `add` | `Uwaga: <pakiet> (<sekcja>) ma w projekcie <wersja>, moduł <x> wymaga <wersja>; zostaje wersja projektu` | A dependency version conflict. |
| `add` | `Nie udało się posprzątać: <ścieżka> (<kod albo komunikat>)` | A failed rollback step; the original error follows them. |
| `add` | `npx prisma migrate dev --name add-<moduł>` | Success. |
| `remove` | `npx prisma migrate dev --name remove-<moduł>` | Success. |
| `list` | `Dostępne: nie udało się pobrać kitu (<powód>)` | The kit can't be fetched; exit code 0. |
