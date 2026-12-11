# Release note: the dev console (squash body for `feat(devtools)`, `feat(gato-cli)`)

GatoJS releases are cut by semantic-release from the squash commits (ADR-54), so this text is the body of the squash merge of `feat/devtools` into `main` and the source for the GitHub release. Versions are bumped once, in that pull request (ADR-87): `core` 0.62.6 to 0.63.0, `gato-cli` 0.26.0 to 0.27.0 (with `create-gato-app` 0.4.10 to 0.4.11, pinned to it), `gatoFormat` 14 to 15. The `jobs` module is unchanged here; its minor comes with the Jobs tab (milestone 2).

## What changed

- New core module `devtools`, the development console: commands with their steps, events and subscribers, the organization context and guard state, permission checks, SQL with N+1 and slow-query hints, tenant-scope refusals, requests, logs, modules, slots and overrides; a shortcut (`Alt+Shift+G`) and a pop-out window. It is on only in a development server with `TARGET_ENV=local`. See `docs/21-dev-console.md` and ADR-79.
- New variables: `GATO_DEVTOOLS` (`true` or `false`; unset means on for `TARGET_ENV=local`) and `GATO_DEVTOOLS_SQL_PARAMS` (default `false`). Both are in `.env.example`; no `.env` change is needed.
- A production build replaces the console's client with a stub, and `npm run check:devtools-stripped` runs after every `npm run build` (`postbuild`) and fails it if any console code or marker remains. Every `/api/gato/devtools/*` route and `/gato-devtools` answer `404` in a built server.
- Modules can add console tabs from `src/features/<x>/devtools.ts` (`defineDevtoolsTab`, experimental). `gato generate` writes `src/devtools.generated.ts`; `gato-cli` detects it, and `gatoFormat` is now 15. `EXTENSION_POINTS.md` has a "Dev console tabs" section.
- The jobs registry check now also flags the keys `hashedKey`, `privateKey` and `api-key` (the shared redaction list in `src/shared/lib/redaction/`).
- Core probes (`devtoolsProbe.record`) sit in commands, the event bus, the tenant-scope guard, context and permission checks, slots and overrides; with no console attached they do nothing.

## Upgrade notes

- Run `gato update <version>` as usual; `next.config.ts` gains a phase function that adds the production aliases, so an ejected copy needs the same change.
- Nothing to do in production images: the console is absent from them.
