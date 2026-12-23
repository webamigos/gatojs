# TypeScript 7, oxlint and package managers: developer-experience spikes

Date: 2026-12-23 · Base: `main` at 0.129.1 (`da5d73c6`) · Type: research note plus one prototype on the branch `spike/dx-performance`. Tickets: DEV-1065, DEV-1090.
Question: what makes the feedback loop faster for people who build apps with GatoJS, and what is ready to adopt now?

Three separate parts: [A. TypeScript 7](#a-typescript-7), [B. oxlint](#b-oxlint-next-to-eslint), [C. npm, pnpm, yarn](#c-npm-pnpm-yarn). Then [what dominates `verify`](#what-dominates-npm-run-verify) and [cheap wins](#cheap-wins-for-daily-work).

## Summary

| Topic | Recommendation | Why |
| --- | --- | --- |
| Native `npm run typecheck` (TypeScript 7.1.2 next to 5.9) | **Adopt now** (prototype on the branch) | 37.5 s → 3.6 s, CPU 60 s → 14 s; the same 787 errors in the same files and lines |
| TypeScript 7 as the `typescript` package | **Wait** for typescript-eslint and Stryker | ESLint and our architecture tests stop working |
| Skipping the type check in `next build` | **No** | saves about 12 s; projects that deploy with only `next build` lose the check |
| `eslint --cache` for local work | **Adopt now** (not done in this spike) | 24.0 s → 3.0 s when nothing changed |
| oxlint next to a reduced ESLint | **No** | ESLint still needs 16.2 s, for two tools and two configs |
| oxlint instead of ESLint | **Wait** for stable JS plugins | the whole repository in 1.5 s with our custom rule, but the plugin API is alpha |
| pnpm for this repository | **No** | installs are 3 to 4 times faster, but the npm coupling is wide |
| pnpm as a choice in `create-gato-app` | **Not now**; first declare the undeclared packages | 11 packages are used without being declared |

## How it was measured

- MacBook, Apple M2 Pro (10 cores), 16 GB RAM, Node 22.23.2, ESLint 9.39.5, Next 16.5.3, Vitest 4.1.12.
- The machine was shared with other work: the 1-minute load was 7 to 50. Variants alternate (A B A B), 3 runs each, unless a row says otherwise. The tables show the median and the range.
- **Trust the ratios and the CPU time (user + sys) more than the wall time.** Loads differ between groups, so compare rows inside one table only.
- `ml-logs/perf-dx-bench.sh` (outside the repository) repeats the timings on an idle machine: groups `typecheck incremental edit packages lint build`. `ml-logs/perf-dx-pm-bench.sh` repeats part C.
- `node_modules` came from another worktree. Every installed package version matches the lockfile of `main`.

## A. TypeScript 7

`typescript@7.1.2` is the native (Go) compiler. It was installed next to 5.9.3 under the alias `typescript-native` and called by path.

### Time and memory

`npm run typecheck` runs `tsconfig.app.json`, then `tsconfig.test.json`.

| Variant | Wall s | CPU s | Peak MB (largest process) |
| --- | --- | --- | --- |
| 5.9, one after the other (today) | 37.5 (37.4-45.3) | 60.1 | 2582 |
| 7.1, one after the other | 3.6 (3.4-3.6) | 13.7 | 1709 |
| 5.9, both in parallel | 27.9 (27.5-29.2) | 62.2 | 2588 |
| 7.1, both in parallel | 3.2 (2.9-3.6) | 15.9 | 1725 |
| 7.1, `--checkers 1` | 5.3 (4.6-5.4) | 9.9 | 1198 |
| `packages/gato-cli`: 5.9 / 7.1 | 3.3 / 0.3 | 7.0 / 1.0 | 520 / 221 |
| `packages/create-gato-app`: 5.9 / 7.1 | 1.2 / 0.1 | 3.2 / 0.4 | 263 / 95 |

With `--incremental` and a `tsbuildinfo` file:

| Case | 5.9 wall s | 5.9 CPU s | 7.1 wall s | 7.1 CPU s |
| --- | --- | --- | --- | --- |
| First run, writes the file | 38.8 (35.1-40.4) | 60.1 | 3.8 (3.7-4.2) | 14.7 |
| Nothing changed | 12.6 (11.7-12.7) | 16.6 | 1.6 (1.5-1.9) | 5.6 |
| New export in one component | 13.4 (10.5-15.6) | 20.0 | 1.9 (1.8-2.0) | 6.7 |
| New export in `timezone.ts` (imported widely) | 30.8 (30.6-32.1) | 50.2 | 3.4 (3.3-3.5) | 12.2 |
| New export in `org-context.ts` | 23.7 (23.0-24.8) | 39.7 | 3.0 (2.9-4.0) | 11.7 |

A full native run without a cache is faster than a 5.9 run where nothing changed. The cache saves at most 2 s with 7.1, and running both configs in parallel saves 0.4 s. The prototype uses neither.

### Do both compilers agree?

- Clean tree: 0 errors from both, in both configs and both packages.
- Deliberate errors: 28 in two probe files, plus typed next-intl messages switched on for the whole program, which breaks existing calls. Total: **787 errors from each compiler, with the same files, lines and codes**. One of them differs in the column only (`legal-document-page.tsx` 26:5 and 26:31, TS2769).
- Kinds covered: Prisma `where` and `select`, zod inference, generics and `keyof`, JSX props, a missing component, next-intl keys and namespaces, unused `@ts-expect-error` (TS2578), `strictNullChecks` (TS18047, TS2322), missing module and export, implicit `any`, wrong override, `readonly`, `as` casts.
- The text of long messages can differ in how a type is shortened.
- The build of `create-gato-app` (JavaScript output) is byte-equal from both.

**One real difference.** 7.x no longer loads every `@types/*` package by itself: `types` is `[]` by default ([7.0 announcement](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/)). Our code compiles either way. A project that uses globals from an `@types` package it never imports gets errors from 7.1 only. The fix is to list that package in `types` in its `tsconfig.json`.

Side finding: the repository does not type its next-intl message keys (there is no `AppConfig` declaration), so a wrong key is not a type error today.

### The `tsc` command changes owner

Both packages ship a `tsc` command, and npm links only one to `node_modules/.bin/tsc`:

| Step (npm 10.9.8 and 11.21.1) | `.bin/tsc` with alias `typescript-native` | with alias `@typescript/native` |
| --- | --- | --- |
| Clean `npm ci` or `npm install` | 5.9 | 7.1 |
| Alias added to an existing `node_modules` (npm 11) | **7.1** | not tried |

So a plain `tsc` can mean a different compiler on two machines with the same lockfile. Scripts that must know which one they run have to call it by path. `npm rebuild typescript` gave the command back to 5.9.

### Support matrix

| Tool | With 7.1 as `typescript` | With 7.1 next to 5.9 | Source |
| --- | --- | --- | --- |
| `next build` type check | Works. Next 16.5 runs the project's `tsc` by default (`experimental.useTypeScriptCli: true`). Tried: 7.1 ran, and failed only on our own files that use the old API | Uses 5.9. Next looks up the package named `typescript` and has no setting for another name | [docs](https://nextjs.org/docs/app/api-reference/config/typescript#using-typescript-7), `next/dist/lib/typescript/runTypeScriptCli.js` |
| `next typegen`, `next-env.d.ts` | Tried, works | Works | same |
| Next editor plugin | The plugin needs the old compiler API; secondary sources say 7.x does not load it. Not tried in an editor | Works when the editor uses the workspace 5.9 | [typescript-go #473](https://github.com/microsoft/typescript-go/issues/473), [Next discussion #95633](https://github.com/vercel/next.js/discussions/95633) |
| typescript-eslint, eslint-config-next | **Fails to load** (tried). Supported range `>=4.8.4 <6.1.0`. An experimental 7.1 backend was merged on 2026-11-10 and has open bugs | Works | [versions](https://typescript-eslint.io/users/dependency-versions), [#10940](https://github.com/typescript-eslint/typescript-eslint/issues/10940), [#12803](https://github.com/typescript-eslint/typescript-eslint/pull/12803), [#13407](https://github.com/typescript-eslint/typescript-eslint/issues/13407) |
| Stryker TypeScript checker 10.2.0 | Not supported: it calls `ts.createSolutionBuilderWithWatchHost`. Support for 7.1 is an open pull request | Uses 5.9 (read in the code, no mutation run) | [#6110](https://github.com/stryker-mutator/stryker-js/issues/6110), [#6393](https://github.com/stryker-mutator/stryker-js/pull/6393) |
| Vitest, tsx (esbuild and oxc remove the types) | Tried, works | Works | they do not use the compiler |
| `prisma generate` 7.10.1 | Tried, works | Works | |
| VS Code and other editors | 7.x has its own language server | Free choice per developer | [7.0 announcement](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/) |
| Our architecture tests (`ts.createSourceFile`, `ts.forEachChild`, `ts.is…`) | **Fail**: `import ts from "typescript"` has no API in 7.x | Work | tried |

**Is there an API our tests could use?** Yes, a new one since 7.1: `typescript/sync`, `typescript/async` and `typescript/ast` ([7.1 announcement](https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/)). In a trial over 300 files `API.createSourceFile` with `isCallExpression` found the same 25,093 calls as 5.9, in 398 ms against 251 ms (one run). A port is possible but brings no speed. The API talks to a separate process and its documentation is still in review. Port only when 5.x has to go.

### The type check inside `next build`

- Local: 11.7 s (11.1-12.6) of a 32.8 s build. CI: 15.5 s of 36.6 s, in a `verify` step of 783 s.
- `typescript.ignoreBuildErrors` skips the check completely ([docs](https://nextjs.org/docs/app/api-reference/config/next-config-js/typescript)). Skipping it would lose two things:
  - Many projects deploy with only `next build` (Docker, a hosting platform). For them this is the last type check before production.
  - `next build` first writes the route types (`.next/types/validator.ts`) and then checks them. On a clean checkout `npm run typecheck` runs before those files exist, so it does not check them.
- It is also a free second opinion: the app code is still checked by 5.9 after the native typecheck.
- **Recommendation: keep it.** If CI needs those seconds later, skip it only inside `verify`, behind an environment variable, with `next typegen` before `typecheck`. Never as the default for projects.

### Prototype on the branch

`package.json` and the lockfile only:

- `typescript-native`: `npm:typescript@^7.1.2` in `devDependencies`. The lockfile diff only adds lines (the package and its optional platform packages, about 34 MB installed on macOS).
- `typecheck` calls the native compiler by path with `--incremental false`, so it does not share a `tsbuildinfo` file with 5.9.
- `typecheck:classic` is the old command, for a second opinion.

**One test is red on the branch, on purpose.** `src/__tests__/architecture/editor-tsconfig-sees-tests.test.ts` pins the exact text of the `typecheck` script. The implementer does not change tests in this repository, so the spike left it alone. If the prototype is accepted, the test needs the new commands. The other 4,182 tests in `src/__tests__` pass.

`packages/*` keep their own `tsc` scripts: they are fast enough and run in parallel with long tests.

### How projects would receive it (not built)

1. `gato/modules/core.json`: add `typescript-native` to `devDependencies` by hand. `sync-manifest-deps` updates known pins and did not ask for the new one. Bump the core version.
2. `create-gato-app`: new projects get the root `package.json` and a lockfile made from the root one, so scripts and pins come along. A smoke test of a new project is needed.
3. `gato update`: `package.json` is merged from the old and the new version. A project that changed its `typecheck` script keeps it or gets a conflict. The release note has to say that `npm install` is needed.
4. The pinned test above ships to projects too, so the script and the test have to arrive in the same update; a project with its own `typecheck` script already fails it.
5. The release note also has to name the `types: []` difference, the `.bin/tsc` change and `typecheck:classic`.
6. Before the release: run it on Linux x64 and arm64 and on Windows. This spike ran on macOS arm64 only.

### What to wait for before 5.9 can go

typescript-eslint support for 7.1 without the "experimental" label; a Stryker release with #6393; a port of our API users. An option in between is TypeScript 6 as `typescript` (`@typescript/typescript6`): its command is `tsc6`, so nothing competes for `tsc`. Not tried here.

## B. oxlint next to ESLint

### Lint time (2,434 files)

| Variant | Wall s | CPU s | Peak MB |
| --- | --- | --- | --- |
| ESLint (today) | 24.0 (22.5-26.4) | 41.3 | 832 |
| ESLint `--cache`, first run | 24.8 (24.4-26.5) | 42.6 | 1333 |
| ESLint `--cache`, nothing changed | **3.0** (2.9-3.2) | 2.1 | 298 |
| ESLint `--concurrency 4` | 14.7 (13.6-14.8) | 70.1 | 2473 |
| ESLint with only the rules oxlint lacks | 16.2 (15.4-18.7) | 31.3 | 819 |
| oxlint 1.99, migrated rules | **0.3** (0.2-0.3) | 0.9 | 108 |
| oxlint plus our custom rule as a JS plugin (1 run) | 1.5 | 2.9 | not measured |

oxlint and the reduced ESLint together: about 16.5 s.

### Where ESLint spends its time

From `eslint --stats`, one run, 22.3 s of work inside files:

| Part | Time | Share |
| --- | --- | --- |
| Parsing | 6.1 s | 27% |
| Rules | 9.9 s | 44% |
| The rest (scope analysis, walking the tree) | 6.4 s | 29% |

| Rule | Time | Share of rule time |
| --- | --- | --- |
| `react-hooks/static-components` | 3.0 s | 30% |
| `@typescript-eslint/no-unused-vars` | 2.1 s | 21% |
| `react/no-direct-mutation-state` | 1.2 s | 12% |
| `react-hooks/rules-of-hooks` | 0.8 s | 8% |
| `react/display-name` | 0.7 s | 7% |

- **Type-aware rules: none.** The config sets no `project` or `projectService`, so type information costs nothing.
- **Import resolution: not a factor.** The only `import/*` rule is `no-anonymous-default-export`, which resolves nothing.
- `static-components` probably pays for the React Compiler analysis that all compiler-based hook rules share (an inference from its cost, not checked in the plugin).
- Test files take 69% of the time (1,495 of 2,434 files).
- Turning off the `react/*` and `react-hooks/*` rules in tests: 22.2 s → 18.5 s, CPU 39.1 s → 34.1 s. A small win that costs hook checks in test components.

No config change comes close to the cache.

### Rule coverage

134 rules are active for a `.ts` file. `@oxlint/migrate` moved 142 rules (it counts all file types) and skipped 11.

| Group | Active | Missing in oxlint |
| --- | --- | --- |
| ESLint core, with our `curly`, `eqeqeq`, `no-console`, `no-nested-ternary` | 51 | `no-octal` (a syntax error in modules), `no-restricted-syntax` |
| typescript-eslint | 21 | none; three are covered by the core rule of the same name. `consistent-type-imports` exists in oxlint |
| react | 17 | `jsx-uses-react`, `jsx-uses-vars` (not needed), `no-deprecated`; `require-render-return` is not stable |
| react-hooks, with the compiler rules | 16 | `config`, `gating` |
| Next | 22 | `no-location-assign-relative-destination` |
| jsx-a11y | 6 | none |
| import | 1 | none |
| **Ours**: `no-restricted-syntax` (error class names) | 3 selectors | Only through a JS plugin. Tried: ESLint's own rule loaded as a plugin gave the same 5 reports on a 7-class sample |
| **Ours**: `no-restricted-imports` for files that `next.config.ts` loads | 1 | none; migrated with our regex, its reports were not tested |

JS plugins are "in alpha, and remain under active development" ([docs](https://oxc.rs/docs/guide/usage/linter/js-plugins.html)).

### Differences on the current code

ESLint reports 0 errors and 9 warnings. oxlint with the migrated config reports:

| Rule | oxlint only | Verdict |
| --- | --- | --- |
| `no-unsafe-optional-chaining` | 9, all in tests | Stricter, not wrong: oxlint looks through `as` casts (`(a?.b as T).c`), ESLint does not |
| `react/display-name` | 1, in a test | False positive: a helper that returns a function |
| `jsx-a11y/role-has-required-aria-props` | 1, `organization-timezone-form.tsx:89` | `role="combobox"` without `aria-controls`; the wrapped component may add it. Worth a look |
| `no-unused-vars` | misses our 9 warnings | Different default: names that start with `_` are ignored. With that turned off it finds the same 9 |
| `no-unused-vars` | misses 2 unused type parameters | Real false negative (`ColumnMeta<TData, TValue>` in `data-table.tsx` and `react-table.d.ts`) |

### Recommendation

- **Now:** `eslint --cache --cache-strategy content --cache-location node_modules/.cache/eslint/` for `npm run lint`. The cache key includes the ESLint and Node versions and the resolved config, so a changed selector invalidates it. The `react`, `import` and Next plugins report no version, so an upgrade of only those would keep old results; `npm ci` clears that folder. CI should keep running without the cache.
- **No** oxlint next to a reduced ESLint: parsing and scope analysis stay, so two thirds of the time stays.
- **Wait** to replace ESLint until JS plugins are stable. Projects also extend `restrictedSyntax([...])` with their own selectors, so the plugin API becomes part of what we promise them.

## C. npm, pnpm, yarn

Install only, in `/tmp`, from copies of the manifests, with a filled local cache and 3 alternating runs. npm 11.21.1, pnpm 12.30.1, yarn 4.19.0 (`nodeLinker: node-modules`). `postinstall` (skill links, `prisma generate`) is included.

| Case | npm | pnpm | yarn |
| --- | --- | --- | --- |
| Clean install, wall s | 34.2 (24.3-34.4) | **8.7** (8.7-8.8) | 26.0 (25.1-34.2) |
| Clean install, CPU s | 40.5 | 8.7 | 38.1 |
| Nothing to do, wall s | 2.5 (2.2-2.8) | **0.04** (0.04-0.06) | 2.0 (1.5-2.0) |
| Second checkout, wall s | 32.7 (25.0-35.0) | **7.6** (7.1-9.4) | 27.1 (23.7-33.9) |
| Second checkout, extra disk | about 1.4 GB | about 0; the noise is larger | about 1.4 GB |
| Start of `<pm> run x`, wall s | 0.29 | 0.08 | 0.30 |

Disk use is the difference in free space from `df`. Other programs wrote to the disk at the same time, so single values are off by hundreds of MB. The pnpm store itself takes 2.9 GB, once per machine.

**Second worktree with npm.** Three ways to fill `node_modules`:

| Way | Wall s | Extra disk |
| --- | --- | --- |
| `cp -c -R node_modules` (clone file by file) | 117 (112-126) | about 0.3 GB, noisy |
| `npm ci --prefer-offline` | 32.7 (25.0-35.0) | about 1.4 GB |
| One `clonefile(2)` call on the whole directory | **2.9** (2.6-3.3) | under 60 MB |

The usual `cp -c -R` is the slowest of the three. Apple's manual strongly discourages `clonefile` on directories, so use it only for something that can be made again, on macOS, with nothing writing to the source.

### What pnpm's strict layout breaks

11 packages are used by the root app and tests but are not in the root `package.json`:

- workspaces: `@gatojs/env`, `@gatojs/observability`, `@gatojs/crypto`, `@gatojs/eslint-config`;
- npm: `@opentelemetry/api`, `@opentelemetry/core`, `@opentelemetry/sdk-trace-base`, `@opentelemetry/context-async-hooks`, `postcss`, `use-intl`, `@better-auth/core`.

The workspaces also take `vitest`, `@fast-check/vitest`, `fast-check` and `eslint` from the root.

Trial in a copy: with pnpm the typecheck failed with 262 errors and `next build` failed. After declaring the 11 packages the typecheck had 0 errors and `next build` passed, with Prisma 7 and the standalone output. The standalone server started and then stopped at our environment check, because the trial did not set `STORAGE_LOCAL_PATH`; no page was served. Vitest, Playwright, the worker and the Docker images were not tried.

### How much is tied to npm

`npm`, `npx` or `package-lock` appears in 140 files in `packages`, 38 in `scripts`, 41 in `src` and 13 workflows (549 files in total, 270 of them in `docs`). Without tests, 65 files in `packages`, `scripts` and `src`. The parts that need real work:

- `gato create` and `gato update` run `npm install`, and `gato-cli` builds the project's `package-lock.json` (`packages/gato-cli/src/assemble/package-lock.ts`);
- both Dockerfiles copy `package-lock.json` and run `npm ci`;
- workflows, `package.json` scripts that call `npm run`, the skills and the documentation.

### Two answers

- **Should this repository change? No.** An install costs 22 to 30 s in each CI job and an occasional 30 s locally. The unit tests cost 550 s. The change would touch every workflow, the CLI, the Docker images and the docs. Revisit if worktrees become the main way of working and disk space becomes the limit.
- **Should `create-gato-app` let a project choose pnpm? Not now.** It doubles the test matrix for `create`, `update`, Docker and CI. First declare the 11 packages: that is correct for npm too, and it lets a project move to pnpm by itself. Then wait for real requests.

### Cheap npm wins

- All `setup-node` steps already use `cache: npm`, which is why CI installs take only 22 to 30 s.
- `--prefer-offline` skips the freshness checks in local worktrees. The benchmark used it; the gain against a plain `npm ci` was not measured.
- Do not run `npm ci` again when the lockfile did not change. `npm install` with nothing to do takes 2.5 s.
- `gatojs.yml` calls `npm ci` in 7 places. Caching `node_modules` by lockfile hash could save part of each. A guess, not measured.

## What dominates `npm run verify`

From the CI log of `main` (run 51190622035, 2026-12-22, `ubuntu-latest`), using the timestamps between steps. Total 783 s.

| Step | Time s | Share |
| --- | --- | --- |
| Unit tests (`npm test`) | 552 | 71% |
| Package tasks (`turbo run test typecheck lint`), mostly `gato-cli` tests | 104 | 13% |
| Typecheck | 48 | 6% |
| Build (type check 15.5 s) | 37 | 5% |
| Lint | 36 | 5% |
| Hook tests, worker build and check, doctor | 5 | 1% |

Vitest's own sums for the unit tests, over all workers: import 714 s, tests 481 s, environment (jsdom) 184 s, setup 98 s, transform 35 s. Loading modules costs more than running tests.

The native typecheck removes most of the 48 s in CI. The `verify` total still depends on the unit tests.

## Cheap wins for daily work

Measured:

1. **Native typecheck**: 37.5 s → 3.6 s. On the branch.
2. **`eslint --cache`**: 24.0 s → 3.0 s with no changes.
3. **`vmThreads` for the jsdom tests** (the `app-dom` project, 271 files, 2 workers, one run each): 192 s → 123 s, CPU 415 s → 214 s. The time to set up jsdom falls from 124 s to 10 s. The price: peak memory of the largest process grows from 0.5 GB to 3.4 GB (threads share one process), and **3 files fail**: `webhooks/[id]/page.test.tsx`, `magic-link/page.test.tsx` ("Cannot redefine property: location") and `org-switcher.test.tsx` ("Cannot use import statement outside a module"). Worth its own small task: fix or exclude the 3 files, then measure memory on a CI runner. On a sample of 14 files `threads` gave no clear gain over `forks`.
4. **Worktrees**: replace `cp -c -R node_modules` with `npm ci --prefer-offline` or one `clonefile` call (part C).

Looked at, little to gain:

- **Dev server**: ready in 0.5 to 1.1 s. The first compile of `/en/sign-in` takes 12.1 s (12.0-15.4) without the cache and 10.3 s (8.4-10.6) after a restart, then 0.1 to 0.8 s. The server was stopped seconds after the request, so its disk cache may have been incomplete. The first compile is the slowest step a new user sees; what it contains was not studied.
- **Git hooks**: one staged file costs about 1.5 s for ESLint, 0.15 s for prettier and 0.8 s for commitlint.
- **One small Vitest run** (4 files): 5.4 s, mostly imports.

Guess, not measured: CI runs `verify` as one job. Splitting it into lint with typecheck, unit tests in 2 or 3 shards, and build with packages could cut the 13 minutes roughly in half, for about 35 s of setup per extra job.

## Not verified

- An idle machine, Linux and Windows. All local numbers are from one loaded Mac.
- The Next editor plugin and editor behaviour with TypeScript 7.
- A Stryker run with the alias installed.
- Creating or updating a project with the prototype.
- The full `npm run verify` on the branch. Run there: the native typecheck and the tests in `src/__tests__`, `scripts/gato` and `packages/eslint-config`, with the one red test named above.
