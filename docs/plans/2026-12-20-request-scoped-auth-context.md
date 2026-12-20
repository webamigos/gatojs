# Load the session and the organization context once per request (DEV-1077)

Status: in progress (branch `perf/dev-1077-request-session-cache`, one PR to main). Task mode: strict
(security logic in `src/shared/lib/auth/`, critical in the mutation gate). ADR-109.

**Why.** The dev console timeline of `GET /users` shows `sessions` by token, `users` by id, `members` by
organization and user, and `organizations.timezone` twice per request: the `(app)` layout calls
`getOrgContext()` and the page's guard (`requireModuleAccess` → `getOrgContext()`) calls it again. Each call
reads the session with `disableCookieCache: true` (on purpose: the active organization changes on the server)
and looks the membership up again. Admin pages add a third authoritative read through
`getAdminUserOrNull()` (`helpers.ts`, `readAuthoritativeSession`).

**Versions:** `core` patch 0.76.3 (#550 took 0.76.2).

## Decision (ADR-109)

- Memoize per request with React `cache()`, which Next.js scopes to one RSC render (a server action runs outside a Flight
  request, so nothing is memoized during an action; see ADR-109). Nothing is stored at module level, so nothing is shared across
  requests or users. Outside a request scope (route handlers, scripts, the worker, tests without a scope)
  React's `cache` does not memoize, so behaviour there is exactly today's.
- Still authoritative: the memoized read keeps `disableCookieCache: true`.
- **Invalidation inside a request:** a request-scoped generation counter. `forgetRequestAuth()` bumps it;
  the memoized functions take the generation as their cache key, so the next read after a bump reads the
  database again. Rule: **every server-side code path that changes the current request's session or its active
  organization calls `forgetRequestAuth()` right after the change.** Today these are:
  - `accept-invitation-command.ts` after `auth.api.acceptInvitation` and after `auth.api.setActiveOrganization`
    (both in `finally`: the write may have happened before a throw);
  - `start-impersonation-command.ts` after `auth.api.impersonateUser` (success or failure);
  - `enter-organization-command.ts` (the server-side organization switch) after `prisma.session.update` of
    `activeOrganizationId` (in `finally`); it reads the session through `readAuthoritativeSession()`.
  Revoking sessions (`revoke-user-sessions-command.ts`, suspension, ban) refuses the actor's own account
  (`resolveAccountAction` → `self`), so it never changes the current request's session. Sign-out,
  stop-impersonation, member removal and role change run through the better-auth client (`/api/auth/*`, a
  separate request). An architecture test pins the rule: a non-test file that calls `auth.api.acceptInvitation`,
  `setActiveOrganization`, `impersonateUser`, `stopImpersonating`, `revokeUserSessions` or `revokeSessions`, or
  writes `activeOrganizationId`/`impersonatedBy` on the session through Prisma, also calls `forgetRequestAuth()`.
- A rejection is memoized like a value within the same generation (a `NoOrganizationError` or the sign-in
  redirect is the same answer for the rest of the request), and the dev console `context` entry is recorded
  once per generation.

## T1. Request-scoped session and context

New `src/shared/lib/auth/request-auth.ts`:

```ts
export function forgetRequestAuth(): void;
export function readAuthoritativeSession(): Promise<Session | null>; // memoized per request + generation
```

- `requestAuthState = cache(() => ({ generation: 0 }))`;
  `readAuthoritativeSession = () => readOnce(requestAuthState().generation)` with
  `readOnce = cache(async (generation: number) => auth.api.getSession({ headers, query: { disableCookieCache: true } }))`.
- `org-context.ts`: `getOrgContext()` = `resolveOnce(requestAuthState().generation)` where `resolveOnce` is a
  `cache()`d version of today's body, reading the session through `readAuthoritativeSession()`.
- `helpers.ts`: `readAuthoritativeSession` is the shared one (no second copy). The cookie-cached
  `readSession` (`getCurrentUser`) stays as it is.
- The two commands above call `forgetRequestAuth()`.

### Behaviors

Unit tests mock React's `cache` with a request scope built on `AsyncLocalStorage` (a `withRequest(fn)`
helper: inside one `withRequest` calls share memoized values keyed by function and arguments; outside, no
memoization). Mock only I/O (`auth.api.getSession`, Prisma, `next/headers`).

1. In one request, `getOrgContext()` called twice → `auth.api.getSession` called once, `prisma.member.findFirst`
   called once, both results `toEqual` the same literal context
   `{ userId: "u-1", organizationId: "org-1", orgRole: "admin", userRole: "user", serviceMode: false, impersonatedBy: null, timezone: "Europe/Warsaw" }`.
2. In one request, `getOrgContext()` and then `getAdminUserOrNull()` → one `getSession` call in total.
3. Two parallel requests (`Promise.all` of two `withRequest`) for user `u-1`/`org-1` and user `u-2`/`org-2`
   (headers differ by cookie) → each gets its own context (`u-1`/`org-1` and `u-2`/`org-2`), `getSession`
   called twice, once with each request's headers.
4. Two sequential requests for the same user → `getSession` called twice (nothing survives a request).
5. Outside any request scope two calls → two `getSession` calls (today's behaviour).
6. In one request: `getOrgContext()` → `org-1`; the session's active organization changes to `org-2`;
   `forgetRequestAuth()`; `getOrgContext()` → `org-2`, `getSession` called twice.
7. Without `forgetRequestAuth()` the same sequence returns `org-1` twice (documents the memoization).
8. In one request a superadmin without membership gets the service-mode context once; the second call reads
   nothing (`organization.findUnique` once).
9. In one request with no active organization, two calls both reject with `NoOrganizationError`, the dev
   console records one `context` entry with outcome `no-organization`.
10. In one request with no session, two calls both redirect to `/sign-in`, `getSession` called once.
11. `acceptInvitation`: after `setActiveOrganization` resolves and also after it throws, the next
    `getOrgContext()` in the same request reads the session again (`getSession` call count rises by one).
12. `startImpersonation`: after `impersonateUser` (success and failure), the next read in the request reads again.
13. Architecture test: every non-test file under `src/` that calls `auth.api.setActiveOrganization`,
    `auth.api.impersonateUser`, `auth.api.stopImpersonating`, `auth.api.revokeUserSessions` or
    `auth.api.revokeSessions` also calls `forgetRequestAuth()`; a fixture without it is reported.

### Mutations to kill

The generation left out of the cache key (a bump has no effect); `forgetRequestAuth` not bumping; a
module-level memo instead of `cache()` (cross-request leak, behaviors 3–4); `disableCookieCache` dropped; a
command's `forgetRequestAuth()` call removed or moved before the write; the `catch` path of
`setActiveOrganization` skipping the bump; `getAdminUserOrNull` using its own uncached read.

## Gates

`npm run verify`; `npm run test:integration` (org-context integration tests, own containers);
`npm run test:mutation:task` on `request-auth.ts`, `org-context.ts`, `helpers.ts` and the two commands;
`gato-security-review` on the diff; a dev console check that `GET /en/users` shows each of the four queries once.

## Review round (security review and mutation run)

- The organization switch is server-side too: `enter-organization-command.ts` writes `session.activeOrganizationId`
  with Prisma; it now reads through `readAuthoritativeSession()` and calls `forgetRequestAuth()` after the write.
  The architecture test also flags Prisma session writes that may set `activeOrganizationId` or `impersonatedBy`.
- `accept-invitation-command.ts` forgets after any resolved `acceptInvitation` (also the ACCEPT_FAILED side path).
- The generation is an opaque `Symbol()` key (no arithmetic, so no equivalent `+= 1 → -= 1` mutant).
- Server actions are not memoized (Next 16.5); the `forgetRequestAuth()` calls are a defence, documented in ADR-109.
