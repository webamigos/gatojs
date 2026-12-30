# The CLI names the right cause: git hooks and CI steps

Two messages of `gato-cli` send a person the wrong way. One task, one pull request.

- `gato subfolder` and `gato doctor` read only the local `core.hooksPath`. When the path comes from the global git config they advise `npm run prepare`, which then prints that it installs nothing. `gato subfolder` gives the same advice also when the repository has its own path.
- `gato generate` puts a `ciSteps` file of a module into `ci.yml` without reading it. A broken file breaks the workflow, and GitHub says so only after the push. Only a project in a subfolder gets an error, and it names `ci.yml`, not the file with the mistake.

## Decisions

1. `gitHooksState` reads the local path first. When there is none, it reads the effective path (`git config core.hooksPath`), as `scripts/install-git-hooks.mjs` does, and returns `{ kind: "outside", hooksPath }`.
2. `gato subfolder` prints `gitHooksLines(...)`, the same lines as `doctor`.
3. A repository with its own hooks in `.git/hooks` keeps today's advice: `npm run prepare` prints the reason and what to do.
4. `gato generate` parses the content of each `ciSteps` file before it writes anything. It must be a YAML list with at least one step, and each step a map. The error names the file. Unknown keys of a step are not checked: that is the job of GitHub.
5. The check applies to every project, at the root or in a subfolder.

## Behaviors

**Hooks**, project in `frontend`

- local `frontend/.husky/_` → no line
- no local path, no global path → `Git hooks are not installed in the repository: run npm run prepare in frontend/.`
- no local path, global `/home/me/hooks` → `Git hooks of frontend/ do not run: core.hooksPath is set to "/home/me/hooks" outside this repository.` and no advice to run `npm run prepare`
- local `.husky/_` → today's line about the repository's `core.hooksPath`; `gato subfolder` prints it too
- a local path wins over a global one
- the line is the same in `gato subfolder` and `gato doctor`; `doctor` keeps its exit code rules for these lines

**CI steps**, module `invoices` with `ciSteps: "src/features/invoices/ci-steps.yml"`

- a valid list of steps → the region as today, byte for byte
- a file with comments and blank lines around a valid list → as today
- broken YAML (`- name: "Start`) → `gato generate` fails with a message that starts with `src/features/invoices/ci-steps.yml is not valid YAML:`; no file changes
- a map (`steps: []`) or a text → `src/features/invoices/ci-steps.yml must be a YAML list of workflow steps`
- a list with a text (`- npm test`) → the same message
- an empty file, or only comments → the same message
- the same result in a project at the root and in a subfolder
- with two modules, the message names the one with the mistake
- the shipped `ciSteps` files of GatoJS modules pass

## Mutations to kill

- the global path read before the local one, or never
- the check after the write; the check only for the first module; errors of the parser ignored
- a list accepted without looking at its items

## Versions

`gato-cli` 0.54.2 and `create-gato-app` 0.7.4 when Storybook (0.54.1, 0.7.3) is released first. If neither is on npm yet, both changes share one release.
