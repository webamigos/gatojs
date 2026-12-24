# ADR-107: Magic link is a core sign-in method set in gato.config.ts, and passwords can be turned off

**Status:** Accepted
**Date:** 2026-12-21
**Decided by:** an agent with the owner (magic link spec D1 to D9, decided 2026-12-19)

## Context

Internal apps and invite-only products often want sign-in without a password: the user types an email, gets a link, clicks it. better-auth ships a `magicLink` plugin, but used as it is the plugin mails any address it is given, creates a user on verify for any address, links straight to the consuming GET (which mail scanners prefetch), and stores the token in plain text by default. A project that added it through its own `authPlugin` would also have to rebuild the sign-up gate (ADR-104), the impersonation rule, the mail template and the sign-in card for every project.

## Decision

Magic link is a core sign-in method, switched on by one key in `src/gato.config.ts`:

```ts
auth: {
  magicLink?: boolean | { expiresInMinutes?: number };
  password?: { minLength?: number; enabled?: boolean };
}
```

- **Config (D1).** `true` or an object turns it on; `expiresInMinutes` is an integer from 5 to 60, default 15 (`resolveAuthSettings`, `magicLinkProblems` in `src/shared/lib/modules/gato-config-auth.ts`). Without the key nothing changes: no plugin, no endpoint, no hook.
- **Wiring.** `magicLinkPlugins` (`src/shared/lib/auth/magic-link.ts`) adds better-auth `magicLink({ storeToken: "hashed", disableSignUp: false, expiresIn, rateLimit: { window: 60, max: 5 } })` before module `authPlugins` and the profile rules plugin.
- **Sign-up (D2).** Verify may create a user; the ADR-104 gate decides on `/magic-link/verify`. A required sign-up field still refuses magic-link sign-up. `SignupMethod` gains `{ kind: "magic-link" }`. The new user's name is set at request time to the email's local part (a `hooks.before` on `/sign-in/magic-link`), because better-auth runs plugin user hooks before the core ones; a client-supplied `name` is ignored.
- **Invitation hint (D2).** When the request's safe `callbackURL` is `/accept-invitation/<uuid>`, with or without a project-locale prefix, and that invitation is pending, unexpired and for the requested email, GatoJS stores its id in a `magic-link-invitation:<hash of token>` verification row; at verify the user-creation hook reads it by the token and passes it to the gate, which re-checks it. Nothing in the verify URL or the request body is read as a hint (`magic-link-invitation-hint.ts`).
- **Mail only to who can sign in, same answer for all (D2, D6.1, D6.2).** `createSendMagicLink` (`magic-link-delivery.ts`) runs the same eligibility queries for every address (`magic-link-eligibility.ts`: an existing user who is not banned, or a new address that public sign-up or a pending invitation admits), claims a per-address cooldown, and only then starts delivery without awaiting it. A failed delivery is logged with the masked address. The endpoint always answers `{ status: true }`.
- **Cooldown (D6.6).** One mail per address per 60 seconds, claimed through `reserveVerificationValue` on `throttle:magic-link:<sha256 of the lower-cased email>`, after `findVerificationValue` purges an expired row (`magic-link-cooldown.ts`).
- **Limits per IP (D6.6, changed 2026-12-22).** Asking for a link stays at the plugin's 5 per minute per IP. Opening one gets 30 per minute per IP (`AUTH_RATE_LIMIT_RULES`), because people in one office share an address and the sixth one used to get raw JSON. Above it, the auth route (`magic-link-rate-limited.ts`) sends the browser back to sign-in with `error=RATE_LIMITED` and a message; the token is not consumed. The route does it because the limiter answers before better-auth's hooks. The in-memory store restarts the minute with each allowed request; Redis counts it from the first.
- **Landing page (D6.5, D6.7).** The mail links to `/{locale}/magic-link?token=...&next=...` (`magic-link-url.ts`), not to the consuming GET, so link scanners consume nothing. The page names the account (`magicLinkEmailForToken` in `magic-link-preview.ts` reads the row without consuming it) against login CSRF.
- **Errors on verify.** better-auth redirects most failures to `errorCallbackURL`; a coded error thrown outside its redirect (the `admin` plugin's `BANNED_USER` from `session.create.before`) is turned into a redirect with `error=<code>` by a `hooks.after` on `/magic-link/verify` (`magic-link-verify-error.ts`), only to a same-origin URL.
- **Impersonation (D5).** Both paths join `IMPERSONATION_BLOCKED_PATHS`; verify redirects to `/sign-in?method=magic-link&error=IMPERSONATION_BLOCKED` and leaves the impersonation session and the token alone. Superadmins may use magic link (the mailbox is already their reset credential).
- **Mail (D7).** A core template `auth.magic-link` (`src/shared/lib/mail/emails/magic-link.tsx`, `sensitive: true`), texts under `auth.emails.magic-link`.
- **Passwords off (D3).** `auth.password.enabled: false` turns password sign-in, sign-up and reset off while keeping better-auth's password support for server calls. The HTTP endpoints answer 403 `PASSWORD_SIGN_IN_DISABLED` (`src/shared/lib/auth/password-switch.ts`), and the change-password and send-reset commands refuse, because they call better-auth without a request. It needs `auth.magicLink`; startup refuses it otherwise.
- **Second factor (added 2026-12-23).** With `auth.twoFactor` on, a link does not sign in a user who has the factor: verify redirects to sign-in with `error=SECOND_FACTOR_REQUIRED` and leaves the token unused (ADR-113). The setting cannot be combined with passwords off.
- **Startup.** A warning when magic link is on and mail goes to the console in `production` or `staging`; with passwords off it is an error in `production`. A warning when passwords are off and a module declares a required sign-up field, because new users then cannot register themselves.

## Rejected alternatives

- An `auth-magic-link` module: the gate path, the sign-in card, the mail registry, the impersonation rule and the password switch are core; a module would duplicate the wiring and still need new seams in core files.
- Docs only (a project's own `authPlugin`): every project would rebuild enumeration protection, the gate and scanner protection, and most would get one of them wrong.
- A mail link straight to `/api/auth/magic-link/verify`: Outlook Safe Links, Defender and Mimecast prefetch it and consume the token before the user clicks.
- Sign-in only (`disableSignUp: true`): accepting an invitation by link, the main internal-app flow, would be impossible.

## Consequences

- A sign-up handler that switches on `method.kind` needs a `"magic-link"` branch.
- An existing user with `emailVerified: false` who signs in by link becomes verified and loses their password and social links (better-auth `revokeUnprovenAccountAccess`), as the spec accepts (D4).
- Turning magic link on with `MAIL_PROVIDER=console` in production only warns; nobody receives a link until a provider is set.
- With magic link off, the verify path answers 404, but a client that exceeds its limit is also redirected to sign-in.
- Code imported by `src/shared/lib/auth/index.ts` stays Next-free; mail goes through `sendCoreMail`'s dynamic import.

## Enforcement

- `src/shared/lib/auth/__tests__/magic-link.integration.test.ts`, `magic-link-required-fields.integration.test.ts`, `magic-link-off.integration.test.ts`: the request, delivery, verify and gate behaviours on real Postgres.
- `src/shared/lib/auth/__tests__/magic-link-error-values.integration.test.ts`: the values better-auth 1.7.30 answers, recorded as literals.
- `src/shared/lib/auth/__tests__/magic-link-open-limit.integration.test.ts`, `magic-link-rate-limited.test.ts`: the limits per IP and the redirect.
- `src/shared/lib/auth/__tests__/auth-magic-link-options.test.ts`: hashed tokens, expiry and rate limit of the plugin.
- `src/__tests__/architecture/worker-graph-stays-next-free.test.ts`: the auth instance stays Next-free.
- `mutation-gate.json`: `src/shared/lib/auth/` is critical.

## Sources

- Spec: `docs/specs/2026-12-19-magic-link-sign-in.md`
- Plan: `docs/plans/2026-12-19-magic-link-sign-in.md`
- ADR-103 (auth settings in `gato.config.ts`), ADR-104 (one sign-up gate)
