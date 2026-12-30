# Groups in the sidebar: spec

Date: 2026-12-30 · Status: accepted

An app with a dozen screens has a sidebar that is one long list. People look for "Services" or "Users" among the pages they use every day. A project should be able to put rarely used pages in a group such as "Settings", which opens and closes. The sidebar should also remember that a person made it narrow.

## Goals

1. A project puts any entry of the sidebar in a group, also an entry of a GatoJS module, without ejecting a file.
2. A person sees only the groups that have a page for them.
3. The group of the current page is open, so people see where they are.
4. Groups work in the narrow sidebar, on a phone, with a keyboard and with a screen reader.
5. The narrow sidebar and the closed groups stay after a reload, without a jump of the layout.
6. A project without groups looks as it does today.

## Non-goals

- Groups inside groups.
- A group that is a page itself.
- Order or groups chosen by each person.
- A new look of the sidebar, search in the menu, counters next to entries.
- Protection of pages. The menu only hides links; `requireModuleAccess` and `requirePermission` protect, as today.

## Current state

| Claim                                                                           | Status   | Evidence or correction                                                                                                                                                      |
| ------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The menu is a flat list sorted by `order`                                       | verified | `getNavEntries` in `src/shared/lib/modules/nav.ts`                                                                                                                          |
| A project can already group entries in the configuration                        | wrong    | `GatoNavOverride` in `src/shared/lib/modules/gato-config.ts` has only `order` and `hidden`                                                                                  |
| Entries follow module access and permissions                                    | verified | `decideModuleAccess` and `canSeeItem` in `nav.ts`                                                                                                                           |
| Every entry has a stable id a configuration can name                            | wrong    | `id` is optional in `ModuleNavItem`. All entries of GatoJS modules have one; an entry of a project may lack it                                                              |
| An unknown id in the configuration stops the start with a clear message         | verified | `unknown nav id` in `gatoConfigProblems`                                                                                                                                    |
| Any icon name works at run time                                                 | wrong    | Only names that `gato generate` finds as text in `module.ts` files reach `src/nav-icons.generated.ts`; another name shows a box                                             |
| The configuration can hold a text for each language                             | verified | `organizationRoles.<role>.label` is `PerLocale<string>`                                                                                                                     |
| The narrow sidebar is remembered                                                | wrong    | `useState(false)` in `SidebarProvider`; a reload opens it                                                                                                                   |
| A setting of the interface can be read on the server, so the page does not jump | verified | The visible columns of a table are in a cookie that `src/app/[locale]/(app)/layout.tsx` reads                                                                               |
| On a phone the menu always shows labels                                         | wrong    | `sidebarContent` is shared, so after narrowing on a wide window the drawer has only icons and its button closes it instead. Remembering the state would make this permanent |
| The `nav` of the sidebar has a name for a screen reader                         | wrong    | `<nav>` has no `aria-label`                                                                                                                                                 |

## Decisions

### D1. Where is a group described?

Alternatives:

- (a) one key in `src/gato.config.ts` with the group and the list of its entries;
- (b) `group: "settings"` on each entry, in `module.ts` and in `modules.<module>.nav.<id>`, and the group described in another place;
- (c) a group declared by a module.

Recommendation: (a). The whole menu is in one place, the order inside the group is the order of the list, and GatoJS modules need no change. With (b) the order needs numbers in several files. (c) can be added later when a module has many pages of its own.

```ts
export default defineGatoConfig({
  navGroups: {
    settings: {
      label: { en: "Settings", pl: "Ustawienia" },
      icon: "settings",
      order: 90,
      items: ["users.list", "api-keys.list", "audit-logs.list"],
    },
  },
});
```

- `order` is compared with the `order` of entries outside groups.
- An entry of the project's own module needs an `id` to be in a group.
- An entry in `items` with `hidden: true` stays hidden. Its `order` is not used in a group.
- The start stops with a clear message for: an id that does not exist, an entry in two groups, an empty `items`, a group without a label in one of the project's languages. An entry of a module that is turned off is allowed and skipped.

Decided by: the owner, 2026-12-30

### D2. How does the icon of a group reach the browser?

Alternatives: (a) `gato generate` also reads the icons of `navGroups`, as text, by the same rules as in `module.ts`; (b) a fixed set of icons for groups; (c) the group takes a component.
Recommendation: (a). The person writes any lucide name and gets the same check and the same "Did you mean" as in a module. (c) would put React in the configuration, which the worker reads too.
Decided by: the owner, 2026-12-30

### D3. When is a group open?

Alternatives: (a) open until the person closes it, and the choice is remembered; (b) closed until the person opens it, and the choice is remembered; (c) only the group of the current page is open.
Decision: (b). The menu is short at the start, and that is what groups are for. (a) was recommended, because nothing is hidden from a person who learns the app; the owner chose the short menu.

- The group of the current page is open, also after a direct link, a reload or Back. The person can close it there.
- A group that opened because of the page is not remembered as opened by the person. It stays open while the person moves to other pages, so the menu does not jump under the pointer, and is closed after a reload somewhere else.

Decided by: the owner, 2026-12-30

### D4. What happens in the narrow sidebar?

Alternatives: (a) the icon of the group opens a small menu next to it, with the name of the group and its pages; (b) the icons of all pages are shown without groups; (c) a click on the group widens the sidebar.
Recommendation: (a). The narrow sidebar stays narrow and short. The icon of the group is marked when the current page is in it.
Decided by: the owner, 2026-12-30

### D5. Where is the state remembered?

Alternatives: (a) a cookie that the layout reads on the server; (b) `localStorage`; (c) the user's record in the database.
Recommendation: (a), as for the columns of a table. The first HTML already has the right width. With (b) the page first shows the wide sidebar and then jumps. (c) needs a migration and a write for a small thing.

One cookie `sidebar`, for one year, `SameSite=Lax`, with `collapsed` and the ids of the groups that the person opened. It is checked with Zod; a wrong value counts as none. Unknown group ids are ignored. It has no personal data. The state is per browser.
Decided by: the owner, 2026-12-30

### D6. The phone

The drawer always shows full labels and groups, whatever the remembered width. This also repairs the drawer with icons only (see "Current state"). A choice of a page closes the drawer, as today.
Decided by: the owner, 2026-12-30

### D7. Accessibility

- The group is a `button` with `aria-expanded` and `aria-controls`; its pages are a list that comes right after it.
- A closed group is not in the tab order. Enter and Space open and close it.
- The chevron and the open state are not the only sign of the current page: `aria-current="page"` stays on the link.
- In the narrow sidebar the small menu closes with Escape and gives the focus back to the icon.
- `nav` gets a name: "Main menu", "Menu główne".
- No movement with `prefers-reduced-motion`.

Decided by: the owner, 2026-12-30

### D8. Default groups

Alternatives: (a) none, a project adds its own; (b) new projects start with a "Settings" group for users, API keys, audit log and organization.
Recommendation: (a) now. A new project has few entries and the menu of existing projects must not change. The documentation shows (b) as an example to copy.
Decided by: the owner, 2026-12-30
New messages in `sidebar`, in `en` and `pl`: `main-menu` ("Main menu", "Menu główne"). The names of groups are in the configuration of the project, for each of its languages.

## Rough size

| Task | What                                                                            | Depends on |
| ---- | ------------------------------------------------------------------------------- | ---------- |
| T1   | The sidebar remembers its width, the drawer always has labels, `nav` has a name |            |
| T2   | `navGroups` in the configuration with its checks; icons in `gato generate`      |            |
| T3   | Groups in the wide, narrow and phone sidebar                                    | T1, T2     |
| T4   | Skill `gato-extend`, router, documentation                                      | T3         |

`core` gets new minor versions, `gato-cli` one. No migration, no new dependency.

## Open questions

None. The owner accepted the recommendations on 2026-12-30, with one change in D3.
