# Dev console: page attribution and entry ordering

Two defects found after the dev console release (GatoJS 0.105.0). Task mode: strict (GatoJS repository), lean run.

## Problem 1: "This page only" empties every tab

Under `npm run dev` every recorded entry has `page: null`, so the "This page only" setting
(`filterEntries` in `src/features/devtools/contracts/entry-store.ts`) hides everything.

- `src/features/devtools/services/telemetry.ts` `record()` inserts request entries with a hard-coded `page: null`.
- Sink entries (`src/features/devtools/services/sink.ts`, `attribution.ts`) take `pageOfRequest(traceId)`, which
  `request-pages.ts` fills in `onStart` of the root span from `pageOfRootSpan(span.attributes)`
  (`url.path` → `http.target` without query → `next.route`). Under Next 16.5 dev the root span's attributes at
  `onStart` evidently carry none of those keys, so the page stays `null`.

The implementer must confirm against a real root span in `npm run dev` which attributes and span name are present at
`onStart` and at `onEnd` (temporary logging, removed before commit), then make both paths fill the page.

### Behaviors

1. `pageOfRootSpan({ "url.path": "/en/users" }, "GET")` → `"/en/users"` (existing priority kept).
2. `pageOfRootSpan({}, "GET /en/users")` → `"/en/users"`: with no usable attribute, the path comes from a span name of
   the form `<METHOD> <path>`.
3. `pageOfRootSpan({}, "GET /en/users?tab=all")` → `"/en/users"` (query dropped).
4. `pageOfRootSpan({}, "GET")` → `null`; `pageOfRootSpan({}, "render route (app) /[locale]/users")` → `null`
   (a name that is not `<METHOD> <path starting with />` gives no page).
5. Telemetry: a finished root span with attributes `{ "url.path": "/en/users" }` produces a `request` entry whose
   `page` is `"/en/users"` (not `null`).
6. Telemetry: a root span whose attributes are empty at `onStart` but whose name is `"GET /en/users"` makes a sink
   entry recorded during that request (same trace id) carry `page: "/en/users"`.
7. If the page is only known at `onEnd` (attributes set after start), the `request` entry still gets it from the end
   attributes.
8. E2E (`e2e/dev-console.spec.ts`, dev server): with "This page only" turned on in the Settings tab, on `/en/users`
   the Requests tab lists `GET /en/users` and does not list a request made on `/en/dashboard`.

## Problem 2: a polled client can skip an entry for good

`collector.reserve()` hands out a seq at record time. Sink entries insert that seq later (after async attribution and
the previous insert); request entries from telemetry reserve and insert synchronously. `GET /api/gato/devtools/entries`
does not wait for `collector.settled()`. A poll can therefore return seq 2 while seq 1 is still pending; the client's
cursor (`since = 2`) then never asks for seq 1 again.

Fix in the collector, so both the stream and the entries route are covered: reads return only entries below the
lowest seq that is reserved but not yet inserted (a watermark). A reservation that will never be inserted must be
released so the watermark cannot stall.

### Behaviors

9. Reserve 1 (not inserted), reserve 2 and insert 2 → `entriesFor(session, { since: 0 })` returns no entries.
10. Then insert 1 → `entriesFor(session, { since: 0 })` returns seqs `[1, 2]`; a poll with `since: 0` after that returns
    each exactly once.
11. Reserve 1, reserve 2, insert 2, release 1 without inserting (`collector.release(1)` or the name the implementer
    picks, used by the sink when its insert fails) → `entriesFor(session, { since: 0 })` returns `[2]`.
12. Sink: `record("event", …)` with a deferred attribution, then a telemetry request entry inserted → a read before
    the attribution resolves returns neither; after it resolves and `await collector.settled()` the read returns the
    event (seq 1) and the request (seq 2), in that order.
13. Sink: when the insert for a reserved seq throws, later entries are still returned (the seq is released).
14. The stream route keeps delivering entries in seq order with no gaps or duplicates (existing stream tests stay green).

## Mutations to kill

- `pageOfRootSpan`: dropping the span-name fallback; accepting a name without a leading `/` in the path; keeping the
  query string.
- Telemetry: `page: null` restored in `record()`; using start attributes only (behavior 7).
- Collector: returning entries at or above the watermark; never advancing the watermark after release; off-by-one
  (`<=` vs `<`) at the watermark.
- Sink: not releasing the seq on a failed insert.

## Out of scope

Request-entry naming of server actions, Slots grouping, Database row details, `[TRUNCATED]` entries in tabs
(milestone 2).
