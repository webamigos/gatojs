# ADR-109: The session and the organization context are read once per request

**Status:** Proposed (amended 2026-12-23 by [ADR-110](110-a-request-runs-in-the-scope-of-its-organization-and-the-tenant-guard-refuses-queries-that-leave-it.md): the cell also holds the organization; amended 2026-12-23: every reader of the shell uses the shared read, and the reads of the shell run side by side)
**Date:** 2026-12-20
**Decided by:** an agent with the owner (DEV-1077, plan `docs/plans/2026-12-20-request-scoped-auth-context.md`)

## Context

One page render called `getOrgContext()` several times: the `(app)` layout, then the page guard (`requireModuleAccess` → `getOrgContext()`), and admin pages also `getAdminUserOrNull()`. Each call read the session with `disableCookieCache: true` (on purpose: the active organization changes on the server, so the 5-minute cookie cache can hold a stale one) and looked up the membership again. The dev console timeline of `GET /users` showed the session, user, member and organization timezone queries twice or three times per request.

## Decision

- `src/shared/lib/auth/request-auth.ts` owns the authoritative session read: `readAuthoritativeSession()` (still `disableCookieCache: true`) and `forgetRequestAuth()`.
- Memoization uses React `cache()` only, which stores values on the current React Flight request: one RSC render. A server action runs outside a Flight request (Next 16.5 `action-handler.js` runs it in `workUnitAsyncStorage` only), so nothing is memoized during an action, and the render that follows it is a new Flight request with an empty cache. Nothing is kept at module level, so nothing is shared across requests or users. Outside a request scope (route handlers, scripts, the worker, tests without a scope) `cache()` does not memoize and every call reads again, as before.
- `getOrgContext()` (`org-context.ts`) is a `cache()`d resolver keyed by a request-scoped generation key (a fresh `Symbol()` after each `forgetRequestAuth()`), reading the session through `readAuthoritativeSession()`. `getAdminUserOrNull()` (`helpers.ts`) uses the same shared read, so one request reads the session once. The cookie-cached `getCurrentUser()` read is unchanged (changed on 2026-12-23, see [the second amendment](#amendment-every-reader-of-the-shell-uses-the-shared-read)).
- A rejection (`NoOrganizationError`, the sign-in redirect, a failing read) is memoized like a value within a generation. The dev console `context` entry is recorded once per generation for a resolved context and for `NoOrganizationError`; the sign-in redirect and a failing read record no `context` entry.
- **Invalidation rule:** every server-side code path that changes the current request's session or its active organization calls `forgetRequestAuth()` right after the change, also when the write throws (it may have happened). `forgetRequestAuth()` replaces the generation key, so the next read goes to the database again. Since today's writes all run in server actions (no memoization there), these calls are a defence for the day an action and its render share a cache scope, or a write moves into a render. Today: `accept-invitation-command.ts` after `auth.api.acceptInvitation` and after `auth.api.setActiveOrganization`; `start-impersonation-command.ts` after `auth.api.impersonateUser`; `enter-organization-command.ts` (the server-side organization switch) after `prisma.session.update` of `activeOrganizationId`. Member removal, role change, sign-out and stop-impersonation go through the better-auth client (`/api/auth/*`, a separate request); revoking sessions refuses the actor's own account.

## Rejected alternatives

- A module-level memo keyed by the session cookie: shared across requests and users, needs its own expiry, and risks serving one user's context to another.
- Turning the better-auth cookie cache back on: the active organization changes on the server, so the cached cookie can name an organization the user no longer has active.
- Passing the context down from the layout to pages and actions: pages, guards and server actions are separate entry points in Next.js; the guard must not trust a value it did not read.

## Consequences

- A new server-side write of the current session (an `auth.api` call that changes the active organization, impersonation or the session itself) must call `forgetRequestAuth()` after the write, on success and on failure.
- Code that reads the session authoritatively uses `readAuthoritativeSession()` from `request-auth.ts`, never its own `getSession({ query: { disableCookieCache: true } })`.
- Within one request a change made by another request (another tab switching organization) is not seen until the next request, as with any read taken at the start of a render.

## Amendment: the cell also holds the organization

2026-12-23, with [ADR-110](110-a-request-runs-in-the-scope-of-its-organization-and-the-tenant-guard-refuses-queries-that-leave-it.md).

- The request state in `request-auth.ts` holds the `organizationId` next to the generation key. `getOrgContext()` writes it with `rememberRequestOrganization` just before it returns a context. The tenant guard reads it as the request scope of a page render.
- A failed context (no session, no organization) writes nothing. A result of an old generation is ignored.
- `forgetRequestAuth()` clears the organization too, but only in its own copy of the module (a known limit in ADR-110).
- In a server action and a route handler the cell stays empty, because `cache()` keeps nothing there. They set the scope with `runInRequestOrganization`.

## Amendment: every reader of the shell uses the shared read

2026-12-23, decision D9 of the spec `docs/specs/2026-12-23-server-side-lists-and-one-session-read.md`.

- `getCurrentUser()`, `requireUser()`, `getImpersonatedByUserId()`, `getCurrentUserWithImpersonation()` (`helpers.ts`) and `getSwitchableOrganizationsQuery()` read the session through `readAuthoritativeSession()`. Before, they read it with the cookie cache: a valid cookie could be 5 minutes old, and with an expired one each of them read the database again.
- These readers read the session once per render, and their number of queries no longer depends on the age of the cookie. One read is left outside: the sign-in methods section of the account page calls `auth.api.listUserAccounts`, and better-auth reads the session there itself, through the cookie cache. With an expired cache cookie that page makes 2 queries more. A page that calls only these readers now always reads the session from the database.
- The name, the role and the impersonation banner in a server render come from the database. A deleted session is signed out at the next render. This ends the 5-minute delay that [ADR-21](21-a-superadmin-enters-any-organization-one-at-a-time-with-no-aggregate-views.md) describes for the switcher of an account that lost the `superadmin` role, and the old name that [ADR-101](101-user-level-facts-are-user-scoped-events-and-account-audit-rows-self-service-writes-are-self-commands.md) describes for another browser, as far as server renders go. `/api/auth/get-session` still answers from the cookie cache.
- Five files still call `auth.api.getSession` directly, each outside the render of the shell: `request-auth.ts` (the shared read itself), `src/shared/lib/auth/api-org-context.ts` (in `uploads` until 2026-12-30), the accept-invitation page, `accept-invitation-command.ts` and `change-password-command.ts`. A new one needs a reason and a place on the list in the test below.

## Amendment: the reads of the shell run side by side

2026-12-23, also decision D9 of that spec.

- After the session, `getOrgContext()` starts the member row and the organization timezone together. The timezone is therefore read before the membership is known. It is used only for a member or for a superadmin in service mode, and it is never returned, logged or recorded for anyone else.
- `NoOrganizationError` wins over a failed timezone read when the user is not a member. An organization that no longer exists gives `NoOrganizationError` to everyone, also when its member row was still read and also to a superadmin. For a member, a failed timezone read rejects the context.
- The `(app)` layout starts the context, the user and the switcher together. A redirect or an error of the context wins over whatever the other two return. All reads settle before the first one is awaited, so no rejection is left unhandled; a refused user waits for the slowest read.
- The switcher can now run before the organization of the request is known, so it must not depend on it. It reads the user's organizations in one query on `Organization`, inside `withoutTenantScope`, ordered by name and then id.

## Enforcement

- `src/__tests__/architecture/session-writes-forget-request-auth.test.ts`: every non-test file under `src/` that calls `auth.api.acceptInvitation`, `setActiveOrganization`, `impersonateUser`, `stopImpersonating`, `revokeUserSessions` or `revokeSessions` also calls `forgetRequestAuth()`, and so does every file with a Prisma `session` write (`update`, `updateMany`, `upsert`) whose data may set `activeOrganizationId` or `impersonatedBy`.
- `src/__tests__/server-entrypoints-guard.test.ts` counts `readAuthoritativeSession` as a session guard.
- `src/shared/lib/auth/__tests__/request-auth.test.ts`: memoization within a request, isolation between parallel and sequential requests, no memoization outside a scope, invalidation by `forgetRequestAuth()`, the authoritative read flag.
- `accept-invitation-command-request-auth.test.ts`, `start-impersonation-command-request-auth.test.ts` and `enter-organization-command-request-auth.test.ts`: the next read after the write, on success and failure, reads again.
- The organization in the cell: `request-organization-scope.test.ts` and `request-organization-scope-copies.test.ts` in `src/shared/lib/auth/__tests__/`.
- `scripts/gato/__tests__/session-reads-are-shared.test.ts` (this repository only): the list of files that may call `auth.api.getSession` directly.
- `shared-session-read.test.ts` and `one-session-read.integration.test.ts` in `src/shared/lib/auth/__tests__/`: one uncached read for the context, the user and the switcher, and no stale user, role or impersonation from an old cookie.
- `org-context-side-by-side.test.ts` and `shell-queries.integration.test.ts` in `src/shared/lib/auth/__tests__/`, and `layout-side-by-side.test.tsx` in `src/app/[locale]/(app)/__tests__/`: the overlap, which error wins, no unhandled rejection and no timezone for a user who is not a member.
- The critical-file mutation gate covers `src/shared/lib/auth/`.

## Sources

- Plan: `docs/plans/2026-12-20-request-scoped-auth-context.md` (DEV-1077).
- React `cache`: https://react.dev/reference/react/cache
