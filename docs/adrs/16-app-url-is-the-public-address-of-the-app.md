# ADR-16: `APP_URL` is the public address of the app, instead of `BETTER_AUTH_URL`

**Status:** Accepted
**Date:** 2026-10-27
**Decided by:** not recorded; the change was made by commit `50a4d9e` on the branch `refactor/app-url`

## Context

The public address of the app was stored in `BETTER_AUTH_URL`, although it serves not only the better-auth library but also the links in emails. Commit `50a4d9e` gives two reasons for the rename: the address has more uses than sign-in, and one variable with a general name prevents duplicated variables holding the same address across projects.

## Decision

The public address is `APP_URL`. The core env schema (`packages/env/src/core-env-schema.ts`) requires a full `http://` or `https://` address. `src/shared/lib/auth/index.ts` passes it to better-auth as `baseURL` and builds the invitation link from it (`<APP_URL>/accept-invitation/<id>`, with no double slash). The password reset and set-password links are built from better-auth's `baseURL`, so also from `APP_URL`. Code does not use `BETTER_AUTH_URL`.

## Rejected alternatives

- Keeping `BETTER_AUTH_URL` (reasons in the context).

## Consequences

After changing the port or domain, change `APP_URL`, or sign-in rejects requests from another address and links in emails point to the wrong place.

## Enforcement

- `packages/env/src/__tests__/core-env-schema.test.ts` (a missing `APP_URL` is an error naming the variable; an address without `http(s)://` is rejected).
- `src/shared/lib/auth/__tests__/auth-config.test.ts` (an `APP_URL` with a trailing slash gives an invitation link with no double slash).
- No test forbids using `BETTER_AUTH_URL`.

## Sources

- Commit `50a4d9e`.
