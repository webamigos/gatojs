# Ending sessions ends connected apps; resending an invitation with one organization: plan

Source request: the owner asked (2026-12-29) for two behaviour fixes in one PR: (1) connected AI apps (MCP connections) should end when all sessions of a person end, by an administrator or by the person; (2) with `MULTI_ORG=false` only a global admin may resend an invitation, as for the other invitation actions. Base: `main` at `dd9f37289`. Task mode: strict (`npm run task:mode`).

Integration branch: none.

## Current state (verified on `dd9f37289`)

- `src/features/mcp/subscribers.ts:66-91` ends all connections of a person on `account.password-changed`, `account.two-factor-enabled`, `users.two-factor-reset` and `users.banned`, through `endGrants(event, { userId }, "credentials-changed")` (`subscribers.ts:15-33`, which calls `deleteGrants` in `src/features/mcp/services/delete-grants.ts:56`: consents, pending codes, access and refresh tokens, connect selections, grant activity; then one `mcp.disconnected` per deleted grant). Nothing subscribes to `users.sessions-revoked`.
- `users.sessions-revoked` (`src/shared/lib/events/core-events.ts:79`, a user event) is emitted by the admin command `users.revoke-sessions` (`src/features/users/services/commands/revoke-user-sessions-command.ts:41-43`, inside the transaction of `purgeSessions`).
- A person ends their own sessions through the better-auth endpoints `/revoke-sessions` (all, including the current one) and `/revoke-other-sessions` (all but the current one) (`node_modules/better-auth/dist/api/routes/session.mjs:427,458`). Neither emits an event: `src/shared/lib/auth/events-plugin.ts` has `after` hooks only for organization paths, `/update-user` (`:168`) and `/change-password` (`:195`). Both paths are refused while impersonating (`src/shared/lib/auth/impersonation-block.ts:16-18`).
- `docs/20-mcp-module.md:230-262` ("What ends a connection") and ADR-115 (`docs/adrs/115-…md:49`) list the triggers; "Signing out" is listed under "What changes nothing".
- `src/features/organizations/services/commands/resend-invitation-command.ts:38` declares `access: "member"`; `run` (`:44-112`) checks only `decideRoleAssignment` (`:63-71`), so with `MULTI_ORG=false` an organization `owner` or `admin` without a global role resends an invitation and moves its `expiresAt` forward (`:82-90`). With `MULTI_ORG=false`, `requiresGlobalAdminInSingleOrg` (`src/shared/lib/auth/single-org-guard.ts:22`, used in `src/shared/lib/auth/index.ts:420`) requires a global admin for `/organization/invite-member`, `/organization/cancel-invitation` and the other member paths, and `users.invite` is `access: "global-admin"`.
- UI: the resend button lives in `OrganizationMembers` (`src/features/organizations/components/organization-members.tsx:187`), rendered by `/users` only for a non-global-admin (`src/app/[locale]/(app)/users/page.tsx:64`). `/users` is `requireModuleAccess("users")`; the `users` module is `adminOnly` with `multiOrgRoles: ["owner", "admin"]` (`src/features/users/module.ts:16-17`), so with `MULTI_ORG=false` an organization owner never sees the button. Only a direct call of the server action reaches the command. No UI change is needed.

## Decision: an event for ending one's own sessions

No event exists for `/revoke-sessions` or `/revoke-other-sessions`. The smallest general way is a new core user event, emitted by the core events plugin like `account.password-changed`, so any module (MCP now, audit or webhooks later) can react:

- `account.sessions-revoked`, `userEvent(z.object({ userId: z.string(), currentSessionKept: z.boolean() }))`, user-scoped (`organizationId: null`), `actorUserId` = the person, `impersonatedBy` from the session (always `null` in practice: both paths are refused while impersonating).
- Emitted in an `after` hook of `eventsPlugin` on `/revoke-sessions` (`currentSessionKept: false`) and `/revoke-other-sessions` (`currentSessionKept: true`), only when the endpoint returned `{ status: true }` and a session was read before the change (`ctx.context.session`, like `two-factor-events-plugin.ts`, because `/revoke-sessions` deletes the current session).
- Listed in `src/features/account/extension-points.json` as `experimental`, with "user-scoped: organizationId is null" in the description; `webhook-schemas.gato.json` stays the same (it lists only webhook events, no `account.*` event).
- The MCP subscribers reuse the reason `credentials-changed` (as `users.banned` does), so the `mcp.disconnected` payload contract stays the same.
- Not in this task: an audit-log row for `account.sessions-revoked` (a follow-up when wanted).

## Messages and locale

No new user-visible messages. F2 returns the existing `core.denied` ("You do not have permission").

## Waves

| Wave | Tasks | Notes                               |
| ---- | ----- | ----------------------------------- |
| 1    | T1    | one PR for both fixes, as requested |

## T1. End connected apps when sessions end; resend invitations only as a global admin with one organization

**Branch:** `fix/mcp-revoke-and-resend-invitation` · Depends on: none · Status: in progress

Versions: core 0.110.0 → 0.110.1, mcp 0.2.0 → 0.2.1 (`requiresCore: ">=0.110.1"`, because it subscribes to the new core event). Rebased on `main` at `9fd660dc5` (core 0.110.0 from #719).

Seams:

- `src/shared/lib/events/core-events.ts`: new key `"account.sessions-revoked": userEvent(z.object({ userId: z.string(), currentSessionKept: z.boolean() }))`.
- `src/shared/lib/auth/events-plugin.ts`: `after` hook for `"/revoke-sessions"` and `"/revoke-other-sessions"` that calls `emitLogged(path, { origin: userEventOrigin({ userId, impersonatedBy }), name: "account.sessions-revoked", payload: { userId, currentSessionKept } })`.
- `src/features/account/extension-points.json`: event entry; regenerated `EXTENSION_POINTS.md`, `src/extension-points.generated.ts` (`webhook-schemas.gato.json` unchanged).
- `src/features/mcp/subscribers.ts`: subscribers `"users.sessions-revoked"` (id `mcp.end-grants-after-sessions-revoked`) and `"account.sessions-revoked"` (id `mcp.end-grants-after-own-sessions-revoked`), both `runsWhileModuleDisabled: true`, both `endGrants(event, { userId: event.payload.userId }, "credentials-changed")`.
- `src/features/organizations/services/commands/resend-invitation-command.ts`: with `env.MULTI_ORG === false` and `!isGlobalAdmin(context.userRole)`, return `failure("core.denied")` before the first Prisma access.
- Docs: `docs/20-mcp-module.md` (table "What ends a connection", "What changes nothing", "The module is turned off"), ADR-115 line 49.

### Behaviors

F1, MCP connections (integration, `src/features/mcp/__tests__/`, on the real event bus and database):

1. Person A has connections (consent + access token + refresh token) for app X in organization O1 and app Y in organization O2; a global admin runs `revokeUserSessionsCommand({ userId: A })` → `{ success: true, data: { userId: A } }`; afterwards A has 0 rows in `oauthConsent`, `oauthAccessToken`, `oauthRefreshToken`, `mcpConnectSelection`, `mcpGrantActivity`; two `mcp.disconnected` events with `reason: "credentials-changed"`, one with `organizationId: O1` and one with `organizationId: O2`.
2. Same set-up plus person B with a connection to app X in O1 → after revoking A's sessions, B's consent, access token and refresh token are still there (1 consent, 2 access tokens, 1 refresh token, as the fixture stores them).
3. A calls `/revoke-sessions` with their own session → `{ status: true }`; A has 0 consents and 0 tokens; B's rows unchanged; `account.sessions-revoked` emitted with payload `{ userId: A, currentSessionKept: false }`, `organizationId: null`, `actorUserId: A`, `impersonatedBy: null`.
4. A calls `/revoke-other-sessions` → `{ status: true }`; A has 0 consents and 0 tokens; the event payload is `{ userId: A, currentSessionKept: true }`.
5. The `mcp` module is disabled; revoking A's sessions (admin command or `/revoke-sessions`) still deletes A's consents and tokens (`runsWhileModuleDisabled`).
6. An admin impersonating A calls `/revoke-sessions` → refused (`FORBIDDEN`), no `account.sessions-revoked` event, A's consent and tokens still there.
7. `/revoke-sessions` without a session → 401, no event.
8. A failing `/revoke-sessions` (the endpoint throws) → no event.

F1, units:

9. `coreEvents["account.sessions-revoked"]` accepts `{ userId: "u1", currentSessionKept: false }`; refuses `{ userId: "u1" }` and `{ userId: "u1", currentSessionKept: "no" }`; is a user event (`isUserEventSchema` → `true`); the list of core events has 27 names.
10. `eventsPlugin` after hook on `/revoke-sessions` with `ctx.context.session = { user: { id: "u1" }, session: { impersonatedBy: null } }` and `returned = { status: true }` → one emit `account.sessions-revoked` with `{ userId: "u1", currentSessionKept: false }`; on `/revoke-other-sessions` → `currentSessionKept: true`; with `returned = { status: false }` or an `APIError` → no emit; with no session → no emit; on `/revoke-session` (one session) → no emit.
11. `subscribers["users.sessions-revoked"]` and `subscribers["account.sessions-revoked"]` call `deleteGrants({ userId: "u1" })` (no `organizationId`, no `clientId`) and have `runsWhileModuleDisabled: true`.
12. `src/features/account/extension-points.json` lists `account.sessions-revoked` as `experimental`, its description contains `user-scoped: organizationId is null`.

F2, `resendInvitationCommand` (unit with mocked I/O, and integration on the database):

13. `MULTI_ORG=false`, organization `owner` with `userRole: "user"`, pending invitation (expired or not) → `{ success: false, code: "core.denied", error: "You do not have permission" }`; `expiresAt` unchanged; no `users.invitation-resent` event; no mail; no Prisma read of the invitation (unit).
14. `MULTI_ORG=false`, organization `admin` with `userRole: "user"` → the same `core.denied`, `expiresAt` unchanged.
15. `MULTI_ORG=false`, global `admin` who is a member (a global admin who is not a member has no organization context; a `superadmin` gets one in service mode and passes with the confirmation) → `{ success: true, data: { invitationId } }`, `expiresAt` moved forward.
16. `MULTI_ORG=true`, organization `owner` with `userRole: "user"` → `{ success: true, data: { invitationId } }` (today's behaviour); organization `member` → `core.denied` (today's behaviour).
17. Another organization: `MULTI_ORG=false`, a global admin whose active organization is O1 resends an invitation of O2 → `organizations.invitation-not-pending`, O2's `expiresAt` unchanged (today's isolation stays).
18. Impersonation: unchanged, the command stays `blockedWhenImpersonating` → `core.impersonation-blocked`.

### Mutations to kill

- Removing the `users.sessions-revoked` subscriber, or the `account.sessions-revoked` one → Behaviors 1, 3, 11 fail.
- Passing `organizationId` or `clientId` to `deleteGrants`, or `{}` → 2, 11 fail.
- `runsWhileModuleDisabled: false` → 5, 11 fail.
- Emitting on `/revoke-session` too, or not on `/revoke-other-sessions` → 4, 10 fail.
- `currentSessionKept` inverted or constant → 3, 4, 10 fail.
- Emitting when `returned.status !== true` → 8, 10 fail.
- Reading the session after the change instead of before (`getSessionFromCtx`) → 3 fails (no event).
- Removing the `MULTI_ORG` check, inverting it, or `&&` → `||` → 13, 14, 15, 16 fail.
- `isGlobalAdmin` replaced by `true`/`false` or by a `userRole === "admin"` check → 13, 15 (superadmin) fail.
- Moving the check after the invitation update → 13 (`expiresAt` unchanged) fails.

Gates: `npm run verify`; `npm run test:integration` for `src/features/mcp`, `src/features/organizations`, `src/shared/lib/auth`; `npm run test:mutation:task` on the changed production files and `npm run test:mutation:gate`; the `gato-code-review` skill (and `gato-security-review`, triggered by auth paths).
