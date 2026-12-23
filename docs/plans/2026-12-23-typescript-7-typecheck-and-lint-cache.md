# TypeScript 7 typecheck and ESLint cache: plan

Research, measurements and rejected options: [`2026-12-23-typescript-7-and-oxlint.md`](../notes/2026-12-23-typescript-7-and-oxlint.md). The owner accepted its recommendations on 2026-12-23, so there is no separate spec. Tickets: DEV-1065 (TypeScript 7), DEV-1090 (oxlint). Task mode: strict (`npm run task:mode`).

## Why

A developer runs `npm run typecheck` and `npm run lint` many times a day. On the measured Mac they took 37.5 s and 24 s. After this change they take about 4 s and, when few files changed, about 3 s. `npm run verify` in CI gets less than a minute faster, because 71% of its 13 minutes are unit tests.

## Decisions

|     | Decision                                                                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------- |
| D1  | `npm run typecheck` uses TypeScript 7, installed as `typescript-native` next to `typescript` 5.9                  |
| D2  | `typescript` stays 5.9: typescript-eslint, Stryker and our architecture tests need its API                        |
| D3  | `typecheck:classic` runs the same check with 5.9, for a second opinion                                            |
| D4  | `next build` keeps its own type check with 5.9. Many projects deploy with only `next build`                       |
| D5  | `npm run lint` uses the ESLint cache, compared by file content, in `node_modules/.cache/eslint/`                  |
| D6  | CI needs no other command: it starts with `npm ci`, which removes `node_modules`, so its cache is always empty    |
| D7  | Not now: oxlint, pnpm, porting our tests to the new compiler API                                                  |
| D8  | After 1.0, as its own task: faster unit tests (`vmThreads` for jsdom tests, `verify` split into parallel CI jobs) |

Why the compiler is called by path (`node node_modules/typescript-native/bin/tsc`): both packages ship a `tsc` command, and which one `node_modules/.bin/tsc` runs depends on how the packages were installed. In this repository `npm install` links it to version 7, so the `tsc` scripts of `create-gato-app` and `gato-cli` call 5.9 by path too.

Why the cache is safe with our rules: no rule reads types or other files, so the result of a file depends only on that file and the config. A project that adds type-aware rules or import rules can get old results. The release note says so.

## Two places that must both get faster

|                              | This repository           | A project from `create-gato-app`                   |
| ---------------------------- | ------------------------- | -------------------------------------------------- |
| Who uses it                  | GatoJS contributors       | Developers who build their own app                 |
| Where the packages come from | the root `package.json`   | `devDependencies` in `gato/modules/core.json`      |
| How a change arrives         | a merged PR               | a new project, or `gato update` in an existing one |
| CI                           | `gatojs.yml` and `ci.yml` | `ci.yml`, which runs `npm run verify`              |

A change that works only here is not done. The numbers in the research note are from this repository, so P2 measures a project too.

## Order

Start after the API key limits (`feat/api-key-limits`) are on `main`: both change the core version and the lockfile. One branch, `perf/typescript-7-typecheck`, one PR. The prototype is commit `f444da27` on `spike/dx-performance`; make the lockfile again with `npm install` instead of copying it.

## P1. Native typecheck and lint cache

**Files:** `package.json`, `package-lock.json`, `gato/modules/core.json` (new development dependency and version), `.gato/state.json` (`gato state sync`), `packages/create-gato-app/package.json` and `packages/gato-cli/package.json` (5.9 by path), `scripts/gato/__tests__/native-typecheck-release.test.ts` and the tests there that pin the core version (tester only).

The script checks live in `scripts/gato/__tests__`, not in `src/__tests__/architecture`: projects get those tests, and they may change their scripts.

**Behaviors** (written by the test-writer first)

1. `scripts.typecheck`, split at `&&`, is exactly:
   - `node node_modules/typescript-native/bin/tsc --noEmit --incremental false -p tsconfig.app.json`
   - `node node_modules/typescript-native/bin/tsc --noEmit --incremental false -p tsconfig.test.json`
2. `scripts["typecheck:classic"]`, split at `&&`, is exactly:
   - `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.app.json`
   - `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.test.json`
3. `scripts.lint` is `eslint --cache --cache-strategy content --cache-location node_modules/.cache/eslint/`.
4. The installed `typescript-native` has a version that starts with `7.`, and the installed `typescript` one that starts with `5.`.
5. The core manifest lists `typescript-native` with the same range as the root `package.json`.

**Mutations to kill:** the test config is dropped from `typecheck`; `typescript-native` points at 5.x; the cache strategy is `metadata` (a fresh checkout changes every file time).

## P2. Checks before the PR

Write each result in the PR.

1. A deliberate type error in one app file and in one test file: `typecheck` and `typecheck:classic` both exit with an error and name the same files and lines. Compare each config on its own: the script stops after the app config fails, so it does not reach the test file. Remove the errors.
2. Lint: run it twice, then add `console.log` to one file. The third run reports that file. Change a rule in `eslint.config.mjs`: the next run reports by the new rule.
3. A new project from `create-gato-app` (local build), once with the fewest modules and once with all: `npm run typecheck`, `npm run lint` and `npm run build` pass. With a deliberate type error in a project module, `typecheck` fails.
   Measure there, before and after the change: `typecheck`, `lint` (first and second run), and each step of `npm run verify`. The table goes into the PR and the release note.
4. An update from the last release: the scripts and the package arrive, `npm install` works, `npm run verify` passes. With a project's own `typecheck` script: write down what `gato update` does.
5. Linux x64: CI. Linux arm64 and Windows: at least `npm ci` and `npm run typecheck`, in a container and in a Windows CI job. If a platform cannot be tested, the release note says so.
6. Both Docker images build, and the runtime images do not contain `typescript-native`.
7. One Stryker run with the TypeScript checker still works.

## P3. Release and documentation

Release note:

- Run `npm install` after the update.
- **New type errors about unknown globals:** TypeScript 7 does not load every `@types/*` package by itself. Add the package to `types` in `tsconfig.json`.
- A plain `tsc` or `npx tsc` can now run either version. Use `npm run typecheck`, or call the compiler by path.
- `npm run typecheck:classic` runs the old compiler. Use it when the results look wrong, and report the difference.
- If you added type-aware or import lint rules, remove `--cache` from `lint`. To clear the cache, delete `node_modules/.cache/eslint`.
- A project that has its own `typecheck` script keeps it, or gets a conflict in `package.json`.

In `gatojs-docs`: the release notes, and every page that quotes the old commands (`grep -rn "tsc --noEmit"`).

## Done when

P1 and P2 are done, both in this repository and in a generated project, `npm run verify` and CI are green, the owner merged the PR, and the documentation is published. DEV-1065 is closed with a link to the PR.

## After 1.0: faster unit tests

The same rule applies. A project runs the core and module tests in its own `npm run verify`, so its developers wait for them too. Use the `verify` table from P2 to decide what helps a project most. A CI job split must be made in `ci.yml` as well, not only in `gatojs.yml`.

## When to look again

- **Drop 5.9:** typescript-eslint supports 7.x without the "experimental" label, Stryker's TypeScript checker supports it, and our architecture tests are ported.
- **oxlint instead of ESLint:** its JS plugins are stable. Our own rules, and the ones projects add with `restrictedSyntax([...])`, depend on them.
