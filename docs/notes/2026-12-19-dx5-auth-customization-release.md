# Release note: auth customization without eject (DX 5) (squash body for `feat(auth):`)

GatoJS releases are cut by semantic-release from the squash commits (ADR-54), so this text is the body of the squash merge of `feat/dx5-auth-customization` and the source for the GitHub release. Decisions: ADR-103 (auth settings and social providers are data in `gato.config.ts`) and ADR-104 (every user creation path goes through one gate). Spec `docs/specs/2026-12-17-dx5-auth-customization.md`, plan `docs/plans/2026-12-17-dx5-auth-customization.md`.

## New

- **`auth` in `src/gato.config.ts`**: `password.minLength` (8 to 128), `session.expiresInDays` (1 to 90) and `refreshAfterHours`, `emailVerification` (`"off"` or `"required"`), `socialProviders` and `socialSignInForSuperadmin`. A wrong value stops startup with a `<path>: <problem>` line.
- **Social sign-in in core**: any better-auth built-in provider id; Google, GitHub and Microsoft are tested and labelled, other ids need a `label`. Credentials in env `AUTH_<ID>_CLIENT_ID` and `AUTH_<ID>_CLIENT_SECRET` (`@gatojs/env` `socialProviderEnvRules`); redirect URI `${APP_URL}/api/auth/callback/<id>`. Buttons on the sign-in and sign-up cards in config order, an account page "Sign-in methods" section (connect, disconnect, the last method stays). Linking is pinned (verified local email, no trusted providers, same email only), OAuth tokens are encrypted, superadmins are excluded unless `socialSignInForSuperadmin: true`.
- **Slots** `auth.sign-in.header|footer`, `auth.sign-up.*`, `auth.forgot-password.*`, `auth.reset-password.*` and `auth.methods`; **component handles** `auth.sign-in-form`, `auth.sign-up-form`, `auth.forgot-password-form`, `auth.reset-password-form`; a "No account yet? Sign up" link when public sign-up is on.
- **Sign-up fields and consents**: `src/features/<x>/signup.ts` (`defineSignupFields`) and `src/features/<x>/signup.server.ts` (`defineSignupHandler`), validated on the server for password and social sign-up. The `legal` module ships a terms acceptance field (`legal` 0.3.0).
- **Email verification** (opt-in): verification mail `auth.email-verification`, "Send the link again", startup checks.
- Versions: core 0.76.0, `legal` 0.3.0 (requires core `>=0.76.0`), `gato-cli` 0.37.0, `create-gato-app` 0.6.3, `@gatojs/env` 0.8.0, `gatoFormat` 22 (two new module file kinds). The previous `gato-cli` refuses format 22 with the existing "update gato-cli" message.

## Behaviour changes for projects

- **The sign-up gate runs on every user creation path** (`databaseHooks.user.create.before`): OAuth callbacks, the ID-token form of `/sign-in/social`, magic link, email OTP. **Any other path is refused with `SIGNUP_DISABLED`**, including a path of a project's own `authPlugin` that creates users; such a path needs a reviewed entry in GatoJS, or the users must be created through `/admin/create-user`. (The gate itself shipped as a core patch in 0.120.1, #520; DX 5 builds on it.)
- **While any enabled module declares a required sign-up field, only `/sign-up/email` and the OAuth callback create users**; magic link, email OTP and other self-service paths answer `SIGNUP_DISABLED`, and provider buttons on the sign-in page cannot sign up a new user (`auth.error-social-sign-up-first`).
- **Add the `auth` key by hand**: `src/gato.config.ts` is a seed file, so `gato update` does not touch it. Without the key nothing changes (8-character passwords, 7-day sessions, no providers, verification off).
- **Impersonation**: `/sign-in/social`, every `/callback/*` and `/account-info` are refused while impersonating; a callback that completes during an impersonation (a sign-in started earlier in another tab) redirects to `/sign-in?error=IMPERSONATION_BLOCKED` and the impersonation session stays.
- **`/unlink-account` reads the session from the database** (it joins the session gate's authoritative paths), so a session revoked by a password reset cannot disconnect a sign-in method through the 5-minute cookie cache.
- **ID-token sign-in and linking are refused** (`SOCIAL_ID_TOKEN_NOT_SUPPORTED`, 400); the `idToken` from a provider is never stored.
- **Password messages carry `{min}`**: `error-password-too-short`, `new-password-placeholder`, `error-new-password-too-short` and `PASSWORD_TOO_SHORT`. Overrides in `src/gato.messages.ts` without `{min}` stay valid (ADR-97) but show no number.
- **Invite passwords**: the random password of an admin invite is now 128 characters; `admin:create` generates `max(20, minLength)` characters.
- **Email verification locks out existing unverified users** until they verify: turning on `emailVerification: "required"` on a live app means every user with `emailVerified: false` sees "verify your email" at the next sign-in. Startup refuses `production` when verification is required but mail only goes to the console (`staging` warns), and warns when public sign-up and `MULTI_ORG` are on while verification is off (the residual pre-registration case of the spec); both checks run only when `TARGET_ENV` is `staging` or `production`. An admin invitee (already verified) gets no verification mail next to the invitation.
- **Replaced auth forms and the CSP**: a form replaced through a component handle must call `authClient.signIn.social(...)` and send `signupFields`; a native `<form action="/api/auth/sign-in/social">` is blocked by the CSP `form-action` rule.
- **Names**: Unicode format characters (`\p{Cf}`) and line and paragraph separators (U+2028, U+2029) are stripped from provider profiles and refused by the name rules, except U+200C and U+200D. A name with no visible character (only white space, joiners or blank fillers such as U+3164 and U+2800) is refused; a provider name like that falls back to the email local part.
- **A failing sign-up handler fails the sign-up** (owner decision 2026-12-19, T14b): when a `defineSignupHandler` throws, later handlers do not run, the sign-up is undone (the user, an organization it created, an accepted invitation back to `pending`) and no sign-up event is emitted. `/sign-up/email` answers 400 `SIGNUP_HANDLER_FAILED` and the OAuth callback redirects with `?error=SIGNUP_HANDLER_FAILED` (`core.auth-errors.signup-handler-failed`).
- **`termsVersion` in the legal config** (owner decision 2026-12-19, T14b): the sign-up terms field uses a new `termsVersion` (positive integer, default `1`) instead of the cookie banner's `consentVersion`, so re-asking about cookies no longer refuses open sign-up forms with `SIGNUP_CONSENT_OUTDATED`. A project that raised `consentVersion` for its terms sets `termsVersion` to the version its users accepted.
- **Connecting a sign-in method that fails** returns to the account page with an error toast instead of the sign-in page; an impersonation refusal on an OAuth callback names the provider (`&provider=<id>`).

## Lesson: the real `?error=` values

The spec inferred the callback error values; the T5 integration tests recorded what better-auth 1.7.30 actually puts in `?error=`, and the sign-in page maps those literals (`src/features/auth/lib/social-error.ts`). better-auth's own OAuth refusals and `validateUserInfo` refusals arrive in lower case (`account_not_linked`, `signup_disabled` for implicit sign-up off, `email_not_found`, and `email_not_verified` for an unverified provider email, which is not the upper-case `EMAIL_NOT_VERIFIED` of password sign-in), while an `APIError` thrown in a GatoJS hook keeps its upper-case code (`SIGNUP_DISABLED` from the gate, `SOCIAL_SIGN_IN_NOT_ALLOWED`, `BANNED_USER`); `IMPERSONATION_BLOCKED` comes from GatoJS's own redirect. Map callback errors from recorded values (`src/shared/lib/auth/__tests__/social-error-codes.integration.test.ts`), never from documentation or a guess, and re-record them on a better-auth upgrade.

## Decisions to confirm by the owner

1. **Unverified provider email** (T5 security review, PR #528; owner decision 2026-12-19, T14b): an unverified provider email creates no user in either verification mode, even with an invitation; an invitee whose provider does not verify the email signs up with a password from the invitation link. Plan behavior 13 expected an unverified row plus a verification mail in `required` mode. Decided: refuse.
2. **Joiners in names** (PR #528): U+200C and U+200D stay allowed for Persian and Indic scripts and emoji sequences; every other format character is stripped or refused. Recommended: keep.
3. **`BANNED_USER` on the callback shows the generic message** (PR #529), as the plan says ("anything else → generic"); a specific banned-user text would be a spec change. Recommended: keep generic (it reveals nothing about the account).
4. **Invited sign-up still needs email verification** in `required` mode (PR #534): the spec does not say whether an emailed invitation proves the address. Recommended: keep verification for now; counting the invitation as proof is a later, separate decision.
5. **Proposed `allowed` entries for `mutation-gate.json`** (a human adds them; equivalents or message-only, reasons from the reviewers): see the list below.

### Proposed `allowed` entries

Collected from PR #528 (T5) and #531 (T10) and from a final `npm run test:mutation:task` over the 19 changed critical files on 2026-12-19 (569 mutants: 442 killed, 8 timed out, 75 survived, 44 without unit coverage; score 79.09%). The reasons are the reviewers'; a human decides.

Equivalent:

- `src/shared/lib/auth/unverified-social-signup.ts`: the `catch` block → `{}` and the refusal object → `{}` (the user-create gate refuses again with the same code); `error instanceof APIError && error.body?.code` → `true` (only coded `APIError`s or database errors reach it).
- `src/shared/lib/auth/social-sign-in-hook.ts:57` `invitationId !== null` → `false` and its block → `{}` (the hint is read only on user creation and only picks among the email's own invitations).
- `src/shared/lib/auth/superadmin-social.ts:59` `typeof user.id === "string"` → `true` (`findUserById(undefined)` returns null, so the refusal is the same).
- `src/shared/lib/auth/social-providers.ts:19` `key === undefined` → `false` (the result is the same `null`).

Message or log text only:

- `src/shared/lib/auth/unverified-social-signup.ts:15` `"The provider has not verified this email address"` → `""` (`errorDescription` is never rendered).
- `src/shared/lib/auth/signup-handlers.ts:33` `"[AUTH] Sign-up handler failed"` → `""` and `:36` `"unknown"` → `""` (log text).
- `src/shared/lib/auth/signup-field-validation.ts:97` `"The consent version is outdated"` → `""` and `:102` `"Invalid sign-up field"` → `""` (the UI translates by code).

Stale entry to remove: `src/shared/lib/auth/index.ts` `StringLiteral` `""` → `"Stryker was here!"` ("better-auth validates name as a required string before the hook"): the code it described is gone, and the same mutant on the new `appUrl` line 161 is killed, so the gate reports the entry as stale.

Not proposed as `allowed` (untested, not equivalent): every other survivor or no-coverage mutant of the run sits in `src/shared/lib/auth/user-create-hooks.ts` (27), `unverified-social-signup.ts` (the rest of its 34), `index.ts` (hooks wiring, 17 plus 6 timeouts), `social-sign-in-hook.ts` (15) and `signup-field-validation.ts` (the rest of its 20). The T5 and T10 reviewers applied these mutants by hand and the integration tests killed them; Stryker has no integration report on this branch, so `npm run test:mutation:gate` still lists them. Run `npm run test:mutation:integration` (hours on the full config) or allow them with the reason "killed by the integration tests (checked by hand in #528/#531)".
