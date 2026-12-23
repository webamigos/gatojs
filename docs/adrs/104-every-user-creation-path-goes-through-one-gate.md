# ADR-104: Every user creation path goes through one gate, default deny

**Status:** Accepted
**Date:** 2026-12-19
**Decided by:** an agent with the owner (DX 5 spec D1, decided 2026-12-17; 2026-12-04 auth methods spec T1; T10 security review)

## Context

The sign-up gate (`AUTH_PUBLIC_SIGNUP`, invitations, the new user's organization, the `auth.signed-up` event) ran only in a `hooks.before` on `/sign-up/email`. Every other way better-auth creates a user skipped it: an OAuth callback, the ID-token form of `/sign-in/social`, and any endpoint of a plugin a project adds (magic link, email OTP, its own `authPlugin`). In an invite-only app the first configured social provider, or the first such plugin, was an open door: the account existed without an invitation and could later be invited into an organization by mistake.

## Decision

The gate runs in better-auth `databaseHooks.user.create.before` (`src/shared/lib/auth/user-create-hooks.ts`, decision in `signup-decision.ts`, rules in `src/features/auth/services/signup-policy.ts`), so it sees every insert into `User`, whatever endpoint caused it.

- Creation paths are classified by `classifyCreationPath`: five reviewed self-service paths (`SELF_SERVICE_CREATION_PATHS`: `/sign-up/email`, `/sign-in/social`, `/callback/:id`, `/magic-link/verify`, `/sign-in/email-otp`) go through the gate; `/admin/create-user` is exempt (an admin action with its own guard); **any other path is refused with `SIGNUP_DISABLED` (default deny)**, so a new plugin endpoint fails closed until someone reviews it and adds it to the list.
- On OAuth paths the invitation hint is read only from the server-side OAuth state (`addOAuthServerContext` on `/sign-in/social`, `getOAuthState()` on the callback), never from client `additionalData`. It only picks among the pending invitations of the user's own email. The link value is signed: the signature covers the invitation id and the address (`invitation-link.ts`). A malformed, unsigned or unknown body `invitationId` on `/sign-up/email` gives `INVITATION_INVALID`.
- The chosen membership is remembered per endpoint context (`signup-membership-context.ts`, a WeakMap) and applied in `databaseHooks.user.create.after`.
- `/sign-up/email` keeps an early copy of the decision in `hooks.before` (no membership step), because better-auth 1.7.30 hides a 403 thrown inside user creation on that path behind its duplicate-email success response.
- Refusals return the same code and text whether or not the address exists or was invited.
- **While any enabled module declares a required sign-up field, only `/sign-up/email` and the OAuth callback may create users** (`requiresSignupFields` in `user-create-hooks.ts`): those are the two paths that carry validated field values. Every other self-service path (magic link, email OTP, ID-token `/sign-in/social`) is refused with `SIGNUP_DISABLED`, so a plugin cannot create a user who skipped a consent. Admin invites (`withInviteSignup`) skip the fields, so `required` means "required on self sign-up".

## Rejected alternatives

- A second `hooks.before` branch for social paths only: duplicates the rule, misses the ID-token form and every future plugin path.
- better-auth `user.validateUserInfo` as the gate: cannot hand the chosen membership to the `after` hook and sees no GatoJS state (it is used only for the superadmin linking rule, ADR-103).
- Keeping a full reviewed list of every non-creating better-auth endpoint (`NON_CREATING_PATHS`, 2026-12-04 plan): default deny already fails closed, and the classification test catches upstream renames.

## Consequences

- A project whose own `authPlugin` creates users on a path outside the list now gets `SIGNUP_DISABLED` there. Such a path needs a reviewed entry in GatoJS (a pull request to `webamigos/gatojs`), or the users must be created through `/admin/create-user`.
- Plugin database hooks run before core's, so a profile rule such as `INVALID_NAME` can answer before `SIGNUP_DISABLED`; it reveals nothing about invitations.
- A better-auth upgrade that renames or adds a creation path fails the classification test instead of opening a bypass.

## Enforcement

- `src/shared/lib/auth/__tests__/signup-gate-every-path.integration.test.ts` (the bypass matrix on every path), `signup-creation-paths.integration.test.ts` and `src/features/auth/services/__tests__/signup-creation-paths.test.ts` (classification, default deny, no `/oauth2/*` endpoint), `user-create-hooks-gate.test.ts`, `user-create-hooks-signup-fields.test.ts` (required fields restrict the paths).
- `src/shared/lib/auth/` and `src/features/auth/services/` are critical in `mutation-gate.json`.
- `src/__tests__/architecture/only-owners-write-the-user-model.test.ts`: only users, auth and admin scripts write `User`.

## Sources

- `docs/specs/2026-12-17-dx5-auth-customization.md` (D1, D15 to D18, Security analysis), `docs/specs/2026-12-04-auth-methods.md` (T1), `docs/plans/2026-12-17-dx5-auth-customization.md` (T1, T10, open question 8).
- PRs #520 (T1, shipped to `main` as a core patch), #531 (T10 security-review fix).
