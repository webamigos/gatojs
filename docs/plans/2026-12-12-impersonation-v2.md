# Impersonation v2: plan

Spec: [`2026-12-12-impersonation-v2.md`](../specs/2026-12-12-impersonation-v2.md) (accepted; D1 to D8 and Q1 to Q7 stay as decided). Base: `main` at `7bfe3110` (`core` 0.63.3, `audit-logs` 0.7.0, `api-keys` 0.8.0, `packages/env` 0.3.0, better-auth 1.7.30 installed, `gatoFormat` 15). Task mode: strict (the GatoJS repository, `gato/gato.json`).

Integration branch: `feat/impersonation-v2` (created from `origin/main` before the first task). Tasks merge into it without bumping versions; the final pull request `feat/impersonation-v2` into `main` bumps once (see "Versions") and carries the release note. Reason: seven tasks, shared version files, and `src/shared/lib/auth/index.ts` is touched by T2, T3, T4, T5 and T6.

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. `.gato/phase` = `implement` in the implementer's worktree; a different agent makes them green, tests locked.
3. `test-reviewer` runs its checklist, then once at the end `npm run test:mutation:task -- <changed production files>` (all of `src/shared/lib/auth/` is `critical` in `mutation-gate.json`: no surviving mutant without a human-approved `allowed` entry; agents only propose).
4. Gates: `npm run verify`; `npm run test:integration` (every task that touches data or hooks); `npm run verify --prefix packages/gato-cli` for T7 (manifests); the `gato-code-review` skill; `gato-security-review` where marked.

Stryker `mutate` globs cover `src/shared/lib/**`, `src/features/**/services/**` and `contracts/**`, not `components/**`. Every rule needing a mutation test therefore lives in `src/shared/lib/auth/`, `services/` or `contracts/`; React files only render what those return.

## Verified against the code (spec deltas)

Findings from re-reading the code and better-auth 1.7.30 (`node_modules/better-auth/dist`). Where the spec and the code disagree the plan below follows the code and says so.

1. **Closing `/admin/impersonate-user` cannot be a plain `CLOSED_ADMIN_PATHS` entry (D1).** The `before` hook runs for server-side `auth.api.*` calls that carry headers too, so the `users.start-impersonation` command's own call would be refused. Plan: leave `CLOSED_ADMIN_PATHS` untouched (it feeds `admin-access-closed-paths.test.ts` and `closed-admin-endpoints.integration.test.ts`) and add a rule "refused unless an `AsyncLocalStorage` start scope is open", modelled on `src/shared/lib/auth/invite-signup-scope.ts` (including its `globalThis` shared store for the bundled-chunks case). The same scope carries the reason into `session.create.before` (see 2).
2. **The reason reaches the session through `session.additionalFields`, not a second write (D2).** `createSession(userId, true, { impersonatedBy, expiresAt }, true)` takes no custom fields. Declare `session.additionalFields.impersonationReason` (`type: "string"`, `required: false`, `input: false`) in `betterAuth({...})` and fill it in the existing `databaseHooks.session.create.before` from the scope. Fallback if the adapter does not persist it: a `prisma.session.update` in `session.create.after` before the event is emitted. The `getSession` response then carries `impersonationReason`, which the banner needs.
3. **The notice cannot be sent by a bus subscriber (D5).** A `users` subscriber would import `mailer.ts`, which imports `.tsx` React templates, and `src/__tests__/architecture/worker-graph-stays-next-free.test.ts` forbids that for subscribers. Plan: send the notice from the same `session.create.after` hook that emits `users.impersonation-started`, through a dynamic `import("@/shared/lib/mailer")` (the `sendResetPassword` pattern in `auth/index.ts`). Same observable behaviour, one email per created session, failure logged and swallowed.
4. **No `User.locale` exists, and the mailer and all templates are Polish literals (D5).** "In the user's locale when known" reduces to the app default locale. T6 adds a `locale: "pl" | "en"` prop to the new template only (default from `routing.defaultLocale` in `src/i18n/routing.ts`; the call site is the auth hook, not the worker), and does not translate the existing templates.
5. **The reused codes `users.reason-required` and `users.reason-too-long` say "suspension" (D2).** `src/features/users/i18n/{pl,en}.json` texts are "Enter a reason for the suspension". T2 rewords both to neutral text (table below); the suspend dialog tests that assert the old text are updated by `test-writer`.
6. **`getImpersonatedByUserId()` reads the cookie-cached session** (`readSession` in `src/shared/lib/auth/helpers.ts` has no `disableCookieCache`) and is what `resolveAccountAction` uses for `users.impersonating`. A stale cache can show "not impersonating". T5 switches `resolveAccountAction` and the new start command to `context.impersonatedBy` (authoritative, from T1).
7. **`/admin/*` as a blocked prefix must exempt `/admin/stop-impersonating`** (D4: "stopping must always work"). `isGuardedAdminPath` covers only `/admin/create-user` and `ADMIN_TARGET_PATHS`, so `/admin/list-users`, `/admin/get-user`, `/admin/has-permission` are not guarded today; they matter when a superadmin impersonates an admin (the session user then has admin permissions).
8. **The kit commits no migrations (ADR-13; `prisma/migrations/` is git-ignored).** "One migration `impersonation-v2`" means: schema changes in `prisma/schema/auth.prisma` and `prisma/schema/audit-logs.prisma` plus an upgrade note; projects run `npx prisma migrate dev --name impersonation-v2`. Recommendation: one migration for the project (both columns are nullable, no backfill, one upgrade step), two schema edits in two tasks (T1 adds the audit column, T2 the session column). `test:integration` pushes the schema (`src/test/integration/push-schema.ts`), so tests see both.
9. **`forwardAuthCookies` lives in the `account` feature** (`src/features/account/services/forward-auth-cookies.ts`). `users` importing from `account` crosses a feature boundary; T2 moves it to `src/shared/lib/auth/forward-auth-cookies.ts` and re-exports nothing (update the importers).
10. **`DomainEvent` attribution stops at the bus.** `JobOrigin` (`src/shared/lib/jobs/origin.ts`, `envelope.ts`) has no `impersonatedBy`; a queued subscriber's job loses it. Decision for this plan: out of scope (jobs run as `SYSTEM`); risk R3.

### better-auth endpoint list of D4, re-read from 1.7.30

Core routes (`dist/api/routes`), admin plugin (`dist/plugins/admin/routes.mjs`), organization plugin (`dist/plugins/organization/routes`).

| Spec path | In 1.7.30 | Plan |
| --- | --- | --- |
| `/change-password`, `/change-email`, `/update-user`, `/delete-user`, `/link-social`, `/unlink-account` | present | blocked (`/update-user` only when `data` carries `email`) |
| `/set-password` | **absent as an HTTP route** (server-only API) | listed anyway (harmless; covers a version that adds it); no test on a real path |
| `/revoke-session`, `/revoke-sessions`, `/revoke-other-sessions`, `/list-sessions` | present | blocked |
| `/organization/delete`, `/organization/leave`, `/organization/update-member-role` | present | blocked |
| `/two-factor/*`, `/passkey/*` | none installed | blocked by prefix, tested with a fake plugin path |
| `/admin/*` | present (`/admin/stop-impersonating` among them) | blocked by prefix, `/admin/stop-impersonating` exempt (finding 7) |
| not in the spec | `/delete-user/callback`, `/update-session`, `/get-access-token`, `/refresh-token`, `/organization/invite-member`, `/organization/remove-member`, `/organization/create-role`, `/organization/update-role`, `/organization/delete-role` | **added**: `/delete-user/callback` (completes a deletion), `/get-access-token` and `/refresh-token` (return the target's OAuth tokens), `/organization/invite-member` (would hand the actor lasting access through an invited address), `/organization/create-role`, `/organization/update-role`, `/organization/delete-role` (permissions). `/update-session` and `/organization/remove-member` stay allowed (support may need them; spec leaves member removal unblocked) |

The additions are the one place the plan extends D4; the spec said the list would be re-read. T5 also flags `users.invite` (see T5): the command twin of `/organization/invite-member`.

## Messages and locale

`pl` and `en` text from the first commit. Command errors are codes; API-only better-auth errors keep Polish literals plus a stable code.

| Key | pl | en |
| --- | --- | --- |
| `users.errors.reason-required` (reworded) | Podaj powód | Enter a reason |
| `users.errors.reason-too-long` (reworded) | Powód może mieć najwyżej 500 znaków | The reason can have at most 500 characters |
| `users.errors.impersonation-start-failed` | Nie udało się zalogować jako ten użytkownik | Could not sign in as this user |
| `users.errors.impersonation-no-organization` | To konto nie należy do żadnej organizacji, więc nie można się pod nie podszyć | This account has no organization, so you cannot sign in as it |
| `users.impersonate-dialog-title` | Zaloguj jako {name} | Sign in as {name} |
| `users.impersonate-reason-label` | Powód (np. numer zgłoszenia) | Reason (for example a ticket number) |
| `users.impersonate-submit` | Zaloguj | Sign in |
| `users.banner-reason` | Powód: {reason} | Reason: {reason} |
| `users.banner-remaining` | Pozostało {minutes} min | {minutes} min left |
| `users.banner-ending-soon` | Sesja wkrótce wygaśnie | This session ends soon |
| `users.blocked-hint` | Niedostępne, gdy działasz jako inny użytkownik | Not available while you act as another user |
| `core.errors.impersonation-blocked` | Ta czynność jest niedostępna, gdy działasz jako inny użytkownik. Wróć najpierw do własnego konta. | This action is not available while you act as another user. Return to your own account first. |
| `audit-logs.action-impersonation-started` | Rozpoczęto podszywanie się | Impersonation started |
| `audit-logs.action-impersonation-stopped` | Zakończono podszywanie się | Impersonation ended |
| `audit-logs.impersonated-by` | jako {target}, przez {actor} | as {target}, by {actor} |

Removed: `users.errors.impersonation-log-failed` (code and both texts). Better-auth API literal for blocked paths: `Ta czynność jest niedostępna, gdy działasz jako inny użytkownik`, code `IMPERSONATION_BLOCKED`, status 403. Email texts are in T6.

## Waves

| Wave | Tasks | Notes |
| --- | --- | --- |
| 1 | T1, T2 | Parallel: T1 touches `org-context.ts`, `audit.ts`, `events/`, `audit-logs` sink; T2 touches `auth/index.ts`, `admin-access.ts`, the `users` command and dialog. No shared file. |
| 2 | T3, T5 | T3 needs T1 and T2; T5 needs T1. Both touch `auth/index.ts`: T3 and T5 put their logic in new files (`impersonation-plugin.ts`, `impersonation-block.ts`) and edit `index.ts` by one registration each; merge conflicts on the integration branch are small. |
| 3 | T4, T6 | Both need T3. T4 edits `auth/index.ts` (`admin()` option) and the banner; T6 edits the `session.create.after` call site and the mailer. |
| 4 | T7 | Docs, ADR, upgrade notes, e2e, versions. Optional D7 only after the dev console Context tab exists on `main`. |

## T1. Core attribution: `OrgContext.impersonatedBy`, `AuditLog.impersonatedBy`

**Branch:** `feat/impersonation-attribution` (into `feat/impersonation-v2`) · Depends on: none · Status: done · Security review: via the `gato-ship` diff trigger (touches `org-context.ts`).

Versions: none (integration branch). Final bump: `core`, `audit-logs`.

Seams:

- `prisma/schema/audit-logs.prisma`: `AuditLog.impersonatedBy String? @map("impersonated_by")` and `@@index([organizationId, impersonatedBy])`. Plain id, no relation (no `schemaRelations` change; the audit view resolves the name by one query).
- `src/shared/lib/auth/org-context.ts`: `OrgContext.impersonatedBy: string | null`; set in all three return paths from the authoritative session (`readSession` already passes `disableCookieCache: true`); `recordContext` probe fields unchanged.
- `src/shared/lib/audit.ts`: `AuditEvent.impersonatedBy?: string | null`; `auditActor(context)` returns `Pick<AuditEvent, "organizationId" | "actorUserId" | "serviceMode" | "impersonatedBy">`.
- `src/shared/lib/events/define-events.ts`: `EventOrigin.impersonatedBy?: string | null`, `DomainEvent.impersonatedBy: string | null`, `eventOrigin(context)` copies it. `src/shared/lib/events/event-bus.ts`: copies it into the frozen event and into `EventIdentity` for the devtools record (`src/shared/lib/devtools/kinds.ts` `EventEntryData` gets `impersonatedBy: string | null`).
- `src/features/audit-logs/services/write-audit-log.ts`: `impersonatedBy: event.impersonatedBy ?? null` in `prisma.auditLog.create`.
- `src/features/audit-logs/services/organization-audit-subscribers.ts`: `auditOrigin(event)` adds `impersonatedBy: event.impersonatedBy`.
- Every test double that builds an `OrgContext` (`src/test/`, command and component tests) gets the field: done by `test-writer`.

### Behaviors

1. Authoritative session `{ user.id: "u-target", session.impersonatedBy: "u-admin", activeOrganizationId: "org-a" }`, target a member of `org-a` -> `getOrgContext()` returns `userId: "u-target"`, `impersonatedBy: "u-admin"`, `serviceMode: false`.
2. Same session without `impersonatedBy` (and with `null`) -> `impersonatedBy: null`.
3. `getSession` is called with `query.disableCookieCache === true` -> the value is read from that response, never from a cookie-cached one.
4. Superadmin (no membership) entering `org-a` through service mode, `impersonatedBy: null` -> `serviceMode: true`, `impersonatedBy: null`.
5. `auditActor({ userId: "u-target", organizationId: "org-a", serviceMode: false, impersonatedBy: "u-admin", ... })` -> `{ organizationId: "org-a", actorUserId: "u-target", serviceMode: false, impersonatedBy: "u-admin" }`; with `impersonatedBy: null` -> `impersonatedBy: null`.
6. `writeAuditLog({ ..., impersonatedBy: "u-admin" })` -> `auditLog.create` called with `data.impersonatedBy: "u-admin"`; event without the field -> `data.impersonatedBy: null`.
7. Event emitted from a command with context `impersonatedBy: "u-admin"` -> subscriber receives `event.impersonatedBy === "u-admin"`; emitted with an origin without it -> `null`.
8. The `users.invited` audit subscriber for an event with `impersonatedBy: "u-admin"` files a row with `impersonatedBy: "u-admin"` and `actorUserId` unchanged.
9. Isolation (integration, real Postgres): `writeAuditLog` for `org-a` with `impersonatedBy: "u-admin"`, then the audit query in `org-b` -> 0 rows; in `org-a` -> 1 row with `impersonatedBy: "u-admin"`.
10. A `before` command hook that returns a different `organizationId` is still rejected (existing rule unchanged by the added field): `CommandError("organization-scoped field rejected ...")`.

### Mutations to kill

- Dropping `impersonatedBy` from any of the three `getOrgContext` returns -> behaviors 1 and 4.
- Reading it from the cookie-cached session (removing `disableCookieCache`) -> behavior 3.
- `auditActor` returning `context.impersonatedBy` as `undefined` instead of `null`, or swapping it with `userId` -> behavior 5.
- Dropping the field in `writeAuditLog`, `auditOrigin`, `eventOrigin` or the bus `Object.freeze` -> behaviors 6, 7, 8.
- Removing the `organizationId` filter from the audit query used in behavior 9 -> behavior 9.

Gates: `npm run verify`; `npm run test:integration`; `gato-code-review`.

## T2. Reason, start command, closed direct endpoint

**Branch:** `feat/impersonation-start` · Depends on: none · Status: done · **Security review: required** (auth hook, new command, endpoint closure).

Versions: none (integration branch).

Seams:

- `prisma/schema/auth.prisma`: `Session.impersonationReason String? @map("impersonation_reason")` (nullable, no backfill).
- `src/shared/lib/auth/impersonation-start-scope.ts` (new): `withImpersonationStart<T>(reason: string, run: () => Promise<T>): Promise<T>`, `readImpersonationStart(): { reason: string } | undefined`; `AsyncLocalStorage` kept on `globalThis` under `Symbol.for("gatojs.auth.impersonation-start")`, as `invite-signup-scope.ts` does.
- `src/shared/lib/auth/admin-access.ts`: `assertAdminActionAllowed` gets input `impersonationStartOpen: boolean`; for `IMPERSONATE_PATH` it throws `forbidden("Ta akcja jest dostępna tylko w panelu użytkowników")` when false, then runs the existing `canImpersonate` check. `CLOSED_ADMIN_PATHS` and `ADMIN_TARGET_PATHS` unchanged.
- `src/shared/lib/auth/index.ts`: pass `impersonationStartOpen: readImpersonationStart() !== undefined` in the existing `isGuardedAdminPath` branch; `session.additionalFields.impersonationReason` (finding 2); `databaseHooks.session.create.before` adds `impersonationReason` only when `session.impersonatedBy` is set and a scope is open.
- `src/shared/lib/auth/forward-auth-cookies.ts` (moved from `src/features/account/services/forward-auth-cookies.ts`): `forwardAuthCookies(responseHeaders: Headers): Promise<void>`; update the importers.
- `src/features/users/contracts/user-impersonation.schemas.ts` (new): `startImpersonationSchema = z.object({ userId: z.string().min(1), reason: <trimmed 1..500> })`, reusing the suspension reason schema fragment from `user-suspension.schemas.ts` (extract it to one shared export, do not copy).
- `src/features/users/services/commands/start-impersonation-command.ts` (new, `"use server"`): `startImpersonationCommand(input: unknown, confirmation?: unknown): Promise<OperationResult<{ userId: string }>>` via `runCommand`; command `{ key: "users.start-impersonation", module: "users", access: "global-admin", failureCode: "users.impersonation-start-failed", deniedCode: "core.denied", invalidInputCode, events: [] }`. Run order: refuse when `context.impersonatedBy !== null` (`users.impersonating`); refuse self (`users.self`); read the target role and refuse by `canImpersonate` (`core.denied`); refuse a target with no default organization (`getDefaultActiveOrganizationId(userId) === null` -> `users.impersonation-no-organization`); then `withImpersonationStart(reason, () => auth.api.impersonateUser({ body: { userId }, headers: await headers(), returnHeaders: true }))` and `forwardAuthCookies`.
- `src/features/users/module.ts`: add `"users.start-impersonation"` to `commands`; `src/features/users/contracts/error-codes.ts`: add `users.impersonation-start-failed`, `users.impersonation-no-organization`.
- `src/features/users/components/users-manager.tsx` and a new `impersonate-user-dialog.tsx` (pattern of `suspend-user-dialog.tsx` and `useServiceModeAction().run`): ask the reason, call the command, `router.push("/")` then refresh. The old `authClient.admin.impersonateUser` call and `logImpersonationStartCommand` call are removed here.
- `src/features/users/i18n/{pl,en}.json`: keys from "Messages" (dialog, errors, reworded reason texts).

### Behaviors

1. Superadmin (service mode confirmed) starts on `{ userId: "u-target", reason: "TICKET-42" }`, target role `user`, member of `org-a` -> `{ success: true, data: { userId: "u-target" } }`, a session row exists for `u-target` with `impersonatedBy: "u-super"`, `impersonationReason: "TICKET-42"`, and the response cookies were forwarded.
2. Reason `"  TICKET-42  "` -> stored `"TICKET-42"`.
3. Reason `""`, `"   "` -> `{ success: false, code: "users.reason-required", error: "Enter a reason" }` (and the `pl` text "Podaj powód"); no session created, `auth.api.impersonateUser` not called.
4. Reason of 500 characters -> succeeds; 501 -> `code: "users.reason-too-long"`.
5. Admin with `ADMIN_IMPERSONATION=false` -> `code: "core.denied"`; admin with the flag on and target `user` -> succeeds; admin with the flag on and target `admin` -> `core.denied`; any actor and target superadmin -> `core.denied`; a `member`-role org user (not a global admin) -> `core.denied`.
6. Target without any membership -> `code: "users.impersonation-no-organization"`, message "This account has no organization, so you cannot sign in as it"; no session created.
7. Called while the actor's session already has `impersonatedBy` set (chained) -> `code: "users.impersonating"`, no new session; same when the cookie cache would say `null` (authoritative read).
8. `userId` equal to the actor's id -> `code: "users.self"`.
9. Superadmin in service mode without the confirmation -> `core.service-mode-confirmation-required` (existing contract), nothing written.
10. Unknown `userId` -> `code: "users.user-not-found"`.
11. Direct `POST /admin/impersonate-user` through the auth handler with a valid superadmin session and no scope -> 403, message `Ta akcja jest dostępna tylko w panelu użytkowników`, no session created. The same call inside `withImpersonationStart` passes `assertAdminActionAllowed`.
12. Inside a scope, an admin without the flag still gets `Brak uprawnień do podszycia się pod tego użytkownika` (the ADR-20 rule still runs after the scope check).
13. `/admin/stop-impersonating` is unaffected by the scope (still reachable).
14. Scope isolation: two concurrent starts with reasons `"A"` and `"B"` store `"A"` and `"B"` on their own sessions; after `withImpersonationStart` returns, `readImpersonationStart()` is `undefined`.
15. A normal sign-in session has `impersonationReason: null`.
16. Isolation (integration): the new session's `activeOrganizationId` is the target's oldest membership (`org-a`), not the actor's active organization.
17. Component: dialog submit disabled while the reason is empty; submit calls the command with the trimmed reason; the translated error from the command is shown.

### Mutations to kill

- Removing `trim`, `<` vs `<=` at 500, skipping the schema before `auth.api.impersonateUser` -> behaviors 2, 3, 4.
- Dropping the scope check (leaving the endpoint open) or inverting it -> behavior 11, 12.
- Scope store not on `globalThis`, or never exited -> behavior 14 (and the shared-store test pattern of `invite-signup-scope-shared-store.test.ts`).
- Granting the command to a non-global-admin, or to an admin without the flag -> behavior 5.
- Removing the no-organization refusal -> behavior 6.
- Reading the chained check from the cached session -> behavior 7.
- Setting `impersonationReason` for non-impersonation sessions -> behavior 15.

Gates: `npm run verify`; `npm run test:integration`; `gato-security-review`; `gato-code-review`.

## T3. Server-side start and stop events, audit subscriber, removal of the browser log commands

**Branch:** `feat/impersonation-events` · Depends on: T1, T2 · Status: done · **Security review: required** (auth hooks).

Versions: none (integration branch). Final bump: `core`, `audit-logs`.

Seams:

- `src/shared/lib/events/core-events.ts`: `"users.impersonation-started": z.object({ targetUserId: z.string(), reason: z.string(), sessionId: z.string(), expiresAt: z.string() })`; `"users.impersonation-stopped": z.object({ targetUserId: z.string(), sessionId: z.string(), durationSeconds: z.number().int().nonnegative(), endedBy: z.literal("actor") })`. The actor is the event's `actorUserId`; no email, name or IP.
- `src/shared/lib/auth/impersonation-events.ts` (new, Next-free): `buildImpersonationStarted(session: { id; userId; impersonatedBy; impersonationReason; activeOrganizationId; expiresAt }, actorMembership: boolean)` and `buildImpersonationStopped(session, now: Date, actorMembership: boolean)` returning `{ origin: EventOrigin; name; payload }` or `null` when `activeOrganizationId` is null; `serviceMode` true when the actor is a superadmin without membership in that organization.
- `src/shared/lib/auth/index.ts`: `databaseHooks.session.create.after` calls the builder and `emitEvent` when `session.impersonatedBy` is set (emit failure logged, never throws, like `eventsPlugin`'s `emitLogged`); keeps `trackServiceModeEntry`.
- `src/shared/lib/auth/impersonation-plugin.ts` (new, `id: "gato-impersonation"`): a `before` hook with matcher `path === "/admin/stop-impersonating"` that reads the authoritative session (`getAuthoritativeSessionFromCtx`), and when `impersonatedBy` is set emits `users.impersonation-stopped` with `durationSeconds = floor((now - session.createdAt) / 1000)`. Registered in `plugins` next to `eventsPlugin`.
- A `logger.info("[AUTH] impersonation started" | "stopped", { actorUserId, targetUserId, organizationId, reason?, durationSeconds? })` line in both paths regardless of `audit-logs`.
- `src/features/audit-logs/services/organization-audit-subscribers.ts`: `users.impersonation-started` -> `trackAudit({ ...auditOrigin(event), action: "impersonation.started", entityType: "user", entityId: payload.targetUserId, newData: { targetUserId, reason, expiresAt } })`; `users.impersonation-stopped` -> `action: "impersonation.stopped"`, `newData: { targetUserId, durationSeconds }`. Subscriber ids `audit-logs.impersonation-started` and `audit-logs.impersonation-stopped`.
- `src/features/audit-logs/module.ts` `auditActions` (+ `src/features/audit-logs/i18n/{pl,en}.json`, `components/audit-action-labels.ts` if it keeps its own map): the two actions and labels.
- Audit view: `AuditLogRow.impersonatedBy: { id: string; name: string } | null`; `src/features/audit-logs/services/queries/audit-log-queries.ts` resolves names with one `prisma.user.findMany({ where: { id: { in: ids } } })` over the page's non-null ids; `audit-log-view.tsx` renders `audit-logs.impersonated-by` when present.
- Removed: `src/features/users/services/commands/impersonation-commands.ts`, the `onStopLogged` prop and call in `impersonation-banner.tsx`, the import and prop in `src/app/[locale]/(app)/layout.tsx`, the `users.impersonation-log-failed` code in `contracts/error-codes.ts`, both i18n texts, `getImpersonatedByUserId` once T5 has replaced its last use (otherwise T5 removes it).

### Behaviors

1. Start through the T2 command: `org-a` target -> exactly one `users.impersonation-started` event with `organizationId: "org-a"`, `actorUserId: "u-super"`, `payload.targetUserId: "u-target"`, `payload.reason: "TICKET-42"`, `payload.expiresAt` equal to the session's `expiresAt` as ISO, `serviceMode: true` (superadmin, no membership in `org-a`).
2. Same with an admin who is a member of `org-a` -> `serviceMode: false`.
3. With `audit-logs` enabled -> one `AuditLog` row: `action: "impersonation.started"`, `organizationId: "org-a"`, `userId: "u-super"`, `entityType: "user"`, `entityId: "u-target"`, `newData: { targetUserId: "u-target", reason: "TICKET-42", expiresAt: "<ISO>" }`, `serviceMode: true`.
4. Stop (`/admin/stop-impersonating`) on a session created 120 seconds earlier -> one `users.impersonation-stopped` event with `payload.durationSeconds: 120`, `endedBy: "actor"`; one row `impersonation.stopped` with `newData: { targetUserId: "u-target", durationSeconds: 120 }`.
5. Stop with a normal session (not impersonating) -> better-auth's own 400 `You are not impersonating anyone`; no event.
6. Direct `/admin/impersonate-user` (refused by T2) -> no event, no row.
7. Failed start (target not found, or refused by role) -> no event, no row, no session.
8. A start emits exactly once (not on the first and again on a later request); a non-impersonation `session.create` emits nothing.
9. With `audit-logs` disabled -> the event fires (a test subscriber sees it), no row is written, nothing throws, the logger line `[AUTH] impersonation started` is written with `reason: "TICKET-42"`.
10. The audit sink failing (throws) -> the start still succeeds (existing `trackAudit` swallow); `emitEvent` itself throwing -> logged, session stays valid.
11. Session with no `activeOrganizationId` (cannot happen after T2, defensive) -> no event, a logged error.
12. Isolation (integration, two organizations): impersonating a member of `org-a` writes the row only in `org-a`; the `org-b` audit query returns 0 rows; the `org-a` query returns the row and `impersonatedBy` is null on it (the actor is `userId`).
13. An action done by the impersonated session (for example `users.invite` flagged later, or any `trackAudit(auditActor(context))`) shows `impersonatedBy: "u-super"` in the row and the view renders "as Target Name, by Super Name" / "jako Target Name, przez Super Name".
14. Audit view for a page with rows of org-a only resolves impersonator names from those rows' ids (the `findMany` receives only `["u-super"]`).
15. Banner no longer calls any server command before `authClient.admin.stopImpersonating()`; a failed stop shows `Could not stop impersonation` (existing key).
16. `impersonation-commands.ts` no longer exists and `users.impersonation-log-failed` is absent from `USERS_ERROR_CODES` and both `users` i18n files (`error-code-coverage.project.test.ts` stays green).

### Mutations to kill

- Swapping actor and target, or dropping `organizationId`, in either event -> behaviors 1, 3, 4, 12.
- Emitting on a failed start, emitting twice, dropping the stop hook -> behaviors 4, 7, 8.
- `durationSeconds` off by 1000x or by `ceil` -> behavior 4.
- Setting `serviceMode` to `true` for a member actor -> behavior 2.
- Subscriber writing `reason` into the stop row, or dropping it from the start row -> behaviors 3, 4.
- Event emission throwing out of the hook (removing the catch) -> behavior 10.

Gates: `npm run verify`; `npm run test:integration`; `gato-security-review`; `gato-code-review`.

## T4. Session duration and banner countdown

**Branch:** `feat/impersonation-duration` · Depends on: T3 · Status: done.

Versions: none (integration branch). Final bump: `core`, `packages/env`.

Seams:

- `packages/env/src/core-env-schema.ts`: `IMPERSONATION_SESSION_SECONDS: <integer 60..28800, default 1800>` (blank counts as unset; `"59"`, `"28801"`, `"abc"`, `"1800.5"` fail with the field name); added to `CORE_ENV_NAMES`. A small fragment in `packages/env/src/fragments.ts` if it is reusable.
- `.env.example`: `IMPERSONATION_SESSION_SECONDS=` next to `ADMIN_IMPERSONATION` (`src/__tests__/env-example.test.ts` keeps it honest).
- `src/shared/lib/auth/index.ts`: `admin({ ..., impersonationSessionDuration: env.IMPERSONATION_SESSION_SECONDS })`.
- `src/shared/lib/auth/helpers.ts`: `getCurrentUserWithImpersonation()` also returns `expiresAt: Date | null` and `impersonationReason: string | null`.
- `src/features/users/components/impersonation-banner.tsx` (props `userName`, `reason`, `expiresAt: string`, no `onStopLogged`) with a pure `remainingMinutes(expiresAt: Date, now: Date): number` in `src/features/users/contracts/impersonation-countdown.ts` (tested, in `contracts/` so Stryker covers it). Shows reason, countdown from a client timer, and `banner-ending-soon` under 5 minutes. `src/app/[locale]/(app)/layout.tsx` passes the new props.

### Behaviors

1. `IMPERSONATION_SESSION_SECONDS` unset or blank -> parsed `1800`; `"60"` -> `60`; `"28800"` -> `28800`; `"3600"` -> `3600`.
2. `"59"`, `"28801"`, `"0"`, `"-1"`, `"abc"`, `"1800.5"` -> validation error naming `IMPERSONATION_SESSION_SECONDS`.
3. Default config: a started impersonation session has `expiresAt` within 1 second of `createdAt + 1800 s`; with the env `"600"` -> `createdAt + 600 s`.
4. An impersonation session past `expiresAt` -> `getSession` returns `null` and `getOrgContext()` redirects to `/sign-in`; the actor's own session is not restored (the `admin_session` cookie is not read).
5. `remainingMinutes(expiresAt = 12:30:00, now = 12:00:00)` -> `30`; `now = 12:25:30` -> `5` (ceil); `now = 12:31:00` -> `0` (never negative).
6. Banner with 4 minutes left shows `This session ends soon` / `Sesja wkrótce wygaśnie`; with 30 minutes it does not; shows `Reason: TICKET-42` / `Powód: TICKET-42` and `30 min left` / `Pozostało 30 min`.
7. Banner is not rendered when `impersonatedBy` is null.
8. No extend control exists (the banner has exactly one button: stop).

### Mutations to kill

- Default `1800` -> `3600`, bounds inverted or off by one -> behaviors 1, 2, 3.
- Env value ignored in `admin({...})` -> behavior 3.
- `ceil` -> `floor`, or a negative result -> behavior 5.
- Threshold `5` -> `6` or `<` vs `<=` -> behavior 6.

Gates: `npm run verify`; `npm run test:integration`; `npm run verify --prefix packages/gato-cli` (env package consumed by the CLI); `gato-code-review`; `gato-security-review` only if the ship step's diff trigger asks (session lifetime config).

## T5. Blocked actions: paths, commands, architecture test

**Branch:** `feat/impersonation-block` · Depends on: T1 · Status: done · **Security review: required**.

Versions: none (integration branch). Final bump: `core`, `api-keys`.

Seams:

- `src/shared/lib/auth/impersonation-block.ts` (new): `IMPERSONATION_BLOCKED_PATHS: readonly string[]` (exact), `IMPERSONATION_BLOCKED_PREFIXES: readonly string[]` (`"/two-factor/"`, `"/passkey/"`, `"/admin/"`), `IMPERSONATION_ALLOWED_PATHS: readonly string[]` (`"/admin/stop-impersonating"`), `isImpersonationBlockedPath(path: string, body: unknown): boolean` (`/update-user` only when `body.data` has an `email` key), `assertNotImpersonating(path: string, body: unknown, session: { session: { impersonatedBy?: string | null } } | null): void` throwing `new APIError("FORBIDDEN", { code: "IMPERSONATION_BLOCKED", message: "Ta czynność jest niedostępna, gdy działasz jako inny użytkownik" })`. Exact paths: `/change-password`, `/set-password`, `/change-email`, `/delete-user`, `/delete-user/callback`, `/link-social`, `/unlink-account`, `/revoke-session`, `/revoke-sessions`, `/revoke-other-sessions`, `/list-sessions`, `/get-access-token`, `/refresh-token`, `/organization/delete`, `/organization/leave`, `/organization/update-member-role`, `/organization/invite-member`, `/organization/create-role`, `/organization/update-role`, `/organization/delete-role`.
- `src/shared/lib/auth/index.ts`: first statement of the global `before` hook: for a matching path, `assertNotImpersonating(ctx.path, ctx.body, await getAuthoritativeSessionFromCtx(ctx))`, placed before every early `return` (the guarded-admin and single-org branches return early).
- `src/shared/lib/commands/define-command.ts`: `CommandDefinition.blockedWhenImpersonating?: boolean`.
- `src/shared/lib/commands/run-command.ts`: in `execute`, right after the `session` step and before the `confirmation` step: `if (command.blockedWhenImpersonating === true && sessionCtx.impersonatedBy !== null) throw codedError("core.impersonation-blocked")`; the code is added to `CORE_ERROR_CODES` (`src/shared/lib/commands/core-error-codes.ts`) and to `core.errors` in `src/app/messages/{pl,en}.json`.
- Flags: `api-keys.create`, `api-keys.revoke`, `api-keys.delete` (`src/features/api-keys/services/commands/api-key-commands.ts`, there is no rotate command), `users.invite`, and every `users.*` admin command (`ban`, `unban`, `set-role`, `send-password-reset`, `revoke-sessions`, `remove`, `start-impersonation`). Not flagged: `organizations.update-timezone`, `uploads.delete`, `jobs.*` (business data).
- `src/features/users/services/commands/resolve-account-action.ts`: use `input.context.impersonatedBy !== null` instead of `getImpersonatedByUserId()` (finding 6); then delete `getImpersonatedByUserId` from `helpers.ts` if unused.
- `src/__tests__/architecture/impersonation-blocked-surface.test.ts` (new): snapshot-style, literal expected lists: the exact blocked paths, the prefixes, the flagged command keys; the test fails when a `defineCommand` key is added or removed without being classified (a literal `UNFLAGGED_COMMANDS` list with a one-line reason each, like `UNGUARDED_ALLOWED`), and when a better-auth endpoint of the installed version (read from `node_modules/better-auth/dist`) is neither blocked, allowed nor in a literal `REVIEWED_ALLOWED_PATHS` list.
- UI: `users-manager.tsx`, `src/features/api-keys/components/*`, the account page's change-password/delete controls disable with `users.blocked-hint` while impersonating (convenience only; no logic tests beyond a render test per component).
- `api-keys.json` `requiresCore` raised to the new core version at the final bump.

### Behaviors

1. Impersonated session (`impersonatedBy: "u-super"`), each exact path above, via the auth handler -> 403, `code: "IMPERSONATION_BLOCKED"`, message `Ta czynność jest niedostępna, gdy działasz jako inny użytkownik`. One parametrised case per path.
2. The same paths with a normal session -> not refused by this hook (reach the endpoint).
3. `/update-user` with `data: { name: "New" }` while impersonating -> allowed; with `data: { email: "x@example.com" }` -> 403.
4. `/two-factor/enable`, `/passkey/add` (paths of a hypothetical plugin) while impersonating -> 403; `/two-factorial` -> not blocked.
5. `/admin/list-users`, `/admin/set-role`, `/admin/impersonate-user` while impersonating -> 403 (the second start is refused before the T2 scope rule); `/admin/stop-impersonating` -> not blocked and the stop works.
6. `/get-session`, `/sign-out`, `/organization/set-active`, `/organization/list` while impersonating -> not blocked.
7. Stale cache: the cookie cache says not impersonating, the authoritative row says `impersonatedBy: "u-super"` -> 403 (the hook uses `getAuthoritativeSessionFromCtx`, asserted by the test calling it with `disableCookieCache`).
8. Blocked path with no session at all -> not this hook's concern (better-auth's own 401 follows); no throw from `assertNotImpersonating(path, body, null)`.
9. Flagged command with context `impersonatedBy: "u-super"` -> `{ success: false, code: "core.impersonation-blocked", error: "This action is not available while you act as another user. Return to your own account first." }` (and the `pl` text); the handler and Prisma are not called.
10. Flagged command, `impersonatedBy: null` -> runs normally. Unflagged command while impersonating (`organizations.update-timezone`) -> runs normally.
11. Order: a flagged command in service mode without confirmation while impersonating -> `core.impersonation-blocked` (the block comes before the confirmation check); a flagged command with invalid input while impersonating -> `core.impersonation-blocked` (before parse).
12. `api-keys.create` while impersonating -> blocked and no `ApiKey` row written (integration); isolation: the same call from a normal `org-a` session still writes only in `org-a`.
13. `users.invite` while impersonating -> `core.impersonation-blocked`, no `Invitation` row.
14. `resolveAccountAction` with `context.impersonatedBy: "u-super"` -> `{ ok: false, code: "users.impersonating" }` (existing text kept: "End impersonation to manage accounts").
15. Architecture test: adding a command key to a module without classifying it fails with the key named; the blocked surface equals the literal lists; every installed better-auth endpoint path is classified.

### Mutations to kill

- Removing any path from `IMPERSONATION_BLOCKED_PATHS`, or a prefix -> behavior 1, 4, 5, the architecture test.
- Exempting more than `/admin/stop-impersonating` or dropping the exemption (stop becomes blocked) -> behavior 5.
- Using the cached session -> behavior 7.
- Inverting the condition, or checking only `ctx.request` present -> behaviors 1, 2.
- `/update-user` check always true or always false -> behavior 3.
- In `runCommand`: moving the check after the confirmation, after the handler, or reading `impersonatedBy` from a second session read -> behavior 11, 9.
- Default of `blockedWhenImpersonating` becoming `true` -> behavior 10.
- Removing a flag from `api-keys.*` or `users.invite` -> behaviors 12, 13 and the architecture test.

Gates: `npm run verify`; `npm run test:integration`; `gato-security-review`; `gato-code-review`.

## T6. Notice email and `IMPERSONATION_NOTIFY`

**Branch:** `feat/impersonation-notice` · Depends on: T3 · Status: done.

Versions: none (integration branch). Final bump: `core`, `packages/env`.

Seams:

- `packages/env/src/core-env-schema.ts`: `IMPERSONATION_NOTIFY` defaulting to `true` (`""`/unset -> `true`, `"true"` -> `true`, `"false"` -> `false`, other -> error); a new fragment `flagDefaultOn()` in `fragments.ts` (`flag()` defaults to false). `CORE_ENV_NAMES`, `.env.example` (`IMPERSONATION_NOTIFY=true`).
- `src/app/emails/impersonation-notice-email.tsx` (new): `ImpersonationNoticeEmail({ locale, organizationName, startedAt, latestEndAt, actor: "service-team" | "administrator", contact?: string })`. No name, email, reason or IP prop exists, so none can leak.
- `src/shared/lib/mailer.ts`: `sendImpersonationNoticeEmail({ to, locale, organizationName, startedAt, latestEndAt, actor, contact })`; subject by locale and actor.
- `src/shared/lib/auth/impersonation-notice.ts` (new, Next-free): `buildImpersonationNotice({ actorRole: UserRole, session, organizationName, appLocale, contact }): { subject-inputs } | null` and `notifyImpersonated(input)` which imports the mailer dynamically, honours `env.IMPERSONATION_NOTIFY`, logs and swallows send failure.
- `src/shared/lib/auth/index.ts`: `session.create.after` calls `notifyImpersonated` after the event emit when `impersonatedBy` is set.
- `src/shared/config/project.ts` contact setting is used when present (read it first; if no contact setting exists the line is omitted).

Email texts (both locales; subject and body):

| | pl | en |
| --- | --- | --- |
| subject, service team | Ktoś z zespołu wsparcia otworzył Twoje konto | The support team signed in to your account |
| subject, administrator | Administrator Twojej organizacji otworzył Twoje konto | An administrator of your organization signed in to your account |
| body | {actorSentence} {startedAt} w organizacji {organizationName}. Sesja potrwa najdłużej do {latestEndAt}. Jeśli się tego nie spodziewałeś, skontaktuj się z {contact}. | {actorSentence} {startedAt} in {organizationName}. The session lasts until {latestEndAt} at the latest. If you did not expect this, contact {contact}. |
| actorSentence service team | Zespół wsparcia zalogował się na Twoje konto | The support team signed in to your account |
| actorSentence administrator | Administrator Twojej organizacji zalogował się na Twoje konto | An administrator of your organization signed in to your account |

### Behaviors

1. Superadmin impersonates `u-target` (`target@example.com`, org "Acme") -> one mail to `target@example.com`, subject `The support team signed in to your account` (default locale `en` in the test config) / `Ktoś z zespołu wsparcia otworzył Twoje konto` (`pl`), body contains `Acme` and the `expiresAt` time, and the literal `The session lasts until ... at the latest`.
2. Admin (flag on) impersonates a user -> subject `An administrator of your organization signed in to your account`.
3. The rendered HTML does not contain the actor's name, the actor's email, the reason `TICKET-42`, or an IP address (the test starts a session with actor name `Super Person`, email `super@example.com`, reason `TICKET-42`, IP `203.0.113.9`).
4. `IMPERSONATION_NOTIFY=false` -> no mail; the audit row and the event still happen.
5. Mail provider fails (mailer returns `{ error }`) or throws -> the start still succeeds, a logger error is written.
6. No mail provider (`console`) -> a logger info line, no throw (existing mailer behaviour).
7. Failed or refused start -> no mail. A session created normally -> no mail. Stopping -> no mail.
8. Two requests on the same impersonation session send no further mail (one mail per created session id).
9. Target email is empty -> no mail, a logged warning, start succeeds.
10. Worker graph: `src/shared/lib/auth/impersonation-notice.ts` does not statically import the mailer (`findWorkerGraphViolations` stays empty).
11. Env: `IMPERSONATION_NOTIFY` unset or blank -> `true`; `"false"` -> `false`; `"nope"` -> validation error naming the variable.

### Mutations to kill

- Including `reason`, actor name or IP in the template props or text -> behavior 3.
- Sending on every request or on stop -> behaviors 7, 8.
- Ignoring `IMPERSONATION_NOTIFY`, or defaulting it to `false` -> behaviors 4, 11.
- Sending when the start failed (emit order) -> behavior 7.
- Swapping the actor sentence for admin and superadmin -> behaviors 1, 2.
- Letting a mail failure propagate -> behavior 5.

Gates: `npm run verify`; `npm run test:integration`; `npm run verify --prefix packages/gato-cli`; `gato-code-review`.

## T7. Docs, ADR, upgrade notes, e2e, versions

**Branch:** `docs/impersonation-v2` (final pull request is `feat/impersonation-v2` into `main`) · Depends on: T3, T4, T5, T6 · Status: part 1 done (ADR-92, versions, upgrade notes in the ADR); e2e and blocked-button UI hints deferred.

Versions (the one bump, in the final pull request): `gato/modules/core.json` minor (0.63.3 -> 0.65.0 (0.64.0 went to the mail API): new env variables, behavior changes, new columns, `defineCommand` option); `gato/modules/audit-logs.json` minor (0.7.0 -> 0.8.0: new column, actions, view) and add `"requiresCore": ">=0.65.0"`; `gato/modules/api-keys.json` patch (0.8.0 -> 0.8.1) with `requiresCore` raised to `>=0.65.0`; `packages/env/package.json` minor (0.3.0 -> 0.4.0); `jobs` unchanged (finding 10); GatoJS package version by release automation. Check `npm run gato -- doctor --files` and `npm run verify --prefix packages/gato-cli`.

Seams:

- `docs/adrs/<next free>-impersonation-needs-a-reason-is-audited-on-the-server-and-blocks-credential-and-access-changes.md` from `docs/adrs/TEMPLATE.md` (91 is the latest on `main`; 83, 84 are claimed by other lanes, take the next free number at merge); amends ADR-20's Consequences; ADR-20's table is unchanged. Update `docs/adrs/README.md`.
- Docs pages in the docs site content for: the `users` module page (reason, countdown, blocked actions, command), the `audit-logs` actions table (`impersonation.started`, `impersonation.stopped`, the `impersonatedBy` column), the env reference (`IMPERSONATION_SESSION_SECONDS`, `IMPERSONATION_NOTIFY`), the upgrade guide (list in the spec's "Migration notes": direct endpoint refused, default 1800 s, reason required, notice mail, blocked endpoints and commands, `blockedWhenImpersonating` for project commands, run `npx prisma migrate dev --name impersonation-v2`, removed `logImpersonation*Command` exports). Per the maintainers' flow these go to the `gatojs-docs` repository as a PR after merge; the in-repo part is the ADR and `docs/` pages the repo owns.
- `e2e/impersonation.spec.ts` (new, pattern of `e2e/user-suspension.spec.ts`, `getLastMail`, `signInThroughApi`): projects `core-auth` (superadmin starts on a user).
- Spec status line updated to `implemented` with the version numbers.
- Optional D7 (separate small task after the dev console Context tab is on `main`): Context tab row "impersonated by <id>, <n> min left", ids only.

### Behaviors (e2e, real browser and Postgres, mailpit)

1. Superadmin on `/users`, row of `ann@example.com`, "Sign in as" -> dialog; submit disabled with an empty reason; entering `TICKET-42` and confirming (service-mode dialog if shown) -> redirected into the app as Ann; the banner shows `Reason: TICKET-42` and a countdown at or below `30 min left`.
2. Mailpit: `getLastMail("ann@example.com")` subject `Ktoś z zespołu wsparcia otworzył Twoje konto` (default locale `pl` in `core-auth`), body without `TICKET-42` and without the superadmin's email.
3. Banner session, `/account` change-password control disabled with the hint; a direct `fetch("/api/auth/change-password")` from the page returns 403 with `IMPERSONATION_BLOCKED`.
4. Stop in the banner -> back as the superadmin (own session, own active organization); `/audit-log` (when installed) shows `Impersonation started` with the reason and `Impersonation ended` with a duration, and a row written while impersonating shows `as Ann ..., by ...`.
5. A direct `fetch("/api/auth/admin/impersonate-user", { method: "POST", body: { userId } })` as the superadmin -> 403 `Ta akcja jest dostępna tylko w panelu użytkowników`.
6. Expiry: a session whose `expiresAt` is set in the past in the database -> next navigation lands on `/sign-in`.
7. `multi-org` project: the organization switcher while impersonating lists only Ann's memberships.

### Mutations to kill

Not applicable (docs, e2e). The gate steps are `npm run verify`, `npm run test:e2e`, `npm run test:integration`, `npm run verify --prefix packages/gato-cli`, `npm run gato -- doctor --files`, and the `gato-code-review` skill on the final pull request, plus `gato-security-review` over the whole `feat/impersonation-v2` diff.

## Env variables and migration (summary)

| Item | Where | Task |
| --- | --- | --- |
| `Session.impersonationReason` (nullable) | `prisma/schema/auth.prisma` | T2 |
| `AuditLog.impersonatedBy` (nullable, indexed with `organizationId`) | `prisma/schema/audit-logs.prisma` | T1 |
| Project migration `impersonation-v2` (not committed in the kit) | upgrade note | T7 |
| `IMPERSONATION_SESSION_SECONDS` (60 to 28800, default 1800) | `packages/env`, `.env.example` | T4 |
| `IMPERSONATION_NOTIFY` (default false, owner decision 2026-12-13) | `packages/env`, `.env.example` | T6 |

## Open risks

- **R1. Hook-time failure policy.** If emitting the start event throws, the plan logs and lets the session stand (like `eventsPlugin`). An auditor might prefer fail-closed (revoke the session and refuse the start). Not in the spec; the plan keeps fail-open because the `trackAudit` sinks already swallow errors, and the logger line is always written. Revisit if auditors ask.
- **R2. Fragile `additionalFields` path.** If better-auth's Prisma adapter does not persist `impersonationReason` from `session.create.before` data (finding 2), T2 falls back to an update in `session.create.after`; behavior 1 of T2 covers either.
- **R3. Queued subscribers and jobs lose attribution.** `JobOrigin` has no `impersonatedBy`; a `jobs`-queued subscriber triggered by an action taken while impersonating runs as `SYSTEM` without it. Accepted here; extending `JobOrigin` and the envelope schema is a follow-up.
- **R4. Prefix block on `/admin/`** also blocks better-auth admin reads used by the users page while impersonating an admin (the page itself refuses already: `users.impersonating`). Intended.
- **R5. Added blocked paths (`/organization/invite-member`, role endpoints, OAuth token endpoints)** go beyond the spec's table; they follow its goal 4 (no lasting access, no lockout). Easy to trim in `IMPERSONATION_BLOCKED_PATHS` if the owner disagrees; the architecture test lists them.
- **R6. Mutation gate.** New files in `src/shared/lib/auth/` are `critical` automatically; expect equivalent mutants in the scope and plugin files that need human `allowed` entries (an agent only proposes them, a human approves).
- **R7. Messages reword** (finding 5) changes the visible suspension dialog text; its tests are updated in T2.
- **R8. Banner timer** uses the client clock for the countdown; the authoritative end is the server session (`expiresAt`). A skewed clock shows a wrong countdown, never a longer session.
- **R9. Worker graph.** The notice must stay out of subscribers (finding 3); T6 behavior 10 guards it.
