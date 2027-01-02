# Share links: plan

Spec: [`2027-01-01-share-links.md`](../specs/2027-01-01-share-links.md), accepted. Base: `main` at `71278e2f5` (0.179.0). Task mode: strict.

Integration branch: none. The module has no use without a feature that calls it, so until `quotes` it is tested with a fixture module.

## Process per task

As in `gato-task`, strict mode: the skeleton first, tests by `test-writer` from the criteria named in the task, code with locked tests, `test-reviewer` with one pass of mutation tests at the end, gates. "Criterion 7" means the acceptance criterion 7 of the spec, with its literal values. What a task adds to the criteria is written below it.

Gates of every task: `npm run verify`, `npm run test:integration` for data code, `gato-code-review`. Tasks with pages: `gato-ui-screenshots`, light and dark, desktop and 320 px. `gato-security-review` where the task says so. Texts of pages are in "Screens and states" of the spec; other labels are keys in `en` and `pl`, listed in the pull request.

## Errors

| Code                         | pl                                                                      | en                                                                |
| ---------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `share-links.too-many`       | Ten rekord ma już 10 działających linków. Najpierw zamknij jeden z nich | This record already has 10 working links. Close one of them first |
| `share-links.link-not-found` | Nie ma takiego linku                                                    | There is no such link                                             |
| `share-links.revoke-failed`  | Nie udało się zamknąć linku                                             | The link was not closed                                           |

## Waves

| Wave | Tasks  | Notes                          |
| ---- | ------ | ------------------------------ |
| 1    | T1     |                                |
| 2    | T2, T3 | no common files                |
| 3    | T4     |                                |
| 4    | T5     | documentation in `gatojs-docs` |

## T1. The token and the scope

**Branch:** `feat/share-links` · Depends on: none · Status: done

Versions: new module `share-links` 0.1.0, `gato-cli` minor (it collects `share-targets.ts`).

Seams, in `src/features/share-links/`:

- `services/token.ts`: `createToken(organizationId): { token: string; tokenHash: string }`, `readToken(text): { organizationId: string; tokenHash: string } | null`. Pure, apart from the random bytes.
- `define-share-target.ts`, `registry.ts`: two targets with one key, or a key that does not start with the name of its feature → an error at the start.
- `services/create-share-link.ts`, `services/delete-share-links.ts`, `services/revoke-share-links.ts`, `services/with-share-link.ts`, exported from `api.ts` as in the spec.
- `prisma/schema/share-links.prisma`: both models.

Behaviors: criteria 1 to 5, 8, 10, 12 to 14, 16, 18. And:

1. For any uuid: `readToken(createToken(id).token)` gives this id. The first 22 characters of the nil uuid are 22 times `A`.
2. A token with `+`, `/`, `=` or a letter outside ASCII → `null`, without a query.
3. The function of the page throws → the error goes on to the caller, and it is not counted as a failed attempt.
4. The feature of the target is turned off → `closed`, without a query.
5. Inside `withShareLink` a call of `getOrgContext()` → an error that says there is no session here.

Gate: `gato-security-review`.

## T2. Tests that keep features honest

**Branch:** `feat/share-links-guard` · Depends on: T1 · Status: done

Versions: core patch.

Seams: `src/__tests__/architecture/public-pages-use-share-link.test.ts`. `withShareLink` is **not** added to the guards of `src/__tests__/server-entrypoints-guard.test.ts`, because that test does not look at what a guard protects. So it refuses a public action without a session, and each one needs an entry in `UNGUARDED_ALLOWED` with a reason; the first is `recordOpening` in T3. The new test checks what such an entry leaves open.

Behaviors: criterion 17. And: a server action that calls Prisma before or after `withShareLink`, also after it ignored `closed` → fails. A page under `(shared)` without any data → passes. A page that reads through an imported query → fails, with the name of the query.

Mutations to kill: the check of calls before `withShareLink` left out; an imported query not followed.

## T3. Openings

**Branch:** `feat/share-links-openings` · Depends on: T1 · Status: todo

Versions: `share-links` minor.

Seams: `services/record-opening.ts`; the server action `recordOpening({ token, target })` with its entry in `UNGUARDED_ALLOWED`; `components/opening-beacon.tsx`, sent once after the page was shown.

Behaviors: criteria 6 (the row), 9. And:

1. 29 min 59 s after an opening → no row; 30 min → a row.
2. Two messages at the same moment → one row.
3. An expired link opened twice in a minute → one row `expired`.
4. Saving fails → the visitor sees the page as usual.
5. A program reads the page without running scripts → no row.

Mutations to kill: 29 minutes counted as 30; an opening saved without a valid token; an error shown to the visitor.

## T4. The list, closing, and the page for a closed link

**Branch:** `feat/share-links-pages` · Depends on: T3 · Status: todo

Versions: `share-links` minor.

Seams: `share-links.revoke`, `listShareLinks`, `components/share-link-list.tsx`, `components/new-share-link.tsx` (shows the address once), `<ClosedLinkPage />`, `shareLinkMetadata`, the layout of `src/app/[locale]/(shared)/`.

Behaviors: criteria 6, 7, 11, 15. And:

1. The layout of `(shared)` calls no function of the session, also for a signed-in visitor.
2. The answer has `Cache-Control: private, no-store`, `robots: noindex, nofollow`, `referrer: no-referrer`.
3. The address is shown after it was made and is gone after a reload. "Copy" works with the keyboard and is announced.
4. Closing a link that is closed → success, the first time and person stay.

Mutations to kill: closing changes the first time and person; the address shown after a reload; a link of another organization closed.

Gate: `gato-security-review`.

## T5. Documentation

Depends on: T4 · Status: todo

Versions: none, documentation.

A page of the module; a guide "A page behind a link"; self-hosting: `/shared/` out of the log of the proxy, a trusted address for the limit.

## Entries for the mutation gate

`src/features/share-links/services/**`, proposed in T1. A person approves them.
