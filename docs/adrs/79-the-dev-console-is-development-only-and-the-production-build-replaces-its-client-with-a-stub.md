# ADR-79: The dev console is development-only, and the production build replaces its client with a stub

**Status:** Accepted
**Date:** 2026-12-11
**Decided by:** Patryk (dev console spec, section 13), written up by an agent

## Context

Developers building on GatoJS could not see what a request did: which commands ran and in which steps, which events fired and who
subscribed, which permission checks passed, which SQL ran and whether the tenant-scope guard refused one. The cost of a console that
leaks into a production build is high: client code and endpoints that show commands, context and SQL to anyone who finds them.
"Lazy" does not mean "not bundled" (lesson `a-lazy-import-in-the-client-registry-still-ships-to-the-browser`), so a runtime `if` in
the client is not a guard. The console also reads the current user's context and database activity, so it must show only the
requesting developer's own entries.

## Decision

The dev console is the core module `devtools` (`src/features/devtools/`), on only in a development server and absent from every
production build.

- **Switch.** `isDevtoolsEnabled()` is true when `NODE_ENV === "development"` (inlined by Next, so false in every `next build`), the
  module is enabled and `GATO_DEVTOOLS ?? TARGET_ENV === "local"`. `GATO_DEVTOOLS=false` turns it off for one developer;
  `modules.devtools.enabled: false` turns it off for the project. `GATO_DEVTOOLS_SQL_PARAMS=true` shows SQL parameters (off by default).
- **Client stripped at build.** Every client file is reachable only through `@/features/devtools/client`. For `PHASE_PRODUCTION_BUILD`
  `next.config.ts` aliases that specifier to `client/stub.tsx` (components that render `null`, marker `__GATO_DEVTOOLS_STUB__`).
  The `app.root` contribution also returns `null` unless `NODE_ENV === "development"`.
- **Proof.** `npm run check:devtools-stripped` (the `postbuild` script) scans `.next/static` and `.next/server` for the client marker
  `__GATO_DEVTOOLS_CLIENT__` and for non-stub client sources in source maps, and refuses to report a clean build when it finds no stub
  marker (a canary, as in ADR-66). The image build runs it too, because the `Dockerfile` builder stage runs `npm run build`.
- **Endpoints.** `src/app/api/gato/devtools/*` and the pop-out page `/gato-devtools` answer `404` unless the console is enabled;
  `guardDevtoolsRequest` also checks the `Host`, `Sec-Fetch-Site` and a cookie-bound session, sends no CORS headers and
  `Cache-Control: no-store`.
- **Probes.** Core seams call `devtoolsProbe.record(kind, build)` (`src/shared/lib/devtools/probe.ts`). With no sink installed it does
  nothing; a throwing sink or builder never reaches the caller. Nothing unredacted is stored: `src/shared/lib/redaction/` runs in
  the sink, before the buffer.
- **Whose data.** Per-session in-memory buffers keyed by an `HttpOnly` cookie; entries without the cookie are shown only to loopback
  requests, flagged unattributed.
- **Module tabs.** A module contributes tabs from `src/features/<x>/devtools.ts` (`defineDevtoolsTab`), generated into
  `src/devtools.generated.ts`, which only the stripped client entry imports. The extension point is `experimental`.
- **Database.** The console reads the database only in `guard-state` (suspension state and the active-admin count for the Context tab),
  through `getOrgContext()`; a test pins it as the single allow-listed Prisma read of the module.

Decisions made during implementation, beyond the plan:

- A request page is attributed from the root span's path, not from the referer.
- Console traffic under `/api/gato/devtools` is never recorded.
- Next 16.5 root spans carry no server-action id, so an action is grouped by the trace, not named by the span.
- A command's `durationMs` is the sum of its step durations (confirmed by the owner on 2026-12-11).
- When the buffer epoch changes (a dev server restart, `next.config.ts` edit), browser-recorded entries are kept.
- "Pause view" freezes what the panel shows; the stream and the buffer keep filling.
- A malformed entry is skipped, never thrown.
- The pop-out receives the app tab's browser entries over `BroadcastChannel("gato-devtools")`; a message from another epoch or with an
  unknown shape is dropped, and entries are redacted again on receipt.
- Vitest `testTimeout` is 15 s (20 s for integration), because the suite runs slowly under load next to other worktrees.
- The screenshots skill `gato-ui-screenshots` defaults to `/en`, and a project overrides it in `AGENTS.project.md`.

## Rejected alternatives

- A runtime flag in the client bundle (the open-mercato approach): the code and its strings ship to production, and one wrong flag opens it.
- A workspace package with export conditions: the project would own a package boundary for one module, and conditions resolve per
  bundler, so the proof would differ for Turbopack and webpack.
- Shadow DOM for the panel: isolates styles only; it does not change what is bundled.
- An iframe panel: needs its own route and document, and cannot share the app's selection or focus.
- A portal pop-out (a React portal into the pop-out window): the pop-out would depend on the opener staying alive; the pop-out has its
  own stream instead.
- Entries in the database: it would put request data, SQL and context into a store that outlives the dev server and that migrations,
  backups and tenant scope would have to cover.

## Consequences

- A project that wants the console on a deployed environment cannot get it from configuration; that needs a separate image (not
  planned).
- A module that adds a tab or a probe kind prefixes ids and kinds with its module key; a wrong prefix is a registry error or a dropped
  record.
- A new core seam that records to the console uses `devtoolsProbe.record` and goes through `src/shared/lib/redaction/`; both are on the
  mutation gate's `critical` list with the collector, the guard and the sink.
- Redaction is by key (`password`, `secret`, `token`, `apikey`, `authorization`, `cookie`, `session`, `privatekey`, `hashedkey`) and by
  value (environment secrets, URL credentials, JWT-shaped strings), with depth, length and size limits.

## Enforcement

- `scripts/check-devtools-stripped.ts` (`postbuild`, so also the `Dockerfile` builder stage) and its unit tests on fixture directories.
- Architecture tests allow one importer of `src/features/devtools/client/**` (`devtools-client-entry-only`) and name the module's single Prisma read (`devtools-reads-no-prisma`).
- The `404` of every route in a built server and the development-server flow are covered by the e2e task (T16).
- `src/features/devtools/services/` and `src/shared/lib/redaction/` are `critical` in `mutation-gate.json`.

## Sources

- `docs/specs/2026-11-29-dev-console.md`, `docs/plans/2026-12-04-dev-console.md`
- ADR-66 (canary check), ADR-68 (`app.root`), ADR-78 (`TARGET_ENV`), ADR-87 (integration branch), ADR-88 (command error codes)
- `docs/21-dev-console.md`, `docs/21b-dev-console-usage.md`
