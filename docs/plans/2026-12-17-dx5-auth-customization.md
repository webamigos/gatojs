# Auth customization without eject (DX 5): plan

Spec: [`2026-12-17-dx5-auth-customization.md`](../specs/2026-12-17-dx5-auth-customization.md) (decided by the owner on 2026-12-17: D1 to D20 and open questions 1 to 10 as recommended; question 8 / the reset revocation of D19 already shipped in #476). Base: `origin/main` at `df06c0db` (GatoJS 0.118.0, core 0.73.0, `gato-cli` 0.34.0, `create-gato-app` 0.5.1, `@gatojs/env` 0.6.0, `legal` 0.2.0, `gatoFormat` 20, better-auth `^1.7.29` with 1.7.30 locked, Next.js 16.5.1, latest ADR on `main` 100; ADR 101 is reserved by the user events spec and ADR 102 by the mail transports spec, neither written yet). Task mode: strict (`npm run task:mode`; the GatoJS repository has `gato/gato.json`).

Integration branch: `feat/dx5-auth-customization`, created from `origin/main` when the first task after T1 starts. Exception: **T1 targets `main` directly** as a security fix with its own core patch bump, because the gate bypass it closes exists today for any project that adds a better-auth plugin, and it should not wait for the rest of DX 5. After T1 merges, `main` is merged into the integration branch before T5 starts. Every other task is one branch and one PR into the integration branch; versions are bumped once, in T14.

Shipped on `main` since the spec was written, and therefore not planned here: session revocation on password reset (#476, `emailAndPassword.revokeSessionsOnPasswordReset: true` is pinned in `src/shared/lib/auth/index.ts:151`), password change revokes the other sessions (#481), `/admin/update-user` closed (#469), DX 3 locales (core 0.72.0, format 19), DX 4 project config (core 0.73.0, format 20: `src/gato.config.ts` is a seed with `app` and `security`, CSP with nonce in `src/shared/lib/proxy/csp.ts`, `homePath()` in `src/shared/lib/app/home-path.ts`), PR #461 (only users, auth and admin scripts write `User`, checked by `scripts/lib/architecture/user-writes.ts`).

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked (`.gato/phase` = `implement` in its worktree).
3. `test-reviewer` runs its checklist, then `npm run test:mutation:task -- <task files>`; every surviving mutant in changed lines is killed or justified. `src/shared/lib/auth/`, `src/features/auth/services/`, `src/features/organizations/services/` and `src/features/users/services/` are `critical` in `mutation-gate.json`: a surviving mutant there blocks the task until it is killed or a human adds an `allowed` entry (an agent only proposes one).
4. Gates, as listed in each task.

Rules for every task:

- Expected values are literals typed in the test: problem lines, error codes, redirect URLs, message texts. Never the output of `authProblems`, `resolveAuthSettings`, `buildSocialProviders` or any other production function.
- Tests use the Vitest test locales from DX 3 (`pl`, `en`, default `pl`), never the repository's `.gato/state.json`.
- Config problems and env problems are developer text in English (`<path>: <problem>`), like the existing `GatoConfigError`. User-visible text is an i18n key with `pl` and `en` text (table below).
- Integration tests set `INTEGRATION_DATABASE_URL` (and `INTEGRATION_REDIS_URL` where Redis is used) to the agent's own containers, never a shared database.
- Social flows in integration tests never touch the network: the stub provider helper from T1 (`src/test/integration/stub-social-provider.ts`) is added to the production instance by mocking `authPlugins` of `@/server-registry.generated` (the generated registry is the only seam: core spreads `...authPlugins` last). No test mocks `impersonation-block.ts`, `signup-policy.ts`, `user-create-hooks.ts` or any other module whose rule it tests.
- Fixture ids are UUIDs (ADR-98, `idSchema` in `src/shared/lib/ids/`): invitations `11111111-1111-4111-8111-111111111111` (`INV_A`), `22222222-2222-4222-8222-222222222222` (`INV_B`), `33333333-3333-4333-8333-333333333333` (`INV_OTHER`); organizations `ORG_A`, `ORG_B` created by the integration helpers in `src/test/integration/`.

## Messages and locale

Every key below is added to `pl` and `en` in the same commit as the code that shows it, checked by the i18n key-parity test and overridable through `src/gato.messages.ts` (ADR-97). `{provider}` is the provider label (a brand, never translated). Polish plurals use ICU `plural` so `{min}` reads correctly for every allowed length.

| Key                                           | pl                                                                                                         | en                                                                                                                   |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `auth.continue-with`                          | Kontynuuj przez {provider}                                                                                 | Continue with {provider}                                                                                             |
| `auth.or-continue-with`                       | lub kontynuuj przez                                                                                        | or continue with                                                                                                     |
| `auth.no-account`                             | Nie masz jeszcze konta?                                                                                    | No account yet?                                                                                                      |
| `auth.error-account-not-linked`               | Konto z tym adresem e-mail już istnieje. Zaloguj się hasłem, a potem połącz {provider} na stronie konta.   | An account with this email already exists. Sign in with your password, then connect {provider} on your account page. |
| `auth.error-social-sign-up-first`             | Nie ma jeszcze konta dla tej tożsamości. Najpierw się zarejestruj.                                         | There is no account for this identity yet. Sign up first.                                                            |
| `auth.error-provider-no-email`                | Dostawca {provider} nie przekazał adresu e-mail. Zezwól na dostęp do adresu e-mail i spróbuj ponownie.     | {provider} did not share an email address. Allow access to your email address and try again.                         |
| `auth.error-social-not-allowed`               | To konto nie może logować się przez {provider}. Zaloguj się hasłem.                                        | This account cannot sign in with {provider}. Sign in with your password.                                             |
| `auth.error-social-impersonating`             | Zakończ działanie jako inny użytkownik, zanim zalogujesz się przez {provider}.                             | Stop acting as another user before signing in with {provider}.                                                       |
| `auth.error-social-generic`                   | Nie udało się zalogować przez zewnętrznego dostawcę. Spróbuj ponownie albo użyj hasła.                     | Could not sign in with the external provider. Try again or use your password.                                        |
| `auth.error-signup-field-invalid`             | Sprawdź to pole                                                                                            | Check this field                                                                                                     |
| `auth.sign-in-methods-title`                  | Metody logowania                                                                                           | Sign-in methods                                                                                                      |
| `auth.sign-in-methods-description`            | Połącz konto z zewnętrznym dostawcą, aby logować się bez hasła.                                            | Connect your account to an external provider to sign in without a password.                                          |
| `auth.password-method`                        | Hasło                                                                                                      | Password                                                                                                             |
| `auth.connect`                                | Połącz                                                                                                     | Connect                                                                                                              |
| `auth.disconnect`                             | Odłącz                                                                                                     | Disconnect                                                                                                           |
| `auth.last-method-hint`                       | Nie możesz odłączyć jedynej metody logowania.                                                              | You cannot disconnect your only sign-in method.                                                                      |
| `auth.error-disconnect`                       | Nie udało się odłączyć metody logowania.                                                                   | Could not disconnect the sign-in method.                                                                             |
| `auth.verify-email-sent`                      | Wysłaliśmy link potwierdzający na adres {email}. Otwórz go, aby dokończyć rejestrację.                     | We sent a confirmation link to {email}. Open it to finish signing up.                                                |
| `auth.verify-email-resend`                    | Wyślij link ponownie                                                                                       | Send the link again                                                                                                  |
| `auth.verify-email-resent`                    | Jeśli konto wymaga potwierdzenia, wysłaliśmy nowy link.                                                    | If the account needs confirmation, we sent a new link.                                                               |
| `auth.error-email-not-verified`               | Najpierw potwierdź adres e-mail. Link znajdziesz w swojej skrzynce.                                        | Confirm your email address first. You will find the link in your inbox.                                              |
| `auth.email-verified`                         | Adres e-mail potwierdzony. Możesz się zalogować.                                                           | Email address confirmed. You can sign in now.                                                                        |
| `auth.error-verify-link-invalid`              | Link potwierdzający jest nieprawidłowy albo wygasł. Zaloguj się, aby dostać nowy.                          | The confirmation link is invalid or has expired. Sign in to get a new one.                                           |
| `auth.emails.email-verification.subject`      | Potwierdź adres e-mail                                                                                     | Confirm your email address                                                                                           |
| `auth.emails.email-verification.intro`        | Potwierdź, że ten adres należy do Ciebie, aby dokończyć zakładanie konta.                                  | Confirm that this address belongs to you to finish creating your account.                                            |
| `auth.emails.email-verification.button`       | Potwierdź adres e-mail                                                                                     | Confirm email address                                                                                                |
| `auth.emails.email-verification.footer`       | Jeśli nie zakładasz konta, zignoruj tę wiadomość. Link wygasa po 24 godzinach.                             | If you did not create an account, ignore this message. The link expires in 24 hours.                                 |
| `auth.error-password-too-short` (changed)     | Hasło musi mieć co najmniej {min, plural, one {# znak} few {# znaki} many {# znaków} other {# znaku}}      | Password must be at least {min} characters                                                                           |
| `auth.new-password-placeholder` (changed)     | Min. {min, plural, one {# znak} few {# znaki} many {# znaków} other {# znaku}}                             | Min. {min} characters                                                                                                |
| `auth.error-new-password-too-short` (changed) | Nowe hasło musi mieć co najmniej {min, plural, one {# znak} few {# znaki} many {# znaków} other {# znaku}} | New password must be at least {min} characters                                                                       |
| `auth.error-consent-outdated`                 | Warunki zmieniły się od otwarcia tej strony. Odśwież stronę i zaakceptuj aktualną wersję.                  | The terms changed after you opened this page. Reload the page and accept the current version.                        |
| `legal.signup-terms-label`                    | Akceptuję <terms>regulamin</terms>                                                                         | I accept the <terms>terms of service</terms>                                                                         |
| `legal.signup-terms-required`                 | Zaakceptuj regulamin, aby się zarejestrować                                                                | Accept the terms of service to sign up                                                                               |

The sign-in link under `auth.no-account` reuses `auth.sign-up-submit` ("Zarejestruj się" / "Sign up"), mirroring the existing `auth.have-account` plus `auth.sign-in-submit` pair on the sign-up form. New API error codes join `AUTH_ERROR_MESSAGE_KEYS` in `src/shared/lib/auth/error-messages.ts`: `EMAIL_NOT_VERIFIED` -> `auth.error-email-not-verified`, `SIGNUP_FIELD_INVALID` -> `auth.error-signup-field-invalid`, `SIGNUP_CONSENT_OUTDATED` -> `auth.error-consent-outdated`. `SOCIAL_ID_TOKEN_NOT_SUPPORTED` has no UI (no GatoJS form sends an `idToken`) and maps to nothing.

## Overlaps

### With DX 4 (project config, CSP, home path; on `main`)

| Topic                                              | What DX 4 shipped                                                                                                             | What DX 5 must do                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `form-action 'self'`                               | Default CSP on every page (`src/shared/lib/proxy/csp.ts`)                                                                     | The provider button never submits a native `<form>` to `/api/auth/sign-in/social`: browsers apply `form-action` to the redirects that follow a form submission, so a 302 to the provider would be blocked. The button calls `authClient.signIn.social` (a `fetch`, covered by `connect-src 'self'`), then navigates with `window.location`. The handle docs (T8, T15) say a replaced form must do the same. T13 asserts no CSP console message up to the provider redirect. |
| `connect-src 'self'`                               | Same origin only                                                                                                              | Every browser call goes to `/api/auth/*` on the app origin; GatoJS never calls provider APIs from the browser. Google One Tap (provider script, frame and `connect-src` entries) stays out of scope, and its `idToken` path is refused (D18, T5).                                                                                                                                                                                                                           |
| `img-src 'self' data: blob:`                       | Same                                                                                                                          | Provider icons are inline SVG elements (T7), so no `img-src` change. `user.image` from a provider is stored but not rendered anywhere (user events spec, Current state); a project that renders avatars adds the provider's image host under `security.csp.directives["img-src"]` (T15 docs line).                                                                                                                                                                          |
| Proxy matcher excludes `/api`                      | `src/proxy.ts`, ADR 100                                                                                                       | `/api/auth/callback/:id` and better-auth's redirects carry no CSP and skip `src/gato.proxy.ts` hooks; a project `before` hook (for example maintenance mode) does not stop a callback. T15 docs say so; no code change.                                                                                                                                                                                                                                                     |
| `Referrer-Policy: strict-origin-when-cross-origin` | Default header                                                                                                                | Providers see only the app origin; no change. A project that sets `no-referrer` under `security.headers` still works (better-auth uses state and PKCE, not the referrer).                                                                                                                                                                                                                                                                                                   |
| `homePath()`                                       | `safeNextPath(value, fallback = homePath())`                                                                                  | The provider button's `callbackURL` is the locale-prefixed `safeNextPath(next)` (T7); the account section's `linkSocial` `callbackURL` is `/account`.                                                                                                                                                                                                                                                                                                                       |
| `src/gato.config.ts` is a seed                     | `gato update` never rewrites it                                                                                               | The new `auth` key is optional with defaults equal to today's behaviour; existing projects add it by hand (release note, T14).                                                                                                                                                                                                                                                                                                                                              |
| Config validation style                            | `appProblems`, `securityProblems` in `src/shared/lib/modules/gato-config-{app,security}.ts`, called from `gatoConfigProblems` | `authProblems` follows the same file pattern (T2); `scripts/lib/architecture/gato-config-keys.ts` learns the key.                                                                                                                                                                                                                                                                                                                                                           |

### With the user events and self commands spec (`docs/specs/2026-12-17-user-events-and-self-commands.md`, decided, not planned yet)

Both lanes edit the auth core, so the second one to reach a file rebases; neither plan may assume the other has landed.

| File or behaviour                                                                                                                                                   | User events spec                                                                            | DX 5                                                                                                                                                 | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/shared/lib/auth/index.ts`                                                                                                                                      | `profileRulesPlugin` after `...authPlugins`, `emailAndPassword.onPasswordReset` (T0, T2)    | user create hooks moved out (T1), `socialProviders`, `account`, `onAPIError`, `user.validateUserInfo` (T5), `session`, `emailVerification` (T3, T12) | Serialize per task; T1 moves the user create hooks to `user-create-hooks.ts`, which shrinks the conflict area.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Name and image limits (user events D14: name 1 to 100, no control characters; image `null` or `https://` up to 2048, checked by a Prisma backstop on `user.create`) | Prisma extension throws on a bad `name` or `image`                                          | Social sign-up writes the provider's `name` and `image` through `mapProfileToUser` (D4)                                                              | T5's `mapProfileToUser` normalizes before the write: `name` trimmed, control characters removed, cut to 100 characters, falling back to the email local part when empty; `image` kept only when it is an `https://` URL of at most 2048 characters without user info, else `null`. If the user events T0 lands first, T5 calls its `src/shared/lib/auth/user-profile-rules.ts`; otherwise T5 ships `normalizeProviderProfile` and the user events T0 switches it to the shared rule. Either way a 300-character provider name never turns a social sign-up into a 500. |
| `/update-user` closed to HTTP (user events D13, T7)                                                                                                                 | coded 403 for direct calls                                                                  | DX 5 never calls `/update-user` from the browser                                                                                                     | T3's revocation integration test calls `/update-user` over HTTP with a revoked cookie and asserts "refused, no write" by status 401 or 403 and an unchanged row, not by one code, so it stays green whichever lane lands first.                                                                                                                                                                                                                                                                                                                                        |
| `src/shared/lib/auth/session-gate.ts`                                                                                                                               | may gain entries for the self command                                                       | `/unlink-account` added (T3)                                                                                                                         | One-line list conflict; rebase.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `src/features/auth/contracts/auth.schemas.ts`                                                                                                                       | `signUpSchema` `name` uses the shared rule (D14)                                            | password schemas take `{min}` (T3)                                                                                                                   | Serialize; the second task keeps both changes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `/sign-up/email` `before` hooks                                                                                                                                     | `profileRulesPlugin` checks `name` after module hooks                                       | core field validation `SIGNUP_FIELD_INVALID` (T10)                                                                                                   | Independent checks on different keys; T10's integration test sends a valid name.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Account page `src/app/[locale]/(app)/account/page.tsx`                                                                                                              | `account.update-name` port keeps the page unchanged                                         | "Sign-in methods" is a contribution to the existing `account.sections` slot (T9); the page is not edited                                             | No conflict.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Events                                                                                                                                                              | user-scoped `account.*` and `users.*` events; `auth.signed-up` keeps its organization scope | social and field sign-ups emit the existing `auth.signed-up` through T1; linking and unlinking emit nothing (open question 4)                        | No new event in DX 5.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Versions                                                                                                                                                            | core minor, `audit-logs` minor, `gatoFormat` bump                                           | core minor, `gato-cli` minor, `gatoFormat` bump, `@gatojs/env` minor, `legal` minor                                                                  | Each release takes the next free value at merge time.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

### With the mail transports spec (`docs/specs/2026-12-17-mail-transports.md`, decided, not planned yet)

- Its T3 passes module ids to `createEnv`. DX 5 T4 does not change `createEnv`: provider env rules run in `verifyEnvOnStartup` through a new optional `options` argument, called from `src/instrumentation.ts`, which already imports `gatoConfig` from the server registry. If mail transports later add an options object to `createEnv`, `socialProviderIds` can move there.
- Both bump `@gatojs/env` (0.7.0 for whichever lands first).
- T12 sends the verification email through `sendCoreMail` in `index.ts` (sensitive mail, never queued, ADR-94); a transport change does not touch it.

## Folded from the 2026-12-04 plan

The 2026-12-04 plan (`docs/plans/2026-12-04-auth-methods.md`) never started. Its T1 becomes DX 5 T1 with these changes against today's code:

- Ids are UUIDs (ADR-98): the hint is validated with `idSchema`, fixtures are UUIDs, a non-UUID hint is ignored instead of compared.
- Messages and codes are the ones on `main`: `SIGNUP_DISABLED` "Sign-up is disabled" (`signup-policy.ts`), `INVITATION_INVALID` "The invitation is invalid or has expired", `APP_NOT_CONFIGURED` with `NOT_CONFIGURED_MESSAGE` (`signup-membership.ts`); the UI translates them by code (`AUTH_ERROR_MESSAGE_KEYS`).
- The organization name comes from `defaultOrganizationName(userName)` (`organizations.default-organization-name`: pl "{name} — organizacja", en "{name}'s organization"; DX 3 reads it in the default locale), not a hard-coded Polish suffix.
- `/sign-in/social` joins the self-service creation paths: its `idToken` form creates the user in the same request (spec Current state), so the gate must cover it even though T5 refuses `idToken`.
- No `/oauth2/callback/:providerId` entry: better-auth 1.7.30 has no `/oauth2/callback/:providerId` endpoint: `genericOAuth` providers finish on the shared `/callback/:id`, so the generic OIDC recipe (`genericOAuth`, spec Non-goals) is already gated without a core change; `/magic-link/verify` and `/sign-in/email-otp` stay too, so the future modules are gated on day one.
- The hint on OAuth paths is read only from `getOAuthState().serverContext.invitationId` (better-auth 1.7.30 `addOAuthServerContext`, verified in `node_modules/better-auth/dist/api/state/oauth.d.mts`); top-level OAuth state keys are client-supplied `additionalData` and are never read.
- The full `NON_CREATING_PATHS` enumeration is dropped: default deny already fails closed for any unlisted creation path, and a hand-kept list of every better-auth endpoint would break on each upgrade without adding protection. The classification test keeps the part that matters: every listed creation path exists in `auth.api` of an instance with the library plugins, so an upstream rename fails loudly instead of silently refusing real sign-ups.
- Its T2 linking pins and T3 error mapping are folded into DX 5 T5 and T7; its `socialProviderPlugin` helper is replaced by config (spec D3).

## Waves

| Wave | Tasks                  | Notes                                                                                                                                                                                                  |
| ---- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | T1 (to `main`), T2, T6 | disjoint: the gate (`index.ts`, `user-create-hooks.ts`, signup services); the config contract (`gato-config*.ts`); slots on the auth pages and forms                                                   |
| 2    | T3, T4                 | disjoint: password and session settings (schemas, forms, `index.ts` session options, `session-gate.ts`); env rules (`packages/env`, `instrumentation.ts`, `.env.example`)                              |
| 3    | T5, T8                 | disjoint: social providers in core (`index.ts`, `impersonation-block.ts`, new social files); component handles (pages, `src/features/auth/components.ts`)                                              |
| 4    | T7                     | provider buttons and error mapping (auth pages, the `auth.social-providers` contribution in `src/features/auth/slots.ts`)                                                                              |
| 5    | T9, T10                | disjoint: account "Sign-in methods" section (its contribution in `slots.ts`, new components); sign-up fields (`gato-cli` registry, `index.ts`, `user-create-hooks.ts`, sign-up form, provider buttons) |
| 6    | T11, T12               | disjoint: `legal` terms field (`src/features/legal/**`, schema, migration); email verification (`index.ts`, forms, email template)                                                                     |
| 7    | T13                    | e2e on both Playwright projects                                                                                                                                                                        |
| 8    | T14                    | versions, ADR 103 and 104, skills, release note, whole-branch review, PR to `main`                                                                                                                     |
| 9    | T15                    | gatojs-docs milestone PR after the merge                                                                                                                                                               |

## Task table

| Task | Title                                               | Branch                                      | Target                        | Depends on       | Model                 | Estimate (days) |
| ---- | --------------------------------------------------- | ------------------------------------------- | ----------------------------- | ---------------- | --------------------- | --------------- |
| T1   | Sign-up gate on every creation path                 | `fix/signup-gate-every-path`                | `main`                        | none             | opus                  | 2.5             |
| T2   | `auth` config contract                              | `feat/dx5-auth-t2-config`                   | `feat/dx5-auth-customization` | none             | opus                  | 1               |
| T3   | Password and session settings, revocation bound     | `feat/dx5-auth-t3-password-session`         | `feat/dx5-auth-customization` | T2               | sonnet                | 1.5             |
| T4   | Provider env rules                                  | `feat/dx5-auth-t4-env`                      | `feat/dx5-auth-customization` | T2               | opus                  | 1               |
| T5   | Social providers in core                            | `feat/dx5-auth-t5-social-core`              | `feat/dx5-auth-customization` | T1, T2, T4       | opus                  | 3.5             |
| T6   | Slots on the auth forms, sign-up link               | `feat/dx5-auth-t6-slots`                    | `feat/dx5-auth-customization` | none             | sonnet                | 1.5             |
| T7   | Provider buttons and callback error mapping         | `feat/dx5-auth-t7-buttons`                  | `feat/dx5-auth-customization` | T5, T6           | sonnet                | 1.5             |
| T8   | Component handles for the four forms                | `feat/dx5-auth-t8-handles`                  | `feat/dx5-auth-customization` | T6               | sonnet                | 1               |
| T9   | Account "Sign-in methods" section                   | `feat/dx5-auth-t9-account-methods`          | `feat/dx5-auth-customization` | T5               | sonnet                | 1.5             |
| T10  | Sign-up fields and consents                         | `feat/dx5-auth-t10-signup-fields`           | `feat/dx5-auth-customization` | T1, T5           | opus                  | 3.5             |
| T11  | `legal` terms acceptance field                      | `feat/dx5-auth-t11-legal-terms`             | `feat/dx5-auth-customization` | T10              | sonnet                | 1               |
| T12  | Email verification opt-in and startup checks        | `feat/dx5-auth-t12-email-verification`      | `feat/dx5-auth-customization` | T2, T3, T10      | opus                  | 2.5             |
| T13  | End to end on `core-auth` and `multi-org`           | `test/dx5-auth-t13-e2e`                     | `feat/dx5-auth-customization` | T7, T8, T11, T12 | sonnet                | 1.5             |
| T14  | Versions, ADRs, skills, release note, branch review | `chore/dx5-auth-t14-release`                | `feat/dx5-auth-customization` | T1 to T13        | sonnet                | 1               |
| T15  | gatojs-docs pages                                   | `docs/dx5-auth-customization` (gatojs-docs) | gatojs-docs `main`            | T14 merged       | sonnet, senior review | 1.5             |

Total about 26.5 days, as in the spec. Changes against the spec's breakdown: the consent kind moves from T11 into T10 (both edit the sign-up form and the field validation, so splitting them would serialize anyway), T11 keeps only the `legal` field; `/unlink-account` in the session gate moves from T5 to T3, because T3's revocation test needs it; T12 waits for T10 because both edit `index.ts` and the sign-up form. T9 waits for wave 5 because it adds a contribution to the same `src/features/auth/slots.ts` as T7. Critical path: T1, T5, T7, T10, T12, T13, T14 (about 15.5 days with the wave ordering).

## T1. Sign-up gate on every creation path

**Branch:** `fix/signup-gate-every-path` (to `main`) · Depends on: none · Status: todo · Model: opus · Estimate: 2.5 days

Why: today the gate (`enforceSignupPolicy`) and the membership resolution run only when `ctx.path === "/sign-up/email"` (`src/shared/lib/auth/index.ts:210-220`). Any other path that creates a user (an OAuth callback, a plugin endpoint) skips `AUTH_PUBLIC_SIGNUP=false`, gets no membership and emits no `auth.signed-up`. DX 5 adds social sign-in, so without this task the first configured provider opens an invite-only app. Spec: [D1][d1], [D9][d9], [D10][d10], [Security analysis][security]; the 2026-12-04 spec D1 to D7.

Versions: core patch (0.73.0 -> 0.73.1, or the next free patch at merge), `.gato/state.json` through `npm run gato -- state sync`.

Seams:

- `src/features/auth/services/signup-policy.ts` (existing; `assertSignupAllowed` unchanged), add: `export const SELF_SERVICE_CREATION_PATHS: readonly string[] = ["/sign-up/email", "/sign-in/social", "/callback/:id", "/magic-link/verify", "/sign-in/email-otp"]` (no `/oauth2/callback/:providerId`: better-auth 1.7.30 has no `/oauth2/callback/:providerId` endpoint: `genericOAuth` providers finish on the shared `/callback/:id`); `export const ADMIN_CREATION_PATHS: readonly string[] = ["/admin/create-user"]`; `export function pathMatches(pattern: string, path: string): boolean` (split on `/`, same segment count, a `:name` segment matches exactly one non-empty segment or the same `:name` literal); `export function classifyCreationPath(path: string | undefined): "admin-created" | "self-service" | "unknown"`; `export type PendingInvitation = { id: string; organizationId: string; role: string; createdAt: Date }`; `export function chooseInvitation(input: { emailVerified: boolean; hintedInvitationId: string | null; candidates: readonly PendingInvitation[] }): PendingInvitation | null` (unverified: only the candidate whose id equals the hint; verified: the hinted candidate when present, else the oldest `createdAt`, ties by the smaller id; empty -> `null`).
- `src/shared/lib/auth/signup-decision.ts` (new): `export function decideSignup(input: { path: string | undefined; user: { email: string; name: string; emailVerified: boolean }; body: unknown; oauthServerContext: unknown; publicSignup: boolean; multiOrg: boolean }): Promise<{ kind: "exempt" } | { kind: "proceed"; membership: SignupMembership }>`. Order: classify; `"unknown"` throws `APIError("FORBIDDEN", { code: "SIGNUP_DISABLED", message: "Sign-up is disabled" })` before any Prisma call; `"admin-created"` -> `exempt`; hint = `readBodyString(body, "invitationId")` on `/sign-up/email`, else `oauthServerContext.invitationId` when `idSchema` accepts it (anything else is ignored); candidates = `prisma.invitation.findMany({ where: { email: { equals: email, mode: "insensitive" }, status: "pending", expiresAt: { gt: now } }, orderBy: { createdAt: "asc" } })`, skipped only when `publicSignup` is true, the email is unverified and there is no hint; on `/sign-up/email` a hint that matches no candidate throws `INVITATION_INVALID` (today's behaviour); then `assertSignupAllowed`, then `resolveSignupMembership({ multiOrg, invitationId: chosen?.id ?? null, userName: user.name || localPart(user.email), email: user.email })`.
- `src/shared/lib/auth/signup-membership-context.ts`: `export function rememberSignupMembership(context: object, membership: SignupMembership): void`; `readSignupMembership(context: unknown)` reads a module-level `WeakMap<object, SignupMembership>` (the `signupMembership` context property is no longer read).
- `src/shared/lib/auth/user-create-hooks.ts` (new): `export const userCreateBefore: NonNullable<UserCreateHooks["before"]>`, `export const userCreateAfter: NonNullable<UserCreateHooks["after"]>`. `before(user, context)`: a missing context counts as path `undefined`; reads `getOAuthState()` only on OAuth paths; `decideSignup`; `proceed` -> `rememberSignupMembership(context, membership)`; then the existing `verifyInvitedUserEmail` result. `after` is today's body (apply, `recordInviteSignupMember`, `signupEvents`, `emitEvent`).
- `src/shared/lib/auth/index.ts`: `databaseHooks.user.create: { before: userCreateBefore, after: userCreateAfter }`; the `{ context: { signupMembership } }` return of the `/sign-up/email` branch of `hooks.before` is removed; the branch keeps an early `assertEmailSignupAdmitted(body)` (the admission part of `decideSignup`, no membership), because with `autoSignIn: false` better-auth 1.7.30 turns a 403 thrown while creating the user on `/sign-up/email` into its fake duplicate-email success, so the form would never see the refusal (shipped in T1).
- `src/features/auth/services/signup-gate.ts`: `enforceSignupPolicy` removed (no caller left); `readBodyString` stays.
- `src/test/integration/stub-social-provider.ts` (new, test helper): `export function stubSocialProvider(input: { id: string; profile: { id: string; email: string; name: string; emailVerified: boolean; image?: string } }): BetterAuthPlugin` (pushes a provider object with `createAuthorizationURL`, `validateAuthorizationCode` and `getUserInfo` into `ctx.socialProviders` in `init`, no network). Its first test proves the mechanism on better-auth 1.7.30 (`signInSocial` returns a URL on the stub host); if it does not, the helper falls back to an `undici` `MockAgent` on the token endpoint of the built-in `google` provider, and the task notes it.

### Behaviors

Fixtures: `INV_A` (org `ORG_A`, role `member`, email `new@example.com`, pending, expires 2026-12-24, created 2026-12-10), `INV_B` (org `ORG_B`, role `admin`, same email, created 2026-12-12), `INV_OTHER` (org `ORG_A`, email `other@example.com`). Now is 2026-12-17T10:00:00Z.

1. `pathMatches("/callback/:id", "/callback/google")` -> `true`; `("/callback/:id", "/callback/")` -> `false`; `("/callback/:id", "/callback/a/b")` -> `false`; `("/callback/:id", "/callback/:id")` -> `true`; `("/sign-up/email", "/sign-up/emailx")` -> `false`.
2. `classifyCreationPath`: `"/sign-up/email"`, `"/sign-in/social"`, `"/callback/google"`, `"/magic-link/verify"`, `"/sign-in/email-otp"` -> `"self-service"`; `"/admin/create-user"` -> `"admin-created"`; `"/oauth2/callback/okta"` (no such endpoint in better-auth 1.7.30, `genericOAuth` uses `/callback/:id`), `"/sign-in/anonymous"`, `"/admin/update-user"`, `"/"`, `""`, `undefined` -> `"unknown"`.
3. `chooseInvitation`, verified, candidates `[INV_B, INV_A]`, no hint -> `INV_A`; hint `INV_B` -> `INV_B`; hint `INV_OTHER` -> `INV_A`; empty -> `null`. Unverified, hint `INV_B` -> `INV_B`; no hint -> `null`; hint not in candidates -> `null`.
4. Invite-only, path `/callback/google`, verified `new@example.com`, `oauthServerContext: { invitationId: INV_B }`, candidates `[INV_A, INV_B]` -> `proceed` with `{ action: "join", organizationId: ORG_B, role: "admin", invitationId: INV_B }`. Hint `"not-a-uuid"` or `42` -> ignored, joins `ORG_A` with `INV_A`.
5. Invite-only, `/callback/google`, verified, no candidates -> throws `{ status: "FORBIDDEN", body: { code: "SIGNUP_DISABLED", message: "Sign-up is disabled" } }`. An accepted, canceled or expired invitation is not returned (the test asserts the `where` literal), so -> the same refusal.
6. Invite-only, `/callback/google`, unverified provider email, `oauthServerContext: { invitationId: INV_A }` -> joins `INV_A`; no hint -> `SIGNUP_DISABLED`.
7. Invite-only, `/sign-up/email`, body `{ email: "new@example.com", invitationId: INV_A }` -> joins `INV_A`; no `invitationId` -> `SIGNUP_DISABLED`; `invitationId: INV_OTHER` -> `{ code: "INVITATION_INVALID", message: "The invitation is invalid or has expired" }`.
8. Public, `multiOrg: true`, `/callback/google`, name `"Ada"`, default locale `pl` -> `{ action: "create", organizationName: "Ada — organizacja", role: "owner" }`; name `""`, email `ada@example.com` -> `"ada — organizacja"`; default locale `en` -> `"Ada's organization"`. `multiOrg: false` -> joins the oldest organization as `member`; no organization -> `{ code: "APP_NOT_CONFIGURED", message: "The app is not configured: run npm run admin:create" }`. Public with a pending invitation for a verified email -> the invitation's organization wins.
9. Public, `/sign-up/email`, unverified, no hint -> `findMany` is not called.
10. `/admin/create-user` in every mode -> `{ kind: "exempt" }`, no Prisma call, and `userCreateAfter` applies nothing and emits nothing (`admin:create` still creates a user without a membership).
11. Path `undefined` or `"/sign-in/anonymous"` -> `SIGNUP_DISABLED`, no Prisma call, in public and invite-only mode.
12. `userCreateBefore` then `userCreateAfter` with the same context object -> the membership is applied once and `auth.signed-up` `{ userId: "<new id>", email: "new@example.com" }` is emitted with origin `ORG_A`; with a join through an invitation also `users.invitation-accepted` and `organizations.member-added`; `userCreateAfter` with a different context object applies nothing. Inside `withInviteSignup` (`users.invite`): no `auth.signed-up`, `recordInviteSignupMember` called, `emailVerified` forced to `true` (unchanged).
13. Integration (real Postgres, production instance plus `stubSocialProvider({ id: "stub", ... })` through the `authPlugins` mock, `AUTH_PUBLIC_SIGNUP=false`, organizations `ORG_A` and `ORG_B`): for `/sign-up/email` with the invitation id and for `/callback/stub` with `emailVerified: true`: an uninvited address -> refused, no `user` row; an address invited to `ORG_A` -> one user, one `member` row in `ORG_A`, none in `ORG_B`, invitation `accepted`, one `auth.signed-up`. A test plugin endpoint that calls `internalAdapter.createUser` -> refused (`SIGNUP_DISABLED`), no row.
14. Integration, classification: on an instance with the production plugins plus the library `magicLink`, `emailOTP` and `genericOAuth` plugins, every pattern in `SELF_SERVICE_CREATION_PATHS` and `ADMIN_CREATION_PATHS` matches at least one `Object.values(auth.api).map((endpoint) => endpoint.path)` entry.
15. Integration, `idToken`: `/sign-in/social` with `idToken` for the stub provider (stub `verifyIdToken` returns `true`) in invite-only mode without an invitation -> refused by the gate, no row (T5 later refuses earlier with `SOCIAL_ID_TOKEN_NOT_SUPPORTED`; this test proves the gate alone holds).

### Mutations to kill

- `"unknown"` allowed instead of refused -> behaviors 2, 11, 13 (plugin endpoint).
- `/sign-in/social` missing from the self-service list -> behavior 15.
- `emailVerified` ignored (unverified accepted by email alone, or verified requiring the hint) -> behaviors 3, 6.
- `status` or `expiresAt` filter dropped or inverted, `orderBy` flipped -> behaviors 3, 5.
- Hint trusted without being a candidate -> behavior 3 (`INV_OTHER`).
- Hint read from top-level OAuth state or from the body on OAuth paths -> behavior 4 (the test puts a different id at the top level).
- `publicSignup` ignored -> behaviors 5, 13.
- Admin exemption removed (breaks `admin:create`) or widened to `/admin/*` -> behaviors 2, 10.
- `pathMatches` accepting a different segment count or an empty segment -> behavior 1.
- WeakMap replaced by a module variable (a second request sees the first membership) -> behavior 12.
- `userCreateAfter` skipping events for non-email paths -> behavior 13 (one `auth.signed-up` on `/callback/stub`).
- `localPart` returning the whole email, `multiOrg` branch swapped -> behavior 8.
- A refusal thrown without its code, or codes swapped -> behaviors 5, 7.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>` with the critical-file gate; the `gato-code-review` skill; the `gato-security-review` skill (sign-up gate).

## T2. `auth` config contract

**Branch:** `feat/dx5-auth-t2-config` · Depends on: none (DX 4 is on `main`) · Status: todo · Model: opus · Estimate: 1 day

Why: every later task reads one validated `auth` key in `src/gato.config.ts`: providers and their non-secret options, password length, session length, email verification, the superadmin switch. Secrets never go in this file (it reaches the client bundle). Spec: [D2][d2], [D4][d4], [D12][d12], [D19][d19].

Versions: none (integration branch).

Seams:

- `src/shared/lib/modules/gato-config-auth.ts` (new, client-safe, no better-auth import): `export const SOCIAL_PROVIDER_IDS` (the 36 ids of better-auth 1.7.30 `socialProviderList`, as a literal `as const` tuple); `export type SocialProviderId = (typeof SOCIAL_PROVIDER_IDS)[number]`; `export const TESTED_SOCIAL_PROVIDERS: Readonly<Record<"google" | "github" | "microsoft", { label: string }>>` (`Google`, `GitHub`, `Microsoft`); `export interface GatoSocialProviderBase { label?: string; scopes?: readonly string[]; disableSignUp?: boolean }`; `export type GatoSocialProvider = ({ id: "google"; hostedDomain?: string; prompt?: "select_account" | "consent" | "login" } | { id: "microsoft"; tenantId?: string; prompt?: "select_account" | "consent" | "login" } | { id: Exclude<SocialProviderId, "google" | "microsoft"> }) & GatoSocialProviderBase`; `export interface GatoAuth { password?: { minLength?: number }; session?: { expiresInDays?: number; refreshAfterHours?: number }; emailVerification?: "off" | "required"; socialProviders?: readonly GatoSocialProvider[]; socialSignInForSuperadmin?: boolean }`; `export interface AuthSettings { passwordMinLength: number; sessionExpiresInSeconds: number; sessionUpdateAgeSeconds: number; emailVerification: "off" | "required"; socialProviders: readonly GatoSocialProvider[]; socialSignInForSuperadmin: boolean }`; `export function resolveAuthSettings(config: GatoConfig): AuthSettings`; `export function authProblems(config: GatoConfig): string[]`; `export function socialProviderEnvNames(id: string): { clientId: string; clientSecret: string }` (`AUTH_<ID upper, "-" as "_">_CLIENT_ID` and `_CLIENT_SECRET`).
- `src/shared/lib/modules/gato-config.ts`: `GatoConfig` gains `auth?: GatoAuth`; `gatoConfigProblems` appends `authProblems(config)` after `securityProblems`.
- `scripts/lib/architecture/gato-config-keys.ts`: `auth` accepted as a top-level key.
- `src/shared/lib/modules/__tests__/social-provider-ids.test.ts` (new): pins `SOCIAL_PROVIDER_IDS` against `socialProviderList` from `@better-auth/core/social-providers`, so a better-auth upgrade that adds or removes a provider fails here.

### Behaviors

1. `authProblems({})` -> `[]`; `resolveAuthSettings({})` -> `{ passwordMinLength: 8, sessionExpiresInSeconds: 604800, sessionUpdateAgeSeconds: 86400, emailVerification: "off", socialProviders: [], socialSignInForSuperadmin: false }`.
2. `resolveAuthSettings({ auth: { password: { minLength: 12 }, session: { expiresInDays: 14, refreshAfterHours: 12 }, emailVerification: "required" } })` -> `passwordMinLength: 12`, `sessionExpiresInSeconds: 1209600`, `sessionUpdateAgeSeconds: 43200`, `emailVerification: "required"`.
3. `password.minLength: 7` -> `["auth.password.minLength: must be an integer from 8 to 128: 7"]`; `129` -> the same line with `129`; `12.5` -> with `12.5`; `8` and `128` -> `[]`.
4. `session.expiresInDays: 0` -> `["auth.session.expiresInDays: must be an integer from 1 to 90: 0"]`; `91` -> with `91`. `refreshAfterHours: 0` (default 7 days) -> `["auth.session.refreshAfterHours: must be an integer from 1 to 168: 0"]`; `expiresInDays: 1, refreshAfterHours: 25` -> `["auth.session.refreshAfterHours: must be an integer from 1 to 24: 25"]`; `refreshAfterHours: 168` -> `[]`.
5. `emailVerification: "on"` -> `['auth.emailVerification: must be "off" or "required": on']`.
6. `socialProviders: [{ id: "google" }, { id: "google" }]` -> `["auth.socialProviders[1].id: duplicates auth.socialProviders[0]: google"]`; `[{ id: "gogle" }]` -> `['auth.socialProviders[0].id: unknown provider: gogle (did you mean "google"?)']`; `[{ id: "zzzzzz" }]` -> `["auth.socialProviders[0].id: unknown provider: zzzzzz"]`.
7. `[{ id: "gitlab" }]` -> `["auth.socialProviders[0].label: required for gitlab"]`; `label: ""` -> `["auth.socialProviders[0].label: must be 1 to 40 characters"]`; a 41-character label -> the same line; `[{ id: "github", label: "Code" }]` -> `[]`; `[{ id: "gitlab", label: "GitLab" }]` -> `[]`.
8. `[{ id: "github", hostedDomain: "example.com" }]` -> `["auth.socialProviders[0].hostedDomain: not an option for github"]`; `[{ id: "google", tenantId: "common" }]` -> `["auth.socialProviders[0].tenantId: not an option for google"]`.
9. `[{ id: "google", clientSecret: "x" }]` -> `["auth.socialProviders[0].clientSecret: secrets go in env: AUTH_GOOGLE_CLIENT_SECRET"]`; `apiKey` and `accessToken` -> the same message under their own key; `ClientSECRET` -> the same (case-insensitive).
10. `[{ id: "microsoft", tenantId: "contoso" }]` -> `['auth.socialProviders[0].tenantId: must be "common", "organizations", "consumers" or a tenant GUID: contoso']`; `tenantId: "9188040d-6c67-4c5b-b112-36a304b66dad"` -> `[]`.
11. `[{ id: "google", prompt: "none" }]` -> `['auth.socialProviders[0].prompt: must be "select_account", "consent" or "login": none']`; `scopes: ["openid", ""]` -> `["auth.socialProviders[0].scopes[1]: must be a non-empty string without spaces"]`; `scopes: ["a b"]` -> the same line at `[0]`.
12. `socialSignInForSuperadmin: "yes"` -> `["auth.socialSignInForSuperadmin: must be true or false"]`.
13. `applyGatoConfig(modules, { auth: { password: { minLength: 7 } }, security: { csp: { mode: "strict" } } })` throws `GatoConfigError` whose `problems` are the security line, then the auth line.
14. `socialProviderEnvNames("google")` -> `{ clientId: "AUTH_GOOGLE_CLIENT_ID", clientSecret: "AUTH_GOOGLE_CLIENT_SECRET" }`; property (`test.prop`): for any id of `[a-z][a-z0-9-]*`, both names match `/^AUTH_[A-Z0-9_]+_CLIENT_(ID|SECRET)$/` and contain no `-`.
15. Typecheck: `defineGatoConfig({ auth: { password: { minLength: "12" } } })` and `socialProviders: [{ id: "nope" }]` -> `tsc` errors; `[{ id: "github", hostedDomain: "x" }]` -> `tsc` error.
16. `src/__tests__/architecture/gato-config-keys-exist.test.ts` passes with `auth` in the repository config fixture.

### Mutations to kill

- Range bounds off by one (`< 8`, `> 128`, `> 90`, the `24 * expiresInDays` limit) -> behaviors 3, 4.
- The secret-name check case-sensitive or limited to `secret` -> behavior 9.
- Provider-specific keys accepted for every provider -> behavior 8.
- Duplicate check removed -> behavior 6.
- `authProblems` not called from `gatoConfigProblems` -> behavior 13.
- A default in `resolveAuthSettings` changed (for example session 30 days) -> behavior 1.

Gates: `npm run verify`; the `gato-code-review` skill.

## T3. Password and session settings, revocation bound

**Branch:** `feat/dx5-auth-t3-password-session` · Depends on: T2 · Status: todo · Model: sonnet · Estimate: 1.5 days

Why: the minimum password length 8 is hard-coded in five Zod schemas and three messages, and session length is better-auth's default. One setting must drive better-auth, every form and every message. The reset revocation already shipped (#476); this task bounds how fast a revoked session stops working on the remaining cookie-cached path, `/unlink-account`. Spec: [D19][d19].

Versions: none (integration branch).

Seams:

- `src/features/auth/contracts/auth.schemas.ts`: `export function passwordSchemas(minLength: number): { signUpSchema; resetPasswordSchema; changePasswordSchema; initialAccountSchema }`; the existing exported constants are built from `passwordSchemas(resolveAuthSettings(gatoConfig).passwordMinLength)` so current imports keep working.
- `src/shared/lib/auth/index.ts`: `emailAndPassword.minPasswordLength` and `maxPasswordLength: 128` from the settings; `session.expiresIn` and `session.updateAge` from the settings; `revokeSessionsOnPasswordReset: true` unchanged.
- `src/shared/lib/auth/session-gate.ts`: `AUTHORITATIVE_PATHS` gains `/unlink-account`.
- `src/features/auth/components/{sign-up-form,reset-password-form,change-password-form,set-password-form}.tsx` and `src/shared/hooks/use-auth-error-message.ts`: pass `{ min }` to `auth.error-password-too-short`, `auth.new-password-placeholder`, `auth.error-new-password-too-short`.
- `src/features/users/services/commands/invite-user-command.ts`: the random password becomes `randomBytes(96).toString("base64url")` (128 characters, always within 8 to 128), because 32 characters would fail a `minLength` above 32.
- `scripts/lib/admin-create.ts`: a generated password has `max(20, minLength)` characters (today 20, which fails `minLength` above 20).
- `src/features/auth/i18n/{pl,en}.json`: the three changed keys from the Messages table.

### Behaviors

1. `passwordSchemas(12).signUpSchema.safeParse({ name: "Ada", email: "ada@example.com", password: "elevenchars" })` -> failure on `password`; `"twelve chars"` -> success; `passwordSchemas(8)` with `"seven77"` -> failure, `"eight888"` -> success.
2. `resetPasswordSchema` and `changePasswordSchema` from `passwordSchemas(12)` refuse an 11-character password and keep the `passwords_mismatch` refinement on `confirm` / `confirmPassword`.
3. Message `auth.error-password-too-short` with `min: 12`: en -> `"Password must be at least 12 characters"`, pl -> `"Hasło musi mieć co najmniej 12 znaków"`; `min: 22`: pl -> `"Hasło musi mieć co najmniej 22 znaki"`; `min: 8`: pl -> `"Hasło musi mieć co najmniej 8 znaków"`. `auth.new-password-placeholder` with `min: 12` -> `"Min. 12 characters"` / `"Min. 12 znaków"`.
4. A project override of `auth.error-password-too-short` without `{min}` (`"Too short"`) still loads (ADR-97 allows dropping a placeholder) and renders `"Too short"`.
5. Sign-up form with config `minLength: 12`, password `"elevenchars"` -> the field shows `"Password must be at least 12 characters"` (en) and `authClient.signUp.email` is not called.
6. Integration: instance with `minLength: 12`: `POST /api/auth/sign-up/email` with an 11-character password -> 400 `PASSWORD_TOO_SHORT`; with 12 characters -> 200. Default config: 7 characters -> `PASSWORD_TOO_SHORT`, 8 -> 200.
7. Integration: `session.expiresInDays: 14` -> the new session row's `expiresAt` is 14 days after `createdAt` (within 5 seconds); default -> 7 days.
8. Integration, revocation bound: user signs in (cookie A, cookie cache warm through `GET /api/auth/get-session`), then resets the password through the reset flow. With cookie A: `getOrgContext()` redirects to `/sign-in` (no session found, the cookie cache is not used), `POST /api/auth/organization/invite-member` -> 401 `SESSION_EXPIRED`, `POST /api/auth/unlink-account` -> 401 `SESSION_EXPIRED`, `POST /api/auth/update-user` -> 401 or 403 and the `user.name` row unchanged (see Overlaps).
9. `requiresAuthoritativeSession("/unlink-account")` -> `true`; `"/unlink-accounts"` -> `false`; `"/update-user"` and `"/list-accounts"` -> `true` (unchanged).
10. `users.invite` with config `minLength: 64` -> the invited user is created (no `PASSWORD_TOO_SHORT`). `admin:create` without `--password` and `minLength: 32` -> the printed password has 32 characters and sign-in with it works.

### Mutations to kill

- `minPasswordLength` not passed to better-auth -> behavior 6.
- A schema left at `min(8)` -> behaviors 1, 2.
- `/unlink-account` missing from the gate -> behaviors 8, 9.
- `updateAge` and `expiresIn` swapped -> behavior 7 (plus a unit assertion on the options object).
- `revokeSessionsOnPasswordReset` set to `false` -> behavior 8.
- Invite password length reverted to 24 bytes -> behavior 10.

Gates: `npm run verify`; `npm run test:integration`; the `gato-code-review` skill.

## T4. Provider env rules

**Branch:** `feat/dx5-auth-t4-env` · Depends on: T2 · Status: todo · Model: opus · Estimate: 1 day

Why: secrets live in env as `AUTH_<ID>_CLIENT_ID` and `AUTH_<ID>_CLIENT_SECRET`. A half-set pair is always a mistake; a listed provider without keys must stop a staging or production start, but a newcomer must be able to run the app locally without Google keys (the button is then hidden). Spec: [D5][d5].

Versions: none (integration branch); `@gatojs/env` is bumped in T14.

Seams:

- `packages/env/src/social-providers.ts` (new): `export function socialProviderEnvRules(ids: readonly string[]): EnvRule[]` (one `allOrNone` per listed id, label `social provider <id>`, plus "listed but missing" as an error when `TARGET_ENV` is `staging` or `production`); `export function socialProviderEnvWarnings(env: Record<string, unknown>, ids: readonly string[]): string[]` (listed but missing outside staging and production; a pair set for an unlisted provider, detected by the `AUTH_<ID>_CLIENT_ID` pattern against the built-in ids); exported from `packages/env/src/index.ts`.
- `packages/env/src/check-env.ts`: `checkEnv(source, moduleSchemas, options?: EnvCheckOptions)`, `verifyEnvOnStartup(source, io, moduleSchemas, options?: EnvCheckOptions)` with `export interface EnvCheckOptions { socialProviderIds?: readonly string[] }`; warnings joined after `envWarnings`.
- `src/instrumentation.ts`: passes `{ socialProviderIds: resolveAuthSettings(gatoConfig).socialProviders.map((provider) => provider.id) }`.
- `src/shared/lib/auth/social-provider-credentials.ts` (new): `export function configuredSocialProviders(settings: AuthSettings, env: Record<string, string | undefined>): Array<{ provider: GatoSocialProvider; clientId: string; clientSecret: string }>` (only providers with both values set, in config order).
- `.env.example`: a commented block (outside the `# gato:modules` region) for `AUTH_GOOGLE_*`, `AUTH_GITHUB_*`, `AUTH_MICROSOFT_*` with the line `# Redirect URI to register at the provider: ${APP_URL}/api/auth/callback/<id>`.

### Behaviors

1. `checkEnv({ ...validCore, TARGET_ENV: "production" }, [], { socialProviderIds: ["google"] })` -> `ok: false` with issues `[{ name: "AUTH_GOOGLE_CLIENT_ID", message: "AUTH_GOOGLE_CLIENT_ID and AUTH_GOOGLE_CLIENT_SECRET are required when auth.socialProviders lists google (TARGET_ENV=production)" }]`; `TARGET_ENV: "staging"` -> the same with `staging`.
2. The same with `TARGET_ENV: "local"`, `"test"`, `"e2e"` or `"ci"` -> `ok: true`, and `verifyEnvOnStartup` warns `"auth.socialProviders lists google but AUTH_GOOGLE_CLIENT_ID and AUTH_GOOGLE_CLIENT_SECRET are not set: its button is hidden"`.
3. `AUTH_GOOGLE_CLIENT_ID` set, secret missing, any `TARGET_ENV` -> issue `{ name: "AUTH_GOOGLE_CLIENT_ID", message: "social provider google is half-configured: AUTH_GOOGLE_CLIENT_ID, AUTH_GOOGLE_CLIENT_SECRET must all be set or all be omitted (missing: AUTH_GOOGLE_CLIENT_SECRET)" }`.
4. `AUTH_GITHUB_CLIENT_ID` and secret set, `socialProviderIds: ["google"]` with Google keys -> `ok: true` and warning `"AUTH_GITHUB_CLIENT_ID is set but auth.socialProviders does not list github"`.
5. `socialProviderIds` omitted or `[]` -> no issue, no warning (projects without providers see nothing new).
6. `configuredSocialProviders` with providers `[google, github]` and env with only the GitHub pair -> one entry, `github`, with its id and secret; with both pairs -> `google` first.
7. Blank values (`AUTH_GOOGLE_CLIENT_ID="  "`) count as unset in all of the above.
8. `src/__tests__/architecture/env-example.test.ts` passes with the commented block (no `AUTH_*` variable left uncommented).

### Mutations to kill

- `staging` dropped from the error targets, or `local` added -> behaviors 1, 2.
- Half-set check only in production -> behavior 3 (`TARGET_ENV: "local"`).
- Unlisted-pair warning removed -> behavior 4.
- Config order not kept -> behavior 6.

Gates: `npm run verify` (includes `packages/env` tests); the `gato-code-review` skill.

## T5. Social providers in core

**Branch:** `feat/dx5-auth-t5-social-core` · Depends on: T1 (on `main`, merged into the integration branch), T2, T4 · Status: todo · Model: opus · Estimate: 3.5 days

Why: this is where social sign-in becomes real, and every security rule of the spec lives here: linking only between proven emails, tokens encrypted, the invitation hint carried server-side, `idToken` refused, superadmins excluded by default, impersonation unable to start or finish a social sign-in, and errors that land on the app's own sign-in page. Spec: [D3][d3], [D4][d4], [D7][d7], [D8][d8], [D9][d9], [D12][d12], [D13][d13], [D18][d18] (the `idToken` part), [D19][d19] (providers and verification), [Security analysis][security].

Versions: none (integration branch).

Seams:

- `src/shared/lib/auth/social-providers.ts` (new): `export function buildSocialProviders(input: { settings: AuthSettings; credentials: ReturnType<typeof configuredSocialProviders>; requiredSignupField: boolean }): NonNullable<BetterAuthOptions["socialProviders"]>` (per provider: `clientId`, `clientSecret`, `scope` added to the provider defaults, `disableSignUp`, `disableImplicitSignUp: requiredSignupField`, `requireEmailVerification: settings.emailVerification === "required"`, Google `hd` and `prompt` (default `"select_account"`), Microsoft `tenantId` (default `"common"`) and `prompt`, `mapProfileToUser` returning only `{ name, email, image }` through `normalizeProviderProfile`). `requiredSignupField` is `false` until T10 wires it.
- `src/shared/lib/auth/provider-profile.ts` (new): `export function normalizeProviderProfile(input: { name: unknown; email: string; image: unknown }): { name: string; image: string | null }` (see Overlaps: trim, strip control characters, at most 100 characters, fallback to the email local part; image `https://`, at most 2048, no user info, else `null`).
- `src/shared/lib/auth/account-linking.ts` (new): `export const ACCOUNT_OPTIONS = { encryptOAuthTokens: true, accountLinking: { enabled: true, trustedProviders: [], requireLocalEmailVerified: true, allowDifferentEmails: false, updateUserInfoOnLink: false, allowUnlinkingAll: false } } as const`.
- `src/shared/lib/auth/social-sign-in-hook.ts` (new): `export async function beforeSocialSignIn(ctx: { path: string; body: unknown }): Promise<void>` for `/sign-in/social`: a body with `idToken` -> `APIError("BAD_REQUEST", { code: "SOCIAL_ID_TOKEN_NOT_SUPPORTED", message: "Sign-in with an ID token is not supported" })`; `additionalData.invitationId` accepted by `idSchema` -> `addOAuthServerContext({ invitationId })`; anything else ignored.
- `src/shared/lib/auth/superadmin-social.ts` (new): `export const SOCIAL_SESSION_PATHS: readonly string[] = ["/callback/:id", "/sign-in/social"]`; `export async function assertSocialSessionAllowed(input: { path: string | undefined; userId: string; allowSuperadmin: boolean }): Promise<void>` (role `superadmin` on a matching path -> `APIError("FORBIDDEN", { code: "SOCIAL_SIGN_IN_NOT_ALLOWED", message: "This account cannot sign in with a social provider" })`); `export function validateSocialUserInfo(allowSuperadmin: boolean): NonNullable<BetterAuthOptions["user"]>["validateUserInfo"]` (refuses `action: "link-account"` for a superadmin with the same code).
- `src/shared/lib/auth/impersonation-block.ts`: `IMPERSONATION_BLOCKED_PATHS` gains `/sign-in/social`; `IMPERSONATION_BLOCKED_PREFIXES` gains `/callback/`; a refused GET on `/callback/` throws `ctx.redirect("<APP_URL>/sign-in?error=IMPERSONATION_BLOCKED")` instead of a JSON 403 (a callback is a browser navigation), through `export function impersonationRefusal(path: string): { redirect: string } | { json: typeof IMPERSONATION_BLOCKED_ERROR_BODY }`.
- `src/shared/lib/auth/index.ts`: `socialProviders: buildSocialProviders(...)`, `account: ACCOUNT_OPTIONS`, `onAPIError: { errorURL: "<APP_URL>/sign-in" }`, `user: { validateUserInfo: validateSocialUserInfo(settings.socialSignInForSuperadmin) }`, `hooks.before` calls `beforeSocialSignIn` on `/sign-in/social` after the impersonation check, `databaseHooks.session.create.before` calls `assertSocialSessionAllowed` first.
- `src/shared/lib/auth/__tests__/social-error-codes.integration.test.ts` (new): records the exact `?error=` values better-auth produces for each refusal below; the values become the keys of T7's map. If a value differs from the spec's inferred one, T14 adds a lesson.

### Behaviors

Integration tests use `stubSocialProvider` with id `stub` (and, for option mapping, unit tests on `buildSocialProviders` with the real ids).

1. `buildSocialProviders` for `[{ id: "google", hostedDomain: "example.com" }]` with credentials `id-g`/`secret-g` -> `{ google: { clientId: "id-g", clientSecret: "secret-g", hd: "example.com", prompt: "select_account", disableImplicitSignUp: false, requireEmailVerification: false, mapProfileToUser: <fn> } }`; `[{ id: "microsoft" }]` -> `tenantId: "common"`; `emailVerification: "required"` -> every provider has `requireEmailVerification: true`; `requiredSignupField: true` -> every provider has `disableImplicitSignUp: true`; a listed provider without credentials -> absent from the result.
2. `scopes: ["read:org"]` for GitHub -> `scope: ["read:org"]` and the authorization URL built by better-auth still contains `user:email` (defaults kept, never replaced).
3. `mapProfileToUser` (through `normalizeProviderProfile`): `{ name: "  Ada\u0007 Lovelace ", email: "ada@example.com", image: "https://img.example.com/a.png" }` -> `{ name: "Ada Lovelace", image: "https://img.example.com/a.png" }`; a 300-character name -> its first 100 characters; `name: ""` -> `"ada"`; `image: "http://img.example.com/a.png"`, `"https://u:p@img.example.com/a.png"`, or a 2049-character URL -> `null`; extra profile fields (`locale`, `hd`) never reach the user row (integration: the stored `user` row has only the core columns set).
4. Linking pins (integration): local user `u@example.com` with `emailVerified: false` and a password; stub returns `u@example.com`, verified -> redirect to `<APP_URL>/sign-in?error=<recorded account-not-linked value>`, no `account` row added. Local verified -> an `account` row with `providerId: "stub"` is added to the same user, no new user. Provider reports `emailVerified: false` with a verified local row -> not linked, same error. A signed-in user calling `linkSocial` for an identity with `other@example.com` -> refused, no row. `auth.$context` `trustedProviders` -> `[]`.
5. Tokens: after a linked sign-in the `account.accessToken` column is not equal to the stub's access token string and decrypts to it through better-auth's helper.
6. Invite-only (`AUTH_PUBLIC_SIGNUP=false`): `/sign-in/social` for `stub` with `additionalData: { invitationId: INV_A }`, then the callback for verified `new@example.com` invited to `ORG_A` -> one user in `ORG_A`; the same flow with `additionalData: { invitationId: INV_OTHER }` (an invitation for another address) and no invitation for the email -> refused, no user, same `?error=` value as an uninvited address (no enumeration); top-level state key `invitationId` forged in the callback state is ignored (the test writes it through `additionalData` and asserts the decision used `serverContext` only).
7. `/sign-in/social` with body `{ provider: "stub", idToken: { token: "x" } }` -> 400 `{ code: "SOCIAL_ID_TOKEN_NOT_SUPPORTED", message: "Sign-in with an ID token is not supported" }`, no user, no session.
8. Superadmin: a superadmin with a linked `stub` account completing the callback -> no session row, redirect with the recorded `SOCIAL_SIGN_IN_NOT_ALLOWED` value; the same user signing in with the password -> session created. With `socialSignInForSuperadmin: true` -> session created. An `admin` and a `user` with linked accounts -> sessions created. A superadmin calling `linkSocial` -> refused, no `account` row.
9. Impersonation: an admin impersonating user X calls `POST /api/auth/sign-in/social` -> 403 `IMPERSONATION_BLOCKED`. A sign-in started in another browser context (state cookie A), then the impersonation session is created, then the callback request carries the impersonation session cookie and state A -> 302 to `<APP_URL>/sign-in?error=IMPERSONATION_BLOCKED`, no new session row, the impersonation session row still exists with `impersonatedBy` set, and no `users.impersonation-stopped` event was emitted.
10. Suspended user (`banned: true`) completing the callback -> no session, the recorded `BANNED_USER` value (folded from the 2026-12-04 plan T1 behavior 15).
11. Errors land on the app: any refused callback without an `errorCallbackURL` redirects to `<APP_URL>/sign-in?error=...`, never to `/api/auth/error`.
12. Open redirect (better-auth origin check, pinned): `/sign-in/social` with `callbackURL` `//evil.example`, `/\evil.example`, `https://evil.example`, `%2F%2Fevil.example` -> 403 from the origin check; `callbackURL: "/dashboard"` -> 200 with a provider URL.
13. Email verification on providers: with `emailVerification: "required"`, public sign-up, the stub reports `emailVerified: false` -> no session row, the user row exists with `emailVerified: false`, a verification mail is captured, redirect with the recorded `EMAIL_NOT_VERIFIED` value. With `"off"` -> session created, row keeps `emailVerified: false`.
14. Google hosted domain: a Google ID token whose `hd` claim is `other.com` while `hostedDomain: "example.com"` -> refused (better-auth `isGoogleHostedDomainAllowed`, pinned by a unit test with a stub token; if better-auth does not enforce it, `validateSocialUserInfo` adds the check and the test stays).
15. `impersonationRefusal("/callback/google")` -> `{ redirect: "https://app.example.com/sign-in?error=IMPERSONATION_BLOCKED" }` (test `APP_URL`); `impersonationRefusal("/link-social")` -> `{ json: { code: "IMPERSONATION_BLOCKED", message: "This action is not available while you act as another user" } }`.

### Mutations to kill

- `requireLocalEmailVerified` flipped, `trustedProviders` non-empty, `allowDifferentEmails` true -> behavior 4.
- `encryptOAuthTokens` false -> behavior 5.
- `mapProfileToUser` spreading the profile, or normalization removed -> behavior 3.
- Hint read from `additionalData` on the callback instead of `serverContext` -> behavior 6.
- `idToken` refusal removed -> behavior 7.
- Superadmin check skipped, inverted by the switch, or applied to `admin` -> behavior 8.
- `/sign-in/social` or the `/callback/` prefix missing from the impersonation lists, or the callback refusal returning JSON -> behaviors 9, 15.
- `requireEmailVerification` not set on providers when verification is required -> behavior 13.
- `disableImplicitSignUp` set unconditionally -> behavior 1.
- `onAPIError.errorURL` removed -> behavior 11.
- Provider scopes replacing the defaults -> behavior 2.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>` with the critical-file gate; the `gato-code-review` skill; the `gato-security-review` skill (auth, linking, impersonation, redirects).

## T6. Slots on the auth forms, sign-up link

**Branch:** `feat/dx5-auth-t6-slots` · Depends on: none · Status: todo · Model: sonnet · Estimate: 1.5 days

Why: a banner, an extra link or a terms line inside the sign-in card today means ejecting `sign-in-form.tsx`. Nine server slots give each form a header, a footer and a methods area, reorderable and removable in `src/gato.config.ts`. The sign-in form also lacks a link to sign-up when public sign-up is on. Spec: [D11][d11], [D6][d6] (the link).

Versions: none (integration branch).

Seams:

- `src/features/auth/slots.ts`: `SlotContextMap` gains `"auth.sign-in.header"`, `"auth.sign-in.footer"`, `"auth.sign-up.header"`, `"auth.sign-up.footer"`, `"auth.forgot-password.header"`, `"auth.forgot-password.footer"`, `"auth.reset-password.header"`, `"auth.reset-password.footer"`, each `{ locale: string; invitationId?: string }`, and `"auth.methods"`: `{ locale: string; mode: "sign-in" | "sign-up"; invitationId?: string; next?: string }` (the `mode` and `next` fields come from the 2026-12-04 plan T3: the provider buttons need them); `slotDefinitions` gains the nine `defineSlot(..., { kind: "server" })`.
- `src/features/auth/extension-points.json`: nine entries, `experimental`, each description ending with "Contributions render for anonymous visitors: a component must not read the session to show user data here."
- `src/features/auth/components/auth-form-slots.ts` (new): `export interface AuthFormSlots { header?: ReactNode; footer?: ReactNode; methods?: ReactNode }`.
- `src/features/auth/components/methods-section.tsx` (new): `export function MethodsSection({ children }: { children: ReactNode }): ReactNode` (divider with `auth.or-continue-with`, then the children).
- `src/features/auth/components/{sign-in-form,sign-up-form,forgot-password-form,reset-password-form}.tsx`: prop `slots?: AuthFormSlots`; `header` above the fields inside the card, `footer` under the submit button, `methods` (sign-in and sign-up only) after the form inside `MethodsSection`; nothing rendered for an absent slot.
- `src/app/[locale]/(auth)/{sign-in,sign-up,forgot-password,reset-password}/page.tsx`: render each `<Slot>` with `anonymousViewer(env.MULTI_ORG)` and pass it only when `visibleContributions(...)` is non-empty (the rule `layout.tsx` uses for `auth.footer`); the sign-in page passes `signUpOpen={env.AUTH_PUBLIC_SIGNUP}`.
- `src/features/auth/components/sign-in-form.tsx`: when `signUpOpen`, `auth.no-account` plus a link to `/sign-up` with the text of `auth.sign-up-submit`.
- Regenerated: `src/extension-points.generated.ts`, `EXTENSION_POINTS.md`.

### Behaviors

1. No contribution -> the four cards render as today (snapshot of the DOM structure without new wrappers, no divider).
2. A test module (public) contributing `"Maintenance on Friday"` to `auth.sign-in.header` -> the text is inside the sign-in card, before the email input; contributing to `auth.sign-in.footer` -> after the submit button.
3. A contribution to `auth.methods` on `/sign-in` -> a divider with `"or continue with"` (en) / `"lub kontynuuj przez"` (pl), then the contribution; its context is `{ locale: "en", mode: "sign-in", invitationId: undefined, next: "/users" }` for `/en/sign-in?next=/users`.
4. `/sign-up?invitationId=<INV_A>` -> `auth.sign-up.header` context `{ locale: "pl", invitationId: INV_A }`; `invitationId` given twice uses the first; public sign-up off and no invitation -> still redirects to `/sign-in`.
5. A contribution of a non-public module, or with `roles: ["owner"]`, does not render; a throwing contribution leaves the form and the other contributions rendered.
6. `modules.auth.slots: { "auth.sign-up.header": { "<contribution id>": null } }` -> the contribution is gone from sign-up and still shown on sign-in for the same module's `auth.sign-in.header` contribution.
7. `AUTH_PUBLIC_SIGNUP=true` -> the sign-in card shows `"No account yet?"` and a link `"Sign up"` with `href="/sign-up"` (en), `"Nie masz jeszcze konta?"` and `"Zarejestruj się"` (pl); `false` -> neither.
8. `EXTENSION_POINTS.md` contains the row ``| `auth.methods` | auth | experimental | ...`` and the eight form slots.

### Mutations to kill

- Slot rendered with no visible contribution (empty wrapper or divider) -> behavior 1.
- Anonymous viewer replaced by a signed-in one -> behavior 5.
- Header and footer swapped -> behavior 2.
- `signUpOpen` ignored -> behavior 7.
- Wrong `mode` or `next` in the methods context -> behavior 3.

Gates: `npm run verify`; `npm run gato -- generate && git diff --exit-code`; the `gato-ui-screenshots` skill (sign-in and sign-up with a header, a footer and a methods contribution, light and dark, desktop and mobile, `/en`); the `gato-code-review` skill.

## T7. Provider buttons and callback error mapping

**Branch:** `feat/dx5-auth-t7-buttons` · Depends on: T5, T6 · Status: todo · Model: sonnet · Estimate: 1.5 days

Why: users need a "Continue with Google" button on sign-in and sign-up, and a refused callback must show a translated message on the app's own page, never provider text. Spec: [D6][d6], [D7][d7], [Security analysis][security] (open redirect, `error_description`).

Versions: none (integration branch).

Seams:

- `src/features/auth/slots.ts`: the `auth` module's own contribution `auth.social-providers` to `auth.methods`, priority 10.
- `src/features/auth/components/social-providers-contribution.tsx` (new, server): reads `configuredSocialProviders(resolveAuthSettings(gatoConfig), process env through env)` and renders `SocialProviderButtons` with `{ id, label }` only (no secret crosses to the client); renders nothing when the list is empty.
- `src/features/auth/components/social-provider-buttons.tsx` (new, client): `export function SocialProviderButtons(props: { providers: readonly { id: string; label: string }[]; mode: "sign-in" | "sign-up"; locale: string; next?: string; invitationId?: string }): ReactNode`; on click `authClient.signIn.social({ provider, callbackURL, errorCallbackURL, requestSignUp: mode === "sign-up", additionalData })` and never a native form.
- `src/features/auth/components/social-provider-icon.tsx` (new): inline SVG for `google`, `github`, `microsoft`, a neutral icon otherwise.
- `src/features/auth/lib/social-redirects.ts` (new): `export function socialCallbackUrls(input: { mode; locale; defaultLocale; next?: string; invitationId?: string; provider: string }): { callbackURL: string; errorCallbackURL: string }` (callback: locale-prefixed `safeNextPath(next)`; error: locale-prefixed `/sign-in?provider=<id>`, or `/sign-up?invitationId=<id>&provider=<id>`).
- `src/features/auth/lib/social-error.ts` (new): `export function socialErrorMessage(input: { error: unknown; provider: unknown; providers: readonly { id: string; label: string }[] }): { key: string; values?: { provider: string } } | null` with the map recorded in T5 (account not linked, sign-up first, `SIGNUP_DISABLED` -> `core.auth-errors.signup-disabled`, provider without email, `SOCIAL_SIGN_IN_NOT_ALLOWED`, `IMPERSONATION_BLOCKED`, `EMAIL_NOT_VERIFIED` -> `auth.error-email-not-verified`, `access_denied` -> `null`, anything else -> `auth.error-social-generic`); a message with `{provider}` falls back to `auth.error-social-generic` when `provider` is not a configured id.
- `src/app/[locale]/(auth)/sign-in/page.tsx`, `sign-up/page.tsx`: read `error` and `provider` (first value of an array) and pass the mapped message to the form, which shows it once through the existing toast.

### Behaviors

1. Providers `google`, `github` configured with keys -> two buttons in config order, `"Continue with Google"`, `"Continue with GitHub"` (en), `"Kontynuuj przez Google"` (pl); `gitlab` with `label: "GitLab"` -> `"Continue with GitLab"` with the neutral icon; no configured provider -> no button and no divider (T6 rule).
2. A listed provider without env keys (local) -> no button for it.
3. Click on `/en/sign-in?next=/users` -> `signIn.social` called with `{ provider: "google", callbackURL: "/en/users", errorCallbackURL: "/en/sign-in?provider=google", requestSignUp: false, additionalData: {} }`; on `/sign-in?next=//evil.example` (default locale `pl`) -> `callbackURL: "/dashboard"`; on `/sign-up?invitationId=<INV_A>` -> `requestSignUp: true`, `errorCallbackURL: "/sign-up?invitationId=<INV_A>&provider=google"`, `additionalData: { invitationId: INV_A }`.
4. `socialCallbackUrls` with `next` of 600 characters, `/\evil.example`, a control character -> `callbackURL` equals the locale-prefixed home path.
5. `/en/sign-in?error=<recorded account-not-linked value>&provider=google` -> toast `"An account with this email already exists. Sign in with your password, then connect Google on your account page."`; `&provider=evil` -> `"Could not sign in with the external provider. Try again or use your password."`.
6. `?error=access_denied` -> no toast; `?error=weird` -> the generic text; `?error=<recorded value>&error_description=<script>alert(1)</script>` -> the mapped text only, `error_description` never in the DOM.
7. `?error=IMPERSONATION_BLOCKED&provider=github` (pl) -> `"Zakończ działanie jako inny użytkownik, zanim zalogujesz się przez GitHub."`; `?error=SIGNUP_DISABLED` -> `"Rejestracja jest wyłączona"`.
8. The button does not render a `<form>` element and does not call `fetch` to a provider host (the test asserts `authClient.signIn.social` is the only call).
9. `modules.auth.slots: { "auth.methods": { "auth.social-providers": null } }` -> no provider buttons.

### Mutations to kill

- `requestSignUp` true on sign-in -> behavior 3.
- `safeNextPath` bypassed -> behaviors 3, 4.
- `error_description` rendered -> behavior 6.
- `provider` label taken from the query instead of the configured list -> behavior 5.
- `access_denied` showing a toast -> behavior 6.
- Config order not kept -> behavior 1.

Gates: `npm run verify`; the `gato-ui-screenshots` skill (buttons on sign-in and sign-up, an error toast, light and dark, desktop and mobile); the `gato-code-review` skill.

## T8. Component handles for the four forms

**Branch:** `feat/dx5-auth-t8-handles` · Depends on: T6 · Status: todo · Model: sonnet · Estimate: 1 day

Why: a project that needs a different layout (two columns, a marketing panel) should wrap or replace a form instead of ejecting it, while every rule stays on the server. Spec: [D14][d14]; ADR-95.

Versions: none (integration branch).

Seams:

- `src/features/auth/components.ts` (new): `ComponentHandleMap` gains `"auth.sign-in-form": SignInFormProps`, `"auth.sign-up-form": SignUpFormProps`, `"auth.forgot-password-form": ForgotPasswordFormProps`, `"auth.reset-password-form": ResetPasswordFormProps`; `export const componentHandles = [defineComponentHandle("auth.sign-in-form"), ...]`.
- The four form files export their props types: `SignInFormProps = { next?: string; slots?: AuthFormSlots; signUpOpen: boolean; error?: { key: string; values?: Record<string, string> } }`, `SignUpFormProps = { invitationId?: string; slots?: AuthFormSlots; error?: ... }` (T10 adds `signupFields`), `ForgotPasswordFormProps = { slots?: AuthFormSlots }`, `ResetPasswordFormProps = { token: string; slots?: AuthFormSlots }` (match the existing names when they differ).
- The four pages render the forms through the existing override mechanism used by `users.invite-dialog`.
- `src/features/auth/extension-points.json`: four `components` entries, `experimental`, description "Replace or wrap the <form> form. A replacement calls authClient, sends signupFields as documented, never posts natively to /api/auth/sign-in/social." (fits the 160-character catalog cap; the full rule, including the CSP reason, goes to the gatojs-docs page in T15)
- Regenerated: `src/modules.client.generated.ts`, `src/extension-points.generated.ts`, `EXTENSION_POINTS.md`.

### Behaviors

1. No override -> the four pages render the core forms (existing page tests unchanged).
2. A test `src/gato.components.ts` with `wrap` on `auth.sign-in-form` rendering `<div data-testid="panel"><Base {...props} /></div>` -> the panel and the core form both render; the wrapper receives `next: "/users"` from `/sign-in?next=/users`.
3. `replace` on `auth.sign-up-form` with a component that renders `"Custom sign-up"` -> the core form is absent, the text renders, and the props include `invitationId` from the URL.
4. Integration: a replaced sign-up form cannot weaken the server: `POST /api/auth/sign-up/email` with a 7-character password and default config -> `PASSWORD_TOO_SHORT`; invite-only without an invitation -> `SIGNUP_DISABLED`.
5. `componentConfigProblems` for an override of `auth.sign-in-form` in `src/gato.config.ts` (wrong file) -> `["modules.auth.components: component overrides belong in src/gato.components.ts, not src/gato.config.ts"]`.

### Mutations to kill

- A page rendering the core form directly (handle bypassed) -> behaviors 2, 3.
- Props not forwarded to the wrapper -> behavior 2.

Gates: `npm run verify`; `npm run gato -- generate && git diff --exit-code`; the `gato-code-review` skill.

## T9. Account "Sign-in methods" section

**Branch:** `feat/dx5-auth-t9-account-methods` · Depends on: T5 · Status: todo · Model: sonnet · Estimate: 1.5 days

Why: implicit linking needs verified emails on both sides, so users with an unverified local account need an explicit way to connect a provider, and everyone needs to see and remove connected methods. Spec: [D8][d8], [D12][d12], [D13][d13].

Versions: none (integration branch).

Seams:

- `src/features/auth/slots.ts`: contribution `auth.sign-in-methods` to `account.sections`, priority 50.
- `src/features/auth/components/sign-in-methods-section.tsx` (new, server): reads the session with `getOrgContext()` (fresh, not cookie-cached) for `impersonatedBy` and `userRole`, lists accounts through `auth.api.listUserAccounts({ headers })`, renders nothing when no provider is configured and the user has no social account.
- `src/features/auth/components/sign-in-methods-list.tsx` (new, client): `export function SignInMethodsList(props: { methods: readonly { providerId: string; accountId: string; label: string }[]; available: readonly { id: string; label: string }[]; canConnect: boolean; impersonating: boolean }): ReactNode`; Connect -> `authClient.linkSocial({ provider, callbackURL: "/account" })`; Disconnect -> `authClient.unlinkAccount({ accountId })`, where `accountId` is the better-auth account row id (`account.id` from `listUserAccounts`), not the provider's account id.

### Behaviors

1. User with a password and a linked `github`, providers `google`, `github` configured -> rows `"Password"`, `"GitHub"` with `"Disconnect"`, and `"Google"` with `"Connect"`; title `"Sign-in methods"` (en), `"Metody logowania"` (pl).
2. User with only a linked `google` (no password) -> no `"Disconnect"` on Google and the hint `"You cannot disconnect your only sign-in method."`.
3. Impersonating -> no Connect and no Disconnect buttons (the list is read-only); the server refuses anyway (T5 behavior 9 covers `/link-social`, `/unlink-account`).
4. Superadmin with `socialSignInForSuperadmin: false` -> no `"Connect"`; with `true` -> `"Connect"` shown.
5. No provider configured and no social account -> the section is absent from the account page.
6. Disconnect failure (`unlinkAccount` returns an error) -> toast `"Could not disconnect the sign-in method."` and the row stays.
7. Integration: `POST /api/auth/unlink-account` for the only account -> refused by better-auth (`allowUnlinkingAll: false`), the row stays.

### Mutations to kill

- Last-method guard removed in the UI -> behavior 2.
- `impersonating` ignored -> behavior 3.
- Superadmin switch ignored or inverted -> behavior 4.

Gates: `npm run verify`; `npm run test:integration`; the `gato-ui-screenshots` skill (account page with the section, light and dark, desktop and mobile); the `gato-code-review` skill.

## T10. Sign-up fields and consents

**Branch:** `feat/dx5-auth-t10-signup-fields` · Depends on: T1, T5 · Status: todo · Model: opus · Estimate: 3.5 days

Why: asking for a company name or a terms acceptance at sign-up today means ejecting the form and the auth core. A module declares fields once; GatoJS renders them, validates them in the browser and on the server with the same schema, carries them through a social sign-up in server-side OAuth state, and hands them to the module, which stores them in its own table keyed by `userId` (never on `User`, PR #461). Spec: [D15][d15], [D16][d16], [D17][d17], [D18][d18].

Versions: none (integration branch); `gato-cli` minor and `gatoFormat` are bumped in T14.

Seams:

- `src/shared/lib/modules/signup-fields.ts` (new, client-safe and worker-safe, Zod only): `export type SignupFieldKind = "text" | "email" | "tel" | "select" | "checkbox" | "consent"`; `export interface SignupFieldDefinition { id: string; kind: SignupFieldKind; label: string; help?: string; required: boolean; schema?: ZodType; options?: readonly { value: string; label: string }[]; consent?: { href: string; version: number }; defaultValue?: string | boolean }`; `export function defineSignupFields(fields: readonly SignupFieldDefinition[]): readonly SignupFieldDefinition[]`; `export function signupFieldDefinitionProblems(entries: readonly ModuleEntry<readonly SignupFieldDefinition[]>[]): string[]`; `export function signupFieldSchema(field: SignupFieldDefinition): ZodType` (the default schemas of D16).
- `src/shared/lib/auth/signup-handlers.ts` (new): `export interface SignupHandlerInput { userId: string; organizationId: string; values: Readonly<Record<string, unknown>>; method: { kind: "password" } | { kind: "social"; providerId: string }; invitationId: string | null }`; `export function defineSignupHandler(handler: (input: SignupHandlerInput) => Promise<void>): typeof handler`; `export async function runSignupHandlers(input: { handlers: readonly ModuleEntry<SignupHandler>[]; valuesByModule: ReadonlyMap<string, Record<string, unknown>>; base: Omit<SignupHandlerInput, "values"> }): Promise<void>` (each module gets only its own fields; a throwing handler is logged at error with `{ userId, module }` and the rest still run).
- `src/shared/lib/auth/signup-field-validation.ts` (new): `export function validateSignupFields(input: { definitions: readonly ModuleEntry<readonly SignupFieldDefinition[]>[]; values: unknown }): { ok: true; valuesByModule: Map<string, Record<string, unknown>> } | { ok: false; fieldId: string; consentOutdated?: true }` (a ticked `consent` field carries the `consent.version` the form rendered, checked with `z.literal(consent.version)`; a different positive integer gives `consentOutdated: true`); `export function hasRequiredSignupField(definitions): boolean`.
- `src/shared/lib/auth/index.ts`: `hooks.before` on `/sign-up/email`, skipped inside `withInviteSignup`, validates `body.signupFields` and returns `{ context: { signupFields: valuesByModule } }`; refusal `APIError("BAD_REQUEST", { code: "SIGNUP_FIELD_INVALID", message: "Invalid sign-up field", fieldId })`, or code `SIGNUP_CONSENT_OUTDATED` (mapped to `auth.error-consent-outdated`) when `consentOutdated` is set. `beforeSocialSignIn` (T5) also validates `additionalData.signupFields` when `requestSignUp` is true and stores the result as a plain object with `addOAuthServerContext({ signupFields: Object.fromEntries(valuesByModule) })`: better-auth stores the OAuth state with `JSON.stringify`, which turns a `Map` into `{}`. `buildSocialProviders` gets `requiredSignupField: hasRequiredSignupField(...)`.
- `src/shared/lib/auth/user-create-hooks.ts`: `userCreateAfter` reads the validated values (endpoint context property on `/sign-up/email`, `getOAuthState().serverContext.signupFields` on OAuth paths, never top-level state; the OAuth value is narrowed with `z.record(z.string(), z.record(z.string(), z.unknown()))` and rebuilt with `new Map(Object.entries(...))`) and calls `runSignupHandlers` after the membership is applied.
- `packages/gato-cli/src/generate/index.ts` and `registry.ts`: `hasSignup` (`signup.ts`) and `hasSignupServer` (`signup.server.ts`); the client registry exports `signupFields`, the server registry exports `signupFieldDefinitions` and `signupHandlers`, both filtered by `enabledModuleEntries`.
- `scripts/lib/architecture/worker-graph.ts`: the entry regex gains `signup` and `signup\.server`; `scripts/lib/architecture/module-entry-points.ts` learns both files.
- `src/features/auth/components/signup-field-inputs.tsx` (new, client): renders the fields with `react-hook-form`; a `consent` checkbox is never pre-checked, sends `consent.version` (a number) when ticked and nothing when unticked, and its label renders the `<terms>`-style tag as a link to `consent.href`.
- `src/features/auth/components/auth-form-context.tsx` (new, client): `export function useAuthFormContext(): { mode: "sign-in" | "sign-up"; invitationId?: string; collectSignupFields: () => Promise<Record<string, unknown> | null> }`, provided by the sign-up form so the provider button (a slot contribution rendered inside the form) validates and collects the fields before redirecting; `SocialProviderButtons` (T7) adds `signupFields` to `additionalData` and stops when `collectSignupFields` returns `null`.
- A fixture module for tests: `src/test/fixtures/signup-module/` with `signup.ts` (`fixture.company`: text, required; `fixture.newsletter`: checkbox; `fixture.terms`: consent, required, `{ href: "/terms", version: 2 }`) and `signup.server.ts` writing to an in-memory recorder.

### Behaviors

1. `signupFieldDefinitionProblems` for module `crm` declaring `id: "company"` -> `['crm: signup field id must start with "crm.": company']`; two fields `crm.company` -> `["crm: duplicate signup field id: crm.company"]`; a `consent` field with `defaultValue: true` -> `["crm.terms: a consent field cannot have a default value"]`; `consent.href: "//evil.example/terms"` -> `['crm.terms: consent.href must be an https:// URL or start with a single "/": //evil.example/terms']`; `version: 0` -> `["crm.terms: consent.version must be a positive integer: 0"]`; a `select` without options -> `["crm.size: a select field needs at least one option"]`.
2. Default schemas: text `""` refused, `"x".repeat(200)` accepted, 201 characters refused, `"a\u0000b"` refused; `tel` `"+48 (12) 345-67"` accepted, `"12"` refused, `"12a45"` refused; `select` with options `["s", "m"]` accepts `"m"`, refuses `"xl"`; `checkbox` refuses `"true"` (string); required `consent` with `version: 2` accepts `2` and refuses `false`, `true` and `"2"`.
3. `validateSignupFields` with the fixture: `{ "fixture.company": "Acme", "fixture.terms": 2 }` -> `ok: true`, `valuesByModule` `Map { "fixture" => { "fixture.company": "Acme", "fixture.terms": 2 } }`; missing `fixture.company` -> `{ ok: false, fieldId: "fixture.company" }`; an unknown id `"fixture.role": "admin"` -> `{ ok: false, fieldId: "fixture.role" }`; `values: "x"` -> `{ ok: false, fieldId: "" }`; `"fixture.terms": 1` (the form was rendered before the version became 2) -> `{ ok: false, fieldId: "fixture.terms", consentOutdated: true }`.
4. Integration, password sign-up (public): `POST /api/auth/sign-up/email` with `signupFields` valid -> 200, the fixture handler received `{ userId: <new id>, organizationId: <new org>, values: { "fixture.company": "Acme", "fixture.terms": 2 }, method: { kind: "password" }, invitationId: null }`; without `fixture.terms` -> 400 `{ code: "SIGNUP_FIELD_INVALID", fieldId: "fixture.terms" }` and no `user` row; with `"fixture.terms": 1` -> 400 `{ code: "SIGNUP_CONSENT_OUTDATED", fieldId: "fixture.terms" }`, no `user` row, and the form shows `"The terms changed after you opened this page. Reload the page and accept the current version."` under the checkbox.
5. The handler runs after the membership: inside the handler `prisma.member.findFirst({ where: { userId } })` is not null.
6. A handler that throws -> the sign-up succeeds, the log has one error line with `{ userId, module: "fixture" }` and no field value; the logged line does not contain `"Acme"`; the `auth.signed-up` payload is `{ userId, email }` only.
7. Admin invite (`users.invite`, inside `withInviteSignup`) with required fixture fields -> the user is created without fields and no handler runs.
8. Invitation sign-up (`/sign-up?invitationId=<INV_A>`) -> the fields render and are required; the handler gets `invitationId: INV_A`.
9. Integration, social sign-up from the sign-up page: `/sign-in/social` with `requestSignUp: true`, `additionalData: { signupFields: { "fixture.company": "Acme", "fixture.terms": 2 } }`, then the callback -> the handler gets `method: { kind: "social", providerId: "stub" }` and the values; invalid `additionalData.signupFields` -> 400 `SIGNUP_FIELD_INVALID` at `/sign-in/social`, no redirect URL.
10. Forged values and the state round trip: the test changes top-level OAuth state `signupFields` between sign-in and callback -> the handler receives the values stored in `serverContext`, not the forged ones, and `values` equals `{ "fixture.company": "Acme", "fixture.terms": 2 }` after the state went through better-auth's JSON storage (a stored `Map` would arrive as `{}`). If the fixture's version is raised to 3 between sign-in and callback, the handler still receives `"fixture.terms": 2` (the version the user accepted).
11. With a required fixture field, a provider button on the sign-in page (no `requestSignUp`) for a new identity -> no user, redirect with the recorded `signup_disabled` value, shown as `"There is no account for this identity yet. Sign up first."`; an existing user signs in normally.
12. Disabling the fixture module (`modules.fixture.enabled: false`) -> no field on the form, `signupFields` with its ids refused as unknown, no handler call, providers no longer get `disableImplicitSignUp`.
13. Sign-up form: `fixture.terms` renders unchecked with a link `href="/terms"`; submitting without it shows the field's message and does not call `authClient`; the server refusal `SIGNUP_FIELD_INVALID` with `fieldId: "fixture.company"` shows `"Check this field"` under that input.
14. Provider button on the sign-up page with `fixture.terms` unchecked -> `collectSignupFields` returns `null`, `signIn.social` is not called.
15. `npm run gato -- generate` with the fixture module -> the client registry contains `signupFields` with one `fixture` entry, the server registry `signupFieldDefinitions` and `signupHandlers`; a `signup.server.ts` that imports `next/headers` -> the worker-graph architecture test fails naming the file.
16. Property (`test.prop`): any string with a character in `\p{Cc}` is refused by the default text schema.

### Mutations to kill

- Field schema not applied on the server (browser-only) -> behavior 4.
- Unknown ids accepted -> behavior 3.
- `additionalData` read on the callback instead of `serverContext` -> behavior 10.
- `valuesByModule` stored in the OAuth state as a `Map`, or not rebuilt into a `Map` on the callback -> behavior 10.
- Consent checked as a boolean instead of the rendered version, or `consentOutdated` not mapped -> behaviors 2, 3, 4.
- Handler receiving every module's values -> behavior 4 (a second fixture module's values absent).
- Handler failure undoing the sign-up or stopping the other handlers -> behavior 6.
- Values in logs or events -> behavior 6.
- `withInviteSignup` skip removed -> behavior 7.
- `disableImplicitSignUp` not set when a field is required -> behavior 11.
- Consent pre-checked or default allowed -> behaviors 1, 13.

Gates: `npm run verify` (includes `packages/gato-cli` tests); `npm run test:integration`; `npm run gato -- generate && git diff --exit-code`; `npm run test:mutation:task -- <files>` with the critical-file gate; the `gato-ui-screenshots` skill (sign-up with fields and consent); the `gato-code-review` skill; the `gato-security-review` skill.

## T11. `legal` terms acceptance field

**Branch:** `feat/dx5-auth-t11-legal-terms` · Depends on: T10 · Status: todo · Model: sonnet · Estimate: 1 day

Why: the owner chose (open question 6) that the `legal` module ships an "I accept the terms" field, off by default, as the first real consumer of the consent kind; it proves the API and saves every project the same work. Spec: [D17][d17].

Versions: none (integration branch); `legal` minor in T14.

Seams:

- `src/features/legal/legal-config.ts`: `signupTermsAcceptance` read from `legalConfig` with default `false` (the seed `legal.config.ts` is never rewritten by `gato update`, so existing projects keep it off).
- `src/features/legal/signup.ts` (new): `defineSignupFields(signupTermsAcceptance ? [{ id: "legal.terms", kind: "consent", label: "legal.signup-terms-label", required: true, consent: { href: "/terms", version: legalConfig.consentVersion } }] : [])`.
- `src/features/legal/signup.server.ts` (new): handler writing `LegalTermsAcceptance` with `version` taken from `values["legal.terms"]` (the version the user accepted, validated by T10), never from `legalConfig.consentVersion` at handler time. On the password path T10 already refused a version that is not the current one. On the social path the version was validated when the user left for the provider; if a deploy raises `consentVersion` during the provider round trip, the row records the older version the user really accepted (asking for the new version is the later "accept the new terms" step, a spec non-goal).
- `prisma/schema/legal.prisma` (new): `model LegalTermsAcceptance { id String @id @default(uuid()) @db.Uuid; userId String @db.Uuid; version Int; acceptedAt DateTime @default(now()); method String; user User @relation(fields: [userId], references: [id], onDelete: Cascade); @@unique([userId, version]); @@map("legal_terms_acceptances") }`; `gato/modules/legal.json` `schemaRelations` gains the `User` back-relation line; migration `prisma/migrations/<timestamp>_legal_terms_acceptance/`.
- `src/features/legal/i18n/{pl,en}.json`: the two keys from the Messages table.

### Behaviors

1. Default config -> no `legal.terms` field on the sign-up form.
2. `signupTermsAcceptance: true`, `consentVersion: 3` -> the field renders unchecked with `"I accept the terms of service"` and a link `href="/terms"` (en), `"Akceptuję regulamin"` (pl); unchecked submit -> `"Accept the terms of service to sign up"`.
3. Integration: a password sign-up with the box ticked (`"legal.terms": 3`) -> one `legal_terms_acceptances` row `{ userId: <new id>, version: 3, method: "password" }`; a social sign-up from the sign-up page -> `method: "social:stub"`.
4. Version drift: a password sign-up sending `"legal.terms": 2` while `consentVersion` is 3 -> 400 `SIGNUP_CONSENT_OUTDATED`, no user and no row; a social sign-up that starts with `"legal.terms": 3`, with `consentVersion` raised to 4 before the callback -> one row with `version: 3`.
5. Deleting the user -> the row is deleted (cascade).
6. The `User` model is not written by the handler (`scripts/lib/architecture/user-writes.ts` passes).

### Mutations to kill

- The config default flipped to `true` -> behavior 1.
- `version` taken from `legalConfig.consentVersion` at handler time instead of the submitted value -> behavior 4.
- `version` not stored -> behavior 3.

Gates: `npm run verify`; `npm run test:integration`; `npm run gato -- generate && git diff --exit-code`; the `gato-code-review` skill.

## T12. Email verification opt-in and startup checks

**Branch:** `feat/dx5-auth-t12-email-verification` · Depends on: T2, T3, T10 (shared files) · Status: todo · Model: opus · Estimate: 2.5 days

Why: implicit linking and the invitation match by email treat an address as proven only when it is verified, and today public sign-ups are never verified. Verification is opt-in so existing unverified users are not locked out. Two startup checks follow from the spec: required verification without a real mail provider, and the open gap of public sign-up with `MULTI_ORG=true` and verification off. Spec: [D19][d19], [Security analysis][security], open question 10.

Versions: none (integration branch).

Seams:

- `src/shared/lib/auth/index.ts`: with `emailVerification: "required"`: `emailAndPassword.requireEmailVerification: true`; `emailVerification: { sendOnSignUp: true, sendOnSignIn: true, autoSignInAfterVerification: false, expiresIn: 86400, sendVerificationEmail }` through `sendCoreMail` (sensitive, never queued, ADR-94); `callbackURL` `/sign-in?verified=1`. With `"off"` nothing changes.
- `src/shared/lib/mail/emails/email-verification.tsx` (new): template `auth.email-verification` (`defineEmail`, i18n keys from the Messages table, `overrideEmail`-able); `src/features/auth/extension-points.json` `emails` gains it.
- `src/shared/lib/auth/auth-startup-checks.ts` (new): `export function authStartupFindings(input: { settings: AuthSettings; targetEnv: TargetEnv; mailProvider: MailProvider | null; publicSignup: boolean; multiOrg: boolean }): { errors: string[]; warnings: string[] }`; called from `src/instrumentation.ts` after `verifyEnvOnStartup` (errors stop the start like env errors).
- `src/features/auth/components/sign-in-form.tsx`: `verified=1` shows `auth.email-verified`; the `EMAIL_NOT_VERIFIED` error shows `auth.error-email-not-verified` and a "Send the link again" button calling `authClient.sendVerificationEmail({ email, callbackURL })`, which always answers `auth.verify-email-resent`.
- `src/features/auth/components/sign-up-form.tsx`: with verification required, success shows `auth.verify-email-sent` with the address instead of `auth.sign-up-success`.
- `src/shared/lib/auth/rate-limit-config.ts` or `index.ts`: `rateLimit.customRules["/send-verification-email"] = { window: 60, max: 3 }`.

### Behaviors

1. `authStartupFindings` with `emailVerification: "required"`, `mailProvider: "console"`, `targetEnv: "production"` -> `errors: ["auth.emailVerification is \"required\" but MAIL_PROVIDER is console: verification mail would never arrive"]`; `"staging"` -> the same text in `warnings`; `"local"` -> nothing.
2. `publicSignup: true`, `multiOrg: true`, `emailVerification: "off"`, `targetEnv: "production"` -> `warnings: ["AUTH_PUBLIC_SIGNUP=true with MULTI_ORG=true and auth.emailVerification \"off\": anyone can sign up with another person's address; set auth.emailVerification to \"required\""]`; `"staging"` -> the same; `"local"`, or `publicSignup: false`, or `multiOrg: false`, or verification required -> no warning.
3. Integration, required: `POST /api/auth/sign-up/email` -> 200, one verification mail captured with subject `"Confirm your email address"` (en) / `"Potwierdź adres e-mail"` (pl) and a link; sign-in before verifying -> 403 `EMAIL_NOT_VERIFIED`, no session; opening the link -> `user.emailVerified` is `true` and the redirect goes to `/sign-in?verified=1`; sign-in then -> session created.
4. Required, the verification link after 24 hours and 1 second -> not verified, redirect with the recorded invalid-token value, shown as `"The confirmation link is invalid or has expired. Sign in to get a new one."`.
5. Off (default) -> sign-up and sign-in work without a mail, exactly as today (existing tests unchanged).
6. Resend for an unknown address and for a verified address -> the same response and the same `"If the account needs confirmation, we sent a new link."`; a fourth resend inside 60 seconds from one IP -> 429.
7. Residual case pinned (Security analysis): public, `MULTI_ORG=true`. Verification required: an attacker signs up with `victim@example.com` and cannot sign in (`EMAIL_NOT_VERIFIED`), so no second member exists. Verification off: the attacker signs up, invites `helper@example.com`, the helper joins; the victim resets the password; the attacker's sessions are revoked and the helper's membership still exists (the test records this so a later fix shows up as a deliberate test change).
8. Social with required verification is covered by T5 behavior 13; this task asserts the same notice text on the sign-in page for that error.
9. The `auth.email-verification` email renders through `overrideEmail` when the project replaces it under `modules.auth.emails`.

### Mutations to kill

- `requireEmailVerification` not set when required, or set when off -> behaviors 3, 5.
- `expiresIn` left at better-auth's 1 hour -> behavior 4 (a link opened after 2 hours is accepted).
- Production check downgraded to a warning, or the staging warning removed -> behavior 1.
- Gap warning condition with `||` instead of `&&` -> behavior 2.
- Resend response differing by address -> behavior 6.

Gates: `npm run verify`; `npm run test:integration`; the `gato-ui-screenshots` skill (verification notices); the `gato-code-review` skill; the `gato-security-review` skill.

## T13. End to end on `core-auth` and `multi-org`

**Branch:** `test/dx5-auth-t13-e2e` · Depends on: T7, T8, T11, T12 · Status: todo · Model: sonnet · Estimate: 1.5 days

Why: the unit and integration tests stub better-auth's edges; the production build must show that buttons, slots, fields, handles and the CSP work together in a real browser, without a real provider in CI. Spec: [Task breakdown][tasks] T13.

Versions: none (integration branch).

Seams:

- `e2e/social-sign-in.spec.ts`, `e2e/signup-fields.spec.ts` (new), added to the `testMatch` of both production projects in `playwright.config.ts`; env for both servers: `AUTH_GOOGLE_CLIENT_ID=e2e-google-id`, `AUTH_GOOGLE_CLIENT_SECRET=e2e-google-secret`; an e2e `src/gato.config.ts` overlay with `auth.socialProviders: [{ id: "google" }]` and the fixture module from T10 enabled, through the existing e2e config mechanism.

### Behaviors

1. Both projects: `/en/sign-in` shows `"Continue with Google"`; clicking it navigates to a URL whose host is `accounts.google.com` and whose `client_id` is `e2e-google-id` (the test intercepts the navigation with `page.route` and aborts it); no console message contains `Content Security Policy`.
2. `core-auth` (`AUTH_PUBLIC_SIGNUP=false`): `/en/sign-in?error=<recorded sign-up disabled value>` shows `"Sign-up is disabled"`; the sign-in card has no `"No account yet?"`.
3. `multi-org` (`AUTH_PUBLIC_SIGNUP=true`): `"No account yet?"` links to `/en/sign-up`; sign-up with the fixture fields filled and the consent ticked -> `"Account created. Please sign in."`; without the consent -> the consent message and no request.
4. A fixture contribution to `auth.sign-in.header` is visible on sign-in; a wrapped sign-in form (fixture `src/gato.components.ts`) renders its panel.
5. `TARGET_ENV=e2e` with `auth.socialProviders` listing `github` without keys -> the server starts (warning), and no GitHub button is shown.

### Mutations to kill

None beyond the unit and integration tasks (end-to-end tests are not mutated).

Gates: `npm run verify`; `npm run test:e2e` (needs `docker compose up -d`); the `gato-code-review` skill.

## T14. Versions, ADRs, skills, release note, branch review

**Branch:** `chore/dx5-auth-t14-release` · Depends on: T1 to T13 · Status: todo · Model: sonnet · Estimate: 1 day

Why: one release for the integration branch, with the decisions recorded where newcomers and agents look first. Spec: [Versions and ADRs][versions], [Docs to update][docs].

Versions: the one bump (see Versions).

Seams:

- `docs/adrs/103-auth-settings-and-social-providers-are-data-in-gato-config.md` (D2 to D8, D12, D19) and `docs/adrs/104-every-user-creation-path-goes-through-one-gate.md` (D1, default deny), plus rows in `docs/adrs/README.md`. If ADR 101 or 102 is still unwritten, keep 103 and 104 (reserved numbers); if another ADR took 103 or 104, take the next free numbers.
- `docs/specs/2026-12-04-auth-methods.md`: status line "Social provider decisions D9, D12, D16 and Q15 replaced by `2026-12-17-dx5-auth-customization.md`; T1 shipped as DX 5 T1".
- `AGENTS.md` Task Router row: "Auth customization (slots, sign-up fields, social providers, auth settings)" -> `src/gato.config.ts` `auth`, `src/features/<x>/signup.ts`, `signup.server.ts`, skill `gato-extend`.
- `.agents/skills/gato-extend/SKILL.md`: rows "Add a banner or link to the sign-in page", "Replace the sign-up form", "Add a sign-up field or consent", "Turn on Google, GitHub or Microsoft sign-in", "Change password or session length".
- `.agents/skills/gato-new-module/SKILL.md`: the two new module files.
- `docs/notes/<date>-dx5-auth-customization-release.md`: gate on every creation path (behaviour change for projects with their own `authPlugin` that creates users: unlisted paths are now refused), the new `auth` key (add it by hand: the config file is a seed), `/sign-in/social` and `/callback/` blocked while impersonating, `/unlink-account` read from the database, password messages with `{min}`, the invite password length, the email verification lockout warning, the CSP rule for replaced forms; plus a lesson note if T5 recorded error values that differ from the spec.
- Version files listed in Versions; `npm run gato -- state sync`.

### Behaviors

1. `npm run gato -- doctor --agents` passes (AGENTS.md size); `src/__tests__/architecture/cited-paths-exist.test.ts` passes for every cited path.
2. `gato update` from the previous release on a fixture without `auth` in `src/gato.config.ts` -> `npm run verify` green and the sign-in page renders as before (no provider, no slot content).
3. The previous `gato-cli` on the new `gatoFormat` -> exits with the existing "update gato-cli" message.

### Mutations to kill

- The new format missing from `SUPPORTED_GATO_FORMATS` -> behavior 2.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:e2e`; `npm run test:mutation:gate`; the whole-branch `gato-code-review` and `gato-security-review` skills; the PR from `feat/dx5-auth-customization` to `main`.

## T15. gatojs-docs pages

**Branch:** `docs/dx5-auth-customization` in the gatojs-docs repository · Depends on: T14 merged · Status: todo · Model: sonnet with a senior review · Estimate: 1.5 days

Why: the spec's docs list ([Docs to update][docs]); a newcomer configuring a provider needs the redirect URI, the env names and the behaviour in invite-only and multi-org apps in one place.

Versions: none.

Seams (pages): guide "Social sign-in" (config, env, redirect URI at Google, GitHub and Microsoft, invite-only and multi-org behaviour, linking, superadmin switch, untested providers, Microsoft and Facebook `email_verified` caveat, Apple's signed secret and `form_post` note, the generic OIDC recipe with `genericOAuth`, the CSP notes from Overlaps); guide "Customize the sign-in and sign-up pages" (slots, handles, message overrides, the anonymous-viewer rule, never a native form to `/api/auth/sign-in/social`); guide "Sign-up fields and consents" (`signup.ts`, `signup.server.ts`, a module-owned profile model, the consent record, social and invitation behaviour); reference "`gato.config.ts` `auth`" (every key, default, range and error text from T2); concept "Auth and roles" (gate on every path, linking policy, revocation on reset and change, email verification, the residual multi-org gap); upgrade note for the core minor.

### Behaviors

1. Every config error line in the reference equals the literal in T2's behaviors.
2. Every env name and the redirect URI pattern match T4.

### Mutations to kill

None (documentation only).

Gates: the gatojs-docs build; a senior review.

## Versions

T1 (to `main`, its own release):

| Item                     | Change                                    | Why                                   |
| ------------------------ | ----------------------------------------- | ------------------------------------- |
| `gato/modules/core.json` | patch, next free (0.73.0 -> 0.73.1)       | security fix in `src/shared/lib/auth` |
| GatoJS version           | patch via semantic-release (`fix(auth):`) |                                       |

The one bump on the integration branch (T14):

| Item                                     | Change                                                                      | Why                                                                               |
| ---------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `gato/modules/core.json`                 | minor, next free (0.74.0 if no other lane took it)                          | config key, slots, handles, social providers, account section, email verification |
| `gato/modules/legal.json`                | minor (0.2.0 -> 0.3.0), `requiresCore` raised to the new core               | terms acceptance field, model and migration (T11)                                 |
| `packages/gato-cli`                      | minor (0.34.0 -> 0.35.0, or next free)                                      | `signup.ts` and `signup.server.ts` registry kinds (T10)                           |
| `packages/create-gato-app`               | patch (0.5.1 -> 0.5.2, or next free); depends on the new `gato-cli`         | no wizard change (D20)                                                            |
| `gato/gato.json` `gatoFormat`            | next free (20 -> 21 unless the user events release took it)                 | two registry kinds change the generated-file layout the CLI reads                 |
| `packages/gato-cli/src/source/format.ts` | adds the new value to `SUPPORTED_GATO_FORMATS` and `SUPPORTED_BASE_FORMATS` | as every format bump                                                              |
| `packages/env` (`@gatojs/env`)           | minor (0.6.0 -> 0.7.0, or next free after mail transports)                  | `socialProviderEnvRules`, `socialProviderEnvWarnings`, `EnvCheckOptions`          |
| other modules                            | unchanged                                                                   | `auth`, `account`, `organizations`, `users` are core                              |
| GatoJS version                           | minor via semantic-release (`feat(auth):`)                                  |                                                                                   |

better-auth stays at `^1.7.29` (1.7.30 locked): `addOAuthServerContext`, `getOAuthState`, `validateUserInfo`, `disableImplicitSignUp` and `encryptOAuthTokens` are in 1.7.30 (verified). The provider id pin (T2), the classification test (T1) and the linking pins (T5) make a future upgrade fail loudly (skill `gato-upgrade-dependency`).

## Open questions

The spec settled every product decision. These points came up while planning and are not settled by it; each has a recommendation the plan already follows, so the owner can answer "yes".

1. **"Verification on by default for new projects with public sign-up" (spec open question 10, option a).** The wizard asks nothing about public sign-up (D20) and the seed `src/gato.config.ts` is the same for every project and for this repository, whose e2e suite runs public sign-up. Options: (a) T12 ships the startup warning and the docs; the default arrives with the wizard question that D20 option (b) left for later, which can write `auth.emailVerification: "required"` when the user picks public sign-up (Recommended); (b) the seed config sets `emailVerification: "required"` for every new project now: safest, but needs a mail provider from day one and changes this repository's own e2e flows.
2. **Superadmin rule on `genericOAuth` providers (settled while T1 ran).** D12 names `/callback/:id` and `/sign-in/social`. The question was whether to add `/oauth2/callback/:providerId` for the generic OIDC recipe; better-auth 1.7.30 has no `/oauth2/callback/:providerId` endpoint: `genericOAuth` providers finish on the shared `/callback/:id` (checked by the classification test of T1), so the two paths of the spec already cover OIDC and `SOCIAL_SESSION_PATHS` needs no third entry.
3. **T1 directly to `main`.** The spec gives T1 no target. Options: (a) T1 ships to `main` as a core patch before the integration branch starts, because the gate gap affects any project with an `authPlugin` today (Recommended); (b) T1 on the integration branch with everything else.
4. **No event or audit row for linking or unlinking a sign-in method.** The spec is silent; the user events spec adds no such event either. Options: (a) none in DX 5, a follow-up for the user events lane to add a user-scoped `account.sign-in-method-linked` / `-unlinked` with an account audit row (Recommended); (b) add both events in T9 now.
5. **Provider profile normalization.** D4 says only `name`, `email` and `image` reach `User`, but not what happens when they break the user events limits (name 1 to 100, image `https://` up to 2048). Options: (a) normalize (trim, strip control characters, cut the name to 100, drop a bad image) so a social sign-up never fails on profile data (Recommended, T5); (b) refuse the sign-up with an error.
6. **Sign-up field validation runs before the gate.** D16 says "after the gate", but T1 moves the gate into the user creation hook, which runs after the endpoint `before` hooks. Options: (a) keep field validation in `hooks.before` (it does no database read, and a refusal reveals only the field rules the form already shows, nothing about invitations) and let the gate refuse at creation (Recommended, T10); (b) also keep an early copy of the gate in `hooks.before` for `/sign-up/email`, which duplicates the rule.
7. **Rate limit on "Send the link again".** The spec does not set one. Options: (a) 3 requests per 60 seconds per IP on `/send-verification-email` (Recommended, T12); (b) better-auth's default limit only.
8. **The 2026-12-04 `NON_CREATING_PATHS` enumeration is dropped** (see Folded). Options: (a) drop it; default deny already fails closed and the kept classification test catches upstream renames (Recommended); (b) keep the full reviewed list of every better-auth endpoint.

[d1]: ../specs/2026-12-17-dx5-auth-customization.md#d1-does-dx-5-move-the-sign-up-gate-first
[d2]: ../specs/2026-12-17-dx5-auth-customization.md#d2-where-do-auth-settings-live
[d3]: ../specs/2026-12-17-dx5-auth-customization.md#d3-are-social-providers-core-or-modules
[d4]: ../specs/2026-12-17-dx5-auth-customization.md#d4-which-providers-with-which-options
[d5]: ../specs/2026-12-17-dx5-auth-customization.md#d5-env-names-and-validation
[d6]: ../specs/2026-12-17-dx5-auth-customization.md#d6-buttons-on-the-forms
[d7]: ../specs/2026-12-17-dx5-auth-customization.md#d7-callback-errors-and-redirects
[d8]: ../specs/2026-12-17-dx5-auth-customization.md#d8-account-linking
[d9]: ../specs/2026-12-17-dx5-auth-customization.md#d9-invite-only-apps-and-social-sign-up
[d10]: ../specs/2026-12-17-dx5-auth-customization.md#d10-multi_org-and-the-new-users-organization
[d11]: ../specs/2026-12-17-dx5-auth-customization.md#d11-slots-on-the-auth-forms
[d12]: ../specs/2026-12-17-dx5-auth-customization.md#d12-superadmin-and-admins
[d13]: ../specs/2026-12-17-dx5-auth-customization.md#d13-impersonation
[d14]: ../specs/2026-12-17-dx5-auth-customization.md#d14-component-handles-for-the-forms
[d15]: ../specs/2026-12-17-dx5-auth-customization.md#d15-extra-sign-up-fields-where-are-they-declared
[d16]: ../specs/2026-12-17-dx5-auth-customization.md#d16-sign-up-fields-validation-and-storage
[d17]: ../specs/2026-12-17-dx5-auth-customization.md#d17-consent-checkboxes
[d18]: ../specs/2026-12-17-dx5-auth-customization.md#d18-sign-up-fields-with-social-sign-up-and-invitations
[d19]: ../specs/2026-12-17-dx5-auth-customization.md#d19-password-session-and-email-verification-settings
[security]: ../specs/2026-12-17-dx5-auth-customization.md#security-analysis
[versions]: ../specs/2026-12-17-dx5-auth-customization.md#versions-and-adrs
[docs]: ../specs/2026-12-17-dx5-auth-customization.md#docs-to-update
[tasks]: ../specs/2026-12-17-dx5-auth-customization.md#task-breakdown
