# ADR-101: User-level facts are user-scoped events and account audit rows, and self-service writes are self commands

**Status:** Accepted
**Date:** 2026-12-22
**Decided by:** the owner (spec decisions D1 to D19 of 2026-12-17), drafted by an agent

## Context

Every domain event and every audit row belonged to an organization ([ADR-61](61-domain-events-run-subscribers-after-success.md)). A change that belongs to a person had nowhere to go: renaming yourself, changing your password or getting another global role emitted nothing and left no audit row. [ADR-71](71-account-profile-changes-emit-no-organization-event.md) left that gap open on purpose, until a user-scoped channel existed.

Self-service writes had the same gap. `defineCommand` ([ADR-62](62-gato-commands-run-through-define-command-with-before-hooks-only.md)) always resolved an organization context, so "change my own name" was a hand-written server action without hooks, without a shared impersonation rule, and with a session read from the cookie cache.

This ADR supersedes ADR-71.

## Decision

**Events**

1. **A mark on the schema** (spec D2). `userEvent(z.object({ userId: z.string(), ... }))` in the same `defineEvents` map makes an event user-scoped (`src/shared/lib/events/define-events.ts`). There is one bus and one `emitEvent`. The payload must declare `userId`, the person the event is about, and must not declare `organizationId`; the registry check refuses anything else.
2. **Envelope and origin** (D3). A subscriber of a user event gets `{ name, scope: "user", organizationId: null, actorUserId, serviceMode: false, impersonatedBy, payload }`. Organization events gained `scope: "organization"`. `userEventOrigin({ userId, impersonatedBy })` builds the origin. The bus throws `EventError` when the origin does not match the scope of the event.
3. **Delivery** (D4). The same as for organization events: plain subscribers after success, in the request; queued subscribers through the outbox. A queued subscriber of a user event must name a `system` job. The default `jobKey` of a user event contains an id made per emit, so two identical changes enqueue two jobs.
4. **Eight user events** (D5). New: `account.profile-updated` `{ userId, fields }`, `account.password-changed` `{ userId, method, otherSessionsRevoked }`, `users.role-changed` `{ userId, previousRole, role }`. Moved from organization scope: `users.banned`, `users.unbanned`, `users.removed`, `users.sessions-revoked`, `users.password-reset-sent`. `fields` holds the names of the written fields, never a value. The spec recommended moving the five later; the owner chose option (c) of open question 4 and moved them now, because a ban or a removal is a fact about a person. This breaks subscribers that read `event.organizationId` of these five events.
5. **Where they are emitted** (D6). The two `account.*` events come from the better-auth edge: `after` hooks on `/update-user` and `/change-password` in `src/shared/lib/auth/events-plugin.ts`, and `onPasswordReset` in `src/shared/lib/auth/index.ts`. The edge also sees server-side `auth.api.updateUser` calls, so a command that calls it declares no event. Every successful write emits, also one that keeps the same value: comparing with the old row would race. The accepted field names mirror better-auth's `getFields(options, "user", "input")` (`acceptedUserInputFields` in `src/shared/lib/auth/account-events.ts`). The six admin events come from the `users.*` commands; `users.removed` also comes from the `admin:remove` script, and `users.role-changed` from the `admin:create` script when it raises the role of an existing account. Both scripts emit without an actor.
6. **A password change ends the other sessions** (D19). `changePasswordCommand` sends `revokeOtherSessions: true`, so the event says `otherSessionsRevoked: true`. A direct server call without that flag reports `false`. A reset always reports `true`.

**Audit**

7. **A separate table** (D7). `AccountAuditLog` (`prisma/schema/audit-logs.prisma`) has no `organizationId`, so the tenant-scope guard does not apply and the rule "every query on `AuditLog` filters by organization" stays without exceptions. `AuditEvent` is a union; `isAccountAuditEvent(event)` tells the two shapes apart, and a project audit sink that reads `event.organizationId` as a string no longer compiles. Eight subscribers in `src/features/audit-logs/services/account-audit-subscribers.ts`, one per user event, write the rows.
8. **Organization rows come from the commands.** The spec assumed that the five admin commands already called `trackAudit`. They did not: `audit-logs` subscribers wrote the rows from `event.organizationId`, which is now `null`. The commands `users.ban`, `users.unban`, `users.remove`, `users.revoke-sessions` and `users.send-password-reset` now call `trackAudit` themselves, so the admin's active organization keeps the same row, next to the account row. `users.set-role` writes only the account row.
9. **The `admin:remove` script** has no active organization. It writes one organization audit row for each organization the user was a member of, and one account row without an actor. Queued subscribers of `users.removed` enqueue in the removal transaction. Amended 2026-12-22: like `users.remove`, the script also emits one `organizations.member-removed` per membership in that transaction, with the membership's organization as the origin and without an actor. With `audit-logs` installed, each of those organizations gets a `member.removed` row next to its `user.removed` row. After `users.remove` that row names the global admin who removed the account, with name and email, also when the admin is not a member of the organization (decided by the owner on 2026-12-22).
10. **Who reads account rows.** Global admins, in the "Accounts" tab on `/audit-log`. The page is inside the `(app)` layout, so the admin needs an active organization, as on `/admin/jobs`.
11. **Impersonation** (D8). A name change while impersonating stays allowed. The event and the account row keep the user as actor and name the administrator in `impersonatedBy`.

**Self commands**

12. **`access: "self"`** (D9). `run` gets a `SelfContext` `{ scope: "self", userId, userRole, impersonatedBy }` from `getSelfContext()` (`src/shared/lib/auth/self-context.ts`), which reads the session without the cookie cache. There is no organization, no permission and no service-mode confirmation; the UI calls the action directly. The guard order in `src/shared/lib/commands/run-command.ts` is: module enabled, command declared, session, impersonation, parse, hooks, parse again, `run`, events. `defineCommand` throws for a self command that has a `permission`, takes `organizationId` or an `organizationScoped` field, lets unknown top-level keys through, or does not set `blockedWhenImpersonating`.
13. **Hooks declare the scope** (D10). A `before` hook for a self command is `{ id, scope: "self", before(input, context: SelfContext) }`. A hook without `scope` stays an organization hook. A mismatch throws `CommandError` when the command runs.
14. **Which events a command may emit** (D11). An organization command may emit both scopes. A self command may emit only user events, and only about the signed-in user: `payload.userId` must equal `context.userId`.
15. **`account.update-name`** (D12) is the first self command. It skips the write when the stored name equals the new one, so an unchanged save emits nothing.
16. **`/update-user` is closed over HTTP** (D13): 403 `ACCOUNT_PAGE_ONLY` (`src/shared/lib/auth/profile-update-path.ts`). Otherwise one `fetch` would skip the hooks of `account.update-name`. Server-side `auth.api.updateUser` calls keep working. The `/update-user` entry in `src/shared/lib/auth/session-gate.ts` stays as defence in depth; the HTTP refusal runs before it.
17. **Limits on `name` and `image`** (D14, shipped in #511). `src/shared/lib/auth/user-profile-rules.ts` is the one rule: a name has 1 to 100 characters, no control or invisible format characters (the zero-width joiners are allowed), no line separators and something visible; an image is `null` or an `https://` address of at most 2048 characters. `profileRulesPlugin` checks it in better-auth's database hooks, after the endpoint hooks of every module, and a Prisma extension checks every write again.

## Rejected alternatives

- Emit with the session's active organization as origin (also rejected in ADR-71): one organization would learn about a change that belongs to all of them, and which one would be an accident.
- Emit once per membership (also rejected in ADR-71): an organization's audit log would record a change that organization did not make.
- A second API (`defineUserEvents`, `emitUserEvent`): twice the surface and a generator change for the same bus.
- `organizationId: string | null` on every event: breaks every subscriber that passes it to a query.
- Emit from `databaseHooks.user.update.after`: it also fires for ban fields and `emailVerified`, and does not know who acted.
- A nullable `AuditLog.organizationId`: a missing filter on the main audit table would no longer be a certain error.
- Queued audit rows: better-auth has already committed its write, so a crash could still lose the row, and `audit-logs` would need `jobs`.
- Self-service as plain server actions with a documented pattern: no hooks, and every module writes its own guards.
- Letting `"member"` commands run without an organization: organization commands would lose the guarantee that they have one.
- Keeping `/update-user` open over HTTP: every rule in a hook on `account.update-name` could be skipped.

## Consequences

- To react to a change of a person's account, subscribe to the user event. Do not hook `/update-user` for that.
- A subscriber of a user event has no organization. If it writes organization data, it must find the organizations from `event.payload.userId` itself.
- A queued subscriber of a user event that fails to enqueue (its `payload` function throws, or the outbox insert fails) now rolls back the command: suspending, restoring or removing a user, revoking all sessions and changing the global role. Before, the failure was only logged. The scripts `admin:remove` and `admin:create` (when it raises a role) roll back too. A failure of the job itself, later in the worker, rolls back nothing. `users.send-password-reset` has no transaction, so there the failure is still only logged.
- An existing queued subscriber of one of the five moved events that names an `organization` job stops the worker from starting: `loadRegistry` in `src/features/jobs/worker/main.ts` throws a `JobRegistryError`. Point it at a `system` job before deploying.
- Do not change a payload object after passing it to `emit`. Without `tx` the event is delivered after `run`, from the same object, so a later change reaches the subscribers.
- Account audit is best effort, like organization audit: a failing sink is logged and the change stays.
- Deleting a user deletes the account rows about them (`Cascade`) and clears `actorUserId` on rows they caused (`SetNull`). Two ids survive: `impersonatedBy`, which has no foreign key, and `newData.userId` of the removal row, which has no subject because the user is gone.
- Account rows are pruned by the job `audit-logs.prune-accounts`, started by the schedule `audit-logs.prune-daily`. The schedule is off by default (`enabledByDefault: false`) and needs the `jobs` module; without it the table grows without limit.

### Known limits

- Signing in with a magic link to an account whose email is not verified removes its password, its social links and all its sessions (better-auth's `/magic-link/verify`). Nothing is emitted and there is no account row. [ADR-107](107-magic-link-is-a-core-sign-in-method-set-in-gato-config-and-passwords-can-be-turned-off.md) accepts the removal itself.
- `/unlink-account` over HTTP can remove the password (the `credential` account) of a user who has another sign-in method. It emits nothing and writes no account row.
- `/admin/revoke-user-session` ends one session of a user and emits nothing. Only `users.revoke-sessions`, which ends all of them, emits `users.sessions-revoked`.
- A user event emitted inside an `organization` job cannot reach a queued subscriber: `src/features/jobs/outbox/insert.ts` refuses to enqueue a `system` job there. With `tx` the emit rejects and the write rolls back. Without `tx` the write stays, the job is lost and the error is logged.
- An update that a module's `databaseHooks.user.update.before` vetoes (returns `false`) still emits `account.profile-updated`: better-auth answers `{ status: true }` either way.
- `auth.api.setPassword` emits nothing. It is a server-only endpoint that sets the first password of a user who has none, and GatoJS does not call it.
- The two `account.*` events have no `tx`, so a crash after better-auth's commit loses a queued job (ADR-61, "Amendment: transactional emit").
- A hook on `account.update-name` does not see a name set at sign-up, by an admin invite or by a social provider, or by project code that calls `auth.api.updateUser` itself. The limits of point 17 cover those paths.
- When the saved name is unchanged, no cookie is refreshed. Another browser of the same user can show the old name for up to 5 minutes (better-auth's cookie cache), also after saving the new name there.
- The architecture rule that keeps organization context out of self commands reads one file at a time. A helper imported from another file is not followed.
- `defineCommand` finds `organizationId` in nested objects of a self command's input, but not a key that arrives through a nested `z.looseObject`, a `z.record` or a `z.unknown()`.
- The `subjectUserId` filter of the "Accounts" tab does not find the removal row of that user, because the row has no subject.

## Enforcement

- `createEventBus` and `src/shared/lib/events/__tests__/event-bus-user-scope.test.ts`: payload rules, envelope, scope mismatch.
- `src/shared/lib/events/__tests__/queued-scope-registry.project.test.ts` and the job registry (`src/shared/lib/jobs/registry.ts`): a queued subscriber of a user event names a `system` job.
- `defineCommand`, `runCommand` and the tests `define-command-self.test.ts`, `run-command-self.test.ts` and `self-command-types.test.ts` in `src/shared/lib/commands/__tests__/`.
- `src/__tests__/server-entrypoints-guard.test.ts`: `getSelfContext` is a session guard, and no self command reaches the organization context.
- `src/shared/lib/auth/__tests__/`: `account-events-edge.test.ts` and `account-events.integration.test.ts` (emitters), `profile-update-closed.integration.test.ts` (closed path), `profile-limits.integration.test.ts` (limits).
- `src/features/audit-logs/__tests__/account-audit.integration.test.ts`: account rows, erasure, isolation from the organization log.
- The mutation gate: `src/features/account/services/` is on the `critical` list, next to the event, command, auth and audit code.
- Convention only: not mutating a payload after `emit`.

## Sources

- Spec `docs/specs/2026-12-17-user-events-and-self-commands.md`; plan `docs/plans/2026-12-17-user-events-and-self-commands.md`, tasks T0 to T7.
- Research note `docs/notes/2026-12-17-extending-users-and-accounts.md`.
- ADR-61, ADR-62, ADR-71, ADR-74, ADR-82, ADR-92.
