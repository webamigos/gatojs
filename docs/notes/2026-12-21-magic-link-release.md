# Release note: magic link sign-in and passwords-off mode (squash body for `feat(auth):`)

GatoJS releases are cut by semantic-release from the squash commits (ADR-54), so this text is the body of the squash merge of `feat/magic-link` and the source for the GitHub release. Decision: [ADR-107](../adrs/107-magic-link-is-a-core-sign-in-method-set-in-gato-config-and-passwords-can-be-turned-off.md). Spec `docs/specs/2026-12-19-magic-link-sign-in.md`, plan `docs/plans/2026-12-19-magic-link-sign-in.md`.

## New

- **Sign-in by email link**, off by default: `auth: { magicLink: true }` in `src/gato.config.ts`, or `magicLink: { expiresInMinutes }` (5 to 60, default 15). Without the key a project gets no endpoint and no button.
- **Landing page `/magic-link`**: the link in the mail opens a page that names the account, and the user clicks once more to sign in. Mail scanners that open links do not use the link up.
- **Same answer for every address**: the request never says whether an account exists. Mail goes only to people who can sign in, at most once per address per 60 seconds, and an IP address gets 5 requests per minute.
- **Passwords-off mode**: `auth: { magicLink: true, password: { enabled: false } }`. The password endpoints answer 403 `PASSWORD_SIGN_IN_DISABLED`; the forgot, reset, set-password and sign-up pages redirect to `/sign-in`; the account and users screens hide password actions. Invitations from the users panel and `npm run admin:create` send the new mail `users.welcome-sign-in`, which links to the sign-in page.
- **Startup checks**: console mail with magic link is a warning in production and staging. With passwords off it is an error in production, because nobody could sign in. Passwords off together with a required sign-up field is a warning.
- Versions: core 0.78.0. `gatoFormat` stays 22; `gato-cli`, `create-gato-app`, `@gatojs/env` and other modules are unchanged.

## Turning it on in an existing project

`src/gato.config.ts` is a seed file that `gato update` never edits, so add the keys by hand. Set a real mail provider first (`MAIL_PROVIDER`).

## Behaviour changes for projects

- **`SignupMethod` has a new kind, `{ kind: "magic-link" }`.** A sign-up handler that switches on `method.kind` needs a branch for it.
- **An unverified password user who signs in by link** becomes verified and loses the password and the linked social accounts (better-auth `revokeUnprovenAccountAccess`). They can set a new password through "forgot password", unless passwords are off.
- **A link creates no new user while a module declares a required sign-up field.** Existing users still sign in.
- **A replaced sign-in form** (`auth.sign-in-form`) has to call `authClient.signIn.magicLink({ email, callbackURL })` itself.
- **`InviteUserDialogProps` has an optional `passwordEnabled`** (default `true`), next to `roles`. A replaced `users.invite-dialog` should read it to show the right text.
- **`/sign-in?email=...` prefills the email field**, also with passwords on.

## Before turning passwords off

- Mail becomes the only way in besides social sign-in. If mail delivery breaks, remove `password.enabled: false` and deploy: password sign-in and reset work again.
- **Stored passwords are kept, not deleted.** They are valid again once passwords are back on. That includes a password set in the meantime with `admin:create --password`, or by an admin through better-auth's `POST /admin/create-user`, which still accepts one.
- New users cannot register themselves while a module declares a required sign-up field; invite them instead.
- A project that adds its own password endpoints through an auth plugin has to block them itself: the switch covers the better-auth core password paths (`PASSWORD_PATHS` in `src/shared/lib/auth/password-switch.ts`).

## Errors on `/sign-in?method=magic-link&error=...`

Recorded from better-auth 1.7.30 in `src/shared/lib/auth/__tests__/magic-link-error-values.integration.test.ts`, which fails when an upgrade changes them.

| Case                                                                                    | `error`                 |
| --------------------------------------------------------------------------------------- | ----------------------- |
| Link already used, or expired                                                           | `INVALID_TOKEN`         |
| Suspended account (better-auth answers a plain 403, GatoJS turns it into this redirect) | `BANNED_USER`           |
| Sign-up closed for this address                                                         | `SIGNUP_DISABLED`       |
| Opened while impersonating                                                              | `IMPERSONATION_BLOCKED` |

Lesson: a refusal thrown while the session is created skips better-auth's own error redirect. A new check in `session.create.before` needs a test of what the browser gets.

## Known follow-ups

- On the accept-invitation page with passwords off, "Sign in" and "Create account" both lead to the sign-in page.
- "Enter your email and we will send you a sign-in link." stays visible above "Check your inbox".

## Merge checklist

- [ ] CI is green on the PR to `main`, including e2e and the mutation gate.
- [ ] `gato-security-review` on the whole `feat/magic-link` diff: no open high or critical finding.
- After the merge: gatojs-docs and gatojs-website (T7). No npm publish is needed.

Task PRs: #586 (T1), #589 (T2), #590 (T3), #592 (T4), #593 (T5), #595 (merge of `main`).
