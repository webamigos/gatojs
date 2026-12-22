---
title: 'A ban deletes the sessions, but the 5-minute cookie cache keeps `getSession` answering; only authoritative reads stop at once'
areas: ['architecture']
topics: ['better-auth', 'cookie-cache', 'suspension', 'sessions']
---

# A ban deletes the sessions, but the 5-minute cookie cache keeps `getSession` answering; only authoritative reads stop at once

**In short**: after `users.ban` deletes every session row, a stale session-data cookie stays valid for up to 5 minutes for endpoints that read the cached session: `/get-session`, `/list-accounts` and every `/organization/*` endpoint (`/update-user` was one of them; since ADR-101 it refuses every HTTP call). `/admin/*`, `/change-password`, `/delete-user` and `getOrgContext()`, `getSelfContext()` and `getAdminUserOrNull()` (they read with `disableCookieCache: true`) read the database and stop at once. `getCurrentUser` and `requireUser` read with the cache.

**Context**: the user suspension spec (2026-12-04), checked against the better-auth 1.7.27 source.

**Problem**: a suspended organization owner could call direct `/organization/*` endpoints (invite, change role, remove member) for up to 5 minutes, and a just-demoted admin passed the `global-admin` guard, which read the cache at that time.

**Rule**: authority decisions read the session without the cache (`getOrgContext()`, or the `context.userRole` of a command), and the cookie-cache gate (ADR-82, D9) rejects a revoked cached session on the HTTP paths that mutate or expose data. `/get-session` is accepted: it returns a stale snapshot and grants nothing.

**Applies to**: `src/shared/lib/auth/`, `src/features/users/services/commands/`, any code that reads `getSession` with the cache.
