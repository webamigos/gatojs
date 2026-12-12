# Dev console milestone 2: entry fixes

Status: in progress (branch `fix/devtools-entries`, one PR to main). Task mode: strict.
Source: milestone-1 feedback (2026-12-12). The Jobs tab (T18) is a separate PR, planned in
`docs/plans/2026-12-04-dev-console.md`.

**Versions:** `devtools` patch (follow how #373 bumped versions); `core` patch only if `src/shared/**` changes.

## 1. Slots tab repeats entries on every render

Cause: `src/shared/components/slot.tsx` records a `slot` entry on every render of `Slot`; `slotRows`
(`src/features/devtools/contracts/views/slots.ts`) maps every entry to a row.

Fix: dedupe in the view, not at record time (the collector is a shared ring buffer). One row per
(`requestId ?? page`, slot id) for `slot` entries and per (`requestId ?? page`, handle) for `override`
entries; the row is the entry with the highest `seq`. Row order stays as before for the kept rows.

### Behaviors

1. Three `slot` entries for slot `users.table.actions` with the same `requestId` `r1` and seq 1, 2, 3 → one
   row, built from seq 3.
2. The same slot id in requests `r1` and `r2` → two rows.
3. Two different slots in `r1` → two rows.
4. Entries without `requestId` dedupe by `page` (`/en/users` twice → one row; `/en/users` and `/en/account` → two).
5. Two `override` entries for handle `users.invite-dialog` in `r1` → one row; an `override` and a `slot` never merge.

### Mutations to kill

Key without the request (rows from two requests merged); keeping the first instead of the latest entry;
slot and override sharing a key.

## 2. Entries over 32 KB are dropped silently

Cause: `services/collector.ts` replaces `data` with the string `"[TRUNCATED]"`; views and
`entry-browser.tsx` keep only record-shaped data, so the entry disappears.

Fix: the collector stores `{ truncated: true, bytes: <serialized length>, preview: <first 200 characters
of the serialized, already redacted data> }` (shared type and an `isTruncatedData` guard next to the
entry kinds, inside devtools/shared devtools code). Every view and `EntryBrowser` render such an entry
as a row with a "truncated" badge and the preview instead of dropping it or reading missing fields.

### Behaviors

1. Data whose JSON is 40 000 bytes → stored data equals `{ truncated: true, bytes: 40000, preview: <first
   200 characters of that JSON> }` (literal expected values built from a fixed fixture string, not from
   production code).
2. Data of exactly 32 768 bytes is stored unchanged; 32 769 bytes is truncated (boundary).
3. The preview never contains a value the sink redacted (fixture with `password: "hunter2"` padded past the
   limit → preview contains `[REDACTED]`, never `hunter2`).
4. Commands, Events, Permissions (EntryBrowser), Slots and Requests each show a truncated entry as one row
   with the text "truncated" (en) / its Polish message (pl) and the preview; no tab throws.
5. The session budget still counts the stored (small) entry.

### Mutations to kill

Off-by-one at the limit; preview length other than 200; preview taken before redaction; a view filtering
truncated entries out again; missing pl message.

## 3. Server actions show only "POST /en/users"

Cause: `contracts/views/requests.ts` titles every request `${method} ${path}`; the action's hashed id is
only muted detail text.

Fix: for a request of type `action`, the title appends the `key` of the first `command` entry with the
same `requestId`: `POST /en/users · users.create`. Without such a command the title stays as today.

### Behaviors

1. Action request `r1` + command entry `{ key: "users.create" }` in `r1` → title `POST /en/users · users.create`.
2. Action request without a command in its request → `POST /en/users`.
3. A command from another request `r2` is never used.
4. Two commands in `r1` (`users.create`, then `audit.track`) → the first by `seq` (`users.create`).
5. A non-action request with a command keeps `GET /en/users`.

### Mutations to kill

Matching commands across requests; picking the last command; applying the suffix to page requests.

## 4. "context context" row in Requests

Cause: `requestChildren` rows for `context`, `slot` and `override` fall back to `entry.kind` both as the
label (`childLabel` default) and as the badge (no `requests.kinds.<kind>` message).

Fix: messages for `context`, `slot`, `override` in `client/messages/en.json` and `pl.json`; `childLabel`
returns the outcome for `context` (fallback: organization id), `data.slot` for `slot`, `data.handle` for
`override`.

### Behaviors

1. A `context` child with outcome `ok` → badge "Context" (en), label `ok`; never the text `context context`.
2. A `slot` child for `users.table.actions` → label `users.table.actions`; an `override` child for
   `users.invite-dialog` → label `users.invite-dialog`.
3. en and pl message files have the same `requests.kinds` keys.

### Mutations to kill

The default branch returning the kind again; a missing pl key.

## Gates

`npm run verify`, `npm run test:e2e` project `e2e-dev-console` stays green, `check:devtools-stripped`
(part of `postbuild`), `npm run test:mutation:task` on the changed files (one pass at the end, lean mode).
