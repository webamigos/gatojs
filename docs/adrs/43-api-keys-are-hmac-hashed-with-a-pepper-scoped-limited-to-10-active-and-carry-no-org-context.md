# ADR-43: API keys: HMAC with `API_KEY_PEPPER`, scopes, a limit of 10 active keys, no `OrgContext`, an explicit organization filter

**Status:** Accepted
**Date:** 2026-10-29
**Decided by:** Jakub (plan 3 spec, §6, "Settled": an organization's key, scopes, format, HMAC with a pepper, the limit, codes 401/403, service mode); the author of the plan 3 spec ("My decisions": a pepper required in production, no `OrgContext`, an example route, comparison by looking up a unique hash); fixes from the review of PR #7 (commits `946e66d`, `97067f4`, `d2cf343`)

## Context

An external system (an AI agent, an integration) calls the app's API with no user session. The key must keep working after the person who created it leaves, must not be readable from the database or shown twice, and a route must not return another organization's data.

## Decision

- A key belongs to an organization. It looks like `<slug_with_underscores>_live_<32 bytes base64url>` (`generateApiKey` in `src/features/api-keys/services/api-key-secret.ts`). The database stores a prefix for display and an HMAC-SHA256 of the key with the secret `API_KEY_PEPPER` (`hashedKey`, unique). The full key is shown once, after creation.
- `authenticateApiKey(request, scope)` (`src/features/api-keys/services/authenticate-api-key.ts`) reads the header `Authorization: Bearer <key>` and looks the record up by hash (no comparison in JS). Results: a missing or bad header → 401 `missing`; no record → 401 `invalid`; revoked → 401 `revoked`; expired → 401 `expired`; no scope → 403 `scope`. Scopes of a key that no module declares ([ADR-39](39-modules-plug-in-through-declarations-and-core-entry-points.md)) are skipped. `lastUsedAt` is written without waiting for the result.
- Success gives an `ApiKeyContext` `{ organizationId, apiKeyId, scopes }`, not an `OrgContext`: a route does not call `getOrgContext()` and filters data explicitly by the `organizationId` of the key context. Example: `GET /api/v1/organization` with scope `organization:read`, with `Cache-Control: no-store`.
- Creating, revoking and deleting keys are commands with the service-mode contract ([ADR-22](22-service-mode-confirms-in-a-dialog-and-again-in-the-command.md)), available to organization `owner` and `admin`. Creation checks the limit of 10 active keys under a `pg_advisory_xact_lock` per organization. Each operation writes an audit entry without the key and hash.
- `API_KEY_PEPPER` (a module variable, `src/features/api-keys/env.ts`) has at least 32 characters, and with `NODE_ENV=production` must not be the `.env.example` value.

## Amendment (`TARGET_ENV`, 2026-12-01)

Recorded in [ADR-78](78-target-env-names-where-the-app-runs-and-node-env-only-says-how-it-was-built.md). The `API_KEY_PEPPER` example-value rule keys on `TARGET_ENV` (`packages/env/src/target-env.ts`: `local`, `test`, `e2e`, `ci`, `staging`, `production`; unset derives from `NODE_ENV`, so `NODE_ENV=production` alone still gives `production`) instead of `NODE_ENV`: the `.env.example` value is refused when
`TARGET_ENV` is `staging` or `production`.

## Amendment (limits and the call log, 2026-12-23)

Recorded in [ADR-112](112-api-key-calls-are-limited-and-logged-and-every-key-endpoint-goes-through-one-wrapper.md):

- Rate limiting, rejected below, exists now: 300 calls a minute per key by default, and 60 failed calls a minute per address. `authenticateApiKey` applies both and can also return 429 `rate_limited`.
- An endpoint for a key is an `apiKeyRoute` and no longer calls `authenticateApiKey` itself. The wrapper also checks the modules, sets the organization scope, sets `Cache-Control: no-store` and records the call. `GET /api/v1/organization` uses it.
- "Convention only" no longer holds: an architecture test reports a method under `/api/v1` without the wrapper, and an API route that imports `authenticateApiKey`.
- `lastUsedAt` is written at most once a minute per key and process, not for every call.
- The explicit filter by `organizationId` stays the duty of the author. The guard now also refuses a query for another organization ([ADR-110](110-a-request-runs-in-the-scope-of-its-organization-and-the-tenant-guard-refuses-queries-that-leave-it.md)).

## Rejected alternatives

An unpeppered SHA-256 hash from the sources (an earlier Web Amigos project), an MCP server, OAuth, key rotation and rate limiting (plan 3 spec, §2 and §6). An MCP server was later designed separately ([the MCP spec](../specs/2026-11-28-mcp-module.md)).

## Consequences

- Changing `API_KEY_PEPPER` invalidates all existing keys: none yields the same hash.
- A route with a key does not pass through `getOrgContext()`, so the rule of [ADR-07](07-domain-queries-filter-by-organization-id-from-get-org-context.md) requires the route author to filter by the `organizationId` from `ApiKeyContext` themselves.
- A key with no scopes can do nothing. A scope of a module removed from the project stops working with no change to the key.
- `AuditEvent` has the fields `channel` (`WEB` or `API`) and `credentialId`, but `auditActor` takes only an `OrgContext`. A route with a key that changes data builds the audit event by hand from the `ApiKeyContext` (`channel: "API"`, `credentialId: apiKeyId`); only convention guards this. The only key route in GatoJS only reads and writes no audit.

## Enforcement

- A code guard: `authenticateApiKey` in every key route (that a route calls it: convention only).
- `src/features/api-keys/services/__tests__/authenticate-api-key.test.ts`, `api-key-secret.test.ts`, `api-keys-isolation.integration.test.ts` (two organizations), `src/features/api-keys/services/commands/__tests__/api-key-commands.test.ts` (at 10 active keys it returns a limit error and writes nothing).
- Pepper validation: the module's `envSchema` at server start ([ADR-48](48-env-is-validated-at-process-start-and-a-bad-configuration-stops-the-process.md)) and on the first read of `env` ([ADR-17](17-env-validation-is-strict-and-fails-with-one-report.md)).
- Mutation gate: `src/features/api-keys/services/` on the `critical` list ([ADR-26](26-mutation-testing-and-a-gate-for-critical-files.md)).

## Sources

- [Plan 3 spec](../specs/2026-10-28-wa-kit-plan-3-modules-design.md) §6; [plan 3](../plans/2026-10-29-wa-kit-plan-3-modules.md), "Global Constraints" (the key prefix) and "Review Focus" item 3; commits `102b706`, `946e66d`, `a6cffb0`, `97067f4`, `d2cf343`.
