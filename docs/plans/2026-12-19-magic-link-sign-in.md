# Magic link sign-in: plan

Spec: [`2026-12-19-magic-link-sign-in.md`](../specs/2026-12-19-magic-link-sign-in.md) (accepted: the owner answered all six open questions with the recommended option on 2026-12-19). Base: `origin/main` at `0b24c233` (GatoJS 0.122.0, core 0.76.0, `gato-cli` 0.37.0, `create-gato-app` 0.6.4, `@gatojs/env` 0.8.0, `gatoFormat` 22, better-auth `^1.7.29` with 1.7.30 installed, latest ADR on `main` 105). Task mode: strict (`npm run task:mode`; the GatoJS repository has `gato/gato.json`).

Integration branch: `feat/magic-link`, created from `origin/main` before T1 starts. Every task is one branch and one PR into `feat/magic-link`; T6 opens the final PR from `feat/magic-link` to `main`. Versions are bumped once, in T6.

Schedule: the owner moved magic link after webhooks on 2026-12-19 (the 2026-12-26 deadline is dropped; the wave dates below are relative). The server part (T2) and the UI (T3) ship first. Passwords-off mode (T5) is the last code task and the first to cut: if T5 is not merged into `feat/magic-link` by the agreed release day, T6 releases without it and T5 moves to the next release unchanged. Because T1 refuses `auth.password.enabled: false` and only T5 accepts it (Changes against the spec, 10), a release without T5 fails at startup on `false` instead of silently keeping passwords on.

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked (`.gato/phase` = `implement` in its worktree).
3. `test-reviewer` runs its checklist, then `npm run test:mutation:task -- <task files>`. Every surviving mutant in changed lines is killed or justified. `src/shared/lib/auth/`, `src/features/auth/services/` and `src/features/users/services/` are already `critical` in `mutation-gate.json`, so new rules placed there need no new entry: a surviving mutant there blocks the task until it is killed or a human adds an `allowed` entry (an agent only proposes one).
4. Gates, as listed in each task.

Rules for every task:

- Expected values are literals typed in the test: problem lines, error codes, redirect URLs, message texts, mail subjects. Never the output of `authProblems`, `resolveAuthSettings`, `magicLinkLandingUrl` or any other production function.
- Tests use the Vitest test locales (`src/test/test-locales.ts`: `pl` and `en`, default `pl`), so a `pl` URL has no locale prefix and an `en` URL starts with `/en`.
- Integration tests set `INTEGRATION_DATABASE_URL` (and `INTEGRATION_REDIS_URL` where Redis is used) to the agent's own containers, never a shared database. They run the production instance from `src/shared/lib/auth/index.ts` with `@/gato.config` mocked (as `email-verification-required.integration.test.ts` does) and capture mail with `captureMail` from `@/shared/lib/mail/testing`. No test mocks `magic-link-*.ts`, `impersonation-block.ts`, `signup-policy.ts`, `user-create-hooks.ts` or any other module whose rule it tests.
- Integration env (from `src/test/integration/setup-env.ts`): `APP_URL=http://localhost:3000`, `MULTI_ORG=false`, `AUTH_PUBLIC_SIGNUP=false`, unless a behaviour says otherwise. "Now" is 2026-12-20T10:00:00Z where a behaviour depends on time.
- Fixtures: organizations `ORG_A` and `ORG_B` from the helpers in `src/test/integration/`; users `known@example.com` (verified, password), `unverified@example.com` (password, `emailVerified: false`), `banned@example.com` (`banned: true`, `banExpires: null`), `lifted@example.com` (`banned: true`, `banExpires` 2026-12-19), `root@example.com` (role `superadmin`); invitations `INV_A` = `11111111-1111-4111-8111-111111111111` (`ORG_A`, role `member`, email `invited@example.com`, pending, expires 2026-12-27), `INV_OLD` = `22222222-2222-4222-8222-222222222222` (`ORG_A`, email `late@example.com`, pending, expired 2026-12-19), `INV_B` = `33333333-3333-4333-8333-333333333333` (`ORG_B`, email `other@example.com`, pending); `INV_TWICE_A` = `44444444-4444-4444-8444-444444444444` (`ORG_A`, email `twice@example.com`, pending, created 2026-12-18, expires 2026-12-27) and `INV_TWICE_B` = `55555555-5555-4555-8555-555555555555` (`ORG_B`, email `twice@example.com`, pending, created 2026-12-19, expires 2026-12-27).
- Code that `src/shared/lib/auth/index.ts` imports stays Next-free: that file is on the worker's import graph (`docs/lessons/the-worker-reaches-the-registry-through-seven-core-files.md`). Mail goes through the core mail registry by the dynamic import in `sendCoreMail` (`index.ts`), never by a static import of a template. `src/__tests__/architecture/worker-graph-stays-next-free.test.ts` is the check.
- No comments in code except `// WHY:` (max 3 lines). Config problems are developer text in English (`<path>: <problem>`); user-visible text is an i18n key with `pl` and `en` text (table below).

## Changes against the spec

Found while planning (all recorded in the spec's Current state on 2026-12-19):

1. **The name is set at request time, not in `userCreateBefore`.** better-auth runs plugin database hooks before the core ones, so `profileRulesPlugin` would refuse the plugin's `name: ""` with `INVALID_NAME` before `userCreateBefore` could fill it. T2 adds a `hooks.before` on `/sign-in/magic-link` that sets `body.name` to the email's local part (better-auth stores it in the verification row and uses it on creation). The client-supplied `name` is ignored.
2. **The cooldown purges before it reserves.** `reserveVerificationValue` keys the row by a hash of the identifier, and an expired row keeps that key until a cleanup. The cooldown calls `findVerificationValue` on the identifier first (it deletes an expired row), then reserves.
3. **Magic-link errors carry a marker.** Every `?error=` on `/sign-in` is read as a social error today (an unknown value shows "Could not sign in with the external provider"). The landing page sets `errorCallbackURL` to `/<locale>/sign-in?method=magic-link`, and GatoJS's own redirects for this path add `method=magic-link`. The sign-in page reads the magic-link map when `method=magic-link`.
4. **A refusal thrown while the session is created is turned into a redirect.** The `admin` plugin throws `BANNED_USER` from `session.create.before`, outside better-auth's `redirectWithError`. Whatever the browser gets today (recorded in T2), T2 adds a `hooks.after` on `/magic-link/verify` that turns a coded `APIError` into a redirect to the query's `errorCallbackURL` with `error=<code>`.
5. **The welcome mail id is `users.welcome-sign-in`** (texts in `src/features/users/i18n`), next to the existing `users.welcome`; not `auth.welcome-sign-in`.
6. **The e2e fixture config already exists.** `npm run test:e2e:gato` builds a copy with `scripts/gato/e2e/overlay/src/gato.config.ts`; T4 adds `magicLink: true` there. That build also enables the fixture module with required sign-up fields, so magic link cannot create users in it (spec D2): the e2e covers existing users and the neutral answer, and new-user paths are covered by T2's integration tests.
7. **The request body is trimmed to what GatoJS reads.** The form sends `{ email, callbackURL }` only. The mail link is built by GatoJS from the token and a re-checked `callbackURL`; `newUserCallbackURL` and `errorCallbackURL` are built by the landing page, so values a client puts in the request body never reach the verify URL.
8. **ADR 106 belongs to the webhooks plan** (`docs/plans/2026-12-19-webhooks-module.md` T9), which the owner placed before magic link on 2026-12-19, so magic link takes ADR 107.
9. **No new critical entries** in `mutation-gate.json`: the new rules live under paths already listed. **No separate `users` version**: `src/features/users/**` is part of the core module.
10. **`password.enabled: false` is accepted only in T5** (review, 2026-12-19). T1 accepts `password.enabled` absent or `true` and refuses `false`; T5 accepts `false` together with its enforcement. A release cut without T5 therefore refuses `false` at startup.
11. **The landing page names the account** (review, 2026-12-19, login CSRF, spec D6.7). T2 adds a server read of the token's email that never consumes the row; T3 shows "Continue as {email}" and a "This is not me" link that touches nothing.
12. **An invitation page's link carries a server-side invitation hint** (review, 2026-12-19, spec D2). Without it a new user with two pending invitations joins the oldest one. T2 stores the invitation id from a safe `callbackURL` of `/accept-invitation/<id>` next to the verification row, only when that invitation is pending for the requested email, and passes it to the gate at verify.

## Messages and locale

Every key below is added to `pl` and `en` in the same commit as the first code that shows it, checked by the i18n key-parity test and overridable through `src/gato.messages.ts`. T1 adds the keys of T2 and T3 (one commit, so T2 and T3 do not edit the same JSON files in parallel); T5 adds its own. Polish plurals use ICU `plural`.

| Key | pl | en |
| --- | --- | --- |
| `auth.magic-link-submit` | Wyślij mi link do logowania | Email me a sign-in link |
| `auth.magic-link-divider` | lub | or |
| `auth.sign-in-description-magic-link` | Podaj adres e-mail, a wyślemy Ci link do logowania. | Enter your email and we will send you a sign-in link. |
| `auth.magic-link-sent-title` | Sprawdź skrzynkę | Check your inbox |
| `auth.magic-link-sent` | Jeśli adres {email} może się tu logować, wysłaliśmy na niego link. Link działa przez {minutes, plural, one {# minutę} few {# minuty} many {# minut} other {# minuty}}. | If {email} can sign in here, a link is on its way. It works for {minutes} minutes. |
| `auth.magic-link-resend` | Wyślij ponownie | Send again |
| `auth.magic-link-resend-in` | Wyślij ponownie za {seconds} s | Send again in {seconds} s |
| `auth.magic-link-change-email` | Użyj innego adresu e-mail | Use a different email |
| `auth.magic-link-continue-title` | Dokończ logowanie | Finish signing in |
| `auth.magic-link-continue-description` | Ten link zaloguje Cię jako {email}. Jeśli to nie Twoje konto, nie kontynuuj. | This link signs you in as {email}. If this is not your account, do not continue. |
| `auth.magic-link-continue` | Kontynuuj jako {email} | Continue as {email} |
| `auth.magic-link-not-me` | To nie ja | This is not me |
| `auth.error-magic-link-invalid` | Ten link do logowania wygasł albo został już użyty. Poproś o nowy. | This sign-in link has expired or was already used. Request a new one. |
| `auth.error-magic-link-impersonating` | Zakończ działanie jako inny użytkownik, zanim użyjesz linku do logowania. | Stop acting as another user before you use a sign-in link. |
| `auth.error-magic-link-generic` | Nie udało się zalogować tym linkiem. Poproś o nowy. | Could not sign you in with this link. Request a new one. |
| `auth.error-magic-link-rate-limited` | Zbyt wiele prób. Odczekaj minutę i spróbuj ponownie. | Too many attempts. Wait a minute and try again. |
| `auth.emails.magic-link.subject` | Twój link do logowania | Your sign-in link |
| `auth.emails.magic-link.intro` | Kliknij przycisk poniżej, aby się zalogować. | Click the button below to sign in. |
| `auth.emails.magic-link.button` | Zaloguj się | Sign in |
| `auth.emails.magic-link.footer` | Link działa jeden raz, przez {minutes, plural, one {# minutę} few {# minuty} many {# minut} other {# minuty}}. Kto go otworzy, zaloguje się na Twoje konto, więc nie przekazuj tej wiadomości. Jeśli nie prosiłeś o link, zignoruj ją. | The link works once, for {minutes} minutes. Whoever opens it signs in to your account, so do not forward this message. If you did not ask for it, ignore it. |
| `auth.magic-link-invalid-title` (T5) | Ten link już nie działa | This link no longer works |
| `account.description-passwords-off` (T5) | Zarządzaj swoimi danymi. | Manage your details. |
| `auth.magic-link-method` (T5) | Link e-mail | Email link |
| `auth.magic-link-method-hint` (T5) | Zawsze dostępna: logujesz się linkiem wysłanym na Twój adres e-mail. | Always available: you sign in with a link sent to your email address. |
| `auth.error-password-sign-in-disabled` (T5) | Logowanie hasłem jest wyłączone. Użyj linku do logowania. | Password sign-in is turned off. Use a sign-in link. |
| `errors` message of code `auth.password-sign-in-disabled` (T5) | Logowanie hasłem jest wyłączone. Użyj linku do logowania. | Password sign-in is turned off. Use a sign-in link. |
| `auth.sign-in-methods-description-no-providers` (T5) | Sposoby logowania na Twoje konto. | Ways you can sign in to your account. |
| `users.dialog-invite-description-passwords-off` (T5) | Użytkownik zostanie dodany do bieżącej organizacji i dostanie mailem link do strony logowania. | The user is added to the current organization and receives an email with a link to the sign-in page. |
| `users.password-reset-note-passwords-off` (T5) | Użytkownik nie potrzebuje hasła: loguje się linkiem wysyłanym na swój adres e-mail. | The user does not need a password: they sign in with a link sent to their email address. |
| `users.toast-invited-passwords-off` (T5) | Zaproszenie wysłane. Użytkownik dostał mail z linkiem do strony logowania. | Invitation sent. The user received an email with a link to the sign-in page. |
| `users.toast-invite-mail-failed-passwords-off` (T5) | Zaproszenie utworzone, ale nie udało się wysłać maila. Użytkownik może zalogować się swoim adresem e-mail na stronie logowania. | Invitation created, but the email could not be sent. The user can sign in with their email address on the sign-in page. |
| `users.emails.welcome-sign-in.subject` (T5) | Witaj w {projectName} | Welcome to {projectName} |
| `users.emails.welcome-sign-in.greeting` (T5) | Cześć, | Hi, |
| `users.emails.welcome-sign-in.greeting-with-name` (T5) | Cześć {name}, | Hi {name}, |
| `users.emails.welcome-sign-in.body` (T5) | Masz konto w {projectName}. Zaloguj się swoim adresem e-mail, a wyślemy Ci link do logowania. | You have an account in {projectName}. Sign in with your email address and we will send you a sign-in link. |
| `users.emails.welcome-sign-in.button` (T5) | Zaloguj się | Sign in |
| `users.emails.welcome-sign-in.footer` (T5) | Jeśli nie spodziewałeś się tej wiadomości, zignoruj ją. | If you did not expect this message, ignore it. |

Reused keys: `auth.sending` ("Wysyłanie..." / "Sending..."), `auth.forgot-password-back` ("Back to sign in"), `auth.error-invalid-email` ("Enter a valid email address"), `errors.connection` ("Connection error. Please try again."), `core.auth-errors.signup-disabled`, `core.auth-errors.invitation-invalid`, `core.auth-errors.signup-handler-failed`. The mail subject carries no app name, so the literals do not depend on `app.name`. New API error code (T5): `PASSWORD_SIGN_IN_DISABLED` joins `AUTH_ERROR_MESSAGE_KEYS` in `src/shared/lib/auth/error-messages.ts` -> `auth.error-password-sign-in-disabled`.

## Waves

| Wave | Tasks | Dates | Notes |
| --- | --- | --- | --- |
| 1 | T1 | 2026-12-20 | config contract and all T2/T3 messages; small, unblocks both lanes |
| 2 | T2, T3 | 2026-12-20 to 2026-12-22 | two lanes: server (`src/shared/lib/auth/`, mail template) and UI (`src/features/auth/components`, pages, `client.ts`). T3's error-map behaviours wait for T2's recorded values (T2's first commit) |
| 3 | T4 | 2026-12-23 | e2e on the overlay build; needs T2 and T3 |
| 4 | T5 | 2026-12-23 to 2026-12-24 | passwords-off mode; last, first to cut |
| 5 | T6 | 2026-12-25 | versions, ADR, release note, skills, whole-branch review, PR to `main` |
| 6 | T7 | 2026-12-26 (after the `main` merge) | gatojs-docs and gatojs-website |

At most two lanes run at once (T2 and T3).

## Task table

| Task | Title | Branch | Target | Depends on | Model | Estimate (days) |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | Config contract and messages | `feat/magic-link-t1-config` | `feat/magic-link` | none | sonnet | 0.5 |
| T2 | Server: request, delivery, verify | `feat/magic-link-t2-server` | `feat/magic-link` | T1 | opus | 2 |
| T3 | Sign-in card, landing page, error map | `feat/magic-link-t3-ui` | `feat/magic-link` | T1 (error map: T2's recording) | sonnet | 1.5 |
| T4 | End to end on the overlay build | `test/magic-link-t4-e2e` | `feat/magic-link` | T2, T3 | sonnet | 0.5 |
| T5 | Passwords-off mode | `feat/magic-link-t5-passwords-off` | `feat/magic-link` | T2, T3 | opus | 1.5 |
| T6 | Release: versions, ADR 107, docs in the repo | `chore/magic-link-t6-release` | `feat/magic-link`, then PR to `main` | T1 to T4 (T5 when merged) | sonnet | 0.5 |
| T7 | gatojs-docs and gatojs-website | `docs/magic-link` in each repository | their `main` | T6 merged to `main` | sonnet | 0.5 |

Total about 7 days of work over 7 calendar days, with T2 and T3 in parallel. Critical path: T1, T2, T4, T6 (about 3.5 days); T5 fills the remaining days and is cut first.

## T1. Config contract and messages

**Branch:** `feat/magic-link-t1-config` · Depends on: none · Status: todo · Model: sonnet · Estimate: 0.5 day

Why: every later task reads the magic link setting, and both lanes of wave 2 need the messages. A project turns magic link on with one key in `src/gato.config.ts` (spec Goal 1, D1). Without the key nothing changes (Goal 7). T1 accepts `password.enabled` only absent or `true`: turning passwords off is accepted in T5, together with its enforcement, so a release without T5 refuses it (Changes against the spec, 10).

Versions: none (integration branch).

Seams:

- `src/shared/lib/modules/gato-config-auth.ts`:
  - `GatoAuth` gains `magicLink?: boolean | { expiresInMinutes?: number }` and `password?: { minLength?: number; enabled?: boolean }`.
  - `AuthSettings` gains `magicLink: { expiresInMinutes: number } | null` (`passwordEnabled` comes in T5).
  - `export const DEFAULT_MAGIC_LINK_MINUTES = 15`, `MIN_MAGIC_LINK_MINUTES = 5`, `MAX_MAGIC_LINK_MINUTES = 60`.
  - `resolveAuthSettings` fills `magicLink`; `authProblems` gains `magicLinkProblems(auth)` and `passwordSwitchProblems(auth)`, reusing `rangeProblem`. In T1 `passwordSwitchProblems` refuses every `false`; T5 relaxes it.
- `src/features/auth/i18n/pl.json`, `en.json`: every key of the Messages table not marked T5.
- No change to `scripts/lib/architecture/gato-config-keys.ts`: it already validates through `gatoConfigProblems`.

### Behaviors

1. `authProblems({ auth: { magicLink: true } })` -> `[]`; `{ magicLink: false }` -> `[]`; `{ magicLink: {} }` -> `[]`.
2. `{ magicLink: { expiresInMinutes: 5 } }`, `15`, `60` -> `[]` each.
3. `{ magicLink: { expiresInMinutes: 4 } }` -> `["auth.magicLink.expiresInMinutes: must be an integer from 5 to 60: 4"]`; `61` -> `["auth.magicLink.expiresInMinutes: must be an integer from 5 to 60: 61"]`; `7.5` -> `["auth.magicLink.expiresInMinutes: must be an integer from 5 to 60: 7.5"]`.
4. `{ magicLink: "yes" }` -> `["auth.magicLink: must be true, false or an object"]`.
5. `{ password: { enabled: false } }` -> `["auth.password.enabled: false is not supported in this version"]`; `{ password: { enabled: false }, magicLink: true }` -> the same one line; `{ password: { enabled: true } }` -> `[]`; `{ password: {} }` -> `[]`. (T5 replaces this behaviour.)
6. `{ password: { enabled: "no" } }` -> `["auth.password.enabled: must be true or false"]`.
7. `resolveAuthSettings({})` -> `magicLink: null`, `passwordMinLength: 8` (unchanged); `{ auth: { magicLink: true } }` -> `magicLink: { expiresInMinutes: 15 }`; `{ auth: { magicLink: {} } }` -> `{ expiresInMinutes: 15 }`; `{ auth: { magicLink: { expiresInMinutes: 30 } } }` -> `{ expiresInMinutes: 30 }`; `{ auth: { magicLink: false } }` -> `null`.
8. `gatoConfigProblems` on `{ auth: { magicLink: { expiresInMinutes: 4 } } }` contains the line of behaviour 3, and on `{ auth: { magicLink: true, password: { enabled: false } } }` the line of behaviour 5 (both reach the existing `GatoConfigError`, so startup fails).
9. Key parity: every T1 key of the Messages table exists in `src/features/auth/i18n/pl.json` and `en.json` with exactly the text in the table (the `en` text of `auth.magic-link-sent` for `{ email: "jan@example.com", minutes: 15 }` formats to `If jan@example.com can sign in here, a link is on its way. It works for 15 minutes.`; the `pl` text with `minutes: 15` to `... Link działa przez 15 minut.`, with `minutes: 5` to `... przez 5 minut.`, with `minutes: 22` to `... przez 22 minuty.`).

### Mutations to kill

- Default 15 changed to 5 -> behaviour 7.
- `>= 5` changed to `> 5`, or `<= 60` to `< 60` -> behaviour 2.
- The `password.enabled: false` refusal removed, or skipped when `magicLink` is on -> behaviours 5, 8.
- `magicLink: false` resolved to an object -> behaviour 7.

Gates: `npm run verify`; the `gato-code-review` skill.

How to verify yourself: `npx vitest run src/shared/lib/modules`; put `auth: { magicLink: { expiresInMinutes: 4 } }` in your local `src/gato.config.ts`, run `npm run dev` and read the startup error, then revert.

Done when: `auth.magicLink` resolves with its defaults, every bad value (including `password.enabled: false`) has its literal problem line, and the messages exist in `pl` and `en`.

## T2. Server: request, delivery, verify

**Branch:** `feat/magic-link-t2-server` · Depends on: T1 · Status: todo · Model: opus · Estimate: 2 days

Why: this is the security core of the feature. better-auth's `magicLink` plugin mails any address and creates users on verify (spec Current state). GatoJS must keep the sign-up gate (ADR-104), never reveal whether an address exists (D6.1, D6.2), mail only addresses that can sign in (D2), throttle per address (D6.6), keep tokens hashed and single use (D6.4) and keep the impersonation rule (D5). Spec: D1, D2, D4, D5, D6, D7, D9.

Versions: none (integration branch).

**First commit: record the real values.** Before any production code, the test-writer writes `src/shared/lib/auth/__tests__/magic-link-error-values.integration.test.ts` against the production instance with the plugin on (T2's wiring stubbed to the bare `magicLink({ sendMagicLink, storeToken: "hashed" })` if the wiring is not there yet) and records, as literals, what better-auth 1.7.30 answers for: a reused token, an expired token, a verify for a banned user, a verify refused by the gate (`SIGNUP_DISABLED`). The red run's actual values go into the task's PR description and into the release note's lesson (DX 5 lesson: map recorded values, never guesses). The Behaviors below state the final Location GatoJS must produce; if a recorded value differs from the spec's expectation, the map in T3 follows the recording.

Seams:

- `src/shared/lib/auth/magic-link.ts` (new): `export function magicLinkPlugins(input: { settings: AuthSettings; send: SendCoreMail }): BetterAuthPlugin[]` -> `[]` when `settings.magicLink` is `null`, else `[magicLink({ expiresIn: minutes * 60, storeToken: "hashed", disableSignUp: false, rateLimit: { window: 60, max: 5 }, sendMagicLink: createSendMagicLink(...) })]`. Spread into `plugins` of `src/shared/lib/auth/index.ts` before `...authPlugins` and `profileRulesPlugin`.
- `src/shared/lib/auth/magic-link-eligibility.ts` (new):
  - `export function isMagicLinkEligible(input: { user: { banned: boolean | null; banExpires: Date | null } | null; hasPendingInvitation: boolean; publicSignup: boolean; requiredSignupField: boolean; now: Date }): boolean`. True when a user exists and is not banned (a `banExpires` in the past counts as lifted), or when no user exists, `requiredSignupField` is false, and `publicSignup` or `hasPendingInvitation` is true.
  - `export async function loadMagicLinkEligibility(email: string, now: Date): Promise<boolean>` runs both queries for every address (`Promise.all`): `prisma.user.findUnique({ where: { email: lower(email) }, select: { banned, banExpires } })` and `prisma.invitation.findFirst({ where: { email: { equals: email, mode: "insensitive" }, status: "pending", expiresAt: { gt: now } }, select: { id: true } })`; reads `env.AUTH_PUBLIC_SIGNUP` and `hasRequiredSignupField(signupFieldDefinitions)`.
- `src/shared/lib/auth/magic-link-cooldown.ts` (new): `export const MAGIC_LINK_COOLDOWN_SECONDS = 60`; `export function magicLinkCooldownIdentifier(email: string): string` -> `throttle:magic-link:<sha256 hex of the lower-cased email>`; `export async function claimMagicLinkCooldown(adapter: Pick<InternalAdapter, "findVerificationValue" | "reserveVerificationValue">, email: string, now: Date): Promise<boolean>` (find first to purge an expired row, then reserve with `expiresAt = now + 60 s`; `true` means this request may mail).
- `src/shared/lib/auth/magic-link-url.ts` (new, Next-free, shared with T3): `export function localizedPath(locale: Locale, path: string): string` (default locale: unchanged; other locales: `/<locale>` prefix, unless the path already starts with `/<locale>/` or equals `/<locale>`); `export function magicLinkLandingUrl(input: { appUrl: string; locale: Locale; token: string; next: string }): string`.
- `src/shared/lib/auth/magic-link-delivery.ts` (new): `export function createSendMagicLink(input: { expiresInMinutes: number; send: SendCoreMail; now?: () => Date }): (data: { email: string; url: string; token: string }, ctx?: GenericEndpointContext) => Promise<void>`. Order for every address: eligibility, then cooldown (both awaited), then, only when both pass, delivery started **without awaiting** (`void` of a promise whose rejection is logged as `logger.error("[AUTH] Sign-in link not delivered", { to: maskEmail(email) })`). `next` = `safeNextPath(new URL(data.url).searchParams.get("callbackURL"))`; locale from `localeFromRequest(ctx?.request)` inside `send`. Never throws.
- `src/shared/lib/mail/emails/magic-link.tsx` (new): `export const magicLinkEmail = defineEmail({ id: "auth.magic-link", props: z.object({ signInUrl: z.string().url(), expiresInMinutes: z.number().int() }), sensitive: true, ... })`; exported from `src/shared/lib/mail/emails/index.ts`. Texts under `emails.magic-link` of `src/features/auth/i18n` (T1).
- `src/shared/lib/auth/magic-link-preview.ts` (new, Next-free): `export async function magicLinkEmailForToken(token: string, now: Date): Promise<string | null>`. It reads the verification row `magic-link:<base64url SHA-256 of token>` with `prisma.verification.findFirst({ where: { identifier, expiresAt: { gt: now } } })` and returns the `email` of its JSON value, or `null`. It never deletes, updates or consumes the row. T3's landing page calls it (spec D6.5, D6.7: login CSRF).
- `src/shared/lib/auth/magic-link-invitation-hint.ts` (new, Next-free):
  - `export function invitationIdFromNext(next: string): string | null` -> the lower-cased id when `next` is exactly `/accept-invitation/<uuid>`, else `null`.
  - `export function magicLinkInvitationHintIdentifier(token: string): string` -> `magic-link-invitation:<base64url SHA-256 of token>`.
  - `export async function findHintableInvitation(input: { invitationId: string; email: string; now: Date }): Promise<string | null>`: the id when that invitation is pending, unexpired and its email equals `email` case-insensitively.
  - `export async function readMagicLinkInvitationHint(token: string, now: Date): Promise<string | null>`.
  - `createSendMagicLink` runs `findHintableInvitation` in the same `Promise.all` as the eligibility queries for every request whose `next` yields an id (so the timing does not depend on the answer), and writes the hint row (`value` = the id, `expiresAt` = the link's expiry) in the detached part, before the mail.
  - `user-create-hooks.ts`: for `/magic-link/verify`, reads the hint by `ctx.query.token` and passes it to `admitSignup`. `SignupAdmissionInput` gains `magicLinkInvitationId: string | null`, and `invitationHint` returns it for that path. The gate's `chooseInvitation` re-checks it against the pending candidates for the verified email; a stale hint falls back to the oldest. Nothing in the verify URL, the request body or `metadata` is read as a hint.
- `src/shared/lib/auth/magic-link-request.ts` (new): `export function magicLinkSignupName(email: string): string` (local part, trimmed, cut to 100 characters). `index.ts` `hooks.before`: on `ctx.path === "/sign-in/magic-link"`, after `assertNotImpersonating`, return `{ context: { body: { ...body, name: magicLinkSignupName(body.email) } } }`.
- `src/shared/lib/auth/magic-link-verify-error.ts` (new): `export function magicLinkVerifyErrorLocation(input: { returned: unknown; errorCallbackURL: string | undefined; appUrl: string }): string | null` (a coded `APIError` -> the error callback, or `${appUrl}/sign-in?method=magic-link`, with `error=<code>` set; anything else -> `null`). `index.ts` `hooks.after`: on `/magic-link/verify`, a non-null location is returned as a redirect.
- `src/shared/lib/auth/signup-handlers.ts`: `SignupMethod` gains `{ kind: "magic-link" }`. `src/shared/lib/auth/user-create-hooks.ts`: `signupMethodOf` maps `/magic-link/verify` to it.
- `src/shared/lib/auth/impersonation-block.ts`: `/sign-in/magic-link` and `/magic-link/verify` join `IMPERSONATION_BLOCKED_PATHS`; `impersonationRefusal("/magic-link/verify")` -> `{ redirect: "${appUrl}/sign-in?method=magic-link&error=IMPERSONATION_BLOCKED" }`.
- `src/shared/lib/auth/auth-startup-checks.ts`: a warning when `settings.magicLink` is set and mail is `console` in `production` or `staging`.
- `src/features/auth/extension-points.json`: `authPaths` entries `/sign-in/magic-link` ("better-auth requests a sign-in link; GatoJS mails it only to an address that can sign in, and answers the same for every address") and `/magic-link/verify` ("better-auth signs in with a link and may create the user; the sign-up gate decides"); then `npm run gato -- generate` (regenerates `EXTENSION_POINTS.md` and `src/extension-points.generated.ts`).
- `docs/adrs/107-magic-link-is-a-core-sign-in-method-set-in-gato-config-and-passwords-can-be-turned-off.md` from `docs/adrs/TEMPLATE.md` (D1 to D9, rejected alternatives: a module, docs only, a direct verify link, sign-in only), plus its row in `docs/adrs/README.md`. If 107 is taken when T2 merges, take the next free number and update every reference in this plan's later tasks.

### Behaviors

Config `{ auth: { magicLink: true } }` unless stated. "Request" = `POST /api/auth/sign-in/magic-link` through `auth.handler` with body `{ email, callbackURL: "/settings" }` and cookie `NEXT_LOCALE=en`. "Verify" = `GET /api/auth/magic-link/verify?token=<t>&callbackURL=%2Fen%2Fsettings&newUserCallbackURL=%2Fen%2Fdashboard&errorCallbackURL=%2Fen%2Fsign-in%3Fmethod%3Dmagic-link` (what the T3 landing page builds).

Unit:

1. `isMagicLinkEligible` table (now 2026-12-20T10:00:00Z): user `{ banned: null, banExpires: null }` -> `true`; `{ banned: true, banExpires: null }` -> `false`; `{ banned: true, banExpires: 2026-12-19 }` -> `true`; `{ banned: true, banExpires: 2026-12-21 }` -> `false`; no user, no invitation, public off -> `false`; no user, invitation -> `true`; no user, public on -> `true`; no user, invitation, `requiredSignupField: true` -> `false`; existing user, `requiredSignupField: true` -> `true`.
2. `magicLinkCooldownIdentifier("Known@Example.com")` -> `throttle:magic-link:` followed by the SHA-256 hex of `known@example.com` (the literal, computed once with `printf known@example.com | shasum -a 256` and typed into the test).
3. `localizedPath("pl", "/settings")` -> `/settings`; `("en", "/settings")` -> `/en/settings`; `("en", "/en/settings")` -> `/en/settings`; `("en", "/en")` -> `/en`; `("en", "/english")` -> `/en/english`.
4. `magicLinkLandingUrl({ appUrl: "http://localhost:3000", locale: "en", token: "abc", next: "/settings" })` -> `http://localhost:3000/en/magic-link?token=abc&next=%2Fsettings`; with `locale: "pl"` -> `http://localhost:3000/magic-link?token=abc&next=%2Fsettings`.
5. `magicLinkSignupName("jan.kowalski@example.com")` -> `jan.kowalski`; a 120-character local part -> its first 100 characters.
6. `magicLinkVerifyErrorLocation({ returned: new APIError("FORBIDDEN", { code: "BANNED_USER", message: "x" }), errorCallbackURL: "/en/sign-in?method=magic-link", appUrl: "http://localhost:3000" })` -> `http://localhost:3000/en/sign-in?method=magic-link&error=BANNED_USER`; with `errorCallbackURL: undefined` -> `http://localhost:3000/sign-in?method=magic-link&error=BANNED_USER`; `returned: { status: true }` -> `null`; an `APIError` without a code -> `null`.
7. `impersonationRefusal("/magic-link/verify")` (APP_URL `http://localhost:3000`) -> `{ redirect: "http://localhost:3000/sign-in?method=magic-link&error=IMPERSONATION_BLOCKED" }`; `impersonationRefusal("/sign-in/magic-link")` -> the JSON body `{ code: "IMPERSONATION_BLOCKED", message: "This action is not available while you act as another user" }`.
8. Mail: `magicLinkEmail` rendered in `en` with `{ signInUrl: "https://app.example.com/en/magic-link?token=abc&next=%2F", expiresInMinutes: 15 }` -> subject `Your sign-in link`, body contains `Click the button below to sign in.`, a button `Sign in` linking to that URL, and `The link works once, for 15 minutes.`; in `pl` -> subject `Twój link do logowania`, `Link działa jeden raz, przez 15 minut.`; `magicLinkEmail.sensitive` -> `true`.
9. `authStartupFindings` with `magicLink: { expiresInMinutes: 15 }`, mail `console`, `production` -> warnings contain `auth.magicLink is on but MAIL_PROVIDER is console: sign-in links would never arrive`, errors `[]`; the same in `staging` -> the same warning; in `development` -> no finding.
10. `signupMethodOf("/magic-link/verify")` (through the sign-up handler call in `userCreateAfter`) -> `{ kind: "magic-link" }`; `"/sign-up/email"` -> `{ kind: "password" }` (unchanged).
10a. `invitationIdFromNext("/accept-invitation/55555555-5555-4555-8555-555555555555")` -> `55555555-5555-4555-8555-555555555555`; the same with the id upper-cased -> the lower-cased id; `"/accept-invitation/55555555-5555-4555-8555-555555555555/x"` -> `null`; `"/accept-invitation/not-an-id"` -> `null`; `"/settings"` -> `null`.

Integration (`src/shared/lib/auth/__tests__/magic-link.integration.test.ts`, real Postgres):

11. Request for `known@example.com` -> 200 `{ status: true }`; one captured mail to `known@example.com` with template id `auth.magic-link`, subject `Your sign-in link`, and a button URL matching `^http://localhost:3000/en/magic-link\?token=[A-Za-z]{32}&next=%2Fsettings$`.
12. The verification table holds a row whose identifier starts with `magic-link:` and no row whose identifier or value contains the token from behaviour 11; its `expiresAt` minus `createdAt` is 900000 ms (±1000).
13. Verify with that token -> 302 `Location: http://localhost:3000/en/settings`, a `Set-Cookie` with the session token, a new session row for `known@example.com`.
14. The same verify a second time -> 302 `Location: http://localhost:3000/en/sign-in?method=magic-link&error=INVALID_TOKEN`.
15. Invite-only, unknown `stranger@example.com` -> 200 `{ status: true }`, no mail, no user row.
16. Invite-only, `invited@example.com` (`INV_A`) -> one mail; verify -> 302 `Location: http://localhost:3000/en/dashboard`; the new user has `name: "invited"`, `emailVerified: true`, one member row in `ORG_A` with role `member`; `INV_A` has status `accepted`; `ORG_B`'s members and `INV_B` are unchanged; a test sign-up handler receives `method: { kind: "magic-link" }`.
17. Invite-only, `late@example.com` (`INV_OLD` expired) -> no mail.
18. `AUTH_PUBLIC_SIGNUP=true`, `MULTI_ORG=true`, `founder@example.com` -> one mail; verify -> 302 `Location: http://localhost:3000/en/dashboard`; the user's `name` is `founder`; the user owns one new organization named `founder — organizacja` (the default-locale `pl` text of `organizations.default-organization-name`).
19. A required sign-up field declared (the signup fixture module in the mocked server registry): `invited@example.com` -> no mail; `known@example.com` -> one mail. A token row inserted directly for `invited@example.com` (identifier `magic-link:` + the base64url SHA-256 of the literal token `fixture-token-required-field`, typed as a literal) -> verify -> 302 `Location: http://localhost:3000/en/sign-in?method=magic-link&error=SIGNUP_DISABLED`, no user row.
20. `banned@example.com` -> no mail. A token row inserted for it -> verify -> 302 `Location: http://localhost:3000/en/sign-in?method=magic-link&error=BANNED_USER`, no session row. `lifted@example.com` -> one mail.
21. An expired token row (inserted with `expiresAt` 2026-12-20T09:00:00Z) -> verify -> 302 `Location: http://localhost:3000/en/sign-in?method=magic-link&error=INVALID_TOKEN` (the recorded value; if the recording differs, the recorded literal replaces this one and the T3 map follows).
22. Cooldown: two concurrent requests for `known@example.com` -> both 200 `{ status: true }`, exactly one mail. A third request right after -> 200, still one mail. The cooldown row's `expiresAt` set to 2000-01-01 by the test -> a fourth request -> a second mail.
23. Timing: with a mail transport whose `send` never resolves, the request still resolves to 200 `{ status: true }` (the test has a 5 s timeout). With a transport that rejects -> 200 `{ status: true }` and `logger.error` called with `"[AUTH] Sign-in link not delivered"` and `{ to: "kn***@example.com" }`.
24. Same answer for every address: `test.prop` with `fc.emailAddress()` (20 runs) -> every response is status 200 with body exactly `{ status: true }`.
25. Impersonation: while an admin impersonates `known@example.com`, request -> 403 with code `IMPERSONATION_BLOCKED`; verify with a valid token for `known@example.com` -> 302 `Location: http://localhost:3000/sign-in?method=magic-link&error=IMPERSONATION_BLOCKED`, the impersonation session row still exists and the token row is not consumed.
26. `unverified@example.com` (credential account) -> one mail; verify -> 302 to `/en/settings`; the user has `emailVerified: true` and no `credential` account row (D4, accepted wipe).
27. `root@example.com` (superadmin) -> one mail; verify -> a session row for that user (D5: allowed by default).
28. Client-supplied `name: "<script>"` and `metadata: { a: 1 }` in the request body for `founder@example.com` with public sign-up on -> the created user's name is `founder`.
29. Config `{}` (magic link off) -> `POST /api/auth/sign-in/magic-link` -> 404; `GET /api/auth/magic-link/verify?token=x` -> 404.
30. Dev console: a request entry recorded for `GET /api/auth/magic-link/verify?token=abc&callbackURL=%2F` has path `/api/auth/magic-link/verify` and the string `abc` appears nowhere in the stored entry (`src/features/devtools/services/telemetry.ts`).
31. Two invitations, link from invitation B: invite-only, request for `twice@example.com` with `callbackURL: "/accept-invitation/55555555-5555-4555-8555-555555555555"` -> one mail; verify -> 302 `Location: http://localhost:3000/en/dashboard`; the new user has one member row, in `ORG_B`; `INV_TWICE_B` has status `accepted`; `INV_TWICE_A` still has status `pending`; the user has no member row in `ORG_A`.
32. Two invitations, no hint: the same with `callbackURL: "/settings"` -> verify -> the new user is a member of `ORG_A` only; `INV_TWICE_A` `accepted`, `INV_TWICE_B` `pending` (the gate's oldest-first rule, unchanged).
33. Hint for another address: request for `twice@example.com` with `callbackURL: "/accept-invitation/33333333-3333-4333-8333-333333333333"` (`INV_B`, for `other@example.com`) -> no verification row whose identifier starts with `magic-link-invitation:`; verify -> member of `ORG_A` only; `INV_B` still `pending`.
34. The verify URL cannot set the hint: a link requested with `callbackURL: "/settings"` for `twice@example.com`, verified with `&invitationId=55555555-5555-4555-8555-555555555555&callbackURL=%2Fen%2Faccept-invitation%2F55555555-5555-4555-8555-555555555555` added -> member of `ORG_A` only, `INV_TWICE_B` `pending`.
35. Stale hint: link from invitation B's page, then `INV_TWICE_B` set to `canceled` by the test before verify -> verify -> member of `ORG_A` only.
36. Landing read: after behaviour 11, `magicLinkEmailForToken(<token>, now)` -> `known@example.com`, and the `magic-link:` row still exists; verify with the token afterwards still -> 302 `Location: http://localhost:3000/en/settings`; after that verify, `magicLinkEmailForToken(<token>, now)` -> `null`; `magicLinkEmailForToken("unknown-token", now)` -> `null`; for an expired row (inserted with `expiresAt` 2026-12-20T09:00:00Z) -> `null`.

### Mutations to kill

- `isMagicLinkEligible` returns `true` for a banned user, or ignores `banExpires` -> behaviours 1, 20.
- The `requiredSignupField` branch removed, or applied to existing users -> behaviours 1, 19.
- The invitation query loses `status: "pending"` or `expiresAt: { gt: now }` -> behaviour 17.
- Delivery awaited instead of detached -> behaviour 23.
- `sendMagicLink` rethrows a delivery error -> behaviour 23.
- Cooldown skipped, or reserve without the purge -> behaviour 22.
- `storeToken: "hashed"` removed -> behaviour 12.
- `expiresIn` not multiplied by 60 -> behaviour 12.
- The name override removed -> behaviours 16, 18, 28 (`INVALID_NAME`).
- `/magic-link/verify` dropped from `IMPERSONATION_BLOCKED_PATHS`, or the refusal not redirected -> behaviours 7, 25.
- The verify `hooks.after` removed -> behaviour 20.
- `signupMethodOf` mapping removed -> behaviour 10.
- `localizedPath` double-prefixes or skips the prefix -> behaviour 3.
- The invitation hint not stored, not read at verify, or not passed to the gate -> behaviour 31.
- The hint stored without the email or pending check -> behaviours 33, 35.
- The hint read from the verify query instead of the server-side row -> behaviour 34.
- `invitationIdFromNext` accepts a prefix match or a non-uuid -> behaviour 10a.
- `magicLinkEmailForToken` consumes or deletes the row, or ignores `expiresAt` -> behaviour 36.

Gates: `npm run verify`; `npm run test:integration`; the `gato-code-review` skill; the `gato-security-review` skill (auth path).

How to verify yourself: with `docker compose up -d`, set `auth: { magicLink: true }` in your local `src/gato.config.ts`, run `npm run dev`, then `curl -s -X POST localhost:3000/api/auth/sign-in/magic-link -H 'content-type: application/json' -H 'origin: http://localhost:3000' -d '{"email":"<your admin>"}'`; open mailpit (`http://localhost:8025`) and check the link goes to `/magic-link?token=...`. Repeat with an unknown address: same answer, no mail. Revert the config.

Done when: every behaviour above is green on real Postgres, the recorded values are in the PR description, ADR 107 is written, and `EXTENSION_POINTS.md` lists both paths.

## T3. Sign-in card, landing page, error map

**Branch:** `feat/magic-link-t3-ui` · Depends on: T1 (the error-map behaviours use the values recorded in T2's first commit) · Status: todo · Model: sonnet · Estimate: 1.5 days

Why: users need the button, a neutral "check your inbox" state that reveals nothing (D6.1), and a landing page that link scanners cannot burn (D6.5) and that names the account before the session exists, so a link sent by an attacker cannot sign the victim into the attacker's account (D6.7, login CSRF). Errors must show magic-link texts, not social ones (Changes against the spec, 3). Spec: D6, D8.

Versions: none (integration branch).

Seams:

- `src/shared/lib/auth/client.ts`: `magicLinkClient()` from `better-auth/client/plugins` joins `plugins` (always: a disabled server answers 404, and the button is hidden).
- `src/features/auth/components/sign-in-form.tsx`: `SignInFormProps` gains `magicLink?: { expiresInMinutes: number }`. With it, under the password button, a divider (`auth.magic-link-divider`) and an outline button (`auth.magic-link-submit`) rendered by a new `src/features/auth/components/magic-link-request.tsx` (`export function MagicLinkRequest(props: { email: string; next?: string; expiresInMinutes: number; onValidate: () => Promise<boolean>; primary?: boolean; onSentChange?: (sent: boolean) => void })`; `onSentChange` lets the form hide itself after a link is sent), which owns the "check your inbox" state.
- `src/app/[locale]/(auth)/sign-in/page.tsx`: reads `resolveAuthSettings(gatoConfig).magicLink` (`resolveAuthSettings` from `@/shared/lib/modules/gato-config-auth`, `gatoConfig` from `@/gato.config`) and passes it; `searchParams` gains `method`.
- `src/features/auth/lib/magic-link-error.ts` (new): `export function magicLinkErrorMessage(error: unknown): { key: string } | null`.
- `src/features/auth/lib/sign-in-page-notice.ts`: `signInPageMessages` reads `method`; `"magic-link"` -> `magicLinkErrorMessage(error)`; otherwise unchanged.
- `src/features/auth/lib/magic-link-verify-url.ts` (new, client-safe): `export function magicLinkVerifyUrl(input: { token: string; next: unknown; locale: Locale; homePath: string }): string` using `localizedPath` and `safeNextPath`.
- `src/app/[locale]/(auth)/magic-link/page.tsx` (new): server component; `export const metadata = { referrer: "no-referrer" }`; reads `token` and `next`; calls `magicLinkEmailForToken(token, new Date())` (T2) on the server. Without a token, or when it returns `null`, renders `auth.error-magic-link-invalid` and a link `auth.forgot-password-back` to `/sign-in`. With an email renders `auth.magic-link-continue-title`, `auth.magic-link-continue-description` with `{email}`, `src/features/auth/components/magic-link-continue.tsx` (client: a `<button>` labelled `auth.magic-link-continue` with `{email}` whose click calls `window.location.assign(magicLinkVerifyUrl(...))`; no `<a href>` to the verify URL in the HTML) and a plain link `auth.magic-link-not-me` to the localized `/sign-in` (no request touches the token).
- `src/features/auth/extension-points.json`: the `auth.sign-in-form` description adds "A replacement requests a link with authClient.signIn.magicLink({ email, callbackURL }) only."

### Behaviors

Component tests on jsdom, `en` messages.

1. `SignInForm` without `magicLink` -> no `Email me a sign-in link` button (the card is as today).
2. `SignInForm` with `magicLink: { expiresInMinutes: 15 }` -> the password form, then the text `or`, then the button `Email me a sign-in link`.
3. Click `Email me a sign-in link` with an empty email -> `Enter a valid email address` under the email field, `authClient.signIn.magicLink` not called; an empty password field shows no password error.
4. Email `jan@example.com`, `next` `/settings` -> `authClient.signIn.magicLink` called once with exactly `{ email: "jan@example.com", callbackURL: "/settings" }`. `next` `//evil.com` -> `{ email: "jan@example.com", callbackURL: "/dashboard" }`.
5. The call resolves `{ data: { status: true } }` -> the card shows `Check your inbox`, `If jan@example.com can sign in here, a link is on its way. It works for 15 minutes.`, a disabled `Send again in 60 s`, and `Use a different email`. After 60 s (fake timers) -> an enabled `Send again`; clicking it calls `authClient.signIn.magicLink` a second time with the same arguments and restarts at `Send again in 60 s`. `Use a different email` -> the form again with `jan@example.com` in the field.
6. The call resolves `{ error: { status: 429 } }` -> toast `Too many attempts. Wait a minute and try again.`, the form stays. The call throws -> toast `Connection error. Please try again.`
7. `magicLinkErrorMessage("INVALID_TOKEN")` -> `{ key: "auth.error-magic-link-invalid" }`; `"SIGNUP_DISABLED"` -> `{ key: "core.auth-errors.signup-disabled" }`; `"INVITATION_INVALID"` -> `{ key: "core.auth-errors.invitation-invalid" }`; `"SIGNUP_HANDLER_FAILED"` -> `{ key: "core.auth-errors.signup-handler-failed" }`; `"IMPERSONATION_BLOCKED"` -> `{ key: "auth.error-magic-link-impersonating" }`; `"BANNED_USER"`, `"INVALID_NAME"`, `"anything"` -> `{ key: "auth.error-magic-link-generic" }`; `["INVALID_TOKEN"]` -> `{ key: "auth.error-magic-link-invalid" }`; `undefined` -> `null`. (Every literal value comes from T2's recording; a recorded value that is not in this list is added with its key.)
8. `signInPageMessages({ method: "magic-link", error: "INVALID_TOKEN" })` -> `{ error: { key: "auth.error-magic-link-invalid" } }`; `signInPageMessages({ error: "INVALID_TOKEN" })` -> `{ error: { key: "auth.error-social-generic" } }` (unchanged social path); `signInPageMessages({ method: "magic-link" })` -> `{}`.
9. `/en/sign-in?method=magic-link&error=INVALID_TOKEN` -> toast `This sign-in link has expired or was already used. Request a new one.`
10. `magicLinkVerifyUrl({ token: "abc", next: "/settings", locale: "en", homePath: "/dashboard" })` -> `/api/auth/magic-link/verify?token=abc&callbackURL=%2Fen%2Fsettings&newUserCallbackURL=%2Fen%2Fdashboard&errorCallbackURL=%2Fen%2Fsign-in%3Fmethod%3Dmagic-link`; with `locale: "pl"` -> `/api/auth/magic-link/verify?token=abc&callbackURL=%2Fsettings&newUserCallbackURL=%2Fdashboard&errorCallbackURL=%2Fsign-in%3Fmethod%3Dmagic-link`; `next: "//evil.com"` -> `callbackURL=%2Fen%2Fdashboard`; `next: undefined` -> `callbackURL=%2Fen%2Fdashboard`.
11. Landing page `/en/magic-link?token=abc&next=%2Fsettings` with `magicLinkEmailForToken` answering `jan@example.com` for `abc` (the only I/O mocked here; the read itself is T2's behaviour 36) -> heading `Finish signing in`, text `This link signs you in as jan@example.com. If this is not your account, do not continue.`, button `Continue as jan@example.com`, link `This is not me` with `href` `/en/sign-in`; the rendered HTML does not contain `/magic-link/verify`; clicking `Continue as jan@example.com` calls `window.location.assign` with the behaviour 10 URL; clicking `This is not me` calls neither `window.location.assign` nor `fetch`.
12. Landing page without `token` -> `This sign-in link has expired or was already used. Request a new one.` and a link `Back to sign in` to `/en/sign-in`; no `Continue as` button. The same when `magicLinkEmailForToken` answers `null` (unknown, used or expired token), and the page then shows no email.
13. The landing page's `metadata.referrer` -> `"no-referrer"`.
14. `typeof authClient.signIn.magicLink` -> `"function"`.

### Mutations to kill

- `callbackURL` sent without `safeNextPath` -> behaviour 4.
- `newUserCallbackURL` or `errorCallbackURL` built without the locale or the `method` marker -> behaviour 10.
- `signInPageMessages` ignores `method` -> behaviour 8.
- The resend timer removed or set to 0 -> behaviour 5.
- The landing page renders the verify URL as a link -> behaviour 11.
- The landing page without the email (button `Continue` or a description without `{email}`) -> behaviour 11.
- A `Continue` button rendered when the token reads as `null` -> behaviour 12.
- `This is not me` wired to the verify URL or to any request -> behaviour 11.
- A map entry swapped (for example `IMPERSONATION_BLOCKED` to the social key) -> behaviour 7.

Gates: `npm run verify`; the `gato-code-review` skill; the `gato-ui-screenshots` skill (sign-in card with the link button, "check your inbox", landing page; light and dark, desktop and mobile, `/en`).

How to verify yourself: with T2 merged into your branch and `auth: { magicLink: true }` locally, run `npm run dev`, open `/en/sign-in`, request a link for your admin, open it from mailpit: the landing page shows "Continue as <your admin email>" and "This is not me"; click "Continue as ..." and you land on the dashboard; open the same link again: the landing page shows the invalid-link text ("This sign-in link has expired or was already used. Request a new one.") and no continue button (behaviour 12, T4 behaviour 2).

Done when: the card, the inbox state and the landing page render in `pl` and `en`, screenshots are on the PR, and the error map matches T2's recording.

## T4. End to end on the overlay build

**Branch:** `test/magic-link-t4-e2e` · Depends on: T2, T3 · Status: todo · Model: sonnet · Estimate: 0.5 day

Why: unit and integration tests stub the browser; the production build must show that the mail, the landing page, the verify redirect, the cookie and the CSP work together with mailpit (D9, owner decision: off by default, the e2e build turns it on through a fixture config).

Versions: none (integration branch).

Seams:

- `scripts/gato/e2e/overlay/src/gato.config.ts`: `auth: { socialProviders: [...unchanged], magicLink: true }`.
- `e2e/gato/magic-link.spec.ts` (new), added to the `core-auth` project's overlay `testMatch` in `playwright.config.ts` (`...(gatoOverlay ? ["**/gato/social-sign-in.spec.ts", "**/gato/magic-link.spec.ts"] : [])`).
- `e2e/core-auth.spec.ts`: one case for the plain build (config `{}`).
- Helpers from `e2e/helpers.ts` (`getLastMail`, `extractLink`, `clearMailbox`, `t`); texts read through `t(key)`, never typed.

### Behaviors

Overlay build (`npm run test:e2e:gato`), project `core-auth` (`AUTH_PUBLIC_SIGNUP=false`, the fixture module declares required sign-up fields):

1. A user created by the admin invite (as in `core-auth.spec.ts`) requests a link on `/sign-in` (the default locale, so the page and `t(key)` agree) -> the card shows `t("auth.magic-link-sent", { email, minutes: 15 })`; `getLastMail(email)` has the subject `t("auth.emails.magic-link.subject")`; its link opens a page with the heading `t("auth.magic-link-continue-title")` and the button `t("auth.magic-link-continue", { email })`; that button -> the URL ends with the home path and the user menu shows the user's email.
2. Opening the same link again -> the page shows `t("auth.error-magic-link-invalid")` and no continue button (the landing read finds no row); the verify URL opened directly with that token -> the URL contains `/sign-in?method=magic-link&error=INVALID_TOKEN` and the toast `t("auth.error-magic-link-invalid")` is visible.
3. An unknown address `nobody-<random>@example.com` -> the same inbox text as behaviour 1 (with that address); mailpit has no message to it after 3 s.
4. No console message containing `Content Security Policy` during behaviours 1 and 2.

Plain build (`npm run test:e2e`, config `{}`):

5. `/sign-in` has no button named `t("auth.magic-link-submit")`.

The overlay's `social-sign-in.spec.ts` and `signup-fields.spec.ts` still pass with the link button on the card.

### Mutations to kill

None beyond T2 and T3 (end-to-end tests are not mutated).

Gates: `npm run verify`; `npm run test:e2e` and `npm run test:e2e:gato` (both need `docker compose up -d`); the `gato-code-review` skill.

How to verify yourself: `docker compose up -d && npm run test:e2e:gato -- --project=core-auth --grep "magic link"`; watch mailpit at `http://localhost:8025`.

Done when: both e2e commands are green locally and in CI.

## T5. Passwords-off mode

**Branch:** `feat/magic-link-t5-passwords-off` · Depends on: T2, T3 · Status: todo · Model: opus · Estimate: 1.5 days

Why: the owner's main case is an internal app where passwords only get in the way (spec Goal 5, D3; owner decision: in scope this week as the last task, first to cut). GatoJS keeps better-auth's password support on internally (the invite command, `admin:create` and `/reset-password` need it) and closes the HTTP and UI surface itself.

Versions: none (integration branch).

Seams:

- `src/shared/lib/modules/gato-config-auth.ts`: `GatoAuth.password` gains `enabled?: boolean`; `AuthSettings` gains `passwordEnabled: boolean`; `passwordSwitchProblems` now accepts `false` when magic link is on and reports `auth.password.enabled: false needs auth.magicLink` otherwise (replaces T1's refusal; Changes against the spec, 10).
- `src/shared/lib/auth/password-switch.ts` (new): `export const PASSWORD_PATHS: readonly string[] = ["/sign-in/email", "/sign-up/email", "/request-password-reset", "/reset-password", "/change-password", "/set-password", "/send-verification-email", "/verify-password"]`; `export function assertPasswordPathAllowed(input: { path: string; request: Request | undefined; passwordEnabled: boolean }): void` (throws `APIError("FORBIDDEN", { code: "PASSWORD_SIGN_IN_DISABLED", message: "Password sign-in is turned off" })` for a listed path when `request` is set and passwords are off). Called first in `hooks.before` of `src/shared/lib/auth/index.ts`. `/reset-password/:token` (the GET that redirects) is matched by prefix.
- `src/shared/lib/auth/error-messages.ts`: `PASSWORD_SIGN_IN_DISABLED: "auth.error-password-sign-in-disabled"`.
- Pages `src/app/[locale]/(auth)/forgot-password/page.tsx`, `reset-password/page.tsx`, `set-password/page.tsx`, `sign-up/page.tsx`: `redirect` to `/sign-in` when passwords are off (sign-up keeps no `invitationId`).
- `src/features/auth/components/sign-in-form.tsx`: `SignInFormProps` gains `passwordEnabled?: boolean` (default `true`) and `email?: string` (prefill from `?email=`). Passwords off: no password field, no "Forgot password?", no "No account yet?" link, description `auth.sign-in-description-magic-link`, `MagicLinkRequest` as the primary button. The sign-in page passes both.
- `src/app/[locale]/(app)/account/page.tsx`: `ChangePasswordForm` rendered only when passwords are on.
- `src/features/auth/components/sign-in-methods-section.tsx` and `sign-in-methods-list.tsx`: when magic link is on, a row `auth.magic-link-method` with `auth.magic-link-method-hint` and no disconnect button; the section renders when magic link is on even without social providers.
- `src/app/[locale]/accept-invitation/[id]/page.tsx`: passwords off -> the "Sign up" link goes to `/sign-in?next=/accept-invitation/<id>`.
- `src/shared/lib/mail/emails/welcome-sign-in.tsx` (new): `export const welcomeSignInEmail = defineEmail({ id: "users.welcome-sign-in", props: z.object({ name: z.string().optional(), signInUrl: z.string().url() }), ... })` (not sensitive: the link holds no secret), exported from the emails index; texts under `emails.welcome-sign-in` in `src/features/users/i18n/{pl,en}.json`.
- `src/features/users/services/commands/invite-user-command.ts`: passwords off -> `sendWelcomeEmailBestEffort` sends `welcomeSignInEmail` with `signInUrl = ${APP_URL}${localizedPath(locale, "/sign-in")}?email=<encoded>` and creates no reset token (`createWelcomeSetPasswordUrl` not called).
- `scripts/lib/admin-create.ts` and `scripts/admin-create.ts`: passwords off -> no `NO_TERMINAL_PASSWORD_MESSAGE` refusal, a generated password that is never printed, and the line `Sign in at <APP_URL>/sign-in?email=<encoded>`.
- `src/shared/lib/auth/auth-startup-checks.ts`: passwords off with mail `console` -> error in `production`, warning in `staging`.
- `src/features/auth/i18n`, `src/features/users/i18n`: the T5 keys of the Messages table.

### Behaviors

Config `{ auth: { magicLink: true, password: { enabled: false } } }` unless stated.

1. Integration: HTTP `POST /api/auth/sign-in/email` with `{ email: "known@example.com", password: "Password-123" }` -> 403 `{ code: "PASSWORD_SIGN_IN_DISABLED", message: "Password sign-in is turned off" }`. The same status and code for `POST /api/auth/sign-up/email`, `/request-password-reset`, `/reset-password`, `/change-password` (signed in), `/send-verification-email`, and `GET /api/auth/reset-password/abc`.
2. Integration: `assertPasswordPathAllowed({ path: "/sign-up/email", request: undefined, passwordEnabled: false })` does not throw, and `inviteUserCommand({ name: "Ola", email: "ola@example.com", role: "member" })` as an admin of `ORG_A` -> a user `ola@example.com` and a member row in `ORG_A`; one captured mail with template id `users.welcome-sign-in` whose button links to `http://localhost:3000/en/sign-in?email=ola%40example.com` (request locale `en`); no `reset-password:` verification row. In service mode the command still needs the confirmation `{ serviceModeConfirmed: true, organizationId: ORG_A }` (unchanged `runCommand` contract).
3. Integration: passwords on (config `{ auth: { magicLink: true } }`) -> `POST /api/auth/sign-in/email` with a wrong password -> 401 with code `INVALID_EMAIL_OR_PASSWORD` (unchanged); the invite sends `users.welcome` with a set-password link (unchanged).
4. `authStartupFindings` with passwords off, mail `console`: `production` -> errors `["auth.password.enabled is false but MAIL_PROVIDER is console: nobody could sign in"]`; `staging` -> that text as a warning.
5. Pages: `/en/forgot-password` -> redirect to `/en/sign-in`; `/en/reset-password?token=x` -> `/en/sign-in`; `/en/set-password` -> `/en/sign-in`; `/en/sign-up?invitationId=11111111-1111-4111-8111-111111111111` -> `/en/sign-in`.
6. Sign-in card: no `Password` field, no `Forgot your password?`, no `No account yet?`; the description `Enter your email and we will send you a sign-in link.`; the primary button `Email me a sign-in link`; `?email=jan@example.com` -> the email field holds `jan@example.com`.
7. Account page: no `Change password` card; `Sign-in methods` lists `Email link` with `Always available: you sign in with a link sent to your email address.` and no `Disconnect` button on it.
8. Accept-invitation page for `INV_A` -> the sign-up link's `href` is `/en/sign-in?next=%2Faccept-invitation%2F11111111-1111-4111-8111-111111111111`.
9. `admin:create --email boss@example.com` without `--password`, non-interactive -> exit 0, output contains `Sign in at http://localhost:3000/sign-in?email=boss%40example.com` and no `Generated password`.
10. `useAuthErrorMessage` on `{ code: "PASSWORD_SIGN_IN_DISABLED" }` -> `Password sign-in is turned off. Use a sign-in link.`
11. Mail `welcomeSignInEmail` in `pl` with `{ name: "Ola", signInUrl: "https://app.example.com/sign-in?email=ola%40example.com" }` and project name `Acme` -> subject `Witaj w Acme`, `Cześć Ola,`, a `Zaloguj się` button to that URL.
12. `authProblems({ auth: { password: { enabled: false } } })` -> `["auth.password.enabled: false needs auth.magicLink"]`; `{ password: { enabled: false }, magicLink: false }` -> the same one line; `{ password: { enabled: false }, magicLink: true }` -> `[]`; `{ password: { enabled: true } }` -> `[]`; the T1 text `auth.password.enabled: false is not supported in this version` appears for none of them.
13. `resolveAuthSettings({})` -> `passwordEnabled: true`; `{ auth: { password: { enabled: false }, magicLink: true } }` -> `passwordEnabled: false`; `{ auth: { magicLink: true } }` -> `passwordEnabled: true`.

14. Passwords-off card, Enter pressed in the email field with `jan@example.com` -> `authClient.signIn.magicLink` called exactly once with `{ email: "jan@example.com", callbackURL: "/dashboard" }` and `authClient.signIn.email` never called; Enter with an empty email -> `Enter a valid email address`, no call. The `or` divider is not shown.

Polish from the T3 screenshots (any config with magic link on):

15. Landing page without a usable token -> heading `This link no longer works` (`auth.magic-link-invalid-title`, pl `Ten link już nie działa`) above the unchanged text `This sign-in link has expired or was already used. Request a new one.`
16. `auth.emails.magic-link.footer` and `auth.magic-link-sent` in `en` use ICU `plural`: `minutes: 1` -> `for 1 minute.`, `minutes: 15` -> `for 15 minutes.`; the `pl` texts are unchanged.
17. Checked in screenshots, not in jsdom: `Continue as {email}` wraps inside the card on a 375 px screen with a 60-character address, and `Check your inbox` has the same type style as the card title `Sign in`.

18. Account page and methods section, gaps found by the T5 test-writer. Passwords off: the page description is `Manage your details.` (`account.description-passwords-off`, pl `Zarządzaj swoimi danymi.`; passwords on keeps `account.description`), and `Sign-in methods` has no `Password` row. A user with a password account and Google, passwords off -> rows `Google` (with `Disconnect`, because better-auth still sees two accounts) and `Email link`. A user with only Google and magic link on -> no `Disconnect` and no `You cannot disconnect your only sign-in method.` (the email link always works); magic link off -> that text shows as today.

Gaps found while implementing (server actions call better-auth without a request, so the path switch does not see them):

19. `POST /api/auth/verify-password` as a signed-in user -> 403 `PASSWORD_SIGN_IN_DISABLED` (`/verify-password` joins `PASSWORD_PATHS`: it answers whether a password guess is right). With passwords on it is unchanged.
20. `changePasswordCommand("Password-123", "New-password-123")` as a signed-in user with passwords off -> `{ success: false }` with code `auth.password-sign-in-disabled` (text of `auth.error-password-sign-in-disabled`, in pl and en), the stored password hash and the other sessions unchanged. Without a session it still answers `core.session-expired`.
21. `sendPasswordResetCommand({ userId })` as an admin with passwords off -> `{ success: false }` with code `auth.password-sign-in-disabled`, no mail, no `reset-password:` verification row, no `users.password-reset-sent` event; a caller without the `admin` role still gets `core.denied`. The users table's action menu has no `Send password reset` item with passwords off; the other items stay. Passwords on: both unchanged.

From the T5 code review:

22. Invite dialog on `/users`, passwords off (`InviteUserDialog` gains `passwordEnabled?: boolean`, default `true`, passed by the users page through `UsersManager`): the description, the note, the success toast and the mail-failed toast use the `-passwords-off` keys of the Messages table, so no text mentions setting or resetting a password. Passwords on: unchanged.
23. `authStartupFindings` gains the input `requiredSignupField: boolean` (filled at startup with `hasRequiredSignupField(signupFieldDefinitions)`). Passwords off and `true` -> warning `auth.password.enabled is false but a module declares a required sign-up field: new users cannot register themselves and organization invitations do not work for people without an account, only a global admin can add them` in `production` and `staging`, never an error; passwords on, or `false` -> no such warning.
24. `Sign-in methods` with no configured social provider -> the description is `Ways you can sign in to your account.` (`auth.sign-in-methods-description-no-providers`) in both password modes; with a configured provider the description is unchanged.

### Mutations to kill

- `request` check removed (server calls refused) -> behaviour 2.
- A path dropped from `PASSWORD_PATHS` -> behaviour 1.
- The switch applied when passwords are on -> behaviour 3.
- The invite sends the set-password mail when passwords are off -> behaviour 2.
- Startup error downgraded to a warning in `production` -> behaviour 4.
- The `needs auth.magicLink` rule removed, or `magicLink: false` counted as on -> behaviour 12.
- The passwords-off check removed from `changePasswordCommand` or `sendPasswordResetCommand` -> behaviours 20, 21.
- `passwordEnabled` resolved to `false` by default -> behaviour 13.

Gates: `npm run verify`; `npm run test:integration`; the `gato-code-review` skill; the `gato-security-review` skill; the `gato-ui-screenshots` skill (sign-in card in passwords-off mode, account page).

How to verify yourself: set `auth: { magicLink: true, password: { enabled: false } }` locally, `npm run dev`; the sign-in card has only the email field; `/en/forgot-password` sends you back to sign-in; invite a user from `/users` and check the welcome mail in mailpit links to `/sign-in?email=...`. Revert the config.

Done when: the password surface is closed over HTTP and in the UI, server calls still work, and passwords-on behaviour is unchanged.

## T6. Release: versions, ADR, docs in the repo

**Branch:** `chore/magic-link-t6-release` · Depends on: T1 to T4, and T5 when it is merged · Status: todo · Model: sonnet · Estimate: 0.5 day

Why: one release for the integration branch, with the decisions recorded where newcomers and agents look first.

Versions: the one bump (see Versions).

Seams:

- Version files in Versions; `npm run gato -- state sync`. `scripts/gato/__tests__/project-config-release.test.ts` pins core 0.76.0: the task's test-writer updates it to 0.78.0 (RBAC took 0.77.0; gato-cli, create-gato-app and `gatoFormat` 22 unchanged) before the bump.
- `docs/notes/2026-12-2x-magic-link-release.md` (the merge date): the `auth.magicLink` and `auth.password.enabled` keys (add them by hand: `src/gato.config.ts` is a seed file), the landing page and its one extra click, the 15-minute default, the per-address cooldown, the D4 behaviour change (an unverified password user loses the password and social links on the first link sign-in, and can set a new password through "forgot password"), `SignupMethod` widened with `{ kind: "magic-link" }` (handlers that switch on `kind` need a branch), magic link creates no users while a module declares a required sign-up field, a replaced sign-in form calls `authClient.signIn.magicLink({ email, callbackURL })`, passwords-off mode (if T5 shipped), and a lesson section with the `?error=` values T2 recorded.
- `AGENTS.md` Task Router row "Auth customization (...)": add `magicLink` (and `password.enabled` only if T5 shipped) to the list of `auth` keys (a few words; the file is 29097 B of the 31744 B budget in `scripts/lib/architecture/agent-instructions-budget.ts`). Edit by hand: no prettier on `AGENTS.md`.
- `.agents/skills/gato-extend/SKILL.md`: a row "turn on sign-in by email link" -> project config `auth.magicLink: true` (or `{ expiresInMinutes }` 5 to 60). Only if T5 shipped in this release (as the release note and T7): the row also covers "or turn passwords off" with `auth.password.enabled: false` (needs magic link and a real mail provider). Without T5, T1 refuses that value at startup, so the skill must not recommend it.
- `docs/specs/2026-12-04-auth-methods.md`: a status line "Magic link (D17) replaced by `2026-12-19-magic-link-sign-in.md` (core setting, ADR 107)".
- `docs/adrs/README.md` and ADR 107: status Accepted, number checked against `main`.
- Whole-branch review, then the PR from `feat/magic-link` to `main` (title `feat(auth): magic link sign-in`, release note in the description).

### Behaviors

1. `npm run gato -- doctor --agents` passes (AGENTS.md size); `src/__tests__/architecture/agent-instructions-fit-the-budget.test.ts` and `cited-paths-exist.test.ts` pass.
2. `gato/modules/core.json` version -> `0.78.0`; `gato/gato.json` `gatoFormat` -> `22`; `.gato/state.json` core -> `0.78.0`.
3. `gato update` from 0.122.0 on a fixture project without `auth.magicLink` -> `npm run verify` green and the sign-in card has no link button.
4. (whole-branch security review, 2026-12-21; spec D6.7) `GET /api/auth/magic-link/verify` with a `Sec-Fetch-Site` header other than `same-origin` (`cross-site`, `same-site`, `none`) -> 302 to the landing page on the `APP_URL` origin, with the same `token` and with `next` = the safe path of `callbackURL` (the home path when it is missing or unsafe) in the locale of that path; no session is created, no cookie is set and the token stays usable. `same-origin` (the landing page's button) or no header at all (old browsers, plain http) -> as before. The impersonation refusal still comes first. A `callbackURL` on another origin never reaches the redirect.
5. (e2e) A used verify URL opened directly (`page.goto`, so `Sec-Fetch-Site: none`) -> the landing page with the invalid-link text and no button; the same URL opened from a page of the app (`window.location.assign`) -> `/sign-in?method=magic-link&error=INVALID_TOKEN` with the toast.
6. (whole-branch code review) Passwords off and a social sign-in error on `/sign-in` -> texts without a password: keys `auth.error-account-not-linked-passwords-off`, `auth.error-social-not-allowed-passwords-off`, `auth.error-social-generic-passwords-off`, `auth.error-social-sign-up-first-passwords-off`. en: "An account with this email already exists. Sign in with an email link, then connect {provider} on your account page."; "This account cannot sign in with {provider}. Sign in with an email link."; "Could not sign in with the external provider. Try again or use an email link."; "There is no account for this identity yet. Ask an administrator to add you." pl: "Konto z tym adresem e-mail już istnieje. Zaloguj się linkiem z maila, a potem połącz {provider} na stronie konta."; "To konto nie może logować się przez {provider}. Zaloguj się linkiem z maila."; "Nie udało się zalogować przez zewnętrznego dostawcę. Spróbuj ponownie albo użyj linku z maila."; "Nie ma jeszcze konta dla tej tożsamości. Poproś administratora o dodanie konta." With passwords on the texts stay as they are.
7. (whole-branch code review) The startup warning for passwords off with a required sign-up field reads: "auth.password.enabled is false but a module declares a required sign-up field: new users cannot register themselves and organization invitations do not work for people without an account, only a global admin can add them".

### Mutations to kill

None (release metadata); the full `npm run test:mutation:gate` must pass.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:e2e`; `npm run test:e2e:gato`; `npm run test:mutation:gate`; the whole-branch `gato-code-review` and `gato-security-review` skills; the PR from `feat/magic-link` to `main`.

How to verify yourself: `git diff origin/main...feat/magic-link --stat` lists no unexpected file; `npm run gato -- doctor --files` is clean.

Done when: the PR to `main` is open with green CI and the release note in its description; a human squash-merges it.

## T7. gatojs-docs and gatojs-website

**Branch:** `docs/magic-link` in `webamigos/gatojs-docs` and in `webamigos/gatojs-website` · Depends on: T6 merged to `main` · Status: todo · Model: sonnet · Estimate: 0.5 day

Why: a newcomer looks for sign-in methods in the docs and on the site first; both still say magic links are on the roadmap. Passwords-off mode and `users.welcome-sign-in` are published only if T5 shipped in T6's release (as T6's release note does); otherwise those items wait for the release that ships T5.

Versions: none.

Seams:

- gatojs-docs `concepts/sign-in-methods.mdx` (the "Sign-in methods" page from the DX 5 docs branch `docs/dx5-auth-customization`; if that branch is not merged yet, rebase on it): a "Magic link" row in the methods table and a section: config (`auth.magicLink`, `expiresInMinutes` 5 to 60, default 15), sign-up rules (invite-only, public, `MULTI_ORG`, required sign-up fields), the landing page and link scanners, the cooldown and rate limits, superadmins (allowed), unverified password users (D4), a replaced sign-in form, and, only if T5 shipped, passwords-off mode.
- gatojs-docs `release-notes.mdx`: the core 0.78.0 entry, from T6's release note.
- gatojs-docs `guides/email.mdx`: the core emails list gains `auth.magic-link` (sensitive) and, only if T5 shipped, `users.welcome-sign-in`.
- gatojs-website `src/data/core.ts`, item "Sign-in and invitations": mention sign-in by email link and, only if T5 shipped, the passwords-off mode.
- gatojs-website `src/data/roadmap.ts`, item "More ways to sign in": drop "Magic links" (leaves email codes, two-factor and passkeys).

### Behaviors

1. Every config line and error text on the docs page equals the literals in T1 behaviours 3, 4 and 6, and, if T5 shipped, T5 behaviour 12.
2. The roadmap item text no longer contains `Magic links`; the core item contains `email link`.
3. If T5 did not ship: neither site mentions passwords-off mode, `auth.password.enabled: false` or `users.welcome-sign-in`.

### Mutations to kill

None (documentation only).

Gates: the gatojs-docs build (`mint dev` or the repository's check); the gatojs-website build; a senior review.

How to verify yourself: run each site locally and read the two pages.

Done when: both PRs are merged.

## Versions

The one bump on the integration branch (T6):

| Item | Change | Why |
| --- | --- | --- |
| `gato/modules/core.json` | minor, 0.77.0 -> 0.78.0 (RBAC took 0.77.0 on 2026-12-21) | new `auth` keys, new endpoints, emails, pages, a widened `SignupMethod` |
| `.gato/state.json` | core 0.78.0 through `npm run gato -- state sync` | |
| `gato/gato.json` `gatoFormat` | unchanged (22) | no new module file kind and no generated-file change: `gato-cli` only imports `gatoConfig` by reference (`packages/gato-cli/src/generate/registry.ts`) and never reads `auth` keys (verified) |
| `packages/gato-cli`, `create-gato-app`, `@gatojs/env` | unchanged | no CLI, wizard or env change |
| other modules | unchanged | `auth` and `users` are core; `legal` untouched |
| GatoJS version | minor via semantic-release (`feat(auth):`) | |

better-auth stays at `^1.7.29` (1.7.30 locked). The recorded-values test (T2) and the plugin option test make a future upgrade fail loudly (skill `gato-upgrade-dependency`).

## Open questions

The spec settled every product decision. These came up while planning; each has a recommendation the plan already follows, so the owner can answer "yes".

1. **ADR number.** Decided 2026-12-19: webhooks keep ADR 106 (owner placed webhooks before magic link), magic link takes ADR 107.
2. **Passwords-off mode in e2e.** Decided 2026-12-19: no e2e for passwords-off in this release; integration and component tests cover it.
3. **`?email=` prefill in alongside mode.** T5 adds the prefill for the welcome link. Options: (a) the prefill works in both modes (harmless, one code path) (Recommended); (b) only in passwords-off mode.
