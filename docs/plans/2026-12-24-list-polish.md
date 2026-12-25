# Six small fixes in lists: plan

Source request: the owner asked on 2026-12-24 to fix six small problems in lists, in one pull request. Base: `main` at `239c336`. Task mode: strict (`npm run task:mode`).

Integration branch: none.

## What was checked first

Every problem was reproduced on the base in Chromium (1440x900 and 390x844).

| #   | Problem                                              | Found in the code                                                                                         |
| --- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 1   | A hidden column flashes on reload                    | `useColumnVisibility` reads `localStorage` in an effect; each reload paints `Email`, then removes it      |
| 2   | Square table corners                                 | `globals.css` sets `border-radius: 0` on every card with a table; the region around it is `rounded-xl`    |
| 3   | 28 px toolbar buttons                                | `size="sm"` in `account-list-toolbar.tsx` and the default of `DataTableColumnVisibility`                  |
| 4   | "No results" off-centre on phones                    | the text is centred in the scrolled width of the table: 236 px instead of 195 px on the Polish users list |
| 5   | Focus goes to `body` after cancelling an invitation  | the focused button leaves with its row and nothing takes the focus                                        |
| 6   | Audit log text filters drop more than 200 characters | `TextFilterField` has no `maxLength`; `textSchema` refuses the value                                      |

## Decisions

- **The choice stays in `localStorage` and is copied to a cookie.** The cookie lets the server render the right columns. `localStorage` stays the source in the browser: choices saved before keep working without a migration, and Safari removes cookies written by JavaScript after 7 days. The first reload after the update can still flash once, because the server has no cookie yet; opening the list writes it.
- **One cookie per list**, `data-table-columns-<storageKey>`, read once in the layout of the signed-in pages and passed through a context. Pages and tables need no new prop.
- The cookie holds column ids and booleans only. It is user input: anything else is ignored.
- The privacy page template lists every cookie GatoJS stores, so it gets the new one. The file is a seed: existing projects add the row themselves.
- **44 px on phones** (below `sm`), 28 px from `sm` up, as a new button size `toolbar`. Pagination and row buttons are not in the toolbar and stay as they are.
- When no invitation is left the list and its label disappear, so the focus goes to the title of the card, which becomes a real `h2`.

## Messages and locale

No new i18n key. New text only in the privacy templates:

| File             | Name                   | Purpose                                            | Lifetime |
| ---------------- | ---------------------- | -------------------------------------------------- | -------- |
| `privacy.en.tsx` | `data-table-columns-*` | Remembers which columns of a list you have hidden. | 1 year   |
| `privacy.pl.tsx` | `data-table-columns-*` | Zapamiętuje, które kolumny listy zostały ukryte.   | 1 rok    |

## T1. List polish

**Branch:** `fix/list-polish` · Depends on: none · Status: done

Versions: `core` 0.90.0 -> 0.90.1, `audit-logs` 0.13.0 -> 0.13.1, `legal` 0.3.0 -> 0.3.1.

Seams:

- `src/shared/lib/list/column-visibility.ts` (new, no React, no Next):
  - `type ColumnVisibility = Record<string, boolean>`
  - `columnVisibilityCookie(storageKey: string, visibility: ColumnVisibility): string`, the text for `document.cookie`.
  - `parseColumnVisibility(raw: string | null | undefined): ColumnVisibility | null`, for JSON from `localStorage` or a decoded cookie value.
  - `readColumnVisibilityCookies(cookies: readonly { name: string; value: string }[]): Record<string, ColumnVisibility>`, keyed by storage key; values are already decoded, as `cookies().getAll()` of Next returns them.
- `src/components/ui/column-visibility-provider.tsx` (new, client): `ColumnVisibilityProvider({ saved, children }: { saved: Record<string, ColumnVisibility>; children: ReactNode })` and `useSavedColumnVisibility(storageKey?: string): ColumnVisibility | undefined`.
- `src/components/ui/use-column-visibility.ts`: `useColumnVisibility(storageKey?, defaultVisibility?)`, same signature and result.
- `src/app/[locale]/(app)/layout.tsx`: reads `cookies()` from `next/headers` and renders `ColumnVisibilityProvider` around the page.
- `src/components/ui/button-variants.ts`: size `toolbar`.
- `src/shared/hooks/use-row-focus.ts`: `RowControl` gets `"cancel-invitation"`; `useRowFocus(rowIds, emptyRef?: RefObject<HTMLElement | null>)`, where `emptyRef` takes the focus when no control is left.
- `src/components/ui/data-table.tsx`, `src/shared/components/list/account-list-toolbar.tsx`, `src/components/ui/data-table-column-visibility.tsx`, `src/features/organizations/components/organization-members.tsx`, `src/features/audit-logs/components/audit-log-view.tsx`, `src/app/globals.css`, `src/features/legal/content/privacy.{en,pl}.tsx`: no new exports.

### Behaviors: 1, columns

1. `columnVisibilityCookie("users", { email: false })` -> `data-table-columns-users=%7B%22email%22%3Afalse%7D; Path=/; Max-Age=31536000; SameSite=Lax`.
2. `columnVisibilityCookie("a;b c", {})` -> `data-table-columns-a%3Bb%20c=%7B%7D; Path=/; Max-Age=31536000; SameSite=Lax`.
3. `parseColumnVisibility('{"email":false,"role":true}')` -> `{ email: false, role: true }`; `"{}"` -> `{}`.
4. `parseColumnVisibility` of `null`, `undefined`, `""`, `"{"`, `"null"`, `"[]"`, `"1"`, `'{"email":"no"}'` -> `null`.
5. `readColumnVisibilityCookies` of `data-table-columns-users` = `{"email":false}`, `NEXT_LOCALE` = `en` and `data-table-columns-members` = `{` -> `{ users: { email: false } }`.
6. A cookie named `data-table-columns-a%3Bb%20c` -> key `a;b c`; one named `data-table-columns-%E0%A4%A` -> ignored, no error; the name `x-data-table-columns-users` -> ignored; the name `data-table-columns-` alone -> ignored.
7. Property: any storage key and visibility written by `columnVisibilityCookie` is read back equal by `readColumnVisibilityCookies` (the value URL-decoded, as Next does).
8. Server render (`renderToString`) of a table with key `users` in a provider with `{ users: { email: false } }` -> the HTML has no `Email` header.
9. Hydrating that HTML with the same choice in `localStorage` -> no hydration error, `Email` is never in the document.
10. Server render without a cookie, `localStorage` has `{"email":false}` -> after hydration there is no `Email`, no hydration error, and `document.cookie` has `data-table-columns-users=%7B%22email%22%3Afalse%7D`.
11. `localStorage` `{"role":false}` and saved `{ users: { email: false } }` -> after mount `Role` is hidden, `Email` is shown and the cookie says `{"role":false}`.
12. Nothing usable in `localStorage` (empty, or `{`) and saved `{ users: { email: false } }` -> `Email` stays hidden.
13. Hiding `Email` -> `localStorage["data-table:columns:users"]` is `{"email":false}` and the cookie has the same; the choice survives a remount under a provider that still has the old value.
14. `localStorage.setItem` and `getItem` throw -> hiding a column still works on the page, and the cookie is written.
15. No storage key -> hiding works, nothing is written to `localStorage` or `document.cookie`.
16. Default visibility `{ role: false }` with stored `{"email":false}` -> both hidden; Reset -> `Email` shown.
17. A saved choice of `members` does not change the table `users`.
18. The layout with the cookies `data-table-columns-users` = `{"email":false}` -> a child that calls `useSavedColumnVisibility("users")` gets `{ email: false }`; with a broken cookie -> `undefined`, and the page renders.
19. E2E: hide `Email` on `/users`, reload -> the HTML answer of the server has no `Email` header cell, and the header is not in the page.
20. `privacy.en` and `privacy.pl` contain `data-table-columns-*`.

### Behaviors: 2 to 6

21. E2E: the card around the users table has a computed `border-radius` that is not `0px`, equal to the one of its region (`16px`). Unit: `globals.css` has no rule that sets `border-radius: 0` on a card.
22. The filter buttons of the toolbar and Columns have the classes for 44 px below `sm` (`max-sm:h-11`) and `h-7`; `size="default"` of Columns stays `h-8`. E2E: at 390 px `All` and `Columns` are 44 px high, at 1280 px 28 px.
23. E2E at 390 px, a users search without a result: the centre of the text is at most 1 px from the centre of the card, also after the table is scrolled to the right. At 1280 px the table has no horizontal scroll and the text is centred.
24. Cancel of invitation 1 of 3 with the keyboard, then new props without it -> focus on Cancel of invitation 2.
25. Cancel of the last of 3 -> focus on Cancel of invitation 2.
26. Cancel of the only invitation -> focus on the heading (level 2) `Invite someone` (`pl`: `Zaproś osobę`).
27. A refused cancel (`error`), or a rejected call -> focus stays on the same Cancel button; a later refresh that drops the row for another reason does not move the focus because of the failed attempt.
28. The person moved the focus to the email field before the row left -> focus stays in the field.
29. Removing a member still moves the focus as before (existing tests).
30. The two audit log text filters have `maxLength` 200; typing 201 characters and leaving the field asks for a URL with the first 200.
31. A held Enter cancels one invitation. The focus moves to the next Cancel button while the key is still down, so a repeated `keydown` of Enter (`repeat: true`) on a Cancel button is ignored: its default action is prevented and `cancelInvitation` is not called. A first press of Enter (`repeat: false`) is not prevented and cancels the invitation; other keys, such as a repeated Tab, are not prevented. A new press after the key was released cancels the next invitation.

### Mutations to kill

- Reading `localStorage` before the first client render (a hydration error).
- Removing the provider from the layout, or passing `{}`.
- Accepting a value that is not a boolean, or letting a broken cookie name throw.
- Not writing the cookie on mount (old choices would flash forever), or on change.
- Preferring the cookie over `localStorage`.
- Moving the focus after a failed cancel, or when the focus is somewhere else.
- Choosing the previous row when a next one exists.
- Removing `emptyRef`.
- Letting a repeated Enter through, or preventing the first Enter or a repeated Tab.
- Removing `maxLength`.

Gates: `npm run verify`; `npm run test:e2e` for `user-lists.spec.ts`; screenshots; the `gato-code-review` skill. No data code changes, so `npm run test:integration` is not needed.
