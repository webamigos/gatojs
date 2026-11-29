# ADR-09: The first admin is created by `admin:create`, with no `initial-account` page

**Status:** Accepted
**Date:** 2026-10-26 (the `--role` option since 2026-10-27)
**Decided by:** Jakub (first admin by a command, sign-up with no special logic); implementation details by the author of the design doc

## Context

Earlier Web Amigos projects had an `initial-account` route to create the first account. With sign-up closed by default ([ADR-10](10-sign-up-goes-through-a-server-gate-and-is-invitation-only-by-default.md)), someone must create the first account and the first organization before anyone can sign in.

## Decision

The first account is created by the script `npm run admin:create -- --email <email>` (`scripts/admin-create.ts`, logic in `scripts/lib/admin-create.ts`):

- it creates the account through `auth.api.createUser` with the global role `admin` (or `superadmin` with `--role superadmin`) and a confirmed email;
- on an empty database it creates an organization with the account as `owner`; when an organization exists, it adds the account to the oldest one as `owner`;
- without `--password` and `ADMIN_PASSWORD` it generates a password and prints it once;
- it is idempotent: a second run creates no duplicates and does not change the password;
- it raises the role of an existing account only after confirmation or with `--yes`, and never lowers it.

There is no `initial-account` page, and sign-up has no administrator logic: it always creates an account with the role `user`.

## Rejected alternatives

- An `initial-account` page and special administrator logic in `sign-up` (design doc §9).

## Consequences

- With `AUTH_PUBLIC_SIGNUP=true` and `MULTI_ORG=false`, a sign-up without invitation before the script runs fails with an "app not configured: run npm run admin:create" error and leaves no account without an organization. With the default `AUTH_PUBLIC_SIGNUP=false`, the gate of [ADR-10](10-sign-up-goes-through-a-server-gate-and-is-invitation-only-by-default.md) rejects it first (403).
- In production the script runs once, through `railway run` with the public database URL.

## Enforcement

- `scripts/lib/__tests__/admin-create.test.ts` (idempotence, confirmation, no role lowering, unknown role).
- `src/shared/lib/auth/__tests__/signup-endpoint.test.ts` and `auth-config.test.ts`.
- `e2e/global-setup.ts` creates the test account with this script before the e2e tests.
- The absence of an `initial-account` page: convention only.

## Sources

- [Design doc](../specs/2026-10-26-wa-kit-design.md) §1 and §9; commit `d7d9266` (`--role`).
