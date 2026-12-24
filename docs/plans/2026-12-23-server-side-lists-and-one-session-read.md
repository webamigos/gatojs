# Server-side lists, one session read and static sidebar icons: plan

Spec: [`2026-12-23-server-side-lists-and-one-session-read.md`](../specs/2026-12-23-server-side-lists-and-one-session-read.md). The owner accepted it on 2026-12-23 with the recommended answers. Numbers come from the [audit](../notes/2026-12-23-app-performance-audit.md).

Base when written: `1fc217c8` (GatoJS 0.131.0, core 0.82.0, audit-logs 0.10.2, gato-cli 0.40.0, create-gato-app 0.6.14, `gatoFormat` 24). Line numbers are from it. Task mode: strict.

Integration branch: `feat/server-side-lists`, from `origin/main`, for tasks L1 to L8 only. `main` gets the lists once, in L8, so no release has half of the change. M1, N1, S1, S2 and T1 go straight to `main`, each with its own release.

## Who this plan is for

A developer who joins in January 2027 should be able to take any task. Read first: the spec, `AGENTS.md` ("Data and organizations", "Tests that try to break the code"), "Rules for every task" below, then the task. Skills: `gato-task` (how a task runs), `gato-ship` (task to pull request), `gato-code-review`, `gato-security-review`.

Words used here:

- **Shell**: the layout around every signed-in page (sidebar, user menu, organization switcher).
- **Group**: one of two sets of rows that are shown one after the other, for example active accounts, then suspended ones.
- **Generated project**: an app made by `gato create`. It has GatoJS code but not `scripts/gato/`, `docs/` or `mutation-gate.json`.

## Tasks

| Task | What                                                               | Size | Depends on                          | Goes to     |
| ---- | ------------------------------------------------------------------ | ---- | ----------------------------------- | ----------- |
| M1   | Measurement script and the numbers before                          | M    | none                                | `main`      |
| N1   | Static sidebar icons                                               | M    | none; M1 only for the final numbers | `main`      |
| S1   | One session read per render                                        | S    | M1                                  | `main`      |
| S2   | Shell queries side by side                                         | S    | S1                                  | `main`      |
| T1   | Remove the query string from traces                                | S    | none                                | `main`      |
| L1   | Shared list pieces, audit log on top of them                       | M    | none                                | integration |
| L2   | Users query                                                        | M    | L1                                  | integration |
| L3   | Users page and table                                               | M    | L2                                  | integration |
| L4   | Members query                                                      | M    | L1                                  | integration |
| L5   | Members page and table                                             | M    | L3, L4                              | integration |
| L6   | E2E, repository measurement, screenshots                           | M    | L5, S2, M1                          | integration |
| L7   | Generated project and update path                                  | M    | L6                                  | integration |
| L8   | Versions, ADR, skills, release note, security review, PR to `main` | S    | L7, T1                              | `main`      |
| L9   | Documentation pages                                                | S    | N1, S2, T1, L8                      | gatojs-docs |

Order, at most two tasks at the same time:

1. M1 and N1
2. S1 and T1
3. S2 and L1
4. L2 and L4
5. L3, then L5
6. L6, L7, L8, L9

N1 is independent. If time before 1.0 is short, N1, S1 and S2 give a result on every page and can ship without the lists.

Other plans: the session tasks land before MCP T0.1. The lists land before two-factor TF7; if TF7 is first, L2 adds `twoFactorEnabled` to its select and L3 keeps TF7's column. MCP T3.2 reuses the member conditions from L4.

## Rules for every task

1. `test-writer` writes the tests from "Behaviors" before the code and shows them fail for the right reason. The implementer does not change tests.
2. Expected values are literals. Never compute them with production code.
3. Mutations: `npm run test:mutation:task -- <files>`, then `npm run test:mutation:gate`. New `allowed` entries, and removing old ones, are a human's change.
4. Integration tests set `INTEGRATION_DATABASE_URL` (and `INTEGRATION_REDIS_URL` when needed) to the task's own containers.
5. Before the pull request: `npm run verify`, integration tests for data code, `gato-code-review`.
6. No comments in code, except `// WHY:`. New texts in `pl` and `en`.
7. After changing a file list or a version in `gato/modules/*.json`: `npm run gato -- state sync` and `npm run gato -- generate`.

## M1. Measurement script and the numbers before

**Branch** `perf/measure-pages` · Depends on: none · Status: todo

**Why.** The audit was done by hand. We need the same numbers before and after, here and in a generated project.

**Files**

- `scripts/gato/perf/seed.ts` (new): 5,000 users in one organization, 50 suspended, and 2 other organizations with 10 members each.
- `scripts/gato/perf/measure.ts` (new): signs in, opens each page 20 times and prints a Markdown table.
- `scripts/gato/perf/database-name.ts` (new): the name guard.
- `scripts/gato/perf/README.md` (new): how to run it, here and against a generated project.
- `scripts/gato/perf/sql-statements.ts`, `report.ts` and `session-cookie.ts` (new): the pure parts, see "Seams" below.
- `scripts/gato/__tests__/perf-*.test.ts` and `perf-seed.integration.test.ts` (new).

`scripts/gato/**` does not ship to projects. The script takes the URL of the app and of its database, so it can measure any GatoJS app.

What it prints per page: number of SQL statements with a fresh and with an expired session cookie, HTML size raw and gzip, time to first byte p50 and p95, and once per run the JavaScript of the first load (gzip) and the number of files in `.next/static`. SQL statements are counted from the Postgres log (`log_min_duration_statement=0`). A "cold" request has no session cache cookie.

### Behaviors

1. `assertPerfDatabase("postgresql://localhost:5432/gato_perf")` → passes.
2. `assertPerfDatabase("postgresql://localhost:5432/gato")` → throws `Database "gato" must end with _perf`.
3. `assertPerfDatabase("postgresql://localhost:5432/gato_perf_copy")` → throws `Database "gato_perf_copy" must end with _perf`.
4. The seed run twice leaves 5,020 users, not 10,040.

### Seams

Importing a file from `scripts/gato/perf` runs nothing: a command starts only when its file is the entry point.

- `database-name.ts`: `assertPerfDatabase(databaseUrl): void` and `databaseLabel(databaseUrl): string` (`gato_perf on localhost:5432`). Print only the label, never the URL. An address without the `postgres:` or `postgresql:` scheme, or one that cannot be read, throws `The database URL is not valid`, without the address in the error.
- `seed.ts`: `seedPerfData({ databaseUrl, adminPassword }): Promise<void>` does the work and has no name guard. `seedCommand({ databaseUrl, adminPassword }): Promise<void>` calls `assertPerfDatabase` first, then `seedPerfData`; the command line uses only this one. So the integration test runs the full seed twice in its `_test` database, with no count parameters.
- What the seed leaves: organizations of 5,000, 10 and 10 members. The 50 suspended people (`banned`) are in the large one. `admin@perf.example` is the only global `admin`, owns the large organization and signs in with `adminPassword` of the last run. A new run touches only what the seed created: other people in the database stay.
- `sql-statements.ts`: `countStatements(log: string): number`. A statement is one `statement:` or `execute <name>:` line. Not counted: `parse` and `bind` lines (the same query again), `DETAIL`, continuation lines (they start with a tab), and transaction control (`BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT`, `RELEASE`). A text with several queries sent at once is one statement, because it is one round trip.
- `report.ts`: `percentile(values: number[], percent: number): number` is the nearest rank, so it is always a measured time (20 runs: p50 is the 10th, p95 the 19th); an empty list throws `No measurements`. `pagesTable(rows): string` takes `{ page, freshStatements, expiredStatements, htmlBytes, gzipBytes, ttfbP50Ms, ttfbP95Ms }`. 1 KB is 1,024 bytes, with one decimal; times are whole milliseconds.
- `session-cookie.ts`: `withoutSessionCache(cookieHeader: string): string` removes `session_data` (also `__Secure-` and split into parts) and keeps the rest. This makes the "expired" request.

### Mutations to kill

- Checking that the name contains `_perf` instead of ending with it.
- Removing the name guard from `seedCommand`.

**Done when** the table for current `main` is in the PR description. Expect counts close to the audit: dashboard 6 fresh and 12 expired. If the counts differ, explain it before S1 starts. Trust counts and bytes; times depend on the machine.

## N1. Static sidebar icons

**Branch** `perf/static-nav-icons` · Depends on: none · Status: done · Spec D10 to D13

**Why.** `DynamicIcon` brings a loader for every icon in the library: 52 KB gzip on each app page and 1,688 extra files. It also draws the icon only after the page has loaded in the browser.

**How it works after the change.** `gato generate` reads the icon names from the `nav` array of each registered `module.ts` as text, checks them against the project's own `lucide-react`, and writes `src/nav-icons.generated.ts` with normal imports. The sidebar picks the icon from that map. Icons of disabled or hidden entries are included; one icon is a few hundred bytes.

**Files: CLI**

- `packages/gato-cli/src/generate/nav-icons.ts` (new):
  - `readNavIcons(source: string): { icons: string[] } | { problem: string }`. Looks only at `icon` inside the `nav` array. Skips strings and comments when it searches for brackets.
  - `iconExportName(name: string): string`.
  - `readLucideNames(projectDir: string): Promise<ReadonlySet<string> | null>`. Finds `lucide-react/package.json` with `createRequire` from the project and reads the names from `dist/esm/dynamicIconImports.mjs` or `.js` as text. `null` when the library is missing or no name was found.
  - `renderNavIcons(names: readonly string[]): string`.
- `packages/gato-cli/src/generate/index.ts`: the new file joins `GENERATED_FILES` and the pending list. All checks run before the first write. The return value gets `notes: string[]`.
- `packages/gato-cli/src/bin.ts:254`: prints the notes for `gato generate`.
- `packages/gato-cli/src/scaffold/kinds/feature.ts:14-21`: `--icon` also uses the library check and the hint, before any file is written.
- `packages/gato-cli/src/source/format.ts` and `packages/create-gato-app/src/gato-format.ts`: add format 25.
- `.gato/bin/gato.mjs`: rebuilt by the CLI build.

**Files: app**

- `src/nav-icons.generated.ts` (new, generated).
- `src/shared/components/app-sidebar.tsx:18,205-209`: `navIcons[entry.icon] ?? Box` from `lucide-react`, with the same classes. No `lucide-react/dynamic`.
- `src/features/jobs/worker/bundle-check.ts:29-32`: add `src/nav-icons.generated.ts` to `CLIENT_REGISTRIES`.
- `gato/gato.json`: `gatoFormat` 25, new entry in `generatedFiles`. `.prettierignore`, `eslint.config.mjs`: new ignore line. The `public-files` change (`256b0cb4`) is a good example of the same edits.
- `.github/workflows/gatojs.yml`, job `assemble`, after "Verify project" (which builds the app): fail when `.next/static` has 200 or more `.js` files.

**Files: tests**

- `src/shared/components/__tests__/app-sidebar*.test.tsx`: six files mock `lucide-react/dynamic`; `test-writer` replaces the mock with `@/nav-icons.generated`.
- `src/__tests__/architecture/nav-icons-match-the-registry.test.ts` (new, ships to projects).
- `src/__tests__/architecture/nav-icons-generated-is-imported-only-by-the-sidebar.test.ts` (new). Copy the shape of `devtools-generated-is-imported-only-by-module-tabs.test.ts`.
- `scripts/gato/__tests__/no-dynamic-icons.test.ts` (new, repository only). A project may use dynamic icons in its own code.

### Behaviors: names

1. `iconExportName("users")` → `UsersIcon`; `"key-round"` → `KeyRoundIcon`; `"clock-3"` → `Clock3Icon`; `"grid-2x2"` → `Grid2x2Icon`; `"home"` → `HomeIcon`.
2. For every name in the installed library, `iconExportName` gives an export of `lucide-react`. This test walks the library's list; the expected thing is "is exported", so no value is computed. It must see more than 1,900 names.
3. Two modules with `users` → one import.
4. `arrow-down-01` and `arrow-down-0-1` → one import of `ArrowDown01Icon` and two keys in the map.
5. No nav item in any module → `navIcons` is `{}` and there is no import from `lucide-react` except the type.
6. The order of modules does not change the output; names are sorted.

### Behaviors: reading `module.ts`

7. `nav: [{ href: "/a", labelKey: "nav", icon: "receipt", order: 1 }]` → `["receipt"]`. Single quotes give the same.
8. `nav: []` → `[]`.
9. `icon: "x"` outside `nav`, or in a comment inside `nav` → ignored.
10. `icon: ICON` in project module `invoices` → generate fails: `src/features/invoices/module.ts: write the nav icon as a string, for example icon: "receipt" (gato generate reads it as text)`.
11. `nav: items` or `nav: [...items]` → generate fails: `src/features/invoices/module.ts: write nav as a list of objects in this file (gato generate reads the icons as text)`.

### Behaviors: checking

12. `icon: "recipt"` in project module `invoices` → generate fails: `src/features/invoices/module.ts: unknown icon "recipt" in module invoices. Did you mean "receipt"? All names: https://lucide.dev/icons`. No file is changed.
13. `icon: "zzzzzz"` → the same message without the "Did you mean" sentence.
14. Two wrong names in two modules → one error with both lines.
15. `icon: "constructor"` → unknown icon, not accepted through the object prototype.
16. lucide-react is not installed → the file is written, exit code 0, note: `Icon names were not checked: lucide-react is not installed. Run npm install, then npm run gato -- generate`.
17. The project's lucide-react lacks a name that the repository's version has → unknown icon. The project's version decides.
18. `gato new feature invoices --icon recipt` → refused with `Icon "recipt": unknown lucide icon. Did you mean "receipt"?`, no files written.
19. `gato new feature invoices` → uses `box`; generate succeeds. `--icon "Box!"` → refused with today's message. Without lucide-react installed, only the shape of the name is checked.

### Behaviors: app

20. The sidebar for an entry with `icon: "users"` → an `svg` with class `lucide-users` is in the server HTML.
21. An entry whose name is not in the map → the `box` icon, never an empty element.
22. `nav-icons-match-the-registry`: every `nav` icon of `modules` is a key of `navIcons`; the failure message is `Run: npm run gato -- generate`.
23. The worker bundle that imports `src/nav-icons.generated.ts` → a violation from `bundle-check.ts`.
24. `no-dynamic-icons`: no file in `src/` or `packages/` outside tests imports `lucide-react/dynamic` or `lucide-react/dynamicIconImports`.

### Behaviors: update

25. A format 24 project updated to this version → ends with format 25, has `src/nav-icons.generated.ts`, and `doctor --files` is clean.
26. A CLI that knows only formats up to 24 → refuses with the existing "update gato-cli" message and changes nothing.
27. A project module with an unknown name → the update keeps the new files and ends with `generate failed. Run: npm install, then npm run gato -- generate`; that command prints message 12. After the name is fixed, generate succeeds.
28. A project with an ejected `app-sidebar.tsx` that still imports `lucide-react/dynamic` → type check and build pass.

### Mutations to kill

- Leaving out the library check, or treating "not installed" as "all names are unknown".
- `in` instead of `Set.has` or `Object.hasOwn`.
- Writing files before the check.
- Not removing duplicate exports.
- Reading `icon` outside `nav`.
- Returning `null` instead of the `box` icon.

### Notes from the tests

Choices where the text above left room:

- `readNavIcons` returns the `problem` without the file path; `generate` adds `src/features/<x>/module.ts: `. "Module" in the messages is the feature directory name.
- A module without `nav` has no icons. An item that hides its icon in a spread is a problem; a joined string, a condition, a template with a value and a shorthand `icon` are too.
- Several problems are one error with one line each, in any order. The note goes to standard output.
- `readLucideNames` also looks in parent directories, and returns `null` when the library has no list of names.
- `gato new feature --icon zzzzzz` → `Icon "zzzzzz": unknown lucide icon.` without a suggestion.
- The CI step also fails when `.next/static` is missing, so an empty count cannot pass.
- The shipped import test allows no importer at all, because a project may have ejected the sidebar (behavior 28).
- `navIcons[entry.icon] ?? Box` is not enough for behavior 21: for `constructor` it returns a function of every object and the page fails to render. The sidebar needs `Object.hasOwn`.
- `bundle.mjs` puts `import { createRequire }` at the top of the CLI bundle. A second import with the same name in the source stops the bundle from starting; import it under another name.
- Behavior 28 is tested as a type check and a lint run of a component with `DynamicIcon`. The build with an ejected sidebar is checked by hand in the generated project.
- Format 25 also changes older tests: 24 becomes 25, and the first refused format is 26.

**Measure.** In the repository and in a generated project with all modules: first-load JavaScript gzip of the dashboard, users and sign-in pages, and the number of files in `.next/static`. The audit's trial gave 373 → 321 KB on the dashboard, 433 → 381 KB on users, sign-in unchanged at 280 KB, and 1,728 → 40 files. Accept at least 45 KB less on the dashboard, no growth on sign-in, fewer than 200 files. If sign-in grows, something outside the sidebar imports the map.

**Screenshots.** Sidebar open, collapsed and mobile, light and dark.

**Versions.** core and gato-cli minor, create-gato-app patch. The npm packages must be approved and published before a developer can update to this release: format 25 needs the new CLI.

**Release note.**

> The sidebar loads only the icons it uses: about 50 KB less JavaScript on every page. `gato generate` now checks the `icon` of each nav item. Write it as a plain string in `module.ts`. If you ejected `app-sidebar.tsx`, replace `DynamicIcon` with `navIcons[entry.icon] ?? Box` from `@/nav-icons.generated` and `lucide-react` to get the smaller size.

## N1b. Static icons in projects that differ from ours

**Branch** `perf/static-nav-icons` · Depends on: N1 · Status: done · Spec D10 to D13

**Why.** The review of N1 found cases that do not happen in this repository but will happen in projects.

### Behaviors

1. `lucide-react` 1.9 or newer has its icon list in `dist/esm/dynamicIconImports.mjs` -> the names are read from it, and `icon: "recipt"` stops `gato generate` as with `.js`.
2. `lucide-react` is installed but neither file has names -> `generate` continues with the note `lucide-react is installed, but its icon list was not found, so icon names were not checked.` The note about `npm install` stays only for a missing package.
3. A project module has an unknown icon -> `gato add`, `gato remove` and `gato locales` stop before the first write: no file and no state is changed, and the message names the module and the icon.
4. A GatoJS module (listed under `modules` in `.gato/state.json`) uses an icon that the installed `lucide-react` does not have -> not an error in any command. `generate` writes the import and adds the note `Module "<key>" uses the icon "<name>", which the installed lucide-react does not have. Run npm install.`
5. `generate` fails at the end of `gato update` -> the message lists `npm install` first and `npm run gato -- generate` second.
6. These forms stop with the "write nav as a list" message and no longer pass in silence: `defineModule(m)` with a variable, `defineModule(build())`, `get nav() {…}`, `["nav"]: […]`, `{ ...base }` without a literal `nav` after the spread, `nav: […], ...base`, and `{ icon: "users", ...base }` inside a nav item. A literal `nav` or `icon` after the spread is fine. A literal module object without `nav` and without a spread is fine and has no icons.
7. `defineModule<X>({ nav: […] })` reads the right object, also when an earlier object in the file has a `nav` key.
8. `{ order: 60 / 2, icon: "users", x: 4 / 2 }` on one line -> `users`.
9. The two architecture tests that ship to projects say what to do: write `nav` as a literal list; import the map in one place, or adapt the test when the project has its own sidebar.

### Mutations to kill

- Only one of the two file names is tried -> 1.
- The check runs after the first write in one of the three commands -> 3.
- The rule for GatoJS modules is also used for project modules, or the other way round -> 3, 4.
- A spread after the literal is ignored -> 6.

## N1c. Icons in ejected modules

**Branch** `perf/static-nav-icons` · Depends on: N1b · Status: done · Spec D10 to D13

**Why.** The review of N1b: the soft rule for GatoJS modules (behavior 4) also covers a `module.ts` that the project ejected and edits itself, so a typo there writes an import that does not exist.

**Files.** `packages/gato-cli/src/generate/nav-icons.ts` (`checkNavIcons`, `readNavIcons`), `packages/gato-cli/src/commands/eject.ts` (`undoEject`).

### Behaviors

1. `billing` is under `modules`, `state.ejected` has `src/features/billing/module.ts`, the icon is `recipt`, the library is installed -> `generate` stops with `src/features/billing/module.ts: unknown icon "recipt" in module billing. Did you mean "receipt"? All names: https://lucide.dev/icons`. `add`, `remove` and `locales` stop too, before the first write.
2. The same module with another file ejected, not `module.ts` -> behavior 4 of N1b: a note, no error.
3. The module definition is not an object literal: `const m: ModuleDef = { nav: [{ icon: "users" }] }; export default m;` and `defineModule(m)` with a variable -> stops with a message that contains `export default defineModule({ nav: [...] })`. The message "write nav as a list" stays for a `nav` that is not a literal list and for a spread.
4. `export { default as Card } from "./card"; export default { nav: [{ icon: "users" }] };` -> `users`.
5. `gato eject --undo src/features/billing/module.ts`, where the ejected file had the icon `receipt` and the original has `users` -> `src/nav-icons.generated.ts` has `users` and not `receipt`. When `generate` fails, the file and the state are as before the command.

### Mutations to kill

- The check of `state.ejected` is dropped, or it accepts any ejected file of the module -> 1, 2.
- The first `default` in the file wins -> 4.
- `eject --undo` runs `generate` only for the region files -> 5.

### Decisions from the tests

- `gato eject --undo` of a `module.ts` runs the full `generate`, so it also refreshes the generated regions; undoing a file that is neither a `module.ts` nor a region file still does not run it.
- `defineModule(build())` is not an object literal either and gets the message of behavior 3.
- `export { m as default }` with a variable gets the message of behavior 3 too.
- `gato remove --force demo` succeeds when only the ejected `module.ts` of `demo` has an unknown icon, because the module goes away (without `--force` the command stops earlier, on the changed file).

## S1. One session read per render

**Branch** `perf/one-session-read` · Depends on: M1 · Status: done · Spec D9

**Why.** Three readers ask for the same session. One goes to the database, the others use a cookie that can be 5 minutes old, or go to the database again when it has expired.

**Files**

- `src/shared/lib/auth/helpers.ts:11-14`: `readSession()` returns `readAuthoritativeSession()` from `request-auth.ts`.
- `src/features/organizations/services/queries/switchable-organizations-query.ts:14-15`: the same.
- `scripts/gato/__tests__/session-reads-are-shared.test.ts` (new): the list of files that may call `auth.api.getSession` directly: `src/shared/lib/auth/request-auth.ts`, `src/features/uploads/services/api-org-context.ts`, `src/app/[locale]/accept-invitation/[id]/page.tsx`, `src/features/organizations/services/commands/accept-invitation-command.ts`, `src/features/auth/services/commands/change-password-command.ts`.
- `docs/adrs/109-…md`: add an amendment, because it says the `getCurrentUser()` read is unchanged. Update `docs/lessons/a-ban-deletes-sessions-but-the-cookie-cache-keeps-get-session-answering.md`.

### Behaviors

1. One render calls `getOrgContext()`, `getCurrentUserWithImpersonation()` and `getSwitchableOrganizationsQuery()` → `auth.api.getSession` is called once, with `disableCookieCache: true`.
2. The session row is deleted, the cookie cache is still valid → `getCurrentUser()` returns `null`, `requireUser()` redirects to `/sign-in`, the switcher returns `[]`.
3. The user's name changed in the database from `Ann` to `Anna`, old cookie → the shell shows `Anna`.
4. Impersonation ended in the database, old cookie → `impersonatedBy` is `null`.
5. A server action starts impersonation and the page renders in the same response → the banner shows the new user (integration test through the existing command).
6. Two requests at the same time for two users → each gets its own user.
7. A new file with a direct `auth.api.getSession` call → the architecture test fails and names the file.

### Mutations to kill

- `disableCookieCache: false` or missing.
- Sharing the read between requests.
- Returning organizations when there is no session.

### Test choices

- Tests: `shared-session-read.test.ts` (unit) and `one-session-read.integration.test.ts` (behaviors 1 to 6, real better-auth and Postgres) in `src/shared/lib/auth/__tests__/`, and `session-reads-are-shared.test.ts` (behavior 7).
- The list of direct readers matches the code of 2026-12-23: only `helpers.ts` and `switchable-organizations-query.ts` are outside it, and S1 changes both. The test also fails when a file on the list no longer reads directly. The two-factor branches add no direct reader.
- The architecture test looks at `src`, `packages` and `scripts` without tests and `src/test/`. It also finds a renamed `auth`, a destructured `getSession` and a reference that is passed on. `authClient.getSession()` and `getSessionFromCtx()` are allowed.
- Behavior 4 has two cases: the session row is deleted (no user at all), and the row stays with `impersonatedBy` empty (the user stays, the banner goes).
- Behavior 3 has one more case: a superadmin who loses the role stops seeing every organization in the switcher, with the old cookie.
- Behavior 5 is tested in one shared scope: read, start the impersonation, take the new cookies, read again. The test puts the new cookies in the request headers itself. Next 16.5 does not: after an action `cookies()` has the new values, but `headers()` keeps the old `Cookie`, and the readers use `headers()`. So a render in the very same response still reads the old session, before and after S1. The user sees the banner because the dialog then calls `router.push("/")` and `router.refresh()`. Changing this is not part of S1.
- Behavior 5 passes before the code too. It guards the shared read against a missing `forgetRequestAuth()`.
- No older test had to change its mocks. The switcher test "brak sesji" now requires `[]`; before, it also passed when the query threw an error.

**Gates.** `npm run verify`, integration tests, `gato-security-review` (session code).

**Measure.** Fresh and expired counts must now be equal on every page except the account page. There `auth.api.listUserAccounts` (sign-in methods section) makes better-auth read the session itself, which costs 2 statements more with an expired cookie. Measured on 2026-12-23: 7 fresh, 9 expired; the other eight pages are equal. We accept this. **Versions.** core patch. **Release note.** "The session is read from the database once per page. The name, role and impersonation banner no longer come from a 5 minute old cookie."

## S2. Shell queries side by side

**Branch** `perf/parallel-shell` · Depends on: S1 · Status: done · Spec D9

**Files**

- `src/shared/lib/auth/org-context.ts:118-184`: the member and the timezone (`findOrganizationTimezone`) start together. The timezone is used only after the member is found, or after the superadmin check.
- `src/app/[locale]/(app)/layout.tsx:38-57`: context, user and switcher start together.
- `switchable-organizations-query.ts`: a normal user gets one query, `organization.findMany` with `members: { some: { userId } }`, ordered by name and then id, still inside `withoutTenantScope`.

**Take care.**

- If the context redirects to `/no-organization`, that redirect wins, whatever the other two reads return, and there is no unhandled rejection.
- The tenant guard's request organization is set inside `getOrgContext()`. The switcher now may start before it, so it must not depend on it.
- `mutation-gate.json` has an `allowed` entry for the switcher's `select` (`:139`). It may become stale; a human removes it.

### Behaviors

1. Member of `Acme` → context as today, timezone from `Acme`.
2. Not a member, `activeOrganizationId` points to `Beta` → `NoOrganizationError`; the timezone of `Beta` is not returned or logged.
3. Superadmin without membership → `orgRole: "owner"`, `serviceMode: true`, timezone of the entered organization.
4. Active organization was deleted → `NoOrganizationError`, for a superadmin too.
5. No session → redirect to `/sign-in`, and no member or organization query runs.
6. User without an organization opens `/dashboard` → redirect to `/no-organization`.
7. The switcher query fails → the page shows the error page, as today.
8. User in `Beta` and `Acme`, not in `Gamma` → `[{ name: "Acme", isMember: true }, { name: "Beta", isMember: true }]` with their ids.
9. Two organizations named `Acme` with ids `a1` and `a2` → `a1` first, every time.
10. The three shell reads overlap: with the user read blocked, the switcher has already started.

### Mutations to kill

- Returning the timezone or context without a member when the user is not a superadmin.
- Removing `members: { some: { userId } }`.
- `await` one read before starting the next.

### Test choices

- New tests: `org-context-side-by-side.test.ts` and `shell-queries.integration.test.ts` in `src/shared/lib/auth/__tests__/`, `layout-side-by-side.test.tsx` next to the layout tests. Behavior 9 is also in `switchable-organizations-query.test.ts`.
- The member query selects only `role`; the timezone comes from `findOrganizationTimezone`. Keeping the nested organization in the member query would cost one statement more, and the dashboard would have 6, not 5.
- Behavior 4 includes a deletion between the two reads: the member row was read, the organization is gone → `NoOrganizationError`.
- Behavior 9 holds for a superadmin too, so both switcher queries order by name and then id.
- Overlap goes both ways: with any one of the three shell reads blocked, all three have started. The same holds for the member and the timezone. The Prisma mock starts a query only when it is awaited, as the real client does.
- The `/no-organization` redirect is tested with the other reads returning data, returning nothing and failing, each before and after the context is refused.
- For a member, a failed timezone read rejects the context, as today. For a user who is not a member, the plan does not say which error wins when the timezone read fails, so no test fixes it.
- Behavior 7 is tested as an error that leaves the layout, not as a rendered error page. Behavior 6 is tested at the layout, not in a browser.
- Older tests no longer require "no organization query for a non-member": the timezone now starts before the membership is known. They check that it is not returned, logged or recorded.

**Gates.** As S1, plus the tenant guard tests.

**Measure.** Expected statements, fresh and expired: dashboard 5, account 6 (8 with an expired cookie, see S1), organization settings 6, API keys 8 (one more than in the 0.129.1 audit: #633 added the sum of `api_call_logs`), audit log 9, webhook detail 8, admin jobs 8. Then 20 dashboard requests at once with a pool of 10: no errors, and p95 not worse than before. If a count is higher, find the query before merging; do not change the expected number in silence.

**Versions.** core patch.

## T1. Remove the query string from traces

**Branch** `fix/traces-without-query` · Depends on: none · Status: todo · Spec D8

**Why.** Next.js writes the full URL into `http.target`. With an OTLP endpoint set, `/reset-password?token=…` goes to the trace store. We found this by reading; the first test must prove it.

**Files**

- `src/shared/lib/redaction/url-query-span-processor.ts` (new): in `onStart`, cut the attributes `http.target`, `http.url`, `url.full` at the first `?`, and remove `url.query`.
- `src/instrumentation.ts:79-114`: put it first in `spanProcessors`.
- `src/__tests__/instrumentation-span-query.test.ts` (new).

### Behaviors

1. `http.target` = `/reset-password?token=abc` → `/reset-password`.
2. `http.url` = `https://app.test/users?search=jan%40acme.test` → `https://app.test/users`.
3. `url.query` = `token=abc` → removed.
4. `/users` → unchanged. No URL attribute → nothing happens.
5. A span through the real tracer provider with a memory exporter → the exported text does not contain `abc`.
6. No endpoint and no dev console → no provider is installed, as today.

### Mutations to kill

- Leaving out one of the four attributes.
- Putting the processor after the exporter.

If an attribute is written after `onStart`, the processor cannot change it at the end. Check which attributes Next.js sets at the start; if one comes later, wrap the exporter instead. Test 5 must use a real Next.js request at least once by hand; put the result in the PR.

**Gates.** `gato-security-review`. **Versions.** core patch. **Release note.** Tell teams that export traces that old traces may contain reset and sign-in tokens. They live for a short time, but the traces can also hold personal data.

## L1. Shared list pieces

**Branch** `feat/lists-shared-pieces` · Depends on: none · Status: todo · Spec D1, D3

**Files (new, core)**

- `src/shared/lib/list/list-params.ts`: `readListParams(input: unknown, options: { sortColumns, defaultSort }): { page, pageSize, sortBy, sortDir, search }`, and the small helpers that `filter-values.ts` has today (`toRecord`, `valueOrUndefined`, `textSchema`, `withoutUndefined`, page reading with a default size).
- `src/shared/lib/list/load-page.ts`: `loadPage<T>({ page, pageSize, groups }): Promise<PaginatedResult<T>>`, where a group is `{ count(): Promise<number>; find(window: { skip: number; take: number }): Promise<T[]> }`.
- `src/shared/lib/list/search-text.ts`: `containsText(search: string)` gives `{ contains, mode: "insensitive" }` with escaped wildcards.
- `src/shared/hooks/use-list-url-params.ts`: from `use-audit-log-url-params.ts`, with the path as an argument.
- `src/shared/components/list/search-field.tsx`, `list-pagination.tsx`.

**Files (changed, audit log).** `contracts/filter-values.ts`, `components/use-audit-log-url-params.ts` and `components/audit-log-pagination.tsx` keep their names and exports and call the shared code. The default page size stays 25.

**How `loadPage` works.** With one group, count and read start together. If the page is after the end, it reads the last page. With two groups, it counts both first and then reads only the needed part of each.

### Behaviors: parameters (defaults `createdAt` `desc`, size 50)

1. `{}` → `{ page: 1, pageSize: 50, sortBy: "createdAt", sortDir: "desc", search: undefined }`.
2. `page`: `"3"` → 3; `"0"`, `"-1"`, `"1.5"`, `"abc"`, `"1000001"`, `["2", "3"]` → 1.
3. `pageSize`: `"25"` → 25; `"100"` → 100; `"51"`, `"5000"` → 50.
4. `sortBy=banReason` or `sortBy=__proto__` → `createdAt` `desc`.
5. `sortBy=name` without `sortDir` → `name` `asc`. `sortDir=sideways` → the default direction for that column.
6. `search`: `"  jan "` → `jan`; `"   "` → no search; 200 characters → kept; 201 → no search; an array → no search.
7. `null`, `"text"` or `42` as input → the same as `{}`.

### Behaviors: pages

8. One group of 120 rows, page 3, size 50 → `skip: 100, take: 50`, 20 rows, `totalPages: 3`.
9. The same, page 9 → the rows of page 3 and `currentPage: 3`.
10. 0 rows → `items: []`, `totalItems: 0`, `totalPages: 0`, `currentPage: 1`.
11. Groups of 60 and 5, size 50, page 1 → first group `skip: 0, take: 50`; the second group is not read.
12. The same, page 2 → first group `skip: 50, take: 10`; second `skip: 0, take: 5`; 15 rows, first group first.
13. Groups of 100 and 5, page 3 → first group is not read; second `skip: 0, take: 5`.

### Behaviors: search text and UI

14. Real database, names `jan_k` and `janxk`, search `jan_k` → only `jan_k`. Search `%` → only names that contain `%`. Search `\` → no error. If Prisma already escapes, this test shows it and the helper stays without escaping.
15. Names `Łukasz` and `lukasz`, search `łuk` → `Łukasz`.
16. Search field: typing does not change the URL; Enter does, once, also when the field then loses focus; `page` is removed.
17. Another page size → `pageSize` set, `page` removed. Next page → other parameters kept.
18. Audit log: all its tests pass unchanged.

### Mutations to kill

- Page size or sort field taken from the input without the list.
- Wrong `skip` of the second group.
- No escaping of `_`.
- Keeping `page` when the search changes.

## L2. Users query

**Branch** `feat/lists-users-query` · Depends on: L1 · Status: todo · Spec D2, D6

**Files**

- `src/features/users/contracts/user-list.schemas.ts` (new): sort columns, `readUserListFilters(input: unknown)`.
- `src/features/users/services/queries/user-list-where.ts` (new): search and status conditions.
- `src/features/users/services/queries/user-account-queries.ts`: add `listUserAccountsQuery(input: unknown): Promise<PaginatedResult<UserAccountListItem>>`. The old function stays until L3, so this PR compiles.

**Conditions.**

- Suspended: `banned: true` and (`banExpires: null` or `banExpires >= now`).
- Active: `banned: false`, or `banned: null`, or `banExpires < now`. Do not write it as `NOT` of the first: `NULL` rows would be lost.
- Use one `now` for both groups and for `isSuspended()`.
- Organization role: group one is users with `members: { none: { organizationId } }`; group two is `member.findMany` with `organizationId`, ordered by `role`. The tenant guard already allows this `none` (`request-relation-reach.test.ts:436`).
- Equal rows: `createdAt desc`, then `id asc`.

### Behaviors

1. 120 users, no input → 50 newest, `totalItems: 120`, `totalPages: 3`.
2. Search `NOWAK`; `Jan Nowak`, `nowak@acme.test`, `Ann Kowal` → the first two.
3. `status=suspended`; Ann suspended without end, Bob until tomorrow, Cid until yesterday, Dan `banned: null` → Ann and Bob.
4. `sortBy=status`, `asc`, the same people → Cid and Dan before Ann and Bob, newest first inside each group. `desc` → Ann and Bob first.
5. 60 active and 5 suspended, `sortBy=status`, page 2 → 10 active, then 5 suspended.
6. `sortBy=organizationRole`, `asc`; Ann not a member, Bob `admin`, Cid `owner` → Ann, Bob, Cid. `desc` → Cid, Bob, Ann.
7. Three users with the same name → each appears once across pages of 25 rows. Check with 60 such users.
8. Cid's ban ended yesterday → `suspended: false`, `banReason: null`, `banExpires: null`.
9. Organization role user, no admin → `notFound()`, no user query runs. Admin without an active organization → the same as today.
10. Search together with `status=suspended` → both must match.
11. The log during a failing query does not contain the search text.

### Tenant isolation (integration)

12. Ann is `owner` in `Beta` and not in `Acme`; the admin's active organization is `Acme` → Ann's `organizationRole` is `null`, also with `sortBy=organizationRole`.
13. The same user in both organizations → one row, with the role from `Acme`.

### Mutations to kill

- Removing the admin check, or `organizationId` from a `none`, a membership select or `member.findMany`.
- `banExpires > now` instead of `>=`; losing `banned: null`.
- `OR` between search and status.
- Removing the `id` order.

## L3. Users page and table

**Branch** `feat/lists-users-table` · Depends on: L2 · Status: todo · Spec D5, D7

**Files**

- `src/app/[locale]/(app)/users/page.tsx`: reads `searchParams`, calls `listUserAccountsQuery`.
- `src/features/users/components/users-manager.tsx`: props `result` and `filters` instead of `users`; search field, status filter in the URL, server sorting, pages, `getRowId={(user) => user.id}`, storage key `users` for the column menu.
- `src/features/users/components/user-account-columns.tsx`: explicit `sortDescFirst` per column: `true` for `createdAt`, `false` for the others.
- `user-account-queries.ts`: remove `getUserAccountsQuery`. Its tests move to the new function.
- Messages in `src/features/users/i18n/{pl,en}.json`.

Row actions already call `router.refresh()`, so the URL stays.

### Behaviors

1. `/users?search=jan&page=2` → the query gets both values, and the field shows `jan`.
2. Filter "Suspended" on page 3 → `/users?status=suspended`, no `page`.
3. Header "Created" by default → arrow down. First click on "Name" → `sortBy=name&sortDir=asc`; second → `desc`; third → default.
4. No rows, no search, no filter → "No users.". No rows with a search → "No results".
5. 5,000 users → "1–50 of 5000" in the format of the current locale, 50 rows in the HTML.
6. The role dialog is open for Ann in row 1, and the page changes so that row 1 is Bob → no dialog for Bob, and nothing pending on Bob's row.
7. Suspend on `/users?page=2&search=jan` → the URL does not change after success.
8. A contributed column and a row action from a module → shown for the 50 rows with `{ row, organizationId }`. The contributed header has no sort button.
9. The impersonation dialog, the blocked hint while impersonating and the invite dialog → as today (existing tests).
10. Column hidden, then the next page → still hidden.
11. An organization admin who is not a global admin → the members list. The users query does not run.

### Mutations to kill

- Removing `getRowId`.
- "No users." shown for an empty search.
- Page kept after a filter change.

**Screenshots** in the PR (`gato-ui-screenshots`, `/en`): list, search without results, suspended filter; light and dark, desktop and mobile.

## L4. Members query

**Branch** `feat/lists-members-query` · Depends on: L1 · Status: todo · Spec D4, D6

**Files**

- `src/features/organizations/contracts/member-list.schemas.ts` (new): `readMemberListFilters(input: unknown)`.
- `src/features/organizations/services/queries/member-list-where.ts` (new): conditions that always start with `organizationId`. MCP can reuse them.
- `src/features/organizations/services/queries/organization-queries.ts`: add `listOrganizationMembersQuery(input: unknown)`. It returns today's `OrganizationMembersData`, with `members` as a `PaginatedResult` and `joinedAt` on each member.

The organization name, the pending invitations and the page of members are read at the same time.

### Behaviors

1. 120 members → the 50 oldest, `totalItems: 120`.
2. Search `acme.test`, `status=suspended`, and sort by `name`, `email`, `role`, `status`, `joinedAt` → the same rules as L2.
3. `sortBy=createdAt` → not on the list, so `joinedAt` `asc`.
4. A search without results → no members, but all pending invitations.
5. 3 pending, 1 accepted and 1 cancelled invitation → 3, newest first.
6. Own row → `assignableRoles: []`. Other rows → the same literals as in `organization-members-assignable-roles.test.ts`.
7. A suspended member → `suspended: true`; the result has no ban reason or end date.
8. Service mode → the members of the entered organization.

### Tenant isolation (integration)

9. `Acme` has 3 members, `Beta` has 60, some with the same names. Context `Acme` → `totalItems: 3` for no search, for a search that matches people in `Beta`, for every sort and for `status=suspended` (the matching number), and never a `Beta` row.
10. A person in both → only the `Acme` role and join date.
11. A pending invitation in `Beta` → never returned.

### Mutations to kill

- Removing `organizationId` from the count, from either group, or from invitations.
- Search joined with `OR` to the organization condition.
- Returning assignable roles for the own row.

Two `allowed` entries for this file (`mutation-gate.json:48,55`) may become stale; a human updates them.

## L5. Members page and table

**Branch** `feat/lists-members-table` · Depends on: L3, L4 · Status: done · Spec D4

**Files**

- `src/features/organizations/components/organization-members.tsx`: keeps the invite form and the invitations.
- `src/features/organizations/components/organization-members-table.tsx` and `organization-member-columns.tsx` (new).
- `src/app/[locale]/(app)/users/page.tsx:52-62`.
- Remove `getOrganizationMembersQuery`; move its tests, with `src/test/**` helpers if they use it.
- Messages in `src/features/organizations/i18n/{pl,en}.json`.

### Behaviors

1. The signed-in user's own row, name `Ann` → avatar `A`, name, "(You)", email; no role select and no Remove.
2. Owner row → no Remove. Another member, seen by an owner → role select with the same options as today, and Remove with a confirmation.
3. A plain member who may open the page → no selects, no Remove, no invite form, no invitations.
4. Suspended member → badge with the hint "This account is suspended by an administrator".
5. Remove the last person on page 3 → page 2 is shown, not an empty page.
6. Change a role on `/users?page=2` → the list refreshes and the URL stays.
7. Pending invitations → all shown on every page and with every search; Cancel works.
8. Search without results → "No results"; the invite form stays.
9. Header "Joined" by default → arrow up; a click gives `desc`, the next click the default.
10. The role dialog state does not move to another person when the page changes.

### Mutations to kill

- Showing Remove for the owner or for oneself.
- Hiding invitations when the search is empty.
- Removing `getRowId`.

**Screenshots:** members with invitations, search without results, as a plain member; light and dark, desktop and mobile.

## L6. E2E, repository measurement, screenshots

**Branch** `test/lists-e2e` · Depends on: L5, S2, M1 · Status: done

**Files:** `e2e/user-lists.spec.ts` (new), changes in `e2e/user-suspension.spec.ts` and `e2e/multi-org.spec.ts` where they look for rows.

### Behaviors

1. Admin searches for the 60th user → one row. Reload → the same row. Back → the full list.
2. Suspend that person from the filtered list → badge "Suspended", the same URL.
3. Multi-organization server: an owner of `Acme` opens `/users?search=<name from Beta>` → "No results".
4. An organization admin adds `sortBy=organizationRole` or `page=99999` → the page works and shows only own members.

**Measure** with M1's script, 5,000 users, and put the table in the PR:

| Page                            | Before (audit)       | Accept                                       |
| ------------------------------- | -------------------- | -------------------------------------------- |
| Users HTML                      | 28,475 KB            | under 450 KB                                 |
| Users time to first byte p50    | 2,152 ms             | under 150 ms                                 |
| Users queries, fresh or expired | 8 / 12               | 8                                            |
| Members HTML                    | 17,022 KB            | under 350 KB                                 |
| Members time to first byte p50  | 948 ms               | under 100 ms                                 |
| 10 users pages at once          | 10 connections reset | no error; `/api/healthcheck` answers in time |

Also measure a search, a sort by status, and the last page. Limits for time assume a quiet computer.

## L7. Generated project and update path

**Branch** `test/lists-generated-project` · Depends on: L6 · Status: done

**Why.** GatoJS lives in projects too. This task proves the change there.

**Files**

- `scripts/gato/ci/scaffold-fixture/` or a new fixture next to it: a project module with one `users.table.columns` and one `users.table.row-actions` contribution. No fixture has a column today. Wire it into `assemble-fixtures.sh`.
- `scripts/gato/__tests__/server-side-lists-release.test.ts` (new): the shipped file lists contain the new files.

### Behaviors

1. New project with core only, and one with all modules: `npm run verify` and the integration tests pass. Without `audit-logs` nothing imports from it.
2. The fixture column shows in a page of the users table and has no sort button.
3. Project from the previous release, updated: `doctor --files` is clean, the type check passes, no migration is needed.
4. The same project with an ejected `users-manager.tsx` with a small local change → the update either reports a conflict, or the type check fails. After the steps from the release note, the type check passes. It never shows 50 users with no page buttons.
5. The same project with its own select on `getOrganizationMembersQuery()` → the type check fails and names the function. After the release note's replacement, it passes.
6. A saved link `/users` without parameters → works as before.

**Measure** M1's table in the generated project with all modules: lists, query counts and first-load JavaScript. Compare it with the repository. A difference over 10% in bytes, or any difference in query counts, needs an explanation in the PR.

## L8. Versions, ADR, skills, release note, PR to `main`

**Branch** `feat/server-side-lists` · Depends on: L7, T1 · Status: done

- `docs/adrs/`: a new ADR with the next free number (111 is the highest now; two-factor and MCP also want one): lists are paged on the server, the shared pieces, two groups instead of raw SQL, contributed columns are display only.
- `.agents/skills/gato-new-module/SKILL.md`: "A list page" with the shared pieces. `.agents/skills/gato-extend/SKILL.md`: a contributed column shows data for the current page and cannot be sorted. Do not add a row to `AGENTS.md`: it has 30 bytes left in its budget.
- Versions, see below. `npm run gato -- state sync`, `generate`.
- `gato-security-review` of the whole branch; `npm run verify`, integration tests, E2E, mutation gate.
- PR title `feat(users): page, search and sort users and members on the server`. A human merges it.

**Release note** (in the PR description):

> The users and members lists now load one page at a time, with search, sorting and filters in the database. Members are shown in a table.
>
> `BREAKING CHANGE:` `getUserAccountsQuery()` and `getOrganizationMembersQuery()` are removed. For a page, use `listUserAccountsQuery(searchParams)` or `listOrganizationMembersQuery(searchParams)`; the rows are in `items` for users and in `members.items` for members. For a select, write a small query with `getOrgContext()`, `where: { organizationId }` and `take`. If you ejected `users-manager.tsx`, `organization-members.tsx` or the users page, take the new version and add your change again. Contributed columns and row actions work as before.

The footer makes a minor release, not 1.0 (`gato/release/release.config.mjs:11`).

## L9. Documentation pages

**Repository** gatojs-docs · Depends on: N1, S2, T1, L8 · Status: todo

| Page                                                                                              | Change                                                                                         |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `concepts/architecture.mdx`                                                                       | Shell reads; `icon` must be a string and is checked by `gato generate`; the new generated file |
| `concepts/organizations.mdx`, `concepts/roles-and-permissions.mdx`, `concepts/auth-and-roles.mdx` | The text about the 5 minute cookie cache                                                       |
| `concepts/core-features.mdx`                                                                      | New queries, search, filter and pages in both lists                                            |
| `guides/code-patterns.mdx`                                                                        | A recipe for a list page                                                                       |
| `guides/ui-slots.mdx`, `guides/extending-users-and-accounts.mdx`                                  | Contributed columns: current page only, no sorting                                             |
| `guides/build-a-feature.mdx`, `cli/new.mdx`                                                       | Icon names are checked; what to do with an error                                               |
| `configuration/logging-and-observability.mdx`                                                     | Traces have no query strings; proxy logs may                                                   |
| `release-notes.mdx`                                                                               | Three notes                                                                                    |

Checks: `mint validate`, `mint broken-links`. N1's page changes can go in earlier, with its release.

## Messages

| Key                                  | pl                                  | en                      |
| ------------------------------------ | ----------------------------------- | ----------------------- |
| `users.search-label`                 | Szukaj po nazwie lub adresie e-mail | Search by name or email |
| `organizations.member-search-label`  | Szukaj po nazwie lub adresie e-mail | Search by name or email |
| `organizations.member-col-name`      | Nazwa                               | Name                    |
| `organizations.member-col-email`     | E-mail                              | Email                   |
| `organizations.member-col-role`      | Rola                                | Role                    |
| `organizations.member-col-status`    | Status                              | Status                  |
| `organizations.member-col-joined`    | Dołączył(a)                         | Joined                  |
| `organizations.member-status-active` | Aktywny                             | Active                  |
| `organizations.member-filter-all`    | Wszyscy                             | All                     |

Existing keys used: `common.search-placeholder`, `common.no-results`, `common.table.*`, `users.no-users`, `users.filter-status-*`, `organizations.member-suspended`. A project with other locales gets English copies from `gato update`. CLI messages are English only, as today.

## Versions

Numbers are relative to the base. If `main` has moved, take the next one.

| Task   | core       | audit-logs                                    | gato-cli       | create-gato-app | `gatoFormat` | Commit type |
| ------ | ---------- | --------------------------------------------- | -------------- | --------------- | ------------ | ----------- |
| M1     | none       | none                                          | none           | none            | 24           | `chore`     |
| N1     | minor      | none                                          | minor (0.41.0) | patch (0.6.15)  | 25           | `feat`      |
| S1, S2 | patch each | none                                          | none           | none            | no change    | `perf`      |
| T1     | patch      | none                                          | none           | none            | no change    | `fix`       |
| L8     | minor      | minor (0.11.0), `requiresCore` = the new core | none           | none            | no change    | `feat`      |

No migration and no new environment variable in any task.

## How to check it yourself

1. `npm run dev:local`, then seed with M1's script on a `_perf` database.
2. Open `/users`, search, sort by status, go to the last page, reload.
3. Open the dev console, database tab, on the dashboard: one session query.
4. Write `icon: "recipt"` in a project module and run `npm run gato -- generate`: the error names the module and suggests `receipt`.

## Not in this plan

Rows 4 to 10 of the audit (see the spec), filters and sorting for project columns, export of lists, the business records list, and the limit of 100 members (accepted as a separate task: 10,000 by default, and a project can change it).
