# ADR-109: The session and the organization context are read once per request

**Status:** Proposed
**Date:** 2026-12-20
**Decided by:** an agent with the owner (DEV-1077, plan `docs/plans/2026-12-20-request-scoped-auth-context.md`)

## Context

One page render called `getOrgContext()` several times: the `(app)` layout, then the page guard (`requireModuleAccess` → `getOrgContext()`), and admin pages also `getAdminUserOrNull()`. Each call read the session with `disableCookieCache: true` (on purpose: the active organization changes on the server, so the 5-minute cookie cache can hold a stale one) and looked up the membership again. The dev console timeline of `GET /users` showed the session, user, member and organization timezone queries twice or three times per request.

## Decision

- `src/shared/lib/auth/request-auth.ts` owns the authoritative session read: `readAuthoritativeSession()` (still `disableCookieCache: true`) and `forgetRequestAuth()`.
- Memoization uses React `cache()` only, which Next.js scopes to one request (one RSC render, or one server action with the render that follows it). Nothing is kept at module level, so nothing is shared across requests or users. Outside a request scope (route handlers, scripts, the worker, tests without a scope) `cache()` does not memoize and every call reads again, as before.
- `getOrgContext()` (`org-context.ts`) is a `cache()`d resolver keyed by a request-scoped generation counter, reading the session through `readAuthoritativeSession()`. `getAdminUserOrNull()` (`helpers.ts`) uses the same shared read, so one request reads the session once. The cookie-cached `getCurrentUser()` read is unchanged.
- A rejection (`NoOrganizationError`, the sign-in redirect, a failing read) is memoized like a value within a generation. The dev console `context` entry is recorded once per generation.
- **Invalidation rule:** every server-side code path that changes the current request's session or its active organization calls `forgetRequestAuth()` right after the change, also when the write throws (it may have happened). `forgetRequestAuth()` bumps the generation, so the next read goes to the database again. Today: `accept-invitation-command.ts` after `auth.api.setActiveOrganization`, and `start-impersonation-command.ts` after `auth.api.impersonateUser`. Organization switch, sign-out and stop-impersonation go through the better-auth client (`/api/auth/*`, a separate request) and need nothing; revoking sessions refuses the actor's own account.

## Rejected alternatives

- A module-level memo keyed by the session cookie: shared across requests and users, needs its own expiry, and risks serving one user's context to another.
- Turning the better-auth cookie cache back on: the active organization changes on the server, so the cached cookie can name an organization the user no longer has active.
- Passing the context down from the layout to pages and actions: pages, guards and server actions are separate entry points in Next.js; the guard must not trust a value it did not read.

## Consequences

- A new server-side write of the current session (an `auth.api` call that changes the active organization, impersonation or the session itself) must call `forgetRequestAuth()` after the write, on success and on failure.
- Code that reads the session authoritatively uses `readAuthoritativeSession()` from `request-auth.ts`, never its own `getSession({ query: { disableCookieCache: true } })`.
- Within one request a change made by another request (another tab switching organization) is not seen until the next request, as with any read taken at the start of a render.

## Enforcement

- `src/__tests__/architecture/session-writes-forget-request-auth.test.ts`: every non-test file under `src/` that calls `auth.api.setActiveOrganization`, `impersonateUser`, `stopImpersonating`, `revokeUserSessions` or `revokeSessions` also calls `forgetRequestAuth()`.
- `src/shared/lib/auth/__tests__/request-auth.test.ts`: memoization within a request, isolation between parallel and sequential requests, no memoization outside a scope, invalidation by `forgetRequestAuth()`, the authoritative read flag.
- `accept-invitation-command-request-auth.test.ts` and `start-impersonation-command-request-auth.test.ts`: the next read after the write, on success and failure, reads again.
- The critical-file mutation gate covers `src/shared/lib/auth/`.

## Sources

- Plan: `docs/plans/2026-12-20-request-scoped-auth-context.md` (DEV-1077).
- React `cache`: https://react.dev/reference/react/cache
