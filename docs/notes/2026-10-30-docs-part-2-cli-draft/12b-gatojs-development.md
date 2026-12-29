# Developing the kit: manifests, the CLI bundle and releases

After reading this you will know:

- which files exist only in the kit repository and what `kit/kit.json` and `kit/modules/<x>.json` describe;
- how `wa kit sync` keeps the kit's `.wa/kit.json` in line with the manifests;
- what the file and dependency ownership test checks;
- how file hashes in a project are computed and how placeholders work;
- how to change the CLI code: the bundle, the gate, mutations and the kit's workflows;
- how to release a new kit version and how to add a new module to the kit.

Verified against the code: 5b2d308, 2026-10-29

Sources:

- `kit/kit.json`
- `kit/modules/core.json`
- `kit/CLAUDE.md`
- `kit/README.md`
- `kit/cli/package.json`
- `kit/cli/bundle.mjs`
- `kit/cli/eslint.config.mjs`
- `kit/cli/stryker.config.json`
- `kit/cli/mutation-gate.json`
- `kit/cli/src/commands/kit-sync.ts`
- `kit/cli/src/kit/` (`kit-config.ts`, `files.ts`, `ownership.ts`, `source.ts`)
- `kit/cli/src/assemble/hash.ts`
- `kit/cli/src/assemble/placeholders.ts`
- `kit/cli/src/assemble/package-json.ts`
- `kit/cli/src/generate/targets.ts`
- `kit/cli/src/manifest/schema.ts`
- `kit/cli/src/kit/__tests__/ownership.test.ts`
- `kit/cli/src/__tests__/fixtures/project-module/`
- `.wa/kit.json`
- `.wa/bin/wa.mjs`
- `.github/workflows/kit.yml`
- `.github/workflows/kit-mutation.yml`
- `.dockerignore`
- `.gitignore`
- `.prettierignore`
- `eslint.config.mjs`
- `vitest.config.ts`
- `tsconfig.json`

This file is for a person who changes the kit repository itself: the CLI code, the module manifests or the kit version. How to use the CLI in a project is described in [12-cli-wa.md](12-cli-wa.md). The rules for working on kit files are in [kit/CLAUDE.md](../kit/CLAUDE.md); this file explains them but does not repeat them.

<a id="kit-a-projekt"></a>

## The kit and a project: what exists only in the kit

The kit repository is a working app with the same directory layout as a project ([D02](decyzje.md#d02)) plus files that do not go into any project. You can recognise them by the `kitOnly` patterns in `kit/kit.json`:

`kit/kit.json`

```json
  "kitOnly": [
    "kit/**",
    "docs/**",
    ".superpowers/**",
    ".claude/handoffs/**",
    ".wa/kit.json",
    ".github/workflows/kit.yml",
    ".github/workflows/kit-mutation.yml",
    "prisma/migrations/.gitignore"
  ],
```

| File or directory | Role in the kit |
| --- | --- |
| `kit/kit.json` | The kit's configuration: version, repository address, kit-only files, placeholders, generated and managed files ([Reference](#referencja-kit-json)). |
| `kit/modules/<x>.json` | A kit module's manifest: files, npm dependencies, variables, relations, Docker service, required modules ([Manifests](#manifesty)). |
| `kit/cli/` | The CLI source code with its own `package.json`, lockfile, tests and Stryker configuration. |
| `kit/README.md`, `kit/CLAUDE.md` | A short CLI guide and the rules for working on kit files. |
| `.wa/kit.json` | The kit's state, generated from the manifests by `wa kit sync`. A project gets its own `.wa/kit.json`, written by `wa create`. |
| `.github/workflows/kit.yml`, `kit-mutation.yml` | The CLI gate and assembling a project from the kit ([Kit CI](#ci-kitu)). |
| `prisma/migrations/.gitignore` | Ignores migrations only in the kit ([D13](decyzje.md#d13)). |
| `docs/` | This documentation. |

The app's main tools skip `kit/`: ESLint (`kit/**` in `globalIgnores` in `eslint.config.mjs`), Vitest (`exclude` in `vitest.config.ts`), TypeScript (`exclude` in `tsconfig.json`) and the Docker image (`kit` and `docs` in `.dockerignore`). That is why a change in `kit/cli` does not go through `npm run verify`, but through the CLI gate ([CLI gate](#bramka-cli)).

<a id="manifesty"></a>

## Module manifests

Every kit module has a `kit/modules/<nazwa>.json` file. The `name` field must equal the file name, otherwise reading fails with `kit/modules/<plik>: name "<name>" nie zgadza się z nazwą pliku` (`readKitManifests` in `kit/cli/src/kit/kit-config.ts`). The manifest schema (`moduleManifestSchema`) is the same as in `.wa/kit.json`; the full list of fields with types is in [02b](02b-rejestr-i-generator.md#referencja-manifest).

The kit at the version in the header has one manifest, `kit/modules/core.json`. It lists all the core files (from `.claude/hooks/**` to `src/types/**`) and all the app's npm dependencies.

The manifest fields are read by different commands:

| Field | Who reads it | What for |
| --- | --- | --- |
| `name`, `description`, `version` | `create`, `add`, `list` | The name in `--modules` and in `wa add`, the description in the question and in `wa list`, the version recorded in the project's `.wa/kit.json`. |
| `requires` | `create`, `add`, `remove` | Modules added together with this module; refusing to remove a module that something requires. |
| `files` | `create`, `add`, the ownership test, `generate` | Which kit files to copy; file ownership; feature detection ([02b](02b-rejestr-i-generator.md#wykrywanie-feature)). |
| `dependencies`, `devDependencies` | `create`, `add`, `remove`, the ownership test | Dependencies added to and removed from the project's `package.json` ([D29](decyzje.md#d29)). |
| `env`, `schemaRelations`, `compose` | `generate` | The content of the `wa:*` regions ([02b](02b-rejestr-i-generator.md#regiony)). |
| `workspaces` | nobody | The field exists in the schema; no command reads it. |

Patterns in `files` support `*` (any characters except `/`) and `**` (any characters, including `/`); other characters are literal (`globToRegExp` in `kit/cli/src/kit/files.ts`). There are no braces: the ownership test reports a pattern like `src/features/{a,b}/**` as an error. Patterns are matched against the list of files tracked by git (`git ls-files`), so an uncommitted file does not go into the project.

<a id="kit-sync"></a>

## The kit's `.wa/kit.json` and `wa kit sync`

The kit's `.wa/kit.json` is not edited by hand. It is rewritten by the command:

```bash
npm run wa -- kit sync
```

`kitSync` in `kit/cli/src/commands/kit-sync.ts` builds the state from `kit/kit.json` and the manifests:

| `.wa/kit.json` field | Source |
| --- | --- |
| `kitVersion`, `kitRepo` | `version` and `repo` from `kit/kit.json` |
| `project` | the `projectName` and `projectSlug` placeholders (`WA App`, `wa-app`) |
| `locales` | always `["pl", "en"]` |
| `modules` | every manifest from `kit/modules/`, with the version from the manifest and an empty `files` |
| `projectModules` | unchanged from the existing file |

The command prints `Zaktualizowano .wa/kit.json` or `Bez zmian`. Outside the kit repository it fails with `Brak kit/kit.json w <katalog> — to nie jest repozytorium wa-kit`. Run it after every change in `kit/modules/*.json` or in `kit/kit.json`, and then `npm run wa -- generate`. The `cli` job in `kit.yml` does the same and fails when the result differs from what is committed ([Kit CI](#ci-kitu)).

<a id="wlasnosc"></a>

## File and dependency ownership

Every kit file that can go into a project has exactly one owner: the module whose `files` pattern covers it. Otherwise `wa create` would skip the file or copy it twice, and `wa remove` would delete a file another module needs. Likewise, every npm dependency from the kit's `package.json` belongs to a manifest that declares it in the same section and at the same version ([D29](decyzje.md#d29)).

This is guarded by the test "każdy plik i każda zależność ma dokładnie jednego właściciela" (every file and every dependency has exactly one owner) in `kit/cli/src/kit/__tests__/ownership.test.ts`. It runs `checkOwnership` from `kit/cli/src/kit/ownership.ts` on the repository itself and expects an empty report. The report fields and how to fix each:

| Report field | What it means | What to do |
| --- | --- | --- |
| `unowned` | A file tracked by git, outside `kitOnly` and `generatedFiles`, that no manifest covers. | Add a pattern to the manifest of the module the file belongs to, or to `kitOnly` if the file is kit-only. |
| `multiOwned` | A file covered by the patterns of two modules. | Narrow the patterns so that the file belongs to one module. |
| `globErrors` (`empty`) | A pattern that matches no file. | Fix the typo or remove the pattern. |
| `globErrors` (`brace`) | A pattern with `{`. | Split it into separate patterns. |
| `unownedDependencies` | A dependency from `package.json` that no manifest declares in that section. | Add it to the owner's manifest. |
| `dependencyMismatch` | A manifest dependency at a different version than in `package.json`, or absent from `package.json` (`<brak>`). | Set the same version in both places. |
| `composeOutsideModule` | A file from the `compose` field does not belong to that module's files. | Add the file to the module's `files`. |

The practical consequence: updating a dependency in the kit is two changes, in `package.json` and in the owner's manifest. The test does not let you forget the second one.

<a id="hashe"></a>

## File hashes in a project

`wa create` and `wa add` record in the project's `.wa/kit.json`, under `modules.<nazwa>.files`, the hash of every copied file. `wa remove` compares them with the files on disk, so as not to remove a locally changed file ([12](12-cli-wa.md#wa-remove)). The hash is computed by `fileHash` from `kit/cli/src/assemble/hash.ts` on the content written to the project, that is after the placeholders were replaced:

| Kind of file | Value in `files` |
| --- | --- |
| `package.json`, `package-lock.json` (`managedFiles` in `kit/kit.json`) | the string `managed`, no hash |
| a file with a `wa:*` region: `prisma/schema/auth.prisma`, `prisma/schema/organizations.prisma`, `.env.example`, `docker-compose.yml` | SHA-256 of the content without the lines between the region markers |
| any other file | SHA-256 of the file's bytes |

Files with regions are hashed without the regions' content, because `wa generate` rewrites that content on every module addition and removal. A change outside a region counts as a local change ([D30](decyzje.md#d30)). A region without an end line (`wa:<nazwa>:end`) stays in the hash in full. The `package.json` and `package-lock.json` files are changed by every `npm install` and every module command, so their hash would make no sense. Modules other than `core` do not own them, so `wa remove` does not remove them. Generated files (`generatedFiles`) are not copied and have no hashes, because the generator recreates them. In the kit's `.wa/kit.json`, `files` is empty.

<a id="placeholdery"></a>

## Placeholders

The kit is a working app called "WA App". When assembling a project, the CLI replaces its names with the project's names, but only in the files listed in `placeholderFiles` in `kit/kit.json` (`applyPlaceholders` in `kit/cli/src/assemble/placeholders.ts`):

| Placeholder in the kit | Replaced with | Example |
| --- | --- | --- |
| `WA App` | display name | `Acme App` |
| `wa-app` | slug | `acme-app` |
| `wa_app` | snake | `acme_app` |

The replacement is a literal text substitution, with no template syntax ([D35](decyzje.md#d35)). Two rules follow from this:

- Add a new file that contains the project name or a database name to `placeholderFiles`. Otherwise it goes into the project with `wa_app` and, for example, several projects on one machine use the same test database.
- In a listed file, don't use these strings with another meaning: they will be replaced.

The `assemble` job in `kit.yml` checks in the assembled project that none of the three strings is left outside the tests, `package-lock.json` and the bundle (the "No placeholders left in the project" step). The tests are deliberately not on the list, so they can assert on the kit's values.

A separate mechanism applies to module variables: in the `example` field of a manifest's `env` entry, `{{projectSlug}}` and `{{projectName}}` are replaced with the slug and name from `.wa/kit.json` on every `wa generate` (`fillPlaceholders` in `kit/cli/src/generate/targets.ts`). For example, `{{projectSlug}}_demo_` gives the line `DEMO_TOKEN=acme-app_demo_` in the `wa:modules` region in the `acme-app` project (verified on the fixture).

<a id="bundel"></a>

## The CLI bundle

The CLI code lives in `kit/cli/src`, but projects and the kit run a single file, `.wa/bin/wa.mjs`, built with esbuild and committed ([D28](decyzje.md#d28)):

`kit/cli/bundle.mjs`

```js
await build({
  entryPoints: ["src/bin.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  banner: { js: "#!/usr/bin/env node" },
  outfile: "../../.wa/bin/wa.mjs",
  legalComments: "none",
});
```

The bundle contains all the CLI's dependencies (the only runtime one is `zod`), so a project needs neither `kit/cli` nor the CLI's `node_modules`. It belongs to the core (the `.wa/bin/wa.mjs` pattern in `kit/modules/core.json`), which is why it goes into every project. It is in `.prettierignore` (`.wa/bin`) and in the ESLint ignores (`.wa/**`).

After every change in `kit/cli/src`:

```bash
npm run build --prefix kit/cli
```

`build` runs the typecheck and `bundle.mjs`. Commit `.wa/bin/wa.mjs` together with the code change. The "Bundle is up to date" step in the `cli` job (`git diff --exit-code -- .wa/bin/wa.mjs`) stops a pull request with an outdated bundle.

<a id="bramka-cli"></a>

## The CLI gate, tests and mutations

The CLI has a separate `package.json` and `package-lock.json` in `kit/cli`. You install the dependencies with `npm ci --prefix kit/cli`, and add new ones with npm 11 (`npx -y npm@11.21.1 install` in `kit/cli`, as in [kit/CLAUDE.md](../kit/CLAUDE.md)).

| Command | What it does |
| --- | --- |
| `npm run verify --prefix kit/cli` | The CLI gate: lint → typecheck → tests → bundle build. |
| `npm run lint --prefix kit/cli` | ESLint with `kit/cli/eslint.config.mjs`: the recommended JS and TypeScript rules plus `curly` and `no-nested-ternary` as in the app. |
| `npm test --prefix kit/cli` | Vitest, the `src/**/*.test.ts` files. The tests work on copies of fixtures in a temporary directory ([08](08-testy.md#cli-hooki)). |
| `npm run test:mutation:task --prefix kit/cli -- <pliki>` | Stryker only on the given files (paths relative to `kit/cli`, for example `src/commands/add.ts`). |
| `npm run test:mutation --prefix kit/cli` | A full Stryker run (incremental, `break` threshold 75%). |
| `npm run test:mutation:gate --prefix kit/cli` | The critical-file gate from `kit/cli/mutation-gate.json`. |

The process is the same as in the app ([08b](08b-testy-adwersarialne.md)): `test-writer` writes the tests before the implementation, and `test-reviewer` runs the mutations. The CLI gate has its own `mutation-gate.json`, because the Stryker report from `kit/cli` gives paths relative to `kit/cli`. The whole `src/generate/`, `src/manifest/`, `src/assemble/`, `src/commands/` and `src/kit/` directories are critical; a human adds the `allowed` entries ([D26](decyzje.md#d26)). Stryker skips `src/bin.ts` and the tests (`mutate` in `kit/cli/stryker.config.json`). Don't run two Stryker runs at once, including one in the kit and one in `kit/cli`.

Before handing over a change in the kit repository, pass both gates: `npm run verify` (the app) and `npm run verify --prefix kit/cli` (the CLI).

<a id="ci-kitu"></a>

## Kit CI

The `.github/workflows/kit.yml` workflow runs on push and on pull requests to `main`. It belongs only to the kit, so projects don't have it.

| Job | Steps | What it stops |
| --- | --- | --- |
| `cli` (CLI (verify + bundle)) | `npm ci --prefix kit/cli`, `npm run verify --prefix kit/cli`, `kit sync` + `generate` + `git diff --exit-code`, `git diff --exit-code -- .wa/bin/wa.mjs` | A lint, type or test error in the CLI; `.wa/kit.json` or generated files out of line with the manifests; an outdated bundle. |
| `assemble` (Assemble (`<combo>`)) | `wa create` from the current checkout for each module combination from the `combo` matrix, then in the project: presence of the test gates, no placeholders left, `prisma validate`, migration, `generate` with no diff, `npm run verify`, integration tests, `docker build` (only the `core` combination), registration of a project module | A project assembled from the kit that does not build, does not pass its tests or does not register a project module. |

The `combo` matrix has one entry, `core`, with an empty list of modules. Add a new kit module to the matrix so that CI also assembles a project with it.

The last `assemble` step copies the `kit/cli/src/__tests__/fixtures/project-module/` fixture into the project (a `notes` feature with a schema file), adds its entry to `projectModules`, runs `wa generate` and `npm test`. In this way it checks that a project feature registers without changing the core tests ([D36](decyzje.md#d36)). A change to the `projectModules` contract requires updating this fixture.

`.github/workflows/kit-mutation.yml` runs the full CLI Stryker run and the mutation gate only by hand (`workflow_dispatch`), like `mutation.yml` in the app ([D26](decyzje.md#d26)). The report goes to the `kit-mutation-report` artifact.

<a id="wydanie"></a>

## Releasing a new kit version

The kit version is `version` in `kit/kit.json`. It goes into the `kitVersion` of every new project and determines the `v<wersja>` tag that is cloned by `create` (in the one-liner from [12](12-cli-wa.md#wa-create)) and by `add` and `list` in projects of that version ([12](12-cli-wa.md#zrodlo-kitu)). Every module also has its own `version` in its manifest; it is recorded in the project's `.wa/kit.json`.

1. Bump `version` in the manifest of every module whose files changed (`kit/modules/<x>.json`).
2. Bump `version` in `kit/kit.json`.
3. `npm run wa -- kit sync`, then `npm run wa -- generate`, and commit the `.wa/kit.json` changes.
4. Pass both gates and merge the change into `main`.
5. Set the `v<wersja>` tag on the release commit in `main` and push it. A human sets the tag.

Steps 1 and 2 are only a convention: nothing checks that a change to a module's files bumped its version. Without step 5, the one-liner with `--branch v<wersja>` and `wa add` and `wa list` with the default source in projects of that version fail to fetch ([znane-ograniczenia.md](znane-ograniczenia.md#tagi-kitu)).

<a id="nowy-modul-kitu"></a>

## How to add a new module to the kit

This section is about a kit module, that is code that goes into many projects. You add a feature for a single project as a project module ([tutorial 09](09-nowy-modul.md)). You write the feature and its code the same way as in the tutorial; the registration and file ownership differ.

1. The module's code in the kit app: `src/features/<x>/`, possibly `prisma/schema/<x>.prisma`, routes in `src/app/` and a Docker service file. A module only adds files and does not change core files ([D03](decyzje.md#d03)).
2. A `kit/modules/<x>.json` manifest with `name` equal to the file name, `version`, `description`, `files` patterns covering all the new files, `requires`, npm dependencies, and `env`, `schemaRelations` and `compose` if the module needs them.
3. Add the module's npm dependencies to the kit's `package.json` at the same versions as in the manifest, and install them with npm 11 to update `package-lock.json`.
4. `npm run wa -- kit sync` and `npm run wa -- generate`. The generator adds the feature to the registry and fills the regions.
5. The ownership test (`npm test --prefix kit/cli`) must pass: every new file has one owner, and every new dependency has an owner with the same version.
6. Add the module to the `combo` matrix in `kit.yml`, for example the entry `{ name: <x>, modules: "<x>" }`.
7. Both gates, then the release ([above](#wydanie)).

The core tests that compare the registry with a literal filter it to the core modules (`src/test/core-modules.ts`), so a new module does not break them ([D36](decyzje.md#d36)).

<a id="referencja"></a>

## Reference

<a id="referencja-kit-json"></a>

### `kit/kit.json`

The `kitConfigSchema` schema from `kit/cli/src/kit/kit-config.ts`. All fields are required.

| Field | Type | Value in the kit | Who reads it |
| --- | --- | --- | --- |
| `version` | `string`, non-empty | `0.1.0` | `create` (the project's `kitVersion`, the first commit's message), `add` and `list` (local kit version match), `kit sync` |
| `repo` | `string`, non-empty | `https://github.com/webamigos/wa-kit.git` | `create` (the project's `kitRepo`), `kit sync` |
| `kitOnly` | `string[]` of patterns | kit-only files ([above](#kit-a-projekt)) | `create`, `add` (skipped when copying), the ownership test |
| `placeholders` | `{ projectName, projectSlug, projectSnake }` | `WA App`, `wa-app`, `wa_app` | `create`, `add`, `kit sync` |
| `placeholderFiles` | `string[]` of exact paths | 10 files, from `src/shared/config/project.ts` to `README.md` | `create`, `add` |
| `generatedFiles` | `string[]` | `src/modules.generated.ts`, `src/modules.client.generated.ts`, `src/i18n/locales.generated.ts` | `create`, `add` (skipped when copying), the ownership test |
| `managedFiles` | `string[]` of exact paths | `package.json`, `package-lock.json` | `create`, `add` (hash `managed`) |

Note the difference: `kitOnly` and `generatedFiles` are patterns (`*`, `**`), while `placeholderFiles` and `managedFiles` are exact paths.

<a id="referencja-komendy"></a>

### Commands for working on the kit

| Command | When |
| --- | --- |
| `npm run wa -- kit sync` | After changing `kit/modules/*.json` or `kit/kit.json`. |
| `npm run wa -- generate` | After `kit sync` and after feature changes ([02b](02b-rejestr-i-generator.md#uruchomienie)). |
| `npm ci --prefix kit/cli` | Installing the CLI's dependencies. |
| `npm run build --prefix kit/cli` | After every change in `kit/cli/src`; commit `.wa/bin/wa.mjs`. |
| `npm run verify --prefix kit/cli` | The CLI gate. |
| `npm run test:mutation:task --prefix kit/cli -- <pliki>` | Mutations of the task's files in the CLI. |
| `npm run test:mutation:gate --prefix kit/cli` | The CLI's critical-file gate. |
| `node .wa/bin/wa.mjs create <katalog> --yes --kit .` | A trial assembly of a project from the current kit copy, like the `assemble` job. Add `--no-install --no-git` to only look at the files. |
