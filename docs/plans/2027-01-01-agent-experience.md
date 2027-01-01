# Agents finish a task without a person: plan

Date: 2027-01-01 · Source request: the owner accepted the fixes of the agent experience audit on 2027-01-01, before the plans of the sales modules. Integration branch: none.

In 14 measured runs of an AI agent in a fresh project, the code always worked, but every run with a new API address stopped at a question that only a person can answer. Every run with a new feature lost steps because the tests were written before `gato new feature`. Three runs spent 13 to 19 minutes on mutation tests in light mode.

## Task 1: one pull request with three small fixes

Status: in progress · Depends on: none

### Seams

- `.claude/hooks/protect-gato-files.mjs`: `decisionFor` reads `tool_name` and `tool_input` for `.gato/state.json`.
- `packages/gato-cli/src/scaffold/names.ts`, `packages/gato-cli/src/scaffold/routes.ts`: a folder that holds only tests does not count as an existing feature or route. `isTestPath` from `paths.ts` decides what a test is.
- Skills `gato-task`, `gato-new-module`, `gato-plan`, agents `test-writer` and `test-reviewer`, `AGENTS.md`: the skeleton comes before the tests, and light mode has no mutation tests unless a person asks.

### Behaviors: the hook and `.gato/state.json`

The hook works out the text after the edit: `Write` gives `content`; `Edit` replaces `old_string` with `new_string`, once or everywhere with `replace_all`; `MultiEdit` does this for each of `edits` in order. It compares the JSON before and after without the key `projectModules`.

| Edit                                                                                    | Result                                              |
| --------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `Edit` adds `"src/app/api/v1/notes/**"` to `files` of `projectModules.notes`            | allowed in silence: exit 0, empty stdout and stderr |
| `Write` with the same content and a new entry in `projectModules`                       | allowed in silence                                  |
| `Edit` adds `projectModules` to a state without it                                      | allowed in silence                                  |
| `MultiEdit` with two edits inside `projectModules`                                      | allowed in silence                                  |
| `Edit` with `replace_all: true` that changes only `projectModules`                      | allowed in silence                                  |
| `new_string` with `$&` inside `projectModules`                                          | allowed, and compared as plain text                 |
| A change of a hash in `modules.core.files`, of `ejected`, of `locales`, or of a version | asks with today's message                           |
| A change of `projectModules` **and** of `modules` in one edit                           | asks                                                |
| `replace_all: true` that also changes a value in `modules`                              | asks                                                |
| `old_string` that is not in the file, or is there twice without `replace_all`           | asks                                                |
| The result is not valid JSON, or is not an object                                       | asks                                                |
| The file does not exist                                                                 | asks                                                |
| The current file is not valid JSON                                                      | asks, as today                                      |
| No `old_string`, no `content`, or a value that is not a text                            | asks                                                |
| Only the order of keys or the spaces change                                             | allowed in silence                                  |
| The project in a subfolder, a path through a symlink, a relative path                   | the same results                                    |

### Behaviors: `gato new feature`

| Before                                                                     | Result                                                         |
| -------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `src/features/notes/__tests__/a.test.ts` only                              | written; the test is unchanged                                 |
| `src/features/notes/services/queries/__tests__/b.integration.test.ts` only | written                                                        |
| `src/app/[locale]/(app)/notes/__tests__/page.test.tsx` only                | written, with `page.tsx` next to it                            |
| Both the feature and the route have only tests                             | written                                                        |
| A test and `src/features/notes/notes.md`                                   | `Folder src/features/notes already exists`, nothing is written |
| A test and `page.tsx` in the folder of the route                           | `Route /notes already exists: src/app/[locale]/(app)/notes`    |
| `(app)/notes` with only tests and `(auth)/notes/page.tsx`                  | `Route /notes already exists: src/app/[locale]/(auth)/notes`   |
| A symbolic link in the folder                                              | refused, as an existing folder                                 |
| An empty folder                                                            | written                                                        |
| The run fails while writing                                                | the tests that were there stay                                 |

### Behaviors: the instructions

- `gato-task` says: for a new feature run `npx gato new` first and commit the skeleton, then `test-writer`.
- `gato-task`, `gato-plan`, `test-reviewer` and `AGENTS.md` say: in light mode mutation tests run only when a person asks for them.
- `gato-new-module` says that an agent adds the route to `files` in `projectModules` by itself.

### Mutations to kill

Comparing only `modules`; leaving out `replace_all`; taking the first match when there are two; allowing when the text after the edit is not JSON; treating a folder with one test and one other file as tests only; checking only the first route that matches.

### Versions and gates

`gato-cli` minor, `core` patch. `npm run verify` in parts, mutation tests on the changed files of the CLI, the repeated measurement after the release.
