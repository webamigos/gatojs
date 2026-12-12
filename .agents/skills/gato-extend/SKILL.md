---
name: gato-extend
description: Change how GatoJS behaves in a project without editing Gato files - find the extension point in `EXTENSION_POINTS.md` (project config, nav item, slot, component handle, event, queued subscriber, command hook, better-auth hook, permission, organization setup, job, schedule), and eject a file with a reason only when none fits. Use before editing a file owned by a GatoJS module, when the protect-gato-files hook blocks an edit, or when asked to change, hide, replace, disable, react to or block core behaviour. Triggers - "change the dashboard", "hide the menu item", "replace the invite dialog", "when a member is removed", "block deleting a file", "disable api keys", "zmień zachowanie rdzenia", "podmień komponent", "ukryj moduł".
---

# Extending GatoJS without editing Gato files

A Gato file has a content hash in `modules.*.files` of `.gato/state.json`; every `npm run gato -- update` replaces it, so an edit there is lost or conflicts with a security fix. Change behaviour from project files through the keys in `EXTENSION_POINTS.md`: it is generated from each module's `src/features/<x>/extension-points.json`, checked against the code by `src/__tests__/architecture/extension-points-exist.test.ts`, and lists every key with its module, label and one line of description. A missing extension point is a GatoJS bug, not a reason to edit the file.

## 1. Pick the point

| I want to… | Point | Where |
| --- | --- | --- |
| switch off a module, change who sees it | module key | `enabled: false` or `access` under modules.&lt;key&gt; in src/gato.config.ts |
| reorder or hide a menu item | nav item | modules.&lt;module&gt;.nav in src/gato.config.ts |
| change who holds a permission | permission | modules.&lt;module&gt;.permissions in src/gato.config.ts; in code `can(context, key)`, never a role comparison |
| show my component on a core page (dashboard, header, account, users table) | slot | `defineContribution` in `src/features/<x>/slots.ts` (server slot) or `src/features/<x>/client-slots.ts` (client slot); hide or reorder other contributions under modules.&lt;owner&gt;.slots |
| replace a core component, or wrap it to change its props | component handle | `defineComponentOverride` in `src/features/<x>/components.ts`, or modules.&lt;module&gt;.components in src/gato.config.ts |
| do something after a core operation | event | `defineSubscribers` in `src/features/<x>/subscribers.ts`; runs after success, a failure is logged and does not undo the operation |
| do something after a core operation, with retries | queued subscriber | `defineSubscribers` with `queued: { job, payload }` in `src/features/<x>/subscribers.ts`; the module requires `jobs` and the job is an organization job (https://docs.gatojs.com/modules/jobs) |
| react to a job that failed for good | event | a subscriber of `jobs.failed` (organization jobs only); delivered at least once, so key on `jobId` |
| run background work, or work on a schedule | job, schedule | `defineJobs` and `defineSchedules` in `src/features/<x>/jobs.ts`, enqueue with `enqueueJob` (pass `tx` to commit with your write); the project enables or moves a schedule under modules.&lt;module&gt;.schedules in src/gato.config.ts, the default timezone is its top-level `timezone` |
| stop a core command or change its input | command | a `before` hook in `src/features/<x>/command-hooks.ts` (`defineCommandHooks`): throw a domain error or return the changed input |
| stop or follow a better-auth endpoint (role change, member removal, accepted invitation) | better-auth path | a `before` or `after` hook in the module's `src/features/<x>/auth.ts` plugin |
| create data for every new organization | setup | `defineSetup` in `src/features/<x>/setup.ts` (idempotent); existing organizations: `npm run setup:organizations` |
| show my module's records in the dev console | dev console tab | `defineDevtoolsTab` in `src/features/<x>/devtools.ts`, records from `devtoolsProbe.record("<x>.<kind>", () => data)`; see "Dev console tabs" below |
| logo | branding | `branding.logo` in src/gato.config.ts |
| colours and fonts | seed file | `src/theme.css` (project-owned after `create`) |
| project rules for agents | companion file | `AGENTS.project.md` |

src/gato.config.ts is a project file (create it with `defineGatoConfig` from `src/shared/lib/modules/gato-config.ts`). It ships to the browser: plain data and lazy `import()` of client components only.

## 2. Rules

- Use only keys listed in `EXTENSION_POINTS.md`. A `stable` key changes only with a `gatoFormat` bump and a release note naming the old and new key; an `experimental` key can change in any release, so cover your use of it with a test.
- Name everything you add after your module: contribution, override, hook and subscriber ids, your events, commands and permissions are `<your-module>.<name>`.
- A wrong key fails loudly: `npm run typecheck` rejects it in `defineGatoConfig`, importing the registry throws, and the architecture tests name it. Fix the key; never silence the check.
- Your module's own points (its nav ids, slots, handles, events, commands, permissions) go into `src/features/<x>/extension-points.json` with `stability` and a one-line `description`; then `npm run gato -- generate`. Never edit `EXTENSION_POINTS.md` or `src/extension-points.generated.ts` by hand.
- Server code (Prisma, `getOrgContext()`) stays out of `module.ts`, `slots.ts`, `client-slots.ts`, `components.ts` and src/gato.config.ts; it belongs in `subscribers.ts`, `command-hooks.ts`, `setup.ts` or `services/`.
- A subscriber, hook or setup that touches data filters by the organization it receives, like any other query.
- **Subscribers, audit sinks and command hooks must not use Next or React: they also run in the worker** (events a job emits, `jobs.failed`, `trackAudit` in a job, commands a job runs). The same goes for `jobs.ts`, `events.ts`, `setup.ts`, `auth.ts`, `module.ts` and everything they import: no component, `next/*`, `next-intl` or `@/modules.generated`. Put shared logic in a plain `services/` file that both the UI and the subscriber import. The worker build and the architecture test `worker-graph-stays-next-free` name the file that breaks it.
- A job handler has no session: no `getOrgContext()`, `requireModuleAccess()`, `headers()` or `cookies()`. It uses `ctx.organizationId`, calls services that take `organizationId`, and must be safe to run twice (delivery is at least once). Details: https://docs.gatojs.com/modules/jobs.

## Dev console tabs

A module adds a tab to the development console from `src/features/<x>/devtools.ts`:
`export const devtoolsTabs = [defineDevtoolsTab({ id: "<x>.<name>", priority, label, kinds: ["<x>.<kind>"], component: () => import("./devtools/<name>-tab") })]`
(`defineDevtoolsTab` is in `@/features/devtools/contracts/devtools-tabs`). The component is a `"use client"` file with a default export
taking `{ entries, snapshot }`. Record with `devtoolsProbe.record("<x>.<kind>", () => data)` from `@/shared/lib/devtools/probe`
(`useDevtoolsRecordOnce` in client code); it does nothing without a console and a throw in the builder never reaches your code. Then
`npm run gato -- generate` writes `src/devtools.generated.ts`.

- Ids and kinds start with the module key; a wrong prefix, a duplicate id or a tab with no kinds fails the registry.
- Put the tab in `devtools.ts`, never in `client-slots.ts`: the client registry ships to production, `devtools.ts` is imported only
  by the generated file that the production build replaces with a stub.
- Record only what a developer needs; the sink redacts secrets by key and value but does not know your data.
- The point is `experimental`; the catalog is the "Dev console tabs" section of `EXTENSION_POINTS.md`.

## 3. None fits: eject and ask for a point

1. Check again: search `EXTENSION_POINTS.md` for the module, and read the module's docs on https://docs.gatojs.com.
2. Tell the user that no extension point covers the change and that ejecting makes the file theirs: `npm run gato -- update` then merges it three-way instead of replacing it.
3. With their agreement: `npm run gato -- eject <file> --reason "<what the project needs and why no point fits>"`, then make the smallest change. `npm run gato -- doctor --files` lists ejected and modified Gato files.
4. Draft an issue for `webamigos/gatojs`, titled `Extension point: <what>`: the behaviour the project needs, the ejected file and lines, the kind (slot, handle, event, command hook, config) and the key you would expect (`<module>.<name>`). Show the draft; file it only when the user says so.

Generated files (`src/modules.generated.ts`, `src/modules.client.generated.ts`, `src/extension-points.generated.ts`, `EXTENSION_POINTS.md`) and `gato:*` regions are never edited or ejected: change the manifest or the module files and run `npm run gato -- generate`.
