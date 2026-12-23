# ADR-51: The runtime organization guard throws; `Member` and `Invitation` are outside it; `withoutTenantScope` is the only exit

**Status:** Accepted (amended 2026-12-23 by [ADR-110](110-a-request-runs-in-the-scope-of-its-organization-and-the-tenant-guard-refuses-queries-that-leave-it.md): inside a request scope the guard checks more, see the amendment)
**Date:** 2026-11-21
**Decided by:** Patryk with an agent (the Ragen harness research: the harness spec, §4); the plan executor (Task 2: the model list from `Prisma.ModelName` and `Prisma.<Model>ScalarFieldEnum`, `guardTenantQuery` with an injected `isScoped` for core tests without module models, a `{ id, organizationId }` filter on the `lastUsedAt` write instead of an exemption)

## Context

[ADR-07](07-domain-queries-filter-by-organization-id-from-get-org-context.md) requires an explicit `organizationId` filter in every domain query, but a missing filter gave no error, only a data leak. `src/__tests__/server-entrypoints-guard.test.ts` is syntactic and checks the session guard, not the filter. Only an isolation test the author added themselves caught the gap. Ragen has a Prisma extension that warns on a query with no organization filter (`docs/tenant-scope-guard.md`, ADR-23). It started with warnings because it had about 200 places with no audit. GatoJS had a dozen queries on domain models, and all but two filtered by `organizationId`.

## Decision

- `src/shared/lib/prisma.ts` exports a client with the `tenantScopeExtension` extension (`query.$allModels.$allOperations`, `src/shared/lib/tenant-scope/`). The same client goes to better-auth's `prismaAdapter`.
- The guard covers every model with a scalar `organizationId` field except `Member` and `Invitation`. The list is computed by `findTenantScopedModels` from the generated client (`Prisma.ModelName` and `Prisma.<Model>ScalarFieldEnum`), not from a manual map, because a module does not edit core files ([ADR-03](03-modules-never-edit-the-core-they-are-seen-through-generated-files-and-regions.md)). A new model of a module or a project feature with `organizationId` is covered with no core change.
- A query on a covered model with no organization filter throws `TenantScopeError` (`name = "TenantScopeError"`, fields `model` and `operation`) and does not reach the database, in dev, tests and production. What counts as a filter is described in `docs/specs/2026-11-21-harness-from-ragen-design.md` §4 (after Ragen: a pinned value, a compound selector, an `AND` element, `OR` with a filter in every branch; `NOT`, a relation filter, `{ not }`, `{ notIn }` and `{ in: [] }` do not count).
- `withoutTenantScope(reason, fn)` runs `fn` with an exemption in `AsyncLocalStorage`. `reason` is a non-empty string. Each query with no filter inside `fn` writes `logger.debug` with the model, operation and reason. The exemption works when nested and ends with `fn`, also after an error. Later work added an organization-scope check for background jobs on the same store ([the tenant-scope plans](../plans/2026-11-27-tenant-scope-shared-store.md)).
- Two places have the exemption, because the organization is unknown before the read: `authenticateApiKey` (a read by `hashedKey`) and `readUploadForDownload` (a read by `id` before the visibility check).

## Rejected alternatives

- A warning instead of an error, as in Ragen: GatoJS starts from a clean state, and an error stops a mistake in the first integration test or e2e. A warning is easy to miss in log output, and production logs only reach a collector when stdout or an endpoint is collected ([ADR-96](96-logs-go-to-stdout-are-redacted-once-and-modules-add-sinks.md)).
- Automatically adding `organizationId` from the context: the extension would have to know the session, and better-auth queries, hooks and API key routes have no `getOrgContext()`. Already rejected in [ADR-07](07-domain-queries-filter-by-organization-id-from-get-org-context.md).
- `Member` and `Invitation` in the guard: the better-auth adapter reads them by `id`, `userId` and email, and the core reads one account's memberships across all organizations. The exemption would be needed in most queries on those tables.
- A manual map of models covered by the guard in the core: every module with a new model would have to edit a core file.
- A separate client without the extension for tests: integration tests check production code on the same client; state assertions independent of organization use `withoutTenantScope("test assertion", …)`.

## Consequences

- A query with no filter on `ApiKey`, `AuditLog`, `Upload` or a project feature model ends in an exception. A command with `handleCommandError` then returns the default message and writes `logger.error`.
- Raw SQL, queries through a nested relation (`include`, a relation `select`, a nested write from a parent model), `Member` and `Invitation` stay outside the guard.
- The guard does not check that the filter points at the active organization. An isolation test with two organizations stays mandatory ([ADR-07](07-domain-queries-filter-by-organization-id-from-get-org-context.md)).
- The core has no model covered by the guard, so core tests check `guardTenantQuery` with an injected `isScoped`, and the tests of `isTenantScoped("ApiKey" | "AuditLog" | "Upload")` and the test on a real database live in module directories.

## Amendment: the request scope

2026-12-23, with [ADR-110](110-a-request-runs-in-the-scope-of-its-organization-and-the-tenant-guard-refuses-queries-that-leave-it.md). Outside a scope this ADR stays as it is.

- **Inside a request scope the guard also checks what this ADR left out:** the organization the filter names, nested reads and writes, `Member`, `Invitation` and raw SQL. With `security.requestTenantGuard: "warn"` it logs these cases instead of refusing them. In an organization job the same things are refused ([ADR-75](75-an-organization-jobs-queries-are-held-to-its-organization-by-the-tenant-scope-guard.md)).
- **better-auth has its own client,** `authPrisma`, with the check of this ADR and without the request scope. It no longer gets the same client as the rest of the code.
- **`withoutTenantScope` has more callers than the two above.** `grep -rn "withoutTenantScope(" src` lists them. The groups on 2026-12-23:

  | Why the code reads across organizations                   | Where                                                                                                                        |
  | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
  | The organization is not known before the read             | `authenticate-api-key.ts`, `read-upload.ts`, `signup-membership.ts`, `signup-decision.ts`, `default-organization-query.ts`   |
  | Account administration covers all organizations of a user | `last-admin-guard.ts`, `row-locks.ts`, `account-write.ts` in `src/features/users/services/commands/`                         |
  | The switcher lists all organizations of a user            | `switchable-organizations-query.ts`                                                                                          |
  | An event belongs to another organization                  | `impersonation-emit.ts`, `announce-removed-memberships.ts`                                                                   |
  | The jobs module works for all organizations               | `insert.ts`, `prune.ts` and `stats.ts` in `src/features/jobs/outbox/`, `organization-schedules.ts`, `jobs-overview-query.ts` |
  | Module setup looks for organizations that still need it   | `src/shared/lib/modules/setup.ts`                                                                                            |

## Enforcement

- A code guard: `guardTenantQuery` in `src/shared/lib/tenant-scope/tenant-scope-extension.ts` on every query through a model delegate.
- Tests in `npm run verify`: `src/shared/lib/tenant-scope/__tests__/` (filter rules on literals and `test.prop`, the extension rejecting without calling the query, the exemption, cleanup after an error) and `src/features/<module>/services/__tests__/tenant-scope-model.test.ts`.
- Integration tests (the `integration` job in `.github/workflows/ci.yml`): `src/features/api-keys/services/__tests__/tenant-scope-guard.integration.test.ts` and `src/shared/lib/tenant-scope/__tests__/sign-in.integration.test.ts` (sign-in through better-auth on the client with the guard).
- Mutation gate: `src/shared/lib/tenant-scope/` on the `critical` list ([ADR-26](26-mutation-testing-and-a-gate-for-critical-files.md)).
- An exemption only with a justified reason: the code checks that `reason` is non-empty; whether the reason is justified, only review.

## Sources

- [Ragen harness spec](../specs/2026-11-21-harness-from-ragen-design.md) §4; [plan](../plans/2026-11-21-harness-from-ragen.md), Task 2; `ragen-app/docs/tenant-scope-guard.md`, ADR-23 and `packages/platform-contracts/src/tenant-scope/` of Ragen as described in the spec.
