# Magic link sign-in: spec

Date: 2026-12-19 · Status: accepted (owner, 2026-12-19: every open question answered with the recommended option) · Plan: [`2026-12-19-magic-link-sign-in.md`](../plans/2026-12-19-magic-link-sign-in.md)

Owner goal (2026-12-19): ship magic link sign-in by 2026-12-26. The main use case is internal apps: employees sign their agreements separately when they start, so the app asks for no terms consent at sign-up, and passwords only get in the way. It must also behave correctly in public and multi-organization apps.

Base: `origin/main` at `0b24c233` (GatoJS 0.122.0, core 0.76.0, `gatoFormat` 22, better-auth `^1.7.29` with 1.7.30 installed, latest ADR 105). Task mode: strict (the GatoJS repository has `gato/gato.json`). Builds on DX 5: ADR-103 (auth settings and social providers are data in `src/gato.config.ts`) and ADR-104 (one gate for every user creation path).

## Brief

A user types their email on the sign-in card and clicks "Email me a sign-in link". GatoJS mails a single-use link that expires after a short time. Opening the link signs the user in. When the sign-up rules allow it, the link also creates the account: with an invitation for that address, or with public sign-up on. A project turns it on with one key in `src/gato.config.ts`. An internal app can also turn passwords off, which leaves the sign-in link as the only way in. better-auth's `magicLink` plugin does the token work. GatoJS adds the rest: the gate, eligibility, no account enumeration, the mail, the UI and the impersonation rules.

## Relation to the 2026-12-04 auth methods spec

`docs/specs/2026-12-04-auth-methods.md` (accepted, not started for magic link) planned an `auth-magic-link` **module** (its D17). DX 5 moved social providers from a module into core config (ADR-103) and shipped the gate (ADR-104). This spec does the same for magic link: D1 below replaces D17 of that spec. What it keeps from that spec:

- D3/D4: the path classification and the rule that a verified email finds its own pending invitation. Both have shipped in ADR-104 (`/magic-link/verify` is already a reviewed self-service path).
- D14: a used link proves the mailbox.
- The per-recipient cooldown idea of D17, the rate limits of D23, and the translated messages of D24.

## Goals

1. A project turns on magic link sign-in with `auth.magicLink` in `src/gato.config.ts`, with no env variable and no migration.
2. Magic link never bypasses the sign-up gate. With `AUTH_PUBLIC_SIGNUP=false` only an existing user or the holder of a pending invitation for that address gets in. `MULTI_ORG` decides the new user's organization, as it does for every other path. The ADR-104 required-fields rule stays.
3. The request endpoint reveals nothing about an address. Its response and its timing are the same for an unknown, suspended, ineligible or valid address, and GatoJS mails only addresses that can actually sign in.
4. Links are single use, hashed at rest, expire in 15 minutes by default, and survive corporate link scanners.
5. An internal app can run without passwords (`auth.password.enabled: false`). The sign-in card then shows only the link form. The forgot, reset and change password surfaces go away, and admin invites send a sign-in mail instead of a set-password mail.
6. Every user-visible text is an i18n key with `pl` and `en` text: card, states, errors, mail.
7. Existing projects see no change until they add the key.

## Non-goals

- Email OTP codes, passkeys, two-factor (the 2026-12-04 spec; separate work).
- Carrying sign-up fields (consents) through a magic link. While a module declares a required field, magic link does not create users (ADR-104, D2).
- An email domain allowlist ("only `@company.com`"), per-organization sign-in policy, binding a link to the requesting browser.
- An admin "send a sign-in link" button, magic link for email change, mobile deep links.
- Fixing the same timing gap in better-auth's `/request-password-reset` (it awaits mail delivery for known addresses only). It is listed as a follow-up.
- A `create-gato-app` wizard question about sign-in methods (follow-up).
- Social-only mode (passwords off, no magic link).

## Current state

| Claim | Status | Evidence or correction |
| --- | --- | --- |
| better-auth 1.7.30 is installed; `package.json` pins `^1.7.29` | verified | `node_modules/better-auth/package.json` (dx5-t14b worktree), `package.json` |
| `magicLink({ sendMagicLink, expiresIn, disableSignUp, storeToken, generateToken, rateLimit })`; `expiresIn` default 300 s; `storeToken` default `"plain"`, `"hashed"` = SHA-256 base64url; `allowedAttempts` is ignored (always 1) | verified | `better-auth/dist/plugins/magic-link/index.mjs`, `utils.mjs` |
| `POST /sign-in/magic-link` (body `email`, `name?`, `callbackURL?`, `newUserCallbackURL?`, `errorCallbackURL?`, `metadata?`) **always** creates a verification row `magic-link:<stored token>` with `{type, email, name}`, then awaits `sendMagicLink({ email, url, token, metadata }, ctx)` and answers `{ status: true }`. It never checks whether the user exists | verified | same file |
| `GET /magic-link/verify?token&callbackURL&newUserCallbackURL&errorCallbackURL` consumes the row atomically (`consumeVerificationValue`), so the token is single use. A GET consumes it, so a mail scanner that prefetches the URL burns the link | verified | same file |
| Verify creates an unknown user with `emailVerified: true`, `name: name \|\| ""`, source `{ method: "magic-link" }`. An `APIError` with a code thrown during creation redirects to `errorCallbackURL?error=<code>&error_description=<message>`. `disableSignUp` redirects with `new_user_signup_disabled`. Other literal codes: `INVALID_TOKEN`, `failed_to_create_user`, `user_not_found`, `failed_to_create_session` | verified | same file |
| An error thrown by `createSession` (ban: `BANNED_USER`; a GatoJS `session.create.before` refusal) is **not** wrapped in `redirectWithError`. What the browser gets (JSON error, `onAPIError.errorURL` redirect, or something else) is unknown | assumed | to record in the first integration test (plan T2), the same way the DX 5 callback values were recorded. Source check: the `BANNED_USER` throw comes from the `admin` plugin's `session.create.before` (`better-auth/dist/plugins/admin/admin.mjs:33-50`) |
| Whether an expired but unconsumed token redirects with `INVALID_TOKEN` (expiry filtered in `findVerificationValue`) | assumed | to record in the first integration test (plan T2). Source check: `findVerificationValue` returns an expired row after deleting it, then `consumeVerificationValue` finds none, so `INVALID_TOKEN` is likely |
| Verify on an existing user with `emailVerified: false` calls `revokeUnprovenAccountAccess`: it deletes **all** accounts (password, OAuth links) and sessions, then sets `emailVerified: true` | verified | `better-auth/dist/db/revoke-unproven-account-access.mjs` |
| Plugin rate limit: 5 per 60 s on paths starting with `/sign-in/magic-link` and `/magic-link/verify` (better-auth keys it by IP and path) | verified | `index.mjs` `rateLimit` |
| Callback URLs on verify pass better-auth `originCheck` (trusted origins), and the request endpoint uses `formCsrfMiddleware` | verified | same file |
| `/magic-link/verify` is in `SELF_SERVICE_CREATION_PATHS`, so the gate classifies it as self-service | verified | `src/features/auth/services/signup-policy.ts` |
| For `emailVerified: true` the gate picks the oldest pending, unexpired invitation for the email (no id needed). Without one, it refuses with `SIGNUP_DISABLED` unless public sign-up is on. A hinted invitation id wins when it is among those candidates (pending, unexpired, same email); the hint comes from the `/sign-up/email` body or, for OAuth, from the server-side OAuth state (`serverContextHint`), never from a callback URL. So a new user with invitations to two organizations joins the oldest one unless a hint names the other (D2) | verified | `src/shared/lib/auth/signup-decision.ts` (`admitSignup`, `invitationHint`, `serverContextHint`), `src/features/auth/services/signup-policy.ts` (`chooseInvitation`) |
| While any enabled module declares a required sign-up field, `userCreateBefore` refuses every self-service path except `/sign-up/email` and `/callback/:id` with `SIGNUP_DISABLED` | verified | `src/shared/lib/auth/user-create-hooks.ts` (`requiresSignupFields`) |
| `legal` declares its terms field only when `signupTermsAcceptance` is true (default `false`) | verified | `src/features/legal/signup.ts`, `legal-config.ts` |
| Sign-up handlers get `method` from `signupMethodOf`, which answers `{ kind: "password" }` for every non-OAuth path, so a magic-link sign-up would be reported as `password` | verified | `user-create-hooks.ts`, `signup-handlers.ts` (`SignupMethod`) |
| A new magic-link user's organization name and membership name fall back to the email's local part, but the `User.name` row stays `""` | verified | `signup-decision.ts` (`localPart`), plugin `name: name \|\| ""` |
| The gate's join marks the invitation accepted, so `/accept-invitation/<id>` after a sign-up by invitation shows an invitation that is no longer pending | verified | `joinOrganizationCommand` updates the invitation to `accepted` in the member transaction (`src/features/organizations/services/commands/member-commands.ts`); `signup-undo.ts` puts it back to `pending` |
| No `secondaryStorage` is configured, so `reserveVerificationValue` (DB-backed, exclusive by primary key) is available for a per-address cooldown | verified | `src/shared/lib/auth/index.ts`, `internal-adapter.mjs:990` |
| `AUTH_RATE_LIMIT_RULES` has only `/send-verification-email` (3/60 s). Redis-backed storage is used when Redis is configured | verified | `src/shared/lib/auth/rate-limit-config.ts` |
| `auth` settings: `password.minLength`, `session.*`, `emailVerification`, `socialProviders`, `socialSignInForSuperadmin`. Validated by `authProblems`, wired in `index.ts` through `resolveAuthSettings` | verified | `src/shared/lib/modules/gato-config-auth.ts`, `gato-config.ts:107,416` |
| `src/gato.config.ts` is `defineGatoConfig({})` in the repository and is a seed file (copied once into new projects) | verified | `src/gato.config.ts`, `gato/gato.json` `seedFiles` |
| `emailAndPassword` is always on. The invite command creates the user through `auth.api.signUpEmail` with a random 128-character password inside `withInviteSignup` (marks `emailVerified: true`), then mails a welcome set-password link | verified | `index.ts`, `src/features/users/services/commands/invite-user-command.ts`, `user-create-hooks.ts` |
| `admin:create` creates the user through `auth.api.createUser` with a password and `emailVerified: true` | verified | `scripts/lib/admin-create.ts:101-107` |
| `/reset-password` creates a credential account when the user has none, so a magic-link-only user can still set a password through "forgot password" | verified | `better-auth/dist/utils/password.mjs` (`resetCredentialPassword`) |
| `/request-password-reset` simulates work for unknown emails but awaits `sendResetPassword` (SMTP) for known ones, a timing difference | verified | `better-auth/dist/api/routes/password.mjs:59-70`, `index.ts` `sendResetPassword` |
| Mail: `sendCoreMail` picks the locale from the request (`NEXT_LOCALE` cookie, then the referer path, then the default locale). Core templates use `defineEmail({ id: "auth.<x>", sensitive: true, ... })` with texts in `src/features/auth/i18n/<locale>.json` under `emails`. Sensitive mail is never queued | verified | `index.ts`, `src/shared/lib/mail/request-locale.ts`, `emails/password-reset.tsx`, `send-email.ts:300` |
| Impersonation blocks `/sign-in/social` and the `/callback/` prefix. Only `/callback/` gets a redirect refusal (`/sign-in?error=IMPERSONATION_BLOCKED&provider=`); everything else gets JSON 403 | verified | `src/shared/lib/auth/impersonation-block.ts` |
| Superadmin exclusion exists only for social paths (`assertSocialSessionAllowed` in `session.create.before`, `validateSocialUserInfo`) | verified | `src/shared/lib/auth/superadmin-social.ts`, `index.ts` |
| The sign-in card is `SignInForm` (email, password, forgot link, `slots.methods`, an optional sign-up link). Page messages come from `signInPageMessages` and `social-error.ts` maps recorded `?error=` values to keys | verified | `src/features/auth/components/sign-in-form.tsx`, `src/features/auth/lib/{sign-in-page-notice,social-error}.ts` |
| Auth slots and component handles exist (`auth.sign-in.header/footer`, `auth.methods`, `auth.sign-in-form`, ...) | verified | `src/features/auth/slots.ts`, `components.ts` |
| The account page always renders `ChangePasswordForm`; the "Sign-in methods" section lists account rows (a magic-link-only user has none) | verified | `src/app/[locale]/(app)/account/page.tsx`, `sign-in-methods-section.tsx` |
| The accept-invitation page offers "Sign in" (`/sign-in?next=/accept-invitation/<id>`) and "Sign up" (`/sign-up?invitationId=<id>`) | verified | `src/app/[locale]/accept-invitation/[id]/page.tsx` |
| Startup checks error in `production` (warn in `staging`) when verification is required but mail goes to the console | verified | `src/shared/lib/auth/auth-startup-checks.ts` |
| `Referrer-Policy: strict-origin-when-cross-origin` is a default security header | verified | `src/shared/lib/security-headers.ts` |
| ~~The e2e build uses the repository's `src/gato.config.ts` (`{}`), so no DX 5 config variant runs in e2e~~ Corrected while planning: `npm run test:e2e` uses `{}`, but `npm run test:e2e:gato` builds a copy with the overlay `scripts/gato/e2e/overlay/src/gato.config.ts` (`auth.socialProviders`) and the fixture module, whose `signup.ts` declares required fields (`fixture.company`, `fixture.terms`). In that build magic link cannot create users (D2), so its e2e covers existing users only | verified | `scripts/gato/e2e/build-app.mjs`, `playwright.config.ts` (`gatoOverlay`), `src/test/fixtures/signup-module/signup.ts` |
| The CLI packages do not read `auth` settings (only `@gatojs/env` holds the social provider env names) | verified | `grep` in `packages/*/src` |
| Plugin database hooks run **before** the core `databaseHooks` (better-auth pushes `plugin:<id>` entries first, `user` last). `profileRulesPlugin` refuses a `name` of `""` with `INVALID_NAME`, so a magic-link user created with `name: ""` would be refused before `userCreateBefore` could fill it. The name must be set at request time: a `hooks.before` on `/sign-in/magic-link` sets `body.name` to the local part, which better-auth stores in the verification row (plan T2) | verified | `better-auth/dist/context/helpers.mjs:16-47`, `db/with-hooks.mjs`, `src/shared/lib/auth/profile-rules-plugin.ts`, `user-profile-rules.ts` (`min(1)`) |
| A `hooks.before` result `{ context: { body } }` replaces body fields before the endpoint runs (`defu` with the hook result first) | verified | `better-auth/dist/api/dispatch.mjs:121,241` |
| `reserveVerificationValue` keys the row by `SHA-256("reserve:" + identifier)`; an expired row keeps the key until a cleanup deletes it, so a second reserve after expiry returns `false`. `findVerificationValue` on the same identifier deletes it when expired. The cooldown purges with a find before it reserves (plan T2) | verified | `better-auth/dist/db/internal-adapter.mjs:798-850,990-1030` |
| Every `?error=` on `/sign-in` goes through `socialErrorMessage`, and an unknown value shows `auth.error-social-generic`. Magic-link errors need their own marker (`method=magic-link` on `errorCallbackURL`) so they are not shown as social errors (plan T3) | verified | `src/features/auth/lib/sign-in-page-notice.ts`, `social-error.ts` |
| `onAPIError.errorURL` is `${APP_URL}/sign-in` (no locale, no marker) | verified | `src/shared/lib/auth/index.ts` |
| Core email templates live in `src/shared/lib/mail/emails/`. The id `<module>.<name>` picks the texts under `emails.<name>` of that module's i18n. The admin welcome mail is `users.welcome` (`welcome-set-password.tsx`, texts in `src/features/users/i18n`), so the sign-in variant is `users.welcome-sign-in`, not `auth.welcome-sign-in` (D3, D7) | verified | `src/shared/lib/mail/emails/index.ts`, `define-email.ts`, `src/features/users/i18n/en.json` |
| `users` is part of the core module (`src/features/users/**` in `gato/modules/core.json`), so there is no separate `users` version (D9) | verified | `gato/modules/core.json` |
| `src/shared/lib/auth/index.ts` is on the worker's import graph. Code it imports stays Next-free and loads mail through the dynamic import in `sendCoreMail` | verified | `docs/lessons/the-worker-reaches-the-registry-through-seven-core-files.md`, `src/__tests__/architecture/worker-graph-stays-next-free.test.ts` |
| `mutation-gate.json` already lists `src/shared/lib/auth/`, `src/features/auth/services/` and `src/features/users/services/` as critical, so no new entry is needed when the new rules live there (D9) | verified | `mutation-gate.json` |
| The webhooks plan reserves ADR 106 (`docs/plans/2026-12-19-webhooks-module.md` T9); webhooks ship first (owner, 2026-12-19), so magic link takes ADR 107 | verified | that plan |

## Decisions

### D1. Shape: a setting in core, a module, or docs only

Alternatives:
- (a) `auth.magicLink` in `src/gato.config.ts`, read by core. Core adds better-auth `magicLink(...)` to its plugin list and `magicLinkClient()` to the client, and owns the form, mail and rules.
- (b) An `auth-magic-link` module (2026-12-04 D17) with `auth.ts`, `auth-client.ts`, a slot contribution and its own mail.
- (c) Docs only: a project writes its own `authPlugin`.

Recommendation: (a). Most of the feature already lives in core: the gate path, the sign-in card, the mail registry, the impersonation and superadmin rules, and (D3) the password switch, which a module could not own without editing core files. DX 5 set the precedent for sign-in methods (ADR-103). A module would duplicate the wiring and still need new seams in the sign-in card. (c) leaves enumeration, the gate and scanners to every project.

Shape:

```ts
auth: {
  magicLink?: boolean | { expiresInMinutes?: number };
  password?: { minLength?: number; enabled?: boolean };
}
```

- `true` or an object turns it on. `expiresInMinutes` is an integer from 5 to 60, default 15.
- `password.enabled` defaults to `true` (D3).
- `authProblems` reports `auth.magicLink.expiresInMinutes: must be an integer from 5 to 60: <v>` and `auth.password.enabled: false needs auth.magicLink`.
- `password.enabled: false` is accepted only by the release that also enforces it (the passwords-off task). A release without that task refuses `false` at startup, so a project can never believe passwords are off while the endpoints still accept them.
- New ADR 107: "Magic link is a core sign-in method set in `gato.config.ts`; passwords can be turned off".

Decided by: owner, 2026-12-19 (option (a), as recommended).

### D2. Sign-in only, or sign-up too

Alternatives:
- (a) Sign-in and sign-up. better-auth `disableSignUp` stays `false` and the ADR-104 gate decides on verify.
- (b) Sign-in only (`disableSignUp: true`).
- (c) Sign-up only when invited.

Recommendation: (a). The gate already has the right rules for a verified email: a pending invitation for the address is enough, public sign-up admits anyone, and `MULTI_ORG` creates or joins an organization. (b) would make "accept an invitation by link" impossible, and that is the internal app's main flow. (c) duplicates the gate.

Details:

- **Eligibility before mailing.** `sendMagicLink` decides `canSignIn(email)` and mails only when it holds. That is the case when:
  - a user with that email exists and is not banned (an expired ban counts as lifted, as better-auth does), or
  - no user exists, no required sign-up field is declared, and public sign-up is on or a pending unexpired invitation exists for that address (case-insensitive, the gate's query).

  Otherwise there is no mail and the response is the same (D6). This keeps the app from mailing arbitrary addresses in invite-only mode.
- **Invite-only, unknown email.** No mail. The card always shows the same "check your inbox" state.
- **Invitation.** The "Sign in" path from an invitation page does **not** work unchanged: without a hint the gate joins the oldest pending invitation for the verified email, so a new user invited to two organizations who opens the second invitation's link would join the first one. GatoJS therefore carries the invitation as a server-side hint, the way DX 5 carries the OAuth one:
  - At request time, when the safe `callbackURL` is `/accept-invitation/<id>` (the invitation page's `next`), `sendMagicLink` looks the id up together with the eligibility queries (for every such request, so timing does not depend on the answer). Only when that invitation is pending, unexpired and addressed to the requested email does GatoJS store the id server-side next to the link's verification row (a row keyed by the stored token, expiring with the link).
  - At verify, the user-creation hook reads the hint by the token, never from the verify URL, the request body or `metadata`, and passes it to the gate as its invitation hint. The gate's existing rule re-checks it: a hint counts only while the invitation is still pending, unexpired and for that email; otherwise the gate falls back to the oldest pending invitation.
  - Without a hint (sign-in started anywhere else) the gate keeps picking the oldest pending invitation.

  The verify call sets `newUserCallbackURL` to the home path, because a new user's invitation was already accepted by the gate. `callbackURL` keeps `next` for an existing user, who still accepts on `/accept-invitation/<id>`.
- **Public sign-up, `MULTI_ORG=true`.** The new user owns a new organization named after the local part (existing rule).
- **Name.** On the magic-link path `userCreateBefore` fills an empty `name` with the email's local part, the value membership already uses, so the account page and member lists never show an empty name. The user can change it on the account page.
- **Required sign-up fields (ADR-104).** The rule stays: magic link does not create users while a required field exists. Eligibility mirrors it, so such an address gets no mail. The UI shows the same neutral state, plus the card's existing "No account yet? Sign up" link when public sign-up is on. If a link created before the field appeared is used anyway, verify redirects with `SIGNUP_DISABLED`, and the sign-in page shows `core.auth-errors.signup-disabled`.
- **`SignupMethod`** gains `{ kind: "magic-link" }`, and `signupMethodOf` maps `/magic-link/verify` to it. Widening this public type is listed in the release note: handlers that switch on `kind` need a branch.

Decided by: owner, 2026-12-19 (option (a), as recommended).

### D3. Password coexistence and a magic-link-only mode

Alternatives:
- (a) Two modes. Magic link alongside passwords (default when `magicLink` is on), and magic-link-only with `auth.password.enabled: false`.
- (b) Alongside passwords only; magic-link-only later.
- (c) better-auth `emailAndPassword.enabled: false`.

Recommendation: (a), with magic-link-only as its own task (T3), the first to cut if the deadline slips. (c) breaks the invite command (`signUpEmail`), `admin:create` and `/reset-password`, so GatoJS keeps better-auth's password support on internally and closes the HTTP surface itself.

In magic-link-only mode:

- **Endpoints.** A `hooks.before` refuses browser requests (`ctx.request` set) to these paths with 403 `PASSWORD_SIGN_IN_DISABLED`: `/sign-in/email`, `/sign-up/email`, `/request-password-reset`, `/reset-password`, `/change-password`, `/set-password`, `/send-verification-email`. Server calls such as the invite command's `signUpEmail` and `admin:create` are not refused.
- **Pages.** `/forgot-password`, `/reset-password` and `/set-password` redirect to `/sign-in`. `/sign-up` redirects to `/sign-in`, keeping `invitationId` out of the URL: the gate finds the invitation by the verified email. The sign-in card has the email field and "Email me a sign-in link" only. The "No account yet? Sign up" link and the "Forgot password?" link are hidden.
- **Account page.** `ChangePasswordForm` is not rendered, and "Sign-in methods" lists "Email link" as a method that cannot be removed.
- **Admin invite** (`users` module). The user is still created with an unusable random password. The welcome mail becomes "You have an account at {app}. Sign in", a link to `/sign-in?email=<address>` (prefilled), not a token: an invitation mail is often read days later. That is a new core email `users.welcome-sign-in` (D7), next to the existing `users.welcome`.
- **Accept-invitation page.** "Sign up" goes to `/sign-in?next=...` as well.
- **`admin:create`.** It keeps setting a password, but without `--password` it prints the sign-in URL instead of a generated password, so no unusable secret is printed.
- **Startup.** It errors when magic-link-only runs with `MAIL_PROVIDER=console` in `production` (warn in `staging`), because nobody could sign in.

In the alongside mode, nothing about passwords changes. Startup only warns about console mail.

Decided by: owner, 2026-12-19 (option (a): magic-link-only mode ships in this release as the last task and the first to cut if time runs short; open question 2).

### D4. Email verification

Alternatives:
- (a) A used link proves the mailbox. New users get `emailVerified: true` (better-auth does this). Existing unverified users are promoted by better-auth's `revokeUnprovenAccountAccess`, which deletes their password, OAuth links and sessions first.
- (b) Refuse magic link (no mail) for existing users with `emailVerified: false`.
- (c) Patch around better-auth to keep the password.

Recommendation: (a), documented. The wipe is a security property: a password set by someone who never proved the address (pre-registration by an attacker) must not survive the real owner's proof. Admin-invited users and `admin:create` users are already verified, so they are unaffected. Self-signed password users in apps with verification `off` lose the password on their first link sign-in and can set a new one through "forgot password" (verified: reset creates a credential row). With `emailVerification: "required"`, a link sign-in counts as verification, so the "verify your email" lock does not apply to magic-link users. The DX 5 decision that an invited password sign-up still needs verification is unchanged. (b) was open question 3; the owner chose (a).

Decided by: owner, 2026-12-19 (option (a): accept and document that better-auth deletes the password and social links of an unverified user on the first link sign-in; open question 3).

### D5. Superadmin, impersonation, session gate

**Superadmin.** Alternatives:
- (a) Allowed by default.
- (b) Excluded by default, with an `auth.magicLinkForSuperadmin` opt-in (mirrors `socialSignInForSuperadmin`).

Recommendation: (a), because the mailbox is already a superadmin credential: `/request-password-reset` mails a reset link to any user, superadmins included. Excluding magic link adds no protection unless reset is excluded too, and in magic-link-only mode it would lock superadmins out. The social exclusion exists because a third-party identity provider is a new trust root. A mailbox is not. The owner chose (a) (former open question 1). Had (b) been chosen, it would have needed:
- extend `assertSocialSessionAllowed`'s check to `/magic-link/verify` (code `MAGIC_LINK_NOT_ALLOWED`);
- make `canSignIn` answer false for superadmins, so they get no mail;
- in magic-link-only mode, refuse the config unless the opt-in is set.

**Impersonation.** `/sign-in/magic-link` and `/magic-link/verify` join `IMPERSONATION_BLOCKED_PATHS`. Verify is a browser navigation, so `impersonationRefusal` redirects it (like `/callback/`) to `/sign-in?error=IMPERSONATION_BLOCKED`, and the impersonation session stays. Without this, opening a link in the impersonating tab would replace the impersonation cookie with a real session of the link's owner, outside the audited impersonation flow.

**Session gate.** No change. Neither endpoint reads the session, and verify creates a fresh one through `createSession`, so the ban check (`BANNED_USER`) and GatoJS's `session.create.before` (active organization, service mode entry) run as on every path.

Decided by: owner, 2026-12-19 (superadmin option (a): allowed by default, no opt-in flag; open question 1).

### D6. Security

1. **No enumeration, same body.** The endpoint always answers `{ status: true }`. `sendMagicLink` never throws for an ineligible, banned, unknown or cooled-down address. The card shows one text for every case: `auth.magic-link-sent` ("If {email} can sign in here, a link is on its way. It works for {minutes} minutes.").
2. **No enumeration, same timing.** `sendMagicLink` runs the same eligibility queries for every address, then starts delivery **without awaiting it**: the promise is detached, and failures are logged with the masked address (`mask-email.ts`) and never thrown. The endpoint then returns in the same time whether or not mail goes out. better-auth writes the verification row for every request either way. Rows for ineligible addresses expire unused. The alternative, padding every response to a fixed floor, is rejected: SMTP latency varies beyond any fixed floor.
3. **Expiry.** 15 minutes default, 5 to 60 configurable (D1). Corporate mail delays and switching to a mail client make 5 minutes (better-auth default) too short. Decided (former open question 5).
4. **Single use, hashed.** Consumed atomically on verify (verified). `storeToken: "hashed"`, so a leaked `verification` table holds no usable links.
5. **Link scanners.** The mail does not link to the consuming GET. It links to a GatoJS landing page, `/{locale}/magic-link?token=...&next=...`. The page consumes nothing. On the server it reads the email of the token's verification row (by the token's hash, without deleting, updating or consuming the row) and shows "Continue as {email}" (D6.7) with a button that navigates to `/api/auth/magic-link/verify?token=...&callbackURL=<safe next>&newUserCallbackURL=<home>&errorCallbackURL=<the locale's /sign-in?method=magic-link, encoded>` (for `en`: `errorCallbackURL=%2Fen%2Fsign-in%3Fmethod%3Dmagic-link`). Outlook Safe Links, Defender and Mimecast prefetch the URL but do not click, so links survive in Microsoft 365 companies (the main internal-app case). An unknown, used or expired token shows the invalid-link text and no button. The cost is one click. A verify URL opened from anywhere else (`Sec-Fetch-Site` other than `same-origin`) is redirected to the landing page, so the page cannot be skipped by linking straight to the endpoint (security review, 2026-12-21); a browser that sends no `Sec-Fetch-Site` is let through. The page sends `Referrer-Policy: no-referrer` and loads no third-party resource, and the token is never rendered as text. Decided (former open question 4).
6. **Rate limits.**
   - Asking for a link (`/sign-in/magic-link`) keeps the plugin's limit of 5 per minute per IP. Opening one (`/magic-link/verify`) allows 30 per minute per IP, because people in one office share an address (owner, 2026-12-22). Both use Redis-backed storage when Redis is configured.
   - Above the opening limit the browser returns to the sign-in page (`errorCallbackURL` when it is on the app's origin) with `error=RATE_LIMITED` and a readable message. The token is not consumed, so the same link works later, until it expires.
   - How the minute is counted depends on the store: the in-memory one starts it again with each allowed request, Redis counts it from the first request.
   - With magic link off, requests to the verify path answer 404, but above the limit they get the same redirect.
   - On top of it, a per-address cooldown: one mail per address per 60 s, claimed as a `verification` row `throttle:magic-link:<sha256(lower(email))>` through `reserveVerificationValue`, which is exclusive under concurrency and needs no migration.
   - A suppressed request returns the same response.
   - `AUTH_RATE_LIMIT_RULES` gains only `/magic-link/verify` (30 per 60 s); custom rules win over plugin rules.
7. **Other device or browser, and login CSRF.** The link works on any device (phone mail, desktop browser) and is not bound to the requesting browser. Whoever opens a forwarded mail within its lifetime signs in, which the mail's footer says. An attacker who requests a link for a victim gains nothing: the session goes to whoever opens the mail.

   The reverse is a login CSRF: an attacker requests a link for **their own** account and sends it to the victim. If the landing page did not name the account, "Continue" would sign the victim into the attacker's account, and whatever the victim then types (data, uploads) would land there. So the landing page names the account before any session exists: "Continue as {email}", plus a "This is not me" link back to `/{locale}/sign-in` that sends no request touching the token (the token stays unconsumed and simply expires). The user confirms the account with the click; cross-device use keeps working. Showing the email to whoever holds the link is acceptable: the link was mailed to that address, and the holder can already sign in as it.
8. **Redirects.** The form passes `safeNextPath(next)`. better-auth origin-checks all three callback URLs. The landing page re-applies `safeNextPath` to `next` before building the verify URL. `errorCallbackURL` is always the locale's `/sign-in?method=magic-link`: the marker makes the sign-in page read `?error=` with the magic-link map, not as a social-provider error (current state; plan T3).
9. **Secrets in logs.** The mail is `sensitive: true` (never queued, body redacted where mail is observed). The token never appears in GatoJS logs. T1 checks that the dev console redacts the `token` query parameter on `/api/auth/magic-link/verify` and the landing page (`token` is already in `sensitive-keys.ts`).
10. **Locale.** The mail locale comes from `localeFromRequest(ctx.request)`, like password reset. The landing page and the error redirect use the locale from the link.

Decided by: owner, 2026-12-19 (landing page with a "Continue" button in front of verify, open question 4; link lifetime 15 minutes by default, configurable from 5 to 60, open question 5).

### D7. Mail

Alternatives:
- (a) Core emails in the core registry: `auth.magic-link` (props `signInUrl`, `expiresInMinutes`; subject, intro, button, footer with expiry and "ignore if you did not ask") and, for D3, `users.welcome-sign-in` (props `signInUrl`, `appName`). Both use `defineEmail`, `sensitive: true` for the first; texts under `emails.magic-link` in `src/features/auth/i18n/{pl,en}.json` and under `emails.welcome-sign-in` in `src/features/users/i18n/{pl,en}.json` (next to `users.welcome`).
- (b) A template owned by a module.

Recommendation: (a), because the method is core (D1). Projects change texts through `src/gato.messages.ts` and the template through `overrideEmail`, as for the other core emails. Every text is a key with `pl` and `en` text, never a literal.

Decided by: owner, 2026-12-19 (option (a), as recommended).

### D8. UI

Alternatives:
- (a) Extend the core `SignInForm`.
- (b) A contribution in the `auth.methods` slot.

Recommendation: (a). The link reuses the card's email field, and a slot contribution cannot read the form's field. The `auth.sign-in-form` handle lets a project replace the whole card. A replaced card must call `authClient.signIn.magicLink` with `metadata`-free arguments and the safe callbacks (documented).

- **Alongside mode.** Under the password button, a divider and an outline button "Email me a sign-in link" (`auth.magic-link-submit`). The button validates only the email and submits `authClient.signIn.magicLink({ email, callbackURL, newUserCallbackURL, errorCallbackURL })`.
- **Magic-link-only mode.** The card has the email field and that button as the primary action. The description changes to `auth.sign-in-description-magic-link`.
- **"Check your inbox" state.** It replaces the form with:
  - `auth.magic-link-sent` (with `{email}` and `{minutes}`);
  - "Send again" (`auth.magic-link-resend`), disabled for 60 s with a visible countdown;
  - "Use a different email" (`auth.magic-link-change-email`).
- **Landing page** `src/app/[locale]/(auth)/magic-link/page.tsx`. It shows `auth.magic-link-continue-title`, a description naming the account's email, the button `auth.magic-link-continue` ("Continue as {email}") and the link `auth.magic-link-not-me` ("This is not me") back to sign-in (D6.7). A missing, unknown, used or expired token shows `auth.error-magic-link-invalid` with a link back to sign-in. The page reads the email server-side without consuming the token.
- **Errors.** `?error=` on `/sign-in` maps **recorded** values only (DX 5 lesson). T1's integration test records every value and the map follows it. The expected set, all to be confirmed:

  | `?error=` value | Key |
  | --- | --- |
  | `INVALID_TOKEN` (used, expired, unknown) | `auth.error-magic-link-invalid` ("This sign-in link has expired or was already used. Request a new one.") |
  | `SIGNUP_DISABLED` | `core.auth-errors.signup-disabled` |
  | `INVITATION_INVALID` | `core.auth-errors.invitation-invalid` |
  | `SIGNUP_HANDLER_FAILED` | `core.auth-errors.signup-handler-failed` |
  | `IMPERSONATION_BLOCKED` | `auth.error-magic-link-impersonating` |
  | `BANNED_USER` | generic `auth.error-magic-link-generic`, per the DX 5 decision to keep ban generic, if better-auth redirects at all (Current state, assumed) |
  | anything else | `auth.error-magic-link-generic` |

  On the request endpoint, a 429 shows `auth.error-magic-link-rate-limited` and a network error shows `errors.connection`.
- **Extension points.** No new slot or handle. `auth.sign-in-form` covers replacement, and the landing page is not replaceable in v1. The `EXTENSION_POINTS.md` "Better-auth paths" section lists `/sign-in/magic-link` and `/magic-link/verify` for the auth module.

Decided by: owner, 2026-12-19 (option (a), as recommended).

### D9. Tests, versions, docs

Alternatives for e2e:
- (a) Magic link stays off by default. The e2e build enables it through a fixture config used only by the e2e build step.
- (b) Turn it on in the seed `src/gato.config.ts`, so new projects get it and e2e tests the shipped default.
- (c) Integration tests only.

Recommendation: (a). It keeps "no change without the key" (Goal 7, the DX 5 rule) and still proves the browser flow with mailpit. Decided (former open question 6). The fixture config is the existing e2e overlay `scripts/gato/e2e/overlay/src/gato.config.ts` (see Current state).

**Integration** (`npm run test:integration`, real Postgres, the production hook factories plus `magicLink` with a capturing sender). The test-writer writes these before the code:
- invite-only: an unknown email gets no mail and the same body; an email with a pending invitation gets a mail, and verify creates the user in the invitation's organization, marks the invitation accepted and redirects to `newUserCallbackURL`;
- two pending invitations for one address: a link requested from invitation B's page makes the new user a member of B's organization and leaves invitation A pending; a link requested elsewhere joins the oldest; a hint for another address's invitation is not stored;
- the landing page's server read returns the token's email and leaves the row, so verify still succeeds afterwards; an unknown, used or expired token reads as none;
- an existing user signs in;
- public sign-up with `MULTI_ORG=true` creates an organization named after the local part, and the user's `name` is the local part;
- a reused token gives `INVALID_TOKEN` (recorded);
- an expired token gives the recorded value;
- a required sign-up field: no mail for an unknown address, and verify of a pre-existing token redirects with `SIGNUP_DISABLED`;
- a banned user gets no mail, and verify of a token issued before the ban records its value;
- the per-address cooldown holds under two concurrent requests;
- impersonation: both paths are refused, and verify redirects;
- an unverified password user loses the credential account on verify (D4);
- a superadmin follows the D5 outcome;
- magic-link-only mode: each refused password path answers `PASSWORD_SIGN_IN_DISABLED`, and the invite command still creates a user;
- two organizations stay isolated (a join with an invitation of org A never touches org B);
- timing: the request returns before a slow sender resolves (a sender that never resolves still yields `{ status: true }`).

**Unit**:
- `authProblems` cases with literal messages;
- `canSignIn` table, and a `test.prop` that the response body is constant over arbitrary emails;
- the error-to-key map;
- key parity for `pl` and `en`;
- mail subject and body per locale as literals.

**E2E** (`core-auth`, invite-only): an admin invites an address, the address requests a link, mailpit `getLastMail`, the landing page, "Continue", and the user is signed in to the right organization. Also: an unknown address sees the same "check your inbox" text, and opening the same link a second time shows the invalid-link toast.

**Mutation (strict).** `npm run test:mutation:task` on the changed files. These are added to `mutation-gate.json`'s critical list by a human: `canSignIn`, the cooldown, the impersonation paths, the password switch.

**Versions.**
- Core minor: 0.78.0 (RBAC took 0.77.0), new config keys and a new `SignupMethod` kind.
- No `gatoFormat` change: no new module file kind, and `gato.config.ts` keys are typed data.
- `gato-cli` and `@gatojs/env` unchanged.
- `users` gets a minor for the welcome-mail variant, if users is a separate module version (it is a core feature today: check at T3).
- `create-gato-app` unchanged.

**Docs.**
- ADR 107.
- Release note `docs/notes/2026-12-2x-magic-link-release.md`. Its behaviour changes: unverified password users lose the password on first link use (D4), and `SignupMethod` is widened.
- `EXTENSION_POINTS.md`, regenerated.
- gatojs-docs: the auth-and-roles page (methods, gate), a "Magic link" guide (config, modes, scanners, superadmin) and the upgrade guide.

Decided by: owner, 2026-12-19 (e2e option (a): off by default, the GatoJS e2e build turns it on through a fixture config; open question 6).

## Task split (deadline 2026-12-26)

The plan [`2026-12-19-magic-link-sign-in.md`](../plans/2026-12-19-magic-link-sign-in.md) refines this split into seven tasks; this table stays as the spec's first estimate.

| Task | Content | Depends on | Target |
| --- | --- | --- | --- |
| T1 Server | `auth.magicLink` types and validation (`password.enabled` accepts only `true` until T3), plugin and client wiring, `sendMagicLink` (eligibility, cooldown, detached delivery), `auth.magic-link` mail, name fallback, `SignupMethod` `magic-link`, impersonation paths, startup checks, recorded `?error=` values, ADR 107 | none | 12-20 to 12-21 |
| T2 UI | Sign-in card (both modes), "check your inbox" state, landing page, error map, i18n `pl`/`en` | T1 signatures (tests can start in parallel) | 12-22 |
| T3 Magic-link-only | `password.enabled: false` accepted, password endpoint refusal, page redirects, account page, accept-invitation links, `users.welcome-sign-in` and the invite command, `admin:create` output | T1 | 12-23 |
| T4 Release | e2e with mailpit, release note, `EXTENSION_POINTS.md`, mutation gate run, gatojs-docs PR | T1 to T3 | 12-24 |
| Buffer | Review fixes, owner check | none | 12-25 to 12-26 |

At most two lanes in parallel (T2 and T3 after T1). If time runs short, T3 moves to a follow-up release, and T1, T2 and T4 still ship the alongside mode.

## Open questions

An answered question is moved to Decisions.

None. On 2026-12-19 the owner answered all six with the recommended option: superadmin allowed (D5), magic-link-only mode in this release as the last task (D3), the better-auth wipe accepted and documented (D4), the landing page (D6.5), 15 minutes from 5 to 60 (D6.3), off by default with an e2e fixture config (D9).
