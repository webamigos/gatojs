# Faster tests in projects

**Status:** Accepted by the owner on 2026-12-25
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

| Command                                            | In a project                                                                                        | In the GatoJS repository |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------ |
| `npm test`, `npm run verify`                       | tests of the project, tests that check its code, and tests next to a changed or ejected GatoJS file | everything               |
| `npm run test:integration`                         | the same rule                                                                                       | everything               |
| `npm run test:all`, `npm run test:integration:all` | everything                                                                                          | everything               |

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
8. An existing project gets the new scripts through `gato update`. A project that changed its `test` script gets a conflict in `package.json`, as for every line that both sides changed, and chooses.

### Design

The configs of Vitest keep every test. Only the npm scripts choose, so `npx vitest`, the editor and Stryker see everything.

| Script                 | Command                                      |
| ---------------------- | -------------------------------------------- |
| `test`                 | `tsx scripts/run-tests.ts unit`              |
| `test:integration`     | `tsx scripts/run-tests.ts integration`       |
| `test:all`             | `vitest run`                                 |
| `test:integration:all` | `vitest run -c vitest.integration.config.ts` |

`scripts/lib/gato-tests.ts` (pure, no file access of its own):

```ts
export type TestSuite = "unit" | "integration";
export type ReadProjectFile = (path: string) => Buffer | null;

export function unchangedGatoTests(input: {
  state: unknown;
  readProject: ReadProjectFile;
}): string[];

export function testsOfSuite(
  paths: readonly string[],
  suite: TestSuite,
): string[];

export function runsEveryTest(input: {
  isGatoRepository: boolean;
  allTests: string | undefined;
  args: readonly string[];
}): boolean;

export function leftOutMessage(count: number, suite: TestSuite): string;

export function excludePattern(path: string): string;
```

- `unchangedGatoTests` returns the sorted paths of the GatoJS tests to leave out. A state that does not have the expected shape gives an empty list.
- A test is a path that ends with `.test.ts` or `.test.tsx`. A path whose recorded value is `managed` or `seed` is never left out and never counts as changed.
- A GatoJS file is changed when its SHA-256 differs from the recorded one, when it is missing, or when it is in `ejected`. Only files under `src/`, `scripts/`, `packages/` and `e2e/` are read.
- The area of a changed file: `src/features/<x>/`, `src/shared/lib/<x>/`, `src/shared/components/<x>/` and `packages/<x>/` with everything below. For any other file: its directory and the `__tests__` directory in it. Tests in the area run.
- Tests under `src/__tests__/` always run.
- A test whose name ends with `.project.test.ts`, `.project.test.tsx` or `.project.integration.test.ts` always runs too. This is the name for a GatoJS test whose result depends on what a project writes: its modules, jobs, webhook payloads, error codes, messages or configuration. It works for the core and for a module.
- `testsOfSuite`: `integration` is `*.integration.test.ts`, `unit` is the rest.
- `runsEveryTest` is true in the GatoJS repository, when `GATO_ALL_TESTS` is `true`, and when the arguments have a path or a name filter (an argument that does not start with `-`).
- `leftOutMessage(1412, "unit")` is `Left out 1412 GatoJS test files that this project did not change. Run them with: npm run test:all`. For one file: `Left out 1 GatoJS test file that this project did not change. Run it with: npm run test:all`. The integration suite names `npm run test:integration:all`.
- `excludePattern` escapes the characters that a glob reads (`src/app/[locale]/(app)/x.test.tsx`).

`scripts/run-tests.ts` starts Vitest with the arguments it got, passes the paths to leave out to the config in a way that does not depend on the length of a command line, prints the message, and ends with the exit code of Vitest. A run with nothing left to test is green: when no integration test is left, the script prints `This project has no integration tests of its own yet.` after the line about the files left out, and does not start Vitest. An unknown suite is an error with exit code 1.

Answers to the review:

- The script skips the start of Vitest only when `vitest.integration.config.ts` is the unchanged GatoJS file. With a changed or ejected config it starts Vitest, because the project can keep its tests in other directories.
- When the config of the suite does not call `leftOutTestPatterns` (an old, ejected config), nothing can be left out: every test runs and the script says nothing about files left out.
- `gato update` reports a conflict and ends with exit code 1 when the merged `package.json` has the same script twice: `package.json has two "test:all" scripts: keep one`. JSON would silently take the last one. The advice to run `test:all` is not printed then.
- One job of the GatoJS repository runs `npm test` of an assembled core project without `GATO_ALL_TESTS`.
- A changed file outside `src/`, `scripts/`, `packages/` and `e2e/`, for example a Prisma schema of GatoJS, brings no tests back. The README says to run `test:all` after such a change.
- A push to `main` is compared with the commit before it. When a library update breaks a GatoJS test, the next push does not show it again; the red run of the update does.

`ci.yml` sets `GATO_ALL_TESTS` to `true` for `verify` and `integration` when the change touches `package-lock.json` or the `gatoVersion` in `.gato/state.json`, and when it cannot tell. The workflows of the GatoJS repository that test an assembled project set it too.

### Risk

A project can break GatoJS code without changing a GatoJS file, for example through `src/gato.config.ts` or an extension point. The architecture tests, the typecheck, the build and the tests of the project still run. The full set runs after an update, and on request.

## T2. Integration tests run in parallel

1. Every Vitest process gets its own database (`<name>_1_test`, `<name>_2_test`), copied from one that has the schema, and its own Redis database. The name still ends with `_test`.
2. The queue cleanup starts `npm` once for every test file today. It runs once for each process instead.
3. The number of processes is 4 by default, and 1 when Redis has too few databases or PostgreSQL too few connections. `INTEGRATION_WORKERS` changes it.
4. Tests that read the whole server (`pg_stat_activity`, `CLIENT LIST`) filter by their own database. Tests that measure time stay in a group that runs alone.

Goal: at least two times shorter in CI, and three green runs in a row.

## Order

T2 first: it changes nothing that a developer sees, and it makes our own CI faster.
