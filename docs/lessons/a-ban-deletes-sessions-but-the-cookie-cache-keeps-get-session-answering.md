---
title: 'A ban deletes the sessions, but the 5-minute cookie cache keeps `getSession` answering; only authoritative reads stop at once'
areas: ['architecture']
topics: ['better-auth', 'cookie-cache', 'suspension', 'sessions']
---

# A ban deletes the sessions, but the 5-minute cookie cache keeps `getSession` answering; only authoritative reads stop at once

**In short**: after `users.ban` deletes every session row, a stale session-data cookie stays valid for up to 5 minutes for endpoints that read the cached session: `/get-session`, `/update-user`, `/list-accounts` and every `/organization/*` endpoint. `/admin/*`, `/change-password`, `/delete-user` and `getOrgContext()` (it passes `disableCookieCache: true`) read the database and stop at once. `getCurrentUser`, `requireUser` and `getAdminUserOrNull` read with the cache.

**Context**: the user suspension spec (2026-12-04), checked against the better-auth 1.7.27 source.

**Problem**: a suspended organization owner could call direct `/organization/*` endpoints (invite, change role, remove member) for up to 5 minutes, and a just-demoted admin passes the cached `global-admin` guard.

**Rule**: authority decisions read the session without the cache (`getOrgContext()`, or the `context.userRole` of a command), and the cookie-cache gate (ADR-82, D9) rejects a revoked cached session on the HTTP paths that mutate or expose data. `/get-session` is accepted: it returns a stale snapshot and grants nothing.

**Applies to**: `src/shared/lib/auth/`, `src/features/users/services/commands/`, any code that reads `getSession` with the cache.
