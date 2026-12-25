# Faster tests in projects

**Status:** Draft, waits for the owner
**Date:** 2026-12-25

## Why

Measured on GatoJS 0.140.0 with new projects from `create-gato-app`.

|                                  | Core only | All modules |
| -------------------------------- | --------: | ----------: |
| Unit tests                       |    26,359 |      33,171 |
| Unit tests in CI                 |     7 min |      13 min |
| `npm run verify` in CI           |    13 min |      17 min |
| `npm run test:integration` in CI |    11 min |      36 min |

Almost all of these tests check GatoJS files that the project did not change. GatoJS ran them before the release. The architecture tests in `src/__tests__` are different: they also check the code of the project. They take about 30 seconds.

## T1. A project runs its own tests by default

### What runs

| Command                                            | In a project                                                                              | In the GatoJS repository |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------ |
| `npm test`, `npm run verify`                       | tests of the project, `src/__tests__`, and tests next to a changed or ejected GatoJS file | everything               |
| `npm run test:integration`                         | the same rule                                                                             | everything               |
| `npm run test:all`, `npm run test:integration:all` | everything                                                                                | everything               |

- A test belongs to GatoJS when its path is in `modules.*.files` of `.gato/state.json`.
- "Next to a changed file" means: the tests of the same feature (`src/features/<x>`), or of the same directory and its parents up to `src/shared/lib/<x>` or `src/shared/components/<x>` for shared code.
- The run prints one line: how many GatoJS test files were left out and which command runs them.
- A path on the command line always works: `npx vitest run src/features/users` runs these tests, also when they belong to GatoJS.
- `gato update` ends with the advice to run `npm run test:all`.
- `ci.yml` of a project runs `test:all` and `test:integration:all` when `.gato/state.json` changes its GatoJS version, or when `package-lock.json` changes. A new version of a library can break GatoJS code too.
- Mutation testing sees every test, as today.

### Behaviors

1. A new project: `npm test` runs `src/__tests__` and no other GatoJS test.
2. A project test in `src/features/invoices` runs.
3. A changed file `src/features/users/services/x.ts` -> all tests of `src/features/users` run.
4. An ejected file -> the same, for as long as it is ejected.
5. `.gato/state.json` is missing or cannot be read -> everything runs.
6. The GatoJS repository -> everything runs. A test compares the number of files.
7. A path argument that names a GatoJS test -> it runs.
8. An existing project gets the new scripts through `gato update`. A project that changed its `test` script keeps its own.

### Risk

A project can break GatoJS code without changing a GatoJS file, for example through `src/gato.config.ts` or an extension point. The architecture tests, the typecheck, the build and the tests of the project still run. The full set runs after an update, and on request.

## T2. Integration tests run in parallel

1. Every Vitest process gets its own database (`<name>_1_test`, `<name>_2_test`), copied from one that has the schema, and its own Redis database. The name still ends with `_test`.
2. The queue cleanup starts `npm` once for every test file today. It runs once for each process instead.
3. The number of processes is 4 by default, and 1 when Redis has too few databases or PostgreSQL too few connections. `INTEGRATION_WORKERS` changes it.
4. Tests that read the whole server (`pg_stat_activity`, `CLIENT LIST`) filter by their own database. Tests that measure time stay in a group that runs alone.

Goal: at least two times shorter in CI, and three green runs in a row.

## Order

T2 first: it changes nothing that a developer sees, and it makes our own CI faster. T1 after the owner accepts this plan.
