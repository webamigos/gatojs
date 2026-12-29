# Discrepancies and findings from writing the wa-kit documentation, part 2

Date: 2026-10-30 · Code state: branch `docs/part-2`, started from `dcaac50` (`76ca2d7` on `main`)

This note collects the discrepancies between the code and `AGENTS.md`, `CLAUDE.md`, `kit/CLAUDE.md`, `README.md`, `kit/README.md`, the CI workflows and the specs that came up while writing part 2 of the documentation.
The code is not being fixed. The documentation describes what the code does. Every entry has the fields: Document, Code, Proposal, Status. The part 1 entries are in the [part 1 note](2026-10-27-docs-discrepancies.md).

## R1. `AGENTS.md` does not describe the `wa:ci-integration` region, the `auditSinks` array, the `ciSteps` field or the file `src/i18n/locales.generated.ts`

- **Document:** `AGENTS.md`, section "Modules and generated files", lists as joining points `src/modules.generated.ts`, `src/modules.client.generated.ts` and the regions in `prisma/schema/auth.prisma`, `prisma/schema/organizations.prisma`, `.env.example` and `docker-compose.yml`. It also lists the optional feature files (`env.ts`, `auth.ts`, `auth-client.ts`, `i18n/{pl,en}.json`).
- **Code:** `.github/workflows/ci.yml` has the region `# wa:ci-integration:start/end` (lines 70 and 89), which the generator fills from the `ciSteps` field of the manifests (`kit/cli/src/manifest/schema.ts`). A feature may have an `audit-sink.ts` file, from which the generator builds the `auditSinks` array in `src/modules.generated.ts`. `grep` over `AGENTS.md`, `CLAUDE.md` and `kit/CLAUDE.md` finds none of these three terms. The third generated file, `src/i18n/locales.generated.ts` (`generatedFiles` in `kit/kit.json`), is listed neither in `AGENTS.md` ("Modules and generated files") nor in `CLAUDE.md` ("Generated files"), which only say not to edit `src/modules.generated.ts` and `src/modules.client.generated.ts`. The `wa:ci-integration` region is protected in `CLAUDE.md` by a pattern ("nor the `wa:*:start/end` regions"), but it is not named; it is missing from the explicit list of regions in `AGENTS.md` (clarified in Task 11).
- **Proposal:** add `.github/workflows/ci.yml` (`# wa:ci-integration:start/end`) to the list of regions, `audit-sink.ts` (`auditSink`) to the list of feature files, and mention `ciSteps` in the manifest; add `src/i18n/locales.generated.ts` to the list of generated files in `AGENTS.md` and `CLAUDE.md`.
- **Status:** open.

## R2. `kit/README.md` describes the CLI gate without lint

- **Document:** `kit/README.md`, section "Developing the kit" (line 64): the CLI gate is "typecheck, tests, bundle build".
- **Code:** `kit/cli/package.json`, the `verify` script: `npm run lint && npm run typecheck && npm test && npm run build`. `kit/CLAUDE.md` describes it correctly ("lint → typecheck → tests → bundle build").
- **Proposal:** add lint in `kit/README.md` (a change in Task 12 of part 2).
- **Status:** fixed in Task 12 (`kit/README.md`, "Developing the kit": "lint → typecheck → tests → bundle build").

## R3. The "Bundle is up to date" step in `kit.yml` cannot fail

- **Document:** `kit/CLAUDE.md`, section "CLI bundle": "CI checks `git diff --exit-code -- .wa/bin/wa.mjs`: an outdated bundle stops the job".
- **Code:** `.github/workflows/kit.yml`, job `cli`. The "Verify CLI" step runs `npm run verify --prefix kit/cli`, which ends with `npm run build`, that is it rebuilds `.wa/bin/wa.mjs`. The next step, "Kit state and generated files are up to date", runs `git diff --exit-code` on the whole tree, so an outdated bundle already stops the job there. Only after it comes the "Bundle is up to date" step (`git diff --exit-code -- .wa/bin/wa.mjs`), which always passes once the previous step has passed. Original source: [draft review note](2026-10-30-docs-part-2-draft-review.md), item 11.
- **Proposal:** either move the "Bundle is up to date" step before the step with `git diff --exit-code` on the whole tree (right after "Verify CLI"), or remove it as redundant. In both cases fix the sentence in `kit/CLAUDE.md`.
- **Status:** open.

## R4. The plan 3 spec gives an exact list of sensitive keys, the code matches fragments

- **Document:** [plan 3 spec](../specs/2026-10-28-wa-kit-plan-3-modules-design.md), §5, "My decisions": `SENSITIVE_KEYS` are `password`, `passwordHash`, `secret`, `token`, `accessToken`, `refreshToken`, `apiKey`, `hashedKey`, `authorization`, `cookie`, compared case-insensitively.
- **Code:** `src/features/audit-logs/services/redact.ts`: a key is sensitive when, after lowercasing and removing `-` and `_`, it contains a fragment from the list `password`, `secret`, `token`, `apikey`, `authorization`, `cookie`, `privatekey`, `hashedkey` (extended during the review of PR #6, commits `012fe4d` and `3746be8`). The result of `toJSON` is redacted too.
- **Proposal:** add an annotation to the spec that the list was replaced by fragment matching. The documentation describes the code ([D41](../../decyzje.md#d41)).
- **Status:** open.

## R5. The manifest field `workspaces` exists, but no code reads it

- **Document:** design doc §4.3 announces generated `workspaces` in `package.json`; plan 2 (D3) leaves them static.
- **Code:** `moduleManifestSchema` in `kit/cli/src/manifest/schema.ts` has `workspaces: z.array(z.string()).default([])`, but `grep -rn workspaces kit/cli/src` finds nothing outside the tests and the schema. The root `package.json` has a fixed `["packages/*", "apps/*"]`.
- **Proposal:** remove the field from the schema or describe it in `kit/CLAUDE.md` as reserved for a future `worker` module. Documentation: [D29](../../decyzje.md#d29).
- **Status:** open.

## R6. The ownership test checks where the `compose` file lives, but not the `ciSteps` file

- **Document:** [plan 3 spec](../specs/2026-10-28-wa-kit-plan-3-modules-design.md), §3: "every file belongs to exactly one manifest"; `kit/CLAUDE.md` says nothing about `ciSteps`.
- **Code:** `checkOwnership` in `kit/cli/src/kit/ownership.ts` reports `composeOutsideModule` when the file from the `compose` field does not belong to the module's files. The `ciSteps` field (added in commit `2e8db6e`) has no counterpart: a manifest can point to a CI steps file that belongs to another module or to `core`, and the test passes. The fragment is read from the project directory, so in a project without the file's owning module `wa generate` ends with a read error.
- **Proposal:** add `ciStepsOutsideModule` to the report, analogous to `composeOutsideModule`. Documentation: [D38](../../decyzje.md#d38), [D45](../../decyzje.md#d45).
- **Status:** open.

## R7. Plan 2 says placeholders apply "never in tests", the code does not check it

- **Document:** [plan 2](../plans/2026-10-27-wa-kit-plan-2-cli.md), decision D6: replacement "works only in files from `placeholderFiles`, never in tests".
- **Code:** `applyPlaceholders` in `kit/cli/src/assemble/placeholders.ts` only checks whether the file is on the `placeholderFiles` list. A test added to the list would be changed. The "No placeholders left in the project" step in `kit.yml` skips tests in `git grep`, so it would not stop it either (original source: draft review note, item 16).
- **Proposal:** a test in `kit/cli` that rejects `placeholderFiles` entries matching `__tests__/` or `*.test.*`. Documentation: [D32](../../decyzje.md#d32).
- **Status:** open.

## R8. `wa add` does not add the module's variables to `.env`; `kit/README.md` does not say so

- **Document:** `kit/README.md`, "Commands in a project": `wa add` "copies the files of the module and of its dependencies, adds the npm dependencies and runs `wa generate`"; the `api-keys` row in the modules table only says that `wa create` does not generate `API_KEY_PEPPER`.
- **Code:** `add` in `kit/cli/src/commands/add.ts` neither reads nor writes `.env`; `wa generate` only fills the `wa:modules` region in `.env.example`. `.env` is created once, in `create` (`writeEnvFile`). Run of 2026-10-30 (Task 3): after `wa add api-keys` in a project with `uploads`, `.env` has no `API_KEY_PEPPER`, so `parseEnv` in `src/shared/lib/env.ts` throws `Nieprawidłowe zmienne środowiskowe: API_KEY_PEPPER: …` on the first read of `env`. Symmetrically, `wa remove` leaves the module's variables in `.env` (checked for `S3_*`).
- **Proposal:** add to `kit/README.md` the step "copy the new variables from the `wa:modules` region in `.env.example` to `.env`", or print it in `add` next to the migration hint; an entry for `znane-ograniczenia.md` (Task 12). Documentation: [16-cli-wa.md](../../16-cli-wa.md#add-po).
- **Status:** documentation fixed in Task 12: `kit/README.md` ("Commands in a project") says that `add` does not change `.env`, and [znane-ograniczenia.md](../../znane-ograniczenia.md#add-env) has an entry. Code: open (report to the kit).

## R9. `wa create` requires `git` even with `--no-git`

- **Document:** `kit/README.md`, the `wa create` options table: `--no-git` "Skips `git init` and the first commit"; the note under the table ties the `git` requirement only to the commit.
- **Code:** `assemblableFiles` → `listKitFiles` in `kit/cli/src/kit/files.ts` runs `git -C <kit> ls-files` on every `create` and `add` with a local source. Without `git` in `PATH`, `create --no-git` ends with `spawn git ENOENT` and the project directory is removed (run of 2026-10-30, Task 3). A kit directory without `.git` gives `<ścieżka> nie jest repozytorium git` in `create` too, not only in `add` (an addition to item 8 of the draft review note).
- **Proposal:** write in `kit/README.md` that `git` is always required and `--no-git` only skips the project repository (Task 12). Documentation: [16-cli-wa.md](../../16-cli-wa.md#create-opcje).
- **Status:** fixed in Task 12: `kit/README.md`, the `wa create` options table (`--no-git`), and an entry in [znane-ograniczenia.md](../../znane-ograniczenia.md#cli-male).

## R10. The ownership test does not enforce "exactly one owner" for dependencies

- **Document:** the test name in `kit/cli/src/kit/__tests__/ownership.test.ts`: "every file and every dependency has exactly one owner"; [plan 3 spec](../specs/2026-10-28-wa-kit-plan-3-modules-design.md) §3 speaks of one owner per file.
- **Code:** `checkOwnership` in `kit/cli/src/kit/ownership.ts` counts owners only for files (`multiOwned`). For dependencies it checks that each one in `package.json` is declared in some manifest in that section (`unownedDependencies`) and that the versions match (`dependencyMismatch`); two manifests with the same dependency in the same section and version produce no entry. Run of 2026-10-30 (Task 4): `zod` `^4.3.6` added to `dependencies` in `kit/modules/audit-logs.json` next to `core`, the test on the repository passes. Consequence: `wa remove` of such a module leaves the dependency as long as another module declares it (`removeDependencies`).
- **Proposal:** either add `multiOwnedDependencies` to the report, or rename the test to "every file has one owner, every dependency has an owner". Documentation: [16b-rozwoj-kitu.md](../../16b-rozwoj-kitu.md#wlasnosc), [D30](../../decyzje.md#d30).
- **Status:** open.

## R11. `kit/CLAUDE.md` does not list bumping the kit version among the release steps

- **Document:** `kit/CLAUDE.md`, "Assembly and release": "Release: bump `version` of the changed modules, run `npm run wa -- kit sync`, merge to `main`; a human sets the tag `v<version>`." It does not say that this means `version` in `kit/kit.json` or that it has to be bumped. `kit/README.md` ("Developing the kit") only says that the kit version from `kit/kit.json` determines the tag.
- **Code:** `cloneKit` in `kit/cli/src/kit/source.ts` clones `v<kitVersion>`, and a project's `kitVersion` is `version` from `kit/kit.json` (`create.ts`, `kit-sync.ts`). Without bumping `kit/kit.json` a new release would have the name of a tag that already exists and points to the previous commit. In plan 3 `core` went from `0.1.0` to `0.4.0`, while `kit/kit.json` stayed at `0.1.0` (the first tag, `v0.1.0`, was set on the final commit of the plan, so there was no conflict here).
- **Proposal:** add to `kit/CLAUDE.md` the step "bump `version` in `kit/kit.json`" and the annotated tag command (`git tag -a v<version> -m "wa-kit v<version>"`). Documentation: [16b-rozwoj-kitu.md](../../16b-rozwoj-kitu.md#wydanie), [D46](../../decyzje.md#d46).
- **Status:** open.

## R12. The rule "a module does not edit core files" versus the practice of kit modules in plan 3

- **Document:** `AGENTS.md`, "Modules and generated files": "A module does not edit core files"; `CLAUDE.md`, "Generated files": the same sentence; `kit/CLAUDE.md`, "Modules and manifest": "You change a module's files: bump its `version`", with no word about core files the module needs.
- **Code:** every plan 3 module needed changes to `core` files, and most of them went in with the module commits without bumping the `core` version (bumps only in `c8a0ffd`, `102b706`, `2e8db6e`):
  - seams: `trackAudit` in `src/features/organizations/services/commands/member-commands.ts` (`9569cbc`), `requestConfirmation` in `src/shared/components/service-mode/use-service-mode-action.tsx` (`6279545`), `src/proxy.ts` (`7b069fc`);
  - test configuration: `src/test/integration/setup-env.ts` (`c6c26c4`, `2199cea`, `76b5956`), `e2e/env.ts` (`76b5956`; `102b706` with a bump), `vi.mock("@/modules.generated", …)` in `src/shared/lib/__tests__/env.test.ts` (`102b706`), `stryker.integration.config.json` (`04ce5d3`), the `UNGUARDED_ALLOWED` exception in `src/__tests__/server-entrypoints-guard.test.ts` (added in `b3da758`, removed in `0b5c91d`);
  - the mutation gate: `critical` and `allowed` in the root `mutation-gate.json` (`c8b5f74`, `c6c26c4`, `36dd132`).
  Consequence: a project with `core` alone gets `critical` directories of absent modules, `allowed` entries for `api-keys` files and the values `API_KEY_PEPPER`, `S3_*` in test files; harmless, because `checkMutationGate` (`scripts/lib/mutation-gate.ts`) only evaluates files from the report.
- **Proposal:** add to `kit/CLAUDE.md` that a kit module may need changes to core files (test setup, `mutation-gate.json`, seams), which are made in a separate `core` commit that bumps its version; or move the modules' test values into module files (for example through a region generated from the manifest). Documentation: [16b-rozwoj-kitu.md](../../16b-rozwoj-kitu.md#nowy-modul-kitu).
- **Status:** the maintainer's decision (2026-11-02): clarify the rule. `kit/CLAUDE.md` ("Modules and manifest") says that a core change a module needs is made in a separate commit with a `core` bump; `AGENTS.md`/`CLAUDE.md` unchanged (the rule for modules in a project). The earlier plan 3 commits stay as they are.

## R13. `AGENTS.md` does not list the core entry points for modules, and the service mode contract in the UI knows only `run`

- **Document:** `AGENTS.md`, "Modules and generated files", describes only generated files and regions as joining points. "Data and organizations" says: "The UI calls the command through `useServiceModeAction().run(command, input)` … Modules do not write their own dialog".
- **Code:** the core has entry points that kit modules and project modules import: `trackAudit` and `auditActor` (`src/shared/lib/audit.ts`), the fields `auditActions`, `apiScopes`, `uploadPurposes` in `ModuleDef` (`src/shared/lib/modules/define-module.ts`) and `requestConfirmation()` in `useServiceModeAction` (`src/shared/components/service-mode/use-service-mode-action.tsx`). `grep` over `AGENTS.md`, `CLAUDE.md` and `kit/CLAUDE.md` finds none of them. `<FileUpload>` (`src/features/uploads/components/file-upload.tsx`) does not call `run` but `requestConfirmation()`, and sends the confirmation in a `fetch` form to `POST /api/uploads`; the dialog still comes from the core.
- **Proposal:** add to `AGENTS.md` ("Modules and generated files") a paragraph about entry points (calling `trackAudit` after a successful write, declarations in `defineModule` as plain data that do nothing without a module that handles them), and to "Data and organizations" a sentence that a call from outside a server command (an API route through `fetch`) gets the confirmation through `requestConfirmation()`, and the route checks it with `assertServiceModeConfirmed`. Documentation: [12-moduly-kitu.md](../../12-moduly-kitu.md#punkty-wejscia).
- **Status:** open.

## R14. `02b-rejestr-i-generator.md` describes the registry and generator from before plans 2 and 3

- **Document:** `docs/02b-rejestr-i-generator.md` (header `012fe4d`): the table in "Module registry" says that `modules` is read by "nobody in the application code"; "Feature detection" quotes `const LOCALES = ["pl", "en"];`; "`wa:*` regions" speaks of four regions and quotes `regionTargets` without `wa:ci-integration`; the `kitStateSchema` Reference lacks the fields `kitRepo`, `project`, `locales`, `projectModules`, and `moduleManifestSchema` lacks the field `ciSteps`; the "Generated files" table has neither `src/i18n/locales.generated.ts` nor the `wa:ci-integration` region; the sentence "The `api-keys` module adds `moduleEnvSchemas`" leaves out `uploads`.
- **Code:** `modules` from `src/modules.generated.ts` is read by `knownApiScopes` (`src/features/api-keys/services/api-scopes.ts`), `listUploadPurposes` (`src/features/uploads/services/upload-purposes.ts`) and `<AuditTrail>` (`src/features/audit-logs/components/audit-trail.tsx`); `kit/cli/src/generate/index.ts` takes the languages from `state.locales` and writes `LOCALES_FILE = "src/i18n/locales.generated.ts"`; `regionTargets` in `kit/cli/src/generate/targets.ts` has five entries (including `.github/workflows/ci.yml`, marker `ci-integration`); `kitStateSchema` in `kit/cli/src/manifest/schema.ts` has `kitRepo`, `project`, `locales` and `projectModules`; `uploads` has `env.ts`, so it ends up in `moduleEnvSchemas`. Registration of project modules (`registeredModules` in `kit/cli/src/manifest/kit-state.ts`) is not described either.
- **Proposal:** fix 02b in Task 9 of part 2. The file [12-moduly-kitu.md](../../12-moduly-kitu.md#szwy-generowane) describes the state from the code.
- **Status:** fixed in Task 9.

## R15. The kit test `audit-log-view.test.tsx` depends on the registry contents; the action `delivery.received` from the examples breaks a project's `npm run verify`

- **Document:** `docs/09b-implementacja-i-bramki.md` ("Audit log in a project feature", "API routes") and [plan 3 spec](../specs/2026-10-28-wa-kit-plan-3-modules-design.md) §5 use as an example the action `delivery.received`, which a project feature declares in `auditActions`.
- **Code:** the test "shows the raw action when the action has no declaration" in `src/features/audit-logs/components/__tests__/audit-log-view.test.tsx` renders `AuditLogView` on the real `clientModules` (without `vi.mock("@/modules.client.generated")`, unlike `audit-log-view-labels.test.tsx`) and expects the raw text `delivery.received`. In the Task 6 run (a project from `v0.1.0`, `audit-logs` and a project feature declaring `delivery.received`) `npm run verify` failed: `Tests  1 failed | 1455 passed (1456)`, `Unable to find an element with the text: delivery.received`. After renaming the action to `delivery.accepted` the run was green.
- **Proposal:** in the kit test, mock the registry or use an action name a project will not declare (for example with a `test.` prefix); until the fix, change the examples in 09b to another action. `docs/13b-modul-audit-logs-uzycie.md` describes the symptom in "Common problems".
- **Status:** fixed ([PR #12](https://github.com/webamigos/wa-kit/pull/12)). 09b fixed in Task 11: the sections "Audit log in a project feature" and "API route with a key in a project feature" refer to 13b and 14b (examples with `delivery.accepted`) and no longer contain `delivery.received`. Code: the test mocks `@/modules.client.generated` (`audit-logs` 0.1.1). Entry removed from [znane-ograniczenia.md](../../znane-ograniczenia.md#moduly-male) and from "Common problems" in 13b.

## R16. The plan 3 spec announces the `API` channel for requests with a key, the kit code does not write it

- **Document:** [plan 3 spec](../specs/2026-10-28-wa-kit-plan-3-modules-design.md) §5, "Channel": an entry has `channel` (`API` for requests authenticated with a key) and `credentialId`.
- **Code:** `src/shared/lib/audit.ts` and `writeAuditLog` accept `channel` and `credentialId`, but no kit file sets them (`grep -rn "channel\|credentialId" src` outside `audit-logs` and `audit.ts` finds nothing). The only route with a key, `GET /api/v1/organization`, only reads and does not call `trackAudit`.
- **Proposal:** no code change; the documentation (`13-modul-audit-logs.md`, "Events of the core and kit modules") says that project code fills in the fields.
- **Status:** informational.

## R17. The value `INTEGRATION_DATABASE_URL=wa_app_test` for runs does not work in a project with a different set of modules

- **Document:** the part 2 plan, "Global Constraints" (databases in `wa-kit-db-1`: `wa_app_test` for integration tests) and the Task 6 brief (a run with `INTEGRATION_DATABASE_URL` set to `wa_app_test`).
- **Code:** `src/test/integration/global-setup.ts` runs `npx prisma db push` with the project's schema. A project with `audit-logs` alone has no `api_keys` and `uploads` tables, so `db push` on `wa_app_test` (with a row in `api_keys`) stopped at ``You are about to drop the `api_keys` table, which is not empty (1 rows).`` and the tests did not run. Forcing it (`--accept-data-loss`) would delete the data of the kit's test database.
- **Proposal:** in the Task 7–8 runs use a separate database `<slug>_runs_test` in `wa-kit-db-1` (`globalSetup` creates it); Task 6 used `audit_demo_runs_test`. Add this database to the list of databases from runs in the Task 13 report.
- **Status:** workaround applied in Task 6.

## R18. The `api-keys` commands check access before validation, and a validation error gives a generic message

- **Document:** `AGENTS.md`, "Structure": "Server actions: validation → authorization → service call"; `docs/06-wzorce-kodu.md` ("Order of steps in a new command": `try` covers the whole body, validation before the context).
- **Code:** `createApiKeyCommand`, `revokeApiKeyCommand` and `deleteApiKeyCommand` (`src/features/api-keys/services/commands/api-key-commands.ts`) call `requireModuleAccess` before `try`, then `assertServiceModeConfirmed`, and only then `parse` the schema. `ZodError` is not a `DomainError`, so `handleCommandError` returns a generic message ("Failed to create the key") and logs the error at the `error` level. Security is not affected (Prisma is behind the guard and the confirmation); the same kind of deviation in the core is described by R37 of the part 1 note.
- **Proposal:** no code change; `docs/14-modul-api-keys.md` ("Components, commands and services") describes the messages, and the example of a custom route in `14b` validates input in the service.
- **Status:** informational.

## R19. Links to the description of the pepper and of the route with a key lead to a shortened section in 12

- **Document:** `docs/10-wdrozenie.md` ("Production variables", the `API_KEY_PEPPER` row, the "pepper" link), `docs/07-i18n-mail-env.md` ("When and how validation works") and `docs/09b-implementacja-i-bramki.md` ("API route with a key in a project feature") link to `12-moduly-kitu.md#api-keys`; after 12 was rewritten that section has one sentence, and the pepper, the `authenticateApiKey` contract and the route with a key are in [14-modul-api-keys.md](../../14-modul-api-keys.md#pepper) and [14b-modul-api-keys-uzycie.md](../../14b-modul-api-keys-uzycie.md#wlasna-trasa).
- **Code:** not applicable.
- **Proposal:** in Task 11 change the links to the sections "Configuring the pepper" in 14 and "Route with a key and a service with an organization filter" in 14b; fix the example in 09b with the `delivery.received` action according to R15.
- **Status:** fixed. `07-i18n-mail-env.md` links to [14-modul-api-keys.md](../../14-modul-api-keys.md#pepper) (Task 10); `10-wdrozenie.md` (the `API_KEY_PEPPER` row) to `14-modul-api-keys.md#pepper`, and `09b-implementacja-i-bramki.md` ("API route with a key in a project feature") to `14b-modul-api-keys-uzycie.md#wlasna-trasa`, `14-modul-api-keys.md#authenticate`, `#bez-orgcontext` and `#pepper` (Task 11).

## R20. D44: the 404 response of `GET /api/uploads/<id>` has `X-Content-Type-Options: nosniff` from `next.config.ts`

- **Document:** [D44](../../decyzje.md#d44), "Decision", last item: "the 404 response does not have these headers" (`X-Content-Type-Options: nosniff` and `Content-Security-Policy`).
- **Code:** `readUploadForDownload` adds these headers only to 200 responses, but `next.config.ts` adds security headers (including `X-Content-Type-Options: nosniff`) to every path (`source: "/(.*)"`). On the built server in the Task 8 run the 404 response had `X-Content-Type-Options: nosniff` and did not have `Content-Security-Policy`.
- **Proposal:** in D44 narrow the sentence to the headers the route sets ("the route does not add the file headers or `Content-Security-Policy` to a 404"). `docs/15-modul-uploads.md` ("Download") describes the state from the run.
- **Status:** fixed in D44 (Task 8).

## R21. D45: local integration tests with MinIO do not require `INTEGRATION_S3_ENDPOINT`

- **Document:** [D45](../../decyzje.md#d45), "Consequences": "Local integration tests with MinIO require `INTEGRATION_S3_ENDPOINT` and their own container; the region works only in CI."
- **Code:** `src/test/integration/setup-env.ts` has the default `http://localhost:9000` and the bucket `<slug>-uploads`, that is the MinIO values from the project's `docker-compose.yml` (services `minio` and `minio-init`). The variable is needed only when MinIO runs on another port (in the Task 8 run port 9000 was taken by another project's MinIO, so the tests got `INTEGRATION_S3_ENDPOINT=http://localhost:9100`).
- **Proposal:** in D45 write that locally the tests use MinIO from `docker compose up -d`, and `INTEGRATION_S3_ENDPOINT`/`INTEGRATION_S3_BUCKET` change the address and the bucket. `docs/15b-modul-uploads-uzycie.md` ("Testing") describes this from the code.
- **Status:** fixed in D45 (Task 8).

## R22. `storage.integration.test.ts` leaves objects in the test bucket

- **Document:** `AGENTS.md`, "Tests" (integration tests on a `_test` database; nothing about cleaning up storage).
- **Code:** `src/features/uploads/services/__tests__/storage.integration.test.ts` writes the objects `orgs/o1/test/<uuid>.txt` and `orgs/o2/test/<uuid>.txt` and does not delete them (`read-upload.integration.test.ts` and `uploads-isolation.integration.test.ts` delete theirs in `afterAll`). After the Task 8 run seven such objects were left in the `upload-demo-uploads` bucket.
- **Proposal:** in the kit test collect the keys and delete them in `afterAll` (report to the kit). `docs/15b-modul-uploads-uzycie.md` ("Testing") warns against pointing tests at a bucket with data.
- **Status:** fixed ([PR #12](https://github.com/webamigos/wa-kit/pull/12)): the test deletes the written keys in `afterAll` (`uploads` 0.2.1). Entry removed from [znane-ograniczenia.md](../../znane-ograniczenia.md#moduly-male), the warning in 15b replaced.

## R23. 01 and 09b link to removed `uploads` sections in 12

- **Document:** `docs/01-uruchomienie.md` ("MinIO") links `12-moduly-kitu.md#uploads` (the section has one sentence), `docs/09b-implementacja-i-bramki.md` ("Files in a project feature") links `12-moduly-kitu.md#uploads` and `12-moduly-kitu.md#usuwanie` (the anchor does not exist).
- **Code:** not applicable.
- **Proposal:** in Task 11 change the links to [15-modul-uploads.md](../../15-modul-uploads.md) (`#minio`, `#usuwanie`) and [15b-modul-uploads-uzycie.md](../../15b-modul-uploads-uzycie.md#uzycie); in 09b the example purpose `delivery-photo` matches the Task 8 run.
- **Status:** fixed in Task 11. `01-uruchomienie.md` links to `15-modul-uploads.md#minio` (the only change in 01, SHA unchanged); `09b-implementacja-i-bramki.md` ("Files in a project feature") to `15b-modul-uploads-uzycie.md` (`#wlasny-cel`, `#formularz`, `#zapis-id`, `#usuwanie-z-encja`) and `15-modul-uploads.md` (`#szwy`, `#usuwanie`, `#minio`).

## R24. `filename*` in `Content-Disposition` leaves `*`, `(` and `)` unencoded

- **Document:** RFC 5987/8187 (`attr-char`: letters, digits and ``!#$&+-.^_`|~``) and [plan 3 spec](../specs/2026-10-28-wa-kit-plan-3-modules-design.md) §7 ("A correct `Content-Disposition` (RFC 6266, `filename*`)").
- **Code:** `src/features/uploads/services/content-disposition.ts` encodes `filename*` with `encodeURIComponent` and only replaces `'` with `%27`; `encodeURIComponent` leaves `!~*()` (`encodeURIComponent("a!~*()b.png")` gives `a!~*()b.png`). `*`, `(` and `)` are not `attr-char`, so a name with parentheses gives a value that does not match the RFC syntax.
- **Proposal:** in the kit code also replace `*`, `(`, `)` with `%2A`, `%28`, `%29` and add a test case (report to the kit). `docs/15-modul-uploads.md` ("Download") describes the behaviour from the code.
- **Status:** fixed ([PR #12](https://github.com/webamigos/wa-kit/pull/12)): `filename*` also encodes `(`, `)` and `*` (`uploads` 0.2.1). Entry removed from [znane-ograniczenia.md](../../znane-ograniczenia.md#moduly-male), the description in 15 corrected.

## R25. `mutation.yml` does not start MinIO, and the Stryker integration run covers the `uploads` tests

- **Document:** `AGENTS.md`, "Tests" (`.github/workflows/mutation.yml` run by hand, a full run before a kit release) and [D26](../../decyzje.md#d26).
- **Code:** `.github/workflows/mutation.yml` has only the `postgres:16` service and has neither the `wa:ci-integration` region nor the MinIO steps, and the "Run Stryker (integration)" step runs `npm run test:mutation:integration` with `vitest.integration.config.ts`, that is also `src/features/uploads/services/__tests__/*.integration.test.ts`, which connect to S3 at `http://localhost:9000` (`setup-env.ts`, `storage.integration.test.ts`). The `mutate` list in `stryker.integration.config.json` covers `src/features/*/services/**/*.ts`. Without MinIO the `uploads` tests fail already in Stryker's initial run, so the integration run in this workflow, in the kit repository and in a project with `uploads`, will most likely end with an error (a conclusion from the workflow and test code; the workflow was not run). The `integration` job in `ci.yml` has these steps in the `wa:ci-integration` region.
- **Proposal:** add the `# wa:ci-integration:start/end` region to `mutation.yml` before the "Run Stryker (integration)" step and add this file to the generator's regions (report to the kit). `docs/08-testy.md` ("CI") describes the state from the code.
- **Status:** fixed ([PR #12](https://github.com/webamigos/wa-kit/pull/12)): `mutation.yml` has a `wa:ci-integration` region filled by `wa generate` (`core` 0.5.3, a new target in `kit/cli/src/generate/targets.ts`). Entry removed from [znane-ograniczenia.md](../../znane-ograniczenia.md#moduly-male), the description in 08 and D45 corrected.

## R26. The "Verified against code" headers pointed to commits outside the history of `main`

- **Document:** `docs/01-uruchomienie.md` and `docs/10-wdrozenie.md` (`09744c4`), `docs/07-i18n-mail-env.md` (`f965e0a`), `docs/09b-implementacja-i-bramki.md` (`a4d5af3`), line 11. `git merge-base --is-ancestor <sha> HEAD` gives false for all three, and `git branch -a --contains` lists no branch: these commits are not reachable from any branch (same subject and date as commits on `main`, so most likely versions from before the module branches' history was rewritten).
- **Code:** the counterparts on `origin/main` (same commit subject, same date): `09744c4` → `1166d08` ("ci(kit): assemble uploads and all combos"), `f965e0a` → `e2a4a2a` ("fix(api-keys): confirm before revoking or deleting keys"), `a4d5af3` → `0b5c91d` ("fix(uploads): flatten images, forbid xml and sandbox downloads"). The local `main` branch (`5b2d308`) is behind `origin/main` (`76ca2d7`) and contains none of them; `origin/main` is an ancestor of `docs/part-2`. Result of `git diff <old> <counterpart> -- <files from "Sources">` (without paths in `node_modules/` and external documentation, which are not in git):
  - 01: 41 paths, empty diff;
  - 07: 45 paths, empty diff;
  - 09b: 25 paths, empty diff;
  - 10: 31 paths, non-empty diff: `src/proxy.ts`, matcher `"/((?!api|_next|_vercel|.*\\..*).*)"` → `"/((?!api(?:/|$)|_next|_vercel|.*\\..*).*)"` (commit `7b069fc` "fix(app): run i18n proxy for paths that only start with api", which is in the history of `1166d08` and not in the history of `09744c4`).
- **Proposal:** in 01, 07 and 09b the SHA replaced with the counterpart from `main`, date unchanged (final-fix I1, ruling R17). In 10 the SHA stays `09744c4`. Decision for the maintainer: verify 10 again against `1166d08` and change the SHA, or leave it. The sentences in 10 about the proxy ("`/api` paths bypass the proxy", lines 96 and 206) concern `/api/…` paths and remain true after the matcher change; paths starting with `api` without a slash (e.g. `/apixyz`) go through the proxy only after `7b069fc` (a conclusion from the matcher diff, not checked with a run).
- **Status:** fixed. 01, 07, 09b in final-fix; 10 after the maintainer's decision: the sentences about the proxy (lines 96 and 206) checked against the matcher from `1166d08`, SHA replaced with `1166d08`.
