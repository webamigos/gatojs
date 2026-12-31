# Browser tests of a project

`playwright.config.ts` lists the spec files by name and is a Gato file, so a project cannot add a browser test without ejecting the configuration. One small task.

## Decisions

1. **Two directories, one for each server:** `e2e/project/core-auth/` runs in the Playwright project `core-auth` (one organization, invitation only), `e2e/project/multi-org/` in `multi-org` (many organizations, public sign-up). A project puts its test where its own settings are.
2. **Every `*.spec.ts` in them, also in subdirectories.** Nothing to register, and `gato update` never touches these files.
3. **A file belongs to its directory only.** `e2e/project/core-auth/csp.spec.ts` does not run in `multi-org`, although GatoJS has a `csp.spec.ts` that runs in both. The names of the GatoJS files are therefore matched directly under `e2e/`, not in any directory.
4. The run of the dev console (`E2E_DEV_CONSOLE=1`) does not change.
5. The workflow `e2e.yml` needs no change: it runs `npm run test:e2e`.

## Behaviors

With the real configuration, `playwright test --list` (no server starts):

- without files of the project: the same tests as before in `core-auth` and `multi-org`
- `e2e/project/core-auth/orders.spec.ts` and `e2e/project/core-auth/a/b/deep.spec.ts` → only in `core-auth`
- `e2e/project/multi-org/orders.spec.ts` → only in `multi-org`
- `e2e/project/core-auth/csp.spec.ts` → once, in `core-auth`
- `e2e/project/orders.spec.ts` (no server named) → in no project
- `e2e/project/core-auth/helper.ts` → not a test
- with `E2E_DEV_CONSOLE=1` files of the project do not run
- with `E2E_SERVER_ENTRY` (the overlay of the repository) `gato/*.spec.ts` run as before

## Mutations to kill

- the directory of one server added to the other; files only at the first level; the GatoJS names matched in any directory

## Texts and versions

`AGENTS.md`, section Tests: one line (the budget is 31,744 bytes). The page `guides/testing` of the documentation after the release. The core gets the next free patch number at the merge.
