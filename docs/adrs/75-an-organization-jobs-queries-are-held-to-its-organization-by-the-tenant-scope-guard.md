# ADR-75: An organization job's queries are held to its organization by the tenant-scope guard

**Status:** Accepted (amended 2026-12-22: the guard refuses raw SQL in an organization job, see the amendment)
**Date:** 2026-12-04
**Decided by:** Patryk (jobs module spec, decision 17.1/8), written up by an agent

## Context

[ADR-51](51-the-runtime-tenant-guard-throws-member-and-invitation-are-outside-it-and-without-tenant-scope-is-the-only-exit.md)
makes the runtime guard throw on a query without an organization filter on a model that has `organizationId`. It checks
that a filter is present, not whose it is. In a request that is enough, because the handler gets the organization from
`getOrgContext()`. A job handler has no session: it receives an organization id in the envelope and runs services that
may take any `organizationId` argument, so a bug that passes another organization's id (a loop variable, a payload key,
a cached value) reads or writes across tenants and the guard stays silent.

## Decision

- **The organization lives in the envelope only.** The payload schema cannot declare `organizationId`, and the origin
  comes from an `OrgContext`, from an event, or from a dispatcher's explicit fan-out (a system job reads the organization ids
  and calls `enqueueJob` with an organization origin for each).
- **The consumer runs an organization job's handler inside `runInOrganizationScope(organizationId, fn)`**
  (`src/shared/lib/tenant-scope/organization-scope.ts`), an `AsyncLocalStorage` scope shared through `globalThis` like the
  bypass store, because the production server bundles the module into several chunks. A scope cannot be switched to
  another organization inside a job.
- **While the scope is set the guard checks the value.** On every query on a tenant-scoped model, `where.organizationId`
  (or `data.organizationId` on create, every element on `createMany`) must be the scope's id, as a string,
  `{ equals: id }` or `{ in: [id] }`. Another id, an `in` list with any other id, `not`, a missing filter, or a nested
  write that targets another organization's row throws `TenantScopeError("<model>.<operation> outside job
organization")`.
- **No exit inside the scope.** `withoutTenantScope` called inside an organization scope throws ("withoutTenantScope is
  not allowed in an organization job"): an organization job never reads across organizations. Cross-organization work
  is a `system` job (no organization, no scope) that dispatches one organization job per organization, or, for a query
  that genuinely spans organizations, uses `withoutTenantScope(reason, fn)` in the system job.
- **Outside a job, behaviour is unchanged.** Requests do not set the scope; adopting it there is a possible follow-up.
- **A missing organization is a quiet skip.** Before an organization job's handler runs, the consumer checks that the
  organization still exists; if not it logs at `info`, completes the job without running the handler and emits no
  `jobs.failed`.
- **Service mode** belongs to the operation that enqueued the job: the command already confirmed it, and the job carries
  `serviceMode: true` in its origin so audit rows written by the job record it.

## Rejected alternatives

- Trusting handlers to filter correctly: the guard exists because that does not hold; a job is the place where an
  organization id arrives from data instead of from the session.
- A Prisma extension that adds the filter: ADR-07 rejects it; the filter stays explicit and the guard verifies it.
- Giving jobs a session: there is none in the worker, and the session helpers are throwing stubs there (ADR-73).

## Consequences

- A service a job calls takes `organizationId` as an argument and filters by it. A query in `services/queries/` that
  starts with `getOrgContext()` cannot be reused from a job; split an inner function with an explicit organization
  and let the query wrap it.
- Raw SQL does not belong in an organization job; the guard refuses it (see the amendment below).
- A handler that needs data of other organizations is a design smell: make it a system job that dispatches.

## Amendment: raw SQL

2026-12-22, with [ADR-106](106-outbound-webhooks-deliver-opted-in-organization-events-signed-in-the-standard-webhooks-format-from-the-worker-through-an-outbound-guard.md).

- **The guard refuses raw SQL in an organization job.** `$queryRaw`, `$executeRaw`, `$queryRawUnsafe` and
  `$executeRawUnsafe` throw `TenantScopeError` inside the scope, also in a transaction, because the guard cannot tell
  which organization a raw query touches. This replaces the first version of this ADR, which left raw SQL uncovered.
- **The only exception is `lockForOrganization(tx, organizationId, name)`**
  (`src/shared/lib/tenant-scope/organization-lock.ts`), an advisory lock held until the transaction ends. The guard
  lets through only that exact statement for the job's own organization, and runs its own copy of it.
- **Outside an organization job raw SQL is still not checked**, in a request or in a system job.

## Enforcement

- `src/shared/lib/tenant-scope/__tests__/` (`organization-scope*.test.ts`, `organization-scope.integration.test.ts`,
  `tenant-scope-shared-store.test.ts`): the value check for every filter shape, nested writes, `createMany`, and the
  `withoutTenantScope` refusal. `src/shared/lib/tenant-scope/` is on the mutation gate's critical list.
- Raw SQL: `organization-scope-model.test.ts`, `organization-lock.test.ts` and `organization-scope.integration.test.ts` in
  the same directory.
- `src/features/jobs/runtime/__tests__/consumer.integration.test.ts`: the handler runs inside the scope and a deleted
  organization is skipped.

## Sources

- Spec `docs/specs/2026-11-28-jobs-module.md` sections 8.2, 9.1 to 9.3 (decision 17.1/8).
- Plan `docs/plans/2026-11-28-tenant-scope-organization-jobs-hardening.md`.
