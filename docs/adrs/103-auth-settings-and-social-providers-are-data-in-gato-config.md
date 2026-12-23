# ADR-103: Auth settings and social providers are data in gato.config.ts, secrets in env, linking pinned, superadmin excluded by default

**Status:** Accepted
**Date:** 2026-12-19
**Decided by:** an agent with the owner (DX 5 spec D2 to D8, D12, D13, D18, D19, decided 2026-12-17; security-review decisions of T5 and T10, see "Decisions from the security reviews")

## Context

Before DX 5 a project could not set the password length, the session length, email verification or a social sign-in provider without ejecting `src/shared/lib/auth/index.ts`, the file that also carries GatoJS's security rules (the sign-up gate, the impersonation block, the session gate, the admin guard). An ejected copy stops receiving those rules on `gato update`. Social sign-in adds its own risks: account takeover through linking, a provider identity that outlives the email that proved it, an OAuth callback that ends an impersonation session without the stop event, and attacker text shown through `?error_description=`.

## Decision

Auth settings are data under a new `auth` key of `src/gato.config.ts`; secrets stay in env:

- `auth.password.minLength` (integer 8 to 128, default 8) sets better-auth `minPasswordLength` and every password schema (`passwordSchemas(minLength)`); `maxPasswordLength` is 128; messages show `{min}`. No composition rules.
- `auth.session.expiresInDays` (1 to 90, default 7) and `refreshAfterHours` (1 to 24 times the days, default 24) set `session.expiresIn` and `updateAge`. `emailAndPassword.revokeSessionsOnPasswordReset: true` stays pinned. `/unlink-account` joins the authoritative paths of `session-gate.ts`, so a revoked session cannot act on the 5-minute cookie cache there.
- `auth.organizationMemberLimit` (integer 1 to 1000000, default 10000; added 2026-12-23) sets `membershipLimit` of the organization plugin, checked when an invitation is accepted or a member is added through better-auth; people who join through sign-up are not refused. It is passed as a function, because better-auth also uses a number as the default page size of member lists.
- `auth.emailVerification`: `"off"` (default) or `"required"`. Required turns on `requireEmailVerification` for password sign-up and on every configured provider, sends the `auth.email-verification` template (sensitive, 24-hour link, callback fixed on the server to `/sign-in?verified=1`) and rate-limits `/send-verification-email` to 3 per 60 seconds. `src/shared/lib/auth/auth-startup-checks.ts` refuses to start in `production` when mail only goes to the console (a warning in `staging`) and warns when public sign-up and `MULTI_ORG` are on while verification is off. Both checks run only when `TARGET_ENV` is `staging` or `production`.
- `auth.socialProviders`: a list of better-auth built-in provider ids, in button order. GatoJS tests and labels `google`, `github` and `microsoft`; any other id needs a `label`. Per-provider keys are non-secret only (`label`, `scopes` added to the defaults, `disableSignUp`, Google `hostedDomain` and `prompt`, Microsoft `tenantId` and `prompt`); a key that looks like a secret is refused. Validation lives in `src/shared/lib/modules/gato-config-auth.ts` (`<path>: <problem>`).
- Credentials are `AUTH_<ID>_CLIENT_ID` and `AUTH_<ID>_CLIENT_SECRET` (`socialProviderEnvRules` in `@gatojs/env`): a half-set pair is an error; a listed provider without its pair is an error in `staging` and `production` and a warning elsewhere, and its button is hidden.
- Providers are core, not modules (`src/shared/lib/auth/social-providers.ts`). `mapProfileToUser` passes only `name` and `image`, normalized by `normalizeProviderProfile` (`provider-profile.ts`).
- Linking is pinned in `account-linking.ts`: `requireLocalEmailVerified: true`, `trustedProviders: []`, `allowDifferentEmails: false`, `updateUserInfoOnLink: false`, `allowUnlinkingAll: false`, `encryptOAuthTokens: true`. Explicit connect and disconnect live in the account page's "Sign-in methods" section.
- Superadmin accounts cannot sign in with or link a provider unless `auth.socialSignInForSuperadmin: true` (`superadmin-social.ts`: checked when the session is created and in `validateUserInfo`, fails closed for an unknown user). Admins and users can.
- While impersonating, `/sign-in/social`, every `/callback/*` and `/account-info` are refused (`impersonation-block.ts`); a refused callback redirects to `/sign-in?error=IMPERSONATION_BLOCKED` and leaves the impersonation session as it was.
- `auth.twoFactor: true` (added 2026-12-23) turns on a second factor; a provider sign-in is then refused for a user who has it (ADR-113).
- `onAPIError.errorURL` is `<APP_URL>/sign-in`. The sign-in and sign-up pages map only known `?error=` values to i18n keys (the literal values better-auth sends, such as lower-case `email_not_verified`), show nothing for `access_denied`, a generic message otherwise, and never render `error_description`. `advanced.disableOriginCheck: false` is pinned, because better-auth skips its origin and CSRF check under `NODE_ENV=test`.

## Decisions from the security reviews

Taken during T5 and T10, stricter than the spec; the release note lists them for the owner to confirm:

- **An unverified provider email never creates a user**, in both verification modes, even with an invitation (`unverified-social-signup.ts`): someone holding a leaked invite link and a provider that reports the invitee's address unverified would otherwise get a provider login on the invitee's account that survives a password reset. An invitee whose provider does not verify the email signs up with a password from the invitation link. The refusal is `?error=email_not_verified` with no rows written and the invitation stays pending. The sign-up gate runs first, so invite-only apps still answer `SIGNUP_DISABLED` and reveal nothing about invitations. The spec expected an unverified row plus a mail in `required` mode.
- **ID tokens are refused**: a body with `idToken` on `/sign-in/social` or `/link-social` gets 400 `SOCIAL_ID_TOKEN_NOT_SUPPORTED` (`social-sign-in-hook.ts`); a future One Tap module must reopen the path with validated server context. The `idToken` column of `account` is never stored (`WITHOUT_ID_TOKEN`).
- **Unicode format characters**: U+200C and U+200D (zero-width non-joiner and joiner) are allowed in names, for Persian and Indic scripts and emoji sequences; every other `\p{Cf}` character (bidi overrides, zero-width space) is stripped from provider profiles and refused by the name rules (`provider-profile.ts`, `user-profile-rules.ts`).

## Rejected alternatives

- Env only (`AUTH_SOCIAL_PROVIDERS=google`): no type check against the provider list, and nothing reaches the client bundle for buttons or the password hint.
- A seed code file `src/gato.auth.ts` returning better-auth options: it could silently replace `hooks`, `databaseHooks` or `account.accountLinking`, the options that carry the security rules.
- One module per provider: a version and an update entry per vendor for what is an id and two env values.
- Trusted providers: skips `requireLocalEmailVerified` and reopens pre-registration takeover.
- Letting a callback end the impersonation through the stop path: a second copy of the stop logic inside an OAuth callback.

## Consequences

- A project adds the `auth` key to `src/gato.config.ts` by hand (the file is a seed); without it nothing changes.
- Adding a provider is one config line, two env values and the redirect URI `${APP_URL}/api/auth/callback/<id>` registered at the provider.
- A replaced auth form (component handle) must call `authClient`, never post a native form to `/api/auth/sign-in/social`: the CSP `form-action` rule blocks it.
- Turning on email verification locks out existing unverified users until they verify.
- A user who signs up with a provider that reports an unverified email (Facebook often, Microsoft depending on the tenant) is refused, invited or not; such a user signs up with a password instead.

## Enforcement

- `src/shared/lib/modules/__tests__/gato-config-auth.test.ts`, `src/__tests__/architecture/gato-config-keys-auth.test.ts` (config contract).
- `src/shared/lib/auth/__tests__/auth-social-options.test.ts`, `account-linking.test.ts`, `social-provider-trust.integration.test.ts` (linking pin), `social-provider-verification-off.integration.test.ts` and `social-provider-verification-required.integration.test.ts` (unverified email), `social-superadmin-allowed.integration.test.ts`, `superadmin-social.test.ts`, `impersonation-block.test.ts`, `social-error-codes.integration.test.ts` (recorded `?error=` values), `provider-profile.test.ts`, `user-profile-rules.test.ts`.
- `auth-password-session-options.test.ts`, `password-reset-revocation-bound.integration.test.ts`, `email-verification-required.integration.test.ts`, `auth-startup-checks.test.ts`.
- `src/shared/lib/auth/` is critical in `mutation-gate.json`.

## Sources

- `docs/specs/2026-12-17-dx5-auth-customization.md` (D2 to D8, D12, D13, D18, D19, Security analysis), `docs/plans/2026-12-17-dx5-auth-customization.md` (T2 to T9, T12).
- PRs #523, #525, #527, #528, #529, #530, #534; release note `docs/notes/2026-12-19-dx5-auth-customization-release.md`.
