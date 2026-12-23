---
title: 'A ban deletes the sessions, but the 5-minute cookie cache keeps `getSession` answering; only authoritative reads stop at once'
areas: ['architecture']
topics: ['better-auth', 'cookie-cache', 'suspension', 'sessions']
---

# A ban deletes the sessions, but the 5-minute cookie cache keeps `getSession` answering; only authoritative reads stop at once

**In short**: after `users.ban` deletes every session row, a stale session-data cookie stays valid for up to 5 minutes for endpoints that read the cached session: `/get-session`, `/list-accounts` and every `/organization/*` endpoint (`/update-user` was one of them; since ADR-101 it refuses every HTTP call). `/admin/*`, `/change-password`, `/delete-user` and the shared server readers of the session (`getOrgContext()`, `getSelfContext()`, `getAdminUserOrNull()`, and since 2026-12-23 also `getCurrentUser()`, `requireUser()`, the impersonation details and the organization switcher, [ADR-109](../adrs/109-the-session-and-the-organization-context-are-read-once-per-request.md)) read the database with `disableCookieCache: true` and stop at once. The accept-invitation page, `accept-invitation-command.ts` and `change-password-command.ts` still call `getSession` with the cache.

**Context**: the user suspension spec (2026-12-04), checked against the better-auth 1.7.27 source.

**Problem**: a suspended organization owner could call direct `/organization/*` endpoints (invite, change role, remove member) for up to 5 minutes, and a just-demoted admin passed the `global-admin` guard, which read the cache at that time.

**Rule**: server code reads the session through `readAuthoritativeSession()` or a reader built on it (`getOrgContext()`, `getCurrentUser()`, the `context.userRole` of a command), not with its own `auth.api.getSession` call (the exceptions are listed in `scripts/gato/__tests__/session-reads-are-shared.test.ts`), and the cookie-cache gate (ADR-82, D9) rejects a revoked cached session on the HTTP paths that mutate or expose data. `/get-session` is accepted: it returns a stale snapshot and grants nothing.

**Applies to**: `src/shared/lib/auth/`, `src/features/users/services/commands/`, any code that calls `auth.api.getSession` directly.
