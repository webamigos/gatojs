# A `storage` module extracted from `uploads`: execution plan

Spec: [`2026-12-04-storage-module.md`](../specs/2026-12-04-storage-module.md) (decisions D1..D14, open questions Q1..Q20; the owner took every recommendation on 2026-12-05, and this plan assumes them).
Status: refreshed 2026-12-08 for `main` at `fe359f2e` (GatoJS `0.102.0`, `core` `0.62.3`, `uploads` `0.9.1`, `gato-cli` `0.25.2`, `create-gato-app` `0.4.8`; `storage` absent); first written against `94a2267b` (`0.75.0`). Owner decisions of 2026-12-08 are in spec section 12 (R1..R3).
Base: `main` at `fe359f2e`. The GatoJS repository runs `gato-task` in strict mode
(ADR-81, `npm run task:mode`). All code text, test titles and source strings are English. Rules: `CLAUDE.md` (no comments in code except
`// WHY:`, no `any`, no nested ternaries, Zod at every external input, an error class sets `name` as a string).

## Process per task

1. `test-writer` writes the tests from the Behaviors below and shows the red run for the right reason. For a mechanical move (T2) the
   test-writer also owns the import-path edits of the moved tests, because the implementer may not touch tests.
2. `.gato/phase` = `implement` in the implementer's worktree; a different agent makes the tests green and reports a wrong test.
3. Phase file removed; `test-reviewer` runs its checklist and `npm run test:mutation:task -- <changed files>`
   (`src/features/uploads/services/` is `critical` today and `src/features/storage/services/` becomes `critical` in T2: every surviving
   mutant is killed; an agent never adds an `allowed` entry, a new survivor is removed by a code change; moved entries follow the re-keying rule in T2).
   Errors: user-visible failures are codes with en and pl `errors.*` keys (ADR-88); CLI messages stay English literals.
4. Gates: `npm run verify`; `npm run test:integration` for data and storage code (needs `docker compose up -d db` and a MinIO, see T4);
   `npm run verify --prefix packages/gato-cli` for T1 and T8; `gato-code-review`.

## Branching

All tasks land on the integration branch `feat/storage-module` (ADR-87: task PRs target it and bump no version) and it merges to `main` once, after T5 and the version PR (spec 10.2):
the transient raw API in `api.ts` (T2..T4) and the CLI change must not release separately. T6..T9 may merge to `main` afterwards.
This is decision 18 (Q20) taken by the owner: T2..T5 are developed on the integration branch as separate reviewable PRs with their own gates, and
they ship together in one merge. Independent shippability of each of T2..T4 is not a goal, so the tasks are not combined.

## Service mode, stated once

`storage` has no command, no `"use server"` file and no Prisma access, so it has no service-mode contract of its own (spec 6.5). The
`uploads` commands keep theirs unchanged (`uploads.delete` through `runCommand`; `createUpload` calls `assertServiceModeConfirmed`
before Prisma and the storage write). T5 adds a regression test that `createUpload` still refuses an unconfirmed service-mode request
before `putObject` is called.

## Waves and dependencies

| Wave         | Tasks      | Notes                                                                                                                                                                                                                                            |
| ------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1 (parallel) | T1, T3     | T1 CLI; T3 pure key and scope code, no module wiring needed beyond the new directory                                                                                                                                                             |
| 2            | T2         | extraction; needs T1 merged on the branch (the assemble check upgrades a fixture project)                                                                                                                                                        |
| 3            | T4         | scoped API; needs T2 and T3                                                                                                                                                                                                                      |
| 4            | T5         | needs T4                                                                                                                                                                                                                                         |
| 5 (parallel) | T6, T7     | both need T5: T6 edits the same files as T5 (`uploads/services/read-upload.ts`, `storage/api.ts`), T7 replaces the test helper `uploads/services/jobs/__tests__/in-memory-storage.ts` that T5's orphan-job tests import; T6 and T7 share no file |
| 6            | T8         | needs T2, T5, T7                                                                                                                                                                                                                                 |
| 7            | T9         | docs, ADR-91; needs all                                                                                                                                                                                                                          |
| 8            | version PR | one PR on `feat/storage-module` (see Versions), then the merge to `main`                                                                                                                                                                         |

## Versions

Decided by: owner, 2026-12-08 (spec R1, ADR-87). No task PR bumps a version. One version PR on `feat/storage-module`, before the merge to `main`:
`storage` `0.1.0` (new); `uploads` next minor after `0.9.1`; `packages/gato-cli` minor; `packages/create-gato-app` patch; `core` patch only if core fixtures changed
(T2, T8). The PR edits `gato/modules/*.json` (there is no `kit/modules` any more), then `npm run gato -- state sync && npm run gato -- generate`, and the
version literals in the locked manifest and package tests. `gato/gato.json` `placeholderFiles` follows the renamed `docker/` and `ci/` files in T2.

## T1. `gato update` installs modules newly required by installed modules

**Branch:** `feat/storage-update-requires` · **Depends on:** none · **Versions:** none (version PR). · **Status:** done (#319)

Verified starting point (spec section 5): `update()` reads only `Object.keys(state.modules)`, `assertRequirementsInstalled` throws on a
missing requirement, `nextState` reads `state.modules[manifest.name].files` unguarded, `add` cannot install a module that does not exist
at the project's version.

Seams:

- `packages/gato-cli/src/update/new-modules.ts` (pure): `newRequiredModules(input: { installed: string[]; manifests: ModuleManifest[]; version: string }): string[]`.
  Walks `requires` transitively from `installed` over `manifests` (the target source's manifests), returns the names not in `installed`,
  sorted with `compareModuleNames`. Throws `Error("Module <m> in GatoJS <version> requires <r>, which does not exist in that version")` for a
  required name absent from `manifests` (the first one in sorted order). It never returns a module that nothing installed requires.
- `packages/gato-cli/src/commands/update.ts`: `assertRequirementsInstalled` is replaced by `newRequiredModules`; the target snapshot is read
  for `[...modules, ...newModules]` (`readSourceManifests(targetKitDir)` first), the base snapshot stays the installed set;
  `nextState` uses `state.modules[manifest.name]?.files ?? {}`; for each new module the log gets
  `Installing module <name> (required by <first requiring module>)` before the plan lines.
- No change to `plan.ts`: a new module's files are `added` by `decideAdded` (collision -> `conflict`, equal content -> unchanged).

### Behaviors

Fixture: a GatoJS repository with tags `v1.0.0` and `v2.0.0` (the helpers of `update.test.ts`). `v1.0.0`: module `uploads` `0.1.0` owns
`src/features/uploads/store.ts`. `v2.0.0`: module `storage` `0.1.0` owns `src/features/storage/store.ts` (the same bytes), module `uploads`
`0.2.0` has `requires: ["storage"]` and owns `src/features/uploads/index.ts`; `store.ts` is no longer under `uploads`.

1. Project on `v1.0.0` with `{ uploads }`, update to `v2.0.0`: exit code 0; plan lines `added src/features/storage/store.ts`,
   `removed src/features/uploads/store.ts`, `added src/features/uploads/index.ts`; the log contains
   `Installing module storage (required by uploads)`; the project file `src/features/storage/store.ts` exists with the `v2.0.0` bytes;
   `.gato/state.json` has `modules.storage.version === "0.1.0"`, `modules.uploads.version === "0.2.0"`, and
   `Object.keys(modules.uploads.files)` does not contain `src/features/uploads/store.ts` while `Object.keys(modules.storage.files)` contains
   `src/features/storage/store.ts`.
2. `--dry-run` on the same project: the same plan and the `Installing module` line, `git status --porcelain` empty, state unchanged.
3. The project edited `src/features/uploads/store.ts`: plan shows `needs decision src/features/uploads/store.ts (changed in the project, deleted in the kit)`
   and `added src/features/storage/store.ts`; exit code 1; the edited file is still on disk; state has `storage`.
4. `v2.0.0` also ships a module `extra` that no installed module requires: it is not installed, no `extra` line, no `extra` state entry.
5. `v2.0.0` `uploads` requires `ghost` and `ghost` is not in `v2.0.0`: the command throws
   `Module uploads in GatoJS 2.0.0 requires ghost, which does not exist in that version` and the working tree is unchanged.
6. Transitive: `uploads` requires `storage`, `storage` requires `pathing` (new in `v2.0.0`): both are installed, the log has one `Installing module` line per module,
   `newRequiredModules` returns `["pathing", "storage"]`.
7. Project already has `storage` installed (and `uploads` `requires` it): no `Installing module` line, behaviour identical to today (the existing update tests stay green).
8. The project already has a different file at `src/features/storage/store.ts`: plan shows `conflict` for it, exit code 1.
9. Writing fails after the new module's files were written (the existing rollback harness): the new files, the created directory
   `src/features/storage` and `.gato/state.json` are restored; the old files are back.
10. A project with `state.ejected` for `src/features/uploads/store.ts` that updates cleanly: `doctor --files` lists it under `staleEjected`.

### Mutations to kill

Closure not transitive; an installed module returned as new; a not-required new module installed; the missing-requirement error swallowed or
not thrown for the first sorted name; result unsorted; `?? {}` replaced by `.files` (TypeError on a new module); base snapshot read with the
new modules (then `added` becomes `unchanged` and the removed old paths are not detected); the log line printed in dry-run only.

**Files:** `packages/gato-cli/src/update/new-modules.ts`, `src/commands/update.ts`, `src/update/__tests__/new-modules.test.ts`,
`src/commands/__tests__/update.test.ts`, `update-rollback.test.ts`, a module-split fixture in `src/__tests__/helpers.ts`; rebuilt
`.gato/bin/gato.mjs` in the same commit (lesson `build-the-cli-bundle-after-lint-staged-formats-the-source`).
**Gates:** `npm run verify --prefix packages/gato-cli`; mutation run on `src/update/new-modules.ts` and the changed lines of `src/commands/update.ts`
(both under the CLI's `critical` paths, `packages/gato-cli/mutation-gate.json`); the owner approves any `allowed` entry.

## T2. Extract `storage` (mechanical move, no behaviour change)

**Branch:** `feat/storage-extract` · **Depends on:** T1 (merged on the integration branch) · **Versions:** none (version PR). · **Status:** done (#327)

Seams:

- `gato/modules/storage.json` (shape copied from `gato/modules/uploads.json`): name `storage`, `0.1.0` (set by the version PR), `requiresCore` `>=0.61.0` (as `uploads`), description
  "Object storage for other modules: local disk or S3, no UI", `requires: []`, `files`: `src/features/storage/**`, `docker/storage.compose.yml`,
  `docker/storage.selfhost.compose.yml`, `ci/storage.integration-steps.yml`; `dependencies`: `@aws-sdk/client-s3` (`^3.1184.0`, the literal `uploads` has today);
  the nine env entries moved verbatim (`STORAGE_PROVIDER`, `STORAGE_LOCAL_PATH`, `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`,
  `S3_SECRET_ACCESS_KEY`, `S3_SESSION_TOKEN`, `S3_BUCKET`, `S3_FORCE_PATH_STYLE`, with their `example` and `selfhostExample`);
  `compose`, `selfhostCompose`, `ciSteps` pointing at the renamed files; `schemaRelations: []`, `workspaces: []`.
- `uploads` manifest: `requires: ["storage"]`, `files` without the three renamed paths, `dependencies` without `@aws-sdk/client-s3`,
  `env: []`, `compose`/`selfhostCompose`/`ciSteps` null.
- `git mv` (history follows): `services/{storage-env,local-storage,s3-storage,path-inside,content-disposition}.ts`, `contracts/storage.types.ts`,
  `env.ts`, the tests of those files (`storage-env.test.ts`, `storage-local-env.test.ts`, `storage.test.ts`, `storage-list.test.ts`,
  `storage-list.integration.test.ts`, `storage.integration.test.ts`, `local-storage.test.ts`, `local-storage-list.test.ts`,
  `s3-storage-list.test.ts`, `create-object-storage.test.ts`, `path-inside.test.ts`, `content-disposition.test.ts`, `__tests__/env.test.ts`,
  `__tests__/env-example.test.ts`) and the provider cache `services/storage.ts` to `src/features/storage/...` keeping the relative layout
  (`contracts/`, `services/`, `__tests__/`); `docker/uploads.compose.yml`, `docker/uploads.selfhost.compose.yml`, `ci/uploads.integration-steps.yml`
  to `docker/storage.*` and `ci/storage.integration-steps.yml`.
- New: `src/features/storage/module.ts` (`defineModule({ key: "storage", nav: [], routePrefixes: [] })`), `extension-points.json` (stability
  `experimental`, description "Object storage for other modules: local disk or S3"), `api.ts` re-exporting the moved raw functions
  `putObject`, `getObject`, `deleteObject`, `listObjects`, `listObjectPrefixes` and the types (transient, removed in T5).
- `uploads` call sites import from `@/features/storage/api`; `uploads/env.ts` and the `UploadsEnv` type are deleted; `src/features/storage/services/storage.ts`
  no longer imports `../env` of `uploads` (it types `env as CoreEnv & StorageEnv`).
- `gato/gato.json` `placeholderFiles`: the three `uploads` entries replaced by their `storage` names. Run `npm run gato -- state sync && npm run gato -- generate`
  and `npm run gato -- doctor --files`.
- Core fixtures that list modules or build a valid env (lesson `a-new-kit-module-reaches-core-fixtures`), found by running the core tests:
  fix only what fails (`generated-registries-apply-config`, `selfhost-stack`, `env-example-passes-validation` are the candidates); every new
  case that needs `storage` is guarded with `isModuleInstalled("storage")`.
- `mutation-gate.json` and `ratchet-floor.json` (ADR-90: the floor fails on anything looser, and a moved file breaks it unless re-keyed). Decided by: owner, 2026-12-08
  (spec R2): the agent edits them in this PR, flagged for owner approval: add `src/features/storage/services/` to `critical` in both (only tightens); change the `file` of the 4 `local-storage.ts`
  and 1 `s3-storage.ts` `allowed` entries to the new paths, verbatim otherwise (same count, same mutants); re-key the `allowedPerFile` keys
  `local-storage.ts` (4) and `s3-storage.ts` (1) to `src/features/storage/services/`. The `jobs/*` entries stay in T2 (T5 re-checks them). No new `allowed` entry.

### Behaviors

1. Every moved test passes at its new path with only import, `vi.mock` path and test-title (English) edits (no assertion changes); `npm test` and `npm run test:integration` totals
   are unchanged except for the moved files' relocation.
2. `resolveStorageEnv({}, "/app")` -> `{ ok: true, env: { STORAGE_PROVIDER: "local", STORAGE_LOCAL_PATH: "/app/volumes/uploads" } }`;
   `{ STORAGE_PROVIDER: "gcs" }` -> `{ ok: false, issues: [{ name: "STORAGE_PROVIDER", message: "allowed values: local, s3" }] }` (unchanged literals).
3. `src/server-registry.generated.ts` after `generate`: `moduleEnvSchemas` contains `{ module: "storage", ... }` and no `uploads` entry; a second
   `generate` changes nothing.
4. `.env.example` region `gato:modules`: a `# storage` header followed by exactly the nine lines of today's `# uploads` block, in the same order and
   with the same values (`STORAGE_LOCAL_PATH=./volumes/uploads`, `S3_BUCKET=gato-project-uploads`); no `# uploads` header remains. Same for `.env.selfhost.example`
   (`STORAGE_LOCAL_PATH=/app/volumes/uploads`).
5. Ownership (`packages/gato-cli/src/source/__tests__/ownership.test.ts`): no unowned and no multi-owned file, `@aws-sdk/client-s3` owned by `storage` only.
6. Assemble: `gato create --modules uploads` -> state lists `storage` and `uploads`; `--modules storage` -> only `storage` (and `core`); in the
   storage-only project `npm run verify` passes (spec acceptance) and `npm run test:integration` passes against MinIO.
7. Upgrade proof (uses T1): a project assembled from `v0.102.0` with `uploads`, updated to this branch with `gato update --from-source <checkout>`:
   exit code 0, `storage` in state, `git diff` shows the moved files as renames-by-content, `.env` untouched, `npm run verify` passes.
8. `uploads` behaviour: all `src/features/uploads/**` and `src/app/api/uploads/**` tests unchanged and green.

### Mutations to kill

None added (code is moved, not changed); the gate entry move keeps every existing `allowed` entry resolvable, and a stale entry stops the gate.

**Files:** manifests, `gato/gato.json`, `src/features/storage/**`, `docker/storage*.yml`, `ci/storage.integration-steps.yml`, `src/features/uploads/**` imports,
`.gato/state.json` and the generated files (regenerated), core fixtures, `mutation-gate.json` and `ratchet-floor.json` (re-keyed, for owner approval), and `.github/workflows/gatojs.yml` limited to the path of the preset-store
integration test (`src/features/uploads/services/__tests__/storage.integration.test.ts` -> `src/features/storage/services/__tests__/storage.integration.test.ts`), so the file move never leaves the job pointing at a missing path.
**Gates:** `npm run verify`, `npm run test:integration`, `npm run verify --prefix packages/gato-cli` (ownership), `npm run test:mutation:gate`, the ratchet floor test (`scripts/gato/__tests__/ratchet-floor.test.ts`), `gato-code-review`.

## T3. Key and scope rules (pure)

**Branch:** `feat/storage-keys` · **Depends on:** none (new files only; rebased on T2 before merge) · **Versions:** none. · **Status:** done (#317)

Seams (all in `src/features/storage/`):

- `services/storage-errors.ts`: `InvalidStorageKeyError` (moved from `local-storage.ts`, same message `Invalid object key`, `name = "InvalidStorageKeyError"`),
  `StorageScopeError` (`name = "StorageScopeError"`, message `Object key is outside the storage scope`).
- `services/storage-key.ts`: `type StorageScope`, `organizationScope(context: { organizationId: string }): StorageScope`, `globalScope(): StorageScope`,
  `storageKey(scope: StorageScope, namespace: string, path: string): string`,
  `parseStorageKey(raw: string): { scope: StorageScope; namespace: string; path: string } | null`, `assertKeyInScope(scope: StorageScope, key: string): void`.
  Rules exactly as spec 6.3 (segment `^[A-Za-z0-9][A-Za-z0-9._-]*$`, at most 128 characters; namespace `^[a-z][a-z0-9-]{0,62}$`; key at most 1024 bytes;
  no leading, trailing or doubled `/`; no backslash, NUL or `%`).

### Behaviors

Let `O1 = organizationScope({ organizationId: "org1" })`, `G = globalScope()`.

1. `storageKey(O1, "exports", "2026/12/report.csv")` -> `"orgs/org1/exports/2026/12/report.csv"`; `storageKey(G, "avatars", "u1.png")` -> `"global/avatars/u1.png"`;
   `storageKey(O1, "editor-image", "0b9c.png")` -> `"orgs/org1/editor-image/0b9c.png"` (the shape `uploads` writes today).
2. `storageKey` throws `InvalidStorageKeyError` for: `path` `"../orgs/org2/x"`, `"a/../b"`, `"a//b"`, `"/a"`, `"a/"`, `"a\\b"`, `"a\u0000b"`, `"a%2e%2e/b"`, `""`, `".hidden"`, `"."`;
   `namespace` `"Exports"`, `"a/b"`, `""`, `"1abc"`, `"-x"`; `organizationId` `""`, `"a/b"`, `".."`, `"org 1"`; a segment of 129 characters (128 is accepted);
   a key of 1025 bytes (1024 is accepted).
3. `parseStorageKey("orgs/org1/exports/2026/12/report.csv")` -> `{ scope: { kind: "organization", organizationId: "org1" }, namespace: "exports", path: "2026/12/report.csv" }`;
   `parseStorageKey("global/avatars/u1.png")` -> `{ scope: { kind: "global" }, namespace: "avatars", path: "u1.png" }`;
   `null` for `"orgs/org1/exports"` (no path), `"orgs/org1"`, `"misc/a/b"`, `"orgs//exports/a"`, `"orgs/org1/Exports/a"`, `""`.
4. Property (`test.prop`): for every valid `(organization or global, namespace, path)`, `parseStorageKey(storageKey(s, n, p))` equals `{ scope: s, namespace: n, path: p }`.
5. `assertKeyInScope(O1, "orgs/org1/exports/a.csv")` returns; `assertKeyInScope(O1, "orgs/org2/exports/a.csv")` throws `StorageScopeError`;
   `assertKeyInScope(O1, "orgs/org10/exports/a.csv")` throws (prefix `orgs/org1` must not match `orgs/org10/`); `assertKeyInScope(O1, "orgs/org1")` throws;
   `assertKeyInScope(O1, "global/avatars/u1.png")` throws; `assertKeyInScope(G, "orgs/org1/exports/a.csv")` throws; `assertKeyInScope(G, "global/avatars/u1.png")` returns;
   `assertKeyInScope(O1, "orgs/org1/../org2/x")` throws `InvalidStorageKeyError` (a key that fails the rules is never "in scope").

### Mutations to kill

The trailing `/` dropped from the scope prefix (`org1` vs `org10`); `startsWith` -> `includes`; the leading-alphanumeric class widened (`.` allowed); `..` allowed;
128 -> 129 or 1024 -> 1025; the namespace class widened to upper case or digits first; `organization` and `global` branches swapped; `parseStorageKey` accepting a key with no path;
the round-trip losing a path segment; either error class losing its `name`.

**Files:** `services/storage-errors.ts`, `services/storage-key.ts`, `services/local-storage.ts` (import of the moved error), tests under `services/__tests__/`.
**Gates:** `npm run verify`, strict mutation on both new files (critical), `gato-code-review`.

## T4. Scoped API, `withoutStorageScope`, isolation suite

**Branch:** `feat/storage-scoped-api` · **Depends on:** T2, T3 · **Versions:** none. · **Status:** done (#331)

Seams:

- `services/scoped-storage.ts`: `createScopedStorage(provider: ObjectStorage)` returning `{ putObject, getObject, deleteObject, listObjects }` with the
  signatures of spec 6.2; `putObject`, `getObject` and `deleteObject` each start with `assertKeyInScope(scope, key)`. `listObjects(scope, namespace, cursor?)` takes a
  namespace, not a key: it first validates the scope itself, before any provider call (an organization scope's `organizationId` must pass the T3 segment rule, so `organizationId: "org1/exports"` or one with `/`, `..` or a backslash throws `StorageScopeError`; a `StorageScope` built by hand bypasses `organizationScope`), then validates `namespace` with the T3 namespace rule (`InvalidStorageKeyError`), builds the prefix from the scope
  (`orgs/<id>/<namespace>/` or `global/<namespace>/`, with the trailing slash) and never passes that prefix to `assertKeyInScope`, which rejects a trailing `/`.
- `services/without-storage-scope.ts`: `createWithoutStorageScope(provider)`; `withoutStorageScope(reason, run)` rejects an empty or whitespace `reason` with
  `Error("withoutStorageScope needs a reason")` and otherwise calls `run(provider)`.
- `services/storage.ts`: the cached provider; `api.ts` binds the factories to it and exports the scoped calls and `withoutStorageScope`; the raw functions stay exported
  transiently for `uploads` until T5.
- Provider construction fails closed (spec 6.2 Errors): `InvalidStorageConfigError` (`name` as a string) when `isModuleEnabled("storage")` is false, checked first because `resolveStorageEnv({})` is valid, or when `resolveStorageEnv` over `process.env` reports issues; T4 first
  adds a test observing what `env` holds when `storage` is disabled in `gato.config` and keeps whichever behaviour is safe.
- `__tests__/public-surface.project.test.ts`: (a) no file outside `src/features/storage/` imports `@/features/storage/*` other than `api` and `testing`; (b) no file under
  `src/features/storage/` starts with `"use server"`; (c) no `src/app/api/storage*` path; (d) `module.ts` imports nothing from `services/`; (e) no non-test file outside
  `storage` imports `@/features/storage/testing`; (f) `api.ts` and `testing/index.ts` start with `import "server-only"` (spec 6.5); (g) no `"use client"` file under `src` imports
  `@/features/storage/api` or `@/features/storage/testing` (a fixture client source importing it is reported by the scan; `client-imports.ts` only sees direct imports and is a core file, so it is not edited).

### Behaviors

Unit (a fake provider records calls; `O1`, `O2`, `G` as in T3):

1. `putObject(O1, "orgs/org1/exports/a.csv", bytes, "text/csv")` calls `provider.put("orgs/org1/exports/a.csv", bytes, "text/csv")` once and resolves.
2. `putObject(O1, "orgs/org2/exports/a.csv", ...)`, `getObject(O1, "orgs/org2/exports/a.csv")`, `deleteObject(O1, "orgs/org2/exports/a.csv")` each reject with
   `StorageScopeError` and `provider` has 0 calls; the same three with `"orgs/org10/exports/a.csv"` (prefix confusion) and with `"global/avatars/u1.png"`.
3. `getObject(O1, "orgs/org1/exports/missing.csv")` -> `null` when the provider returns `null`.
4. `listObjects(O1, "exports")` calls `provider.list("orgs/org1/exports/", undefined)`; `listObjects(O1, "exports", "c1")` passes cursor `"c1"`; `listObjects(G, "avatars")` calls
   `provider.list("global/avatars/", undefined)`; `listObjects(O1, "Exports")` rejects `InvalidStorageKeyError`.
5. `withoutStorageScope("", run)` and `withoutStorageScope("   ", run)` reject `withoutStorageScope needs a reason` and `run` is not called;
   `withoutStorageScope("sweep deleted organizations", run)` calls `run` with the provider and returns its value.
   5a. `listObjects({ kind: "organization", organizationId: "org1/exports" }, "a")` and the same with `"org1/../org2"` reject `StorageScopeError` and the provider has 0 calls.
6. `InvalidStorageConfigError` for `{ STORAGE_PROVIDER: "gcs" }` with message containing `allowed values: local, s3`.
   6a. With `isModuleEnabled("storage")` false and an empty env, provider construction throws `InvalidStorageConfigError` (message `storage module is disabled`) and builds no provider; with it true and an empty env it builds the `local` provider.

Integration (`*.integration.test.ts`, run for **both** providers: a temporary directory for `local`, MinIO for `s3`; the S3 variant reuses the setup of today's
`storage.integration.test.ts`); two organizations `org1`, `org2`:

7. Seed `orgs/org1/exports/a.csv` with `"one"` and `orgs/org2/exports/a.csv` with `"two"`. `getObject(O1, "orgs/org1/exports/a.csv")` body decodes to `"one"`;
   `getObject(O1, "orgs/org2/exports/a.csv")` rejects `StorageScopeError`; `listObjects(O1, "exports")` returns only `orgs/org1/exports/a.csv`; after `deleteObject(O2, "orgs/org1/exports/a.csv")`
   rejects, `orgs/org1/exports/a.csv` still exists (read through `O1`).
8. With `orgs/org1/exports/a.csv` and `orgs/org1/exports-old/b.csv`, `listObjects(O1, "exports")` returns exactly the first.
9. With `global/avatars/u1.png` and `orgs/org1/avatars/u1.png`, `listObjects(G, "avatars")` returns exactly `global/avatars/u1.png`.
10. `withoutStorageScope("test", (p) => p.listPrefixes("orgs/"))` returns `["orgs/org1/", "orgs/org2/"]` (sorted).

### Mutations to kill

`assertKeyInScope` removed from each of the four object calls (one mutant each); the list prefix without its trailing `/`; `listObjects` ignoring the namespace; the namespace not validated;
the empty-reason check removed or `trim()` dropped; the scope validation removed from `listObjects`; the enabled-module check removed or run after `resolveStorageEnv`; the provider called before the scope check; the cursor not forwarded; `null` turned into an error; the `server-only` import removed from `api.ts`; the client-import scan ignoring `"use client"` files.

**Files:** `services/{scoped-storage,without-storage-scope,storage}.ts`, `api.ts`, `__tests__/public-surface.project.test.ts`, unit and integration tests.
**Gates:** `npm run verify`, `npm run test:integration` (MinIO and Postgres up, as the `gatojs.yml` assemble job), strict mutation (critical), `npm run test:mutation:gate`, `gato-code-review`.

## T5. `uploads` runs on the scoped API; orphan cleanup stops owning other namespaces

**Branch:** `feat/uploads-on-storage` · **Depends on:** T4 · **Versions:** none (version PR); **the integration branch merges to `main` after this task and the version PR.** · **Status:** done (#336)

Seams:

- `uploads/services/commands/create-upload.ts`: `organizationScope(context)`, `storageKey(scope, purpose.key, id + "." + extension)` replaces `objectKey`
  (`upload-purposes.ts` loses `objectKey`), `putObject(scope, key, bytes, mimeType)`, rollback `deleteObject(scope, key)`.
- `uploads/services/read-upload.ts`: `getObject(organizationScope({ organizationId: upload.organizationId }), upload.key)`; a `StorageScopeError` or an `InvalidStorageKeyError` (a stored purpose key that fails the namespace rule, e.g. `profile_image`) is logged with the upload id
  and returns the same `{ status: 404 }` as a missing object, never a throw.
- `uploads/services/commands/upload-commands.ts`: `deleteObject(organizationScope(context), upload.key)` inside the existing `.catch` that logs.
- `uploads/services/jobs/delete-orphaned-uploads.ts`: for each purpose key from `listUploadPurposes()`, `listObjects(organizationScope({ organizationId }), purposeKey, cursor)`;
  referenced keys are looked up as today; deletion `deleteObject(scope, key)`.
- `uploads/services/jobs/dispatch-orphan-cleanup.ts`: the organization listing and the deleted-organization purge run inside
  `withoutStorageScope("uploads: sweep storage of deleted organizations", (provider) => ...)`; behaviour unchanged.
- `uploads/services/upload-purposes.ts`: `listUploadPurposes()` reads definitions from `@/modules.data.generated` (worker-safe) instead of `@/modules.generated`, and throws
  `Upload purpose key <k> collides with module key <m>` when a purpose key equals an installed module's `key`, and `Upload purpose key <k> is not a valid storage namespace` when it does not match `^[a-z][a-z0-9-]{0,62}$`. Both are thrown by a new `validateUploadPurposes()` (run by an architecture-style test `src/features/uploads/__tests__/upload-purposes-registry.project.test.ts` over the real registry); `listUploadPurposes()` itself returns only valid purposes and logs one `error` naming each skipped key, so one bad purpose never fails `maxUploadBytes()`, `resolveUploadPurpose()` or the orphan job.
- Mutation files: re-check the `jobs/*` `allowed` entries and the `ratchet-floor.json` `allowedPerFile` counts for `delete-orphaned-uploads.ts` (6) and `dispatch-orphan-cleanup.ts` (7) after the rewrite; entries whose mutant no longer exists are re-keyed or removed in the same PR, flagged for owner approval (spec R2); a new survivor is removed by a code change, never allowed.
- User-visible failures (spec R3): a new failure of the upload route handler (an unknown or nonconforming purpose key) returns `{ error: "<code>" }` in the body, like `not_found`, `too_large`, and the code gets `errors.*` keys in `uploads/i18n/en.json` and `pl.json`. The 403 of an unconfirmed service-mode request is translated through `resolveCommandResult(codedFailure(...))` (ADR-88), so tests assert the code, not a Polish message. Decided by: owner, 2026-12-08.
- `storage/api.ts`: the transient raw exports are removed; `uploads` no longer imports `listObjectPrefixes` (the sweep uses the provider handed out by `withoutStorageScope`).

### Behaviors

Organization ids below are 24-character lowercase ids (`aaaaaaaaaaaaaaaaaaaaaaaa`, `bbbbbbbbbbbbbbbbbbbbbbbb`) so the sweep pattern matches.

1. `createUpload` for org `aaaa…` with purpose `editor-image` and a 1x1 PNG writes exactly one object whose key matches `orgs/aaaaaaaaaaaaaaaaaaaaaaaa/editor-image/<uuid>.png`
   and stores the same string in `Upload.key` (existing assertions unchanged); a failing record write deletes that key (existing assertion unchanged).
2. Unconfirmed service-mode request: `createUpload` returns status 403 with the existing code-resolved error (assert the code, ADR-88) and the provider has 0 calls.
3. `readUploadForDownload` for an `Upload` row `{ organizationId: "aaaa…", visibility: "PUBLIC", key: "orgs/bbbbbbbbbbbbbbbbbbbbbbbb/editor-image/x.png" }` (a forged key) -> `{ status: 404 }`,
   one `error` log with the upload id, and the provider has 0 `get` calls. A consistent row returns the same 200 headers as before (existing tests).
4. Orphan job for org `aaaa…`, grace 24 h, `now` fixed: with `orgs/aaaa…/editor-image/old.png` (48 h old, no row), `orgs/aaaa…/editor-image/kept.png` (48 h old, row exists),
   `orgs/aaaa…/exports/report.csv` (48 h old, no row, a namespace no purpose declares) and `orgs/bbbb…/editor-image/old.png` (48 h old, no row): only
   `orgs/aaaa…/editor-image/old.png` is deleted; `exports/report.csv` and the other organization's object remain.
5. With a second module declaring the purpose `invoice-scan`, `orgs/aaaa…/invoice-scan/old.pdf` (48 h old, no row) is deleted; the job lists exactly the prefixes
   `orgs/aaaa…/editor-image/` and `orgs/aaaa…/invoice-scan/`.
6. `maxObjectsPerRun` behaviour unchanged: 3 orphans with limit 2 -> `JobFailure` (not retryable) and nothing deleted (existing test).
7. Dispatch with `purgeDeletedOrganizations: true`, organization `bbbb…` absent from the database: `orgs/bbbb…/editor-image/a.png` and `orgs/bbbb…/exports/r.csv` are deleted;
   `orgs/aaaa…/...` (existing) and `global/avatars/u1.png` stay; a prefix `orgs/not-an-id/` is ignored (pattern `^[a-z0-9]{20,32}$`).
   7a. `readUploadForDownload` for an `Upload` row `{ organizationId: "aaaa…", key: "orgs/aaaaaaaaaaaaaaaaaaaaaaaa/profile_image/x.png" }` -> `{ status: 404 }`, one `error` log with the upload id.
8. `listUploadPurposes()` with a module `{ key: "exports", uploadPurposes: [{ key: "exports", ... }] }` throws `Upload purpose key exports collides with module key exports`; the shipped
   `editor-image` does not; `validateUploadPurposes()` with a purpose `{ key: "profile_image" }` throws `Upload purpose key profile_image is not a valid storage namespace`, while `listUploadPurposes()` with the same module returns the other purposes, logs one `error` naming `profile_image`, and `maxUploadBytes()` still returns the largest valid `maxBytes`; `createUpload` for purpose `profile_image` returns the existing unknown-purpose 400 (a code in `body.error`, with en and pl `errors.*` keys) and `valid-purpose` uploads succeed; the orphan job lists no `profile_image` prefix and does not fail. The registry test fails the build for a project whose installed modules declare a nonconforming key.
9. Worker safety: importing `services/jobs/delete-orphaned-uploads.ts` and `dispatch-orphan-cleanup.ts` in a test that fails on any import of `react`, `next/*` or `@/modules.generated`
   passes (the job modules and `upload-purposes.ts` import only worker-safe code).
10. Integration (two organizations): upload through `createUpload` as `aaaa…`, then `readUploadForDownload` of that id with the active organization `bbbb…` for an `ORGANIZATION` file -> 404
    (existing test), and the object is unreachable through `getObject(organizationScope({ organizationId: "bbbb…" }), key)` (`StorageScopeError`).
11. Cross-module hazard test: a stub module writes `orgs/aaaa…/exports/r.csv` through `@/features/storage/api` (a temporary directory; T7 later swaps in the in-memory provider)
    and the orphan job run after the grace period leaves it in place.

### Mutations to kill

Scope built from the context instead of the record in `read-upload` (a forged key then reads); the narrowing to purpose prefixes reverted to `orgs/<id>/`; the collision check or the namespace-shape check on purpose keys removed or inverted; `listUploadPurposes()` throwing instead of skipping an invalid purpose;
`withoutStorageScope` reason emptied; the deleted-organization pattern widened; the 404 turned into a throw; `createUpload` writing before the service-mode check; a purpose prefix listed without the
trailing `/` (a purpose `a` matching `ab`).

**Files:** the `uploads` files above and their tests, `uploads/__tests__/upload-purposes-registry.project.test.ts`, `storage/api.ts`, and the upgrade note for nonconforming purpose keys (in the squash commit body of the task's PR, so the release note carries it; T9 repeats it in the docs).
**Gates:** `npm run verify`, `npm run test:integration`, strict mutation on every changed source file (`uploads/services/` and `storage/services/` are critical), `npm run test:mutation:gate`,
`gato-code-review`; the integration branch merges to `main` after the version PR.

## T6. Shared download headers

**Branch:** `feat/storage-download-headers` · **Depends on:** T5 (both edit `uploads/services/read-upload.ts` and `storage/api.ts`; serialized) · **Versions:** none. · **Status:** done

Seams: `storage/services/download-headers.ts`: `downloadHeaders(input: { fileName: string; contentType: string; disposition?: "inline" | "attachment"; cacheability?: "private" | "public-immutable" }): Record<string, string>`
(defaults `attachment`, `private`); `contentDisposition` (moved in T2) is used by it and stays exported from `api.ts`. `uploads/services/read-upload.ts` builds its headers with
`downloadHeaders({ fileName: upload.fileName, contentType: upload.mimeType, disposition: "inline", cacheability: isPublic ? "public-immutable" : "private" })`.

### Behaviors

1. `downloadHeaders({ fileName: "report.pdf", contentType: "application/pdf" })` -> exactly
   `{ "Content-Type": "application/pdf", "Content-Disposition": "attachment; filename=\"report.pdf\"; filename*=UTF-8''report.pdf", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'", "Cache-Control": "private, no-store" }`.
2. `downloadHeaders({ fileName: "report.pdf", contentType: "application/pdf", disposition: "inline", cacheability: "public-immutable" })` -> the same object with
   `"Content-Disposition": "inline; filename=\"report.pdf\"; filename*=UTF-8''report.pdf"` and `"Cache-Control": "public, max-age=31536000, immutable"`.
3. `fileName: "zażółć \"x\".png"` with `attachment` -> `"Content-Disposition": "attachment; filename=\"za____ _x_.png\"; filename*=UTF-8''za%C5%BC%C3%B3%C5%82%C4%87%20%22x%22.png"`.
4. `readUploadForDownload` output for a PUBLIC and for an ORGANIZATION file is byte-identical to before (the existing `read-upload` tests pass unchanged).

### Mutations to kill

`nosniff` or the CSP value dropped or altered; the default disposition `inline`; the default cacheability public; `immutable` or `max-age` changed; the `Content-Type` header omitted.

**Files:** `storage/services/download-headers.ts`, `storage/api.ts`, `uploads/services/read-upload.ts`, tests.
**Gates:** `npm run verify`, strict mutation (critical), `gato-code-review`.

## T7. In-memory provider and a storage-only fixture module

**Branch:** `feat/storage-testing` · **Depends on:** T5 (replaces the helper imported by the orphan-job tests T5 changes; uses T4 for the scoped calls) · **Versions:** none. · **Status:** done

Seams: `storage/testing/in-memory-storage.ts`: `createInMemoryStorage(options?: { pageSize?: number }): ObjectStorage & { seed(key: string, lastModified: Date): void; keys(): string[] }`
(default page size 2); `storage/testing/index.ts`: `useInMemoryStorage(storage?: ReturnType<typeof createInMemoryStorage>): { storage: ...; reset(): void }`;
`storage/services/storage.ts`: `overrideStorage(provider: ObjectStorage | undefined): void` that throws `Error("overrideStorage is only available when NODE_ENV is test")` unless
`process.env.NODE_ENV === "test"`. `uploads/services/jobs/__tests__/in-memory-storage.ts` is replaced by the shared helper (test-writer edit).
Fixture: `packages/gato-cli/src/__tests__/fixtures/reports-module/` (a project module `reports`, `requires: ["storage"]`, with `manifest.json`, a service that writes
`reports/2026/12/r.csv` for an organization and reads it back through `@/features/storage/api` only, and its test using `useInMemoryStorage`).

### Behaviors

1. `put("orgs/o1/exports/a.csv", bytes, "text/csv")` then `get` -> `{ body: bytes, contentType: "text/csv" }`; `get("missing")` -> `null`; `delete("missing")` resolves.
2. With 5 seeded keys under `orgs/o1/x/` and page size 2: `list("orgs/o1/x/")` -> 2 items and a cursor, then 2 and a cursor, then 1 and no cursor, in key order; `list("orgs/o1/x/", cursor)` never repeats an item.
3. `listPrefixes("orgs/")` with keys under `orgs/o1/` and `orgs/o2/` -> `["orgs/o1/", "orgs/o2/"]`; a key directly under `orgs/` (no second level) produces no prefix.
4. After `useInMemoryStorage()`, `putObject(organizationScope({ organizationId: "o1" }), "orgs/o1/exports/a.csv", bytes, "text/csv")` is readable through `getObject` and
   touches neither the filesystem nor the S3 client (a spy on `node:fs/promises` and `@aws-sdk/client-s3` has 0 calls); `reset()` restores the previous provider.
5. `overrideStorage(provider)` with `NODE_ENV=production` throws `overrideStorage is only available when NODE_ENV is test`.
6. The `reports` fixture: in a `storage`-only project (no `uploads`), its service writes and reads `reports/2026/12/r.csv` for `o1` and `StorageScopeError` is thrown when it
   passes a key of `o2`.

### Mutations to kill

Cursor off by one or repeated items; unsorted listing; `contentType` dropped; the `NODE_ENV` guard inverted or removed; `reset` not restoring the previous provider; `listPrefixes` returning nested prefixes.

**Files:** `storage/testing/**`, `storage/services/storage.ts`, tests, the fixture directory, `uploads` test helper swap.
**Gates:** `npm run verify`, strict mutation on `storage/services/storage.ts` and `testing/` (the test helper is excluded from the critical list; mutation run only on `storage.ts`), `gato-code-review`.

## T8. CI, wizard, README, gate and filters

**Branch:** `feat/storage-release-plumbing` · **Depends on:** T2, T5, T7 · **Versions:** none (version PR). · **Status:** done

Seams:

- `.github/workflows/gatojs.yml`: combo `{ name: storage, modules: "storage" }`; `uploads` combo unchanged plus a step "Uploads requires storage" asserting `.gato/state.json` has both modules;
  `all` lists `storage` explicitly; the two MinIO steps' `if` becomes `contains(matrix.combo.modules, 'uploads') || contains(matrix.combo.modules, 'storage')`; a step copies the `reports-module`
  fixture and runs `generate`, `typecheck`, `npm test` for the `storage` and `all` combos; (the preset-store job path already moved in T2)
  `src/__tests__/gatojs-workflow-matrix.test.ts` updated by the test-writer.
- `.github/workflows/packages.yml` (line 75, `modules: "audit-logs,api-keys,uploads"`): confirm `storage` is pulled in through `requires`, otherwise add it.
- `.github/workflows/egress-check.yml` (line 13): path filter gets `src/features/storage/**` next to `src/features/uploads/**`.
- `packages/create-gato-app/src/questions.ts`: `askStorage` keys on `"storage"` (constant `STORAGE = "storage"`); the prompt text "File storage"; `args.ts` help for `--storage`:
  "file storage when a module that stores files is chosen"; `source-modules.ts` needs no change (`withRequired` already follows `requires`).
- README (seed file) and `src/__tests__/readme-modules.test.ts`: the line about `docker compose --profile s3 up -d` is conditional on `storage`, not `uploads`.
- `gato/egress-check/src/run.mts` (reads `STORAGE_*` for a created project): unchanged names; verify it still passes with `storage` installed.

### Behaviors

1. `combo("storage")` -> `{ name: "storage", modules: "storage" }`; `combo("uploads")` -> `{ name: "uploads", modules: "uploads" }`; `combo("all").modules.split(",")` contains `storage`
   and `uploads`; the MinIO steps' `if` equals `contains(matrix.combo.modules, 'uploads') || contains(matrix.combo.modules, 'storage')`; the fixture step's `if` mentions `storage` and `all`.
2. Wizard: with `--modules uploads` (resolved to `["storage", "uploads"]`) the storage question is asked; with `--modules storage` it is asked; with no storage-using module it is not asked
   and the answer is `null`; `--storage s3` with `--modules storage` is accepted; `--storage s3` without either module keeps today's error behaviour.
3. README generation for a project with `storage` and no `uploads` contains the `--profile s3` line; without `storage` it does not.
4. A full CI run on the integration branch is green for the combos `core`, `storage`, `uploads`, `jobs+audit-logs+uploads`, `all` (the proof of the acceptance in spec section 1).

### Mutations to kill

The wizard condition left on `uploads`; the README condition inverted. (CI configuration is covered by its own test, not by Stryker.)

**Files:** the workflow, `create-gato-app` sources and tests, README seed, `src/__tests__/readme-modules.test.ts`, the workflow-matrix test.
**Gates:** `npm run verify`, `npm run verify --prefix packages/create-gato-app`, the CI run itself, `gato-code-review`.

## T9. Docs, ADR, lessons, release note

**Branch:** `docs/storage-module-final` · **Depends on:** T1..T8 merged · **Versions:** none. · **Status:** done

- `docs/adrs/91-object-storage-is-its-own-module-and-uploads-is-the-organization-file-feature-built-on-it.md` (ADR-91, fixed by the owner 2026-12-08; the highest used is 90) from
  `docs/adrs/TEMPLATE.md`: decisions D1..D13 with the final answers to Q1..Q20; row in `docs/adrs/README.md`.
- Amendments: ADR-47 (`gato update` installs modules newly required by installed modules; the "no `requires` on a module new in the same release" consequence is retired); ADR-49
  (owner module is `storage`, text unchanged); ADR-44 (the key layout is built by `storage`; the orphan cleanup lists only declared purposes).
- Lessons: `docs/lessons/an-orphan-sweep-that-owns-a-whole-prefix-deletes-the-next-writer.md` (areas `architecture`; the H1 hazard: a sweep must list only the prefixes it owns);
  `docs/lessons/a-module-split-needs-update-to-install-the-new-module.md` (areas `process`; `update` reads only installed modules). One line each in `docs/lessons.md`.
- `docs/self-hosting.md`, `docs/19-jobs-module.md`: wording only (`storage`, used by `uploads`); `docs/specs/2026-11-05-uploads-startup-write-check-design.md` and its plan get the pointer
  "module `uploads` -> `storage`" and the note that the check is not implemented. `EXTENSION_POINTS.md` regenerated by `npm run gato -- generate` (no hand edit). `AGENTS.md` Task Router
  unchanged unless the owner asks (the budget test limits it).
- Release note (squash commits `feat(storage): ...`, `feat(gato-cli): ...`, `refactor(uploads): ...`): names the moved paths (for `mutation-gate.project.json` entries), the new import
  `@/features/storage/api` with a scope, the `needs decision` case for edited moved files, and that `.env` needs no change. The same warning and upgrade instructions ship with the first release that contains T5, i.e. in T5's own change (the integration branch's single merge, decision 18), not only in T9; T9 only completes the docs. It warns projects whose modules declare an upload purpose key outside `^[a-z][a-z0-9-]{0,62}$` (e.g. `profile_image`): they rename the key in their own module, then run a project-owned data migration that renames the stored objects (`orgs/<id>/<old>/...` -> `orgs/<id>/<new>/...`) and rewrites `Upload.key` and `Upload.purpose` to match; until then those uploads fail with the unknown-purpose 400 (other purposes keep working; the error is logged), downloads of existing files answer 404 and the orphan job skips them; `npm run verify` fails on the registry test until the key is renamed.
- Docs-site list for the milestone PR to gatojs-docs: new `modules/storage` page (API, scopes, key rules, `downloadHeaders`, testing helper, env table, providers, the "authorization stays with
  the caller" and service-mode rules), `modules/uploads` ("built on `storage`", upgrade note), the environment variable reference (owner column), the upgrade guide (module split), AI prompt.
  Website: the module list and the create-gato-app prompt.
- Follow-up issues (not tasks): `signedUrl` and `S3_PUBLIC_ENDPOINT` spec; streaming `putStream` / `getStream`; `storage.purge-deleted-organizations`; the startup write check and an S3 probe;
  an avatars feature on `global/avatars/`; promote `storage` to `stable` after a second consumer; per-organization usage and quotas.

## Gates for the whole plan

`npm run verify`, `npm run test:integration` (T2..T5, T7), `npm run verify --prefix packages/gato-cli` (T1, T2, T8), strict mutation run on every changed source file and
`npm run test:mutation:gate`, `gato-code-review`, the CI assemble matrix on the integration branch. Never lower the mutation threshold.

## Decisions to flag in the PRs

- `gato update` now installs required new modules and ADR-47's consequence is reversed (spec Q1); the fallback is the two-release path.
- The storage API is scoped: every call carries a scope and a mismatch throws (Q3); cross-scope access only through `withoutStorageScope(reason, ...)`.
- The `uploads` orphan job lists only declared purposes, which stops it deleting other modules' objects (H1) and leaves objects under undeclared purposes uncollected.
- `signedUrl` and streaming are deferred (Q7, Q8); the `/app/volumes/uploads` path and the `uploads` volume keep their names (Q11).
- ADR-91 is the owner-fixed number for this work.
- `mutation-gate.json` and `ratchet-floor.json` edits (new `critical` path, re-keyed moved entries, same count) are made by the agent and flagged for owner approval (spec R2).
- Versions: one version PR on the integration branch (ADR-87), no bump in task PRs (spec R1).
