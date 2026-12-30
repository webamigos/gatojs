# Feedback from the first list page built in a project

A project built its first list page (a grid of cards, 24 per page) with the skill `gato-new-module` and published screenshots from a private repository. Four small gaps came up. One task, one pull request.

## Decisions

1. **Page size select:** `DataTablePagination` shows the select and its label only when there is something to choose. It is hidden when the options have exactly one value and it is the current page size. When the current size is not among the options, the select stays, so a person can leave that size. The range and the previous and next buttons do not change.
2. **Screenshots in a private repository:** `publish.sh` links images as `https://github.com/<owner>/<repo>/blob/<sha>/pr-<n>/<file>.png?raw=true`. GitHub shows them to a signed-in reviewer with access, and in a public repository to everyone. One form for both, no check of the visibility.
3. **Skill "A list page":** adds what a list without a table and without sorting needs: `readPage` with `textSchema`, a grid of cards inside `ListRegion`, and three separate empty states (no records yet, no results for a search or filter, empty archive). No new component.
4. **`e2e-dev-console.yml`:** the concurrency group gets `${{ github.ref }}`, as in the other workflows. Today a run of one pull request cancels the waiting run of another. `cancel-in-progress` stays `false`.

## Behaviors

**1. Page size select** (`src/components/ui/data-table.tsx`, `src/shared/components/list/list-pagination.tsx`)

- `pageSizeOptions={[24]}`, page size 24, 50 records → no select with the name "Rows per page" and no such text; the range and both buttons are there; "Next" sets `page=2`
- `pageSizeOptions={[24]}`, page size 10 → the select is there
- `pageSizeOptions={[10, 25]}`, page size 10 → the select is there
- without `pageSizeOptions` → the select is there, as today
- the same through `ListPagination`

**2. Screenshots** (the real script in a temporary repository with a local bare `origin` and a fake `gh` on `PATH`)

- `publish.sh 7 <dir>` with `list-light.png` and `list-dark.png`, repository `acme/app` → the comment body contains `https://github.com/acme/app/blob/<sha>/pr-7/list-light.png?raw=true` and the same for dark, `<sha>` is the commit on the branch `ui-screenshots` of `origin`, and there is no `raw.githubusercontent.com`
- a second run with an existing comment edits that comment with the new sha

**3. Workflow**

- the concurrency group of `e2e-dev-console.yml` contains `github.ref`, and `cancel-in-progress` is `false`

## Mutations to kill

- the select is hidden always, never, or by the number of options alone
- the image link without the sha or without `?raw=true`

## Versions

Core gets the next free patch number at the time of the merge; the release tests that pin it follow.
