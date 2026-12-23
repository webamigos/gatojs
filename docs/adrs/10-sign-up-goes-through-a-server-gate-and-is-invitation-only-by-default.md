# ADR-10: Sign-up goes through a server gate; by default only with an invitation

**Status:** Accepted
**Date:** 2026-10-26
**Decided by:** the author of the design doc (§9: `AUTH_PUBLIC_SIGNUP`, default `false`); the plan 1 executor (rulings R7 and R8)

## Context

The sign-up form posts to the public better-auth endpoint `POST /api/auth/sign-up/email`. Hiding the `/sign-up` page does not block calling that endpoint directly, so the server must decide who may create an account.

## Decision

A better-auth `before` hook (a function better-auth calls before handling each of its endpoints) in `src/shared/lib/auth/index.ts` handles `/sign-up/email` in two steps (R7):

1. `enforceSignupPolicy` (`src/features/auth/services/signup-gate.ts`). With `AUTH_PUBLIC_SIGNUP=false` it lets through only a request with a valid invitation: an `invitationId` with the value from the invitation link (the id and a signature over the id and the address), an `email` matching the invitation (case-insensitive), status `pending`, not expired. Any other request gets 403 "Sign-up is disabled".
2. `resolveSignupMembership` (`src/features/organizations/services/signup-membership.ts`) decides where the new account goes: with an invitation, into the invited organization with the invited role (R8); without one, according to `MULTI_ORG` ([ADR-06](06-organizations-live-in-the-core-with-one-level-and-multi-org-changes-no-data-model.md)). The membership is written by `databaseHooks.user.create.after`.

The `/sign-up` page redirects to `/sign-in` when sign-up is off and there is no `invitationId`, but that is a convenience: the server holds the gate.

## Rejected alternatives

- Blocking only in the UI by hiding the page (plan 1, "Review Focus": a direct `POST` must be rejected on the server).

## Consequences

- Sign-up with the link value as `invitationId` works in every mode, but only for the invited address.
- "Invite user" on the "Users" page goes through the same gate: `inviteUserCommand` creates the invitation and registers the account through `auth.api.signUpEmail` with the bare `invitationId`, which counts there because the server made the invitation itself (`withInviteSignup`). Which domain events and audit rows these flows emit is decided in [ADR-70](70-membership-events-come-from-the-actor-who-added-the-member.md).

## Enforcement

- A code guard: the `before` hook in `src/shared/lib/auth/index.ts`.
- `src/features/auth/services/__tests__/signup-policy.test.ts` and `signup-gate.test.ts`, `src/shared/lib/auth/__tests__/signup-endpoint.test.ts`.
- `src/features/organizations/services/__tests__/organization-isolation.integration.test.ts` (sign-up with invitation on a real database).
- `e2e/core-auth.spec.ts` (sign-up without invitation returns 403).
- The mutation gate covers `src/features/auth/services/` ([ADR-26](26-mutation-testing-and-a-gate-for-critical-files.md)).

## Sources

- [Design doc](../specs/2026-10-26-wa-kit-design.md) §9; [plan 1](../plans/2026-10-26-wa-kit-plan-1-core.md), "Review Focus"; rulings R7 and R8 in the [plan 1 handoff](../notes/2026-10-26-plan-1-handoff.md).
