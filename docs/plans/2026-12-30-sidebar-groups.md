# Groups in the sidebar: plan

Spec: [`2026-12-30-sidebar-groups.md`](../specs/2026-12-30-sidebar-groups.md) (accepted 2026-12-30, groups closed at the start). Base: `main` at `39f2e9d1f` (`core` 0.115.0, `gato-cli` 0.53.1). Task mode: strict.

Integration branch: `feat/sidebar-groups`, from `origin/main` after the day range field is merged. One pull request at the end: one check, one release, one approval of `gato-cli` on npm.

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked.
3. `test-reviewer` runs its checklist. Stryker covers `.ts` files; mutations in `.tsx` are made by hand.
4. Gates, as listed in each task. The full suite, the build, the browser check and the screenshots run once, before the pull request.

## Versions

Once, in the final pull request: `core` next minor, `gato-cli` next minor, `legal` next patch. `create-gato-app` follows its own rule for a new CLI. No migration, no new dependency, `gatoFormat` stays: a project without `navGroups` gets the same generated files as before.

## Messages and locale

| Key in `sidebar` | en        | pl          |
| ---------------- | --------- | ----------- |
| `main-menu`      | Main menu | Menu główne |

The names of groups are in `src/gato.config.ts`, for each language of the project.

## Waves

| Wave | Tasks  | Notes                                                           |
| ---- | ------ | --------------------------------------------------------------- |
| 1    | T1, T2 | T1 changes the sidebar, T2 the configuration and the CLI        |
| 2    | T3     | Uses both                                                       |
| 3    | T4     | Documents of the repository; the documentation site is separate |

## T1. The sidebar remembers its width

**Branch:** `feat/sidebar-groups` · Depends on: none · Status: todo

Versions: none (integration branch).

Seams:

- `src/shared/lib/sidebar-state.ts` (new), without `next/headers`:
  - `export interface SidebarState { collapsed: boolean; openGroups: string[] }`
  - `export const DEFAULT_SIDEBAR_STATE: SidebarState` (`false`, no groups)
  - `export function sidebarCookie(state: SidebarState): string`: the cookie `sidebar`, `Path=/; Max-Age=31536000; SameSite=Lax`
  - `export function parseSidebarState(raw: string | undefined): SidebarState`: Zod; a wrong value is the default state
- `src/shared/components/app-sidebar.tsx`: `SidebarProvider` gets `saved?: SidebarState`. `useSidebar()` keeps its four fields. The provider writes the cookie when the person changes the width.
- `src/app/[locale]/(app)/layout.tsx`: reads the cookie and passes `saved`.
- The content of the sidebar gets its width from `collapsed` on a wide window only; the drawer always has labels.
- In the drawer `useSidebar()` returns `collapsed: false`, so `OrgSwitcher` shows the full name too.
- The layout reads the cookie with `cookies().getAll()`, like the other readers.
- A cookie without one of the two fields is the default state; other fields are ignored.
- The privacy pages of `legal` (`privacy.en.tsx`, `privacy.pl.tsx`) and `docs/18-legal-module.md` list the cookie `sidebar`.

### Behaviors

1. No cookie -> the sidebar has labels; the button is `Collapse menu`.
2. A click on `Collapse menu` -> only icons, the button is `Expand menu`, and `document.cookie` has `sidebar` with `{"collapsed":true,"openGroups":[]}` (encoded).
3. A click on `Expand menu` -> labels, and the cookie has `"collapsed":false`.
4. The cookie `{"collapsed":true,"openGroups":[]}` in the request -> the HTML from the server already has the narrow sidebar.
5. The cookie `{`, `[]`, `{"collapsed":"yes"}` or an empty text -> the page renders with labels, no error.
6. A narrow sidebar, then the drawer is opened on a phone -> the drawer has labels, the name of the app and the button `Close menu`; closing it leaves `collapsed` as it was.
7. The navigation has the name `Main menu` (`pl`: `Menu główne`).
8. A cookie that keeps `openGroups: ["settings"]` -> a change of the width does not lose it.

### Mutations to kill

- the cookie is not written, or written with the old value
- the drawer uses `collapsed`
- a broken cookie throws
- `openGroups` is lost when the width changes
- the layout does not pass `saved`

Gates: tests of `src/shared/components`, `src/shared/lib` and the layout; lint; typecheck.

## T2. `navGroups` in the configuration

**Branch:** `feat/sidebar-groups` · Depends on: none · Status: todo

Versions: none (integration branch).

Seams:

- `src/shared/lib/modules/gato-config-nav.ts` (new):
  - `export interface GatoNavGroup { label: PerLocale<string>; icon: string; order: number; items: readonly string[] }`
  - `export function navGroupProblems(modules: readonly ModuleDef[], config: GatoConfig, requiredLocales: (label: PerLocale<string>) => readonly string[]): string[]`
- `src/shared/lib/modules/gato-config.ts`: `navGroups?: Record<string, GatoNavGroup>` in `GatoConfig`; in `ProjectGatoConfig` the editor suggests `NavItemId` in `items` and accepts another text, as for permissions of roles. `gatoConfigProblems` includes the new problems.
- `packages/gato-cli/src/generate/nav-icons.ts`: `checkNavIcons` also reads the icons of `navGroups` from `src/gato.config.ts` as text, with the reader in `module-source.ts`. The file is the project's, so an unknown name is an error.

### Behaviors

Problems at the start, each with the path in the configuration:

1. `items: ["users.lst"]` -> `navGroups.settings.items: unknown nav id: users.lst`.
2. `users.list` in `settings` and in `admin` -> `navGroups.admin.items: users.list is already in the group settings`; twice in one group -> `navGroups.settings.items: users.list is listed twice`.
3. `items: []` -> `navGroups.settings.items: must have at least one nav id`.
4. A label without `pl` in a project with `pl` and `en` -> `navGroups.settings.label: missing text for pl`; an empty or blank text counts as missing.
5. The group `Settings!` -> `navGroups.Settings!: use lower-case letters, digits and dashes`.
6. `order: NaN` or a text -> `navGroups.settings.order: must be a number`.
7. An entry of a module with `enabled: false` -> no problem.
8. No `navGroups` -> no problem and the same result of `applyGatoConfig` as before.

Icons:

9. `icon: "settings-2"` in a group -> `gato generate` adds `"settings-2": Settings2Icon` to `src/nav-icons.generated.ts`.
10. `icon: "setings"` -> the command fails with `src/gato.config.ts: unknown icon "setings" in the group settings. Did you mean "settings"?` and the address of the list, and writes nothing.
11. An icon that is not a text in the file (a variable) -> the command fails and says to write it as a string.
12. No `navGroups`, or no `src/gato.config.ts` -> the generated file does not change by one byte.
13. `// navGroups: { … }` in a comment -> not read.

### Mutations to kill

- each of the problems removed
- the id is looked up only in modules that are turned on (Behavior 7)
- the icons of groups replace the icons of modules instead of joining them
- the unknown name is only a note

Gates: tests of `src/shared/lib/modules` and `packages/gato-cli`; lint; typecheck of both; `npm run gato -- generate` leaves no diff.

## T3. Groups in the sidebar

**Branch:** `feat/sidebar-groups` · Depends on: T1, T2 · Status: todo

Versions: none (integration branch).

Seams:

- `src/shared/lib/modules/nav.ts`:
  - `NavEntry` gets `id?: string`
  - `export interface NavGroup { id: string; label: PerLocale<string>; icon: string; order: number; entries: NavEntry[] }`
  - `export function getNavTree(entries: readonly NavEntry[], groups: Record<string, GatoNavGroup> | undefined): (NavEntry | NavGroup)[]`
  - `getNavEntries` and `isActiveEntry` stay as they are; `isActiveEntry` still gets all visible entries, so the longest address wins across groups.
- `src/shared/components/sidebar-nav.tsx` (new, `"use client"`): the list, the link, the group and the menu of a group in the narrow sidebar. `app-sidebar.tsx` keeps the frame, the heading and the user menu.
- `src/__tests__/architecture/nav-icons-match-the-registry.test.ts` also checks the icons of the project's `navGroups`, so a forgotten `gato generate` fails a test.
- The label of a group is read like the label of a role: the language of the page, then the default language, then the id.

### Behaviors

`getNavTree`, with the group `settings` (`order` 90, `items` `["audit-logs.list", "users.list"]`):

1. An owner who sees both -> the group has the audit log and then the users: the order of the list, not of `order`.
2. A person who sees only the audit log -> the group has one entry. A person who sees neither -> no group.
3. The dashboard (`order` 10), the group (90), an entry with 95 -> in this order. The same `order` in a group and in an entry -> the entry first.
4. No groups -> the same list as `getNavEntries`.

The sidebar, `en`, on `/dashboard` unless said otherwise:

5. First visit -> `Settings` is a button with `aria-expanded="false"`; `Users` is not on the page.
6. A click, Enter or Space on it -> `aria-expanded="true"`, the links are in the list that `aria-controls` names, and the cookie has `"openGroups":["settings"]`. Again -> closed, and the cookie has `[]`.
7. The cookie with `openGroups: ["settings"]` -> open in the HTML from the server.
8. On `/users`, without a cookie -> the group is open in the HTML from the server, `Users` has `aria-current="page"`, and the cookie is not written.
9. After 8 the person goes to `/dashboard` -> the group stays open. A new load of `/dashboard` -> closed.
10. On `/users` the person closes the group -> it is closed and stays closed after a move to `/users/1`, a page of the same entry. A move to `/audit-log`, another entry of the group -> open.
11. `openGroups: ["gone"]` -> ignored.
12. `pl` -> `Ustawienia`. A language without a text -> the text of the default language.

The narrow sidebar:

13. The group is one icon, a button with the name `Settings`; a click opens a small menu with the heading `Settings` and the links. A click on a link opens the page and closes the menu. Escape closes it and gives the focus back to the icon.
14. On `/users` the icon of the group is marked as the current one.
15. Opening the small menu does not change `openGroups`.

The drawer on a phone:

16. Groups open and close as in the wide sidebar; a click on a link closes the drawer, a click on a group does not.

End to end (`multi-org`, in the fixture of a project with one group): the menu at the start, open the group, go to a page in it, reload, narrow, open the small menu.

### Mutations to kill

- a group without visible entries is shown
- the order inside a group from `order`
- the open state of the current page is written to the cookie, or missing in the HTML from the server
- a closed group keeps its links in the tab order
- `isActiveEntry` gets only the entries of the group
- the drawer closes after a click on a group
- the small menu stays open after a choice of a page

Gates: as T1, and `src/__tests__/theme-contrast-rendered.test.tsx`; the end-to-end tests of both projects; Chromium and Firefox at 1440 and 360 px, light and dark; screenshots for the pull request.

## T4. Skill, router and documentation

**Branch:** `feat/sidebar-groups` · Depends on: T3 · Status: todo

Versions: the bump of this plan.

- Skill `gato-extend`: groups in the menu, with the "Settings" example; an entry of the project needs an `id`.
- `EXTENSION_POINTS.md` is generated: the text over "Nav items" also names `navGroups`.
- `AGENTS.md`: the row of project settings. An instruction budget test limits the size.
- An entry in the documentation site, in its own pull request after the release: project configuration, core features and release notes.

Gates: `npm run verify`; the `gato-code-review` skill.
