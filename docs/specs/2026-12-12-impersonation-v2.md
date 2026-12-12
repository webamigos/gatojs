# Impersonation v2: spec

Date: 2026-12-12, against `main` at `92773173` · Status: draft (decisions below are recommendations; the owner has not confirmed them)

Drafted by an agent. Predecessors: [ADR-19](../adrs/19-superadmin-is-a-service-role-and-its-accounts-are-untouchable-for-admin.md) (superadmin), [ADR-20](../adrs/20-impersonation-depends-on-the-role-and-admin-impersonation.md) (who may impersonate whom), [ADR-82](../adrs/82-account-suspension-uses-the-native-better-auth-ban-and-admin-account-actions-are-audited-commands.md) (audited admin commands, closed direct endpoints, translated messages).

## Goals

1. Every impersonation start and stop is a server-side fact with actor, target, organization, reason and duration. It shows up in the audit log when `audit-logs` is enabled, and in the logger and the event bus when it is not.
2. A start needs a reason (for example a ticket reference), validated and kept with the session and in the audit row.
3. An impersonation session is short, with a configurable length, and its expiry is a defined behaviour.
4. While impersonating, the actor cannot do the things that would lock the real user out or hand the actor lasting access: credentials, email, sessions, account deletion, API keys, roles. The block is server-side, not only hidden buttons, with `pl` and `en` messages.
5. The impersonated user is told it happened.
6. The interaction with service mode, organizations and the two banners is defined, and every row written during impersonation names the real actor.

## Non-goals

- Changing who may impersonate whom (ADR-20 table stays; `ADMIN_IMPERSONATION` stays).
- Read-only impersonation ("view as", all writes refused). Mentioned as a later option in D4, not built here.
- A per-user or per-organization opt-out of being impersonated.
- Impersonation of a superadmin (still never).
- A new audit-log UI. The existing audit view shows the new actions through the usual action labels.
- Changing the better-auth admin plugin. Everything is done with options, `before`/`after` hooks and our own commands.

## Current state

| Claim | Status | Evidence or correction |
| --- | --- | --- |
| `canImpersonate` allows superadmin to impersonate `user` and `admin`, `admin` (flag on) only `user`, nobody a superadmin | verified | `src/shared/lib/auth/impersonation-policy.ts` |
| The same rule runs in the `before` hook for `/admin/impersonate-user` and in the `admin` plugin permission (`impersonate` only when the flag is on) | verified | `src/shared/lib/auth/admin-access.ts` (`IMPERSONATE_PATH`, `createAdminRoles`), `src/shared/lib/auth/index.ts` |
| The `admin()` plugin is configured without `impersonationSessionDuration`, so better-auth uses its default of 3600 seconds | verified | `src/shared/lib/auth/index.ts` (no option); better-auth `dist/plugins/admin/routes.mjs` (`getDate(3600, "sec")`), `types.d.mts` line 50 (`impersonationSessionDuration?: number`) |
| An impersonation session is a normal `Session` row for the target user with `impersonatedBy` set to the actor's id; the actor's own session token is parked in the signed `admin_session` cookie and restored by `stopImpersonating` | verified | better-auth `routes.mjs` (`impersonateUser`, `stopImpersonating`); `prisma/schema/auth.prisma` line 38 (`impersonatedBy`) |
| Start and stop are logged only by the browser calling `logImpersonationStartCommand` / `logImpersonationStopCommand`, which write one `logger.info` line (`impersonatorUserId`, `targetUserId`). No audit row, no event, no reason, no organization, no duration | verified | `src/features/users/services/commands/impersonation-commands.ts`, `src/features/users/components/users-manager.tsx` (`handleImpersonate`), `impersonation-banner.tsx` (`handleStop`) |
| The browser-driven log can be skipped: a direct call to `/admin/impersonate-user` or `/admin/stop-impersonating` (or a closed tab, or expiry) leaves no record. Those two endpoints are not in `CLOSED_ADMIN_PATHS` | verified | `src/shared/lib/auth/admin-access.ts` (`CLOSED_ADMIN_PATHS` lists six other paths) |
| No reason is captured anywhere; the impersonate call takes only `userId` | verified | `users-manager.tsx` calls `authClient.admin.impersonateUser({ userId })`; better-auth `impersonateUserBodySchema` is `{ userId }` |
| The new session is created through `databaseHooks.session.create.before`, so its `activeOrganizationId` is the target's oldest membership (`getDefaultActiveOrganizationId`), not the actor's | verified | `src/shared/lib/auth/index.ts` (`session.create.before`), `src/features/organizations/services/queries/default-organization-query.ts` |
| `trackServiceModeEntry` (`session.create.after`) files `organization.entered` only for a superadmin session without membership, so an impersonation session (user role target, with membership) files nothing | verified | `src/features/organizations/services/service-mode-entry.ts` |
| `getOrgContext()` returns the target as `userId`/`orgRole`/`userRole`, `serviceMode: false` (the target is a member); it exposes no `impersonatedBy` | verified | `src/shared/lib/auth/org-context.ts` |
| Audit rows, events and `trackAudit` use `context.userId` as the actor, so an action done while impersonating is attributed to the target, with no trace of the real actor | verified | `src/shared/lib/audit.ts` (`auditActor`), `src/shared/lib/events/define-events.ts` (`actorUserId: context.userId`), `prisma/schema/audit-logs.prisma` (no impersonation column) |
| Admin account commands (`users.ban`, `unban`, `send-password-reset`, `revoke-sessions`, `set-role`, `remove`) already refuse during impersonation with `users.impersonating` | verified | `src/features/users/services/commands/resolve-account-action.ts`, `src/features/users/contracts/error-codes.ts` |
| Nothing else blocks anything during impersonation: better-auth self-service endpoints (`/change-password`, `/change-email`, `/delete-user`, `/revoke-session`, `/revoke-other-sessions`, `/update-user`), organization endpoints and the `api-keys` and `account` commands all run as the target | assumed | `src/shared/lib/auth/index.ts` has no impersonation-aware hook; the endpoint list must be re-read from better-auth core routes during the plan |
| The product has no two-factor or passkey plugin, so there is nothing to block there today; `authPlugins` (project plugins) could add some | verified | `src/shared/lib/auth/index.ts` plugins: `admin`, `organization`, `orgRoleGuardPlugin`, `eventsPlugin`, `...authPlugins`; no `twoFactor`/`passkey` |
| `ImpersonationBanner` and `ServiceModeBanner` both render in the app layout, independently; the impersonation bar shows the target's name and a stop button | verified | `src/app/[locale]/(app)/layout.tsx`, `impersonation-banner.tsx` |
| When the session expires the user is signed out; the `admin_session` cookie is not used to restore the actor | assumed | better-auth `stopImpersonating` is the only reader of `admin_session`; confirm by an integration test in the plan |
| `trackAudit` writes through sinks; `audit-logs` registers its sink only when enabled, and subscribes to bus events (suspension, invitations) to write rows; `AuditLog.organizationId` is required | verified | `src/shared/lib/audit.ts`, `src/features/audit-logs/subscribers.ts`, `services/organization-audit-subscribers.ts`, `prisma/schema/audit-logs.prisma` |
| `emitEvent` payloads carry an `organizationId` (not nullable) and the actor | verified | `src/shared/lib/events/define-events.ts` lines 14-23 |
| Core `mailer.ts` has typed send helpers (`sendPasswordResetEmail`, ...) and a console fallback when no provider is set | verified | `src/shared/lib/mailer.ts` |
| The dev console Context tab spec already lists "impersonation in progress" | verified | `docs/specs/2026-11-29-dev-console.md` section 7.5 |

## Decisions

Rule for every decision: user-visible messages are i18n keys with `pl` and `en` text, not literals (see D8).

### D1. Audit of start and stop

Alternatives: (a) start and stop become server-side events on the bus (`users.impersonation-started`, `users.impersonation-stopped`) emitted from better-auth hooks, with an `audit-logs` subscriber writing `impersonation.started` / `impersonation.stopped` rows, and a `logger.info` line always; (b) keep the browser-called log commands and add `trackAudit` to them; (c) write the audit row straight from a better-auth hook through `trackAudit`.
Recommendation: (a). Server-side hooks cannot be skipped by a direct API call or a closed tab, unlike (b). It matches ADR-82 (events plus an optional `audit-logs` subscriber, so `users` does not import `audit-logs`), unlike (c).

Shape:

- Start: an `after` hook on `/admin/impersonate-user`, or `session.create.after` when `impersonatedBy` is set (preferred: it is the one place every impersonation session passes through). Payload: `actorUserId` (the impersonator), `targetUserId`, `organizationId` (the session's active organization), `reason`, `sessionId`, `expiresAt`. No email, name or IP.
- Stop: a `before` hook on `/admin/stop-impersonating` (the session still carries `impersonatedBy` there, the reason the banner logs first today). Payload adds `durationSeconds` (now minus session `createdAt`) and `endedBy: "actor"`.
- Expiry: no event at the moment of expiry. The start row carries `expiresAt`, so the record is complete. A later sweep that emits `impersonation.expired` is optional, on the `jobs` module (open question Q4).
- The audit row is filed in the target's active organization (the organization whose data the actor sees), `actorUserId` is the impersonator, `serviceMode` is true when the actor is a superadmin without membership in that organization (so the existing "service mode" mark shows in the log), `newData` holds `{ targetUserId, reason, expiresAt }` and, on stop, `{ durationSeconds }`. Action labels `impersonation.started` / `impersonation.stopped` get `pl` and `en` entries in `audit-logs`.
- When `audit-logs` is disabled the events still fire (other subscribers, project code), and the `logger.info` line (ids, reason, duration) is the only record, as with suspension (ADR-82 Q16). The `users` module does not depend on `audit-logs`.
- A target with no organization has no audit-able organization (`AuditLog.organizationId` is required; events need an organization too). See Q1.
- The browser-called `logImpersonationStartCommand` and `logImpersonationStopCommand` are removed once the hooks ship. The banner's "log first, then stop" dance goes away.
- Direct use of `/admin/impersonate-user` is closed (added to `CLOSED_ADMIN_PATHS`) so the only way to start is the command of D2; `/admin/stop-impersonating` stays open (stopping must always work), with the hook above.

Decided by: recommendation (owner to confirm)

### D2. A required reason

Alternatives: (a) a `users.start-impersonation` command (`runCommand`, `access: "global-admin"`, with service-mode confirmation as for the other admin account commands) takes `{ userId, reason }`, validates, then calls `auth.api.impersonateUser` with the request headers and forwards the cookies (the `forward-auth-cookies.ts` pattern the account module already uses); (b) keep the client call to better-auth and send the reason in a second call; (c) pass the reason as an extra field of the better-auth body and read it in the hook.
Recommendation: (a). (b) is skippable and leaves a window with no reason; (c) relies on better-auth passing unknown body fields to hooks, which its zod schema does not promise, and the reason would never be validated by our rules. (a) also closes the direct endpoint (D1) without losing the feature.

Rules:

- `reason`: trimmed, 1 to 500 characters, required (same limits as the suspension reason, ADR-82 Q1; codes `users.reason-required` and `users.reason-too-long` already exist and are reused). A free text, not a parsed ticket format. The reason may be a reference such as a ticket number.
- Where stored: a new nullable column `Session.impersonationReason` (migration, nullable, no backfill) so the start hook can read it and the stop hook and banner can show it, plus the durable copy in the audit row (D1) and the event payload. The session row is deleted at expiry and sign-out, so the audit row is the lasting record; with `audit-logs` off the logger line is.
- The dialog on the users page asks for the reason before the call (reusing the dialog and the service-mode dialog pattern of suspension). Refused during an active impersonation (no chained impersonation), reusing `users.impersonating`.
- The reason is shown in the banner to the actor (for the actor's own orientation), never to the impersonated user (D5).

Decided by: recommendation (owner to confirm)

### D3. Session duration and expiry

Alternatives: (a) set `impersonationSessionDuration` explicitly to 1800 seconds (30 minutes) by default, overridable with an optional env `IMPERSONATION_SESSION_SECONDS` (integer, 60 to 28800, parsed in `packages/env` with the other auth flags, a bad value fails validation at startup); (b) keep better-auth's implicit 3600; (c) a fixed constant with no env.
Recommendation: (a). Thirty minutes covers a support task, is half of today's implicit hour, and the env gives a project the choice either way. Making the value explicit also removes the dependence on a better-auth default that is invisible in our code.

Behaviour at expiry:

- The session lapses like any other: the next request has no session and goes to sign-in. The actor's own session is not restored automatically (it was parked in a cookie only `stopImpersonating` reads); the actor signs in again. This is the safe behaviour and needs no new code; the cost is the actor losing their place.
- No renewal: there is no "extend" button. Another start (with a new reason) is the only way, so every extension is audited and has a reason.
- The banner shows the remaining time (a countdown computed from `expiresAt`, in the viewer's locale) and a clear message when under 5 minutes. `expiresAt` comes from the session; no polling is needed beyond a client timer.
- better-auth already keeps impersonation sessions out of its cleanup window until they expire (`internal-adapter` uses `impersonationSessionDuration` in its revoke-before-TTL maths), so no custom cleanup is needed.

Decided by: recommendation (owner to confirm)

### D4. Actions blocked while impersonating

Alternatives: (a) a deny list, enforced server-side in two places: better-auth paths in the `before` hook, and commands through a flag in `defineCommand` checked by `runCommand`; (b) an allow list (everything refused except a short list), i.e. read-only plus a few writes; (c) rely on the UI hiding buttons.
Recommendation: (a). Support needs to reproduce what the user sees and sometimes fix their data, so (b) breaks the main use; (c) is not protection (AGENTS.md: every action is a POST endpoint). Read-only mode stays a possible later switch built on the same two checks.

What is blocked (initial list, re-read from the better-auth routes and the commands during the plan, since the better-auth row in Current state is `assumed`):

| Area | Blocked while `impersonatedBy` is set |
| --- | --- |
| Credentials | `/change-password`, `/set-password`, `/change-email`, `/update-user` when `data` carries `email`, `/delete-user`, `/link-social`, `/unlink-account` |
| Sessions | `/revoke-session`, `/revoke-sessions`, `/revoke-other-sessions`, `/list-sessions` (tokens) |
| Second factor, passkeys | any `/two-factor/*` and `/passkey/*` path a project plugin adds (matched by prefix, so a plugin added in `authPlugins` is covered; nothing to do today, no such plugin) |
| Account deletion and ownership | `/organization/delete`, `/organization/leave`, member removal or role change that touches the actor's access are NOT blocked; deleting the whole organization, leaving it and transferring the last owner are |
| API keys | `api-keys` create, rotate, revoke commands (a key made while impersonating would outlive the session and be attributed to the target) |
| Roles and admin | every `users.*` admin command (already refused, `users.impersonating`), `/admin/*` paths, `/organization/update-member-role` |
| Impersonation itself | a second impersonation start |

Not blocked: viewing, editing business data, changing the user's name (`/update-user` without email), switching the active organization among the target's own memberships (D6).

Enforcement:

- better-auth paths: the existing `before` hook in `src/shared/lib/auth/index.ts` calls a new `assertNotImpersonating(path, session)` for a list `IMPERSONATION_BLOCKED_PATHS` (exact paths and prefixes) in `src/shared/lib/auth/impersonation-block.ts`. It reads the authoritative session (like `getAuthoritativeSessionFromCtx`, not the cookie cache, so a stale cache cannot let it through). It throws a 403 `APIError` with the code string `IMPERSONATION_BLOCKED`.
- Commands: `defineCommand` gets an optional `blockedWhenImpersonating: boolean` (default false so no existing command changes behaviour by surprise), and `runCommand` refuses before the handler with the error code `core.impersonation-blocked`, in the fixed order of ADR-62 right after the guards and before the service-mode confirmation. `OrgContext` gains `impersonatedBy: string | null` (D6) so the check needs no second session read. A test lists every command flagged and every blocked path so a new endpoint cannot silently go unreviewed (an architecture test, like `ADMIN_TARGET_PATHS` has).
- Error codes and messages: the new `core.impersonation-blocked` has `pl` and `en` text in the core messages ("This action is not available while you act as another user. Return to your own account first." and the Polish equivalent). The existing `users.impersonating` keeps its text. Texts of better-auth API errors stay literals per ADR-82 Q14, with the stable code string so a client can map it.
- The UI hides or disables the matching buttons while impersonating with a short explanation (`pl` and `en`), as a convenience only.

Decided by: recommendation (owner to confirm)

### D5. Notification to the impersonated user

Alternatives: (a) one email to the user at the start of the session, stating when, until when at most, and that it was the service team or an administrator of their organization, with no reason text and no actor name; (b) one summary email after the session ends (stop or expiry); (c) in-app notice on the user's next sign-in; (d) nothing, the audit log is enough.
Recommendation: (a). It is the only option that works for expiry without a scheduled job, it warns about misuse while it can still be stopped, and it needs only the mailer. (b) needs a delayed job for the expiry case and arrives after any harm; (c) needs a new table and UI and can be a follow-up (Q5); (d) fails the goal.

Rules and privacy:

- Sent by a `users` subscriber of `users.impersonation-started`, using the core mailer with a new `sendImpersonationNoticeEmail` and a template in `src/app/emails/` (`pl` and `en`, in the user's locale when known, else the app default). With no mail provider configured the mailer already logs instead of failing; a failed send is logged and never blocks the impersonation (the subscriber must not use Next or React, since subscribers also run in the worker, AGENTS.md).
- Content: time, the latest end time (`expiresAt`), the organization name, and the actor described by role only: "the service team" for a superadmin, "an administrator of your organization" for an admin. No actor name or email (the service team's people are not the user's business, and an admin's identity is in the organization's audit log for the owners), no reason (it can name a ticket or an internal remark), no IP. A line saying who to contact if unexpected, using the existing app contact setting when there is one.
- No opt-out for the impersonated user, and none per organization: the notice is a safeguard for them. A project can turn it off for the whole deployment with an optional env `IMPERSONATION_NOTIFY=false` (default true), for example for internal test accounts; the audit row is written either way.
- The notice is not sent when the target has no email address on file (not possible in the product today, since email is required) and it is deduplicated per session (one email per session id).
- Impersonating your own account is refused already, so the actor never notifies themselves.

Decided by: recommendation (owner to confirm)

### D6. Service mode, organizations and banners

Alternatives for what an impersonation session is: (a) a plain session of the target (as better-auth builds it), with the real actor carried alongside in `OrgContext.impersonatedBy`; (b) a session that keeps the actor's superadmin powers in the target's organization; (c) treat impersonation like service mode, a confirmation dialog on every write.
Recommendation: (a) with attribution. It is the least surprising: the actor sees what the user sees, nothing more (a superadmin impersonating a member does not get superadmin powers), and the audit trail names the real actor.

Rules:

- Organization: the session lands in the target's oldest membership (`getDefaultActiveOrganizationId`), as today. The actor cannot pick another organization at start. During impersonation the organization switcher offers only the target's own memberships (set-active already checks membership of the session user, which is the target). With `MULTI_ORG=false` there is one organization anyway.
- Service mode is not active: the target is a member, so `serviceMode: false` and `ServiceModeBanner` does not render. A superadmin who is also in service mode in some organization loses that state while impersonating, because the impersonation session is a different session; stopping restores the actor's own session and its active organization.
- Service-mode confirmation: no extra dialog while impersonating (c is rejected: the impersonation bar and the audit already make it explicit, and a dialog on every write makes the support task unworkable). Superadmin writes done as the target are still attributed (below).
- Attribution: `OrgContext` gets `impersonatedBy: string | null` (from the authoritative session). `auditActor` and event emission add it: `AuditLog` gets a nullable `impersonatedBy` column (migration, indexed with `organizationId`), the audit view shows "as <target>, by <actor>", and `DomainEvent` carries an optional `impersonatedBy`. `actorUserId` stays the acting session's user (the target) so existing queries keep their meaning, and `impersonatedBy` names the real person.
- Banner precedence: the two banners are exclusive in practice (service mode needs a superadmin session user, impersonation targets never are superadmins), so no layering rules are needed. If both flags were ever true, the impersonation bar wins and is the only one shown (it is the one with an action the user must take). The bar shows target name, remaining time (D3) and the reason (D2), and the stop button.
- Target without an organization: `getOrgContext()` throws `NoOrganizationError` for such a session; Q1 decides whether to refuse the start.

Decided by: recommendation (owner to confirm)

### D7. Dev console Context tab (optional)

Alternatives: (a) show "impersonated by <id>" and the time left in the Context tab, read from the same `OrgContext.impersonatedBy` and session `expiresAt`; (b) nothing, the existing "impersonation in progress" boolean of the dev console spec stays.
Recommendation: (a), as a small optional follow-up task only after the devtools module lands, since it only widens one row. Ids, never names or emails (the console shows ids elsewhere).

Decided by: recommendation (owner to confirm)

### D8. i18n

Every user-facing string is a key with `pl` and `en` text from the start: the reason dialog, field label, validation errors (reused `users.reason-*` plus new keys), the banner (remaining time, reason, blocked-action hints), the email (subject, body), the audit action labels (`audit-logs` i18n), `core.impersonation-blocked` and the new `users.*` error codes (`users.impersonation-start-failed`, `users.impersonation-no-organization` if Q1 is accepted). Command errors are codes translated through `translateResult`, never literals (ADR-82 D10, ADR-88 codes). API-only better-auth texts keep Polish literals plus a stable code (ADR-82 Q14).

Decided by: recommendation (owner to confirm)

## Tests and mutations to kill

Tests are written before the code by `test-writer` (the `gato-task` flow); expected values are literals. Boundaries get negative tests.

| Area | Behaviours (examples) | Mutations to kill |
| --- | --- | --- |
| D1 audit | start through the command writes one `impersonation.started` row with actor, target, organization, reason and `expiresAt`; stop writes `impersonation.stopped` with `durationSeconds` 120 for a session created 120 seconds earlier; a direct `/admin/impersonate-user` call is refused; with `audit-logs` off the event fires and nothing throws; isolation: two organizations, a row is filed only in the target's organization | removing the `organizationId` of the row; swapping actor and target; emitting on a failed impersonation; emitting twice; dropping the stop hook; leaving `/admin/impersonate-user` open |
| D2 reason | empty, 501 characters, whitespace only are refused; 500 passes; trimmed value is stored; no reason, no session created; a non-admin gets a denied code; chained start is refused | removing `trim`; `<` vs `<=` at 500; skipping validation before `auth.api.impersonateUser`; granting the command to `member` or to an admin without the flag (ADR-20 rule must still hold) |
| D3 duration | the session `expiresAt` equals now plus 1800 seconds by default and now plus the env value when set; env 59 and 28801 fail validation; an expired impersonation session gets no authoritative session | wrong default (1800 vs 3600); inverted bounds; the env value ignored |
| D4 blocks | each listed path returns 403 `IMPERSONATION_BLOCKED` with an impersonated session and passes for a normal session; the same path with a stale cookie-cached session is still refused; a flagged command returns `core.impersonation-blocked`; unflagged commands still work; architecture test lists every flagged command and path | removing a path from the list; checking the cached instead of the authoritative session; inverting the condition; checking after the handler runs |
| D5 notice | one email per session with the end time and the role-only description; no actor name, reason or IP in the body; `IMPERSONATION_NOTIFY=false` sends none and still audits; a mail failure does not fail the start | including the reason or actor name; sending on every request; sending when the start failed |
| D6 org and attribution | the session lands in the target's oldest membership; the switcher lists only the target's memberships; `OrgContext.impersonatedBy` is the actor id; an audit row written during impersonation carries `impersonatedBy`; `serviceMode` is false; both banners never render together | dropping `impersonatedBy` from `auditActor`; reading it from the cached session; letting the actor's superadmin role leak into `userRole` |

Security logic (auth, roles, guards) can't have surviving mutants without a justified entry; the `src/shared/lib/auth/` files here fall under the existing mutation gate. Integration tests (real Postgres) cover the hooks and the two-organization isolation. An e2e covers the visible flow: reason dialog, banner with countdown, blocked change-password, stop, and the notice mail in mailpit.

## Migration notes

- Two nullable columns, no backfill: `Session.impersonationReason` and `AuditLog.impersonatedBy` (the latter indexed). One migration `impersonation-v2`. Old audit rows have `null`.
- Behaviour changes for existing projects (upgrade notes, minor-version entry): direct calls to `/admin/impersonate-user` are refused (use `users.start-impersonation`); the default impersonation session length drops from 3600 to 1800 seconds (set `IMPERSONATION_SESSION_SECONDS=3600` to keep it); a reason is required; the impersonated user gets an email (set `IMPERSONATION_NOTIFY=false` to turn it off); the listed self-service endpoints and flagged commands are refused during impersonation.
- Projects with their own `defineCommand` commands that must not run while impersonating set `blockedWhenImpersonating: true`; the default is unchanged for them. Projects that add `twoFactor` or `passkey` plugins are covered by the prefix rule.
- `.env.example` and the env docs list the two new optional variables; `packages/env` parses them; both are optional, so no existing `.env` breaks.
- The removed `logImpersonationStartCommand` / `logImpersonationStopCommand` exports: a project importing them (unlikely, they were internal to `users`) must switch to the events.
- ADR: a new ADR "Impersonation v2" (reason, server-side audit, blocked actions, attribution) amending ADR-20's Consequences; ADR-20's table is unchanged.
- Docs: `users` module page, the `audit-logs` actions table, the env reference, the upgrade guide.

## Task breakdown (suggestion, in order)

1. Core: `OrgContext.impersonatedBy`, `AuditLog.impersonatedBy` migration, `auditActor` and event attribution (D6). Strict mode, isolation tests.
2. `Session.impersonationReason`, the `users.start-impersonation` command with the reason dialog, closing `/admin/impersonate-user` (D2, part of D1).
3. Server-side start and stop events from the hooks, the `audit-logs` subscriber and labels, removal of the browser log commands (D1).
4. Duration: explicit `impersonationSessionDuration`, `IMPERSONATION_SESSION_SECONDS`, banner countdown (D3).
5. Blocking: `IMPERSONATION_BLOCKED_PATHS`, `blockedWhenImpersonating` in `defineCommand`/`runCommand`, `api-keys` flags, the architecture test (D4). Security review (`gato-security-review`) since it touches auth.
6. The notice email, template and `IMPERSONATION_NOTIFY` (D5).
7. Docs, ADR, upgrade notes, e2e; optional D7 after the dev console lands.

Tasks 1 and 2 can start in parallel; 3 needs 1 and 2; 4 and 6 need 3; 5 needs 1.

## Open questions

An answered question is moved to Decisions.

1. [open] A target with no organization membership: refuse the start or allow it? Audit rows and events need an organization, and `getOrgContext()` throws for such a session. Recommendation: refuse with `users.impersonation-no-organization` (nothing useful to support, and no audit-able home); revisit if accounts without organizations appear.
2. [open] Should the actor see the reason in the banner? Recommendation: yes, for the actor only (it helps them keep the context); never for the target.
3. [open] Should an admin (with `ADMIN_IMPERSONATION=true`) be subject to the same reason, duration and notification rules as a superadmin? Recommendation: yes, the same rules for both; only the wording of the notice differs (D5).
4. [open] Emit an `impersonation.expired` event through a `jobs` schedule when a session lapses without a stop? Recommendation: no for now; the start row has `expiresAt`. Revisit if auditors ask for an explicit closing row.
5. [open] An in-app "your account was accessed on <date>" notice on the user's next sign-in, in addition to the email? Recommendation: not in this spec; a follow-up once a user-notification surface exists.
6. [open] Should writes during impersonation by a superadmin need the service-mode style confirmation dialog? Recommendation: no (D6); the bar and the audit attribution are the safeguard.
7. [open] Is 1800 seconds the right default, and 28800 the right upper bound of the env? Recommendation: yes, 30 minutes default; 8 hours cap, so a project cannot make an impersonation session outlive a working day.
