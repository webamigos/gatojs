# ADR-42: Organization events (invitations, roles, members) are caught by better-auth hooks

**Status:** Partly superseded by [ADR-61](61-domain-events-run-subscribers-after-success.md): the better-auth hooks are now in the core (`eventsPlugin` in `src/shared/lib/auth/events-plugin.ts`, mapping in `src/shared/lib/auth/organization-events.ts`) and emit domain events, and `audit-logs` writes the same entries as a subscriber (`src/features/audit-logs/services/organization-audit-subscribers.ts`) and has no `auth.ts` any more. The sign-up and admin-invite event bullets are further superseded by [ADR-70](70-membership-events-come-from-the-actor-who-added-the-member.md). What stands: the scope of five entries, the previous role read before a change, and the organization taken from the endpoint response.
**Date:** 2026-10-29
**Decided by:** Jakub (plan 3 spec, §5, "Settled": the list of core events logged from the start); the author of the plan 3 spec ("My decisions": better-auth hooks instead of GatoJS commands, a superadmin's entry into an organization); the plan 3 executor (the choice of hooks, §10)

## Context

Invitations, role changes and member removal go through the endpoints of the better-auth `organization` plugin, not through GatoJS commands, so there was no place in core code to call `trackAudit`. The `audit-logs` module must not edit core files ([ADR-03](03-modules-never-edit-the-core-they-are-seen-through-generated-files-and-regions.md)).

## Decision

- At the time, `audit-logs` had its own better-auth plugin that the generator added to `authPlugins`. An `after` hook for the paths in `AUDITED_ORGANIZATION_PATHS` (`/organization/invite-member`, `/organization/cancel-invitation`, `/organization/accept-invitation`, `/organization/update-member-role`, `/organization/remove-member`) built an event and called `trackAudit`. A `before` hook for `/organization/update-member-role` read the member's previous role, so the entry carries the state before the change.
- Three events were called by core code directly: `invitation.accepted` on sign-up with an invitation, `member.invited` on an invitation from the "Users" page, and `organization.entered` when entering an organization (`enterOrganizationCommand` and `trackServiceModeEntry` in the `session.create.after` hook at sign-in).
- Today the hooks live in the core and emit domain events; subscribers write the entries ([ADR-61](61-domain-events-run-subscribers-after-success.md)).

## Rejected alternatives

None recorded. The spec also allowed `organizationHooks` or `databaseHooks`; the executor chose a plugin with path hooks limited to the paths on the list (commit `999e651`).

## Consequences

- A new endpoint of the `organization` plugin that changes membership is not audited until its path is added to the mapping in `src/shared/lib/auth/organization-events.ts`.
- A change of organization settings is not logged: the core has no such operation (plan 3 spec, §5).
- Without the `audit-logs` module nothing records these entries ([ADR-40](40-track-audit-works-without-the-module-and-a-sink-failure-never-stops-a-command.md)).

## Enforcement

`src/shared/lib/auth/__tests__/organization-events.test.ts`, `events-plugin.test.ts` and `events-plugin.integration.test.ts` (a real better-auth instance and database, the `integration` job in `.github/workflows/ci.yml`); the mutation gate covers `src/features/audit-logs/services/` and `src/shared/lib/events/`.

## Sources

- [Plan 3 spec](../specs/2026-10-28-wa-kit-plan-3-modules-design.md) §5 and §10; commits `9569cbc` and `999e651`; [ADR-61](61-domain-events-run-subscribers-after-success.md).
