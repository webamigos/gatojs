# Plan 1 (core): an audit of the tests with adversarial methods

Date: 2026-10-27. Commit: `50a4d9e` (branch `refactor/app-url`). The methods come from
`2026-10-27-adversarial-testing-research.md`.
The audit ran in a temporary worktree (detached HEAD). No code, tests or dependencies were changed in the repo.
The worktree was removed.

## What was run

1. **Stryker 10.1.1** with `vitest-runner` and `typescript-checker`. Mutations covered the logic without UI components:
   `src/shared/lib/**`, `src/shared/utils/**`, `src/features/**/services/**`, `src/features/**/contracts/**`,
   `src/i18n/**`, `src/app/api/**` and `scripts/lib/**`. The files `prisma.ts` and `logger.ts` were excluded.
   One run took about 12 minutes on 8 cores.
2. **fast-check and hostile-input tests**: 15 tests on pure functions (slug, i18n merge, CLI regions,
   `readBodyString`, `canAccessModule`, the env schema). The expected values were taken from the specification, not from the code.
3. **Manual analysis of bypasses** of the single-org guard in better-auth: URL variants and the completeness of the endpoint list.

The baseline is 236 passing tests in 38 files.

## Stryker result

| | |
|---|---|
| Mutants | 996 (426 rejected by TS) |
| Killed | 409 |
| Survived | 125 |
| No coverage | 36 |
| **Mutation score** | **71.75%** (76.59% in covered code) |

Files with a 100% score: `permissions.ts`, `require-module-access.ts`, `roles.ts`, `merge-messages.ts`,
`member-commands.ts`, `organization-commands.ts`, `change-password-command.ts`, `signup-policy.ts`,
`user-account-queries.ts`.

Weakest files: `organization-queries.ts` (0%), `helpers.ts` (0%), `error-handling.ts` (29%),
`mailer.ts` (38%), `single-org-guard.ts` (44%), `invite-user-command.ts` (54%), `auth.schemas.ts` (61%),
`org-context.ts` (64%).

## Findings — gaps in the tests (the code may be correct, but nothing guards it)

Ordered by risk.

### W1 [high] The admin role check in `getAdminUserOrNull` has no test at all
`src/shared/lib/auth/helpers.ts:28`. The mutant `user.role === ADMIN ? user : null` → `true` has
**no coverage**. `invite-user-command` and `user-account-queries` use this function, and their tests mock
`helpers`. As a result, a regression in which every signed-in user invites others and sees the list of
users passes all tests. This is the "over-mocking" pattern from the research report.
**Test to add:** a test of `getAdminUserOrNull` with a session `role: "user"` → `null`, with `role: "admin"` → user;
in `invite-user-command`, a mock at the level of `auth.api.getSession`, not of the whole `helpers`.

### W2 [high] Single-org guard: 13 of 15 paths can be removed without a red test
`src/shared/lib/auth/single-org-guard.ts:5-19`. Removing, among others, `/organization/update-member-role`,
`/organization/delete`, `/organization/update`, `/organization/cancel-invitation` and the role/team paths survives.
The tests check only `invite-member` and `remove-member`. Removing `update-member-role` would let
an organization admin (not a global one) change roles in single-org mode.
**Test to add:** `it.each` over the whole list and a completeness test. The completeness test enumerates
the mutating endpoints from `organization({ teams, dynamicAccessControl }).endpoints` and requires every one
outside the list allowed for a user (`accept-invitation`, `reject-invitation`, `leave`, `set-active`,
`set-active-team`, `check-slug`, `has-permission`) to be in the guard. Such a test will catch a new endpoint after
a better-auth update.
*Checked, not a hole:* the hook gets `ctx.path = endpoint.path` (`better-auth/dist/api/dispatch.mjs`),
not the raw URL. Variants with a slash or encoding don't bypass the guard. Today the list covers all
administrative better-auth endpoints.

### W3 [high] An invitation could be issued already expired
`src/features/users/services/commands/invite-user-command.ts:56` and `:18`. The mutants `Date.now() - TTL` and
`48 / 60` (TTL ≈ 0) survive. The tests don't check `expiresAt`.
**Test to add:** frozen time (`vi.useFakeTimers`) and the assertion `expiresAt === now + 48h` as a literal.

### W4 [medium] Refreshing the session while bypassing the cookie cache has no test
`src/shared/lib/auth/org-context.ts:25`. This is a fix with a `WHY` comment, and removing it survives.
That breaks the rule "bugfix = a test that fails without the fix".
**Test to add:** the first `getSession` returns a session without `activeOrganizationId`, and the second (with
`disableCookieCache`) returns a session with the organization → the context has the organization.

### W5 [low] The `readBodyString` contract for an empty string has no test
`src/features/auth/services/signup-gate.ts:9`. The mutant `value !== ""` → `true` survives (the first version
of the report wrongly talked about non-strings, which the `enforceSignupPolicy` tests already cover). Today the callers
treat `""` as no value, so the mutant is equivalent in use; the test guards the function's contract
in case of a new caller.

### W6 [medium] Env schema in production: no test of a valid configuration
`src/shared/lib/env.ts:42`. The mutant "production always rejected" survives, because no test parses
a valid production env. `optionalString` (`"" → undefined`) from line 10 also survives: an empty
`SMTP_URL=` in `.env` is not tested.

### W7 [low] No coverage for the rest
- `organization-queries.ts`: the `status: "pending"` filter and the sorting have no test. The member list could
  show accepted and cancelled invitations.
- `auth/index.ts`: `session.create.before` (the default active organization), `acceptUrl` in
  `sendInvitationEmail` (trimming `/`) and `adminRoles`. The first of these was already on the deferred list.
- `signup-membership-context.ts`: validation of the context.
- `mailer.ts` (38%) and `error-handling.ts` (29%).
- `canAccessPath`/`moduleForPath` are tested, but unused in production code (dead code).

## Findings — behavior that doesn't match the expectation (property and hostile tests)

| # | Function | Input | Result | Assessment |
|---|---|---|---|---|
| P1 | `coreEnvSchema` | `MULTI_ORG=TRUE` (also `1`, `yes`, ` true`) | silently `false` | **medium**: a typo in Railway turns off multi-org mode without an error. Better `z.enum(["true","false"])` or an error. |
| P2 | `coreEnvSchema` | `APP_URL=localhost:3000` | accepted | **medium**: links in emails (`acceptUrl`, reset) will be broken. Better `z.url()`. |
| P3 | `coreEnvSchema` | production, `BETTER_AUTH_SECRET` = 32 spaces | accepted | low: `.trim()` before `min(32)`. |
| P4 | `replaceRegion` | body contains `wa:modules:end` | the next `generate` throws "uszkodzony region" ("damaged region") | low: validate the body or report the error already on write. |
| P5 | `replaceRegion` | a file with CRLF | inserted lines with `\n`, so mixed line endings | low: affects clients on Windows. |
| P6 | `mergeMessages` | a module with the key `constructor` / `toString` / `__proto__` | a false "Kolizja namespace i18n" ("i18n namespace collision") (`key in merged` sees the prototype) | low: `Object.hasOwn(merged, key)`. Prototype pollution does not occur. |
| P7 | `slugifyOrganizationName` | a name 5000 characters long | a slug 5009 characters long | low: trim the base (e.g. 60 characters). |

Passed (no problem): the slug always matches `^[a-z0-9]+(-[a-z0-9]+)*-[0-9a-f]{8}$` for any
Unicode, Polish characters are transliterated, two slugs of the same name don't repeat, `replaceRegion`
is idempotent and keeps the text outside the region, `readBodyString` ignores prototype keys,
`canAccessModule` satisfies both access invariants (no role → no access; `adminOnly` only through
`multiOrgRoles` in MULTI_ORG).

## Conclusions for the process

- The plan 1 tests are strong where pure functions were tested without mocks (`permissions`, `roles`, commands).
  They are weak where a test mocks the module that contains the security rule (W1), or tests two
  examples from a list (W2). Only mutation testing detects both classes, and the reviewer didn't notice them.
- All high findings are gaps in the tests, not confirmed bugs in the code. The code works today,
  but a regression will pass `verify`.
- The recommendation from the research report is confirmed: add `npm run test:mutation` (incremental) for
  the reviewer and `@fast-check/vitest` for parsers.

## Artifacts (outside the repo, the session scratchpad)

- Stryker HTML report: `/private/tmp/claude-501/-Users-<user>-Documents-WebAmigos-wa-kit/eb79e20d-69f0-4200-9dec-92a9df3ce9ca/scratchpad/out/mutation.html`
- List of surviving mutants: `/private/tmp/claude-501/-Users-<user>-Documents-WebAmigos-wa-kit/eb79e20d-69f0-4200-9dec-92a9df3ce9ca/scratchpad/out/survivors.txt`
- Stryker configuration: `/private/tmp/claude-501/-Users-<user>-Documents-WebAmigos-wa-kit/eb79e20d-69f0-4200-9dec-92a9df3ce9ca/scratchpad/out/stryker.config.json`
- Property/hostile tests: `/private/tmp/claude-501/-Users-<user>-Documents-WebAmigos-wa-kit/eb79e20d-69f0-4200-9dec-92a9df3ce9ca/scratchpad/adversarial.probe.test.ts`

Note: Stryker requires installation with npm 11 (npm 10.9 throws `Cannot read properties of null (reading 'edgesOut')`, as in R11).

## Closing W1–W6 (2026-10-27)

Added tests:
- W1: `src/shared/lib/auth/__tests__/helpers.test.ts` (new). Tests `getAdminUserOrNull` on the real module with a mock of `auth.api.getSession`.
- W2: `single-org-guard.test.ts`. The completeness test enumerates the mutating endpoints from `organization({ teams, dynamicAccessControl })`,
  every one outside the self-service list must require a global admin; plus `assertGlobalAdmin` (403 and the message).
- W3: `invite-user-command.test.ts`, `expiresAt` with frozen time = +48 h (a literal).
- W4: `org-context.test.ts`, active organization in the cache → one session read; no session → one read.
- W5: `signup-gate.test.ts`, `readBodyString` for `""`, non-strings and prototype keys.
- W6: `env.test.ts`, a valid production env passes; optional variables with a value keep it.

Verification: Stryker on 6 source files in a temporary worktree with the new tests. All the named
mutants are killed: `helpers.ts` 0% → 100%, `single-org-guard.ts` 44% → 100%, `invite-user-command.ts`
(L18, L56), `org-context.ts` (L25), `signup-gate.ts` (L9), `env.ts` (L10, L42). The combined score of these files
is 83.01%. The surviving mutants that remain are message and log texts, `select: { id: true }`
(an equivalent mutant) and the fallback `?? "Nieprawidłowe dane"`; they are outside the scope of W1–W6.
`npm run verify` passes: 303 app tests, 22 CLI tests, 13 hook tests.
