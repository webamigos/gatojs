# Sign-in methods and the sign-up gate: execution plan

Spec: [`2026-12-04-auth-methods.md`](../specs/2026-12-04-auth-methods.md) (decisions D1..D23, open questions Q1..Q15 answered as
recommendations; the plan assumes every recommendation; a different answer changes the named task).
Base: `main` at `59ab9b7b` (GatoJS `0.74.0`, `core` `0.58.0`). Strict mode (ADR-81, `npm run task:mode`). All code text, test titles and
source strings are English; every user-facing string is an i18n key with `pl` and `en` text from the start, the mail templates of the new modules included (owner decision 2026-12-04, spec D24); only the existing templates in `src/app/emails/*` stay Polish literals. Rules: `CLAUDE.md` (no comments except `// WHY:`, no `any`, no nested ternaries, Zod at every input, error class
`name` as a string). Files shipped to projects must not cite optional-module paths or `npm run` scripts a project may lack. A module
never edits a core file or a generated file; it uses the extension points (`authPlugin`, `authClientPlugin`, `envSchema`, `slots.ts`,
manifest `env` and `schemaRelations`) and `npm run gato -- generate`.

## Process per task

1. `test-writer` writes the tests from the Behaviors below and shows the red run for the right reason.
2. `.gato/phase` = `implement` in the implementer's worktree; a different agent makes the tests green and reports a wrong test.
3. Phase file removed; `test-reviewer` runs its checklist and `npm run test:mutation:task -- <changed files>`
   (`src/shared/lib/auth/` and `src/features/auth/services/` are `critical`: every surviving mutant is killed or proposed to a human for
   `mutation-gate.json`; an agent never adds an `allowed` entry), then `npm run test:mutation:gate`.
4. Gates: `npm run verify`, `npm run test:integration` (every task that touches users or sessions), `gato-code-review`; e2e (`npm run test:e2e`,
   needs `docker compose up -d`) for T3 to T9.

## Messages and locale, stated once (applies to T1, T3 to T9)

Owner decision 2026-12-04 (spec D24, Q16): every user-facing string is translated in `pl` and `en`; each module ships `i18n/{pl,en}.json` (namespace = module key, registered by the
generator with no extra step) and the existing i18n key-parity test covers it. **UI:** better-auth endpoints are not commands, so the client translates by `error.code`: no form renders
`error.message`, every form maps the code to a key of its namespace with a generic fallback (`SignUpForm` keeps its `message` fallback for unknown codes). Our `APIError`s carry stable codes
(`SIGNUP_DISABLED`, `INVITATION_INVALID`, `SECOND_FACTOR_REQUIRED`); their `message` stays a fixed API text. **Mail:** a locale hint (`metadata.locale` for magic link, header `x-app-locale` for the
OTP) plus `createTranslator` over the module's own JSON, in a locale validated against `locales`, else the default. Every test that names a message asserts both literals, typed in the test.
The redirect value for `?error=` after a refused creation, ban or second factor, and whether `sendVerificationOTP` receives the request, are unverified until T4, T5 and T6 record them.

## Waves and dependencies

| Wave | Tasks | Notes |
| --- | --- | --- |
| 1 | T1 | the gate, alone, as a fix; merged before anything else |
| 2 | T2 | seams: provider helper (with a spike), mailer export, eligibility helper, linking and rate-limit pins |
| 3 | T3 | `auth.methods` slot and form integration (needs T2 only for the helper types; can start in parallel with T2 after T1) |
| 4 (parallel) | T4, T5 | `auth-google` (needs T2, T3), `auth-magic-link` (needs T2, T3) |
| 5 | T6 | `auth-email-otp` (needs T5 for the shared eligibility and cooldown pattern) |
| 6 | T7 | `auth-2fa` (needs T3; its guard test needs T4 or T5 to exist for the real bypass flows) |
| 7 | T8 | `auth-passkey` (needs T7, Q6) |
| 8 | T9 | e2e, docs, ADR-83 and ADR-84, release note (needs all merged) |

## Versions

Bump the way commit `347b18f9` did (`gato/modules/*.json`, `kit/modules/*.json`, `.gato/state.json`), then
`npm run gato -- state sync && npm run gato -- generate`; update version literals in the locked manifest and package tests. A task that
changes only `src/shared/**` or `src/features/auth/**` bumps `core`. T1: `core` patch. T2: `core` minor (new exported helpers). T3: `core`
minor (new slot, extension point). New modules start at `0.1.0` and are added to `gato/modules/<key>.json` and `kit/modules/<key>.json`.
Take the next free number at merge; do not bump in a task that is not merged first.

## T1. The sign-up gate on `databaseHooks.user.create.before`

**Branch:** `fix/signup-gate-every-path` · **Depends on:** none · **Versions:** `core` patch · **Spec:** D1 to D7.

Seams (named exports; paths fixed so tests can be written first):

- `src/features/auth/services/signup-policy.ts` (pure, existing file; `assertSignupAllowed` unchanged), add:
  `SELF_SERVICE_CREATION_PATHS: readonly string[]` = `["/sign-up/email", "/callback/:id", "/oauth2/callback/:providerId", "/magic-link/verify", "/sign-in/email-otp"]`;
  `ADMIN_CREATION_PATHS: readonly string[]` = `["/admin/create-user"]`;
  `pathMatches(pattern: string, path: string): boolean` (split on `/`; a `:name` segment matches exactly one non-empty segment; same segment count; no query string);
  `classifyCreationPath(path: string | undefined): "admin-created" | "self-service" | "unknown"` (`undefined` or empty is `"unknown"`);
  `type PendingInvitation = { id: string; organizationId: string; role: string; createdAt: Date }`;
  `chooseInvitation(input: { emailVerified: boolean; hintedInvitationId: string | null; candidates: readonly PendingInvitation[] }): PendingInvitation | null`
  (unverified: only the candidate whose id equals the hint, else `null`; verified: the hinted candidate if present, else the one with the smallest `createdAt`, ties by smaller id in code point order, else `null`).
- `src/shared/lib/auth/signup-decision.ts`:
  `decideSignup(input: { path: string | undefined; user: { email: string; name: string; emailVerified: boolean }; body: unknown; oauthServerContext: unknown; publicSignup: boolean; multiOrg: boolean }): Promise<{ kind: "exempt" } | { kind: "proceed"; membership: SignupMembership }>`.
  Order: classify; `"unknown"` throws `APIError("FORBIDDEN", { message: "Rejestracja jest wyłączona", code: "SIGNUP_DISABLED" })` before any Prisma call; `"admin-created"` returns `exempt`;
  invitation hint = `readBodyString(body, "invitationId")` for `/sign-up/email`, else `oauthServerContext.invitationId` when a string of at most 128 characters (a longer or non-string hint is ignored);
  candidates = `prisma.invitation.findMany({ where: { email: { equals: email, mode: "insensitive" }, status: "pending", expiresAt: { gt: new Date() } }, orderBy: { createdAt: "asc" } })` (skipped only when `publicSignup` is true, the email is unverified and no hint was supplied; a hint always triggers the query);
  `assertSignupAllowed({ publicSignup, hasInvitation: chosen !== null })` except that on `/sign-up/email` with a hint that matches no candidate the existing message "Zaproszenie jest nieprawidłowe lub wygasło" is thrown with `code: "INVITATION_INVALID"` (as `resolveSignupMembership` does today);
  then `resolveSignupMembership({ multiOrg, invitationId: chosen?.id ?? null, userName: user.name || localPart(user.email), email: user.email })`.
  `localPart(email: string): string` is a private helper (text before the last `@`).
- `src/shared/lib/auth/signup-membership-context.ts`: add `rememberSignupMembership(context: object, membership: SignupMembership): void`; `readSignupMembership(context: unknown): SignupMembership | null` reads a `WeakMap<object, SignupMembership>` (the previous top-level `signupMembership` property is no longer read).
- `src/shared/lib/auth/user-create-hooks.ts`: `userCreateBefore` and `userCreateAfter` (moved out of `index.ts`, typed as `NonNullable<UserCreateHooks["before"]>` and `["after"]`). `before(user, context)`: `context` missing is treated as path `undefined`; `decideSignup`; `proceed` calls `rememberSignupMembership(context, membership)`; then the existing `verifyInvitedUserEmail` result. `after` is the current body (apply, `recordInviteSignupMember`, `signupEvents`, `emitEvent`), reading `readSignupMembership(context)`.
- `src/shared/lib/auth/index.ts`: `databaseHooks.user.create: { before: userCreateBefore, after: userCreateAfter }`; the `ctx.path !== "/sign-up/email"` branch and its `signupMembership` return are removed; imports pruned.
- `src/shared/lib/auth/endpoint-classification.ts`: `NON_CREATING_PATHS: readonly string[]` (every `auth.api` path of the production plugin set that never creates a user; one reviewed literal list, grouped by plugin in code order; generated once by running the enumeration in step 1 of the test and reviewed by hand) and `classifyEndpoint(path: string): "creating" | "non-creating" | "unclassified"`.

### Behaviors

Fixtures: invitation `inv-1` (org `org-1`, role `member`, email `new@x.pl`, pending, expires 2026-12-10, created 2026-12-01), `inv-2` (org `org-2`, role `admin`, same email, created 2026-12-03), `inv-3` (org `org-1`, email `other@x.pl`). Now is 2026-12-04T10:00:00Z.

1. `pathMatches("/callback/:id", "/callback/google")` → `true`; `("/callback/:id", "/callback/")` → `false`; `("/callback/:id", "/callback/a/b")` → `false`; `("/callback/:id", "/callback/:id")` → `true`; `("/sign-up/email", "/sign-up/email")` → `true`; `("/sign-up/email", "/sign-up/emailx")` → `false`.
2. `classifyCreationPath`: `"/sign-up/email"`, `"/callback/google"`, `"/oauth2/callback/okta"`, `"/magic-link/verify"`, `"/sign-in/email-otp"` → `"self-service"`; `"/admin/create-user"` → `"admin-created"`; `"/sign-in/anonymous"`, `"/sign-in/passkey"`, `"/"`, `""`, `undefined` → `"unknown"`.
3. `chooseInvitation`, verified, candidates `[inv-2, inv-1]`, no hint → `inv-1` (oldest); hint `"inv-2"` → `inv-2`; hint `"inv-3"` (not a candidate) → `inv-1`; empty candidates → `null`. Unverified, hint `"inv-2"` → `inv-2`; no hint → `null`; hint not in candidates → `null`.
4. Invite-only (`publicSignup: false`), path `/magic-link/verify`, verified `new@x.pl`, candidates `[inv-1]` → `proceed` with `{ action: "join", organizationId: "org-1", role: "member", invitationId: "inv-1" }`. Same with no candidates → throws FORBIDDEN "Rejestracja jest wyłączona". An accepted, canceled or expired invitation is not returned by the query (assert the `where` literal), so → the same throw.
5. Invite-only, path `/callback/google`, verified, `oauthServerContext: { invitationId: "inv-2" }`, candidates `[inv-1, inv-2]` → `invitationId: "inv-2"`, role `admin`, org `org-2`. A hint of 129 characters or `42` → ignored, `inv-1`.
6. Invite-only, `/sign-up/email`, unverified, body `{ email: "new@x.pl", invitationId: "inv-1" }` → join `inv-1`; no `invitationId` → "Rejestracja jest wyłączona"; body `invitationId: "inv-3"` → "Zaproszenie jest nieprawidłowe lub wygasło"; body `invitationId` of `inv-1` but email `other@x.pl` → "Zaproszenie jest nieprawidłowe lub wygasło".
7. Public sign-up, `multiOrg: true`, path `/callback/google`, name `"Ada"` → `{ action: "create", organizationName: "Ada — organizacja", role: "owner" }`; name `""` and email `ada@x.pl` → `"ada — organizacja"`. `multiOrg: false`, no invitation → `{ action: "join", organizationId: <oldest organization>, role: "member" }`; no organization → INTERNAL_SERVER_ERROR with `NOT_CONFIGURED_MESSAGE`. Public sign-up with a matching pending invitation for a verified email → joins the invitation's organization (precedence).
8. Public sign-up, `/sign-up/email`, unverified, no body invitation → no invitation query is made (`findMany` not called) and the membership is the default one; the same with body `invitationId: "inv-1"` and email `new@x.pl` → the query runs and the user joins `org-1` as `member` (existing behaviour kept); with `invitationId: "inv-3"` → "Zaproszenie jest nieprawidłowe lub wygasło".
9. `/admin/create-user` in every configuration (`publicSignup` false, `multiOrg` true) → `{ kind: "exempt" }`, no Prisma call, and the `after` hook applies nothing and emits nothing.
10. Path `undefined` or `"/sign-in/anonymous"` → throws FORBIDDEN "Rejestracja jest wyłączona", no Prisma call, in public and invite-only mode.
11. `userCreateBefore` followed by `userCreateAfter` with the same `context` object applies the membership once and emits `auth.signed-up` `{ userId: "u1", email: "new@x.pl" }` (origin organization = the applied one) and, for a join with an invitation, `users.invitation-accepted` `{ invitationId: "inv-1", userId: "u1" }` and `organizations.member-added`; with a different `context` object the `after` hook applies nothing. Inside `withInviteSignup` (the `users.invite` path): no `auth.signed-up`, `recordInviteSignupMember` called, `emailVerified` forced to `true` (unchanged).
12. `classifyEndpoint("/sign-up/email")` and `"/callback/:id"` → `"creating"`; `"/sign-out"` → `"non-creating"`; `"/something-new"` → `"unclassified"`.
13. Integration (real Postgres, real better-auth built with the production hook factories; two organizations A and B; `AUTH_PUBLIC_SIGNUP=false`): for each of `/sign-up/email` (body with the invitation id), `/magic-link/verify` (the library `magicLink` plugin with a capturing sender), `/sign-in/email-otp` (the library `emailOTP` plugin, code captured), `/callback/google` (a stub provider contributed through a local test plugin that prepends to `ctx.socialProviders`, fake token exchange, `email_verified: true`): an uninvited address → 403 and no `users` row; an address invited to A → one user, one `member` row in A only, none in B, invitation `accepted`, one `auth.signed-up`. `/admin/create-user` through `auth.api.createUser` (as `scripts/lib/admin-create.ts`) still creates a user with no membership. A direct call that makes better-auth create a user through a path outside the lists (a test plugin endpoint calling `internalAdapter.createUser`) → refused.
14. Integration, classification: the enumeration of `Object.values(auth.api).map((e) => e.path)` of the production instance (with every shipped module's `authPlugin` loaded through the real generated registry) has no `"unclassified"` path, and every path of `SELF_SERVICE_CREATION_PATHS` and `ADMIN_CREATION_PATHS` is present in the enumeration of an instance that also loads the library `magicLink` and `emailOTP` plugins (so a renamed upstream path fails here).
16. Codes: every `SIGNUP_DISABLED` refusal above (unknown path, `undefined` path, invite-only without invitation) has `body.code` `"SIGNUP_DISABLED"` and message "Rejestracja jest wyłączona"; every invalid or expired invitation refusal has `"INVITATION_INVALID"` and message "Zaproszenie jest nieprawidłowe lub wygasło"; the not-configured error keeps its code-less message `NOT_CONFIGURED_MESSAGE`.
15. Integration, ban: a suspended user (`banned: true`) signing in through `/sign-in/email`, `/magic-link/verify`, `/sign-in/email-otp` and `/callback/google` gets `BANNED_USER` and no session row (`/sign-up/email` is not a sign-in path: it creates no session).

### Mutations to kill

`emailVerified` ignored (unverified accepted by email alone, or verified requiring an id); `"unknown"` allowed instead of refused; `findMany` `status` or `expiresAt` filter dropped or inverted; `orderBy` direction flipped (newest chosen); hint trusted without membership of the candidate set; email comparison made case-sensitive; `publicSignup` ignored; admin exemption removed (breaks `admin:create`) or widened to other `/admin/*`; `pathMatches` allowing a different segment count or an empty segment; WeakMap replaced by a module-level variable (second request sees the first's membership); `userCreateAfter` skipping `signupEvents` for non-email paths; `localPart` returning the whole email; `multiOrg` branch swapped; a refusal thrown without its `code` or with the codes swapped.

## T2. Seams: provider helper, mailer export, eligibility, pins

**Branch:** `feat/auth-method-seams` · **Depends on:** T1 · **Versions:** `core` minor · **Spec:** D9, D10, D13, D17, D23.

Commit 0 is a spike with a failing-first test (kept as a test): a real `betterAuth` instance with a plugin that contributes a fake provider through `init`, then `auth.api.signInSocial({ body: { provider: "stub", callbackURL: "/dashboard" } })` returns a URL for the stub's authorization endpoint (no network). If it does not, stop and replan with Q12 option B.

Seams:

- `src/shared/lib/auth/social-provider-plugin.ts`:
  `socialProviderPlugin(input: { id: string; provider: () => SocialOAuthProvider | null }): BetterAuthPlugin`, where `SocialOAuthProvider` is the provider object type better-auth exports (T2 confirms the import path: `better-auth/social-providers` or `better-auth/oauth2`). Plugin `id` is `gato-social-${id}`; `init(ctx)`: `const provider = input.provider()`; `null` returns `undefined`; if `ctx.socialProviders.some((p) => p.id === provider.id)` throws `new Error("Social provider \"<id>\" is registered twice")` (class with `name` as a string if a class is used); else returns `{ context: { socialProviders: [provider, ...ctx.socialProviders] } }`.
- `src/shared/lib/mailer.ts`: export `sendTransactionalEmail` (existing function, unchanged behaviour) and its argument type `TransactionalEmail`; existing exports unchanged.
- `src/shared/lib/auth/sign-in-eligibility.ts`: `isEmailEligibleToSignIn(email: string, deps?: { now?: Date }): Promise<boolean>`: lowercases; a `User` with that email exists and is not suspended (`banned === true && (banExpires === null || banExpires >= now)`; replaced by `isSuspended` when PR #218 is merged) → `true`; suspended → `false`; no user and `env.AUTH_PUBLIC_SIGNUP` → `true`; no user and a pending unexpired `Invitation` for the email (case-insensitive) → `true`; else `false`.
- `src/shared/lib/auth/recipient-cooldown.ts`: `claimMailSlot(adapter: MailSlotAdapter, method: string, email: string, seconds: number): Promise<boolean>` where `MailSlotAdapter` is the `Pick` of better-auth's `internalAdapter` with `findVerificationValue`, `deleteVerificationByIdentifier` and `reserveVerificationValue` (the module passes `ctx.context.internalAdapter` from the plugin callback's context). Identifier `"throttle:<method>:<sha256 hex of lowercased email>"`. The claim is atomic without a migration: `reserveVerificationValue` inserts the row under a deterministic primary key derived from the identifier, so of two concurrent inserts exactly one succeeds and the other gets `false` (`db/internal-adapter.mjs:959-989`, which also needs database-backed verification storage, true here). An expired row still holds that key, so the function first reads the identifier and deletes it when `expiresAt` has passed, then reserves; if two callers both delete an expired row, only one reservation succeeds.
- `src/shared/lib/auth/index.ts`: `account: { accountLinking: { enabled: true, trustedProviders: [], allowDifferentEmails: false, updateUserInfoOnLink: false } }` and `rateLimit: { enabled: true }`.

### Behaviors

1. Spike: instance with `socialProviderPlugin({ id: "stub", provider: () => stubProvider })`: `signInSocial` returns `{ url }` whose host is the stub's authorization host and whose `state` query is non-empty; a second plugin with the same provider id makes instance creation throw "Social provider "stub" is registered twice"; two plugins with different ids both resolve; `provider: () => null` registers nothing and `signInSocial` for it fails with `PROVIDER_NOT_FOUND`; the core `socialProviders` option is unaffected.
2. `isEmailEligibleToSignIn("A@X.pl")` with a user `a@x.pl`, not banned → `true`; banned with `banExpires: null` → `false`; banned with `banExpires` 2026-12-04T09:59:59Z at now 10:00:00Z → `true`; at `banExpires` equal to now → `false`. Unknown address: `AUTH_PUBLIC_SIGNUP=true` → `true`; `false` with a pending invitation → `true`; accepted, canceled, expired invitation → `false`; none → `false`. Two organizations: an invitation in B counts for the email regardless of the active organization (it is a global read).
3. `claimMailSlot(adapter, "magic-link", "A@x.pl", 60)` → `true`, immediately again with `"a@x.pl"` → `false`; two simultaneous calls (`Promise.all`) on a real database → exactly one `true`; after the stored `expiresAt` passes (clock set to +61 s) → `true`; a different method name or address → `true`; the stored identifier contains no plain email (assert it does not contain `"a@x.pl"`).
4. Linking pins (integration): a user `u@x.pl` with `emailVerified: false` and a credential account; the stub provider returns `u@x.pl`, `emailVerified: true` → callback redirects with `account_not_linked`, no `account` row added. The same with local `emailVerified: true` → an account row added for the same user, no new user. Provider returns `other@x.pl` for a signed-in user calling `linkSocial` → refused (`email_doesn_t_match`). `getTrustedProviders` is `[]`.
5. Rate limit: with the production options, 6 requests to `/sign-in/magic-link` from one IP inside 60 s → the sixth is `429` (uses the library plugin in the test instance); `rateLimit.enabled` is `true` when `NODE_ENV` is `test`.
6. `sendTransactionalEmail` is importable and returns `{ data: null }` for the `console` provider and `{ error: "<fallbackErrorMessage>" }` on delivery failure (existing behaviour, now covered).

### Mutations to kill

duplicate id check removed; `null` factory still registering; provider appended instead of prepended (a later plugin replacing the list drops it); suspended user counted eligible; `>=` changed to `>` in the ban expiry; invitation status or expiry filter dropped; the cooldown row never expiring or identifier containing the plain email; `trustedProviders` set to `["google"]`; `allowDifferentEmails` true; `rateLimit.enabled` false.

## T3. The `auth.methods` slot and the sign-in and sign-up integration

**Branch:** `feat/auth-methods-slot` · **Depends on:** T1 (T2 optional) · **Versions:** `core` minor · **Spec:** D11, D12, Q9.

Seams:

- `src/features/auth/slots.ts`: `SlotContextMap["auth.methods"]: { locale: string; mode: "sign-in" | "sign-up"; invitationId: string | undefined }` and `defineSlot("auth.methods", { kind: "server" })`.
- `src/features/auth/extension-points.json`: slot `auth.methods`, stability `experimental`, description "Sign-in methods under the password form of the sign-in and sign-up pages. Contributions render for anonymous visitors: a component must not read the session to show user data here."
- `src/features/auth/components/methods-section.tsx` (client-safe, no imports from services): `MethodsSection({ children }: { children: ReactNode })`: renders a divider with the text `auth.methods-divider` and the children.
- `src/features/auth/components/sign-in-form.tsx` and `sign-up-form.tsx`: prop `methods?: ReactNode`, rendered inside the card after the form wrapped in `MethodsSection`, only when provided.
- `src/app/[locale]/(auth)/sign-in/page.tsx` and `sign-up/page.tsx` (the latter keeps its existing redirect when sign-up is closed and no invitation): render `<Slot id="auth.methods" context={{ locale, mode, invitationId }} viewer={anonymousViewer(env.MULTI_ORG)} fallback={null}/>` and pass it as `methods` only when at least one contribution is visible (otherwise `undefined`, so no divider; use the same visibility rule as the `(auth)` layout's footer).
- Sign-in page error code mapping: `sign-in/page.tsx` reads `searchParams.error` (a string, first entry of an array) and passes `errorCode` to `SignInForm`, which shows `auth.error-oauth-<code>` for the known codes `account_not_linked`, `unable_to_create_user`, `email_doesn_t_match`, `signup_disabled`, `access_denied`, `invalid_token` (a magic link that is used or expired), `banned_user` (shown with `auth.error-suspended`, which user suspension T6 adds; whichever plan merges first adds it with the text of that plan) and `second_factor_required` (shown with `auth.error-second-factor`), compared case-insensitively, else `auth.error-sign-in`, once per mount through the existing toast. `sign-up-form.tsx` maps `error.code` `SIGNUP_DISABLED` to `auth.error-signup-disabled` and `INVITATION_INVALID` to `auth.error-invitation-invalid`; an unknown code keeps `result.error.message || t("error-sign-up")`.
- i18n `src/features/auth/i18n/{pl,en}.json`: `methods-divider` "lub" / "or"; `error-oauth-account_not_linked` "Konto z tym adresem istnieje, ale nie zostało zweryfikowane. Zaloguj się hasłem albo linkiem z e-maila." / "An account with this address exists but is not verified. Sign in with your password or an email link."; `error-oauth-unable_to_create_user` "Nie udało się utworzyć konta. Skontaktuj się z administratorem." / "The account could not be created. Contact an administrator."; `error-oauth-email_doesn_t_match` "Adres e-mail dostawcy nie pasuje do konta." / "The provider's email does not match the account."; `error-oauth-signup_disabled` "Rejestracja jest wyłączona." / "Sign-up is disabled."; `error-oauth-access_denied` "Logowanie zostało anulowane." / "Sign-in was canceled."; `error-second-factor` "Zaloguj się hasłem i kodem uwierzytelniającym." / "Sign in with your password and authentication code."; `error-oauth-invalid_token` "Link jest nieprawidłowy albo wygasł." / "The link is invalid or has expired."; `error-signup-disabled` "Rejestracja jest wyłączona." / "Sign-up is disabled."; `error-invitation-invalid` "Zaproszenie jest nieprawidłowe lub wygasło." / "The invitation is invalid or has expired."

### Behaviors

1. No contribution → the sign-in and sign-up cards render exactly as today (no divider, no extra DOM); with one contribution → a divider with `lub` (pl) or `or` (en) and the contribution below the form.
2. The slot context on `/sign-up?invitationId=inv-1` is `{ locale: "pl", mode: "sign-up", invitationId: "inv-1" }`; on `/sign-in` `{ mode: "sign-in", invitationId: undefined }`; `invitationId` given twice (array) uses the first; sign-up with sign-up closed and no invitation still redirects to `/sign-in`.
3. A throwing contribution leaves the form and the other contributions rendered (existing slot guarantee; asserted at page level); a contribution of a non-public module does not render for the anonymous viewer; a contribution with `roles` does not render.
4. `/sign-in?error=account_not_linked` shows the matching message once; `?error=weird` shows `error-sign-in`; `?error=a&error=access_denied` uses `a` → falls back to `error-sign-in`.
5. `modules.auth.slots["auth.methods"]["<id>"] = null` removes a contribution; an unknown slot or contribution id fails `gato-config-keys-exist.test.ts` (existing guard).
6. i18n parity test passes (`pl` and `en` have the same keys); `EXTENSION_POINTS.md` is regenerated with the new slot row.
7. Sign-up form: a `{ code: "SIGNUP_DISABLED", message: "Rejestracja jest wyłączona" }` error shows "Rejestracja jest wyłączona." (pl) or "Sign-up is disabled." (en), `INVITATION_INVALID` shows "Zaproszenie jest nieprawidłowe lub wygasło." or "The invitation is invalid or has expired."; an error with an unknown code and message "x" shows "x"; the API message is never shown for a known code (the test passes a different message string).
8. `/sign-in?error=INVALID_TOKEN` shows "Link jest nieprawidłowy albo wygasł." (pl) or "The link is invalid or has expired." (en); `?error=banned_user` shows the `error-suspended` text; `?error=SECOND_FACTOR_REQUIRED` shows the `error-second-factor` text.

### Mutations to kill

divider rendered with no contribution; `invitationId` read from the wrong param; error code mapping ignoring the code (or case-sensitive); the API message shown for a known code; anonymous viewer replaced by a signed-in one (non-public module visible).

## T4. `auth-google`

**Branch:** `feat/auth-google` · **Depends on:** T2, T3 · **Versions:** new module `auth-google` `0.1.0`, `core` patch if tests need a core literal.

Manifest `gato/modules/auth-google.json` (and `kit/modules/`): `files: ["src/features/auth-google/**"]`, `env`: `GOOGLE_CLIENT_ID` (`example: "your-client-id.apps.googleusercontent.com"`, `required: true`, `selfhostExample: ""`), `GOOGLE_CLIENT_SECRET` (`example: "change-me"`, `required: true`, `selfhostExample: ""`), `GOOGLE_HOSTED_DOMAIN` (`example: ""`, `required: false`); `dependencies: {}`; `schemaRelations: []`; description "Sign in with Google".

Seams under `src/features/auth-google/`:

- `module.ts`: `defineModule({ key: "auth-google", nav: [], routePrefixes: [], public: true })`.
- `env.ts`: `envSchema` (Zod, `@gatojs/env` helpers): `GOOGLE_CLIENT_ID: z.string().min(1)`, `GOOGLE_CLIENT_SECRET: z.string().min(1)`, `GOOGLE_HOSTED_DOMAIN: blankAsUndefined(z.string().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i).optional())`; `GoogleEnv` interface.
- `provider-options.ts`: `googleProviderOptions(env: GoogleEnv): { clientId: string; clientSecret: string; prompt: "select_account"; hd?: string }` (pure; `hd` only when set).
- `invitation-hint.ts`: `readInvitationHint(body: unknown): string | null` (`body.additionalData.invitationId`: a string of 1 to 128 characters, else `null`).
- `auth.ts`: `export const authPlugin` = `socialProviderPlugin({ id: "google", provider: () => google(googleProviderOptions(env)) })` composed with a plugin `hooks.before` for `path === "/sign-in/social"` and `body.provider === "google"` that calls `addOAuthServerContext({ invitationId })` when `readInvitationHint` returns a value (one exported plugin: spread the helper's plugin and add `hooks`; the generated registry takes one `authPlugin` per module).
- `slots.ts`: `export const slots = [defineContribution("auth.methods", { id: "auth-google.button", priority: 100, component: () => import("./components/google-button") })]`.
- `components/google-button.tsx` (`"use client"`): props `{ locale: string; mode: "sign-in" | "sign-up"; invitationId: string | undefined }`; a button (`auth-google.sign-in-with-google`) calling `authClient.signIn.social({ provider: "google", callbackURL: "/dashboard", errorCallbackURL: "/sign-in", ...(invitationId ? { additionalData: { invitationId } } : {}) })`; disabled while pending; a thrown error shows the toast `auth-google.error`.
- `i18n/{pl,en}.json` (namespace `auth-google`): `sign-in-with-google` "Zaloguj się przez Google" / "Sign in with Google"; `sign-up-with-google` "Zarejestruj się przez Google" / "Sign up with Google" (shown when `mode` is `sign-up`); `error` "Nie udało się połączyć z Google. Spróbuj ponownie." / "Could not reach Google. Try again."

### Behaviors

1. `googleProviderOptions({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "sec", GOOGLE_HOSTED_DOMAIN: undefined })` → `{ clientId: "id", clientSecret: "sec", prompt: "select_account" }` (no `hd` key); with `"example.com"` → `hd: "example.com"`.
2. Env: both required keys missing → the environment fails with both names reported; `GOOGLE_HOSTED_DOMAIN: ""` → `undefined`; `"not a domain"` → invalid.
3. `readInvitationHint({ additionalData: { invitationId: "inv-1" } })` → `"inv-1"`; `{}`, `{ additionalData: {} }`, `{ additionalData: { invitationId: 5 } }`, a 129-character string, `""` → `null`.
4. Integration with the T2 stub provider standing in for Google's network calls (the stub uses id `google` and replaces the real factory in the test through the module's exported `googleProviderOptions` seam only; the real `google()` factory is checked by a separate no-network test that `signInSocial` returns a URL on `accounts.google.com` with `client_id=id`, `code_challenge` and `state`): invite-only: an uninvited `new@x.pl` → redirect to `errorCallbackURL` with `error=access_denied`-class code and no row; invited to org A (hint `inv-1`) → user, member of A, `auth.signed-up` once, session cookie set, redirect to `/dashboard`; `multiOrg` public: new Google user `Ada` → organization `Ada — organizacja`, owner; existing verified user with the same email → signed in as that user, `account` row added, no second user, no `auth.signed-up`; existing unverified user → `account_not_linked`; banned user → `BANNED_USER`, no session.
5. Two requests with different hints do not see each other's state (`serverContext` per state).
6. Registry: with the module installed `authPlugins` contains one plugin, with `modules.auth-google.enabled = false` none, and `signInSocial` with provider `google` fails.
7. Component: renders the label per `mode` and locale (`sign-in` pl "Zaloguj się przez Google", en "Sign in with Google"; `sign-up` pl "Zarejestruj się przez Google", en "Sign up with Google"; error toast pl "Nie udało się połączyć z Google. Spróbuj ponownie.", en "Could not reach Google. Try again."); click calls `signIn.social` once with the exact payload above, with `additionalData: { invitationId: "inv-1" }` when given; pending disables the button; rejection shows the error toast.
8. E2E (`core-auth`, needs the env): the button is visible on `/sign-in`; clicking navigates to a URL on `accounts.google.com` containing `client_id=` the configured id (no further navigation).

### Mutations to kill

`hd` always set or never set; hint length bound off by one; hint written to `serverContext` for another provider; `prompt` dropped; the hook matching every `/sign-in/social` provider; `disableImplicitSignUp` set (invited users could not first-sign in).

## T5. `auth-magic-link`

**Branch:** `feat/auth-magic-link` · **Depends on:** T2, T3 · **Versions:** new module `auth-magic-link` `0.1.0`.

Manifest: `files: ["src/features/auth-magic-link/**"]`, no env, no relations.

Seams under `src/features/auth-magic-link/`:

- `module.ts` (`key: "auth-magic-link"`, `public: true`), `config.ts`: `MAGIC_LINK_EXPIRES_IN_SECONDS = 600`, `MAGIC_LINK_COOLDOWN_SECONDS = 60`.
- `contracts/magic-link.schemas.ts`: `requestMagicLinkSchema = z.object({ email: z.string().trim().toLowerCase().email().max(254) })`.
- `services/send-magic-link.ts`: `sendMagicLinkMail(input: { email: string; url: string; locale?: unknown }): Promise<"sent" | "skipped-ineligible" | "skipped-cooldown" | "failed">`: `isEmailEligibleToSignIn`; `claimMailSlot("magic-link", email, 60)`; `sendTransactionalEmail({ to, subject: `t("email-subject")`, react: MagicLinkEmail({ url, locale }), logContext: "[MAGIC-LINK] Failed to send", fallbackErrorMessage: "Failed to send magic link" })`; never throws; skips log `info` `{ outcome }` with the masked address only. `services/mail-translator.ts`: `mailTranslator(locale: unknown)`: a `locales` member is used, anything else falls back to the default locale; it returns `createTranslator({ locale, messages, namespace: "auth-magic-link" })` over the static imports of `i18n/pl.json` and `i18n/en.json`. (Plain service, no Prisma beyond the T2 helpers.)
- `auth.ts`: `authPlugin = magicLink({ expiresIn: 600, storeToken: "hashed", sendMagicLink: async ({ email, url, metadata }) => { await sendMagicLinkMail({ email, url, locale: readLocaleMetadata(metadata) }); } })`, where `readLocaleMetadata(metadata: unknown): unknown` returns `metadata.locale` when `metadata` is an object, else `undefined`.
- `auth-client.ts`: `authClientPlugin = magicLinkClient()`.
- `emails/magic-link-email.tsx`: `MagicLinkEmail({ url, locale })` using `EmailLayout`, texts from the module's keys `email-body` (pl "Kliknij, aby się zalogować. Link wygasa za 10 minut i działa tylko raz. Jeśli to nie Ty, zignoruj tę wiadomość.", en "Click to sign in. The link expires in 10 minutes and works once. If this was not you, ignore this message."), `email-button` (pl "Zaloguj się", en "Sign in") and the subject `email-subject` (pl "Zaloguj się", en "Sign in").
- `slots.ts`: contribution `auth-magic-link.form` priority 200; `components/magic-link-form.tsx` (client): email input, submit calls `authClient.signIn.magicLink({ email, callbackURL: "/dashboard", newUserCallbackURL: "/dashboard", errorCallbackURL: "/sign-in", metadata: { locale } })`, then always shows `sent-notice`; a `429` shows `error-rate-limited`; any other error shows `error`; `error.message` is never rendered.
- `i18n` (`auth-magic-link`): `title` "Zaloguj się linkiem z e-maila" / "Sign in with an email link"; `email` "Adres e-mail" / "Email address"; `submit` "Wyślij link" / "Send link"; `sent-notice` "Jeśli ten adres może się zalogować, link jest już w drodze." / "If this address can sign in, a link is on its way."; `error` "Nie udało się wysłać linku. Spróbuj ponownie." / "Could not send the link. Try again."; `error-rate-limited` "Zbyt wiele prób. Spróbuj ponownie za chwilę." / "Too many attempts. Try again shortly."; `email-subject`, `email-body`, `email-button` (texts above)

### Behaviors

1. `requestMagicLinkSchema.parse({ email: "  A@X.pl " })` → `{ email: "a@x.pl" }`; `"not-mail"`, `""`, a 255-character address invalid.
2. `sendMagicLinkMail`: eligible and slot free → `"sent"`, `sendTransactionalEmail` called once with `to: "a@x.pl"`; ineligible → `"skipped-ineligible"`, no mail, the slot not claimed; second call within 60 s → `"skipped-cooldown"`; delivery `{ error }` → `"failed"` without throwing; no log line contains the plain address.
3. Integration (invite-only, real instance): `POST /sign-in/magic-link` for an uninvited unknown address → HTTP 200 `{ status: true }` and no mail captured; for an invited address → one mail whose URL's `token` verifies once (`GET /magic-link/verify` → user created with `emailVerified: true`, member of the invited org, `auth.signed-up` once, redirect `/dashboard`); the second use of the same URL → redirect with `error=INVALID_TOKEN`; a token older than 600 s (clock +601 s) → `INVALID_TOKEN`; the stored `verification.identifier` is not the plain token (hashed); an existing unverified password user → after verify: `emailVerified: true`, no credential `account` row, old sessions deleted (documented behaviour F11); a suspended user → no mail, response identical; banned between request and verify → `BANNED_USER`, no session; the sixth request inside 60 s from one IP → `429`.
4. Form: submit shows the notice for success and for an unknown address (identical DOM); a rejected call shows the error; the button is disabled while pending. Per locale: pl title "Zaloguj się linkiem z e-maila", button "Wyślij link", notice "Jeśli ten adres może się zalogować, link jest już w drodze."; en "Sign in with an email link", "Send link", "If this address can sign in, a link is on its way."; a `429` shows pl "Zbyt wiele prób. Spróbuj ponownie za chwilę." / en "Too many attempts. Try again shortly."; the submit passes `metadata: { locale: "en" }` on `/en/sign-in` and `"pl"` on `/sign-in`.
4b. Mail language: `sendMagicLinkMail({ locale: "en" })` → subject "Sign in", body "Click to sign in. The link expires in 10 minutes and works once. If this was not you, ignore this message.", button "Sign in"; `"pl"` → "Zaloguj się", "Kliknij, aby się zalogować. Link wygasa za 10 minut i działa tylko raz. Jeśli to nie Ty, zignoruj tę wiadomość.", "Zaloguj się"; `undefined`, `"de"` and `42` → the Polish texts. The integration case 3 also records the real `?error=` value of a used link and of a banned user, and T3's map is adjusted to it.
5. E2E (`core-auth`, mailpit): an invited address receives one mail via `getLastMail`, following its link lands on `/dashboard`; an uninvited address shows the same notice and `getLastMail` finds no new mail (poll window 3 s); `multi-org` (public sign-up): a new address creates an organization.

### Mutations to kill

eligibility check removed or inverted; cooldown skipped or never expiring; `storeToken: "plain"`; `expiresIn` changed; response varying with eligibility; suspended users receiving mail; log line containing the address; the mail locale ignored or an unsupported locale not falling back; `error.message` rendered.

## T6. `auth-email-otp`

**Branch:** `feat/auth-email-otp` · **Depends on:** T5 · **Versions:** new module `auth-email-otp` `0.1.0`.

Same layout as T5 under `src/features/auth-email-otp/`: `config.ts` (`OTP_LENGTH = 6`, `OTP_EXPIRES_IN_SECONDS = 300`, `OTP_ALLOWED_ATTEMPTS = 3`, `OTP_COOLDOWN_SECONDS = 60`), `contracts/email-otp.schemas.ts` (`requestOtpSchema = { email }` as in T5, `verifyOtpSchema = z.object({ email, otp: z.string().regex(/^\d{6}$/) })`), `services/send-otp.ts` (`sendOtpMail(input: { email: string; otp: string; type: "sign-in" | "email-verification" | "forget-password"; locale?: unknown }): Promise<"sent" | "skipped-ineligible" | "skipped-cooldown" | "failed">`; for types other than `sign-in` the eligibility rule is "user exists and is not suspended"), `auth.ts` (`emailOTP({ otpLength: 6, expiresIn: 300, allowedAttempts: 3, storeOTP: "encrypted", resendStrategy: "reuse", sendVerificationOTP: async ({ email, otp, type }, ctx) => { await sendOtpMail({ email, otp, type, locale: ctx?.request?.headers.get("x-app-locale") ?? undefined }); } })`), `auth-client.ts` (`emailOTPClient()`), `services/mail-translator.ts` (as T5, namespace `auth-email-otp`), `emails/otp-email.tsx` (`OtpEmail({ otp, locale })`: key `email-body`, pl "Twój kod logowania: {otp}. Wygasa za 5 minut.", en "Your sign-in code: {otp}. It expires in 5 minutes."; subject key `email-subject`, pl "Twój kod logowania", en "Your sign-in code"; every `type` uses these texts), `slots.ts` (`auth-email-otp.form`, priority 210), `components/otp-form.tsx` (two steps, `authClient.emailOtp.sendVerificationOtp({ email, type: "sign-in" }, { headers: { "x-app-locale": locale } })` then `authClient.signIn.emailOtp({ email, otp })`), i18n `title` "Zaloguj się kodem z e-maila" / "Sign in with an email code", `email`, `send-code` "Wyślij kod" / "Send code", `code-label` "Kod z e-maila" / "Code from the email", `submit` "Zaloguj się" / "Sign in", `sent-notice` "Jeśli ten adres może się zalogować, kod jest już w drodze." / "If this address can sign in, a code is on its way.", `invalid-code` "Kod jest nieprawidłowy lub wygasł." / "The code is invalid or expired.", `error-too-many-attempts` "Zbyt wiele błędnych kodów. Poproś o nowy kod." / "Too many wrong codes. Request a new code.", `error-rate-limited` "Zbyt wiele prób. Spróbuj ponownie za chwilę." / "Too many attempts. Try again shortly.", `email-subject`, `email-body` (texts above). The form maps `error.code` (names read from the installed plugin in the first test; inferred `INVALID_OTP`, `OTP_EXPIRED`, `TOO_MANY_ATTEMPTS`) and status `429`: invalid or expired → `invalid-code`, too many attempts → `error-too-many-attempts`, `429` → `error-rate-limited`, `BANNED_USER` → `auth.error-suspended`, `SECOND_FACTOR_REQUIRED` → `auth.error-second-factor`, anything else → `invalid-code`; `error.message` is never rendered.

### Behaviors

1. `verifyOtpSchema`: `"123456"` valid; `"12345"`, `"1234567"`, `"12345a"`, `" 123456"` invalid.
2. `sendOtpMail` outcomes as T5 behavior 2 (invite-only unknown address → `"skipped-ineligible"`; second within 60 s → `"skipped-cooldown"`); type `forget-password` for an unknown address → `"skipped-ineligible"` even with `AUTH_PUBLIC_SIGNUP=true`.
3. Integration: the correct code signs in an invited new user (`emailVerified: true`, membership, `auth.signed-up` once, session); a wrong code three times then the correct one → rejected (`TOO_MANY_ATTEMPTS`); a code after 301 s → invalid; the stored value is neither the plain code nor its unsalted SHA-256 (encrypted); an uninvited address in invite-only mode: the send endpoint answers success, no mail, and `/sign-in/email-otp` with any code → 403 without creating a user; a suspended user → no mail, `BANNED_USER` if a valid code was somehow supplied (test inserts the verification row); 4th send inside 60 s → `429`.
3b. Resend inside the cooldown: request a code (mail 1 carries code C), request again within 60 s (suppressed, no second mail) → signing in with C still succeeds; the stored expiry was extended to 300 s after the second request (accepted, spec D18) and the failed-attempt counter was not reset (three wrong codes after the second request still lock the code); a request after 301 s without any resend → new code, C rejected; `resendStrategy: "reuse"` requires a retrievable code, so `storeOTP` stays `"encrypted"` (a test fails if it is changed to `"hashed"`).
4. The classification test (T1 behavior 14) still passes with the plugin loaded: `/email-otp/*`, `/forget-password/email-otp` are all `non-creating` except `/sign-in/email-otp`.
5. E2E: invited address, code read from the mail with `getLastMail`, signs in to `/dashboard`.
6. Mail language: `sendOtpMail({ locale: "en", otp: "123456" })` → subject "Your sign-in code", body "Your sign-in code: 123456. It expires in 5 minutes."; `"pl"` → "Twój kod logowania", "Twój kod logowania: 123456. Wygasa za 5 minut."; missing or unsupported locale → Polish. First test of the task: a real `emailOTP` instance proves whether `sendVerificationOTP` receives the request and the header `x-app-locale` (if not, the OTP mail uses the default locale and this behavior is limited to the translator).
7. Form messages per locale: `title` pl "Zaloguj się kodem z e-maila" / en "Sign in with an email code"; `send-code` "Wyślij kod" / "Send code"; `code-label` "Kod z e-maila" / "Code from the email"; `sent-notice` pl "Jeśli ten adres może się zalogować, kod jest już w drodze." / en "If this address can sign in, a code is on its way."; a wrong or expired code shows pl "Kod jest nieprawidłowy lub wygasł." / en "The code is invalid or expired."; three wrong codes then another try shows pl "Zbyt wiele błędnych kodów. Poproś o nowy kod." / en "Too many wrong codes. Request a new code."; the send call carries `x-app-locale` equal to the page locale.

### Mutations to kill

`storeOTP` weakened; `resendStrategy` removed (a suppressed resend would rotate away the delivered code); attempts or expiry constants changed; eligibility rule for non-sign-in types widened; cooldown skipped; the mail locale header ignored or an unsupported value not falling back; `error.message` rendered.

## T7. `auth-2fa`

_Scope refreshed in [`2026-12-22-two-factor-refresh.md`](../specs/2026-12-22-two-factor-refresh.md) (accepted 2026-12-22) and planned in [`2026-12-23-two-factor-sign-in.md`](2026-12-23-two-factor-sign-in.md)._

**Branch:** `feat/auth-2fa` · **Depends on:** T3 (and T4 or T5 present for the bypass tests) · **Versions:** new module `auth-2fa` `0.1.0`.

Manifest: `files: ["src/features/auth-2fa/**", "prisma/schema/auth-2fa.prisma", "src/app/[locale]/(auth)/two-factor/**"]`, `schemaRelations`: `{ "model": "User", "field": "twoFactor TwoFactor[]" }`, `{ "model": "User", "field": "twoFactorEnabled Boolean? @default(false) @map(\"two_factor_enabled\")" }`. `prisma/schema/auth-2fa.prisma`: `model TwoFactor { id String @id @default(cuid()); secret String; backupCodes String @map("backup_codes"); userId String @map("user_id"); verified Boolean? @default(true); failedVerificationCount Int? @default(0) @map("failed_verification_count"); lockedUntil DateTime? @map("locked_until"); user User @relation(fields: [userId], references: [id], onDelete: Cascade); @@index([secret]); @@index([userId]); @@map("two_factors") }` (T7 reconciles the field list with `plugins/two-factor/schema.mjs` of the installed version and with `prisma migrate dev --name auth_2fa`).

Seams under `src/features/auth-2fa/`:

- `module.ts` (`key: "auth-2fa"`, `routePrefixes: ["/two-factor"]`, `public: true`).
- `session-guard.ts`: `CHALLENGE_SESSION_PATHS: readonly string[]` = `["/sign-in/email", "/two-factor/verify-totp", "/two-factor/verify-otp", "/two-factor/verify-backup-code", "/admin/impersonate-user", "/sign-in/passkey"]`; `shouldRefuseSession(input: { twoFactorEnabled: boolean | null | undefined; path: string | undefined }): boolean` (`true` when `twoFactorEnabled === true` and the path is not in the list, including `undefined` path).
- `auth.ts`: `authPlugin = { ...twoFactor({ issuer: project.name, skipVerificationOnEnable: false }), init }` where `init` returns `{ options: { databaseHooks: { session: { create: { before: async (session, ctx) => { … } } } } } }`: loads the user through `ctx.context.internalAdapter.findUserById(session.userId)`, applies `shouldRefuseSession({ twoFactorEnabled: user.twoFactorEnabled, path: ctx?.path })`, throws `APIError("FORBIDDEN", { message: "Sign in with your password and authentication code", code: "SECOND_FACTOR_REQUIRED" })`. The composition must keep the library plugin's own `init` (none today) and `hooks`.
- `auth-client.ts`: `authClientPlugin = twoFactorClient({ twoFactorPage: "/two-factor" })` (T7 makes the target locale-aware: `onTwoFactorRedirect` pushing `/en/two-factor` for `en`).
- `slots.ts`: contribution on `account.sections` (`auth-2fa.settings`, priority 50) rendering `TwoFactorSettings` for `userId`.
- Components (client): `TwoFactorSettings` (status, enable form asking for the password, disable form asking for the password), `TotpSetup` (shows the `otpauth://` URI as text and a QR drawn client-side with a small dependency chosen in the task, the secret in a copyable field, then a code field calling `authClient.twoFactor.verifyTotp`), `BackupCodes` (shows ten codes once with a "copy" and "I saved them" confirmation, regenerate with password), `TwoFactorChallenge` (page component: code field, "use a backup code" toggle, calls `verifyTotp` or `verifyBackupCode`, then `router.push("/dashboard")`).
- Page `src/app/[locale]/(auth)/two-factor/page.tsx`: renders `TwoFactorChallenge` only.
- `i18n` (`auth-2fa`): `title` "Uwierzytelnianie dwuskładnikowe" / "Two-factor authentication"; `enable` "Włącz" / "Enable"; `disable` "Wyłącz" / "Disable"; `password` "Hasło" / "Password"; `scan` "Zeskanuj kod w aplikacji uwierzytelniającej albo wpisz klucz ręcznie." / "Scan the code in your authenticator app or enter the key manually."; `code` "Kod z aplikacji" / "Code from the app"; `verify` "Potwierdź" / "Confirm"; `backup-title` "Kody zapasowe" / "Backup codes"; `backup-warning` "Zapisz te kody w bezpiecznym miejscu. Każdy działa raz i nie zobaczysz ich ponownie." / "Store these codes safely. Each works once and you will not see them again."; `backup-saved` "Zapisałem kody" / "I saved the codes"; `use-backup-code` "Użyj kodu zapasowego" / "Use a backup code"; `challenge-title` "Podaj kod uwierzytelniający" / "Enter your authentication code"; `invalid-code` "Kod jest nieprawidłowy." / "The code is invalid."; `enabled-note` "Włączone. Logowanie bez hasła (Google, link, kod) jest wtedy niedostępne." / "Enabled. Passwordless sign-in (Google, link, code) is then unavailable."; `error-invalid-password` "Nieprawidłowe hasło." / "Incorrect password."; `error-locked` "Zbyt wiele prób. Spróbuj ponownie później." / "Too many attempts. Try again later."; `error-no-password` "Włączenie wymaga konta z hasłem." / "Enabling needs an account with a password."; `error-generic` "Coś poszło nie tak. Spróbuj ponownie." / "Something went wrong. Try again.". The components map `error.code` (names read from the installed plugin in the first test) to these keys, `error.message` is never rendered, and `SECOND_FACTOR_REQUIRED` is shown with `auth.error-second-factor`

### Behaviors

1. `shouldRefuseSession`: `{ twoFactorEnabled: true, path: "/magic-link/verify" }` → `true`; `"/callback/google"`, `"/sign-in/email-otp"`, `undefined`, `"/sign-in/anonymous"` → `true`; `"/sign-in/email"`, each `/two-factor/verify-*` path, `"/admin/impersonate-user"`, `"/sign-in/passkey"` → `false`; `{ twoFactorEnabled: false | null | undefined }` with any path → `false`.
2. Integration (real instance with the module plugin plus the library `magicLink`, `emailOTP` and the stub Google provider): password sign-in of a user with 2FA → response `{ twoFactorRedirect: true, twoFactorMethods: ["totp"] }`, no session row remains, a signed 2FA cookie set; `verify-totp` with a code computed from the known secret `GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ` at a fixed clock (RFC 6238 vector: at T = 59 s the 6-digit code is `287082`) → session exists; a wrong code three times → locked (`lockedUntil` set), the fourth with the right code refused; backup code works once, the second use refused; magic link verify, OTP sign-in and Google callback for that user → 403 `SECOND_FACTOR_REQUIRED`, no session row; the same three for a user without 2FA → sessions; an admin impersonating the 2FA user → session created (`impersonatedBy` set).
3. Enrolment: `/two-factor/enable` without the password → `400`; with a wrong password → `400`; correct → the response carries `totpURI` and ten `backupCodes`, `user.twoFactorEnabled` stays `false` until the first `verify-totp` succeeds (`skipVerificationOnEnable: false`); a user without a credential account cannot enrol (documented error).
4. Schema: `prisma migrate` creates `two_factors` and `users.two_factor_enabled` with default `false`; existing user rows read `false`; `twoFactor` rows cascade with the user; `npm run gato -- generate` leaves no diff and the `gato:relations` region of `prisma/schema/auth.prisma` contains the two lines.
5. A suspended 2FA user: `BANNED_USER` after the second factor, no session.
6. E2E (`core-auth`): enrol (reads the secret from the page, computes a TOTP with the test helper using the RFC vector check first), sign out, sign in with password, land on `/two-factor`, enter the code, reach `/dashboard`; the magic link of that user (if `auth-magic-link` is installed) shows `error-second-factor`.
7. Registry: module disabled → plugin and client plugin absent, the `User` column remains (documented).
8. Messages per locale: a wrong password on enable → pl "Nieprawidłowe hasło." / en "Incorrect password."; a locked code → pl "Zbyt wiele prób. Spróbuj ponownie później." / en "Too many attempts. Try again later."; a user without a credential account → pl "Włączenie wymaga konta z hasłem." / en "Enabling needs an account with a password."; a wrong challenge code → pl "Kod jest nieprawidłowy." / en "The code is invalid."; an unknown code → pl "Coś poszło nie tak. Spróbuj ponownie." / en "Something went wrong. Try again."; the API message "Sign in with your password and authentication code" is never rendered, `SECOND_FACTOR_REQUIRED` shows pl "Zaloguj się hasłem i kodem uwierzytelniającym." / en "Sign in with your password and authentication code."; `pl` and `en` files have identical key sets.

### Mutations to kill

the allowlist containing a passwordless path; `undefined` path treated as allowed; `twoFactorEnabled === true` weakened to truthy for `"false"`; impersonation removed from the list (breaks support) or the `/sign-in/email` entry removed (breaks the challenge); `skipVerificationOnEnable` true; guard not run for a user loaded from stale data.

## T8. `auth-passkey`

**Branch:** `feat/auth-passkey` · **Depends on:** T7 · **Versions:** new module `auth-passkey` `0.1.0` · **Spec:** D20, Q6.

First commit reads the installed `@better-auth/passkey` (added to the manifest `dependencies`, exact version) and fixes the Prisma model and the plugin options from its schema, then updates this task before any test is written. Seams under `src/features/auth-passkey/`: `module.ts`, `env.ts` (`PASSKEY_RP_ID` optional, `blankAsUndefined`; manifest env `example: ""`), `rp.ts` (`resolveRpId(appUrl: string, override: string | undefined): string` = override, else the hostname of `appUrl`), `auth.ts` (`passkey({ rpID, rpName: project.name, registration: { requireSession: true }, authenticatorSelection: { userVerification: "required" } })`), `auth-client.ts` (`passkeyClient()`), `slots.ts` (`auth.methods` button priority 150, `account.sections` manager), `components/{passkey-button,passkey-manager}.tsx`, `prisma/schema/auth-passkey.prisma` plus a `schemaRelations` line for `User`, i18n `sign-in-with-passkey` "Zaloguj się kluczem dostępu" / "Sign in with a passkey", `add` "Dodaj klucz dostępu" / "Add a passkey", `name-label` "Nazwa klucza" / "Passkey name", `delete` "Usuń" / "Delete", `unsupported` "Ta przeglądarka nie obsługuje kluczy dostępu." / "This browser does not support passkeys.", `error-failed` "Nie udało się użyć klucza dostępu." / "Could not use the passkey." (any passkey error; `error.message` is never rendered).

### Behaviors

1. `resolveRpId("https://app.example.com/x", undefined)` → `"app.example.com"`; `("http://localhost:3000", undefined)` → `"localhost"`; with override `"example.com"` → `"example.com"`; an override that is not a suffix of the app host → throws at startup ("PASSKEY_RP_ID must be the app host or a parent domain").
2. Integration (WebAuthn assertions faked with the package's test helpers or a software authenticator library chosen in the task): an assertion whose authenticator data lacks the user-verified flag is rejected and creates no session (T8 confirms the installed plugin enforces `userVerification: "required"` on authentication, not only on registration; if it does not, the module adds a `before` hook on `/sign-in/passkey` or the passkey sign-in is not allowed to satisfy the D21 guard); `add-passkey` without a session → 401; a signed-in user adds one; sign-in with it creates a session; `registration.requireSession` stays `true` (a request creating a user is refused); the gate (T1) sees no creation path for passkeys, and the classification test lists every `/passkey/*` path as non-creating; a suspended user → `BANNED_USER`; for a 2FA user the passkey sign-in is allowed by `CHALLENGE_SESSION_PATHS`.
2b. Messages per locale: the button, `add`, `name-label`, `delete` and `unsupported` render their `pl` and `en` literals above; a failed sign-in shows pl "Nie udało się użyć klucza dostępu." / en "Could not use the passkey."; key sets identical.
3. E2E with a Chromium virtual authenticator (Playwright CDP `WebAuthn.addVirtualAuthenticator`): add, sign out, sign in with the passkey; delete.

### Mutations to kill

`requireSession` false; `resolveRpId` accepting an unrelated domain; rpID taken from the request.

## T9. End to end, documentation and release

**Branch:** `docs/auth-methods-release` · **Depends on:** T1 to T8 merged · **Versions:** none (docs); a core patch only if a literal changes.

- `e2e/auth-methods.spec.ts` (guarded per module by `existsSync("src/features/<key>")`): the invite-only refusal matrix for every installed method runs on `core-auth` only (`AUTH_PUBLIC_SIGNUP=false`); `multi-org` (`AUTH_PUBLIC_SIGNUP=true`) runs the public cases (an uninvited new address signs up and gets its own organization); the magic link and OTP flows with `getLastMail`; the Google redirect; the 2FA flow; the passkey flow; behaviors of T3 to T8 that need a browser and are not yet covered. Expected values are literals.
- Docs in the repository: ADR-83 and ADR-84 (next free numbers at merge; `docs/adrs/README.md` rows), amend ADR-68 (new slot `auth.methods`), two lessons in `docs/lessons.md`, `docs/self-hosting.md` env table rows for the new variables, the `gato-extend` skill's list of extension points (`.agents/skills/gato-extend/SKILL.md`: add `socialProviderPlugin` and `auth.methods`), `EXTENSION_POINTS.md` regenerated.
- Release note text (spec section 11) in the release PR body.
- Docs-site page list for the milestone PR to `gatojs-docs`: concept "auth and roles" (the gate, default deny), one page per module (Google console setup with the redirect URI `{APP_URL}/api/auth/callback/google`, env table, invite-only behaviour, multi-org behaviour), guide "build a sign-in method module" (`socialProviderPlugin`, `auth.methods`, the classification list), the upgrade note for better-auth bumps, FAQ "why 2FA blocks passwordless sign-in".
- Check list: `npm run gato -- doctor --files`, `npm run verify`, `npm run test:integration`, `npm run test:e2e`, `npm run test:mutation:gate`.

### Behaviors

1. With every module installed the invite-only matrix passes on `core-auth` and the public cases on `multi-org`; with only `auth-google` installed the other specs are skipped, not failed.
2. A project created without any method module has no new env variables, tables or UI (`auth.methods` renders nothing).
3. `npm run gato -- generate` leaves no diff; docs link check passes.
4. Language: on `core-auth` the uninvited sign-up refusal reads "Rejestracja jest wyłączona." on `/sign-up` and "Sign-up is disabled." on `/en/sign-up`; the magic link mail requested from `/en/sign-in` has the subject "Sign in" and the English body, requested from `/sign-in` the subject "Zaloguj się" (read with `getLastMail`); the notice after submitting reads the same text for an invited and an uninvited address in each locale ("Jeśli ten adres może się zalogować, link jest już w drodze." / "If this address can sign in, a link is on its way.").

## Decisions to flag for Patryk

- Q12 (plugin-init helper instead of a generated `authOptions` registry) rests on the spike in T2; the plan changes shape if it fails.
- Q11 (2FA users lose passwordless methods) is a product trade-off; the alternative is a bypass.
- Q4 (no mandatory 2FA for admins in v1).
- Q1 (first social sign-in allowed for an invited verified email) and the generic-error policy (Q10).
- Passkeys (T8) are last and may slip; nothing else depends on them.
- The `core` minor bumps (T2, T3) and ADR numbers 83 and 84 are taken at merge.
- Messages are translated in `pl` and `en` from the start (owner decision, spec D24, Q16): the client translates by `error.code`, mail uses a locale hint plus `createTranslator`. Unverified until T4 to T6 run: the `?error=` value after a refused creation, ban or second factor, and whether `sendVerificationOTP` receives the request. The API `message` texts of the gate and the second-factor guard stay fixed API strings, not UI strings.

## Later (not planned)

Membership repair after a failed `after` hook (Q14); GitHub, Microsoft and Apple modules over `socialProviderPlugin`; mandatory 2FA for admins and a nag on the dashboard; challenge flows for passwordless methods (Q11 option C) and 2FA enrolment without a password; `emailAndPassword` off per project (Q8); database-backed rate limit (Q13); encrypting provider tokens when a module needs them (Q15); translating the existing mail templates in `src/app/emails/*` and the core texts (repository-wide, ClickUp 86bd8mrdy); an organization-level sign-in policy.
