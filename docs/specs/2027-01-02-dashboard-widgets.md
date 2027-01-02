# Dashboard with widgets: spec

Date: 2027-01-02 · Status: draft

The dashboard is the first page after sign-in and it is almost empty. A module can add a section to it, but everyone with the same role sees the same sections in the same order. A salesperson wants their follow-ups on top, an owner wants revenue, and nobody can arrange that today without code.

## Goals

1. A module or a project describes a widget in one place: name, permission, sizes, settings, component.
2. A person chooses their widgets, their order, size and settings. The layout is separate in every organization.
3. A person never gets a widget, its name in the picker or its data without the permission for it. Losing the permission works at once.
4. An organization sets the starting layout for everyone or for a role, and can pin a widget.
5. One slow or broken widget does not stop the others.
6. Sections that modules and projects already add keep working.

## Non-goals

- A builder where a person picks data, filters and a chart. See D9.
- Free placement on a grid with x and y, overlapping widgets, several dashboards per person.
- Live data pushed to the page.
- Public or shared dashboards, a dashboard in an email or a PDF.
- Counting the data. A query of the feature does it.

## Current state

| Claim                                           | Status   | Evidence or correction                                                                                          |
| ----------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------- |
| The dashboard is a separate module              | wrong    | It is a part of the core: no `gato/modules/dashboard.json`, its files belong to the core in `.gato/state.json`  |
| A module can add a section to the dashboard     | verified | Slot `dashboard.sections`, marked `stable`, in `src/features/dashboard/slots.ts`                                |
| A section can be limited to roles               | verified | `roles` in `defineContribution`; `roleAllows` in `src/shared/lib/modules/slots.ts` compares built-in roles only |
| A section can be limited to a permission        | wrong    | There is no such field. A section calls `can()` in its component and returns nothing                            |
| A global admin passes the check of roles        | verified | `roleAllows` and `decideModuleAccess` return true for a global admin                                            |
| A project can hide or reorder sections          | verified | `modules.dashboard.slots` in `src/gato.config.ts`; the same for everyone                                        |
| A broken section does not break the page        | verified | `SlotErrorBoundary` in `src/shared/components/slot.tsx`, but the person sees nothing, not an error              |
| Each section loads on its own                   | verified | `Suspense` around each one, with an empty fallback, so the page jumps                                           |
| Settings of a person are stored in the database | wrong    | The sidebar and visible columns of tables use cookies of one browser                                            |
| A record can belong to a membership             | verified | `Member` has `@@unique([organizationId, userId])`, so a relation with `onDelete: Cascade` can use it            |
| The generator can read one more file per module | verified | `packages/gato-cli/src/generate/index.ts` does it for `slots.ts`, `jobs.ts`, `devtools.ts` and others           |
| Charts for widgets exist                        | verified | Module `charts`: `StatTile`, `TimeChart`, `BarList`, `PeriodFilter`                                             |
| There is a library for dragging in the project  | wrong    | None in `package.json`                                                                                          |
| `@dnd-kit/core` is an active library            | wrong    | The last release, 6.3.1, is from December 2024; its successor `@dnd-kit/react` is at 0.5 (npm, 2027-01-02)      |

## Decisions

### D1. A new module or the core dashboard?

- (a) extend the core dashboard;
- (b) a new module `widgets`.

Recommendation: (a). Every project has the page, and every module must be able to offer a widget without requiring another module. A project without widgets has an almost empty page, as today.

### D2. How is a widget described?

A file `src/features/<x>/widgets.ts`, read by `npx gato generate`:

```ts
export const widgets = [
  defineWidget({
    id: "contacts.follow-ups",
    titleKey: "contacts.widget-follow-ups",
    descriptionKey: "contacts.widget-follow-ups-description",
    permission: "contacts.view",
    sizes: ["small", "medium"],
    settings: { period: periodSetting({ default: "30-days" }) },
    component: () => import("./components/follow-ups-widget"),
  }),
];
```

`permission` is required by the type. A widget for everyone writes `everyone: "<reason>"` instead, so a missing permission is never an accident. The id starts with the key of the module; the generator refuses a duplicate.

The component is a server component. It gets `{ settings, size }` and nothing about the person; its query takes the context from `getOrgContext()`, as on every page.

### D3. Who sees what?

The server decides, on every display, before it loads the component:

1. the module is on and the person has access to it;
2. the person has the permission of the widget.

A widget that fails is not in the page, not in the picker and not in the data sent to the browser. A saved layout keeps its place, so it returns when the permission returns. A layout never grants access: pinning a widget for a role without the permission shows nothing to that role, and the settings screen says so.

The permission decides about the widget, not about rows. The query of the widget must filter by organization and use the data scope itself, as every query, so two people can see different numbers in one widget. A widget whose query skips that shows too much to everyone who has the permission.

### D4. Which settings can a widget have?

Two kinds at the start: a period and a choice from a list. Each has a default. The server checks saved settings on every display; a value that no longer exists becomes the default, without an error.

One widget can be added more than once when it says `repeatable: true`, for example revenue for two periods.

No free text and no list of records as a setting: a saved id of a record would need its own check of access.

### D5. How is the layout stored?

Two core tables:

| Table              | Key                                                                     | Content                                    |
| ------------------ | ----------------------------------------------------------------------- | ------------------------------------------ |
| `DashboardLayout`  | organization + person, related to `Member`, removed with the membership | The list of widgets: id, size, settings    |
| `DashboardDefault` | organization + role, or no role for everyone                            | The same list, and `pinned` on each widget |

The list is one JSON value checked by a schema, at most 24 widgets. It is always read and saved whole, and nothing searches in it. Alternative: a row per widget. That gives more queries and a conflict on every move, without a gain.

An unknown widget id stays in the saved list and is skipped on display, so turning a module off and on does not lose the layout.

### D6. Which layout does a person see?

The first one that exists:

1. their own;
2. the default of their role;
3. the default of the organization;
4. `dashboard.defaultWidgets` in `src/gato.config.ts`;
5. the widgets they may see, in the order of their priority, at most 24. The rest waits in "Add widget".

Pinned widgets of the default come first also in an own layout; a person can change their settings only when the pin allows it, and cannot remove them.

A widget that arrives with a new module does not enter a saved layout by itself. The button "Add widget" shows that there is something new.

"Restore the default" removes the own layout.

### D7. How does a person arrange it?

A button "Customize" opens the editing mode: add, remove, size, settings, order. Nothing is saved until "Save".

Sizes are `small`, `medium` and `wide`: one, two and four columns of four on a computer. On a tablet there are two columns, on a phone one. The order is a list, so the phone shows the same order without a second layout.

Ordering: buttons "Move earlier" and "Move later" on every device, and dragging with a mouse as a shortcut, with the browser's own drag events.

- (a) buttons and native dragging, no library;
- (b) a library for dragging.

Recommendation: (a). The buttons are needed anyway for the keyboard, a screen reader and a phone. The known library has had no release for two years and its successor is before 1.0.

### D8. Who changes the defaults?

A new permission `dashboard.manage-defaults`, by default for the owner and the admin. The screen is in the settings of the organization: a default for everyone and for each role, with a preview of which widgets that role may see.

A change of a default is organization data, so it asks for confirmation in service mode. A superadmin in service mode has no membership: they see the default and cannot save an own layout. An own layout cannot be changed while impersonating; the person would find a different page without knowing why.

### D9. Can a person build a widget?

- (a) no, widgets come from code; a person chooses, arranges and sets them;
- (b) a builder: source, filters, kind of chart.

Recommendation: (a) for 1.0. A builder needs a description of all data with access to every field, and that is a product of its own. Settings cover the common need: the same widget for another period. A developer, or an AI agent with the skill `gato-new-module`, adds a widget in a project with one file. (b) can come later without changing D2, as one more widget.

### D10. States of a widget

- Loading: a frame with the title and the final height, so the page does not jump.
- Error: the title, one sentence and "Try again". The error goes to the log with the id of the widget.
- No data: a sentence of the widget itself.
- No widgets at all: a short text and "Add widget".

Each widget loads separately. Heavy numbers use the cache from `docs/specs/2027-01-02-cache.md`; the widget does not need to know about it.

### D11. What about `dashboard.sections`?

It stays and works as today, under the widgets. It is for content that a person must not remove, such as a notice. The documentation recommends a widget for everything else. The follow-ups card of `contacts` becomes a widget in phase 1, before anyone can save a layout, so nobody loses it.

Later a project or a module can turn a section into a widget too. The widget then names the section, `replaces: "<id of the section>"`, and is shown at the end of saved layouts that are older than the change, until the person removes it.

Removing the slot would break a point marked `stable`, for no gain.

### D12. Help for a developer

- `npx gato new widget <feature> <name>` creates the entry, component, messages and an access test.
- A test in the core checks that each widget has a permission or a reason, messages in every locale and at least one size.
- The dev console shows widgets of the page: shown, hidden and why, time of loading.
- The skill `gato-new-module` and the documentation get a chapter.

User-visible messages are i18n keys with text in `pl` and `en`.

## Phases

1. `defineWidget`, the generator, the check of access, display with the states from D10, defaults from `src/gato.config.ts`. The follow-ups widget. Useful without any table.
2. Own layout: table, editing mode, settings of a widget.
3. Defaults of the organization and roles, pinning.
4. More widgets: quotes waiting for an answer, one chart. `gato new widget`, dev console, documentation, an example.

Every phase has tests for: another organization, a person without the permission, a permission taken away after the layout was saved, a module turned off.

## Open questions

1. [open] **Only widgets from code at the start, without a builder (D9)?** Recommendation: yes. A builder is the largest part of the work and the hardest to keep safe.
2. [open] **May an admin pin a widget so that a person cannot remove it (D6)?** Recommendation: yes. A company can keep one important number or notice in front of everyone.
3. [open] **Is one dashboard per person and organization enough?** Recommendation: yes. Several dashboards with tabs can be added later; the table gets a name.
4. [open] **Ordering with buttons and simple dragging, without a library (D7)?** Recommendation: yes. It works on a phone and with a keyboard from the first day.
