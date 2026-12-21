# Dev console layout: details in view, tabs aligned left (DEV-1100)

Task mode: strict (GatoJS repository). The files touched (`src/features/devtools/client/**`) are not on the critical list. One task, one PR into `main`.

## Why

The owner reported two things (and had reported the first one before):

1. In the Database tab with many SQL queries, clicking an entry near the bottom of the list leaves the right-hand pane empty in the visible area. The details render at the top of the pane, so you have to scroll back up to read them. The cause: `tabs/database/index.tsx:163` lays out list and details in a grid without a height limit. The grid grows with the list, so the panel body (`panel.tsx:323`, `overflow-auto`) scrolls as a whole and the details scroll away with it. `EntryBrowser` (`tabs/entry-browser.tsx:139`, used by Commands, Events and Permissions) already has `h-full min-h-0` and a scroll container per column. Check whether Requests, Logs and Mail have the same problem as Database.
2. DEV-1076 was meant to align the Context and Settings tabs to the left, but they are still centred, and so are Modules and Slots: `tabs/context/index.tsx:88` and `:146`, `tabs/settings-tab.tsx:59`, `tabs/modules/index.tsx:217` and `tabs/slots/index.tsx:34` all use `mx-auto w-full max-w-*`.

## Behaviors

1. Database tab, with at least 40 queries recorded so the list overflows: scroll the list to the bottom and click the last entry. The details region (`role="region"` named by `entries.details`, or the tab's details container) is in the viewport, and its top edge is inside the panel body. Checked in Playwright with `toBeInViewport()` in `e2e/dev-console.spec.ts`.
2. The same holds for every list-and-details tab that has a details pane: Commands, Events, Permissions, Database, and Requests, Logs and Mail if they show details. In each, the list and the details scroll independently, and the panel body itself doesn't scroll for these tabs. Unit check: the list container and the details container each have their own scroll (`overflow-auto`), and the shared grid has `h-full` and `min-h-0`.
3. Changing the selection scrolls the details pane back to its top (`scrollTop` → `0`), so a long entry read halfway down doesn't leave the next entry shown from its middle. Unit test (jsdom): set the details container's `scrollTop` to 200, select another entry, expect `0`.
4. Context, Settings, Modules and Slots: the content's left edge is within 24 px of the panel body's left edge, with the panel at 1280 px wide (Playwright, bounding boxes). The content keeps a maximum width for readability (`max-w-3xl` or similar); only the centring goes. No tab content wrapper in `src/features/devtools/client/tabs/` uses `mx-auto` (a unit test reads the rendered class names of those four tabs).
5. On mobile (390 px wide) nothing regresses: the existing dev console e2e tests still pass. DEV-1092 covers placing the details pane on mobile; it's out of scope here.
6. Changing the selection scrolls the newly selected row into the list's visible area with `scrollIntoView({ block: "nearest" })`, so in the single-column layout a details pane that grows after a click doesn't push the selected row out of view. Applies to Database and to `EntryBrowser` (Commands, Events, Permissions). Unit test (jsdom): stub `Element.prototype.scrollIntoView`, click a row, expect the call on that row button with `{ block: "nearest" }`; on first render with nothing selected, no call.

## Out of scope

- The mobile placement of the details pane (DEV-1092).
- Any change to what the tabs record or show.

## Gates

`npm run verify`; the e2e tests for the dev console (`npm run test:e2e -- e2e/dev-console.spec.ts` if the stack allows, otherwise run by CI); `gato-code-review`; screenshots with `gato-ui-screenshots` (the Database tab with a lower entry selected; Context, Settings, Modules and Slots; light and dark, desktop and mobile).
