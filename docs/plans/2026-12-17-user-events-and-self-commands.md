# User-level events and `access: "self"` commands: plan

Spec: [`2026-12-17-user-events-and-self-commands.md`](../specs/2026-12-17-user-events-and-self-commands.md) (ADR 101 proposed; decided by the owner on 2026-12-17: D1 to D19 as recommended, except open question 4 = (c): all `users.*` admin events about a person move to user scope now, together with `users.role-changed`; added D19: a password change while signed in revokes the other sessions). Amended on 2026-12-19 by the owner's decision on the webhooks spec (open question 2): task T1b, the transactional emit, joins this plan right after T1. Base: `origin/main` at `df06c0db` (GatoJS 0.118.0, core 0.73.0, `audit-logs` 0.9.0, `packages/gato-cli` 0.34.0, `create-gato-app` 0.5.1, `gatoFormat` 20, better-auth 1.7.30, latest ADR 100). Task mode: strict (the GatoJS repository has `gato/gato.json`).

Integration branch: `feat/user-events`, created from `origin/main` before T1. Tasks T1 to T9 (including T1b) are one branch and one PR each into it; versions are bumped once, in T10. T0 is a security fix that goes straight to `main` (it does not wait for the rest, spec D14).

## Who this plan is for

A developer joining in January 2027 should be able to take any task below without reading the rest of the repository first. Read in this order: the spec section "GatoJS terms used here" (definitions of organization context, domain event, subscriber, command, command hook, service mode, impersonation, audit sink, better-auth path hook), then `AGENTS.md` ("Data and organizations", "Tests that try to break the code"), then the task. Every task names its files, its spec decisions, what "done" means and how to check it yourself.

What the feature does, in three lines: today every event and every audit row belongs to an organization, so a change that belongs to a person (renaming yourself, changing your password, an admin changing someone's global role) has nowhere to go. This plan adds a user scope to the event bus, an account audit trail read by global admins, and a fourth command access mode, `access: "self"`, for actions on your own account. It also puts server-side limits on `name` and `image`.

## Verified on `origin/main` at `df06c0db`

What changed since the spec's base `5419b03f`, and what the plan relies on. Each line was checked in the code named.

| Claim                                                                                                                                                                                                                                                                                                                                                                                                                       | Status          | Evidence                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D19 already shipped: `changePasswordCommand` sends `revokeOtherSessions: true`                                                                                                                                                                                                                                                                                                                                              | verified (#481) | `src/features/auth/services/commands/change-password-command.ts`                                                                                                                           |
| D15 already shipped: `/admin/update-user` is in `CLOSED_ADMIN_PATHS`                                                                                                                                                                                                                                                                                                                                                        | verified (#469) | `src/shared/lib/auth/admin-access.ts` (`CLOSED_ADMIN_PATHS`)                                                                                                                               |
| D14 (name and image limits) not started: no `user-profile-rules.ts`, no profile plugin; account form 1 to 100, invite 1 to 200, sign-up `min(1)` only                                                                                                                                                                                                                                                                       | verified        | `src/shared/lib/auth/` listing; `src/features/account/contracts/account.schemas.ts`; `src/features/users/contracts/user-account.schemas.ts`; `src/features/auth/contracts/auth.schemas.ts` |
| Event bus unchanged since the spec: `EventOrigin.organizationId: string`, `DomainEvent.organizationId: string`, no `scope`; `schemaProblems` refuses `organizationId` in a payload                                                                                                                                                                                                                                          | verified        | `src/shared/lib/events/define-events.ts`, `event-bus.ts`                                                                                                                                   |
| `CommandAccess` is `"member" \| "module" \| "global-admin"`; `runCommand` emits every recorded event with `eventOrigin(context)`                                                                                                                                                                                                                                                                                            | verified        | `src/shared/lib/commands/define-command.ts`, `run-command.ts` (`execute`)                                                                                                                  |
| `users.set-role` declares no `events` and emits nothing; the five other admin commands emit `users.banned`, `users.unbanned`, `users.removed`, `users.sessions-revoked`, `users.password-reset-sent` with an organization origin                                                                                                                                                                                            | verified        | `src/features/users/services/commands/*-command.ts`                                                                                                                                        |
| **Correction to spec D5 and D7.** The organization audit rows for those five events are not written by the commands through `trackAudit`; they are written by `audit-logs` subscribers that copy `event.organizationId` (`audit-logs.user-suspended`, `-user-unsuspended`, `-user-sessions-revoked`, `-user-removed`, `-user-password-reset-sent`). There is no `trackAudit` call in `src/features/users/`. Open question 1 | verified        | `src/features/audit-logs/services/organization-audit-subscribers.ts`; `grep trackAudit src/features/users` is empty                                                                        |
| `account` module declares no `commands`; `updateAccountNameCommand` is a hand-written server action that reads the cookie-cached session                                                                                                                                                                                                                                                                                    | verified        | `src/features/account/module.ts`, `services/commands/update-account-name-command.ts`                                                                                                       |
| No client code calls `authClient.updateUser`; the only caller of `/update-user` is the account action (server side)                                                                                                                                                                                                                                                                                                         | verified        | `grep updateUser src e2e`                                                                                                                                                                  |
| better-auth runs `emailAndPassword.onPasswordReset({ user }, request)` after a successful `/reset-password`, also for the welcome set-password link (it is a reset token)                                                                                                                                                                                                                                                   | verified        | `node_modules/better-auth/dist/api/routes/password.mjs:170`; `src/shared/lib/auth/welcome-set-password.ts`                                                                                 |
| `/update-user` splits `{ name, image, ...rest }` and writes only the `rest` keys that `parseUserInput(options, rest, "update")` accepts                                                                                                                                                                                                                                                                                     | verified        | `node_modules/better-auth/dist/api/routes/update-user.mjs:51-66`                                                                                                                           |
| The architecture list of Prisma methods that write a row is `create`, `createMany`, `createManyAndReturn`, `update`, `updateMany`, `upsert`, `delete` (plus their `AndReturn` variants)                                                                                                                                                                                                                                     | verified        | `src/__tests__/architecture/only-owners-write-the-user-model.test.ts` (`USER_WRITE_METHODS`)                                                                                               |
| Migrations are not committed in the GatoJS repository (`prisma/migrations/.gitignore` ignores everything); a model change is a schema edit plus `schemaRelations` in the module manifest                                                                                                                                                                                                                                    | verified        | `prisma/migrations/.gitignore`, `gato/modules/audit-logs.json`                                                                                                                             |
| A `gatoFormat` bump needs `gato-cli`: `assertSupportedGatoFormat` refuses a format missing from `SUPPORTED_GATO_FORMATS`. Spec D17 says "no `gato-cli` change"; that cannot hold. Open question 3                                                                                                                                                                                                                           | verified        | `packages/gato-cli/src/source/format.ts`; `gato/CLAUDE.md` (format rule)                                                                                                                   |
| ADR 101 is free and reserved by this spec; ADR 102 is reserved by the mail transports spec, ADR 103 and 104 by the DX 5 spec                                                                                                                                                                                                                                                                                                | verified        | `docs/adrs/` (latest 100); `docs/specs/2026-12-17-mail-transports.md` line 5; `docs/specs/2026-12-17-dx5-auth-customization.md` line 61                                                    |
| `src/features/account/services/` is not on the mutation gate's `critical` list; every other directory this plan touches with logic is                                                                                                                                                                                                                                                                                       | verified        | `mutation-gate.json`                                                                                                                                                                       |
| (T1b, checked at `a90a1618` on 2026-12-19) A queued subscriber's outbox insert happens after the operation's transaction; `emitEvent` takes no `tx`; of the emitting commands only `api-keys.create`, `users.ban`, `users.remove` and `users.set-role` (through `account-write.ts`) write in their own `prisma.$transaction`                                                                                                | verified        | `src/shared/lib/commands/run-command.ts`, `src/shared/lib/events/emit-event.ts`, `api-key-commands.ts`, `src/features/users/services/commands/account-write.ts`; ADR-74 Consequences       |

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked (`.gato/phase` = `implement` in its worktree).
3. `test-reviewer` runs its checklist, then `npm run test:mutation:task -- <task files>`; every surviving mutant in changed lines is killed or justified. Auth, users, events, commands and audit are security logic: no gaps, only equivalent mutants and log text may stay, with an `allowed` entry a human approves.
4. Gates, as listed in each task.

Rules for every task:

- Expected values are literals typed in the test: event envelopes, payloads, audit rows, error codes and messages. Never the output of `userEventOrigin`, `profileProblems`, `writtenUserFields` or another production function.
- Every task that touches data has an isolation case: two organizations, and a write in one leaves the other's rows untouched; account rows never appear in an organization's audit view.
- Boundaries get negative cases: no session, another organization, too low a role, impersonation, a failing dependency (a throwing subscriber or sink).
- Integration tests use their own containers: set `INTEGRATION_DATABASE_URL` (and `INTEGRATION_REDIS_URL` where jobs run) explicitly, never the default.
- Events and audit rows carry ids and field names, never a profile value or a secret. A test asserts the absence of the value (`"Anna"` does not appear in the payload, the job payload or the log entry).

## Messages and locale

GatoJS declares `pl` and `en`. Every key below lands with both texts in the task named.

| Key                                          | pl                                                                                   | en                                                                                 | Task |
| -------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ---- |
| `core.auth-errors.invalid-name`              | Imię i nazwisko musi mieć od 1 do 100 znaków i nie może zawierać znaków sterujących. | The name must be 1 to 100 characters long and must not contain control characters. | T0   |
| `core.auth-errors.invalid-image`             | Zdjęcie musi być adresem https:// o długości najwyżej 2048 znaków.                   | The image must be an https:// address of at most 2048 characters.                  | T0   |
| `auth.error-name-too-long`                   | Imię i nazwisko może mieć najwyżej 100 znaków                                        | Use at most 100 characters for your name                                           | T0   |
| `users.error-name-too-long`                  | Imię i nazwisko może mieć najwyżej 100 znaków                                        | Use at most 100 characters for the name                                            | T0   |
| `devtools` event rejection `scope-mismatch`  | Zdarzenie wysłano z pochodzeniem o niewłaściwym zakresie                             | The event was emitted with an origin of the wrong scope                            | T1   |
| `core.auth-errors.account-page-only`         | Tę zmianę można wprowadzić tylko na stronie konta.                                   | This change is only available on the account page.                                 | T7   |
| `audit-logs.action-account-profile-updated`  | Zaktualizowano profil                                                                | Profile updated                                                                    | T4   |
| `audit-logs.action-account-password-changed` | Zmieniono hasło                                                                      | Password changed                                                                   | T4   |
| `audit-logs.action-user-role-changed`        | Zmieniono rolę globalną                                                              | Global role changed                                                                | T4   |
| `audit-logs.tab-organization`                | Organizacja                                                                          | Organization                                                                       | T5   |
| `audit-logs.tab-accounts`                    | Konta                                                                                | Accounts                                                                           | T5   |
| `audit-logs.accounts-description`            | Zmiany kont użytkowników w całej aplikacji. Widoczne dla administratorów globalnych. | Changes to user accounts across the app. Visible to global administrators.         | T5   |
| `audit-logs.accounts-empty`                  | Brak zmian kont                                                                      | No account changes yet                                                             | T5   |
| `audit-logs.col-subject`                     | Użytkownik                                                                           | User                                                                               | T5   |
| `audit-logs.detail-fields`                   | Zmienione pola                                                                       | Changed fields                                                                     | T5   |
| `audit-logs.password-method-change`          | Zmiana hasła                                                                         | Password change                                                                    | T5   |
| `audit-logs.password-method-reset`           | Link resetujący                                                                      | Reset link                                                                         | T5   |

The devtools key lives in `src/features/devtools/client/messages/{pl,en}.json` next to `invalid-payload`. The `user.suspended`, `user.unsuspended`, `user.sessions_revoked`, `user.password_reset_sent` and `user.removed` labels already exist (`src/features/audit-logs/i18n/{pl,en}.json`) and are reused for account rows. The existing `audit-logs.impersonated-by` ("as {target}, by {actor}") is reused for account rows made while impersonating.

## Decisions this plan makes

Small choices the spec left to the plan. Each is cheap to reverse in review.

1. **Per-event origin moves from T6 to T1.** The spec's T3 waited for T6 because `runCommand` builds the event origin. T1 makes `runCommand` choose the origin by the event's scope (`eventScope(name)`), so T3 (users events) and T6 (self commands) run in parallel after T1 and T1b.
2. **The three new events are declared in T1**, with their `extension-points.json` entries; nothing emits them until T2 and T3. Adding a declared, unemitted event is additive.
3. **Name length is the JavaScript string length** (UTF-16 code units), the same as Zod `max(100)` on the forms, so a form and the server never disagree.
4. **The edge trims `name`** (`profileRulesPlugin`'s database hooks return the trimmed name); the Prisma backstop only checks and never rewrites.
5. **The Prisma backstop covers every write that can set a field**: `create`, `createMany`, `createManyAndReturn`, `update`, `updateMany`, `updateManyAndReturn`, `upsert` (the spec named four), Prisma's `{ set: value }` form, and nested writes that reach `User` through a relation of another model (`prisma.session.update({ data: { user: { update: { name } } } })`). Prisma query extensions see only the top-level model, so the extension hooks every model's write operations and walks the relation fields of `data`.
6. **Closed HTTP `/update-user` refuses with code `ACCOUNT_PAGE_ONLY`** (403), mapped to `core.auth-errors.account-page-only`.
7. **Account row retention is its own `system` job**, `audit-logs.prune-accounts`, enqueued once by the existing `audit-logs.prune-dispatch`; it logs the deleted count and writes no audit row (an organization pruning row has an organization to live in; an account pruning row has no subject).
8. **The welcome set-password link reports `method: "reset"`**: it is a reset token in better-auth, and a third method would be a contract nobody asked for.
9. **The Accounts tab is hidden** for anyone who is not a global admin; `?tab=accounts` then falls back to the organization view (no 404 that would reveal the feature).
10. **`src/features/account/services/` joins `critical`** in `mutation-gate.json` (T7): the first self command is security code. Adding a critical path only makes the gate stricter.
11. **The bus rejects a scope mismatch with a dev console entry** (`rejected: "scope-mismatch"`), like `invalid-payload` today.
12. **Each emit of a user event gets its own queued job.** The default queued `jobKey` hashes the event name, the subscriber id and the payload, and the job id stays taken while BullMQ keeps the job (completed jobs included). Two identical changes (`{ userId, fields: ["name"] }` twice) would then share one job and the second would be dropped. For user events the default key hashes the event name, the subscriber id and a per-emit id (`randomUUID()` once per `emit` call). A subscriber's own `jobKey` still wins. Organization events keep today's payload key (unchanged behavior, out of scope here). The webhooks plan (its T1) later makes this per-emit id the public `event.id`; the behavior stays the same.
13. **The transactional emit is T1b** (owner decision 2026-12-19, webhooks spec open question 2): after T1 because it extends the scoped `emit`, before T2, T3 and T6 because T3's commands pass `tx` from the start and T6 edits the same `run-command.ts` recorder. Edge emitters (T2) cannot pass `tx`; the limitation is written down in T1b.

## Overlaps

### DX 5 auth customization (`docs/specs/2026-12-17-dx5-auth-customization.md`, ADR 103 and 104)

| File or contract                                       | DX 5                                                                                                                                       | This plan                                                                                                                                                         | How to land both                                                                                                                                                                     |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/shared/lib/auth/index.ts`                         | `socialProviders`, `account.accountLinking`, `onAPIError`, password and session options (T3, T5); sign-up gate on every creation path (T1) | `profileRulesPlugin` in `plugins`, rules in its `databaseHooks` (T0, shipped in #511); `onPasswordReset` (T2); HTTP `/update-user` refusal in `hooks.before` (T7) | Small, separate hunks. Whoever lands second rebases; T0 lands first because it is on `main` now                                                                                      |
| User creation from a social provider                   | `mapProfileToUser` builds `name` and `image` from the provider profile (T5)                                                                | The Prisma backstop refuses a `name` over 100 characters or with control characters, and a non-https `image`, on `user.create` (T0)                               | Open question 4: DX 5 must normalize the profile (trim, strip control characters, cut to 100, `image` to `null` unless a valid https URL) or a long provider name makes sign-in fail |
| `/sign-up/email` `before` hooks                        | sign-up field validation after the gate (D16)                                                                                              | `profileRulesPlugin` checks the final `name` in `databaseHooks.user.create/update.before`, after every module hook (T0)                                           | Both refuse with their own codes; order is irrelevant (each checks a different key)                                                                                                  |
| `src/features/auth/contracts/auth.schemas.ts`          | password `{min}` from config in five schemas (T3)                                                                                          | `signUpSchema.name` uses `userNameSchema` (T0)                                                                                                                    | One-line conflict at most                                                                                                                                                            |
| Account page `src/app/[locale]/(app)/account/page.tsx` | "Sign-in methods" section (T9)                                                                                                             | not edited (T7 keeps `account-name-form.tsx` and the page unchanged)                                                                                              | None                                                                                                                                                                                 |
| `/update-user`                                         | lists it in the cookie-cache bound (D19 text)                                                                                              | refused over HTTP (T7); server calls from the self command still work                                                                                             | The DX 5 test that sends `POST /update-user` with a stale cookie (its T3) must expect `ACCOUNT_PAGE_ONLY` or use another endpoint once T7 is on `main`                               |
| `src/shared/lib/auth/impersonation-block.ts`           | adds `/sign-in/social` and the `/callback/` prefix (D13)                                                                                   | not edited                                                                                                                                                        | None                                                                                                                                                                                 |
| `src/shared/lib/events/core-events.ts`                 | may touch `auth.signed-up`                                                                                                                 | new events and `userEvent()` marks (T1, T3)                                                                                                                       | Separate keys                                                                                                                                                                        |
| `gatoFormat`, core minor, `gato-cli`                   | `gatoFormat` bump for sign-up field file kinds (T10), core minor, `gato-cli` minor                                                         | `gatoFormat` bump, core minor, `gato-cli` minor (T10)                                                                                                             | Whoever releases first takes 21 and 0.74.0; the other takes the next free values. Never two features in one format number                                                            |

### Webhooks module (`docs/specs/2026-12-19-webhooks-module.md`, ADR 106)

| File or contract                                                | Webhooks                                                                                    | This plan                                                     | How to land both                                                                         |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `src/shared/lib/events/event-bus.ts`, `emit-event.ts`           | event `id` and `occurredAt` on the envelope (webhooks T1); reuses decision 12's per-emit id | scope (T1), `emit(..., { tx })` and `afterCommit` (T1b)       | Webhooks starts after this plan's release; T1b is its prerequisite, so no parallel edits |
| `api-keys`, `uploads`, `organizations.update-timezone` commands | `"webhook": true` on their events, queued fan-out subscribers                               | the commands pass `tx` (T1b)                                  | This plan first; webhooks only adds catalog flags                                        |
| ADR-61                                                          | "Amendment: event identity and webhook events" (webhooks T9)                                | "Amendment: transactional emit" (T1b); ADR-74 amendment (T1b) | Separate sections; the webhooks one follows this plan's                                  |

### Mail transports (`docs/specs/2026-12-17-mail-transports.md`, ADR 102)

| File or contract                     | Mail                                                                                                  | This plan                                          | How to land both                                                                                                                                   |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gatoFormat`, core minor, `gato-cli` | `mail-transport.ts` file kind, `gatoFormat` bump, `gato-cli` minor (T3)                               | `gatoFormat` bump, `gato-cli` minor (T10)          | As above: next free values at release time                                                                                                         |
| `src/shared/lib/auth/index.ts`       | `sendCoreMail` callers in `emailAndPassword` and `organization` may move with the Resend module split | `onPasswordReset` next to `sendResetPassword` (T2) | Adjacent lines; rebase                                                                                                                             |
| A "your password was changed" email  | not in scope                                                                                          | not in scope                                       | Follow-up: a subscriber of `account.password-changed` sending a non-sensitive (queueable) mail; it needs the user-scope event from this plan first |

## Waves

| Wave | Tasks      | Notes                                                                                                                                                     |
| ---- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | T0         | on `main`, independent; can start today                                                                                                                   |
| 1    | T1         | the bus contract every later task uses                                                                                                                    |
| 2    | T1b        | transactional emit on the scoped bus; converts the `api-keys`, `uploads` and timezone commands                                                            |
| 3    | T2, T3, T6 | disjoint files: edge events (`events-plugin.ts`, `index.ts`); users commands and `core-events.ts`; `define-command.ts`, `run-command.ts`, self context    |
| 4    | T4, T7     | disjoint: account audit (`audit-logs`); the self command port (`account`, auth path refusal). T4 needs T3's subscriber move; T7 needs T0 on `main` and T6 |
| 5    | T5, T9     | disjoint: the Accounts tab; optional password self command                                                                                                |
| 6    | T8         | docs, ADR 101, skills                                                                                                                                     |
| 7    | T10        | versions, `gatoFormat`, release note, whole-branch review, PR to `main`                                                                                   |

## Task table

| Task | Title                                                          | Branch                                | Depends on                       | Who                        | Model  | Estimate     |
| ---- | -------------------------------------------------------------- | ------------------------------------- | -------------------------------- | -------------------------- | ------ | ------------ |
| T0   | Name and image limits after module hooks, Prisma backstop      | `fix/profile-limits` (to `main`)      | none                             | junior with senior review  | opus   | 1 day        |
| T1   | User event scope in the bus                                    | `feat/user-events-t1-bus`             | none                             | senior                     | opus   | 1 day        |
| T1b  | Queued subscribers enqueue in the emitter's transaction        | `feat/user-events-t1b-tx-emit`        | T1                               | senior                     | opus   | 1.5 days     |
| T2   | Account events at the better-auth edge                         | `feat/user-events-t2-edge`            | T1, T1b                          | senior                     | opus   | 0.5 to 1 day |
| T3   | `users.role-changed`, five `users.*` events to user scope      | `feat/user-events-t3-users`           | T1, T1b                          | junior with senior review  | sonnet | 0.75 day     |
| T4   | Account audit rows                                             | `feat/user-events-t4-account-audit`   | T1, T3                           | senior with junior pairing | opus   | 1 day        |
| T5   | Accounts tab on `/audit-log`                                   | `feat/user-events-t5-accounts-tab`    | T4                               | junior                     | sonnet | 0.5 to 1 day |
| T6   | `access: "self"` commands                                      | `feat/user-events-t6-self-commands`   | T1, T1b                          | senior                     | opus   | 1 day        |
| T7   | `account.update-name` self command, HTTP `/update-user` closed | `feat/user-events-t7-update-name`     | T0 on `main`, T6                 | junior with senior review  | sonnet | 0.5 day      |
| T8   | Docs, ADR 101, skills, AGENTS.md                               | `docs/user-events-t8-docs`            | T2 to T7                         | junior                     | sonnet | 0.5 day      |
| T9   | Optional: `auth.change-password` self command                  | `feat/user-events-t9-change-password` | T6, T7                           | junior                     | sonnet | 2 to 3 h     |
| T10  | Versions, `gatoFormat`, release note, branch review            | `chore/user-events-t10-release`       | T1 to T8 incl. T1b (T9 if taken) | junior with senior review  | sonnet | 2 to 3 h     |

Total: about 9 to 10.5 working days for one developer with review (spec: 6 to 7.5 days; T3 grew by half a day for the organization audit rows and a quarter for passing `tx`, T10 is new, T1b (1.5 days) joined on 2026-12-19). Critical path: T1, T1b, T3, T4, T5, then T8 and T10 (about 6 days). T2 and T6 fit into the T3 and T4 window in a second lane.

## T0. Name and image limits after module hooks, Prisma backstop

**Branch:** `fix/profile-limits` (from `origin/main`, PR to `main`) · Depends on: none · Status: done (#511) · Who: junior with senior review · Estimate: 1 day

Why: better-auth checks nothing on `name` and `image` (`/update-user` takes any record), so a direct call can store a 10 000-character name, a name with line breaks that later lands in an email body, or `image: "javascript:..."`. A check in core `hooks.before` is not enough, because module plugins run after it and can change the body. Spec D14, open question 5 (100 everywhere).

Versions: none in this PR, as #469 and #481 did; the next core bump on `main` carries it (T10 here, or whichever release comes first).

Seams:

- `src/shared/lib/auth/user-profile-rules.ts` (new, pure, Zod only, no better-auth or Next import because the worker loads Prisma): `export const USER_NAME_MAX_LENGTH = 100`; `export const USER_IMAGE_MAX_LENGTH = 2048`; `export const userNameSchema` (string, trimmed, 1 to 100, no `\p{Cc}`); `export const userImageSchema` (`null` or an `https:` URL of at most 2048 characters without user info); `export type ProfileProblem = "INVALID_NAME" | "INVALID_IMAGE"`; `export function profileProblems(values: { name?: unknown; image?: unknown }): ProfileProblem[]` (checks only the keys present).
- `src/shared/lib/auth/profile-rules-plugin.ts` (new): `profileRulesPlugin` registers `databaseHooks.user.create.before` and `databaseHooks.user.update.before` through `init()`; they check the final `name` and `image` and refuse with `APIError("BAD_REQUEST", { code: "INVALID_NAME" | "INVALID_IMAGE", message })`, never echoing the value. **Shipped in #511.** Why database hooks and not `hooks.before`: in better-auth 1.7.30 every `before` hook receives the original request body, so a `before` hook cannot see a module plugin's change (and returning the whole body would undo it); the database hooks see the data after all module hooks and also cover admin create-user and `admin:create`.
- `src/shared/lib/auth/index.ts`: `plugins: [..., impersonationPlugin, ...authPlugins, profileRulesPlugin]` (registered once; its database hooks run on every user create and update).
- `src/shared/lib/auth/user-profile-prisma-extension.ts` (new): `export const userProfileExtension` (`Prisma.defineExtension`, `query.$allModels` for `create`, `createMany`, `createManyAndReturn`, `update`, `updateMany`, `updateManyAndReturn`, `upsert`; on `User` it checks `data`, `create` and `update` directly; on every model it walks the relation fields of the write payload whose target model is `User`, read from the runtime data model with `readScopeDataModel(client)` from `src/shared/lib/tenant-scope/tenant-scope-extension.ts`, and checks the nested `create`, `createMany.data`, `update` (both `{ where, data }` and the bare data form), `updateMany.data`, `upsert.create`, `upsert.update` and `connectOrCreate.create` payloads, recursively; `organization-scope-check.ts` in the same folder walks nested writes the same way and is the model to copy); `export class UserProfileRuleError extends Error { name = "UserProfileRuleError" }` with the field name in the message, never the value.
- `src/shared/lib/prisma.ts`: `createBaseClient(adapter).$extends(tenantScopeExtension).$extends(userProfileExtension)`.
- `src/shared/lib/auth/error-messages.ts`: `INVALID_NAME: "core.auth-errors.invalid-name"`, `INVALID_IMAGE: "core.auth-errors.invalid-image"`; texts in `src/app/messages/{pl,en}.json`.
- `src/features/account/contracts/account.schemas.ts`, `src/features/auth/contracts/auth.schemas.ts` (`signUpSchema.name`), `src/features/users/contracts/user-account.schemas.ts` (`inviteUserSchema.name`, 200 to 100): use `userNameSchema`; form messages `auth.error-name-too-long`, `users.error-name-too-long`.

### Behaviors

1. `profileProblems({ name: "Ann" })` -> `[]`; a name of 100 `a` -> `[]`; 101 `a` -> `["INVALID_NAME"]`; `""` -> `["INVALID_NAME"]`; `"   "` -> `["INVALID_NAME"]`; `"Ann\nBob"` -> `["INVALID_NAME"]`; `"Ann\u0007"` -> `["INVALID_NAME"]`; `42` -> `["INVALID_NAME"]`; `" Ann "` -> `[]`.
2. `profileProblems({ image: null })` -> `[]`; `"https://cdn.example.com/a.png"` -> `[]`; `"http://cdn.example.com/a.png"` -> `["INVALID_IMAGE"]`; `"javascript:alert(1)"` -> `["INVALID_IMAGE"]`; `"https://user:pass@example.com/a.png"` -> `["INVALID_IMAGE"]`; `"https://example.com/"` followed by 2029 `a` (2049 characters) -> `["INVALID_IMAGE"]`; followed by 2028 `a` (2048) -> `[]`; `{ name: "", image: "ftp://x" }` -> `["INVALID_NAME", "INVALID_IMAGE"]`; `{}` -> `[]`.
3. Property (`test.prop`): any string that contains a character of `\p{Cc}` -> includes `"INVALID_NAME"`; any string of 1 to 100 characters without `\p{Cc}` and not only spaces -> `[]`.
4. `POST /api/auth/sign-up/email` with a 101-character name -> HTTP 400, body `code` `"INVALID_NAME"`; no `User` row with that email.
5. Server call `auth.api.updateUser({ body: { name: <101 characters> }, headers })` for user `u-1` named `Ann` -> throws an `APIError` with code `"INVALID_NAME"`; the row still says `Ann`. `{ image: "javascript:alert(1)" }` -> code `"INVALID_IMAGE"`, `image` unchanged.
6. `auth.api.updateUser({ body: { name: "  Anna  " }, headers })` -> stored name `"Anna"`.
7. A better-auth instance built in the test with `[wideningPlugin, profileRulesPlugin]` (the order `index.ts` uses), where `wideningPlugin`'s `before` hook on `/update-user` appends `"x"` to the name: a valid 100-character name -> refused with `"INVALID_NAME"`. A unit test pins that `profileRulesPlugin` is the last entry of `auth.options.plugins` (id `"gato-profile-rules"`).
8. While impersonating (session `impersonatedBy: "a-1"`), `/update-user` with `{ name: "Anna" }` -> allowed as today; with a 101-character name -> `"INVALID_NAME"` (the impersonation allow-list does not skip the limits).
9. `prisma.user.update({ where: { id: "u-1" }, data: { name: <101 characters> } })` -> throws `UserProfileRuleError` with message `user.name breaks the profile rules`; `data: { name: { set: <101 characters> } }` -> the same; `updateMany` and `updateManyAndReturn` with the same data -> the same; `upsert` with a bad `create.name` or a bad `update.name` -> the same; `create` with `image: "http://x"` -> `user.image breaks the profile rules`; `createMany` with one bad row among two -> throws, no row created.
10. `prisma.user.update({ data: { banned: true } })` on a row whose stored name has 150 characters -> succeeds, name unchanged (rows not touched by a write are never checked).
11. The error message of behavior 9 does not contain the rejected value (assert the 101-character string is absent).
12. `authErrorMessageKey({ code: "INVALID_NAME" })` -> `"core.auth-errors.invalid-name"`; `{ code: "INVALID_IMAGE" }` -> `"core.auth-errors.invalid-image"`; the `en` text of the first is `The name must be 1 to 100 characters long and must not contain control characters.`
13. `inviteUserSchema.safeParse({ name: <101 characters>, email: "a@example.com" })` -> fails on path `["name"]`; the invite dialog shows `Use at most 100 characters for the name`; `signUpSchema` with a 101-character name -> the sign-up form shows `Use at most 100 characters for your name`. A 150-character name was valid for the invite before this task (release note line).
14. `npm run admin:create -- --email a@example.com --name <101 characters>` -> exits non-zero with `UserProfileRuleError`, no user created.
15. Nested writes: `prisma.session.update({ where: { id: "s-1" }, data: { user: { update: { name: <101 characters> } } } })` -> throws `UserProfileRuleError` `user.name breaks the profile rules`, the user's name unchanged; the same with `user: { update: { data: { name: <101 characters> } } }` -> the same; `prisma.account.create({ data: { ..., user: { create: { name: <101 characters>, email: "n@example.com" } } } })` -> the same, no `Account` or `User` row created; `prisma.session.update({ ..., data: { user: { update: { name: "Anna" } } } })` -> succeeds, name `"Anna"`; `prisma.session.update({ ..., data: { expiresAt: <date> } })` on a user whose stored name has 150 characters -> succeeds.

### Mutations to kill

- `100` changed to `101`, or `2048` to `2049` -> behaviors 1, 2.
- Trim removed from the rule or from the edge -> behaviors 1 (`"   "`), 6.
- The control-character check narrowed to `\n` or removed -> behaviors 1 (`\u0007`), 3.
- `https:` check loosened to `startsWith("http")` -> behavior 2 (`http://`).
- User-info check removed -> behavior 2.
- The rule moved into `hooks.before` (it would then see only the original body), or the database hook not registered -> behavior 7.
- The `/sign-up/email` matcher removed -> behavior 4.
- One write method missing from the extension, or `{ set }` not unwrapped -> behavior 9.
- Nested relation writes not walked, or one nested operation (`create`, `update` data form) skipped -> behavior 15.
- The extension checking fields the write does not set -> behavior 10.
- The value interpolated into the error message -> behavior 11.

Done when: every behavior is a passing test, `npm run verify` is green, the integration tests pass on a fresh `_test` database, and the PR description has the release-note line "names are limited to 100 characters on every path (the admin invite allowed 200); `image` must be an https:// URL".

How to verify yourself: `npm run test -- src/shared/lib/auth`, then `npm run test:integration -- profile`; in `npm run dev`, try to rename yourself to a 101-character name on `/account` (the form refuses) and with `curl -X POST http://localhost:3000/api/auth/update-user` with your session cookie (refused with `INVALID_NAME`).

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T1. User event scope in the bus

**Branch:** `feat/user-events-t1-bus` · Depends on: none · Status: done · Who: senior · Estimate: 1 day

Why: the bus only knows organization events (`organizationId: string` on every origin and envelope). A user-level fact needs its own scope on the same bus, with the same sync and queued delivery, without pretending it belongs to an organization. Spec D2, D3, D4, D11 (origin per event), Goals 1.

Versions: none (integration branch).

Seams:

- `src/shared/lib/events/define-events.ts`:
  - `export type EventScope = "organization" | "user"`.
  - `export function userEvent<const S extends EventSchema>(schema: S): UserEventSchema<S>` (records the schema in a module-level `WeakSet`, brands the type); `export function isUserEventSchema(schema: EventSchema): boolean`.
  - `DomainEvent<N, P>` gains `readonly scope: "organization"`; `export interface UserDomainEvent<N extends string = string, P = unknown> { readonly name: N; readonly scope: "user"; readonly organizationId: null; readonly actorUserId: string | null; readonly serviceMode: false; readonly impersonatedBy: string | null; readonly payload: Readonly<P> }`; `export type AnyDomainEvent = DomainEvent | UserDomainEvent`.
  - `export interface OrganizationEventOrigin` (today's `EventOrigin` fields); `export interface UserEventOrigin { organizationId: null; actorUserId: string | null; impersonatedBy?: string | null }`; `export type EventOrigin = OrganizationEventOrigin | UserEventOrigin`.
  - `EventOf<N>` resolves to `UserDomainEvent` for a branded schema; `export type OriginOf<N extends EventName>`; `EventSubscriber`, `QueuedSubscriber`, `AnySubscriber` take `E extends AnyDomainEvent`.
  - `export function userEventOrigin(source: { userId: string; impersonatedBy: string | null }): UserEventOrigin` (works for `OrgContext`, the later `SelfContext` and a better-auth session mapped to that shape).
- `src/shared/lib/events/event-bus.ts`: `schemaProblems` adds `event <name> is user-scoped and must declare userId`; `defaultJobKey` takes the event scope and, for a user event, hashes `[name, subscriber.id, emitId]` with one `randomUUID()` per `emit` call (decision 12); `emit` refuses a mismatched origin with `EventError` (`event <name> is user-scoped; emit it with userEventOrigin` or `event <name> is organization-scoped; emit it with an organization origin`) and records `rejected: "scope-mismatch"`; the frozen envelope has `scope`; a user envelope has `organizationId: null` and `serviceMode: false`; log lines for user events carry `userId` (the payload subject) instead of `organizationId`.
- `src/shared/lib/events/emit-event.ts`: `emitEvent<N extends EventName>(origin: OriginOf<N>, name: N, payload: EventPayload<N>)`; `export function eventScope(name: EventName): EventScope`.
- `src/shared/lib/events/queued-scope.ts` (new): `export function queuedScopeProblems(input: { core: EventMap; events: readonly ModuleEntry<EventMap>[]; subscribers: readonly ModuleEntry<LooseSubscriberMap>[]; jobs: readonly ModuleEntry<Record<string, { scope: JobScope }>>[] }): string[]`.
- `src/shared/lib/events/index.ts`: exports `userEvent`, `userEventOrigin`, `UserDomainEvent`, `AnyDomainEvent`, `EventScope`, `UserEventOrigin`, `OrganizationEventOrigin`.
- `src/shared/lib/jobs/origin.ts`: `jobOrigin(source: OrgContext | AnyDomainEvent)`; a user event maps to `organizationId: null` (a `system` origin).
- `src/shared/lib/commands/run-command.ts`: the emit loop uses `eventScope(name) === "user" ? userEventOrigin(context) : eventOrigin(context)` (decision 1).
- `src/shared/lib/devtools/kinds.ts`: `rejected` gains `"scope-mismatch"`; devtools messages in `src/features/devtools/client/messages/{pl,en}.json`.
- `src/shared/lib/events/core-events.ts`: declares, with `userEvent(...)`: `account.profile-updated` `{ userId: z.string(), fields: z.array(z.string()).min(1) }`; `account.password-changed` `{ userId: z.string(), method: z.enum(["change", "reset"]), otherSessionsRevoked: z.boolean() }`; `users.role-changed` `{ userId: z.string(), previousRole: z.enum(["user", "admin", "superadmin"]), role: z.enum(["user", "admin", "superadmin"]) }` (decision 2). The five existing `users.*` events are not touched here (T3).
- `src/features/account/extension-points.json`: `events` `account.profile-updated`, `account.password-changed` (stable, descriptions say "user-scoped: organizationId is null"); `src/features/users/extension-points.json`: `events` `users.role-changed`.
- `src/shared/lib/events/__tests__/queued-scope-registry.project.test.ts` (test-writer): applies `queuedScopeProblems` to the real `coreEvents`, `moduleEvents`, `moduleSubscribers`, `moduleJobs` and expects `[]`.

### Behaviors

1. A bus with core `{ "account.profile-updated": userEvent(z.object({ userId: z.string(), fields: z.array(z.string()) })) }` and one subscriber; `emit({ organizationId: null, actorUserId: "u-1", impersonatedBy: "a-1" }, "account.profile-updated", { userId: "u-1", fields: ["name"] })` -> the subscriber receives exactly `{ name: "account.profile-updated", scope: "user", organizationId: null, actorUserId: "u-1", serviceMode: false, impersonatedBy: "a-1", payload: { userId: "u-1", fields: ["name"] } }`, frozen.
2. An organization event `organizations.timezone-changed` emitted with `{ organizationId: "org-1", actorUserId: "u-1", serviceMode: true, impersonatedBy: null }` -> envelope `{ name: "organizations.timezone-changed", scope: "organization", organizationId: "org-1", actorUserId: "u-1", serviceMode: true, impersonatedBy: null, payload: {...} }` (only `scope` is new).
3. The user event of behavior 1 emitted with `{ organizationId: "org-1", actorUserId: "u-1" }` -> rejects with `EventError` message `event account.profile-updated is user-scoped; emit it with userEventOrigin`; no subscriber runs; the dev console entry has `rejected: "scope-mismatch"`.
4. An organization event emitted with `{ organizationId: null, actorUserId: "u-1" }` -> `EventError` `event organizations.timezone-changed is organization-scoped; emit it with an organization origin`.
5. A user event whose schema lacks `userId` (`userEvent(z.object({ fields: z.array(z.string()) }))` under key `account.x`) -> `createEventBus` throws `EventError` containing `event account.x is user-scoped and must declare userId`; a user event declaring `organizationId` -> the existing `must not declare organizationId` line.
6. A queued subscriber of a user event with `queued: { job: "audit-logs.prune" }` (an `organization` job) -> `queuedScopeProblems` returns `["queued subscriber audit-logs.x of user event account.profile-updated names organization job audit-logs.prune"]`; pointing at `audit-logs.prune-dispatch` (`system`) -> `[]`; a queued subscriber of an organization event pointing at a `system` job -> `[]` (unchanged rule, the enqueue scope check covers it).
7. The real registry -> `queuedScopeProblems(...)` returns `[]` (fails the moment a module adds a wrong queued subscriber).
8. A queued subscriber of a user event delivers with `enqueueJob({ organizationId: null, actorUserId: "u-1", serviceMode: false }, "<system job>", <payload>, { jobKey })`.
9. `userEventOrigin({ userId: "u-1", impersonatedBy: "a-1" })` -> `{ organizationId: null, actorUserId: "u-1", impersonatedBy: "a-1" }`; with an `OrgContext` of `{ userId: "u-2", organizationId: "org-1", impersonatedBy: null, serviceMode: true, ... }` -> `{ organizationId: null, actorUserId: "u-2", impersonatedBy: null }` (no organization, no service mode).
10. A `member` command declaring `events: ["users.role-changed"]` that records it with context `{ userId: "a-1", organizationId: "org-1", serviceMode: false, impersonatedBy: null }` -> the bus receives origin `{ organizationId: null, actorUserId: "a-1", impersonatedBy: null }`; the same command recording `organizations.timezone-changed` -> origin `{ organizationId: "org-1", actorUserId: "a-1", serviceMode: false, impersonatedBy: null }`.
11. A subscriber of a user event that throws -> the error is logged as `Event subscriber failed` with `{ event, subscriber, module, userId: "u-1" }` and no `organizationId` key; the next subscriber still runs.
12. Depth limit: a user-event subscriber that emits the same user event recursively stops at depth 8, as for organization events.
13. Types (`expectTypeOf` or `@ts-expect-error`): `emitEvent(eventOrigin(context), "account.profile-updated", ...)` does not compile; `emitEvent(userEventOrigin(context), "organizations.created", ...)` does not compile; a subscriber for `"account.profile-updated"` receives `event.organizationId` typed `null`.
14. Decision 12: the user event of behavior 1 emitted twice with the same origin and payload `{ userId: "u-1", fields: ["name"] }`, one queued subscriber without its own `jobKey` -> `enqueueJob` called twice with two different `jobKey` values; one emit with two queued subscribers -> two different `jobKey` values; a queued subscriber declaring `jobKey: () => "k-1"` -> `jobKey` `"k-1"` on both emits. An organization event emitted twice with the same payload -> the same `jobKey` both times (unchanged).

### Mutations to kill

- Scope check removed or inverted in `emit` -> behaviors 3, 4.
- `scope` missing from the envelope, or `organizationId` copied from the origin for user events -> behaviors 1, 2.
- `serviceMode` copied from the origin for user events -> behavior 9 (and 1).
- `userId` rule removed from `schemaProblems` -> behavior 5.
- `queuedScopeProblems` ignoring user events, or checking organization events too -> behavior 6.
- `run-command.ts` always using `eventOrigin` -> behavior 10.
- `userEventOrigin` keeping `organizationId` or `serviceMode` from an `OrgContext` -> behavior 9.
- The per-emit id dropped from the user-event default key, or added to the organization-event key -> behavior 14.

Done when: the eight existing core and module event tests still pass unchanged except for the added `scope` field, the new behaviors pass, `npm run verify` is green.

How to verify yourself: `npm run test -- src/shared/lib/events src/shared/lib/commands src/shared/lib/jobs`; open the dev console (`npm run dev`, any page) and check an organization event still shows its organization.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill.

## T1b. Queued subscribers enqueue in the emitter's transaction

**Branch:** `feat/user-events-t1b-tx-emit` · Depends on: T1 · Status: done · Who: senior · Estimate: 1.5 days

Why: a queued subscriber inserts its outbox row after the operation's transaction (`run-command.ts`: recorded events are emitted only after `result.success`, outside any transaction), so a crash between the commit and the insert, or a failed insert (only logged), loses the job with no trace. ADR-74 accepted that gap with "the command enqueues itself when that matters". This task closes it for every emitter that owns its write: the event's queued subscribers insert their outbox rows through the emitter's `tx`, so they commit or roll back with the write. It implements the ClickUp task [Events: queued subscribers enqueue in the same transaction as the write](https://app.clickup.com/t/1k61qurbwg9). Owner decision of 2026-12-19 (webhooks spec, open question 2): the task lives here, right after T1, so the new emitters of T2 and T3 use it from the start; it is a prerequisite of the webhooks plan ([`2026-12-19-webhooks-module.md`](2026-12-19-webhooks-module.md), spec D2), whose queued subscribers must not lose events.

Versions: none (integration branch); T10 bumps `api-keys` and `uploads` (patch) for their converted commands, and `storage` (patch) for exporting `assertKeyInScope` from `src/features/storage/api.ts`.

Seams:

- `src/shared/lib/events/event-bus.ts`: `EventBus.emit(origin, name, payload, options?: { tx?: unknown })`. With `tx`: check the scope (T1), parse, build the frozen envelope once, run every **queued** subscriber's enqueue with `{ tx, jobKey }` and await it (an error rethrows, so the caller's transaction rolls back), and return `{ afterCommit(): Promise<void> }` that runs the **plain** subscribers with the same envelope, once (a second call does nothing). Without `tx`: today's behavior (queued and plain subscribers at once, enqueue errors logged), returning an `afterCommit` that does nothing. Organization and user events alike: a queued subscriber of a user event enqueues its `system` job through `tx` (T1 behavior 8 with `tx` added).
- `src/shared/lib/events/emit-event.ts`: `emitEvent<N extends EventName>(origin: OriginOf<N>, name: N, payload: EventPayload<N>, options?: { tx?: unknown }): Promise<{ afterCommit(): Promise<void> }>`. A caller outside a command that passes `tx` calls `afterCommit()` after its transaction resolved.
- `src/shared/lib/commands/define-command.ts`: `CommandEmit<E>` becomes overloaded: `(name, payload) => void` and `(name, payload, options: { tx: unknown }) => Promise<void>`.
- `src/shared/lib/commands/run-command.ts`: the recorder, given `tx`, calls `emitEvent(origin, name, payload, { tx })` at once (origin by the event's scope, decision 1) and keeps the returned `afterCommit`; after `result.success` it calls the kept `afterCommit`s and emits the events recorded without `tx`, in recording order; on a failed result or a throw it calls none. The self path of T6 uses the same recorder.
- Commands converted (the owner's scope: the six commands that emit webhook events; checked in the code at `a90a1618`):

  | Command                                                                                                     | Own transaction today                                                                                                | In this task                                                                                                                                                                                                                                                                                                                                                                                                                          |
  | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `api-keys.create` (`src/features/api-keys/services/commands/api-key-commands.ts`)                           | yes, `prisma.$transaction` with the advisory lock                                                                    | `emit("api-keys.created", payload, { tx })` inside it                                                                                                                                                                                                                                                                                                                                                                                 |
  | `api-keys.revoke`, `api-keys.delete` (same file)                                                            | no, one `updateMany` / `deleteMany`                                                                                  | the write and the emit in a new `prisma.$transaction`                                                                                                                                                                                                                                                                                                                                                                                 |
  | `uploads.delete` (`src/features/uploads/services/commands/upload-commands.ts`)                              | no; the storage object is deleted first, then one `deleteMany`                                                       | the key check (`assertKeyInScope`, exported from `src/features/storage/api.ts`) stays before the transaction and keeps today's `uploads.delete-failed`; the `deleteMany` and the emit in a new `prisma.$transaction`; `deleteObject` moves **after** the commit, its errors logged as today, so a rolled-back transaction never leaves a row pointing to a deleted object (the worst case is an orphaned object, logged with its key) |
  | `organizations.update-timezone` (`src/features/organizations/services/commands/update-timezone-command.ts`) | no, one `update`                                                                                                     | the update and the emit in a new `prisma.$transaction`                                                                                                                                                                                                                                                                                                                                                                                |
  | `users.invite` (`src/features/users/services/commands/invite-user-command.ts`)                              | no; the invitation row is created, then the user and member through `auth.api.signUpEmail`, which commits on its own | not converted: both events follow a better-auth write (limitation below); a test pins that it still emits after success                                                                                                                                                                                                                                                                                                               |

  Other emitters, for the record: `users.ban`, `users.remove` and `users.set-role` already write in their own transaction (`applyBan`, `applyRemove`, `applyRole` in `src/features/users/services/commands/account-write.ts`), and `users.unban`, `users.revoke-sessions` make one write each; T3 changes all five and passes `tx` there. `users.send-password-reset` makes no write of its own (better-auth stores the token, then the mail is sent), so it has no transaction to join. `createOrganizationWithOwnerCommand` (one nested `create`, event `organizations.created`), the `admin:create` script (`ensureOrganizationOwner` is a transaction; it emits `organizations.created` and `organizations.member-added` after it) and `jobs.failed` are not converted now; they convert when a queued subscriber needs them (`admin:create` is a one-off CLI path). Until then they keep the gap, and the ADR texts below name them.

- Limitation, written into ADR-61's amendment and the docs: events emitted at the better-auth edge (`src/shared/lib/auth/events-plugin.ts` member and invitation events, `user-create-hooks.ts`, `impersonation-emit.ts`, and T2's `account.profile-updated` and `account.password-changed`) come from `after` hooks or callbacks of writes better-auth has already committed, so there is no `tx` to pass: a crash between that commit and the outbox insert still loses the queued job, as it loses the audit row today. Closing it needs better-auth transaction hooks and is out of scope. The same gap stays, by choice, for the unconverted emitters listed above (`createOrganizationWithOwnerCommand`, the `admin:create` script, `jobs.failed`) until a queued subscriber needs them.
- `docs/adrs/61-domain-events-run-subscribers-after-success.md`: section "Amendment: transactional emit" (`emit(name, payload, { tx })` in commands, `emitEvent(..., { tx })` and `afterCommit` outside them; queued subscribers enqueue inside the transaction and their errors roll it back; plain subscribers still run after success; the better-auth limitation above).
- `docs/adrs/74-jobs-are-enqueued-through-a-transactional-outbox-relayed-by-the-worker.md`: section "Amendment: queued subscribers and `tx`" replacing the Consequences line "the command enqueues itself when that matters" with "a command passes `tx` to `emit`; events emitted at the better-auth edge and the emitters not converted yet (`createOrganizationWithOwnerCommand`, the `admin:create` script, `jobs.failed`) keep the gap".
- `docs/19b-jobs-module-usage.md`: the queued subscriber section says to pass `tx` to `emit` instead of enqueueing by hand.

### Behaviors

1. Unit, fake enqueuer: a command whose `run` calls `emit("organizations.timezone-changed", { previous: null, timezone: "Europe/Warsaw" }, { tx: "tx-1" })` with one queued and one plain subscriber -> `enqueueJob` called with options `{ tx: "tx-1", jobKey: <the subscriber's key> }` **before** `run` returns; the plain subscriber runs once, after `run` returned `{ success: true }`.
2. The same command returning `{ success: false, code: "organizations.timezone-failed" }` -> the plain subscriber never runs.
3. A queued subscriber whose enqueue throws `JobPayloadError` inside `emit(..., { tx })` -> the error propagates out of `emit`, `run` throws, the command result is `{ success: false, code: "organizations.timezone-failed" }`; the plain subscriber never runs. Without `tx` the error is only logged (unchanged).
4. Integration (real Postgres, `INTEGRATION_DATABASE_URL` set to the agent's own container): `api-keys.create` for `org-1` with a test module's queued subscriber on `api-keys.created` -> after the command, one `job_outbox` row and one `api_keys` row for `org-1`; the same command with a stub that throws after the outbox insert and before the transaction ends -> no `api_keys` row and no `job_outbox` row.
5. Integration: `api-keys.revoke` of `org-1`'s key with the context of `org-2` -> code `api-keys.key-not-found` as today, no outbox row for either organization; `organizations.update-timezone` in `org-1` with a queued subscriber -> one outbox row with `organization_id` `org-1`, none for `org-2`.
6. `emitEvent({ organizationId: "org-1", actorUserId: "u-1" }, "uploads.deleted", { uploadId: "up-1" }, { tx })` outside a command, then `afterCommit()` -> the queued enqueue happened with `tx`; the plain subscriber ran only when `afterCommit()` was called; calling `afterCommit()` twice runs it once.
7. Recording order: `run` emits A with `tx`, then B without `tx` -> after success the plain subscribers see A then B.
8. A user event (T1) with a queued subscriber on a `system` job, emitted with `{ tx: "tx-1" }` -> `enqueueJob({ organizationId: null, actorUserId: "u-1", serviceMode: false }, "<system job>", <payload>, { tx: "tx-1", jobKey })`.
9. `users.invite` with a queued subscriber on `users.invited` -> the enqueue happens after `run` returned success and without `tx` (pins the documented exception).
10. Types (`expectTypeOf`): `emit("api-keys.created", payload)` returns `void`; `emit("api-keys.created", payload, { tx })` returns `Promise<void>`; `emit("uploads.deleted", ...)` in a command that does not declare it does not compile; `emitEvent(...)` returns `Promise<{ afterCommit(): Promise<void> }>`.
11. Integration: `uploads.delete` of `org-1`'s upload with a queued subscriber whose enqueue throws inside the transaction -> the result is `{ success: false, code: "uploads.delete-failed" }`, the `uploads` row is still there and the fake storage's `deleteObject` was not called; without the throwing stub -> the row is gone and `deleteObject` was called once, after the commit; a key outside the organization scope -> `uploads.delete-failed`, row kept, no transaction started.

### Mutations to kill

- Queued enqueue without `tx` -> behaviors 1, 4.
- `afterCommit` run on a failed result, or plain subscribers run inside the transaction -> behaviors 1, 2.
- Enqueue error swallowed in the `tx` path -> behavior 3.
- `afterCommit` not idempotent -> behavior 6.
- Recording order lost -> behavior 7.
- `tx` dropped for user events -> behavior 8.
- `organizationId` filter removed from a converted command's write -> behavior 5.
- `deleteObject` moved back before the transaction -> behavior 11.

Done when: the behaviors pass, the existing command and event tests pass, the converted commands keep their current tests green, `npm run test:integration -- api-keys uploads organizations users` passes, the two ADR amendments and the jobs usage doc are in the PR.

How to verify yourself: `npm run test -- src/shared/lib/commands src/shared/lib/events`; `npm run test:integration -- tx-emit`; in `npm run dev:local`, create an API key and see one `job_outbox` row per queued subscriber, written in the same transaction (`SELECT xmin` of the `api_keys` and `job_outbox` rows match).

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill.

## T2. Account events at the better-auth edge

**Branch:** `feat/user-events-t2-edge` · Depends on: T1, T1b · Status: done · Who: senior · Estimate: 0.5 to 1 day

Why: renaming yourself or changing your password emits nothing today (ADR-71 left it open). Emitting at the better-auth edge catches every write, including server-side `auth.api.*` calls from project code, so nothing is missed and nothing is emitted twice. Spec D5, D6, D19 (already shipped; this task only reports it in the event). These emitters cannot pass `tx` (T1b): better-auth commits its own write before the `after` hook and `onPasswordReset` run, so the events keep the after-success path and the limitation T1b writes down; they have no queued subscriber in this plan (T4's account subscribers are synchronous).

Versions: none (integration branch).

Seams:

- `src/shared/lib/auth/account-events.ts` (new, pure): `export function writtenUserFields(body: unknown, acceptedFields: ReadonlySet<string>): string[]` (sorted; `name` and `image` when present in the body, plus body keys in `acceptedFields`); `export function passwordChangedPayload(input: { userId: string; method: "change" | "reset"; body: unknown }): { userId: string; method: "change" | "reset"; otherSessionsRevoked: boolean }`.
- `src/shared/lib/auth/events-plugin.ts`: `after` hooks on `/update-user` (emit `account.profile-updated` when the endpoint returned success; fields from the final body; `acceptedFields` from `acceptedUserInputFields(ctx.context.options)`: `user.additionalFields` and the plugins' user fields with `input !== false`, the same source as better-auth's `getFields(options, "user", "input")`. Corrected on 2026-12-22: the plan named `ctx.context.tables.user.fields`, which also lists core columns that `/update-user` never writes) and on `/change-password` (`method: "change"`, `otherSessionsRevoked` from the body's `revokeOtherSessions === true`); origin `userEventOrigin({ userId: session.user.id, impersonatedBy: session.session.impersonatedBy ?? null })`; `emitLogged` handles both scopes (log key `userId` for user events).
- `src/shared/lib/auth/index.ts`: `emailAndPassword.onPasswordReset({ user })` emits `account.password-changed` `{ userId: user.id, method: "reset", otherSessionsRevoked: true }` with origin `{ organizationId: null, actorUserId: user.id, impersonatedBy: null }`, fail-open and logged.

### Behaviors

1. Server call `auth.api.updateUser({ body: { name: "Anna" }, headers })` for user `u-1` named `Ann`, no impersonation -> exactly one emitted event: origin `{ organizationId: null, actorUserId: "u-1", impersonatedBy: null }`, name `account.profile-updated`, payload `{ userId: "u-1", fields: ["name"] }`.
2. The same call with `name: "Ann"` for a user already named `Ann` -> one event with `fields: ["name"]` (the edge does not compare; the self command skips no-op writes in T7).
3. Body `{ name: "Ann", image: "https://cdn.example.com/a.png" }` -> `fields: ["image", "name"]`.
4. Two interleaved writes, `Bob` then `Ann`, on the same user -> two events in that order, each `fields: ["name"]`.
5. Session with `impersonatedBy: "a-1"` (admin `a-1` acting as `u-1`) -> origin `{ organizationId: null, actorUserId: "u-1", impersonatedBy: "a-1" }`.
6. Body `{ name: "Ann", foo: "x" }` -> `fields: ["name"]` (`foo` is not a user field); a test auth instance with `user.additionalFields: { nickname: { type: "string", input: true } }` and body `{ nickname: "Annie" }` -> `fields: ["nickname"]`; a field with `input: false` -> not listed (better-auth does not write it).
7. A failed update (T0's `INVALID_NAME`, or `No fields to update`) -> no event.
8. The bus throws (a subscriber is not the problem; the emit itself fails) -> the update still returns `{ status: true }`; `logger.error("Auth event failed", { path: "/update-user", event: "account.profile-updated", userId: "u-1", error })`; the log entry does not contain `"Anna"`.
9. `changePasswordCommand("old-pass-1", "new-pass-123")` for `u-1` -> one event `account.password-changed` origin `{ organizationId: null, actorUserId: "u-1", impersonatedBy: null }` payload `{ userId: "u-1", method: "change", otherSessionsRevoked: true }`.
10. A direct `auth.api.changePassword({ body: { currentPassword, newPassword, revokeOtherSessions: false }, headers })` -> `otherSessionsRevoked: false`; without the key -> `false`.
11. A wrong current password -> no event.
12. `POST /api/auth/reset-password` with a valid token for `u-1` -> one event `{ userId: "u-1", method: "reset", otherSessionsRevoked: true }`, origin `{ organizationId: null, actorUserId: "u-1", impersonatedBy: null }`; an invalid token -> no event; the welcome set-password link (`createWelcomeSetPasswordUrl`) followed by a new password -> the same `method: "reset"` event (decision 8).
13. While impersonating, `/change-password` is refused (`IMPERSONATION_BLOCKED`, existing) -> no event.
14. A user with no organization membership renames themself -> the event is emitted (no `NoOrganizationError`); a user in two organizations -> one event, not one per organization.
15. No payload carries a value: for behavior 1 the payload keys are exactly `["fields", "userId"]`; the dev console snapshot contains no `"Anna"`.

### Mutations to kill

- `fields` not sorted -> behavior 3.
- The `/update-user` hook comparing with the stored value -> behavior 2.
- `acceptedFields` ignored (every body key listed) -> behavior 6.
- Emitting before checking the endpoint's success -> behavior 7.
- `otherSessionsRevoked` hard-coded `true` -> behavior 10; hard-coded `false` -> behavior 9.
- `impersonatedBy` dropped from the origin -> behavior 5.
- `onPasswordReset` not wired -> behavior 12.
- `emitLogged` rethrowing -> behavior 8.

Done when: the behaviors pass as unit tests (pure helpers) and integration tests (real better-auth, real bus with a recording subscriber), `npm run verify` and `npm run test:integration` are green.

How to verify yourself: `npm run dev`, open the dev console, rename yourself on `/account`: one `account.profile-updated` event with `organizationId: null` and `fields: ["name"]`; change your password: `account.password-changed` with `otherSessionsRevoked: true`.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T3. `users.role-changed`, five `users.*` events to user scope

**Branch:** `feat/user-events-t3-users` · Depends on: T1, T1b · Status: done · Who: junior with senior review · Estimate: 0.75 day

Why: a global role, a ban, a removal, a session purge and a password-reset mail are facts about a person, not about the admin's active organization. The owner decided (spec D5 outcome, open question 4 = c) to move all six admin events to user scope in this release. The organization audit rows that admins read today must not disappear by accident (open question 1: the plan keeps them by writing them from the commands).

Versions: none (integration branch).

Seams:

- `src/shared/lib/events/core-events.ts`: `users.banned`, `users.unbanned`, `users.removed`, `users.sessions-revoked`, `users.password-reset-sent` wrapped in `userEvent(...)`; payloads unchanged (they already declare `userId`). `users.removed` is emitted by `users.remove` and by the `admin:remove` script (`scripts/lib/admin-remove.ts`); the script passes `actorUserId: null`, emits inside the removal transaction and writes one organization audit row for each organization the user was a member of (corrected on 2026-12-22).
- `src/features/users/services/commands/set-user-role-command.ts`: `events: ["users.role-changed"]`; `run` records `users.role-changed` `{ userId, previousRole: resolved.target.role, role }` only when `applyRole` returned success and `resolved.target.role !== role`.
- `src/features/users/services/commands/{ban-user,unban-user,remove-user,revoke-user-sessions,send-password-reset}-command.ts`: unchanged emits (T1's `runCommand` picks the user origin); each `run` calls `trackAudit({ ...auditActor(context), action, entityType: "user", entityId: userId, newData })` after the write succeeded, with the same `action` and data the subscribers write today (`user.suspended` `{ reason, expiresAt }`, `user.unsuspended`, `user.removed`, `user.sessions_revoked`, `user.password_reset_sent`).
- `src/features/users/services/commands/account-write.ts` (T1b, from the start): `applyBan`, `applyRole` and `applyRemove` take `onApplied?: (tx: Prisma.TransactionClient) => Promise<void>`, called inside their transaction only when the outcome is `applied`; `applyUnban` and `purgeSessions` wrap their write in a `prisma.$transaction` with the same callback. The commands pass `(tx) => emit(<event>, <payload>, { tx })`, so a queued subscriber of `users.banned`, `users.unbanned`, `users.removed`, `users.sessions-revoked` or `users.role-changed` commits with the write. `users.send-password-reset` keeps the plain `emit` (no write of its own).
- `src/features/audit-logs/services/organization-audit-subscribers.ts`: the five subscribers `audit-logs.user-suspended`, `audit-logs.user-unsuspended`, `audit-logs.user-sessions-revoked`, `audit-logs.user-removed`, `audit-logs.user-password-reset-sent` removed (their rows now come from the commands).
- `src/features/users/extension-points.json`: the five descriptions and `users.role-changed` say "user-scoped: organizationId is null; actorUserId is the admin"; `users.removed` adds "(null when removed by the admin:remove script)".

### Behaviors

1. Global admin `a-1` (active organization `org-A`) sets `u-2` from `user` to `admin` -> success; one event `users.role-changed` with origin `{ organizationId: null, actorUserId: "a-1", impersonatedBy: null }` and payload `{ userId: "u-2", previousRole: "user", role: "admin" }`.
2. `admin` to `admin` -> success `{ userId: "u-2", role: "admin" }`, no event.
3. Superadmin `s-1` sets superadmin `s-2` to `user` -> payload `{ userId: "s-2", previousRole: "superadmin", role: "user" }`.
4. No event on: the last-admin refusal (`users.last-admin`), a lost write (`users.set-role-failed`), a non-admin actor (`core.denied`), an admin granting `superadmin` (`users.superadmin-target`), the actor impersonating (`core.impersonation-blocked`), no session (redirect to `/sign-in`).
5. `banUserCommand({ userId: "u-2", reason: "Spam", duration: "indefinite" })` by `a-1` in `org-A` -> one event envelope `{ name: "users.banned", scope: "user", organizationId: null, actorUserId: "a-1", serviceMode: false, impersonatedBy: null, payload: { userId: "u-2", reason: "Spam", expiresAt: null } }`. The same shape (scope `user`, `organizationId: null`) for `users.unbanned`, `users.removed`, `users.sessions-revoked`, `users.password-reset-sent` (table test).
6. After behavior 5, `org-A` has exactly one `AuditLog` row `{ organizationId: "org-A", userId: "a-1", action: "user.suspended", entityType: "user", entityId: "u-2", newData: { reason: "Spam", expiresAt: null }, serviceMode: false }`; `org-B` has none. The same for the other four actions (`user.unsuspended`, `user.removed`, `user.sessions_revoked`, `user.password_reset_sent`), each exactly once (no duplicate from a leftover subscriber).
7. Superadmin in service mode in `org-B` bans `u-3` with the confirmation `{ serviceModeConfirmed: true, organizationId: "org-B" }` -> the `org-B` row has `serviceMode: true`; the event still has `serviceMode: false` and `organizationId: null`.
8. A failed ban (`users.ban-failed` with secondary storage) -> no event and no `AuditLog` row.
9. The registered subscribers for `users.banned` no longer include `audit-logs.user-suspended` (literal list of ids per event from `moduleSubscribers`).
10. `src/features/users/extension-points.json` lists `users.role-changed` as stable with a description; the `extension-points-account-events` test lists six user-scoped events.
11. Integration (T1b): a fixture queued subscriber of `users.banned` on a `system` job; `banUserCommand({ userId: "u-2", reason: "Spam", duration: "indefinite" })` -> one `job_outbox` row and `u-2` banned; with a stub that throws after the outbox insert inside the ban transaction -> no `job_outbox` row and `u-2` not banned. The same pair for `users.role-changed` (`user` to `admin`). The `last-admin` refusal -> no outbox row.

### Mutations to kill

- The `previousRole !== role` guard removed -> behavior 2.
- `previousRole` taken from the input instead of the read row -> behavior 3.
- Emit before the outcome check -> behavior 4.
- One of the five events left as an organization event -> behavior 5 (the bus throws on the user origin, the command logs and the test sees no event).
- `trackAudit` missing in one command, or called before the write -> behaviors 6, 8.
- A leftover organization subscriber -> behaviors 6 (two rows), 9.
- `onApplied` called outside the transaction, or on a refused outcome -> behavior 11.

Done when: the behaviors pass, the existing users command tests pass with the new envelope, `npm run verify` and `npm run test:integration` are green.

How to verify yourself: `npm run dev` as an admin, suspend a test user on `/users`: the dev console shows `users.banned` with `organizationId: null`; `/audit-log` of your organization still shows "User suspended".

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill.

## T4. Account audit rows

**Branch:** `feat/user-events-t4-account-audit` · Depends on: T1, T3 · Status: done · Who: senior with junior pairing · Estimate: 1 day

Why: a user event has no organization, so it cannot go into `AuditLog` (its `organizationId` is required and the tenant-scope guard requires the filter). A separate `AccountAuditLog` keeps the organization invariant simple and lets erasing a user erase their account history. Spec D7, D8, D4 (best effort, open question 7), Goal 3.

Versions: none (integration branch).

Seams:

- `prisma/schema/audit-logs.prisma`: `model AccountAuditLog { id String @id @default(uuid(7)) @db.Uuid; subjectUserId String? @map("subject_user_id") @db.Uuid; actorUserId String? @map("actor_user_id") @db.Uuid; impersonatedBy String? @map("impersonated_by") @db.Uuid; action String; oldData Json? @map("old_data"); newData Json? @map("new_data"); channel AuditChannel @default(WEB); createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz; subject User? @relation("AccountAuditSubject", fields: [subjectUserId], references: [id], onDelete: Cascade); actor User? @relation("AccountAuditActor", fields: [actorUserId], references: [id], onDelete: SetNull); @@index([subjectUserId, createdAt]); @@index([createdAt]); @@index([action, createdAt]); @@map("account_audit_logs") }`. `subjectUserId` is nullable only for the removal row (open question 2).
- `gato/modules/audit-logs.json` `schemaRelations`: `{ "model": "User", "field": "accountAuditSubjectLogs AccountAuditLog[] @relation(\"AccountAuditSubject\")" }`, `{ "model": "User", "field": "accountAuditActorLogs AccountAuditLog[] @relation(\"AccountAuditActor\")" }`; `npm run gato -- generate` writes the `prisma/schema/auth.prisma` relations region.
- `src/shared/lib/audit.ts`: `export interface OrganizationAuditEvent` (today's shape); `export interface AccountAuditEvent { organizationId: null; subjectUserId: string | null; actorUserId: string | null; impersonatedBy?: string | null; action: string; oldData?: unknown; newData?: unknown; channel?: AuditChannel }`; `export type AuditEvent = OrganizationAuditEvent | AccountAuditEvent`; `export function isAccountAuditEvent(event: AuditEvent): event is AccountAuditEvent`; `export function accountAuditOrigin(event: UserDomainEvent): Pick<AccountAuditEvent, "organizationId" | "actorUserId" | "impersonatedBy">`; `trackAudit` logs `{ action, organizationId: null, subjectUserId }` for account events.
- `src/features/audit-logs/services/write-audit-log.ts`: routes account events to `prisma.accountAuditLog.create` (data redacted with `redactSensitive`, as today).
- `src/features/audit-logs/services/account-audit-subscribers.ts` (new): `export const accountAuditSubscribers = defineSubscribers({...})` with ids `audit-logs.account-profile-updated`, `audit-logs.account-password-changed`, `audit-logs.account-role-changed`, `audit-logs.account-suspended`, `audit-logs.account-unsuspended`, `audit-logs.account-sessions-revoked`, `audit-logs.account-password-reset-sent`, `audit-logs.account-removed`.
- `src/features/audit-logs/subscribers.ts`: exports the merge of `organizationAuditSubscribers` and `accountAuditSubscribers` (disjoint keys after T3).
- `src/features/audit-logs/jobs.ts`: job `audit-logs.prune-accounts` (`scope: "system"`, same payload schema); `services/jobs/prune-account-audit-logs.ts` (new): `export async function pruneAccountAuditLogs(olderThanDays: number, ctx: JobContext<JobScope>): Promise<void>`; `services/jobs/dispatch-audit-log-pruning.ts` enqueues it once after the organization jobs (decision 7).
- `src/features/audit-logs/module.ts` `auditActions`: `account.profile_updated`, `account.password_changed`, `user.role_changed` with the T4 keys.

### Behaviors

1. `account.profile-updated` emitted for `u-1` (origin actor `u-1`, no impersonation, payload `fields: ["name"]`) -> one `AccountAuditLog` row `{ subjectUserId: "u-1", actorUserId: "u-1", impersonatedBy: null, action: "account.profile_updated", oldData: null, newData: { fields: ["name"] }, channel: "WEB" }`; `AuditLog` count unchanged in every organization.
2. The same while impersonating (session user `u-1`, `impersonatedBy: "a-1"`) -> the row has `actorUserId: "u-1"` and `impersonatedBy: "a-1"` (closes the #456 follow-up).
3. `account.password-changed` `{ userId: "u-1", method: "change", otherSessionsRevoked: true }` -> row `action: "account.password_changed"`, `newData: { method: "change", otherSessionsRevoked: true }`.
4. `users.role-changed` `{ userId: "u-2", previousRole: "user", role: "admin" }` by `a-1` -> row `{ subjectUserId: "u-2", actorUserId: "a-1", action: "user.role_changed", oldData: { role: "user" }, newData: { role: "admin" } }`.
5. `users.banned` `{ userId: "u-2", reason: "Spam", expiresAt: null }` by `a-1` -> row `{ subjectUserId: "u-2", action: "user.suspended", newData: { reason: "Spam", expiresAt: null } }`; `users.unbanned` -> `user.unsuspended`; `users.sessions-revoked` -> `user.sessions_revoked`; `users.password-reset-sent` -> `user.password_reset_sent`.
6. `users.removed` `{ userId: "u-2" }` after the row of `u-2` was deleted -> row `{ subjectUserId: null, actorUserId: "a-1", action: "user.removed", newData: { userId: "u-2" } }` (open question 2, option a).
7. Erasure: deleting user `u-3` removes every row with `subjectUserId: "u-3"` and sets `actorUserId` to `null` on rows `u-3` made about others.
8. Isolation: `listAuditLogsQuery({})` for `org-A` and for `org-B` returns no account row; `prisma.accountAuditLog.findMany({})` does not throw `TenantScopeError`; `isTenantScoped("AccountAuditLog")` -> `false`; `isTenantScoped("AuditLog")` -> `true` (unchanged).
9. The sink throws for an account event -> the profile change of T2 stays saved; `logger.error("trackAudit failed", { action: "account.profile_updated", organizationId: null, subjectUserId: "u-1", error })`; the log entry contains no `"Anna"`.
10. `writeAuditLog({ organizationId: null, subjectUserId: "u-1", actorUserId: "u-1", action: "x.y", newData: { password: "p" } })` -> stored `newData` `{ password: "[REDACTED]" }`.
11. An organization event still writes `AuditLog` exactly as before (one existing case, `member.role_changed`, re-asserted literally).
12. Retention: dispatch with organizations `org-A`, `org-B` and payload `{ olderThanDays: 365 }` -> enqueues `audit-logs.prune` twice (organization origins) and `audit-logs.prune-accounts` once with `{ organizationId: null, actorUserId: null, serviceMode: false }` and `{ olderThanDays: 365 }`; `pruneAccountAuditLogs(365, ctx)` with `enqueuedAt` 2027-01-10 deletes rows created before 2026-01-10T00:00:00.000Z and keeps a row from 2026-01-10T00:00:01.000Z; writes no audit row.
13. Every account subscriber is synchronous (`run`), none is queued (best effort in the request, D4 (i)).
14. Type check: a project sink typed `(event: AuditEvent) => event.organizationId.length` no longer compiles (the release-note break, asserted with `@ts-expect-error`).

### Mutations to kill

- Routing inverted or always to `AuditLog` -> behaviors 1, 11.
- `impersonatedBy` not copied -> behavior 2.
- `oldData` and `newData` swapped for the role row -> behavior 4.
- Removal row with `subjectUserId: "u-2"` (foreign key failure, row lost) -> behavior 6.
- Redaction skipped for account rows -> behavior 10.
- Prune cutoff off by a day or comparing with `lte` -> behavior 12.
- The prune-accounts enqueue missing from the dispatch -> behavior 12.
- `trackAudit` failure log keeping `organizationId` only -> behavior 9.

Done when: `npx prisma validate` passes, `npm run gato -- generate && git diff --exit-code` is clean after the commit, behaviors pass in unit and integration tests, `npm run verify` and `npm run test:integration` are green.

How to verify yourself: `npm run dev`, rename yourself; `psql` (or `npx prisma studio`) shows one `account_audit_logs` row with `new_data = {"fields": ["name"]}` and no row in `audit_logs`.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T5. Accounts tab on `/audit-log`

**Branch:** `feat/user-events-t5-accounts-tab` · Depends on: T4 · Status: in progress · Who: junior · Estimate: 0.5 to 1 day (plus 0.5 day if open question 8 had chosen a page outside `(app)`; it did not)

Why: account rows nobody can read are worth little. Global admins (`admin`, `superadmin`) read them in a second tab of the audit log. The tab lives inside the `(app)` layout, so it needs an active organization like `/admin/jobs` (spec D7 (i), open question 8 (a)). Spec D18 for messages.

Versions: none (integration branch).

Seams:

- `src/features/audit-logs/contracts/account-audit-log.schemas.ts` (new): `export const accountAuditLogFiltersSchema` (`page`, `pageSize` (default 25, max 100), `action?`, `subjectUserId?` (uuid), `from?`, `to?`, `tab: z.enum(["organization", "accounts"]).default("organization")`); `contracts/account-audit-log.types.ts`: `export interface AccountAuditLogRow { id; createdAt; action; subject: { id: string; name: string } | null; actor: { id: string; name: string } | null; impersonator: { id: string; name: string } | null; oldData: unknown; newData: unknown; channel }`.
- `src/features/audit-logs/services/queries/account-audit-log-queries.ts` (new, `server-only`): `export async function listAccountAuditLogsQuery(input: unknown): Promise<PaginatedResult<AccountAuditLogRow> | null>` (first call `getAdminUserOrNull()`; `null` for a non-admin, before any Prisma access).
- `src/features/audit-logs/components/audit-log-tabs.tsx`, `account-audit-log-view.tsx` (new); `src/app/[locale]/(app)/audit-log/page.tsx`: reads `tab`, renders the tabs only when `getAdminUserOrNull()` returns a user.
- `src/features/audit-logs/i18n/{pl,en}.json`: the T5 keys.
- Screenshots with the `gato-ui-screenshots` skill (`/en`, light and dark, desktop and mobile).

### Behaviors

1. Global admin `a-1` (role `admin`, member of `org-A`) with rows: `u-2` `account.profile_updated` `{ fields: ["name"] }` at 10:00 and `u-3` `user.role_changed` `user` to `admin` at 11:00 -> `listAccountAuditLogsQuery({})` returns `totalItems: 2`, items in the order `user.role_changed`, `account.profile_updated`; the page shows "Global role changed" then "Profile updated" (`en`), "Zmieniono rolę globalną" then "Zaktualizowano profil" (`pl`).
2. Superadmin in service mode in `org-B` -> the same two rows (account rows are not per organization).
3. Organization owner `o-1` with `userRole: "user"` -> no tabs on `/audit-log`; `/audit-log?tab=accounts` renders the organization view; `listAccountAuditLogsQuery({})` returns `null` and `prisma.accountAuditLog` is not queried.
4. A plain `admin` with no active organization opening `/audit-log` -> redirected to `/no-organization` (layout rule, open question 8 (a)).
5. No session -> `listAccountAuditLogsQuery` redirects to `/sign-in`.
6. A row with `impersonatedBy: "a-9"` (name `Support Admin`) for subject `Ann` -> the row shows `as Ann, by Support Admin`.
7. No rows -> `No account changes yet` (`en`), `Brak zmian kont` (`pl`).
8. Filter `action=user.role_changed` -> one row; filter `subjectUserId=<u-2>` -> one row; `subjectUserId=not-a-uuid` -> the schema refuses, page 1 unfiltered (same handling as the organization filters).
9. A profile row shows `Changed fields: name` and never a name value (there is none stored); a password row with `method: "reset"` shows `Reset link`.
10. The removal row (`subjectUserId: null`, `newData: { userId: "u-2" }`) shows the subject as the removed id, not a crash.
11. The organization tab is unchanged for a global admin (the existing audit log page tests pass).

### Mutations to kill

- The admin guard removed from the query -> behavior 3.
- Tabs rendered for every role -> behavior 3.
- Sort order reversed -> behavior 1.
- A filter not applied -> behavior 8.

Done when: the behaviors pass, screenshots are attached to the PR and reviewed for layout, `npm run verify` is green.

How to verify yourself: `npm run dev:local`, sign in as the admin `npm run admin:create` made, open `/en/audit-log`, switch to "Accounts" after renaming yourself.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-ui-screenshots` and `gato-code-review` skills.

## T6. `access: "self"` commands

**Branch:** `feat/user-events-t6-self-commands` · Depends on: T1, T1b · Status: done · Who: senior · Estimate: 1 day

Why: `defineCommand` always resolves an organization context, so "change my own name" cannot be a command today: it is a hand-written action with no hooks, no shared impersonation rule, and a cookie-cached session. A fourth access mode gives self-service the same guard order, codes, hooks and dev console trace as every other write. Spec D9, D10, D11.

Versions: none (integration branch).

Seams:

- `src/shared/lib/auth/self-context.ts` (new): `export interface SelfContext { readonly scope: "self"; readonly userId: string; readonly userRole: UserRole; readonly impersonatedBy: string | null }`; `export async function getSelfContext(): Promise<SelfContext>` (reads the session with `query: { disableCookieCache: true }`; no session -> throws `codedError("core.session-expired")`).
- `src/shared/lib/commands/define-command.ts`: `CommandAccess` gains `"self"`; `CommandDefinition` becomes a union so a self command has `context: SelfContext`, `blockedWhenImpersonating: boolean` (required) and no `permission`; `defineCommand` throws `CommandError` at definition for a self command with `permission`, with an `organizationId` field or an `organizationScoped` mark, or without `blockedWhenImpersonating`; `CommandHook` gains optional `scope?: "self"`, and a self hook's `before(input, context: SelfContext)`.
- `src/shared/lib/commands/run-command.ts`: self path: module ownership and enabled, declared, `getSelfContext()`, impersonation, parse, frozen context, self hooks, re-parse, `run`, user events with `userEventOrigin(context)` through the T1b recorder (`emit(name, payload, { tx })` works the same as on the organization path); no service-mode confirmation, no permission, no organization check; a hook whose scope does not match the command's access throws `CommandError`; a self command recording an organization event throws `CommandError`.
- `src/shared/lib/commands/command-trace.ts`: steps recorded for the self path (no `confirmation`, `permission`, `organization`).
- `src/__tests__/server-entrypoints-guard.test.ts` (test-writer): `SESSION_GUARDS` gains `getSelfContext`.

### Behaviors

1. `defineCommand({ key: "account.x", module: "account", access: "self", blockedWhenImpersonating: false, permission: "account.edit", ... })` -> throws `CommandError` `self command account.x must not declare a permission`.
2. A self command whose input has `organizationId: z.string()` -> `self command account.x must not take organizationId`; a field `teamId` marked `organizationScoped` -> `self command account.x must not take an organization-scoped field: teamId`.
3. A self command without `blockedWhenImpersonating` -> `self command account.x must set blockedWhenImpersonating`; the same object literal fails `tsc` (`@ts-expect-error`).
4. Session user `u-1` (`userRole: "user"`, no active organization) runs a self command -> `run` receives context `{ scope: "self", userId: "u-1", userRole: "user", impersonatedBy: null }`, frozen; result success; `getOrgContext` is never called.
5. No session -> result `success: false` with code `core.session-expired`; `run` not called.
6. A superadmin with a service-mode session in `org-B` runs a self command with no confirmation -> success; with a stale confirmation `{ serviceModeConfirmed: true, organizationId: "org-X" }` -> success (ignored).
7. `blockedWhenImpersonating: true` with `impersonatedBy: "a-1"` -> code `core.impersonation-blocked`, `run` not called; `false` -> runs with `impersonatedBy: "a-1"` in the context.
8. `modules.account.enabled: false` -> refused before the session read (the same error `requireModuleEnabled` gives today); `run` not called. A self command not listed in its module's `commands` -> `CommandError` `command not declared by module account: account.x`.
9. Hook `{ id: "legal.reserved-names", scope: "self", before }` on a self command: receives the parsed input and a `SelfContext`; returning `{ name: "Ann B." }` -> `run` receives `{ name: "Ann B." }`; throwing `codedError("legal.name-reserved")` -> result code `legal.name-reserved`; returning `{ name: "" }` (invalid on re-parse) -> `CommandError` `before hooks returned invalid input for account.x`, result the command's `failureCode`.
10. An organization hook (no `scope`) registered for a self command -> the first run throws `CommandError` `command hook legal.x is an organization hook; account.x is a self command`, logged, result the command's `failureCode`; a `scope: "self"` hook on an organization command -> `command hook legal.y is a self hook; users.ban is not a self command`.
11. A self command recording `organizations.timezone-changed` -> `CommandError` `self command account.x may emit only user events: organizations.timezone-changed`, nothing emitted; recording a declared `account.profile-updated` -> the bus receives origin `{ organizationId: null, actorUserId: "u-1", impersonatedBy: null }`.
12. A failed `run` (returns `success: false`) -> no event emitted.
13. Session revoked (row deleted) while the cookie cache is warm -> `getSelfContext()` throws `core.session-expired` (integration).
14. Dev console trace steps for a self command with one hook and one event -> `["module-enabled", "declared", "session", "parse", "hook:legal.reserved-names", "reparse", "run", "event:account.profile-updated"]`.
15. Architecture test: a fixture `"use server"` file whose exported function calls `getSelfContext()` and then Prisma -> passes; the same without the call -> fails with the existing message; an organization command path is unchanged (existing fixtures pass).
16. Existing `member`, `module` and `global-admin` commands behave as before (the existing `run-command` tests pass unchanged).

### Mutations to kill

- The self path calling `getOrgContext()` -> behavior 4.
- `assertServiceModeConfirmed` called on the self path -> behavior 6.
- Impersonation check skipped for self -> behavior 7.
- Any of the three definition checks removed -> behaviors 1 to 3.
- Hook scope check removed -> behavior 10.
- Self command allowed to emit an organization event -> behavior 11.
- `getSelfContext` reading the cookie cache -> behavior 13.

Done when: the behaviors pass, the existing command tests pass unchanged, `npm run verify` and `npm run test:integration` are green.

How to verify yourself: `npm run test -- src/shared/lib/commands src/__tests__/server-entrypoints-guard.test.ts`; T7 is the first real use.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T7. `account.update-name` self command, HTTP `/update-user` closed

**Branch:** `feat/user-events-t7-update-name` · Depends on: T0 merged to `main` (rebase the integration branch first), T6 · Status: done · Who: junior with senior review · Estimate: 0.5 day

Why: the account name form becomes the first self command: a fresh session read, a shared impersonation rule, hooks other modules can add (for example to refuse reserved names) and no empty event for an unchanged save. Closing `/update-user` to direct HTTP calls makes those hooks impossible to bypass with one `fetch`. Spec D12, D13 (open question 1 (a)).

Versions: none (integration branch).

Seams:

- `src/features/account/services/commands/update-account-name-command.ts`: `const updateAccountName = defineCommand({ key: "account.update-name", module: "account", access: "self", blockedWhenImpersonating: false, input: accountNameSchema, failureCode: "account.name-save-failed", invalidInputCode: () => "account.name-invalid", run })`; `run` reads `prisma.user.findUnique({ where: { id: context.userId }, select: { name: true } })`, returns `{ success: true, data: { name } }` without a write when equal, otherwise `auth.api.updateUser({ body: { name }, headers, returnHeaders: true })` and `forwardAuthCookies`; declares no events (the edge emits); `export async function updateAccountNameCommand(input: unknown): Promise<UpdateAccountNameResult>` keeps its name, signature and result.
- `src/features/account/module.ts`: `commands: ["account.update-name"]`; `src/features/account/extension-points.json`: `commands["account.update-name"]` (stable, "Change your own name; self command, hooks get a SelfContext").
- `src/shared/lib/auth/profile-update-path.ts` (new): `export function assertProfileUpdateNotFromHttp(path: string, request: Request | undefined): void` (throws `APIError("FORBIDDEN", { code: "ACCOUNT_PAGE_ONLY", message: "This change is only available on the account page" })` for `/update-user` when `request` is set); called first in `hooks.before` of `src/shared/lib/auth/index.ts`.
- `src/shared/lib/auth/error-messages.ts`: `ACCOUNT_PAGE_ONLY: "core.auth-errors.account-page-only"`.
- `mutation-gate.json`: `critical` gains `src/features/account/services/` (decision 10).
- Tests that call `POST /update-user` over HTTP today (`session-cookie-cache-gate`, `impersonation-block-hook`, `profile-limits`, `account-events`, `account-events-passwords-off` and `password-reset-revocation-bound`, all `*.integration.test.ts` in `src/shared/lib/auth/__tests__/`) are updated by `test-writer` to expect `ACCOUNT_PAGE_ONLY` or to use a server call with headers. Corrected on 2026-12-22: the plan listed `guard-state.integration.test.ts`, which never calls the endpoint.

### Behaviors

1. User `u-1` named `Ann` submits `{ name: "Anna" }` -> `{ success: true, data: { name: "Anna" } }`; the row says `Anna`; one `account.profile-updated` event `{ userId: "u-1", fields: ["name"] }`; the session cookie is forwarded.
2. `{ name: "Ann" }` for a user named `Ann` -> `{ success: true, data: { name: "Ann" } }`; no `auth.api.updateUser` call, no event, no account audit row.
3. `{ name: "" }` -> code `account.name-invalid` with text `Enter your full name (1 to 100 characters).` (`en`); `{ name: <101 characters> }` -> the same code.
4. No session -> code `core.session-expired`.
5. While impersonating (`impersonatedBy: "a-1"`) -> allowed; the event has `impersonatedBy: "a-1"` and the account row names `a-1` (D8, open question 3 (a)).
6. A user with no active organization -> success (the command does not need one).
7. A self hook in a fixture module refusing `"admin"` -> `{ name: "admin" }` returns its code, the row is unchanged, no event.
8. `POST /api/auth/update-user` over HTTP with a valid session cookie and `{ name: "Anna" }` -> HTTP 403 with `code` `"ACCOUNT_PAGE_ONLY"`; the row is unchanged; no event.
9. Server call `auth.api.updateUser({ body: { name: "Anna" }, headers })` (no `request`) -> succeeds (proves the self command path keeps working).
10. `authErrorMessageKey({ code: "ACCOUNT_PAGE_ONLY" })` -> `"core.auth-errors.account-page-only"`, `en` text `This change is only available on the account page.`
11. `account-name-form.tsx` is unchanged (`git diff` on it is empty) and its existing tests pass.
12. `better-auth` failure (`auth.api.updateUser` throws) -> code `account.name-save-failed`.

### Mutations to kill

- The equality skip removed -> behavior 2.
- The skip comparing trimmed input with an untrimmed stored value inverted -> behaviors 1, 2.
- `blockedWhenImpersonating: true` -> behavior 5.
- The HTTP refusal removed or applied to server calls -> behaviors 8, 9.

Done when: the behaviors pass, `npm run verify` and `npm run test:integration` are green, the release-note line "direct HTTP calls to `/api/auth/update-user` are refused with `ACCOUNT_PAGE_ONLY`; call a self command instead" is in the PR description.

How to verify yourself: rename yourself on `/en/account` (works, one event in the dev console), save again unchanged (no event), then `curl -X POST http://localhost:3000/api/auth/update-user -H "cookie: <yours>" -d '{"name":"x"}' -H "content-type: application/json"` (403 `ACCOUNT_PAGE_ONLY`).

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T8. Docs, ADR 101, skills, AGENTS.md

**Branch:** `docs/user-events-t8-docs` · Depends on: T2 to T7 · Status: in progress (the gatojs-docs pull request is not open yet) · Who: junior · Estimate: 0.5 day

Why: the audit behind the spec found that the right pattern existed but nothing told a newcomer about it; skills are where agents look first. Spec D1, D16.

Versions: none (integration branch).

Seams:

- `docs/adrs/101-user-level-facts-are-user-scoped-events-and-account-audit-rows-self-service-writes-are-self-commands.md` (new, `Proposed`): D2 to D14 and D19 in ADR form; cites ADR-71's rejected alternatives (active-organization origin, per-membership fan-out); records the owner's open question 4 = (c) and the correction that organization rows for the five events now come from the commands.
- `docs/adrs/71-account-profile-changes-emit-no-organization-event.md`: status `Superseded by ADR-101`; `docs/adrs/README.md`: rows for 71 and 101.
- `src/features/account/extension-points.json`, `src/features/users/extension-points.json`: a line that a module `auth.ts` `before` hook runs after the core impersonation check and must not widen a request the core already approved; profile limits are checked again after module hooks (D14); regenerate `EXTENSION_POINTS.md` and `src/extension-points.generated.ts` with `npm run gato -- generate`.
- `.agents/skills/gato-extend/SKILL.md`: rows "react to a change of a user's own account" (`account.profile-updated`, `account.password-changed`, `users.*` user events, sync or queued to a `system` job) and "add a rule to a self-service action" (a `scope: "self"` hook on `account.update-name`).
- `.agents/skills/gato-new-module/SKILL.md`: self-service settings use `access: "self"` commands, not a hand-written action with `requireUser()`.
- `AGENTS.md` under "Data and organizations": one line: "Self commands (`access: "self"`) act on the signed-in user's own account, are not organization data and have no service-mode confirmation; the UI calls them directly, not through `useServiceModeAction().run`."
- gatojs-docs PR: events (user scope), commands (`access: "self"`), the "Extending users and accounts" guide outline (audit note section 7).

### Behaviors

1. `npm run gato -- doctor --agents` -> passes (AGENTS.md size limit).
2. `src/__tests__/architecture/cited-paths-exist.test.ts` -> passes for every path the new text cites.
3. `npm run gato -- generate && git diff --exit-code` -> clean after the commit.

### Mutations to kill

None (documentation only).

Done when: the gatojs-docs PR is open and linked from this PR, `npm run verify` is green.

How to verify yourself: read the two skill rows as a newcomer and follow them to the files they name.

Gates: `npm run verify`; the `gato-code-review` skill.

## T9. Optional: `auth.change-password` self command

**Branch:** `feat/user-events-t9-change-password` · Depends on: T6, T7 · Status: todo (optional; skip without blocking T10) · Who: junior · Estimate: 2 to 3 h

Why: the password change gets the same shape as the name change: impersonation refused by the command before better-auth is reached, a fresh session read, and hooks (for example a project password-history rule). The event still comes from the edge (T2), so this task adds no event. Spec D12 (last sentence).

Versions: none (integration branch).

Seams:

- `src/features/auth/services/commands/change-password-command.ts`: `const changePassword = defineCommand({ key: "auth.change-password", module: "auth", access: "self", blockedWhenImpersonating: true, input: z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(1) }), failureCode: "auth.password-change-failed", run })`; `run` keeps `revokeOtherSessions: true` and `forwardAuthCookies`; `export async function changePasswordCommand(currentPassword: string, newPassword: string): Promise<ChangePasswordResult>` keeps its signature.
- `src/features/auth/module.ts`: `commands: ["auth.change-password"]`; `src/features/auth/extension-points.json`: the command entry.

### Behaviors

1. `changePasswordCommand("old-pass-1", "new-pass-123")` for `u-1` -> success; better-auth received `revokeOtherSessions: true`; one `account.password-changed` event (from the edge) with `method: "change"`, `otherSessionsRevoked: true`.
2. While impersonating -> code `core.impersonation-blocked`; `auth.api.changePassword` not called.
3. No session -> code `core.session-expired`.
4. Wrong current password -> code `auth.password-change-failed`; no event.
5. A self hook in a fixture module refusing -> its code; better-auth not called.

### Mutations to kill

- `blockedWhenImpersonating: false` -> behavior 2.
- `revokeOtherSessions: false` -> behavior 1.

Done when: the behaviors pass and the existing change-password tests (including #481's integration test) pass.

How to verify yourself: change your password on `/en/account` in two browsers; the other browser is signed out.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill.

## T10. Versions, `gatoFormat`, release note, branch review

**Branch:** `chore/user-events-t10-release` · Depends on: T1 to T8, including T1b (and T9 if taken) · Status: todo · Who: junior with senior review · Estimate: 2 to 3 h

Why: one bump for the whole feature, with the breaking edges named one by one so a project upgrading knows what to check. Spec D17, D5 outcome (one release-note line per event).

Versions: the one bump (see Versions).

Seams:

- `gato/modules/`: `core.json` 0.79.0, `audit-logs.json` 0.10.0, `api-keys.json` 0.9.1, `uploads.json` 0.11.1, `jobs.json` 0.14.1 (these four with `requiresCore` `>=0.79.0`) and `storage.json` 0.3.2; `gato/gato.json` `gatoFormat` 23; `packages/gato-cli/src/source/format.ts` adds 23 to `SUPPORTED_GATO_FORMATS` and `SUPPORTED_BASE_FORMATS`, `packages/create-gato-app/src/gato-format.ts` adds 23; `packages/gato-cli` 0.39.0 and `packages/create-gato-app` 0.6.12, also in `package-lock.json`; the rebuilt `.gato/bin/gato.mjs`; `npm run gato -- state sync` last.
- Tests (test-writer): `packages/gato-cli/src/commands/__tests__/update-format-23.test.ts`, `packages/gato-cli/src/source/__tests__/format.test.ts`, `packages/create-gato-app/src/__tests__/gato-format.test.ts`, `src/shared/lib/events/__tests__/queued-scope-users-events.test.ts` and `scripts/gato/__tests__/user-events-release.test.ts`, which pins the versions.
- Release note (PR description and gatojs-docs release notes):
  - `users.banned` is user-scoped: `event.scope` is `"user"`, `event.organizationId` is `null`, `event.actorUserId` is the admin; a queued subscriber must name a `system` job; the organization audit row `user.suspended` is still written in the admin's active organization, now by `users.ban`.
  - `users.unbanned`: the same; organization row `user.unsuspended` written by `users.unban`.
  - `users.removed`: the same; organization row `user.removed` written by `users.remove`; the account row has no subject (the user is gone).
  - `users.sessions-revoked`: the same; organization row `user.sessions_revoked` written by `users.revoke-sessions`.
  - `users.password-reset-sent`: the same; organization row `user.password_reset_sent` written by `users.send-password-reset`.
  - New user events `account.profile-updated`, `account.password-changed`, `users.role-changed`; `DomainEvent` gains `scope`; `AnyDomainEvent` and `UserDomainEvent` for subscribers that handle both.
  - `AuditEvent` is a union: a project audit sink that reads `event.organizationId` as a string no longer compiles; branch on `isAccountAuditEvent(event)`.
  - Direct HTTP calls to `/api/auth/update-user` are refused with `ACCOUNT_PAGE_ONLY`.
  - Not in this note, because already released: the limits on `name` and `image` (T0, #511, in 0.119.1) and the sign-out of the other sessions after a password change (#481, in 0.117.1).
  - New table `account_audit_logs`: run `npx prisma migrate dev` after `gato update`.
  - Queued subscribers can enqueue in the emitter's transaction (T1b): `emit(name, payload, { tx })` in a command, `emitEvent(origin, name, payload, { tx })` plus `afterCommit()` outside one; `emitEvent` now returns `{ afterCommit }` (callers that ignored its `void` result are unaffected). `api-keys`, `uploads`, `organizations.update-timezone`, `users.ban`, `users.unban`, `users.remove`, `users.revoke-sessions` and `users.set-role` pass `tx`; `users.send-password-reset` has no write of its own and keeps the old gap; events emitted at the better-auth edge keep the old gap (ADR-61 and ADR-74 amendments).

### Behaviors

1. `gato update` from the previous release on a fixture project -> the schema gains `AccountAuditLog` and the two `User` relations; `npm run verify` in the fixture is green.
2. The previous `gato-cli` on the new `gatoFormat` -> exits with the existing `update gato-cli` message.
3. A fixture project with a queued subscriber of `users.banned` pointing at an `organization` job -> its `npm test` fails at `queued-scope-registry.project.test.ts` with the T1 behavior 6 line.

### Mutations to kill

- The new format missing from `SUPPORTED_GATO_FORMATS` -> behavior 1.

Done when: the PR from `feat/user-events` to `main` is open with the release note, the whole-branch reviews are done, CI is green.

How to verify yourself: `npm run verify`, `npm run test:integration`, `npm run test:e2e` on the integration branch.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:e2e`; `npm run test:mutation:gate`; the whole-branch `gato-code-review` and `gato-security-review` skills.

## Versions (the one bump, in T10)

| Item                           | Change                                                | Why                                                                                                                          |
| ------------------------------ | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `gato/modules/core.json`       | minor, 0.78.1 -> 0.79.0                               | bus scope, transactional emit, self commands, edge events, users events, timezone day bounds; `account` and `users` are core |
| `gato/modules/audit-logs.json` | minor, 0.9.1 -> 0.10.0; `requiresCore` `>=0.79.0`     | `AccountAuditLog`, `schemaRelations`, subscribers, prune job, Accounts tab, date filters in the organization's timezone      |
| `gato/modules/api-keys.json`   | patch, 0.9.0 -> 0.9.1; `requiresCore` `>=0.79.0`      | its commands pass `tx` to `emit` (T1b)                                                                                       |
| `gato/modules/uploads.json`    | patch, 0.11.0 -> 0.11.1; `requiresCore` `>=0.79.0`    | `uploads.delete` passes `tx` to `emit` (T1b)                                                                                 |
| `gato/modules/jobs.json`       | patch, 0.14.0 -> 0.14.1; `requiresCore` `>=0.79.0`    | the job registry reads the scope of an event through `declaredEventScope` (T1)                                               |
| `gato/modules/storage.json`    | patch, 0.3.1 -> 0.3.2                                 | exports `assertKeyInScope` so `uploads.delete` checks the key before its transaction (T1b)                                   |
| `gato/gato.json` `gatoFormat`  | 22 -> 23                                              | owner decision D5: five `users.*` events change scope (D17)                                                                  |
| `packages/gato-cli`            | minor, 0.38.0 -> 0.39.0                               | format 23 in `SUPPORTED_GATO_FORMATS` and `SUPPORTED_BASE_FORMATS` (open question 3)                                         |
| `packages/create-gato-app`     | patch, 0.6.11 -> 0.6.12; depends on `gato-cli` 0.39.0 | format 23 in `SUPPORTED_GATO_FORMATS`; no wizard change                                                                      |
| other modules                  | unchanged                                             | `account`, `users`, `auth` and `devtools` are core (`src/features/devtools/**` is in `gato/modules/core.json` `files`)       |
| GatoJS version                 | minor via semantic-release                            | `feat(events):`                                                                                                              |

T0 shipped on `main` without a manifest bump (as #469 and #481): #511, released in 0.119.1.

## Open questions

Each has a recommendation, so the owner can answer "yes".

1. **Organization audit rows for the five `users.*` events.** The spec says the commands write them through `trackAudit` and they "stay as they are"; on `main` they are written by `audit-logs` subscribers that need `event.organizationId`, which a user event no longer has. Options: (a) move the five writes into the commands (same action, entity and data, in the admin's active organization), so an organization's audit view is unchanged, and add account rows (Recommended, planned in T3); (b) only account rows: the organization view stops showing suspensions and removals, a second break in the same release; (c) keep organization subscribers and pass the admin's organization in the payload: puts organization data back into a user event.
2. **The account row for `users.removed`.** The subject's `User` row is deleted before the event, so a foreign key with `onDelete: Cascade` cannot point at it. Options: (a) nullable `subjectUserId`, the removal row stored with `subjectUserId: null` and `newData: { userId }` (Recommended, planned in T4); (b) no account row for removals (the organization row from question 1 still records it); (c) a subject column without a foreign key: history survives erasure, against D7's "erasing a user erases their account history".
3. **`gato-cli` release for the `gatoFormat` bump.** Spec D17 says no `gato-cli` change, but the CLI refuses an unknown format. Options: (a) `gato-cli` minor with the new value in both format lists, `create-gato-app` patch (Recommended, planned in T10); (b) do not bump `gatoFormat` and rely on the release note: contradicts the owner's decision on question 4 of the spec.
4. **Social sign-up names and the Prisma backstop (overlap with DX 5).** An OAuth profile name over 100 characters, a name with control characters or a non-https picture would make `user.create` throw, so sign-in fails. Options: (a) DX 5's `mapProfileToUser` normalizes the profile (trim, strip control characters, cut to 100, `image` to `null` unless a valid https URL) and DX 5's plan carries a test for it (Recommended); (b) the backstop silently rewrites values on `create`: hides programming bugs elsewhere.
5. **Order against DX 5 and mail.** All three bump `gatoFormat`, core and `gato-cli`. Options: (a) first to merge takes the next values, the others rebase their T10 (Recommended); (b) fix an order now (for example this plan before DX 5, because DX 5 T3 tests `/update-user`).
