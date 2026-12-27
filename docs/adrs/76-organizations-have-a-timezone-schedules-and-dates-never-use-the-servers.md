# ADR-76: Organizations have a timezone; schedules and dates never use the server's

**Status:** Accepted
**Date:** 2026-12-04
**Decided by:** Patryk (jobs module spec, decisions 17.1/3, 17.1/12 and 17.1/13), written up by an agent

## Context

"Every weekday at 08:00" and "created at" mean something different for each customer. A container's `TZ` is whatever
the base image says (`UTC` in ours), a developer's laptop differs from production, and a date formatted on the server
is wrong for the person reading it. BullMQ schedulers without a `tz` use the process timezone. GatoJS had no
timezone anywhere: audit log, API key and user dates were formatted with the viewer's browser or the server's.

## Decision

- **Organizations have a timezone.** `Organization.timezone String?` (core migration, declared to better-auth as an
  `additionalFields` entry with `input: false`, so `/organization/create` and `/organization/update` cannot set it).
  `null` means "the app default". The effective timezone is `resolveTimezone(organization.timezone, gatoConfig.timezone)`
  (`src/shared/lib/timezone/`): the organization's, else the top-level `timezone` of `src/gato.config.ts`, else `"UTC"`.
  A changed app default moves every organization that never chose one.
  `admin:create` gives the first organization the timezone of the computer that runs it, unless `src/gato.config.ts` sets
  one or the computer is in UTC. So a `timezone` added to the config later does not move that organization.
  `OrgContext` carries the effective `timezone`.
- **The app default is project configuration.** `timezone` is a top-level key of `src/gato.config.ts` (ADR-60), an IANA
  name or `"UTC"`, validated at import. It is top level, not under `jobs`, because date display uses it too and the core
  cannot depend on a `jobs` key.
- **Changing it is a command.** `organizations.update-timezone` (`defineCommand`, `access: "member"`, permission
  `organizations.manage-settings`, default roles `owner` and `admin`) goes through `runCommand`, so service mode asks
  for confirmation. An unchanged value succeeds without an event; otherwise it emits `organizations.timezone-changed`
  `{ previous, timezone }`, and `audit-logs` records `organization.timezone_changed`. The page is `/organization`.
- **Dates are shown in the organization's zone.** `formatDateTime(date, { timeZone, locale, style })`; server
  components pass `context.timezone`, client components read it from `TimezoneProvider`/`useTimezone()`. A date input
  that means a calendar day (API key expiry) is converted at the organization's midnight (`endOfDayInTimeZone`).
- **Schedules never use the container's timezone.** The worker resolves every app-wide schedule's timezone (a
  `gato.config.ts` override, the declaration, the config's `timezone`, then `"UTC"`) and always passes an explicit `tz`
  to BullMQ's `upsertJobScheduler`. A schedule with `timezone: "organization"` is not a BullMQ scheduler: a system job
  `jobs.organization-schedules-tick` runs every minute (UTC), and per organization claims the latest slot due in its
  effective timezone (`JobOrganizationSlot`, compare-and-set on `lastSlotAt`) and enqueues the organization job through
  the outbox in the same transaction. A slot is neither lost nor run twice; downtime is covered for at most 2 hours and
  missed slots are not back-filled.
- **DST.** A slot in the skipped spring hour does not fire that day; the repeated autumn hour fires once (the claim
  compares instants). Local times between 01:00 and 03:00 are best avoided.
- **A personal timezone is future work.** The shape kept: `User.timezone` overriding the organization's zone for display
  only, never for schedules; per [ADR-101](101-user-level-facts-are-user-scoped-events-and-account-audit-rows-self-service-writes-are-self-commands.md) it would emit no
  organization event.

## Rejected alternatives

- The server's or the container's `TZ`: differs between environments and is wrong for any customer elsewhere.
- A timezone only on schedules (`jobs.timezone` in the config, the first draft): dates elsewhere in the app would still
  use the browser or the server.
- A required column with a default of the app timezone copied into every row: an app default change would not reach
  organizations that never chose one.
- One BullMQ scheduler per organization per schedule: thousands of schedulers to reconcile when organizations are added,
  removed or change zone; the tick reads the slot table instead.

## Consequences

- New code never formats a date with `toLocaleString()` or the server's zone: use `formatDateTime` with the context's
  `timezone`.
- A job's `ctx.timezone` is the organization's effective timezone for organization jobs, and the schedule's resolved
  zone or the app default for system jobs. A memory-runtime test passes `timezone` explicitly.
- Existing displays (audit log, API keys, users, invitations) switch to the organization zone, each module with a
  version bump.

## Enforcement

- `src/shared/lib/timezone/__tests__/` (`timezone.test.ts`, `calendar-day-expiry.test.ts`) and
  `src/shared/lib/modules/__tests__/gato-config.test.ts`: resolution order, IANA validation, formatting, midnight
  conversion.
- `src/features/jobs/runtime/__tests__/schedules.test.ts` and `organization-schedules.test.ts` (with their integration
  tests): an explicit `tz` on every scheduler, slot computation across DST, the compare-and-set claim.

## Sources

- Spec `docs/specs/2026-11-28-jobs-module.md` sections 7.3, 8.5, 11.1 and 11.2 (decisions 17.1/3, 17.1/12, 17.1/13).
- [ADR-60](60-project-configuration-is-applied-by-the-generated-registries.md).
