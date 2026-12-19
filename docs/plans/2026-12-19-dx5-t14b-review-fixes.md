# DX5 T14b: fixes from the whole-branch review

Task mode: strict (GatoJS repository). Branch `fix/dx5-t14b-review-fixes` from `chore/dx5-t14-release`, PR into `feat/dx5-auth-customization`.

The whole-branch `gato-code-review` and `gato-security-review` of DX5 (2026-12-19) found cross-task bugs that the per-task reviews (#520–#535) could not see. This task fixes the confirmed ones. Findings that need an owner decision (an invite link plus an unverified provider email, swallowed sign-up handler failures, the terms version sharing the cookie consent version) are not in scope; they go to the DX5 main PR.

## A. A failed "Connect" returns to the account page

`src/features/auth/components/sign-in-methods-list.tsx` calls `authClient.linkSocial({ provider, callbackURL: "/account" })` without `errorCallbackURL`. better-auth then redirects callback-side failures (for example `email_doesn't_match`, `account_already_linked_to_different_user`) to `onAPIError.errorURL`, the sign-in page, with a generic social sign-in message while the user is signed in.

Change: pass `errorCallbackURL: "/account"`; better-auth appends `?error=<code>`. `SignInMethodsList` reads the `error` search parameter (`useSearchParams`) once on mount and shows `toast.error(t("error-connect"))` for any value except `access_denied` (the user cancelled at the provider).

Behaviours:
- connect GitHub → `authClient.linkSocial` is called with `{ provider: "github", callbackURL: "/account", errorCallbackURL: "/account" }`.
- render with search params `error=email_doesn't_match` → one toast `"Could not connect the sign-in method."` (en).
- render with `error=account_already_linked_to_different_user` → the same toast, shown once (not again on re-render).
- render with `error=access_denied` → no toast.
- render without `error` → no toast.

## B. The impersonation refusal names the provider

`impersonationRefusal` in `src/shared/lib/auth/impersonation-block.ts` redirects `/callback/:id` to `${APP_URL}/sign-in?error=IMPERSONATION_BLOCKED` without `provider`; `socialErrorMessage` needs a configured provider for that code, so the page shows the generic message.

Change: for `/callback/<id>` append `&provider=<id>` (URL-encoded). The code stays in `PROVIDER_KEYS`.

Behaviours (APP_URL `http://localhost:3000`):
- `impersonationRefusal("/callback/github")` → `{ redirect: "http://localhost:3000/sign-in?error=IMPERSONATION_BLOCKED&provider=github" }`.
- `impersonationRefusal("/callback/microsoft")` → `{ redirect: "http://localhost:3000/sign-in?error=IMPERSONATION_BLOCKED&provider=microsoft" }`.
- `impersonationRefusal("/callback/a b")` → the provider is encoded: `...&provider=a%20b`.
- `impersonationRefusal("/link-social")` → unchanged JSON body `{ code: "IMPERSONATION_BLOCKED", message: "This action is not available while you act as another user" }`.
- `socialErrorMessage({ error: "IMPERSONATION_BLOCKED", provider: "github", providers: [{ id: "github", label: "GitHub" }] })` → `{ key: "auth.error-social-impersonating", values: { provider: "GitHub" } }` (existing behaviour, keep).

## C. No verification mail for a user who is already verified

With `emailVerification: "required"`, an admin invite (`invite-user-command.ts`, `withInviteSignup`) creates the user with `emailVerified: true`, but better-auth `sendOnSignUp` still calls `sendVerificationEmail`, so the invitee gets a pointless "verify your email" mail next to the invitation.

Change: in `src/shared/lib/auth/index.ts`, `sendVerificationEmail` returns without sending when `user.emailVerified === true`. Extract the callback into a named, testable function in `src/shared/lib/auth/email-verification.ts` (for example `sendVerificationEmailUnlessVerified`), so it can be unit-tested with a mail spy.

Behaviours:
- user `{ email: "a@example.com", emailVerified: true }` → no mail is sent.
- user `{ email: "a@example.com", emailVerified: false }` → one mail with template `emailVerificationEmail` to `a@example.com`, `verifyUrl` from `withVerifiedCallback(url)` (existing behaviour).
- Integration (`email-verification-required.integration.test.ts`): `required` mode, admin invites `invitee@example.com` → the mail outbox for that address has the invitation mail and no verification mail.

## D. Names that look blank or break lines

`user-profile-rules.ts` and `provider-profile.ts` reject or strip only `\p{Cc}` and `\p{Cf}` (keeping U+200C/U+200D). U+2028/U+2029 and blank-looking letters pass.

Change:
- `userNameSchema` also rejects `\p{Zl}` and `\p{Zp}`, and rejects a name with no visible character: after removing white space, U+200C, U+200D and the blank fillers U+115F, U+1160, U+3164, U+FFA0, U+2800, nothing remains.
- `normalizeProviderProfile` strips `\p{Zl}\p{Zp}` like control characters, and treats a cleaned name with no visible character as empty (falls back to the email local part, then the email).

Behaviours (`userNameSchema.safeParse`):
- `"Ada Lovelace"` → success.
- `"زهرا‌محمدی"` (with U+200C) → success.
- `"Ada Lovelace"` → failure.
- `"Ada "` → failure.
- `"ㅤ"` → failure.
- `"⠀⠀"` → failure.
- `"ᅟᅠ"` → failure.
- `"ﾠ"` → failure.
- `"‍"` → failure.
- `"Aㅤ"` → success (a visible letter remains).

Behaviours (`normalizeProviderProfile`):
- `{ name: "Ada Lovelace", email: "ada@example.com", image: null }` → name `"AdaLovelace"`.
- `{ name: "ㅤ", email: "ada@example.com", image: null }` → name `"ada"`.
- `{ name: "⠀ ⠀", email: "ada@example.com", image: null }` → name `"ada"`.

Property (`test.prop`): for any string, a name accepted by `userNameSchema` contains no `\p{Cc}`, `\p{Zl}`, `\p{Zp}`, and no `\p{Cf}` other than U+200C/U+200D; `normalizeProviderProfile` always returns a name that `userNameSchema` accepts when the email local part is a plain ASCII word.

## E. Small fixes

- Invite password: `invite-user-command.ts` uses `randomBytes(96).toString("base64url")`, exactly 128 characters, equal to `maxPasswordLength`. Use `randomBytes(48)` (64 characters). Behaviour: the password passed to `signUpEmail` in an admin invite is 64 characters long and matches `/^[A-Za-z0-9_-]+$/`.
- `src/features/auth/extension-points.json`: the `auth.forgot-password-form` and `auth.reset-password-form` descriptions drop "sends signupFields as documented" and "never posts natively to /api/auth/sign-in/social" (those forms do neither): "Replace or wrap the forgot-password form. A replacement calls authClient." and the same for reset-password. Then `npm run gato -- generate`. Check whether the `auth` key description lists a "set-password" page; drop it if that page has no slot or handle.
- ADR-103 and the release note: the open sign-up warning fires only when `TARGET_ENV` is `staging` or `production`; say so.

No new tests for the docs and the JSON description; the existing generated-file and extension-point tests cover the regeneration.

## Files

- `src/features/auth/components/sign-in-methods-list.tsx` (+ its test)
- `src/shared/lib/auth/impersonation-block.ts` (+ test)
- `src/shared/lib/auth/index.ts`, `src/shared/lib/auth/email-verification.ts` (+ unit test, + integration test case)
- `src/shared/lib/auth/user-profile-rules.ts`, `src/shared/lib/auth/provider-profile.ts` (+ tests)
- `src/features/users/services/commands/invite-user-command.ts` (+ test)
- `src/features/auth/extension-points.json`, generated files, `docs/adrs/103-…`, `docs/notes/2026-12-19-dx5-auth-customization-release.md`

## Mutations to kill

- Dropping `errorCallbackURL` from the `linkSocial` call.
- Showing the connect toast for `access_denied`, or never showing it.
- Dropping the `provider` parameter from the impersonation redirect, or not encoding it.
- Sending the verification mail when `emailVerified` is `true` (removing the early return, flipping the condition).
- Removing `\p{Zl}` or `\p{Zp}` from either regex; removing any blank filler from the visible-character check; allowing an all-blank name.
- The provider-profile fallback not applied to a blank-looking name.
- The invite password length back at 96 bytes.

## Owner decisions (2026-12-19), sections F–H

The owner decided the three open findings: a separate `termsVersion`, and fix the other two.

## F. An unverified provider email never creates a user, even with an invitation

`refuseUnverifiedSocialSignup` (`src/shared/lib/auth/unverified-social-signup.ts`) lets an unverified provider email through when the server-side invitation hint matches it. Someone holding a leaked invite link and a provider that reports the invitee's address unverified gets a provider login on the invitee's account that survives a password reset.

Change: refuse every `create-user` via `oauth` with `emailVerified === false`, invitation or not; remove `hasMatchingInvitationHint`. Errors the sign-up gate raises first keep their code (the gate still runs first, so invite-only apps answer `SIGNUP_DISABLED`). Update ADR-103 (the "unless the server-side invitation hint …" clause) and the release note (decision 1) to the new rule: an invitee whose provider does not verify the email signs up with a password from the invitation link.

Behaviours (`refuseUnverifiedSocialSignup(data, context)`):
- `source: { action: "create-user", method: "oauth" }`, `user.emailVerified: false`, a matching invitation hint in the OAuth server context → `{ error: "email_not_verified", errorDescription: "The provider has not verified this email address" }`.
- the same without an invitation hint → the same refusal.
- `user.emailVerified: true` → `undefined`.
- `source.action` other than `"create-user"` (linking, sign-in) → `undefined`.
- the gate refuses (public sign-up off, no invitation) → `{ error: "SIGNUP_DISABLED", … }` from the gate, not `email_not_verified`. Keep it only if the current code still calls the gate on this path; otherwise the gate in `userCreateBefore` keeps answering first and this case is an integration behaviour below.
- Integration: an invited email, a social callback with an unverified email → redirect with `error=email_not_verified`; no `User`, `Account` or `Member` row for that email; the invitation stays `pending`.

## G. A failed sign-up handler fails the sign-up

`runSignupHandlers` (`src/shared/lib/auth/signup-handlers.ts`) logs a handler failure and goes on, so the user is created without, for example, a `LegalTermsAcceptance` row although the terms were required. Handlers run in `userCreateAfter`, which better-auth runs after the user row commits (`queueAfterTransactionHook`), so a throw alone does not roll the user back.

Change:
- `runSignupHandlers` logs the failure (as now) and then throws `codedError`-style `APIError("BAD_REQUEST", { code: "SIGNUP_HANDLER_FAILED", message })`; later handlers do not run.
- `userCreateAfter` catches that error, undoes the sign-up, then rethrows it: delete the organization it created (`membership.action === "create"`), delete the user (cascade removes `Member`, `Account`, `Session`), and set an invitation it accepted back to `pending`. No sign-up events are emitted (they run after the handlers; keep that order). The undo runs in one Prisma transaction; a failing undo is logged and the original error is still thrown.
- `SIGNUP_HANDLER_FAILED` gets messages in `src/app/messages/{en,pl}.json` under the auth error codes next to `signup-disabled` (en: "We could not finish creating your account. Try again."; pl: "Nie udało się dokończyć zakładania konta. Spróbuj ponownie."), and the sign-up and social error mapping shows it (`PLAIN_KEYS` in `social-error.ts` for the social callback).

Behaviours:
- `runSignupHandlers` with handlers `[a (ok), b (throws), c (ok)]` → rejects with code `SIGNUP_HANDLER_FAILED`; `a` ran, `c` did not; one `logger.error("[AUTH] Sign-up handler failed", { userId, module: "b", err: … })`.
- `runSignupHandlers` with all handlers ok → resolves; each ran once with its own module's values.
- Integration, password sign-up with `MULTI_ORG=true` and a project handler that throws → the sign-up answers `SIGNUP_HANDLER_FAILED`; no `User` with that email; no `Organization` created for it; no `user.signed-up`-style event recorded.
- Integration, invited sign-up (join) with a throwing handler → no `User`; the invitation is `pending` again; the organization's member count is unchanged.
- Integration, all handlers ok → the user, the membership and the handler's rows exist (existing behaviour).

## H. A separate `termsVersion` for the sign-up terms

`src/features/legal/signup.ts` uses `legalConfig.consentVersion`, which is the cookie banner's version (`consent/consent-record.ts`). Bumping it to re-ask about cookies makes open sign-up forms fail with `SIGNUP_CONSENT_OUTDATED` and records a terms version that never changed; changing the terms forces everyone to re-decide cookies.

Change: a new legal config key `termsVersion` (positive integer, default `1`, same validation and messages pattern as `consentVersion`: "termsVersion must be a positive integer") in `legal-config.ts`, `contracts/legal-config.schemas.ts` and the shipped `legal.config.ts`; `signup.ts` uses `termsVersion`. The cookie banner keeps `consentVersion`. Document the key wherever `consentVersion` is documented in the legal module (README or docs in the repo), and in the release note.

Behaviours:
- config without `termsVersion` → resolved `termsVersion` is `1`.
- `termsVersion: 3`, `consentVersion: 1` → the sign-up field `legal.terms` has `consent.version` `3`.
- `termsVersion: 0` → validation error "termsVersion must be a positive integer"; `1.5` → the same; `"2"` → the same.
- `consentVersion: 2`, `termsVersion: 1` → the sign-up field version is `1` (the cookie version does not leak into sign-up).
- a sign-up that submits terms version `1` while `termsVersion` is `2` → `SIGNUP_CONSENT_OUTDATED` (existing check, now keyed on `termsVersion`).

## Mutations to kill (F–H)

- Restoring the invitation-hint exception in `refuseUnverifiedSocialSignup`.
- `runSignupHandlers` swallowing the error again, or running later handlers after a failure.
- The undo not deleting the user, not deleting the created organization, or not restoring the invitation.
- `signup.ts` reading `consentVersion` instead of `termsVersion`; the `termsVersion` default not `1`; the schema accepting `0`.
