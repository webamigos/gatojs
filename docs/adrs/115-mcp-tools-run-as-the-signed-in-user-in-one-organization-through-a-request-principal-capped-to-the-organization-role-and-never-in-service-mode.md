# ADR-115: MCP tools run as the signed-in user in one organization through a request principal, capped to the organization role and never in service mode

**Status:** Accepted
**Date:** 2026-12-24
**Decided by:** an agent with the owner (MCP spec Q1 to Q17, decided 2026-11-28 and 2026-12-23; the Cursor address and the second factor, decided 2026-12-24)

## Context

People want to read the data of their app from an AI app such as Claude, ChatGPT or Cursor. The Model Context Protocol (MCP) is the standard for that, and its sign-in is OAuth 2.1. The queries of a GatoJS app read the user and the organization from the session cookie. A call from an AI app has a bearer token and no cookie.

The easy way out is a second set of helpers for tokens, with copies of the queries. Then every access rule exists twice, and one copy falls behind. The other risk is a token that can do more than the person who gave it: another organization, the rights of a global admin, or a change without the confirmation that service mode asks for.

## Decision

The optional module `mcp` makes the app an OAuth 2.1 authorization server (`mcp()` from `@better-auth/mcp` with `jwt()`) and an MCP server at `/api/mcp`. A tool call is the same operation as the click in the app: it uses the same queries and the same guards.

### The request principal

- `src/shared/lib/auth/request-principal.ts` holds a `RequestPrincipal` in an `AsyncLocalStorage`: the user, the organization, the client id, the scopes and the correlation id. Only `src/app/api/mcp/route.ts` sets it.
- `getOrgContext()` reads the principal before the session. It finds the membership in the database and returns the context of that member. `requireModuleAccess()` and `requirePermission()` throw `ModuleAccessDeniedError` instead of a redirect or a 404 page.
- The route also wraps the call in `runInRequestOrganization` (ADR-110), so the tenant guard refuses a query for another organization.
- Helpers for the person's own account and for global admins refuse under a principal. A session cookie on the same request changes nothing.

### What a token may do

- **One user, one organization.** The person picks the organization before the consent. The token carries it as `org_id`. The active organization of the session is never read. Another organization means another connection.
- **The role in the organization, nothing more.** The context has `userRole: "user"`, so a global admin or a superadmin is only a member here. Without a membership there is no access.
- **Never service mode.** `serviceMode` is always `false`. Service mode is a person who confirms each change in a dialog, and a model cannot do that.
- **Checked on every call.** The suspension, the membership, the permission `mcp.connect`, the consent and the state of the client are read from the database for every request. Inside one request `getOrgContext()` reads the membership, the organization and the account once, however many tools and permissions are checked. Nothing about access is kept for the next request. A long-running tool keeps the access it started with.
- **Read-only.** The first release has one scope for tools, `mcp:read`, and only `defineQueryTool`.

### The limit of calls without a valid token

The endpoint checks the token before the limit of the address. An address over the limit gets 429 for calls without a valid token, and those are not counted again. A valid token is answered as usual, because people who use a hosted AI app share its addresses. API keys keep the other order: a valid key at a blocked address is refused too (ADR-112).

A request has 15 seconds to send its body, then the answer is 408.

### Where tools live

A module declares tools in `src/features/<x>/mcp-tools.ts` with `defineMcpTools` and `defineQueryTool` from the core. `gato generate` collects them in `src/mcp-tools.generated.ts`, which only the MCP route loads. The core does not import the MCP SDK, so a module can declare tools in a project without `mcp`.

### Who may connect, and when it ends

- Clients register themselves (dynamic registration). Client ID Metadata Documents are off, because the server would fetch an address chosen by a stranger (ADR-66).
- A redirect address is `https`, or `http` on this computer, or exactly `cursor://anysphere.cursor-mcp/oauth/callback`. This one text comes from a fixed list. Custom schemes stay closed in general, because any program can claim a scheme.
- A refused authorization request returns to the client's address only when the signed-in user already has a consent for that client, in any organization. Otherwise the browser goes to `/oauth/error` in the app. The guard plugin decides on the outgoing redirect, not on the kind of error, so it covers every error of the library. When the consent cannot be read, there is no redirect to the client. An error that the library itself keeps in the app (an unknown or disabled client, an address nobody registered) would open the sign-in page, so it goes to `/oauth/error` too, for everyone. A refusal that ends on `/oauth/error` writes one warning with the client id (at most 100 characters) and the error code, never the address, the state or the query.
- A successful registration deletes unused apps: no consent and no use for 30 days. A stored organization pick deletes picks older than 24 hours. Both run in the request that adds a row, at most 100 rows at a time, and not in a job, because `jobs` is optional (decided on 2026-12-25).
- An API key is not accepted. It has no user, and a tool needs one.
- These delete the connections of a user: a password reset or change, turning the second factor on, a reset of the second factor by an administrator, a suspension, an administrator ending all sessions of the user, and the user signing out of all (or all other) sessions (added on 2026-12-29). Leaving an organization deletes the connections of that organization. A change with the old password counts too: it proves who is here now, not who connected an app earlier (decided on 2026-12-24).

## Rejected alternatives

- A parallel `getMcpOrgContext()` with copies of the queries: every guard would exist twice.
- The organization as an argument of a tool: the model would choose whose data it reads.
- The active organization of the session: it changes when the person switches the organization in the browser.
- Full rights for global admins: a token in an AI app is a weaker credential than a browser session.
- API keys as credentials: a key has no user, so it has no role to check.
- A pattern for desktop addresses, such as `cursor://*`: another program could receive the code.
- Stateful MCP sessions: a session keeps the identity of its first request.
- A setting that switches the token check off for local work: one wrong value in production would open the data.

## Consequences

- A query for a tool is a normal query in `services/queries/`. It calls `requireModuleAccess`, `requirePermission` or `getOrgContext` and filters by `organizationId`. It must not read the session itself.
- `permission` on a tool hides it from the list. The query still needs its own guard, because the browser uses it too.
- `output` lists every field. The registry refuses `z.looseObject()`, `z.looseRecord()` and `catchall()` at any depth.
- A tool that every member sees may still show less to some of them. `uploads.list` gives a member without `uploads.view-all` only their own files. The query has the filter, so the page (`hasMore`, `offset`) is counted over it.
- A call with a bad token from a blocked address still costs a token check.
- Everything in `output` goes to an AI app outside the application. Leave out secrets, storage keys and emails of other members.
- A role change works on the next request.
- The subscribers that delete connections have `runsWhileModuleDisabled: true`, so they run also while the module is off. The audit log has no row for a connection that ended then, because the audit subscribers do not run.
- A refresh token whose row is not found is refused. A project that changes `storeTokens` loses every refresh instead of losing the check.
- Write tools need their own decision: a write scope, a confirmation and the audit origin of queued jobs.

## Enforcement

- `src/__tests__/architecture/request-principal-boundary.test.ts`: only the MCP route sets a principal.
- `src/__tests__/architecture/mcp-tools-are-reached-only-from-the-mcp-route.test.ts`: the tools stay out of pages, the worker and the client bundle, and the SDK stays in the module.
- `src/__tests__/architecture/mcp-tools-only-read.test.ts`: a tool reaches no command and no database write.
- `src/__tests__/architecture/mcp-tools-read-through-queries.test.ts`: `mcp-tools.ts` does not import Prisma.
- `src/__tests__/architecture/mcp-endpoint-reads-no-environment-switch.test.ts`: no variable switches a check off.
- `src/shared/lib/mcp-tools/__tests__/generated-mcp-tools.project.test.ts`: every declared tool of a project follows the rules of the registry.
- `src/features/mcp/__tests__/`: the whole OAuth flow, two organizations, lost access and ended connections on a real database.

## Sources

- `docs/specs/2026-11-28-mcp-module.md`, `docs/plans/2026-11-28-mcp-module.md`
- `docs/20-mcp-module.md`, `docs/20b-mcp-module-usage.md`
- [ADR-66](66-the-app-calls-only-configured-endpoints-and-the-build-fetches-only-packages.md), [ADR-108](108-organization-roles-are-built-in-roles-plus-static-project-roles-built-on-a-base-and-one-rule-decides-who-may-assign-them.md), [ADR-110](110-a-request-runs-in-the-scope-of-its-organization-and-the-tenant-guard-refuses-queries-that-leave-it.md), [ADR-112](112-api-key-calls-are-limited-and-logged-and-every-key-endpoint-goes-through-one-wrapper.md)
