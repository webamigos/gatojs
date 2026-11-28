# ADR-22: Service mode: a dialog in the UI and a confirmation enforced in the command

**Status:** Accepted
**Date:** 2026-10-27
**Decided by:** Jakub (decision 4 in the superadmin spec: a reminder dialog); the server-side enforcement is described in the spec section on the dialog, accepted together with the decisions

## Context

A superadmin in someone else's organization acts with owner permissions ([ADR-21](21-a-superadmin-enters-any-organization-one-at-a-time-with-no-aggregate-views.md)). Decision 4 requires a reminder before every change to that organization's data. A dialog alone is not enough: a component that does not use it skips the reminder silently and nobody notices.

## Decision

- **Service mode** is a superadmin in an organization they are not a member of (`serviceMode: true` in the context). The `(app)` layout then shows a bar "Service mode: <name>".
- **UI:** the UI calls commands on organization data through one shared mechanism, `useServiceModeAction().run` (`src/shared/components/service-mode/use-service-mode-action.tsx`). In service mode it opens a dialog before the command runs ("You are changing the data of organization <name> as the Web Amigos service.", with "Cancel" and "Change"). Features have no dialogs of their own.
- **Server:** the command receives a confirmation carrying the `organizationId` in a separate parameter and checks it with `assertServiceModeConfirmed` (`src/shared/lib/auth/service-mode.ts`) before the first Prisma access. Without a valid confirmation in service mode it returns an error.
- The full contract (signature, call order, behaviour outside service mode) is in `AGENTS.md`, "Data and organizations".

## Rejected alternatives

- A dialog only in the UI, with no check in the command (the superadmin spec: a component could skip it silently).
- The confirmation as a plain `serviceModeConfirmed: true` flag in the command input (a proposal in the superadmin spec). The code takes a separate parameter that carries the `organizationId` besides the flag, so a tab opened in service mode before an organization switch gets an error instead of changing another organization's data.
- A dialog of its own in each feature.

## Consequences

- The dialog is a reminder, not a safeguard: permissions are checked by the server.
- A command called straight from the UI, without `run`, fails in service mode, and no test catches it.
- Outside service mode `run` does not send an `organizationId`, so a tab opened in an organization the user is a member of, after switching to another member organization in a second tab, writes into the new organization without an error.
- Writes outside a server action (`fetch` to a route handler) take the confirmation from `requestConfirmation()` of the same hook and pass it to the server; `null` means "Cancel" ([ADR-44](44-uploads-use-purposes-public-or-organization-visibility-with-cache-control-and-revert-the-object-on-a-failed-record-write.md)).

## Enforcement

- A code guard: `assertServiceModeConfirmed` in every command.
- `src/shared/lib/auth/__tests__/service-mode.test.ts` (including property tests), `src/shared/components/service-mode/__tests__/` (`use-service-mode-action.test.tsx`, `service-mode-banner.test.tsx`, `service-mode-provider.test.tsx`), `src/features/users/services/commands/__tests__/invite-user-command.test.ts`, `src/app/[locale]/(app)/__tests__/layout.test.tsx` (the bar).
- The `assertServiceModeConfirmed` call before Prisma in `"use server"` actions: `src/__tests__/server-entrypoints-guard.test.ts` ([ADR-24](24-an-architecture-test-guards-session-and-service-mode-checks-in-server-entry-points.md)).
- Calling commands from the UI through `run`: convention only.

## Sources

- The superadmin spec (decision 4, section "Service mode dialog"; [plan](../plans/2026-10-27-wa-kit-superadmin.md)); `AGENTS.md` and `CLAUDE.md`, "Data and organizations"; commit `a81b392`.
