# Scaffolding commands `gato new ...`: spec

Date: 2026-12-18 · Status: decided; D1 to D16 and all open questions decided by the owner on 2026-12-18, as recommended

Plan: [`2026-12-18-gato-new-scaffolding.md`](../plans/2026-12-18-gato-new-scaffolding.md)

From the owner conversation of 2026-12-18: `gato-cli` assembles, updates and wires projects, but nothing in it creates a project feature. Base: `origin/main` at `8b5a1d32` (GatoJS 0.118.1, core 0.73.1, `packages/gato-cli` 0.34.0, `create-gato-app` 0.5.1, `gatoFormat` 20, latest ADR on `main` 100; ADR numbers 101 to 104 are reserved by the user events, mail transports and DX 5 specs, so this spec uses ADR 105). Task mode of the GatoJS repository: strict.

## Brief

Adding a feature to a GatoJS project today is a dozen manual steps, written down in the guide https://docs.gatojs.com/guides/build-a-feature and in the skill `.agents/skills/gato-new-module/SKILL.md`: a `module.ts` with `defineModule`, an i18n file for every project locale, a `projectModules` entry in `.gato/state.json`, `gato generate`, a Prisma model with a uuid id and an `organizationId`, Zod contracts, a query guarded by `requireModuleAccess` with an `organizationId` filter, a `"use server"` command with `(input, confirmation?)` and the service mode confirmation, a page protected by `requireModuleAccess`, an entry in `extension-points.json`. Each step has a rule that an architecture test or a runtime check enforces, and a missed step shows up late (a failing `npm run verify`, a `TenantScopeError`, a runtime `command not declared by module`).

This spec adds `gato new <kind> ...` to `gato-cli`, in the spirit of `nest g` and `ng generate`: each command writes the files and the wiring of one kind of building block, already shaped to pass the GatoJS rules, and prints what is left to do (the migration, the tests, the business logic). Generators write no tests: the repository rule is that a separate `test-writer` writes a task's tests before the code.

## GatoJS terms used here

| Term                     | Meaning                                                                                                                                                                                                                                                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Feature, project module  | A folder `src/features/<x>/` with a `module.ts`, registered by an entry in `projectModules` of `.gato/state.json` (a manifest without version hashes). Written in the project, not shipped by GatoJS.                                                                                                                    |
| GatoJS module            | A module shipped by GatoJS (`gato/modules/<x>.json` in the GatoJS repository), installed with `gato add`; its files are hashed in `.gato/state.json` and protected.                                                                                                                                                      |
| Gato file                | A file owned by core or a GatoJS module. A project changes it only through an extension point or `gato eject`.                                                                                                                                                                                                           |
| `gato generate`          | Rewrites the generated registry files (`src/*.generated.ts`, `EXTENSION_POINTS.md`) and the `gato:*` regions from the installed modules and `projectModules`.                                                                                                                                                            |
| Command, `defineCommand` | A write operation with a key (`<x>.<name>`), an access mode, a Zod input and a `run` function. The exported server action `(input, confirmation?)` returns `runCommand(command, input, confirmation)`, which runs the guards, the service mode confirmation and other modules' `before` hooks in a fixed order (ADR-62). |
| Service mode             | A superadmin inside an organization they are not a member of. Every write needs a confirmation from the dialog of `useServiceModeAction()`.                                                                                                                                                                              |
| Isolation test           | An integration test on a real database with two organizations: a read or write with one organization's context does not touch the other's data.                                                                                                                                                                          |
| Bundle                   | `.gato/bin/gato.mjs`, the CLI built from `packages/gato-cli`, committed in the GatoJS repository and shipped to projects as a core file; a project runs it as `npm run gato -- <command>`. The npm package `gato-cli` is the same build under the name `gato`.                                                           |

## Goals

1. `gato new feature <name>` creates a working, registered project feature: `module.ts`, i18n files for every locale in `.gato/state.json`, `extension-points.json`, the `projectModules` entry, an index page protected by `requireModuleAccess`, then runs `gato generate`. `npm run verify` passes right after it.
2. `gato new model <feature> <Name>` adds a Prisma model with a native uuid id, a required `organizationId`, the index, the cascade relation to `Organization` and the back-relation through `schemaRelations`.
3. `gato new query <feature> <name>` and `gato new command <feature> <name>` add a query and a command that already follow the organization, guard and service mode rules, with contracts in `contracts/` and error codes as i18n keys in every locale.
4. `gato new page <feature> <path>` adds a page under `src/app/[locale]/(app)/` protected by `requireModuleAccess(<feature>)`.
5. Every generator is safe to re-run and to preview: it refuses to overwrite a file, never writes a Gato file or a generated file directly (the generated files change only through the closing `gato generate` run), has `--dry-run`, and has a machine-readable `--json` report for agents.
6. A CI job scaffolds every kind into a freshly created project and runs `npm run verify` and the integration tests there, so the templates cannot drift from the rules the architecture tests enforce.
7. The skill `gato-new-module` and the guide use the commands as the main path, and still explain what each command writes.

## Non-goals

- No tests are generated (D7). The commands list the tests the task needs; the `test-writer` writes them.
- No business logic, no form or table components, no field definitions on models in the first version (D10). The developer edits the generated files.
- No new GatoJS modules (`gato/modules/<x>.json`) in the first version: inside the GatoJS repository the commands refuse with a pointer to the contributing guide (D12).
- No generators for emails, jobs, event subscribers, slots or dev console tabs in the first version; they are listed as later kinds (D16).
- No `prisma migrate` run: a generator never touches the database.
- No project-specific template overrides in the first version (D11).
- No change to the state schema or to `gatoFormat`: the commands write `projectModules` entries in today's shape.

## Current state

| Claim                                                                                                                                                                                                                                                                    | Status   | Evidence or correction                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `gato-cli` knows `create`, `add`, `remove`, `list`, `update`, `generate`, `locales`, `doctor`, `eject`, and the two-word commands `state sync` and `skills link`; nothing scaffolds code                                                                                 | verified | `packages/gato-cli/src/cli.ts:15-25` (`COMMANDS`), `:57-60` (`SUBCOMMANDS`), `:27-52` (usage)                                                                                  |
| An unknown command prints `Unknown command: <name>` and the usage, exit code 1                                                                                                                                                                                           | verified | `packages/gato-cli/src/cli.ts:75-96`                                                                                                                                           |
| No command has a machine-readable output today; `update` has `--dry-run`                                                                                                                                                                                                 | verified | `git grep -- "--json" packages/gato-cli/src`: none; `packages/gato-cli/src/cli.ts:37`                                                                                          |
| A project runs the CLI as `npm run gato -- <command>` (`node .gato/bin/gato.mjs`); the bundle is one esbuild file with no runtime dependencies, built for two distributions (`bundle` and `npm`) that differ only in the printed command name                            | verified | `package.json` script `gato`; `packages/gato-cli/bundle.mjs:8,23-24`; `packages/gato-cli/src/cli.ts:98-100`; `gato/CLAUDE.md` "Bundel CLI"                                     |
| `.gato/bin/gato.mjs` is a core file, so a project receives a new CLI with `gato update`; CI fails when the committed bundle is stale                                                                                                                                     | verified | `gato/modules/core.json` `files`; `.github/workflows/gatojs.yml:67-68`                                                                                                         |
| `typescript` is only a dev dependency of `gato-cli`, not bundled; the CLI cannot parse TypeScript at run time without loading the project's own copy                                                                                                                     | verified | `packages/gato-cli/package.json` `devDependencies`; `bundle.mjs`                                                                                                               |
| The guide builds the `notes` feature by hand in nine steps; part 1 writes `module.ts`, i18n files, the `projectModules` entry, the schema, contracts, and empty stubs (`"use server"; export {};`) so the tests fail for the right reason; it names no CLI command       | verified | https://docs.gatojs.com/guides/build-a-feature (read 2026-12-18)                                                                                                               |
| The skill lists the same steps for agents, including the model shape (`@default(uuid(7)) @db.Uuid`, `organizationId ... @db.Uuid`, `@@index([organizationId])`, cascade relation, `schemaRelations`), the query, the command and the page rules                          | verified | `.agents/skills/gato-new-module/SKILL.md` section 2                                                                                                                            |
| Without a `projectModules` entry `gato generate` prints `No changes` and the feature does not reach the registry; the generator discovers files such as `module.ts`, `env.ts`, `events.ts` by existence in the feature folder                                            | verified | `.agents/skills/gato-new-module/SKILL.md` step 2; `packages/gato-cli/src/generate/index.ts:105-120,137`                                                                        |
| A project module key must equal `manifest.name`, must not be `app`, must not be a GatoJS module key, its `requires` must be installed and its `files` must cover `src/features/<key>/**`; the manifest still needs a `version` string                                    | verified | `packages/gato-cli/src/manifest/state.ts:63-97`; `packages/gato-cli/src/manifest/schema.ts:36-71`                                                                              |
| `featureNameFromGlob` takes the folder name from `src/features/<x>/` and rejects `.` and `..`; project names follow `^[a-z][a-z0-9-]{1,49}$`                                                                                                                             | verified | `packages/gato-cli/src/manifest/feature-glob.ts`; `packages/gato-cli/src/assemble/project-names.ts:5`                                                                          |
| Project locales are any BCP 47 codes listed in `locales` of `.gato/state.json`; `gato locales fill <code>` copies missing keys from `en` and reports them                                                                                                                | verified | `packages/gato-cli/src/manifest/schema.ts:88-100`; `packages/gato-cli/src/locales/files.ts`; `docs/specs/2026-12-16-dx3-locales.md` D14                                        |
| Feature messages are flat JSON per locale in `src/features/<x>/i18n/<locale>.json`, with command error texts under `errors`; a shipped test checks that every key exists in every locale                                                                                 | verified | `src/features/dashboard/i18n/en.json`; `src/features/api-keys/i18n/en.json` (`errors`); `src/__tests__/architecture/i18n-keys-exist-in-every-locale.test.ts`                   |
| `defineModule` takes `key`, `nav` (`id`, `href`, `labelKey`, `icon` as a lucide name, `order`), `routePrefixes`, optional `permissions` and `commands`; nav icons render through `lucide-react/dynamic`                                                                  | verified | `src/shared/lib/modules/define-module.ts:37-55`; `src/features/dashboard/module.ts`; `src/shared/components/__tests__/app-sidebar-app-name.test.tsx:41`                        |
| `runCommand` throws `command not declared by module <x>: <key>` when the key is missing from `commands` in `module.ts`; command keys must start with `<module>.`                                                                                                         | verified | `src/shared/lib/commands/run-command.ts:110-117`; `src/shared/lib/commands/define-command.ts:174-195`                                                                          |
| A command found in code must be listed in the module's `extension-points.json`, else the architecture check reports `<key>: missing from EXTENSION_POINTS.md`; `gato generate` builds the catalogue from those files                                                     | verified | `scripts/lib/architecture/extension-points.ts:401-445`; `packages/gato-cli/src/generate/extension-points.ts:203`; `src/features/api-keys/extension-points.json` (`commands`)   |
| The reference command shape: `"use server"`, `defineCommand({ key, module, access, input, failureCode, deniedCode, invalidInputCode, run })`, export `(input: unknown, confirmation?: unknown)` returning `runCommand(...)`, result `OperationResult<T>`                 | verified | `src/features/organizations/services/commands/update-timezone-command.ts`; `src/shared/types/common.ts:1-6`                                                                    |
| The reference query shape: `import "server-only"`, `requireModuleAccess("<x>")`, `where: { organizationId }`; the reference page: `setRequestLocale`, `requireModuleAccess`, then the query                                                                              | verified | `src/features/api-keys/services/queries/api-key-queries.ts`; `src/app/[locale]/(app)/api-keys/page.tsx`                                                                        |
| `server-entrypoints-guard` requires every exported function of a `"use server"` file and of `services/queries/` to call a session guard before Prisma, and `assertServiceModeConfirmed` after `getOrgContext`/`requireModuleAccess`; the analysis is syntactic and local | verified | `src/__tests__/server-entrypoints-guard.test.ts:7-40`; `AGENTS.md` "Tests"                                                                                                     |
| Further shipped checks a scaffold must pass: native uuid ids, entry points in `src/app` covered by a module's `files`, command error codes declared, nav ids catalogued                                                                                                  | verified | `src/__tests__/architecture/prisma-ids-are-native-uuids.test.ts`, `module-entry-points-check-enabled.test.ts`, `command-error-codes.test.ts`, `extension-points-exist.test.ts` |
| The code rules forbid comments other than `// WHY:` and tool directives, so templates cannot carry "fill this in" comments                                                                                                                                               | verified | `CLAUDE.md` "No comments in code"; `.claude/hooks/block-comments.mjs`                                                                                                          |
| The test lock is a Claude Code hook on `Edit`/`Write` while `.gato/phase` says `implement`; a CLI run through a shell is not blocked by it                                                                                                                               | verified | `.claude/hooks/protect-tests.mjs:7-20`; `AGENTS.md` "Agent tools"                                                                                                              |
| Vitest fails a test file that declares no test (`No test suite found in file`, exit 1), so an empty test file would break `npm test`                                                                                                                                     | verified | Vitest 4.1.12 on a file with only an import, run 2026-12-18                                                                                                                    |
| The GatoJS repository is recognised by `gato/gato.json` (task mode strict)                                                                                                                                                                                               | verified | `AGENTS.md` "Tests that try to break the code"; `gato/gato.json`                                                                                                               |
| CI already creates projects from the checked-out GatoJS in a matrix (`core`, single modules, `all`) and runs `prisma migrate dev`, `gato generate` with a diff check, `npm run verify` and `npm run test:integration` inside them                                        | verified | `.github/workflows/gatojs.yml:174-340` ("Assemble")                                                                                                                            |
| `packages/gato-cli/src/commands/` and the other core CLI folders are critical files of the CLI mutation gate                                                                                                                                                             | verified | `packages/gato-cli/mutation-gate.json` `critical`                                                                                                                              |

## Decisions

Messages: the CLI's own output is developer text in English, like every other `gato` command. Every message the generated code shows to app users is an i18n key with text in every project locale (D9), never a literal.

### D1. Command name and shape

Alternatives: (a) `gato new <kind> <args>` only, with no `g` or `generate` alias; (b) `gato generate <kind>` next to today's `gato generate`; (c) `gato g <kind>` as a short alias of (a).
Recommendation: (a). `gato generate` already means "rewrite the generated registry" and must stay argument-free; `new` says the command creates files. `g` is not added: it would read as `generate`, which is the registry command, and the commands are run rarely enough that two extra letters cost nothing. In the `bundle` distribution the usage prints `npm run gato -- new ...`.
Decided by: owner, 2026-12-18

### D2. Kinds in the first version and their arguments

Alternatives: (a) five kinds: `feature <name>`, `model <feature> <Name>`, `query <feature> <name>`, `command <feature> <name>`, `page <feature> <path>`; (b) only `feature`, with flags for the rest; (c) (a) plus `email`, `job`, `subscriber` now.
Recommendation: (a). They are the steps of the guide that every feature repeats, and each has rules a test enforces. (b) cannot add a query to an existing feature. (c) doubles the template surface before the first five are proven by the CI job (D14). Every kind takes the feature first, so the command reads the same for every kind and the target folder is always explicit.
Decided by: owner, 2026-12-18 (as recommended)

### D3. What each kind writes

Alternatives: (a) the list below; (b) a larger default (`feature` also creates a model, a list query, a create command and a form).
Recommendation: (a). Each kind does one thing; a larger default can be a later `--with` flag once the parts exist.

- `feature notes`: `src/features/notes/module.ts` (`key`, one nav item `notes.home` to `/notes` with `--icon`, default `box`, `routePrefixes: ["/notes"]`, `commands: []`), `i18n/<locale>.json` for every project locale (`nav`, `title`, `empty`), `extension-points.json` (the nav item), the index page through the `page` kind, and the `projectModules.notes` entry (`name`, `version: "0.1.0"`, `description`, `files: ["src/features/notes/**", "src/app/[locale]/(app)/notes/**"]`). `--no-page` skips the page and the nav item.
- `model notes Note`: `prisma/schema/notes.prisma` (created, or the model appended), with `id String @id @default(uuid(7)) @db.Uuid`, `organizationId String @map("organization_id") @db.Uuid`, `createdAt`, `updatedAt`, the relation to `Organization` with `onDelete: Cascade`, `@@index([organizationId])` and `@@map("<table>")`; adds `{ "model": "Organization", "field": "notes Note[]" }` to `schemaRelations` and `prisma/schema/notes.prisma` to `files`.
- `query notes list-notes`: `services/queries/list-notes-query.ts` (`import "server-only"`, `requireModuleAccess("notes")`, Prisma call with `where: { organizationId }`), the row type in `contracts/notes.types.ts`.
- `command notes create-note`: `services/commands/create-note-command.ts` (D5), the input schema in `contracts/notes.schemas.ts`, the key `notes.create-note` in `commands` of `module.ts` and in `extension-points.json`, the error codes in `errors` of every locale file.
- `page notes 'notes/[id]'`: `src/app/[locale]/(app)/notes/[id]/page.tsx` with `setRequestLocale`, `requireModuleAccess("notes")` and a heading from an i18n key; `--query <name>` calls that query.

Every run that changed `.gato/state.json`, `module.ts` or `extension-points.json` ends with `gato generate` (`--no-generate` skips it).
Decided by: owner, 2026-12-18 (as recommended)

### D4. Query and command bodies

Alternatives: (a) bodies bound to a model by kind: queries `--kind list|get` (default `list`), commands `--kind create|update|delete|custom` (default `create`); the model is `--model <Name>`, defaulting to the feature's only model; `custom` touches no model and returns success; (b) empty bodies that throw a "not implemented" coded error; (c) one generic body for everything.
Recommendation: (a). A bound body is real code that passes the guards, the tenant-scope guard and the isolation test the `test-writer` writes, and it is the shape the developer would write first. (b) ships code that fails on purpose and needs a comment to explain it, which the rules forbid. `get`, `update` and `delete` take an `id` validated with `idSchema` and filter by `{ id, organizationId }`, so a foreign id behaves like an unknown one. When the feature has no model and the kind needs one, the command refuses: `Feature notes has no model; run: gato new model notes <Name>, or use --kind custom`.
Decided by: owner, 2026-12-18 (as recommended)

### D5. Which command form?

Alternatives: (a) always `defineCommand` + `runCommand`; (b) a plain `"use server"` action with `getOrgContext`/`requireModuleAccess`, `assertServiceModeConfirmed` and `handleCommandError`; (c) a flag choosing one.
Recommendation: (a). It runs the guards and the confirmation in the order ADR-62 fixes, makes the command hookable by other modules, and errors are codes by construction (ADR-88). It needs the `commands` entry and the catalogue entry, which the generator writes (D3). The generated command uses `access: "module"`; `--permission <key>` adds a permission declared in `module.ts`.
Decided by: owner, 2026-12-18 (as recommended)

### D6. Names and paths

Alternatives: (a) strict rules checked before anything is written; (b) normalise any input (`Notes App` to `notes-app`).
Recommendation: (a). A silent rename surprises the developer and the agent reading the report.

- Feature: `^[a-z][a-z0-9-]{1,49}$` (the project-name rule of `project-names.ts`), not `.` or `..` (as in `featureNameFromGlob`), not `app`, not a core or installed GatoJS module key, not an existing `projectModules` key for `feature`, and an existing one for every other kind.
- Command and query names: kebab case, same pattern; file `<name>-command.ts` / `<name>-query.ts`, export `<camelName>Command` / `<camelName>Query`, command key `<feature>.<name>`.
- Model: `^[A-Z][A-Za-z0-9]{1,49}$`, not an existing model in any `prisma/schema/*.prisma`; table name defaults to the snake case plural (`--table` overrides).
- Page path: relative segments of `[a-z0-9-]` or `[param]`, no `.`, `..`, absolute or empty segment, and inside a `routePrefixes` entry of the feature.
- Every resolved target path must stay inside the project directory after resolving symbolic links.

Decided by: owner, 2026-12-18 (as recommended)

### D7. Tests

Alternatives: (a) no test files; the report lists the tests the task needs (for example "isolation test: `src/features/notes/services/__tests__/notes-isolation.integration.test.ts`, two organizations, `listNotesQuery` and `createNoteCommand`") and the matching `gato-task` step; (b) test files with `it.todo` entries named by the rules (isolation, no session, another organization, service mode), with imports and no expected values; (c) an empty test file with the right imports.
Recommendation: (a). The repository rule is that a different agent writes the tests from the plan before the code; a generated file, even with `todo` entries, decides their layout for the `test-writer` and runs from a shell where the test lock hook does not apply. (c) fails `npm test`: Vitest exits 1 on a file without tests. The generators never write a path under `__tests__/`, `*.test.*`, `*.spec.*` or `e2e/`. See open question 1.
Decided by: owner, 2026-12-18 (as recommended)

### D8. Existing files, partial edits and atomicity

Alternatives: (a) plan every write first; refuse the whole run when any file to create exists or any edit conflicts, with each conflict named; JSON and Prisma edits only add missing entries; no `--force`; (b) skip existing files and write the rest; (c) `--force` overwrites.
Recommendation: (a). A half-written feature is worse than none, and overwriting the developer's code is never what a scaffold should do. Edits to `.gato/state.json`, `extension-points.json` and the i18n files add missing keys only; an existing key with different content is left and reported. The `commands` array in `module.ts` is edited only when it is a plain array literal of strings (the shape the `feature` kind writes); otherwise the run refuses and prints the exact line to add, because the bundle has no TypeScript parser (Current state). The writes happen only after the plan passes; a write error stops the run and rolls it back: files the run created are deleted and edited files get their previous content back (kept in memory), so a retry starts from the same state; if the rollback itself fails, the run lists every path it could not restore.
Decided by: owner, 2026-12-18 (as recommended)

### D9. Messages in generated code

Alternatives: (a) templates carry English text; every project locale gets the key, non-English files receive the English text and the report lists them as "to translate" (the DX 3 fill rule); (b) templates carry text for the locales GatoJS ships (`pl`, `en`) and English for the rest; (c) keys only, empty strings.
Recommendation: (a). Generated text is short and generic ("Notes", "No notes yet", "Could not create the note"), the developer replaces it anyway, and one rule works for any BCP 47 locale. (c) shows empty labels in the UI.
Decided by: owner, 2026-12-18 (as recommended)

### D10. Fields on models and contracts

Alternatives: (a) no field options in the first version: the model gets the fixed columns, the contracts get an empty `z.object({})` for `create`/`update` with the id where needed; `create` and `update` refuse when the bound model has a required column without a default outside the fixed ones (`id`, `organizationId`, `createdAt`, `updatedAt`), read by a line scan of the model block, and the message names the columns (`Model Note has required columns: title. Use --kind custom, or write the command by hand`), so the generated call always type checks; (b) `--field title:string --field done:boolean?` mapped to Prisma and Zod; (c) an interactive prompt.
Recommendation: (a). A field language is a design of its own (types, optional, defaults, enums, relations, Zod limits) and the first version should prove the wiring. (b) is listed as a later step (D16). Prompts are bad for agents.
Decided by: owner, 2026-12-18 (as recommended)

### D11. Where templates live and project overrides

Alternatives: (a) templates are TypeScript functions in `packages/gato-cli/src/scaffold/templates/`, bundled into `.gato/bin/gato.mjs`, no override in the first version; (b) template files in the GatoJS source checkout, read through `--source` like `gato add`; (c) (a) plus a project folder `gato-templates/<kind>/` that replaces a template.
Recommendation: (a). The bundle is already the project's CLI and moves with `gato update` together with the rules the templates follow, the command works offline without `--source`, and template functions get type checks and unit tests. (c) is a good later step, but an override can drift from the rules silently, so it needs the D14 check to run on the project's own templates first. See open question 2.
Decided by: owner, 2026-12-18 (as recommended)

### D12. Project mode and GatoJS repository mode

Alternatives: (a) project features only; inside the GatoJS repository (`gato/gato.json` present) the commands refuse with a pointer to https://docs.gatojs.com/contributing/new-kit-module; (b) in the GatoJS repository `feature` writes `gato/modules/<x>.json` and the file owners.
Recommendation: (a). A GatoJS module needs a version, file owners and a release decision that a scaffold should not make. The CI job (D14) runs in a created project, so it still covers the templates. Revisit when a second GatoJS module is started by hand.
Decided by: owner, 2026-12-18 (as recommended)

### D13. Output for people and agents

Alternatives: (a) human text by default; `--json` prints one JSON object (`created`, `updated`, `skipped`, `toTranslate`, `nextSteps`, `tests`) and nothing else on stdout; `--dry-run` prints the same plan without writing; exit code 0 on success, 1 on refusal with every problem listed; (b) human text only; (c) JSON only.
Recommendation: (a). Agents run these commands in a task and must know which files to hand to the `test-writer` and which commands to run next (`npx prisma migrate dev --name <name>`, `npm run db:generate`). `nextSteps` are commands as text, never run by the CLI.
Decided by: owner, 2026-12-18 (as recommended)

### D14. Keeping templates in sync with the rules

Alternatives: (a) a script `scripts/gato/scaffold-smoke.sh` run in the `core` combo of the "Assemble" job in `.github/workflows/gatojs.yml`: in the created project it runs every kind (`feature notes`, `model notes Note`, `query notes list-notes`, `query notes get-note --kind get`, `command notes create-note`, `command notes delete-note --kind delete`, `command notes archive-notes --kind custom`, `page notes 'notes/[id]' --query get-note`), then the script stages its output with `git add -A` (the diff check compares the working tree with the index, so without staging the scaffold's own changes would fail it), and the job's existing steps run `prisma migrate dev`, `gato generate` with the diff check, `npm run verify` (lint, typecheck, the architecture tests including `server-entrypoints-guard`, build) and `npm run test:integration`; the script also adds one isolation test file from `scripts/gato/scaffold-fixture/` that tests the generated query and command with two organizations; (b) unit tests in `gato-cli` that compare template output with literal expected files; (c) both.
Recommendation: (c), with (a) as the gate. Only a real project proves that generated code passes the same checks a developer's code faces, and it fails the moment a core rule changes without the templates. The unit tests in `packages/gato-cli` cover names, refusals, the plan, `--dry-run`, `--json` and the JSON and Prisma edits, with literal expected values; `packages/gato-cli/src/scaffold/` joins the `critical` list of `packages/gato-cli/mutation-gate.json` (a human adds it) because it holds the path checks.
Decided by: owner, 2026-12-18 (as recommended)

### D15. Skills, guide and router

Alternatives: (a) the skill `gato-new-module` and the guide lead with the commands and keep a short "what the command wrote" section per kind, so a reader understands the files and can still work by hand; the `AGENTS.md` Task Router row "New feature or module" names `npm run gato -- new feature <x>`; (b) keep the manual steps as the main path and mention the commands; (c) replace the manual steps completely.
Recommendation: (a). The commands are the fastest correct path, but a newcomer still needs to know why each file exists, and the rules stay true when the commands are not used. The skill and the bundle ship in the same core release, so the skill never names a command the project's CLI lacks. See open question 3.
Decided by: owner, 2026-12-18 (as recommended)

### D16. Later kinds and options

Alternatives: (a) record the candidates and add each in its own spec or plan task after the first version: `email` (`defineEmail` template with `t` keys), `job` (`jobs.ts` entry), `subscriber` (`subscribers.ts` entry, worker-safe), `slot` contribution, `devtools-tab`, `form` (client component calling the command through `useServiceModeAction().run`), `--field` on `model`, `gato-templates/` overrides, GatoJS module mode; (b) plan them all now.
Recommendation: (a).
Decided by: owner, 2026-12-18 (as recommended)

### Security analysis

- **Path traversal and writes outside the project.** All names are checked against strict patterns before any path is built (D6); resolved targets must stay inside the project after following symbolic links; `.` and `..` are rejected as in `featureNameFromGlob`.
- **Code injection through names.** Names are interpolated into TypeScript, JSON and Prisma only after the pattern check, so no quote, newline or template character reaches a file.
- **Gato and generated files.** Every planned path is checked against the hashed files of `.gato/state.json` `modules`, `GENERATED_FILES` and the `gato:*` regions; a hit refuses the run. A scaffold never needs to eject.
- **Generated code keeps the tenant rules.** Queries filter by `organizationId` from `requireModuleAccess`; `get`/`update`/`delete` filter by `{ id, organizationId }` and validate the id with `idSchema`; commands go through `runCommand`, so service mode confirmation and module access run before `run`; pages call `requireModuleAccess`. The runtime tenant-scope guard still catches a filter removed later.
- **Test integrity.** No test path is ever written (D7), so the CLI cannot be used to bypass the test lock of the implement phase.
- **No network, no database, no secrets.** The commands read local files only, do not need `--source`, never run `prisma migrate`, and write no `.env` value.

Mutations to kill (strict mode, `packages/gato-cli`): the `..` check removed; the symbolic link check removed; a Gato file accepted as a target; an existing file overwritten instead of refused; a partial write after one refusal; `organizationId` missing from a query template's `where`; `assertServiceModeConfirmed`/`runCommand` missing from the command template; `requireModuleAccess` missing from the page template; a test path accepted as a target; `--dry-run` writing a file.

### Versions and ADR

- `packages/gato-cli`: minor (0.34.0 to 0.35.0, or the next free): new command, no `gatoFormat` change (the state and manifest shapes do not change). `create-gato-app`: patch for the exact `gato-cli` pin (`gato/CLAUDE.md` "create-gato-app").
- Core: minor, because the bundle `.gato/bin/gato.mjs`, the skill and `AGENTS.md` are core files.
- ADR 105: "`gato new` scaffolds project building blocks from templates in the CLI bundle; generators write no tests and never overwrite files; a CI job runs the scaffold in a created project."

### Docs to update

- In this repository: `.agents/skills/gato-new-module/SKILL.md` (D15), `AGENTS.md` Task Router row and Commands block (`npm run gato -- new feature <x>`), `packages/gato-cli/README.md` command list, ADR 105, release note.
- In `gatojs-docs`: `guides/build-a-feature` and `guides/finish-a-feature` (commands first, then what they wrote), `cli/overview` (new page section for `gato new`).

### Tasks (for the plan)

| Task | Content                                                                                                                                                                                                                                       |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1   | Scaffold core in `packages/gato-cli/src/scaffold/`: name rules (D6), the plan with refusals and atomic writes (D8), Gato file and test path checks, `--dry-run`, `--json` (D13), the `new` entry in `cli.ts` and `args.ts` (D1). No kind yet. |
| T2   | `new feature` (D3, D9), including `projectModules`, `extension-points.json`, the index page and the `gato generate` run.                                                                                                                      |
| T3   | `new model` (D3, D10): Prisma file, `schemaRelations`, `files`.                                                                                                                                                                               |
| T4   | `new query` and `new command` (D3 to D5): templates per kind, contracts, `commands` edit, catalogue entry, error codes in every locale.                                                                                                       |
| T5   | `new page` (D3, D6): path rules, `--query`.                                                                                                                                                                                                   |
| T6   | CI: `scripts/gato/scaffold-smoke.sh`, the fixture isolation test, the step in the `core` combo of "Assemble"; `src/scaffold/` proposed for the CLI mutation gate (D14).                                                                       |
| T7   | Skill, `AGENTS.md`, CLI README, ADR 105, versions, release note; `gatojs-docs` PR (D15).                                                                                                                                                      |

T1 comes first; T2 to T5 depend on T1 and on each other only through T2 (a feature must exist); T6 needs T2 to T5; T7 last. Each task is one branch and one pull request (`gato-ship`).

## Open questions

Each question has a recommendation, so the owner can answer "yes".

1. [decided by the owner, 2026-12-18, as recommended] Should the generators write no test files at all and only list the tests the task needs in their report (D7)? Options: (a) no test files (Recommended): the `test-writer` keeps full control of the tests, as the repository rule says; (b) files with `it.todo` entries and imports, no expected values: a ready checklist, but the generator decides the test layout and writes test paths from a shell; (c) an empty test file: rejected, Vitest fails a file without tests.
2. [decided by the owner, 2026-12-18, as recommended] Should the first version have no project-specific template overrides (D11)? Options: (a) no overrides now, `gato-templates/` later once the CI check can run on them (Recommended): templates always match the rules of the project's core version; (b) overrides in the first version: projects can shape generated code to their style at once, but an override can drift from the rules unnoticed.
3. [decided by the owner, 2026-12-18, as recommended] Should the skill `gato-new-module` and the guide lead with `gato new` and keep a short "what the command wrote" section, rather than keep the manual steps as the main path (D15)? Options: (a) commands first, manual steps explained (Recommended): the fastest correct path for agents and newcomers, and the reason for each file stays documented; (b) manual steps first, commands as a shortcut: no change in how the guide reads, but agents keep doing a dozen steps by hand.
4. [decided by the owner, 2026-12-18, as recommended] Should `gato new command` default to `--kind create` and `gato new query` to `--kind list`, refusing kinds that need a model when the feature has none (D4)? Options: (a) yes, with `--kind custom` for commands that touch no model (Recommended): generated bodies are real, guarded code; (b) empty bodies that throw a "not implemented" error: works without a model, but ships code that fails on purpose and cannot explain itself without a comment.
5. [decided by the owner, 2026-12-18, as recommended] Should the CI check run inside the existing `core` combo of the "Assemble" job rather than in a new workflow (D14)? Options: (a) the `core` combo (Recommended): reuses the created project, the database and the verify step, a few more minutes on one matrix entry; (b) a separate workflow on changes to `packages/gato-cli/src/scaffold/**`: faster pull requests elsewhere, but a core rule change that breaks the templates is not caught on its own pull request.
