# Dev console milestone 2: panel UI

Status: in progress (branch `fix/devtools-panel-ui`, one PR to main). Task mode: strict.
Source: milestone-1 feedback (2026-12-12). Previous milestone-2 PRs: #376 (entry fixes), #377 (Jobs tab).

**Versions:** `core` patch (the dev console files belong to the core manifest).

## 1. Database rows: selectable, details, wrapping

Cause: `client/tabs/database/index.tsx` renders plain `li` rows without selection or details; long SQL can
be clipped because a flex ancestor lacks `min-w-0`.

Fix: keep `DatabaseTab` (it mixes `query` and `tenant-scope` and has the N+1 and refused badges) and add
the selection and details pane the `EntryBrowser` tabs have: clicking or pressing Enter/Space on a row
selects it; the details show, for a `query`, the full SQL in a wrapping `<pre>`, the duration, the target
and the params when recorded; for a `tenant-scope` entry the model, operation, outcome and reason. Rows
wrap long SQL instead of overflowing horizontally.

### Behaviors

1. A query row is a button-like element (`role="button"` or a `button`) with `aria-pressed`/selected
   state; clicking it shows a details region containing the full SQL text `SELECT "User"."id" FROM "User"
   WHERE "User"."organizationId" = $1` exactly once.
2. Keyboard: focus a row and press Enter → the same details.
3. Details of a query show the duration (`12 ms` for `durationMs: 12`) and the target; params
   `["org-1"]` appear when recorded; no params section when absent.
4. A `tenant-scope` row's details show model `Member`, operation `findMany`, outcome and reason.
5. The N+1 hint and the refused badge still render as before (existing tests stay green).
6. Before selecting anything the details pane shows the existing "select an entry" message (en and pl).
7. The row text container has a wrapping class (`break-all` or `wrap-anywhere`) and its flex parent `min-w-0`.

### Mutations to kill

Details showing another row; the params section rendered when params are missing; keyboard activation
removed; the tenant-scope details falling back to the query layout.

## 2. Default panel height

Fix: `DEFAULT_PANEL_HEIGHT_RATIO` 0.33 → 0.5 (`contracts/layout.ts`). Persisted heights are untouched;
clamps stay (min 120 px, max 0.9 of the viewport).

### Behaviors

1. `defaultPanelHeight(800)` → `400`; `defaultPanelHeight(1000)` → `500`.
2. A stored height of `300` still wins over the default.
3. With a 200 px viewport the default is clamped to the minimum `120`.

## 3. Mouse resize works (e2e)

Fix: none expected in code; add the missing e2e. If the drag does not register, find the real cause
(the handle half outside the panel, an overlay over it) and fix it in `panel.tsx`.

### Behaviors

1. `e2e/dev-console.spec.ts`: open the console, take the separator (`role="separator"`, localized name),
   drag its centre 150 px up with `mouse.down`, `mouse.move(..., { steps: 10 })`, `mouse.up` → the panel
   is 150 px (±4) taller; drag down 100 px → 100 px (±4) shorter.
2. After a reload the dragged height is kept (persisted setting).
3. The existing default-height e2e expects 0.5 of the viewport.

## 4. The Next dev indicator does not cover the panel

Fix: while the panel is open, the dev console lifts Next's dev indicator (`nextjs-portal`) by
`var(--gato-devtools-height)` with a style the console injects and removes; nothing in `next.config.ts`
changes (it ships to projects). Dev only; the console is stripped from production builds.

### Behaviors

1. Opening the panel adds one style element (stable id) whose CSS lifts `nextjs-portal` by
   `var(--gato-devtools-height)`; closing the panel removes it; opening twice never adds a second one.
2. e2e (dev server): with the panel open, the bounding box of `nextjs-portal`'s indicator (if Next renders
   one) does not intersect the panel's bounding box. Skip with a reason if Next renders no indicator.

### Mutations to kill

The style left in place after closing; a duplicate style element; the offset using a fixed value instead
of the variable.

## Gates

`npm run verify`, the `dev-console` Playwright project (`npm run test:e2e` path used by `e2e-dev-console.yml`),
`check:devtools-stripped`, `npm run test:mutation:task` on the changed source files (one pass at the end),
screenshots once before the owner's review (skill `gato-ui-screenshots`, English pages).
