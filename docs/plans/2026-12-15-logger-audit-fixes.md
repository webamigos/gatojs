# Logger call-site audit fixes: plan

Source request: the owner approved fixing every finding of the logger call-site audit done after the logger DX release (#422, release note `docs/notes/2026-12-14-logger-dx-release-note.md`, follow-up "An audit of existing `logger` call sites for secrets and noise"). Base: `origin/main` at `17d39944` (0.112.1). Task mode: strict (`npm run task:mode`).

Integration branch: `fix/logger-audit`. The three tasks run one after another on this one branch and ship as one pull request to `main`; versions are bumped once, in T3.

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked (`.gato/phase` = `implement`).
3. `test-reviewer` runs its checklist and `npm run test:mutation:task -- <task files>`.
4. Gates, as listed in each task.

## Findings, verified

| #   | Finding                                                               | Where (at `17d39944`)                                                                                                                                                                                                                                                                                                                                                        | Verdict                                                                                                                                                                                                                                                                                                                                                                                  |
| --- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Impersonation reason (free text) in the log                           | `src/shared/lib/auth/impersonation-emit.ts:37-40` (`reason: payload.reason` on `[AUTH] impersonation started`)                                                                                                                                                                                                                                                               | Real. The audit record keeps it (`src/features/audit-logs/services/organization-audit-subscribers.ts:163`).                                                                                                                                                                                                                                                                              |
| 2   | One-time invitation id in the log                                     | `src/features/organizations/services/commands/accept-invitation-command.ts:69-72`; also `src/features/users/services/commands/invite-user-command.ts:115-118` (`[USERS] Failed to discard invitation`)                                                                                                                                                                       | Real, and a second site found. The id is the secret of the accept link (`/accept-invitation/[id]`, `/sign-up?invitationId=`).                                                                                                                                                                                                                                                            |
| 3   | Prisma validation errors carry query arguments                        | `src/shared/lib/prisma.ts:37-43` (no `errorFormat`)                                                                                                                                                                                                                                                                                                                          | Partly real. Prisma 7 already picks `minimal` when `NODE_ENV=production` (`node_modules/@prisma/client/runtime/client.js`, constructor), and both images set it (`Dockerfile:33`, `docker/worker.Dockerfile:30`); `next start` sets it too. It leaks for `npm run worker:start` outside Docker without `NODE_ENV`, for scripts (`admin:create`) and under test. Kept as cheap hardening. |
| 4   | Redaction hides ids                                                   | `src/shared/lib/redaction/sensitive-keys.ts:1-38`: `sessionId` matches `session`, `apiKeyId` matches `apikey`, `purposeKey` ends in `Key`. Logged at `src/features/users/subscribers.ts:35,48,81,101`, `src/shared/lib/auth/impersonation-emit.ts:61,71`, `src/features/api-keys/services/authenticate-api-key.ts:41`, `src/features/uploads/services/upload-purposes.ts:74` | Real. `isSensitiveKey` is also used by the jobs registry (`src/shared/lib/jobs/registry.ts:147`, its test asserts `sessionId` is rejected as a job payload key) and by `secretValuesFromEnv` (`redact.ts:44`); the fix leaves both unchanged (see T1 seams).                                                                                                                             |
| 5   | Console mail provider logs the subject in production                  | `src/shared/lib/mail/send-email.ts:211-222`, `src/shared/lib/mail/deliver-queued.ts:120-128`                                                                                                                                                                                                                                                                                 | Real (`MAIL_PROVIDER=console` is allowed in production, ADR-64).                                                                                                                                                                                                                                                                                                                         |
| 6   | Event bus failure log lacks `organizationId`                          | `src/shared/lib/events/event-bus.ts:301-306` (depth exceeded), `341-345` (subscriber failed)                                                                                                                                                                                                                                                                                 | Real. `module` is missing too.                                                                                                                                                                                                                                                                                                                                                           |
| 7   | Slots log on every render                                             | `src/shared/components/slot.tsx:57-61` logs only when a contribution's loader rejects, but a rejected import stays rejected, so it repeats on every render; `src/features/legal/components/cookie-banner-slot.tsx:10` logs `Invalid legal config` on every render of `app.root` (every page)                                                                                 | Real in these two places; adjusted fix (once per process, level kept).                                                                                                                                                                                                                                                                                                                   |
| 8   | `console.error` in an SSR column builder                              | `src/features/users/components/user-table-slot-columns.tsx:15-16`                                                                                                                                                                                                                                                                                                            | Real, but "use the logger" is not possible: the file is `"use client"` (runs in the browser too) and `@/shared/lib/logger` is server code (project config, `@gatojs/observability`); no client file imports it. Fix: drop the `console.error`, catch the misconfiguration in a core test.                                                                                                |
| 9   | `DomainError` logged at warn                                          | `src/shared/utils/error-handling.ts:48-49`                                                                                                                                                                                                                                                                                                                                   | Real.                                                                                                                                                                                                                                                                                                                                                                                    |
| 10  | `admin:create` prints the generated password when stdout is not a TTY | `scripts/admin-create.ts:60-64` and `72-76`                                                                                                                                                                                                                                                                                                                                  | Real. e2e is safe: `e2e/global-setup.ts:38-49` passes `--password`. `create-gato-app` runs `admin:create` with `stdio: "inherit"` (`packages/create-gato-app/src/wizard.ts:239-242`), a TTY when a person runs the wizard.                                                                                                                                                               |
| 11  | Missing context in log lines                                          | concrete list in T2                                                                                                                                                                                                                                                                                                                                                          | Real for the listed lines. Not changed: `handleCommandError` (no context parameter, called by every command), `start-impersonation-command.ts:56,62` (global admin flow, already has actor and target), `invite-user-command.ts:136,144` (no organization in scope).                                                                                                                     |
| 12  | Per-attempt job errors are not logged                                 | `src/features/jobs/runtime/worker-client.ts:85-93`: the `failed` listener only reports final failures, logs nothing                                                                                                                                                                                                                                                          | Real.                                                                                                                                                                                                                                                                                                                                                                                    |

No finding is dropped.

## Messages and locale

No user-visible app message changes. `admin:create` is a CLI script with English output (like its other lines); its new message is a literal in T3's Behaviors.

## Waves

| Wave | Tasks | Notes                                                                                         |
| ---- | ----- | --------------------------------------------------------------------------------------------- |
| 1    | T1    | Secrets out of the log, redaction of ids. Critical files.                                     |
| 2    | T2    | Context and levels. Touches files T1 touched (`send-email.ts` region differs, but serialize). |
| 3    | T3    | Jobs, `admin:create`, column builder, versions, release note, docs.                           |

## T1. Secrets out of the log, ids readable

**Branch:** `fix/logger-audit` · Depends on: none · Status: todo

Versions: none (integration branch).

Findings: 1, 2, 3, 4, 5.

Seams:

- `src/shared/lib/redaction/sensitive-keys.ts`:
  - `isSensitiveKey(key: string, extraKeys?: readonly string[]): boolean` unchanged (still used by the jobs registry and `secretValuesFromEnv`).
  - new `export const NON_SECRET_KEY_NAMES = ["purposekey"] as const;` (normalized names).
  - new `export const ONE_TIME_ID_KEY_NAMES = ["invitationid", "invitationids"] as const;` (normalized names).
  - new `export function isRedactedKey(key: string, extraKeys?: readonly string[]): boolean`: true when `normalizeKey(key)` is in `ONE_TIME_ID_KEY_NAMES`, or an extra key matches (same substring rule as today); otherwise false when the last word of the key (split by the existing `KEY_WORD_BOUNDARY`, more than one word) is `id` or `ids` in any case, or when `normalizeKey(key)` is in `NON_SECRET_KEY_NAMES`; otherwise `isSensitiveKey(key)`.
- `src/shared/lib/logger.ts:66` and `src/shared/lib/redaction/redact.ts:138` call `isRedactedKey` instead of `isSensitiveKey`. `redact.ts:44` (`secretValuesFromEnv`) keeps `isSensitiveKey`.
- `src/shared/lib/auth/impersonation-emit.ts` `logPhase`: the `started` line has exactly `{ actorUserId, targetUserId, organizationId }`; no reason, no length.
- `src/features/organizations/services/commands/accept-invitation-command.ts`: keep the session's user id (`session?.user.id`) next to `signedIn`; line 69 logs `{ userId, err }`, line 82 logs `{ organizationId, userId, err }`. No `invitationId`.
- `src/features/users/services/commands/invite-user-command.ts` `discardInvitation`: logs `{ err }` only.
- `src/shared/lib/mail/send-email.ts` `logConsole` and `src/shared/lib/mail/deliver-queued.ts` console branch: `subject` only when the target env is not `production` (`env.TARGET_ENV`; `deliver-queued.ts` already has `env`).
- `src/shared/lib/prisma.ts` `createBaseClient`: the non-development branch passes `{ adapter, errorFormat: "minimal" }`; the development branch is unchanged.

### Behaviors

Redaction (`isRedactedKey`, new file `src/shared/lib/redaction/__tests__/sensitive-keys-ids.test.ts`):

1. `isRedactedKey(k)` is `false` for each of `"sessionId"`, `"session_id"`, `"SESSION-ID"`, `"sessionIds"`, `"apiKeyId"`, `"api_key_id"`, `"tokenId"`, `"secretId"`, `"privateKeyId"`, `"purposeKey"`, `"PURPOSE_KEY"`, `"purpose-key"`, `"organizationId"`, `"id"`, `"key"`.
2. `isRedactedKey(k)` is `true` for each of `"session"`, `"sessionid"`, `"sessionToken"`, `"apiKey"`, `"api_key"`, `"password"`, `"masterKey"`, `"hmacKey"`, `"clientSecret"`, `"authorization"`, `"Set-Cookie"`, `"invitationId"`, `"invitation_id"`, `"INVITATION-ID"`, `"invitationIds"`.
3. `isRedactedKey("sessionId", ["sessionId"])` -> `true`; `isRedactedKey("customerIbanId", ["iban"])` -> `true`; `isRedactedKey("purposeKey", ["purpose"])` -> `true`.
4. Property (`test.prop`): for every fragment of `SENSITIVE_KEY_FRAGMENTS` with any lower-case prefix `^[a-z]{0,6}$`, the key prefix + fragment + `Id` gives `isRedactedKey` -> `false`, and prefix + fragment alone gives `true`.
5. `isSensitiveKey("sessionId")` -> `true` and `isSensitiveKey("apiKeyId")` -> `true` (unchanged); the jobs registry still reports `- audit-logs.prune: payload key sessionId looks sensitive` (existing `src/shared/lib/jobs/__tests__/registry.test.ts:329-350` keeps passing untouched).
6. `secretValuesFromEnv({ SESSION_ID: "abcdefgh12", SMTP_PASS: "smtp-pass-value-1" })` -> `new Map([["abcdefgh12", "SESSION_ID"], ["smtp-pass-value-1", "SMTP_PASS"]])` (unchanged behaviour for env names).
7. Logger (in `src/shared/lib/__tests__/logger-redaction.test.ts`): `logger.info("x", { sessionId: "s-1", apiKeyId: "k-1", purposeKey: "avatar", sessionToken: "abc", invitationId: "inv-1" })` -> the written record's attributes are `{ sessionId: "s-1", apiKeyId: "k-1", purposeKey: "avatar", sessionToken: "[REDACTED]", invitationId: "[REDACTED]" }`.
8. `redact({ sessionId: "s-1", token: "t" })` -> `{ sessionId: "s-1", token: "[REDACTED]" }`.

Impersonation (`src/shared/lib/auth/__tests__/impersonation-emit.test.ts`, existing `impersonation-session-hooks.test.ts:110-130`, `impersonation-events.integration.test.ts:226-240`):

9. `recordImpersonation("started", session)` with `impersonationReason: "TICKET-42"`, `activeOrganizationId: "org-a"`, `userId: "u-target"`, `impersonatedBy: "u-super"` -> `logger.info` called with `("[AUTH] impersonation started", { actorUserId: "u-super", targetUserId: "u-target", organizationId: "org-a" })`, and `JSON.stringify` of every logged argument does not contain `"TICKET-42"`.
10. Same call -> `emitEvent` still receives a payload with `reason: "TICKET-42"` (the audit subscriber's input is unchanged); integration: the `impersonation.started` audit record's `newData.reason` is `"TICKET-42"`.

Invitations (`src/features/organizations/services/commands/__tests__/accept-invitation-command.test.ts`, `src/features/users/services/commands/__tests__/invite-user-command.test.ts`):

11. Signed-in user `"u-1"`, `acceptInvitation` throws `APIError` for `{ invitationId: "inv-secret-1" }` -> result `{ success: false, code: "organizations.invitation-invalid", ... }` as today; `logger.warn` called with `("[ORG] Failed to accept invitation", { userId: "u-1", err: <the error> })`; no logged argument contains `"inv-secret-1"`.
12. `setActiveOrganization` throws after accepting into `"org-a"` -> `logger.error("[ORG] Failed to set active organization", { organizationId: "org-a", userId: "u-1", err: <the error> })`; result `{ success: true, data: { organizationId: "org-a" } }`.
13. Invite flow where sign-up throws and `prisma.invitation.delete` throws `new Error("db down")` for invitation `"inv-2"` -> `logger.error("[USERS] Failed to discard invitation", { err: <that error> })`; no logged argument contains `"inv-2"`.

Mail (`src/shared/lib/mail/__tests__/send-email.test.tsx`, `queued-delivery.test.tsx`):

14. Console provider, `TARGET_ENV=production`, template `test.greeting` to `ann@example.com` -> `info` called with `("[MAIL] mail provider is console, email not sent", { toMasked: "an*@example.com", templateId: "test.greeting" })` (no `subject` key).
15. Same with `TARGET_ENV=staging` -> `{ toMasked: "an*@example.com", subject: "Hello Ann", templateId: "test.greeting" }`.
16. `TARGET_ENV=local` keeps today's line, `subject` and `firstLink` included.
17. Queued delivery, console provider, `TARGET_ENV=production`, `{ to: "ann@example.com", subject: "Hi", templateId: "t.x" }` -> `("[MAIL] mail provider is console, queued email not sent", { toMasked: "an*@example.com", templateId: "t.x" })`; with `TARGET_ENV=test` the attributes also have `subject: "Hi"`.

Prisma (`src/shared/lib/__tests__/prisma-probe.test.ts`, existing assertions at 66-93 updated):

18. `NODE_ENV=production` -> `PrismaClient` called once with `{ adapter: { adapterName: "pg" }, errorFormat: "minimal" }`.
19. `NODE_ENV=test` -> `{ adapter: { adapterName: "pg" }, errorFormat: "minimal" }`.
20. `NODE_ENV=development` -> `{ adapter: { adapterName: "pg" }, log: [{ emit: "event", level: "query" }] }` (no `errorFormat`).

### Mutations to kill

- `isRedactedKey` returns `isSensitiveKey(key)` directly -> 1, 7.
- The id rule checks `"id"` only (drops `"ids"`) -> 1 (`sessionIds`).
- The id rule drops the "more than one word" condition, or matches on the normalized string (`endsWith("id")`) -> 2 (`sessionid`, `"id"` cases in 1 vs `sessionid` in 2).
- The `ONE_TIME_ID_KEY_NAMES` check removed, or placed after the id rule -> 2 (`invitationId`), 7.
- Extra keys checked after the id rule -> 3.
- `NON_SECRET_KEY_NAMES` emptied -> 1 (`purposeKey`).
- `logger.ts` or `redact.ts:138` keeps `isSensitiveKey` -> 7, 8.
- `secretValuesFromEnv` switched to `isRedactedKey` -> 6.
- `reason` kept in the started line -> 9.
- `invitationId` kept in either log -> 11, 13; `userId` dropped -> 11, 12.
- Subject condition inverted or keyed on `"local"` only -> 14, 15, 16, 17.
- `errorFormat` dropped or added to the development branch -> 18, 19, 20.

Files the test-writer touches: `src/shared/lib/redaction/__tests__/sensitive-keys-ids.test.ts` (new, owned by core `src/shared/**`), `src/shared/lib/__tests__/logger-redaction.test.ts`, `src/shared/lib/redaction/__tests__/redact.test.ts`, `src/shared/lib/auth/__tests__/impersonation-emit.test.ts`, `src/shared/lib/auth/__tests__/impersonation-session-hooks.test.ts`, `src/shared/lib/auth/__tests__/impersonation-events.integration.test.ts`, `src/features/organizations/services/commands/__tests__/accept-invitation-command.test.ts`, `src/features/users/services/commands/__tests__/invite-user-command.test.ts`, `src/shared/lib/mail/__tests__/send-email.test.tsx`, `src/shared/lib/mail/__tests__/queued-delivery.test.tsx`, `src/shared/lib/__tests__/prisma-probe.test.ts`. Core tests mock `@/shared/config/project` when a value depends on the project name, and do not import optional modules.

Gates: `npm run verify`; `npm run test:integration` (impersonation events, accept invitation); `npm run test:mutation:task -- src/shared/lib/redaction/sensitive-keys.ts,src/shared/lib/redaction/redact.ts,src/shared/lib/logger.ts,src/shared/lib/auth/impersonation-emit.ts,src/features/organizations/services/commands/accept-invitation-command.ts,src/features/users/services/commands/invite-user-command.ts,src/shared/lib/mail/send-email.ts,src/shared/lib/mail/deliver-queued.ts,src/shared/lib/prisma.ts` (all but the last three are on the critical list; no surviving mutant in changed lines); the `gato-security-review` skill (redaction is security code); the `gato-code-review` skill.

## T2. Context and levels in log lines

**Branch:** `fix/logger-audit` · Depends on: T1 · Status: todo

Versions: none (integration branch).

Findings: 6, 7, 9, 11.

Seams (attributes listed are the full object after the change; `err`/`error` keep their current name in each file):

- `src/shared/lib/events/event-bus.ts`: `Event depth exceeded` -> `{ event, organizationId: event.organizationId, error }`; `Event subscriber failed` -> `{ event, subscriber, module, organizationId: event.organizationId, error }`.
- `src/shared/utils/error-handling.ts` `handleCommandError`: `DomainError` -> `logger.info(label, { err })`; `ModuleDisabledError` stays `warn`; anything else stays `error`.
- `src/shared/components/slot.tsx`: `Slot contribution failed to load` is logged once per process per `${slot}:${contribution}` (module-level `Set`); the devtools record is unchanged (every render).
- `src/features/legal/components/cookie-banner-slot.tsx`: `Invalid legal config` is logged once per process (module-level flag); the slot still renders `null` every time.
- Context (finding 11):
  - `src/features/organizations/services/service-mode-entry.ts:38` -> `{ organizationId, userId: session.userId, err }`.
  - `src/features/organizations/services/queries/default-organization-query.ts:19` -> `{ userId, err }`.
  - `src/shared/lib/audit.ts:48` -> `{ action, organizationId: event.organizationId, error }`.
  - `src/shared/lib/auth/events-plugin.ts:32` -> `{ path, event, organizationId: emit.origin.organizationId, error }`.
  - `src/shared/lib/mail/send-email.ts` `QUEUE_ERROR_LINE` (353), `ATTACHMENT_READ_LINE` (384), `FAILURE_LINE` (440): add `organizationId` when `mail.organizationId !== null` (same spread pattern as `templateId`).
  - `src/features/users/subscribers.ts:34,47,80,101`: add `organizationId: event.organizationId` (pass `event` where only `sessionId` is in scope).
  - `src/features/api-keys/services/authenticate-api-key.ts:40` -> `{ apiKeyId, organizationId, error }`.
  - `src/features/uploads/services/commands/create-upload.ts:103,122,124` -> `{ organizationId: context.organizationId, uploadId: id, err }` (rollback keeps `key`).
  - `src/features/uploads/services/commands/upload-commands.ts:46,52` -> add `organizationId: context.organizationId` (and `uploadId` on the delete failure, which has only `key` today).

### Behaviors

1. Bus with subscriber `audit-logs.x` in module `audit-logs` on `organizations.member-added` that throws `boom = new Error("boom")`; emit with origin `{ organizationId: "org-a", actorUserId: "u-1" }` -> `logger.error` called with `("Event subscriber failed", { event: "organizations.member-added", subscriber: "audit-logs.x", module: "audit-logs", organizationId: "org-a", error: boom })`.
2. Emit at depth `MAX_EVENT_DEPTH` for `"org-a"` -> `logger.error("Event depth exceeded", { event: <name>, organizationId: "org-a", error: <EventError> })`.
3. `handleCommandError(new DomainError("Name taken", { code: "organizations.name-taken" }), { code: "organizations.update-failed" })` -> returns `{ success: false, code: "organizations.name-taken", error: "organizations.name-taken" }`; `logger.info` called once with `("organizations.update-failed", { err: <that error> })`; `logger.warn` and `logger.error` not called.
4. `handleCommandError(new ModuleDisabledError(...), "x")` -> `logger.warn` once, `logger.info` not called. `handleCommandError(new Error("db"), "x")` -> `logger.error("x", { err })`, `logger.info` not called.
5. `Slot` rendered twice with the same rejecting contribution `dashboard.boom` in `dashboard.sections` -> `logger.error` called exactly once; then a second rejecting contribution `dashboard.other` -> called once more (2 in total). Devtools `slot` records: one per render (2 after the first two renders).
6. Cookie banner slot with an invalid legal config rendered twice -> `logger.error("Invalid legal config", { error: <LegalConfigError> })` called exactly once; both renders are empty.
7. `trackServiceModeEntry({ userId: "u-super", activeOrganizationId: "org-a" })` with `trackAudit` throwing `e` -> `logger.error("[AUTH] Failed to track service mode entry", { organizationId: "org-a", userId: "u-super", err: e })`.
8. `getDefaultActiveOrganizationId("u-1")` with the query throwing `e` -> `null` and `logger.error("[AUTH] Failed to resolve active organization", { userId: "u-1", err: e })`.
9. `trackAudit({ organizationId: "org-a", action: "x.y", ... }, [failingSink])` -> `logger.error("trackAudit failed", { action: "x.y", organizationId: "org-a", error: <sink error> })`.
10. Auth events plugin, emit for `"org-a"` throws `e` on path `/organization/accept-invitation` -> `logger.error("Auth event failed", { path: "/organization/accept-invitation", event: <name>, organizationId: "org-a", error: e })`.
11. `sendEmail` direct delivery with `organizationId: "org-a"` and the provider throwing -> `FAILURE_LINE` attributes `{ toMasked: "an*@example.com", templateId: "test.greeting", organizationId: "org-a", err: <redacted error> }`; without `organizationId` the key is absent. Same shape for the queue error and attachment read lines.
12. Impersonation notice with event `organizationId: "org-a"` and `sessionId: "s-1"` where the session does not match -> `logger.warn("Impersonation notice skipped: session does not match", { sessionId: "s-1", organizationId: "org-a" })` (likewise for the three other lines). With T1, `sessionId` appears as `"s-1"` in the written record, not `"[REDACTED]"`.
13. `touchLastUsedAt("k-1", "org-a")` with the update rejecting `new Error("gone")` -> `logger.warn("Failed to update API key lastUsedAt", { apiKeyId: "k-1", organizationId: "org-a", error: "gone" })`.
14. Upload `putObject` rejects for organization `"org-a"` -> `logger.error("upload putObject failed", { organizationId: "org-a", uploadId: <the generated id>, err })` (test stubs `randomUUID` to `"u-0001"` and asserts `"u-0001"`); `prisma.upload.create` rejects -> `"upload record create failed"` with the same three keys; rollback rejects -> `"upload rollback failed"` with `{ organizationId: "org-a", uploadId: "u-0001", key: <the key>, err }`.
15. Upload delete where `deleteObject` throws a generic error for upload `"up-1"` in `"org-a"` -> `logger.error("upload deleteObject failed", { organizationId: "org-a", uploadId: "up-1", key: <upload.key>, err })`; with `StorageScopeError` -> `"upload key rejected by storage scope"`, `{ organizationId: "org-a", uploadId: "up-1", err }`.

### Mutations to kill

- `organizationId` or `module` removed from either bus line -> 1, 2.
- `DomainError` back to `warn`, or `ModuleDisabledError` moved to `info` -> 3, 4.
- Slot once-key without the contribution id (one log per slot) -> 5; once-gate removed -> 5; devtools record moved inside the gate -> 5.
- Legal once-flag removed or never set -> 6.
- Any added context key removed (ObjectLiteral and property mutants in each listed line) -> 7-15; `organizationId` spread condition inverted in mail -> 11.

Mutation-gate entries made stale by this task (an agent only proposes; a human edits `mutation-gate.json` in this PR): the `ObjectLiteral` entries for `default-organization-query.ts` (`{ err: error }`) and `authenticate-api-key.ts` (`{ apiKeyId, error: ... }`). Behaviors 8 and 13 assert the full objects, so the mutants are killed and the entries are removed, not rewritten. The `StringLiteral` entries for the same two files stay (messages unchanged).

Files the test-writer touches: `src/shared/lib/events/__tests__/event-bus.test.ts`, `src/shared/utils/__tests__/error-handling.test.ts`, `src/shared/utils/__tests__/error-handling-module-disabled.test.ts`, `src/shared/components/__tests__/slot.test.tsx` (use `vi.resetModules()` and re-import between cases so the once-gate starts empty), `src/features/legal/__tests__/invalid-config.test.tsx`, `src/features/organizations/services/__tests__/service-mode-entry.test.ts`, `src/features/organizations/services/queries/__tests__/default-organization-query.test.ts`, `src/shared/lib/__tests__/audit.test.ts`, `src/shared/lib/auth/__tests__/events-plugin.test.ts`, `src/shared/lib/mail/__tests__/send-email.test.tsx`, `src/features/users/__tests__/impersonation-notice-subscriber.test.ts`, `src/features/api-keys/services/__tests__/authenticate-api-key.test.ts`, `src/features/uploads/services/commands/__tests__/create-upload.test.ts`, `src/features/uploads/services/commands/__tests__/upload-commands.test.ts`. No new files.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <the source files above>` (most are critical: `events/`, `audit.ts`, `auth/`, `organizations/services/`, `api-keys/services/`, `uploads/services/`); `npm run test:mutation:gate`; the `gato-code-review` skill.

## T3. Job attempts, `admin:create`, column builder; versions and notes

**Branch:** `fix/logger-audit` · Depends on: T2 · Status: todo

Versions: core 0.68.0 -> 0.69.0 (minor: `admin:create` now refuses to generate a password without a terminal; redaction and log level changes), jobs 0.12.0 -> 0.12.1, uploads 0.10.1 -> 0.10.2, api-keys 0.8.1 -> 0.8.2, legal 0.1.1 -> 0.1.2, in `gato/modules/<x>.json` and `.gato/state.json`. `@gatojs/observability` is not touched. Release note `docs/notes/2026-12-15-logger-audit-fixes-release-note.md` (format of `2026-12-14-logger-dx-release-note.md`: What changed, Upgrade).

Findings: 8, 10, 12.

Seams:

- `src/features/jobs/runtime/worker-client.ts` `attachWorkerListeners`: the `failed` listener `(failed: Job | undefined, error: Error)` logs every failed attempt before the existing final-failure report: `log.warn` when a retry follows, `log.error` when `isFinalFailure(failed)`; message `"job attempt failed"`; attributes `{ job, jobId: failed.id, attempt: failed.attemptsMade, final, organizationId, error: error.name }`, `organizationId` from `envelopeSchema.safeParse(failed.data)` (`null` when it does not parse). With `failed === undefined`: `log.warn("job attempt failed", { job, error: error.name })`. Never the error message or the payload. (Changed 2026-12-27: with `TARGET_ENV=local` also `err: error`, see the amendment of ADR-96.)
- `scripts/lib/admin-create.ts`: `AdminCreateOptions` gains `interactive: boolean`. `ensureUser`, when it would create a user with no password and `interactive` is `false`, throws `new AdminCreateError(NO_TERMINAL_PASSWORD_MESSAGE, null)` before `auth.api.createUser`; `export const NO_TERMINAL_PASSWORD_MESSAGE = "No terminal to show a generated password: pass --password or set ADMIN_PASSWORD"`.
- `scripts/admin-create.ts`: passes `interactive: process.stdout.isTTY === true`.
- `src/features/users/components/user-table-slot-columns.tsx`: `isUsableColumn` is `isColumnContribution` (no `console.error`, no `eslint-disable`).
- New core test `src/features/users/__tests__/column-contributions.project.test.ts`: every contribution to `users.table.columns` in `clientModuleSlots` (`@/modules.client.generated`) passes `isColumnContribution`, and the failure message names the contribution id. Generic over whatever modules are installed, so it holds in generated projects.
- Docs: `AGENTS.md:200` -> "(without `--password` the password is generated and printed once, only to a terminal; without one pass `--password` or `ADMIN_PASSWORD`)"; `docs/self-hosting.md:161` the same sentence.

### Behaviors

1. Worker listener, job `billing.sync`, `failed = { id: "42", name: "billing.sync", attemptsMade: 1, finishedOn: undefined, data: <envelope with organizationId "org-a"> }`, `error = new TypeError("card 4242 declined")` -> `log.warn` called once with `("job attempt failed", { job: "billing.sync", jobId: "42", attempt: 1, final: false, organizationId: "org-a", error: "TypeError" })`; no logged argument contains `"4242"`; reporter not called.
2. Same with `attemptsMade: 3, finishedOn: 1765800000000` -> `log.error("job attempt failed", { job: "billing.sync", jobId: "42", attempt: 3, final: true, organizationId: "org-a", error: "TypeError" })` and `reporter.report(failed)` called once.
3. `data: { not: "an envelope" }` -> `organizationId: null` in the attributes.
4. `failed === undefined`, `error = new Error("x")` -> `log.warn("job attempt failed", { job: "billing.sync", error: "Error" })`; reporter not called.
5. `adminCreate({ email: "new@example.com", yes: true, interactive: false, confirm })` with no password and no existing user -> rejects with `AdminCreateError`, `message` `"No terminal to show a generated password: pass --password or set ADMIN_PASSWORD"`, `generatedPassword` `null`; `auth.api.createUser` not called.
6. Same with `interactive: true` -> resolves `createdUser: true` and a `generatedPassword` of 20 characters matching `/^[A-Za-z0-9_-]{20}$/`.
7. `interactive: false`, `password: "S3cure-pass-1"` -> resolves `createdUser: true`, `generatedPassword: null`.
8. `interactive: false`, user `admin@example.com` already exists -> resolves `createdUser: false`, `generatedPassword: null`; no error.
9. Source check (`scripts/lib/__tests__/admin-create-cli.test.ts`, new, owned by core `scripts/**`): `scripts/admin-create.ts` contains `interactive: process.stdout.isTTY === true`.
10. `buildContributedUserColumns([column, notAColumn], t, "org-a")` -> one column with `id` equal to `column.id`; `console.error` not called (spy).
11. Column registry test: a registry where `users.table.columns` holds `{ id: "x.bad", header: undefined }` makes the check fail with a message containing `"x.bad"` (the test's helper is exercised on a fixture, then on the real `clientModuleSlots`).
12. e2e `globalSetup` unchanged and green (it passes `--password`).

### Mutations to kill

- Listener logs only final failures (old behaviour) -> 1.
- Level not switched on `final` -> 1, 2.
- `error.message` instead of `error.name` -> 1.
- `organizationId` fallback other than `null` -> 3; undefined-job branch removed (throws) -> 4.
- `interactive` check removed or inverted -> 5, 6; check placed after `createUser` -> 5 (`createUser` not called); check applied to a provided password -> 7; applied to an existing user -> 8.
- `console.error` kept -> 10.

Files the test-writer touches: `src/features/jobs/runtime/__tests__/worker-client.test.ts`, `scripts/lib/__tests__/admin-create.test.ts` (mocks `@/shared/config/project` as today), `scripts/lib/__tests__/admin-create-cli.test.ts` (new), `src/features/users/components/__tests__/user-table-slot-columns.test.tsx`, `src/features/users/__tests__/column-contributions.project.test.ts` (new, owned by core `src/features/users/**`).

Gates: `npm run verify`; `npm run worker:build`; `npm run test:integration`; `npm run test:e2e` once at the end (globalSetup runs `admin:create`); `npm run test:mutation:task -- src/features/jobs/runtime/worker-client.ts,scripts/lib/admin-create.ts,src/features/users/components/user-table-slot-columns.tsx`; `npm run test:mutation:gate`; `npm run gato -- doctor --files` (new test files owned); the `gato-code-review` skill.

## Versions

Bumped once in T3: core 0.69.0, jobs 0.12.1, uploads 0.10.2, api-keys 0.8.2, legal 0.1.2 (`gato/modules/*.json`, `.gato/state.json`). `requiresCore` unchanged (no module needs the new core behaviour).

## Release note points (T3)

- Ids are readable in logs and the dev console: keys ending in `Id`/`Ids` (`sessionId`, `apiKeyId`) and `purposeKey` are no longer redacted; `invitationId` always is. Job payload key rules are unchanged.
- The impersonation reason and invitation ids are no longer logged; the reason stays in the audit log.
- The console mail provider omits the subject when `TARGET_ENV=production`.
- Prisma uses `errorFormat: "minimal"` outside development (it already did in the Docker images).
- `DomainError` is logged at `info`; failed slot loads and an invalid legal config are logged once per process.
- More context: `organizationId` (and `module`, `userId`, `uploadId` where known) in event bus, audit, mail, upload, API key and impersonation notice lines.
- The worker logs every failed job attempt (`job attempt failed`, warn; error on the last attempt) with the error name only.
- Upgrade: `npm run admin:create` without `--password` now needs a terminal; in CI, scripts or `docker compose run -T`, pass `--password` or set `ADMIN_PASSWORD`. Log queries that matched `sessionId: "[REDACTED]"` now see the id.

## Risks

- Redaction is security code: the id rule must not let a secret through. A key such as `sessionId` holding a token would now print; better-auth's `session.id` is not the cookie token (`session.token` is). Behavior 2 keeps every secret shape of the existing tests red-to-green unchanged.
- Once-per-process logging hides repeats of the same slot failure in a long-running server; the dev console still records every render.
- `create-gato-app --yes --admin-email ...` from a non-TTY (CI) now fails at the `admin:create` step with the new message; the wizard reports `admin:create failed (exit 1)`.

## Owner decisions (2026-12-15)

1. A failed slot load and an invalid legal config log once per process at error.
2. `invitationId` is always redacted (added to the sensitive keys as a backstop).
3. Job payload rules stay strict: `sessionId` is still rejected as a payload key.
4. `admin:create` without a terminal and without `--password` fails before creating the user, with a hint: pass `--password` or run it in a terminal. `create-gato-app` runs it with `stdio: "inherit"`, so the hint already reaches the user; no `create-gato-app` change. Core 0.69.0 (minor).
5. The two stale `allowed` entries in `mutation-gate.json` (`default-organization-query.ts`, `authenticate-api-key.ts`, `ObjectLiteral`) are removed in this PR, approved by the owner.
