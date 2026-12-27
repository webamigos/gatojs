# Clearer messages of `gato update`: plan

Source request: the owner, 2026-12-27. Five example apps were updated to 0.149.0. The command said nothing about a breaking change, named files instead of texts to translate, left old English in other languages, and printed the next step where nobody saw it. No spec. Base: `cfa6d3444`. Task mode: strict.

Integration branch: none. All three tasks go into one pull request from `feat/update-notes`. Status: accepted on 2026-12-27.

## Goal

After `gato update` a person can read, on the last screen of output:

1. what breaks in their modules, and what to do about it;
2. which texts wait for a translation;
3. what to run next, and that the full test run takes long.

No new flag, no new command, no network call that is not made today.

## Verified current state

| #   | Finding                                 | Verdict                 | Evidence                                                                                                                                                                                                                                                                                                    |
| --- | --------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Nothing about breaking changes, no link | Confirmed               | The success path prints file lines, hints and one line about tests (`packages/gato-cli/src/commands/update.ts:741-811`). Nothing reads release notes                                                                                                                                                        |
| 2   | Files are listed, keys are not          | Confirmed               | `fillMessages` already returns the keys (`src/locales/messages.ts:36`), and `planFill` keeps only their number (`src/locales/files.ts:161-173`)                                                                                                                                                             |
| 3   | Old English copies stay                 | Confirmed               | A key that exists in the target always keeps its value (`src/locales/messages.ts:16-28`)                                                                                                                                                                                                                    |
| 4   | The next steps are lost                 | Confirmed               | Hints are printed before `npm install`, whose output (also `prisma generate`, from `postinstall`, `package.json:34`) goes straight to the terminal (`src/process/runner.ts`). Only the line about tests comes after it (`update.ts:800-810`). `planReport` prints every file (`src/update/report.ts:40-45`) |
| 5   | Repeated Vite warning                   | Mostly fixed in 0.144.2 | See "The Vite warning"                                                                                                                                                                                                                                                                                      |

Paths without a prefix in this plan are in `packages/gato-cli/`.

**The source of an update.** `gato update` clones the tag of the target and of the installed version (`update.ts:899-925`). A remote clone has `--depth 1` (`src/source/fetch.ts:32`), so there is no commit history to read. A local path (`--source <path>`, `GATO_SOURCE`) and a ready checkout (`--from-source`) also work, without network. So the text must be a file in the target's checkout.

**Which CLI does the work.** The target's. The CLI of the project clones the target and starts the target's `.gato/bin/gato.mjs` (`update.ts:899-920`, `delegateToTarget` at `:824`), and has done so since 0.4.0 (`3b8936a35`). So a person sees the new messages in the **first** update to the release that contains them, from any project with the `.gato/` layout (0.60.0 and later), also with `--dry-run`. There is nothing to improve here.

**Release notes are not usable as they are.** semantic-release takes everything after `BREAKING CHANGE:` from the squash commit, which is the pull request text. The notes of 0.148.0 therefore continue with "How it was verified" and test counts. The notes of 0.119.0 have only the title under "BREAKING CHANGES".

**The title alone does not mark a breaking change.** 0.135.0 came from `feat(users): …` without `!`; only the text had `BREAKING CHANGE:` (`972c464ce`). A check must read both.

**No machine-readable output.** `update` has no `--json` (`src/args.ts:188-210`), and no script in the repository reads its lines: `scripts/gato/ci/update-previous-release.sh` uses the exit code. Exit codes do not change in this plan.

## Decisions

### D1. Where the text of a breaking change lives

| Option                                                                   | For                                                                                                             | Against                                                                                                                                    |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **A. One file `gato/breaking-changes.json` in the source (recommended)** | In every target checkout, also offline. Contains all earlier releases, so an update may skip any number of them | One more line in the release script                                                                                                        |
| B. Release notes from the GitHub API                                     | Nothing to write twice                                                                                          | Needs network and GitHub, fails for a local source, and the texts are not clean (above)                                                    |
| C. A field in `gato/modules/<x>.json`                                    | Next to the module version                                                                                      | The manifest is copied into `.gato/state.json` of every project (`update.ts`, `nextState`), and its schema change needs a new `gatoFormat` |

An entry has four required texts:

```json
{
  "release": "next",
  "module": "storage",
  "change": "`listObjects` and `listPrefixes` take the cursor in an object.",
  "action": "Write `listObjects(scope, namespace, { cursor })` instead of a third plain argument."
}
```

- The author does not know the number of the release, so they write `"next"`. The release script replaces it with the number. Versions of modules were considered instead of releases, but then the message could not name the release whose notes the person should open.
- An entry is shown when the module was installed before the update and `installed < release <= target`. An entry that is still `"next"` in the target (an unreleased checkout) is shown too.
- `gato/**` is in `gatoOnly`, so the file does not reach projects. No `gatoFormat` change: an old CLI never reads the file, because the target's CLI does the work, and the new CLI treats a missing file as an empty list.

### D2. The check that makes it hard to forget

A new workflow `.github/workflows/breaking-change-note.yml` for pull requests to `main`. It fails when the title or the text marks a breaking change and the pull request adds no `"next"` entry.

- A separate workflow, because it must run again after an edit of the title or the text (`types: [opened, edited, synchronize, reopened]`). `gatojs.yml` does not run on `edited`, and adding it there would repeat about 14 minutes of jobs.
- Not in `pr-title.yml`: projects get that file.
- The repository squashes with the title and the text of the pull request (`PR_TITLE`, `PR_BODY` in its settings), so the check reads the same text as semantic-release.
- To block a merge, the job must be a required check of the ruleset "Protect main". Only the owner can set that.

### D3. Older breaking releases

Add 0.114.0, 0.119.0, 0.135.0 and 0.148.0. The other two releases with a "BREAKING CHANGES" section are left out: 0.60.0 (names and layout) is migrated by `gato update` itself, and 0.40.0 (protected files) is reported by `doctor --files` with the command to run. Texts are shortened from the real pull requests:

| Release | Module  | Change                                                                                   | Action                                                                                                                                                                          |
| ------- | ------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0.114.0 | core    | Id columns change from text to uuid.                                                     | There is no migration: an existing database must be reset, which deletes its data.                                                                                              |
| 0.119.0 | core    | Resend is no longer part of core, and `env.RESEND_API_KEY` is no longer in the core env. | If you use RESEND_API_KEY or MAIL_PROVIDER=resend, run `npx gato add mail-resend`.                                                                                              |
| 0.135.0 | core    | `getUserAccountsQuery()` and `getOrganizationMembersQuery()` are removed.                | For a page use `listUserAccountsQuery(searchParams)` or `listOrganizationMembersQuery(searchParams)`. For a select write your own query: these two return one page.             |
| 0.148.0 | storage | `listObjects` and `listPrefixes` take the cursor in an object.                           | Write `listObjects(scope, namespace, { cursor })`. An own `ObjectStorage` takes `options?: { cursor?: string }` in `list` and `listPrefixes`, and returns `size` for each file. |

### D4. Old English copies: report them, never change them

- The old English is the project's own `en.json` before the update. `planFill` runs before any file is written (`update.ts:691`, `writeUpdate` at `:723`), so the file on the disk is the old text and the planned content is the new one. This is the exact text that an earlier fill copied, also when the project changed its English. The checkout of the installed version is not needed.
- A text is reported as old English only when it is a string, equals the old English exactly, and the new English is a different string.
- `gato update` never changes a text that exists. A file with only old English copies is not written.
- Such a text is reported once: in the update that changes the English. In the next update the old and the new English are equal, so nothing marks it any more.
- Known limits, also for the documentation: a translation that is spelled like the old English ("Name", "Status") is reported too, and the person leaves it as it is. A copy that was already old before this update is not reported.

Rejected: refresh the copy with the new English. Projects were promised that `gato update` does not touch a translated text, and a translation such as "Status" cannot be told apart from an untranslated copy.

### D5. Order and length of the output

After a successful update:

1. header and file list, migration lines, notes of `generate` (as today);
2. the output of `npm install`;
3. `Texts to translate:` with the keys (today the heading is `Filled from English:`);
4. `Breaking changes since <installed version>:`;
5. `Release notes: <address>`;
6. `Next steps:` with the lines of today, the new line about translations, and the line about tests last.

- In a real run, more than 10 `updated`, `added` or `removed` files become one line with the number and the command that lists them. `merged`, `conflict` and `needs decision` are always listed in full, because a person must look at them. `--dry-run` always lists everything: there is no git diff to look at yet.
- More than 10 keys of one file become the first 10 and a number. Breaking changes are never shortened.
- When `npm install` or `generate` fails, the breaking changes and the release notes are still printed, before the error.
- With conflicts, the breaking changes and the release notes come before `Resolve the conflicts, …`, which stays the instruction at the end.
- One line can still follow the summary: the hint of `doctorLocalCli` about a missing `gato-cli`, printed by `bin.ts` after the update. It stays there.

Existing lines keep their text, except those that change on purpose: the line about tests, the heading `Filled from English:`, `filled … keys in …`, which gets the keys, and `created …`, which says to translate the whole file.

### D6. The Vite warning

Cause: `package.json` has no `"type": "module"`, so Vite treats `vitest.config.ts`, `scripts/lib/left-out-tests.ts` and `scripts/lib/gato-registries-plugin.ts` as CommonJS files with ESM syntax, and warns that a future Vite may not load them. It prints this once for the root config and once for each of the three Vitest projects, because `extends: true` loads the config again.

`npm test` and `npm run test:integration` have been quiet since 0.144.2 (`scripts/run-tests.ts:148`). `npm run test:all`, which the update recommends, calls `vitest run` directly and still prints it four times.

- **Fix now:** the same assignment in `vitest.config.ts`. Measured with one test file: 4 warnings become 1. The first one is printed before the config can run.
- Not now: `"type": "module"` or `.mts` names (they change how every script and config of a project loads), and a variable in the `test:all` script (it changes a line of `package.json` that projects merge, to remove one warning).

## Versions

One bump, in T3: `gato-cli` 0.47.1 -> 0.48.0, `create-gato-app` 0.6.28 -> 0.6.29 (its pin of `gato-cli`), `core` 0.105.0 -> 0.105.1 (it owns the bundle and `vitest.config.ts`). Then `package-lock.json`, `npm run build --prefix packages/gato-cli`, `npx gato state sync`. If `main` has moved, take the next free numbers: another branch plans `core` 0.106.0 and may merge first. The GatoJS release waits for both packages on npm ([ADR-119](../adrs/119-a-gatojs-release-waits-until-its-packages-are-on-npm.md)).

## Tasks

T1 and T2 touch different files. T3 needs both. Tests are written by `test-writer` before the code of each task.

## T1. Breaking changes: the file, the check, the lines

Depends on: none · Status: todo · Versions: none (T3)

Seams:

- `gato/breaking-changes.json` (new): an array with the four entries of D3, oldest first.
- `src/update/breaking-changes.ts` (new):
  - `type BreakingChange = { release: string; module: string; change: string; action: string }`
  - `readBreakingChanges(sourceDir: string): Promise<BreakingChange[]>`
  - `breakingChangeLines(input: { entries: readonly BreakingChange[]; from: string; to: string; installed: readonly string[] }): string[]`
  - `releaseNotesLines(repo: string): string[]`
  - It uses `compareVersions` and `parseVersion` of `src/update/version.ts`.
- `src/commands/update.ts`: read the file from `targetKitDir` before the first write; `installed` is `Object.keys(state.modules)`, without modules that this update adds. T1 prints the lines after the hints and in `--dry-run`; T3 sets the final order.
- `gato/release/set-gato-version.mjs`: also replaces `"release": "next"` in `gato/breaking-changes.json`. `gato/release/release.config.mjs`: the file joins `assets`.
- `gato/release/breaking-note.mjs` (new, no dependencies, like `npm-ready.mjs`): `isBreaking({ title, body }): boolean`, `noteProblem({ title, body, base, head }): string | null`, and a command that reads `PR_TITLE` and `PR_BODY` from the environment and the base file with `git show <base sha>:gato/breaking-changes.json`.
- `.github/workflows/breaking-change-note.yml` (new, job name `Breaking change note`, `contents: read`, `fetch-depth: 0`); its path joins `gatoOnly` in `gato/gato.json`. The title and the text go in through `env`, never into the shell line.
- `gato/CLAUDE.md`, `gato/README.md`, `.github/PULL_REQUEST_TEMPLATE.md`: one line each about the entry.
- [ADR-121](../adrs/121-breaking-changes-are-entries-in-one-file-that-gato-update-reads-from-the-target.md): from `Proposed` to `Accepted`.

`isBreaking` uses the rules of the `conventionalcommits` preset: the title matches `^\w*(\(.*\))?!: `, or a line of the text matches `^[\s|*]*(BREAKING CHANGE|BREAKING-CHANGE)[:\s]+`, without regard to case. So a line of a pull request text that starts with the words "breaking change" counts, for semantic-release too. The text of this pull request must not have such a line.

### Behaviors

`S` is `{ release: "0.148.0", module: "storage", change: "A changed.", action: "Do B." }`.

1. `breakingChangeLines({ entries: [S], from: "0.147.2", to: "0.149.0", installed: ["core", "storage"] })` -> `["Breaking changes since 0.147.2:", "  0.148.0 storage: A changed.", "    To do: Do B."]`.
2. As 1, `to: "0.148.0"` -> the same three lines.
3. As 1, `from: "0.148.0"` -> `[]`.
4. As 1, `to: "0.147.3"` -> `[]`.
5. As 1, `installed: ["core"]` -> `[]`.
6. Entries of 0.114.0 (core), 0.99.0 (core) and 0.148.0 (storage) in this order, `from: "0.98.0"`, `to: "0.149.0"`, both modules -> the releases in the lines are 0.99.0, 0.114.0, 0.148.0.
7. An entry with `release: "next"`, module installed -> `  unreleased storage: A changed.`, after all numbered entries.
8. `releaseNotesLines("https://github.com/webamigos/gatojs.git")` -> `["Release notes: https://github.com/webamigos/gatojs/releases"]`; for `git@example.com:a/b.git` -> `[]`.
9. `readBreakingChanges` of a source without the file -> `[]`. For an entry without `action`, with an empty `change`, or with `release: "soon"` -> rejects, and the message contains `gato/breaking-changes.json`.
10. `update` with a broken file in the target -> rejects; the project files and `.gato/state.json` are unchanged.
11. `update` 0.1.0 -> 0.2.0 of a project with `uploads`, which now requires the new module `storage`; the target has an entry 0.2.0 for `storage` and one for `uploads` -> only the one for `uploads` is printed.
12. `update --dry-run` with a matching entry -> prints the lines of the entry and `Release notes: …`, and writes nothing.
13. `update` without a matching entry -> no line starts with `Breaking changes`; `Release notes: …` is printed once.
14. The release script with version `0.150.0` and a file with two `"next"` entries and one `"0.148.0"` -> the two are `"0.150.0"`, every other byte is unchanged. The word `"next"` as the value of `change` stays. Without the file -> only `gato/gato.json` changes, no error. With an invalid version -> neither file changes.
15. `release.config.mjs`: `assets` of `@semantic-release/git` equals `["gato/gato.json", ".gato/state.json", "gato/breaking-changes.json"]`.
16. `isBreaking`: `feat(storage)!: x` -> `true`; `feat!: x` -> `true`; `feat(users): x` with the text `Text\n\nBREAKING CHANGE: y` -> `true`; with `* breaking-change: y` -> `true`; with ``the `BREAKING CHANGE:` footer goes here`` -> `false`; `feat: wow!` -> `false`.
17. `noteProblem`, breaking, `base` has one `"next"` entry and `head` has the same one -> `This pull request is a breaking change: add an entry with "release": "next" to gato/breaking-changes.json`.
18. As 17, `head` has one more `"next"` entry -> `null`. Not breaking and no entry -> `null`. No file in `base` and one `"next"` entry in `head` -> `null`. The new entry has the release `0.148.0` -> the text of 17.
19. The command: a problem -> the text on stderr, exit code 1; no problem -> exit code 0; an unknown base commit -> exit code 1, not a pass.
20. The file of the repository: it parses, every `module` has a manifest in `gato/modules/`, every numbered release is not newer than `version` in `gato/gato.json`, and the releases 0.114.0, 0.119.0, 0.135.0 and 0.148.0 are there.
21. The workflow: runs on `opened`, `edited`, `synchronize` and `reopened` for `main`; no `run` contains `github.event.pull_request.title` or `.body`.

### Mutations to kill

- `>` instead of `>=` or the reverse at `from` and at `to` -> 2, 3, 4.
- Text comparison of versions instead of `compareVersions` -> 6.
- The filter by module is removed, or uses the modules after the update -> 5, 11.
- `"next"` is dropped -> 7.
- The file is read from the installed version's checkout, or after the first write -> 10, 11.
- Only the title, or only the text, marks a breaking change -> 16.
- Entries of `base` count as new -> 17.
- `"next"` is replaced everywhere, or only once -> 14.
- The file is missing from `assets` (the number would be lost after the release) -> 15.
- An error of git counts as "no file" -> 19.

`gato/release/` is not covered by Stryker: `test-reviewer` makes these changes by hand there.

## T2. Texts in other languages: name the keys, report old English

Depends on: none · Status: todo · Versions: none (T3)

Seams:

- `src/locales/messages.ts`: `fillMessages(source: unknown, target: unknown, previousSource?: unknown): { messages: Record<string, unknown>; filled: string[]; stale: string[] }`. A stale value stays as it is in `messages`.
- `src/locales/files.ts`: `planFill` always reads the project's source file, also when `overrides` has the new text, and passes the old text on. In `PlannedWrite`, `content` becomes `string | null` (`null`: only report, write nothing), and `report` and `preview` become `string[]`, one line for filled keys and one for old English. `applyLocaleFill` skips `null` and still returns a flat `string[]`.
- `src/locales/project-fill.ts`: `previewReport` returns the flat list; the heading of `filledReport` becomes `Texts to translate:`.
- `src/update/short-list.ts` (new): `shortList(items: readonly string[]): string`.

`gato add` and `gato locales` print the same lines for filled keys, because they use the same plan. They report no old English: the English file of the project does not change there.

### Behaviors

English changes from `{ "title": "Sign in", "hint": "Your account" }` to `{ "title": "Log in", "hint": "Your account", "new": "New" }`.

1. German `{ "title": "Sign in", "hint": "Ihr Konto" }` -> `{ "title": "Sign in", "hint": "Ihr Konto", "new": "New" }`; `filled` is `["new"]`, `stale` is `["title"]`.
2. German `title` is `"Anmelden"`, `"sign in"` or `"Sign in "` -> it stays; `stale` is `[]`.
3. German `hint` is `"Your account"`, whose English did not change -> it stays and is not listed.
4. A nested key `form.title` that is an old copy -> it stays, listed as `form.title`.
5. The old English is a string and the new one is an object, or the reverse -> the German value stays, `stale` is `[]`.
6. `fillMessages(source, target)` without the third argument -> the same messages as today; `stale` is `[]`.
7. The new English drops the key `old`, and German has an old copy of it -> it stays, not listed.
8. `update`, German of 1 -> the lines `  filled 1 key in src/features/auth/i18n/de.json: new` and `  old English in src/features/auth/i18n/de.json: title`, under `Texts to translate:`.
9. `update` where the only finding is an old copy -> `de.json` is the same byte for byte, also when it is not formatted with two spaces; only the `old English` line is printed.
10. The project changed its own English `title` to `"Hello"`, the update leaves that text alone, and German has `"Hello"` -> German stays and is not listed.
11. `update --dry-run` -> `  would fill 1 key in src/features/auth/i18n/de.json: new` and `  old English in src/features/auth/i18n/de.json: title`; no file changes.
12. A new `de.json` -> `  created src/features/demo/i18n/de.json: translate the whole file`; in a dry run `  would create src/features/demo/i18n/de.json`.
13. `shortList(["k1", …, "k10"])` -> `k1, k2, k3, k4, k5, k6, k7, k8, k9, k10`. With `k11` and `k12` -> the same text and ` and 2 more`. Filled keys and old English both use it. In a dry run all 12 keys are printed.
14. Two old copies in one file -> `  old English in src/features/auth/i18n/de.json: title, form.title`.
15. A project with `pl` and `en` only -> no line and no change in any `pl.json`.
16. A project module with its own `en.json` and an old copy in `de.json` -> no change and no line: the update does not change that English file.
17. `update` with a conflict -> no `de.json` changes (as today), and no line.
18. The update after the one of 8, with the same English `title` -> no `old English` line.
19. Property, for any trees: every text of the target is the same before and after.

### Mutations to kill

- The old copy is replaced with the new English -> 1, 9, 19.
- The comparison with the old English is removed, ignores case or trims -> 2.
- The new English is compared instead of the old -> 1.
- An old copy without a changed English text is listed -> 3, 18.
- The old text is read after the write, or from `overrides` -> 8.
- `filled.length === 0` still returns early when there is an old copy -> 9.
- A file with only old copies is written -> 9.
- `10` becomes `9` or `11` -> 13.
- The locales of GatoJS are reported too -> 15.

## T3. The end of the output, the test warning, versions

Depends on: T1, T2 · Status: todo · Versions: see above

Seams:

- `src/update/report.ts`: `planReport` shortens long groups when `dryRun` is `false`; `successHints` and `movedVariableHints` do not change.
- `src/update/summary.ts` (new): `updateSummary(input: { filled: readonly string[]; breaking: readonly string[]; releaseNotes: readonly string[]; steps: readonly string[] }): string[]`.
- `src/commands/update.ts`: the order of D5.
- `vitest.config.ts`: `process.env.VITE_CONFIG_NATIVE_IGNORE_WARNING ??= "true";` before `defineConfig`, with a short `WHY`.
- `README.md` of `gato-cli` and `gato/README.md`: what the end of the output contains.

Texts:

| When                              | Line                                                                                                                        |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| More than 10 files                | `  updated        112 files (git status --short -uall lists them)`                                                          |
| `Texts to translate:` was printed | `Translate the texts listed under "Texts to translate"; leave an "old English" text that is already right in that language` |
| The project has `test:all`        | `Run npm run test:all once: it also runs the tests of GatoJS and can take 20 minutes`                                       |

### Behaviors

1. 10 `updated` files -> 10 lines. 11 `updated` files -> one line `  updated        11 files (git status --short -uall lists them)`. The same for `added` and `removed`, each counted on its own.
2. 11 `merged`, 11 `conflict` and 11 `needs decision` files -> 33 lines.
3. 11 `updated` files with `--dry-run` -> 11 lines.
4. A successful update with one entry, one filled key, a schema change, `test:all`, and a runner that logs `NPM` -> the lines after the file list are, in this order: `NPM`; `Texts to translate:`; `  filled 1 key in src/features/auth/i18n/de.json: new-key`; `Breaking changes since 0.1.0:`; the two lines of the entry; `Release notes: …`; `Next steps:`; `npx prisma migrate dev --name gatojs-0.2.0`; the line about translations; the line about tests.
5. Only an old English copy -> `Texts to translate:` and the line about translations are printed. No step at all -> no `Next steps:`; the last line is `Release notes: …`.
6. `--no-install` and a changed range of `gato-cli` -> the line `Run npm install: …` is the first step.
7. `npm install` fails -> the whole summary is printed, then the error `Updated to GatoJS 0.2.0, but npm install failed. Run: npm install` with the original cause.
8. `generate` fails -> the lines of the entry and `Release notes: …` are printed, no `Next steps:`; the error text is as today, and the runner is not called.
9. A conflict with one entry -> file list, the lines of the entry, `Release notes: …`, `Resolve the conflicts, …`, the undo lines; exit code 1; no line about tests.
10. A migrated old project -> the lines about leftovers and undo come before `npm install`, as today; the summary comes after it.
11. A file that needs a decision and no conflict -> exit code 1 and the full summary.
12. The project is already on the target version -> only `Project is already on GatoJS 0.2.0`.
13. By hand: `npx vitest run scripts/lib/__tests__/gato-registries-plugin.test.ts` prints `Your Vite config uses features` once (4 times before). With `VITE_CONFIG_NATIVE_IGNORE_WARNING=` (empty) it is printed 4 times.
14. By hand: update a project made from 0.147.2 with `storage` and the language `de` to a local source tagged `v0.150.0`, with the bundle of 0.147.2 -> the entry of 0.148.0 is on the last screen.

### Mutations to kill

- `> 10` becomes `>= 10` -> 1.
- `merged`, `conflict` or `needs decision` is shortened -> 2.
- A dry run is shortened -> 3.
- The summary is printed before `npm install` -> 4.
- `Next steps:` without steps -> 5.
- The summary is lost when `npm install` or `generate` fails -> 7, 8.
- The breaking changes are lost after a conflict -> 9.

### Existing tests that change

`Release notes: …` is a new line in every update, so tests that compare the whole output need it: `src/commands/__tests__/update.test.ts`, `update-migration-gaps.test.ts` (`slice(-5)`) and `src/locales/__tests__/update-fill.test.ts`. New texts: `update-test-all-advice.test.ts`, the heading in `update-fill.test.ts`, and the `filled` and `created` lines in `files.test.ts`, `add-fill.test.ts`, `locales-command.test.ts` and `update-fill.test.ts`. `test-writer` changes them before the implementation, in the task that causes the change; the implementer does not touch them.

## Gates

- `npm run verify --prefix packages/gato-cli`, `npm run verify --prefix packages/create-gato-app`, `npm test --prefix gato/release`, `npm run verify`.
- `npm run test:mutation:task --prefix packages/gato-cli -- <changed files>` once after T3; `src/update/` and `src/commands/` are on the critical list. New exceptions are only proposed; a human adds them.
- The skill `gato-code-review`. The jobs `update-from-previous-release` and `cli-package` in CI.
- No `npm run test:integration`: no code that reads data changes.

## After the merge

1. The owner adds `Breaking change note` to the required checks of "Protect main".
2. Tags and approvals of `gato-cli`, then `create-gato-app`.
3. `gatojs-docs`: the page about updates gets the new output and the two limits of D4.

## Not here

- A shorter output of npm or Prisma: other programs print it, and an error could get lost.
- A command that finds English copies older than the installed version: nothing on the disk tells them apart from a translation.
- A `--json` output of `update`: nobody has asked for it.
