# MCP module: implementation plan

Status: **accepted by the owner on 2026-12-23 with its recommendations; ready to start once the dependency below is on `main`.** Written and paused on 2026-11-28, refreshed on 2026-12-23 against `main` at `da5d73c6` (GatoJS 0.129.1). Nothing of it is on `main` yet.

Spec: [docs/specs/2026-11-28-mcp-module.md](../specs/2026-11-28-mcp-module.md). Section numbers (§4.2, §5.3) point into it. Read §1, §4.5 and §5.3 before any task.

**Goal:** a module `mcp` that turns a GatoJS app into an OAuth 2.1 authorization server and a stateless MCP server at `/api/mcp`. Every tool call runs as the signed-in user in one organization, through the guards the web app already has.

## First release

**Read-only MCP, before the public launch: 17 tasks, about 31 working days of one person.** A user connects Claude or another client, picks an organization, and the assistant can read files, members and the audit log within that user's role. The user can disconnect it.

The architecture document estimated 14 to 18 days for this phase. The difference: the core seams grew (custom roles, request cache, tenant guard), and this plan counts sign-in continuation, the user's own connections page, documentation, e2e and manual tests with real clients.

What can wait until after the launch is in "After the launch": about 10 days more.

### What must be on `main` first

| Dependency                                                                                                                   | Why                                                                                  | State on 2026-12-23                               |
| ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------- |
| Tenant guard for requests (ADR-110, `feat/tenant-guard`)                                                                     | T1.4 and T2.1 call `runInRequestOrganization`; the entry-point test checks the route | done: on `main` since pull request #620           |
| [API key limits and call log](2026-12-22-api-key-limits-and-call-log.md), T1 (limiter), T3 and T4 (call log and its cleanup) | T2.1 and T2.3 use `src/shared/lib/rate-limit/` and `src/shared/lib/call-log/`        | built on `feat/api-key-limits`, not on `main` yet |

Phases 0 and 1 do not need the second one, so they can start now. If the call log is late, only T2.1 to T2.3 and what follows them wait.

## Tasks

Estimates are working days of one person, review included. S is a senior, J is a junior with senior review.

| Task | Title                                            | Depends on                     | Who | Days   |
| ---- | ------------------------------------------------ | ------------------------------ | --- | ------ |
| T0.1 | Request principal                                | none                           | S   | 2.5    |
| T0.2 | Several better-auth plugins per module           | none                           | S   | 1      |
| T0.3 | Sign-in continues an OAuth flow                  | none                           | S   | 1.5    |
| T0.4 | Tool declarations and generator                  | T0.2 (same files)              | S   | 2.5    |
| T0.6 | Audit channel `MCP` and correlation id           | T0.1                           | J   | 1      |
| T0.8 | OAuth discovery paths skip the proxy             | none                           | J   | 0.5    |
| T1.1 | Module skeleton, env, schema, plugins            | T0.2                           | S   | 2.5    |
| T1.2 | Discovery routes                                 | T0.8, T1.1                     | J   | 1      |
| T1.3 | Registration guard                               | T1.1                           | S   | 1      |
| T1.4 | Organization picker and consent                  | T0.1, T0.3, T1.1, tenant guard | S   | 3.5    |
| T2.1 | Route, principal resolver, limits                | T0.1, T1.2, T1.4, limiter      | S   | 3.5    |
| T2.2 | Tool adapter, errors, `mcp.whoami`, instructions | T0.4, T2.1                     | S   | 2      |
| T2.3 | Call recorder                                    | T2.2, call log                 | S   | 1.5    |
| T3.2 | Read tools of `uploads`, `audit-logs`, members   | T0.4, T2.2                     | J   | 1.5    |
| T3.3 | Connected AI apps, disconnect, subscribers       | T0.6, T1.4, T2.1               | S   | 2.5    |
| T4.1 | Docs, ADR, catalog                               | T2.3, T3.2, T3.3               | J   | 1      |
| T4.2 | E2E, real clients, egress check, release         | T4.1                           | S   | 2      |
|      | **First release**                                |                                |     | **31** |

Two people can work at once: T0.1, T0.3 and T0.8 are independent; T0.2 and T0.4 both change `packages/gato-cli`, one after the other. T1.2 and T1.3 run in parallel, then T3.2 and T3.3.

Task numbers are the old ones, because other documents cite them. T0.5, T0.5b, T0.7, T3.1 and T3.4 moved to "After the launch". T4.3 (cleanup) is a part of the first release, see "T4.3" below.

## What the old branches are worth

Both start from `35f326c8` (2026-11-28) and were never proposed as a pull request. Rebase neither: paths, names and the code around them changed. Read them with `git show <branch>:<path>`.

| Branch                                            | On `main` in another form? | Verdict                  | Take                                                                                                                                                                                                                                    | Leave                                                                                                                                                  |
| ------------------------------------------------- | -------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `feat/mcp-request-principal` (T0.1, part of T0.6) | no                         | rewrite, reuse its files | `request-principal.ts` and `module-access-denied-error.ts` as they are; `request-principal-boundary.test.ts` and about 1,400 lines of principal tests as a start: add `memberRole`, `impersonatedBy` and `timezone` to the expectations | the edits to `org-context.ts`, `helpers.ts`, `require-module-access.ts`, `audit.ts`. A trial merge conflicts in 10 files, because all of them moved on |
| `feat/gato-auth-plugins-array` (T0.2)             | no                         | rewrite, port by hand    | in `packages/gato-cli/src/generate/`: `exportsName` and `detectAuth` (`index.ts`), `authImport` and `authEntry` (`registry.ts`), and their tests                                                                                        | the format file, the state files, the bundle and the Polish docs: they no longer exist or have to be generated again                                   |

## Rules for every task

- `CLAUDE.md`, `AGENTS.md` and `gato/CLAUDE.md` apply. Run the `gato-task` skill: `test-writer` first with a red run, then the code, then `test-reviewer` with `npm run test:mutation:task -- <files>` and `npm run test:mutation:gate`.
- **No bypass** (§10): no variable, config key, `NODE_ENV` branch or test export skips the token or the principal. Tests sign real tokens.
- **No cached authorization** (§5.3): a memoized membership, role, suspension or grant is a mutation to kill wherever they are read.
- Never mock `request-principal.ts`, `org-context.ts`, the guard plugin or the tool registry in a test of their own rules.
- User-facing texts in `pl` and `en` through i18n. Texts for the model are fixed English.
- Each task bumps the version of every module it changes in `gato/modules/<x>.json`, then runs `npm run gato -- state sync` and `npm run gato -- generate`. A change in `packages/gato-cli/src` also bumps the CLI, rebuilds the bundle and moves the pin in `create-gato-app`. Take the next free number when you merge (today: `gatoFormat` 24, `gato-cli` 0.40.0, ADR-112).
- Integration tests use your own Postgres and Redis: set `INTEGRATION_DATABASE_URL` and `INTEGRATION_REDIS_URL`.
- Gates for each task: `npm run verify`; `npm run test:integration` for data code; `npm run verify --prefix packages/gato-cli` for CLI code; `npm run test:e2e` when sign-in or a page changes; the `gato-code-review` skill. Additions are named in the task.

In the behaviors below `<APP>` is `https://app.example.com`, `RES` is `<APP>/api/mcp`, users are ANNA (owner of A, member of B) and BASIA (member of A), the client is `client-1`, and `CID` is `0190a000-0000-7000-8000-000000000001`.

## Phase 0: core seams

### T0.1 Request principal

Branch `feat/mcp-principal` · core minor · critical

Why: every query and command asks `getOrgContext()` who is acting. With this seam they work over MCP without a change. §5.3.

Files:

- `src/shared/lib/auth/request-principal.ts`, `module-access-denied-error.ts` (from the old branch);
- `src/shared/lib/auth/org-context.ts`: the principal branch before `resolveOnce`, with `resolveStoredRole` and `effectiveTimezone`, and the dev console's `recordContext` as today;
- `src/shared/lib/auth/require-module-access.ts`, `require-permission.ts`, `helpers.ts` (`getAdminUserOrNull`), `self-context.ts`;
- `src/shared/lib/audit.ts`: `AuditChannel` gains `"MCP"`, `AuditEvent.correlationId?: string`, `auditActor` reads the principal;
- `src/__tests__/architecture/request-principal-boundary.test.ts`: only `src/app/api/mcp/route.ts` may import `runWithRequestPrincipal`.

Behaviors, for the principal `{ userId: BASIA, organizationId: A, accountRole: "user", credentialId: "client-1", scopes: ["mcp:read"], correlationId: CID }`:

1. Member row with role `admin`, organization timezone `Europe/Warsaw` -> `getOrgContext()` is exactly `{ userId: BASIA, organizationId: A, orgRole: "admin", memberRole: "admin", userRole: "user", serviceMode: false, impersonatedBy: null, timezone: "Europe/Warsaw" }`. The session is not read.
2. Project role `accountant` with base `member` and the grant `uploads.delete-others` -> `orgRole: "member"`, `memberRole: "accountant"`, `can(context, "uploads.delete-others")` is `true`.
3. No member row, or a superadmin without one -> `NoOrganizationError`, never `serviceMode: true`.
4. Account role `superadmin`, member role `member` -> `userRole: "user"`, `can(context, "uploads.delete-others")` is `false`, `getAdminUserOrNull()` is `null`. Account role `admin`, member role `owner` -> `true`, from the owner role.
5. The role changes from `admin` to `member` between two calls under one principal -> the second call gives `member`.
6. The request also has ANNA's session cookie -> the context is still BASIA's, and `getSelfContext()` throws `ModuleAccessDeniedError`.
7. `requireModuleAccess("audit-logs")` and `requirePermission("organizations.manage-settings")` for a `member` -> `ModuleAccessDeniedError`; `checkModuleAccess` and `checkPermission` -> `null`. No membership -> `NoOrganizationError`, no redirect.
8. `auditActor(context)` -> also `channel: "MCP"`, `credentialId: "client-1"`, `correlationId: CID`. Without a principal -> none of the three keys.
9. Nested principals: the inner one is current, then the outer one again. Two copies of the module see one principal.
10. No principal -> every existing test of these files passes unchanged.
11. Integration: BASIA is `member` in A and `owner` in B; a principal for A -> `orgRole: "member"`.

Mutations to kill: the session is read before the principal; `userRole` copied from the account; `getAdminUserOrNull` or `getSelfContext` ignores the principal; the role taken from the principal; the principal branch moved behind `cache()`; `memberRole` or `timezone` dropped; `redirect` or `notFound` under a principal; `Symbol()` instead of `Symbol.for()`; `correlationId` dropped.

### T0.2 Several better-auth plugins per module

Branch `feat/gato-auth-plugins` · `gato-cli` minor, next `gatoFormat`, core patch

Why: the module needs `jwt()`, `mcp()` and its guard plugin, and a module can export only one.

Files: `packages/gato-cli/src/generate/index.ts`, `registry.ts` and their tests, `gato/gato.json`, `packages/gato-cli/src/source/format.ts`, the bundle, the pin; `.agents/skills/gato-new-module/SKILL.md` (one line).

Behaviors:

1. `auth.ts` exports `authPlugins = [a, b]` -> the registry spreads `a`, then `b`, after the plugins of earlier modules.
2. Only `authPlugin` -> the output is byte for byte today's.
3. Both names -> `gato generate` exits with 1 and prints `auth.ts exports both authPlugin and authPlugins`.
4. A disabled module -> none of its plugins.
5. No module with plugins -> `export const authPlugins: never[] = [];`, as today.

Mutations to kill: reversed order; only the first plugin spread; a disabled module kept; the check for both names removed.

Extra gate: a created project builds.

### T0.3 Sign-in continues an OAuth flow

Branch `feat/sign-in-oauth-continuation` · core patch

Why: during an OAuth flow the next address comes from the server. Today the form always goes home, which ends the connection. §4.4.

Files: `src/features/auth/components/sign-in-form.tsx`, `src/features/auth/lib/oauth-continuation.ts` (new: `hasOAuthRequest(search)`, true when `sig` and `client_id` are present), the magic link and social parts of the page, `src/app/messages/{pl,en}.json`. `oauthProviderClient()` itself comes with T1.1.

Behaviors:

1. `signIn.email` answers `{ data: { redirect: true, url: "/oauth/consent?a=1" } }` -> `router.push` is not called and no toast appears.
2. `{ data: { redirect: false } }` with `next=/invoices` -> `router.push("/invoices")`, as today.
3. A 400 with `error: "invalid_signature"` while the URL has an OAuth request -> `This connection request expired. Start the connection again from your AI app.` and a link to `/sign-in` without a query.
4. The same error without an OAuth request -> the general error, as today.
5. A magic link requested during an OAuth request -> the "check your email" text also says `After you sign in, start the connection again from your AI app.`
6. The page opened with `?ba_param=a&ba_param=b&sig=x` -> both `ba_param` values are still in the URL when the form is sent.
7. Without an OAuth request the page renders exactly as today.

Mutations to kill: `redirect` read from `result` instead of `result.data`; the condition inverted; behavior 3 without the check of the URL; the clean link keeps the query.

Extra gate: e2e sign-in of both projects.

### T0.4 Tool declarations and generator

Branch `feat/mcp-tool-declarations` · core minor, `gato-cli` minor, next `gatoFormat`

Why: modules declare tools without importing the optional module. §5.4.

Files: `src/shared/lib/mcp-tools/` (`define-mcp-tools.ts`, `registry.ts`, `wire-name.ts`, `types.ts`); the generator writes `src/mcp-tools.generated.ts`; `extension-points.json` key `mcpTools` and a section in `EXTENSION_POINTS.md`; `.agents/skills/gato-extend/SKILL.md`; `mutation-gate.json` proposal for `src/shared/lib/mcp-tools/`.

Behaviors:

1. No `mcp-tools.ts` in the project -> `moduleMcpTools` is `[]`, and the file exists.
2. A project module with one tool and no `mcp` module -> the project builds and the list has the tool. Module disabled -> `[]`.
3. The key `notes.list` in module `uploads` -> `McpToolError` with `tool key notes.list is not owned by module uploads`.
4. `uploads.list` and `uploads_list` -> one error that names both. `wireName("uploads.delete")` -> `uploads_delete`. A key of 65 characters -> error; 64 -> accepted.
5. An input with a top-level field `_sessionToken`, `api_key`, `Authorization` or `PASSWORD` -> an error that names the field. `tokenCount` -> accepted.
6. An input that is not a `z.object()` -> error. A `permission` that no module declares -> error.
7. Three problems -> one error with all three, sorted.
8. The import graph of the worker contains neither `mcp-tools.generated.ts` nor any `mcp-tools.ts`; neither does a client bundle.
9. `src/shared/lib/mcp-tools/` imports nothing from `@modelcontextprotocol/*` or `src/features/`.
10. A tool key in the catalog without a definition, or the other way round -> `extension-points-exist.test.ts` fails.

Mutations to kill: the filter of disabled modules removed; the wire-name check removed; the field check case-sensitive; only the first problem reported; the list written to `server-registry.generated.ts`.

Extra gate: a created project builds with and without an `mcp-tools.ts`.

### T0.6 Audit channel `MCP` and correlation id

Branch `feat/audit-mcp-channel` · core patch, `audit-logs` minor

Why: a row must show that an AI app made the change, and lead to the call. §8.

Files: `prisma/schema/audit-logs.prisma` (enum value `MCP`, nullable `correlation_id`, index with `organizationId`), the audit sink, mapper and types of `audit-logs`, the channel label in `pl` and `en`. No migration: projects create their own.

Behaviors:

1. `trackAudit` with `channel: "MCP"` and `correlationId: CID` -> both are in the row. Without -> `WEB` and `null`, as today.
2. The page shows `AI app` (`Aplikacja AI`) for the channel and the correlation id in the details.
3. Rows with `WEB`, `API` and `SYSTEM` keep their labels.
4. Isolation: the page of A never shows a row of B with the same correlation id.

Mutations to kill: the column not written; the label of another channel; the query without `organizationId`.

### T0.8 OAuth discovery paths skip the proxy

Branch `fix/proxy-oauth-well-known` · core patch

Why: the matcher now sends every path with a dot to the i18n proxy, so a route under `/.well-known/` would be rewritten to a locale. §4.3.

Files: `src/proxy.ts`, `src/__tests__/proxy-matcher.test.ts`.

Behaviors:

1. The matcher skips `/.well-known/oauth-protected-resource`, `/.well-known/oauth-protected-resource/api/mcp` and `/.well-known/oauth-authorization-server/api/auth`.
2. It still runs for `/.well-known/security.txt`, `/.well-known/apple-app-site-association`, `/.well-known/oauth-protected-resource-x` and `/en/.well-known/oauth-protected-resource`.
3. The existing cases pass unchanged.

Mutations to kill: all of `.well-known` left out; the end of the name not checked.

## Phase 1: authorization server

### T1.1 Module skeleton, env, schema, plugins

Branch `feat/mcp-skeleton` · `mcp` 0.1.0

Why: the authorization server itself, still without pages and endpoint. §4.2, §9.

Files: `gato/modules/mcp.json`; `src/features/mcp/` with `module.ts` (permission `mcp.connect`), `env.ts` (`MCP_ALLOWED_ORIGINS`, `MCP_RATE_LIMIT_PER_MINUTE`, the check of `APP_URL`), `auth.ts` (`authPlugins`), `auth-client.ts` (`oauthProviderClient()`), `services/guard-plugin.ts`, `extension-points.json`, `i18n/{pl,en}.json`; `prisma/schema/mcp.prisma`; `src/shared/lib/auth/impersonation-block.ts` (`/oauth2/consent`, `/oauth2/continue`; core patch); `package.json` (exact pins, `zod` `^4.6.6`); `mutation-gate.json` proposal for `src/features/mcp/services/`.

Behaviors:

1. better-auth's schema check with the module enabled -> no difference. Ids are native UUIDs.
2. `APP_URL=http://example.com` with the module enabled -> the start fails and names `APP_URL`. `http://localhost:3000`, `http://127.0.0.1:3000` and `<APP>` pass. `http://localhost.evil.example` fails. Module disabled -> `http://example.com` passes.
3. `next build` without a database finishes. A failed seed is logged, sign-in works, and the next use seeds again.
4. `GET /api/auth/token` with a session -> 404.
5. The stored resource has `allowedScopes` `["mcp:read", "offline_access"]` and `accessTokenTtl` 900. A row with the lifetime 60 -> 900 after the next start.
6. `/oauth2/authorize` for a suspended user -> refused; when the suspension has expired -> allowed.
7. `/oauth2/consent` and `/oauth2/continue` in an impersonated session -> 403 with the code `IMPERSONATION_BLOCKED`.
8. Module disabled -> `/api/auth/oauth2/register` answers 404, and sign-in works.
9. A registration that asks for the scope `mcp:write` -> 400 `invalid_scope`.
10. The limits are 120 a minute for `/oauth2/token` and 30 for `/oauth2/register`.

Mutations to kill: the `/token` guard removed; any `http` accepted; loopback checked by prefix; no `allowedScopes`; the seed mode or the reuse interval left at the default; `client_credentials` kept; an impersonation path removed.

Extra gate: `npm run gato -- doctor --files`, and a created project with the module builds and signs in.

### T1.2 Discovery routes

Branch `feat/mcp-discovery`

Why: a client finds the authorization server only through these documents. §4.3.

Files: `src/app/.well-known/oauth-protected-resource/[[...path]]/route.ts`, `src/app/.well-known/oauth-authorization-server/[[...path]]/route.ts`, `src/features/mcp/services/discovery.ts`.

Behaviors:

1. `GET /.well-known/oauth-protected-resource/api/mcp` -> 200 with `resource: "<APP>/api/mcp"`, `authorization_servers: ["<APP>/api/auth"]`, `scopes_supported: ["mcp:read"]`, `bearer_methods_supported: ["header"]`. The path without `/api/mcp` -> the same document.
2. `GET /.well-known/oauth-authorization-server/api/auth` -> `issuer: "<APP>/api/auth"`, `code_challenge_methods_supported: ["S256"]`, `grant_types_supported: ["authorization_code", "refresh_token"]`, `offline_access` in `scopes_supported`, a `registration_endpoint`, `authorization_response_iss_parameter_supported: true`, and no `client_id_metadata_document_supported: true`.
3. `GET` and `OPTIONS` have `Access-Control-Allow-Origin: *`; `OPTIONS` -> 204.
4. Module disabled -> 404 with `Cache-Control: no-store` on every path.
5. `/api/auth/.well-known/openid-configuration` -> 404, not 500.
6. An unknown rest of the path, such as `/.well-known/oauth-protected-resource/other` -> 404.

Mutations to kill: another issuer path; `offline_access` in the resource document; the disabled check removed or after the handler; no CORS header on `GET`.

### T1.3 Registration guard

Branch `feat/mcp-registration-guard`

Why: anyone may register a client, so the rules for its data are the only gate. §4.2.

Files: `src/features/mcp/services/registration-rules.ts` (`validateRegistration(body)`, pure), `guard-plugin.ts`.

Behaviors:

1. Accepted with 201: `https://claude.ai/api/mcp/auth_callback`, `http://127.0.0.1:5555/cb`, `http://localhost:3118/callback`, `http://[::1]:5555/cb`.
2. Refused with 400: `http://client.example/cb`, `http://127.0.0.1.evil.example/cb`, `https://client.example/cb#x`, `https://client.example/cb#`, a URI with a user name in front of the host, `javascript:alert(1)`.
3. Five redirect URIs -> 201; six -> 400. `client_name` with 100 characters -> 201; with 101 -> 400.
4. `skip_consent: true` -> 400.
5. A loopback redirect without `application_type` -> stored as `native`, and `/oauth2/authorize` accepts the same redirect with another port.
6. `test.prop`: a URI that `validateRegistration` accepts is `https`, or `http` with one of the three loopback hosts.

Mutations to kill: loopback checked by prefix; fragment or user name check removed; the limits off by one; `skip_consent` let through.

### T1.4 Organization picker and consent

Branch `feat/mcp-consent`

Why: here a person decides which app may act for them, and where. §4.4, §4.5.

Files: `src/app/[locale]/(auth)/oauth/organization/page.tsx` and `consent/page.tsx`; `src/features/mcp/components/`; `src/features/mcp/services/` (`connect-selection.ts`, `post-login.ts`, `token-claims.ts`, `guard-plugin.ts`); `events.ts`; i18n.

Behaviors:

1. BASIA, one membership -> from sign-in straight to consent. ANNA -> sees A and B, no third organization. A superadmin -> only their memberships.
2. `/oauth2/continue` with `postLogin: true` and no stored choice, or one of 601 seconds ago -> back to the picker. 599 seconds -> consent.
3. A choice stored by another session or for another client -> not used.
4. The choice of an organization where the user is not a member -> refused, and nothing is stored.
5. The membership is removed between the picker and the consent -> no code is issued; between consent and token -> no token.
6. The token has `org_id: A`, `scope: "mcp:read offline_access"`, `aud: RES` and a lifetime of 900 seconds.
7. Grants for A and for B with one client -> two consent rows.
8. A role without `mcp.connect` -> `You cannot connect AI apps in this organization.` and no "Allow".
9. An impersonated session -> `Connecting AI apps is not available while you act as another user.` and no consent row.
10. An expired or changed query -> `This link expired, start the connection again from your AI app.` and no form.
11. The page shows `calls itself "Claude"`, the host `claude.ai`, the organization and the user's email. A client name `<b>x</b>` is shown as text. `logo_uri` is not in the HTML.
12. Only loopback redirects -> `This app runs on your computer. Connect only if you started it yourself.`
13. "Deny" -> back to the client with `error=access_denied`; no consent row, no event.
14. "Allow" -> `mcp.connected` once, with the organization A as origin.
15. Both pages have `X-Frame-Options: DENY` and `frame-ancestors 'none'`.
16. Guard mode `"error"` -> the whole flow runs without `TenantScopeError`.

Mutations to kill: the picker lists all organizations; `isContinuation` trusted; a membership check dropped in the picker, the reference or the claims; the expiry comparison inverted; the session filter dropped from the choice; the impersonation or `mcp.connect` check removed.

Extra gates: e2e; the `gato-ui-screenshots` skill.

## Phase 2: the endpoint

### T2.1 Route, principal resolver, limits

Branch `feat/mcp-route` · core and `api-keys` patch · critical

Why: the door. Everything behind it trusts the principal. §5.2, §7.

Files: `src/app/api/mcp/route.ts`; `src/features/mcp/services/` (`principal-resolver.ts`, `origin-check.ts`, `verification-request.ts`, `limits.ts`); before them, `consumePolicies` with its types and `rateLimitHeaders` move from `src/features/api-keys/services/` to `src/shared/lib/rate-limit/`, with their tests, and take the credential type (`defaultPolicy` stays in `api-keys`); an architecture test for the environment variables; `mutation-gate.json` proposal for the route.

Behaviors:

1. No token -> 401 with `Bearer resource_metadata="<APP>/.well-known/oauth-protected-resource/api/mcp", scope="mcp:read"`.
2. 401 for: `aud` of another resource, an expired token, another signing key, a session JWT, a token only in the query string, a `gato_live_…` key. A token with only `offline_access` -> 403 `insufficient_scope`.
3. DPoP: a bound token with a valid proof -> 200. The same token as `Bearer`, without a proof, with the proof of another key, with `htm: "GET"`, with `htu` of another host, with `iat` 301 seconds old, with a wrong or missing `ath`, or with a `jti` used before -> 401 with a challenge.
4. The server sees the request as `http://internal:3000/api/mcp`, and the proof has `htu: "<APP>/api/mcp"` -> 200.
5. The user is suspended, no longer a member of A, disconnected the client, or A was deleted -> 403 `{ "error": "forbidden" }`, at once and with a token that is still valid. A grant for B does not help a token for A.
6. `Origin: https://evil.example` -> 403. No `Origin`, the origin of `<APP>`, or one from `MCP_ALLOWED_ORIGINS` -> passes; the listed one gets CORS headers. Another `Host` -> refused.
7. `GET` and `DELETE` -> 405. Module disabled -> 404, also without a token.
8. Request 121 in a minute for one client, user and organization -> 429 with `Retry-After`; the same user in B, and another client -> not affected. Two instances with one Redis share the count. The answer has `RateLimit-Policy: "default";q=120;w=60`.
9. 60 calls without a valid token from one address -> 401; number 61 -> 429, and in that minute also a valid token from there. An API key from that address still works: the counters are separate. Without a trusted address -> no such limit.
10. `x-correlation-id: 0190a000-0000-7000-8000-000000000001` -> the same in the answer. `abc-1`, `a b` or `gato_live_abc` -> a new UUID, and the value is not in the log.
11. `NODE_ENV=development` with every `MCP_*` variable set and no token -> 401.
12. A client pinned to 2026-07-28 and one with the old handshake -> both reach the handler.
13. ANNA's session cookie together with BASIA's token -> the context is BASIA's.
14. A body over 1 MiB -> 413, and no tool runs.
15. API keys after the move: every existing test of their limits and headers passes with only its import and the added credential type changed, and the counter key is still `credential:api_key:<id>:default`.

Mutations to kill: own token check instead of `requireMcpAuth`; the DPoP header dropped, or the replay store in memory; verification on the internal URL; the suspension, membership or grant check removed; the grant looked up without the client or the organization; any origin accepted; the limit key without the organization or the credential type; the counter of failed calls shared with API keys; the disabled check after the token; the correlation id not validated; a branch on an environment variable; `runInRequestOrganization` removed.

### T2.2 Tool adapter, errors, `mcp.whoami`, instructions

Branch `feat/mcp-tool-adapter` · critical

Why: it decides which tools exist for this user and which texts reach the model. §5.5, §5.6, §6.

Files: `src/features/mcp/services/` (`server-factory.ts`, `tool-adapter.ts`, `serialize-tool-result.ts`, `instructions.ts`); `src/features/mcp/mcp-tools.ts`.

Behaviors:

1. `tools/list` for BASIA -> `mcp_whoami` and `uploads_list`, no `audit-logs_list`. For ANNA in A -> all of them. After BASIA becomes `admin`, the next call with the same token -> also `audit-logs_list`.
2. A hidden tool by name -> the same `-32602` as for `nope`.
3. `mcp_whoami` -> `{ user: { id, name: "Basia" }, organization: { id: A, name: "Acme", timezone: "Europe/Warsaw" }, role: "member", scopes: ["mcp:read"], app: "Gato app" }`, without an `email` key.
4. `limit: 101` -> `isError` with `Invalid input: limit: …`.
5. A Prisma error in a tool -> `The operation failed. Reference: <CID>` and nothing from Prisma; the log has the error with the same id.
6. `ModuleAccessDeniedError` -> `This tool is not available to you in this organization`. A `DomainError` with a code -> its translated text in the project's default locale; without a code -> the text for an unexpected error.
7. `serializeToolResult`, with `test.prop`: at most 50,000 characters, valid JSON, `truncated: true` only when something was cut.
8. The instructions start with the project's name and end with the safety text.
9. Annotations of every tool: `readOnlyHint: true`, `openWorldHint: false`.
10. The SDK writes nothing to `console`; its messages go to the GatoJS logger.

Mutations to kill: no filter by role or permission; the filter only in the list and not in the call; the text of an unknown error passed on; the safety text dropped or first; the size limit off by one step.

### T2.3 Call recorder

Branch `feat/mcp-call-recorder` · core patch · critical

Why: an owner must be able to see what an app did, refused attempts included. §8.

Files: `src/features/mcp/services/call-recorder.ts`, the route (which also waits for the write with `after(() => callLogSettled())`, like `api-key-route.ts`); `src/shared/lib/call-log/merge-refusals.ts` (`userId` in `keyOf`) and `write-rows.ts` (behavior 10).

Behaviors:

1. A good call -> one row `{ credentialType: "oauth_client", credentialId: "client-1", userId: BASIA, operation: "uploads.list", outcome: "ok", correlationId: CID }`, with a duration and with `method`, `status` and `reason` empty.
2. An unknown or hidden tool -> `operation: "unknown"` or the hidden key, `outcome: "denied"`. The requested name is in no column and no log line.
3. Bad input -> `invalid_input`. A `DomainError` with a code -> `failed`, without one -> `error`. A Prisma error -> `error`. Request 121, a `tools/call` -> `rate_limited` with the tool's key.
4. No argument, argument name or result in the row or the log line: a call with `limit: 77` -> `77` and `limit` are in neither.
5. No verified token, or a 403 of the principal resolver -> no row, one log line.
6. `tools/list` and `initialize` -> no row.
7. A failing call log -> the call still answers 200.
8. The answer of the SDK for a refused call is unchanged except `_meta.correlationId`.
9. Three refused calls by ANNA and two by BASIA in a minute, same client, organization, tool and outcome -> four rows: one with `count: 1` for each, and the sums 2 for ANNA and 1 for BASIA. Refusals of an API key are merged as before.
10. A user is deleted before the batch is written -> the rows of other users in the organization are stored, and the row of the deleted user has an empty `userId`.

Mutations to kill: refusals of the SDK not recorded; the requested name stored; `ok` for a failed call; a new correlation id per row; the recorder awaited; `userId` left out of the merge key; the whole insert lost with one deleted user.

## Phase 3: tools and connections

### T3.2 Read tools

Branch `feat/mcp-read-tools` · `uploads`, `audit-logs` and core minor

Why: the reason to connect at all. §6.2.

Files: `src/features/uploads/services/queries/list-uploads-query.ts` (new folder) and `mcp-tools.ts`; `src/features/audit-logs/services/queries/` and `mcp-tools.ts`; `src/features/organizations/services/queries/list-members-query.ts`, `mcp-tools.ts` and the permission `organizations.view-members` (owner, admin) in `module.ts`; the three `extension-points.json`.

Behaviors, with files, rows and members in A and B:

1. Each tool with a token for A -> only A's data. The same user with a token for B -> only B's.
2. `uploads_list` -> items with name, type, size, purpose, created at and uploader, without a storage key or URL. Without `uploads.view-all` (owner, admin) -> only the caller's own files (since 2026-12-24).
3. `audit-logs_list` -> no `oldData` and no `newData` key. The filter `from: "2026-12-01"` in `Europe/Warsaw` -> starts at `2026-11-30T23:00:00.000Z`.
4. `organizations_list-members` -> names and roles, no `email` key, also for an owner. BASIA (`member`) does not see the tool; a custom role with the grant does.
5. Defaults -> `limit: 50`, `offset: 0`. With 51 rows -> 50 items and `hasMore: true`; `offset: 50` -> one item and `hasMore: false`.
6. The SQL has a `LIMIT`: the query does not load all rows.
7. The same functions called in the browser return the same data, because they only use `getOrgContext()`.

Mutations to kill: the `organizationId` filter removed; the email or `newData` selected; the limit removed; `hasMore` off by one; UTC instead of the organization's timezone; the permission dropped.

### T3.3 Connected AI apps, disconnect, subscribers

Branch `feat/mcp-connections`

Why: whoever connects an app must be able to disconnect it, and access must end when the reason for it ends. §9.

Files: `src/features/mcp/services/commands/disconnect-command.ts`, `services/queries/my-connections-query.ts`, `services/delete-grants.ts`, `services/grant-activity.ts`, `subscribers.ts`, `events.ts`, `slots.tsx` (`account.sections`), components, i18n.

Behaviors:

1. The account page in A lists `Claude`, `claude.ai`, the access, connected at and last used; a grant for B or of another user is not listed.
2. "Disconnect" -> consent and tokens of that user, client and organization are gone; the grant for B and BASIA's grant stay. The next refresh -> `invalid_grant`; the next call with the old access token -> 403.
3. `mcp.disconnected { userId, clientId: "client-1", reason: "user" }` once, and one audit row each for connecting and disconnecting.
4. A client without a grant -> the failure text, no event.
5. In service mode without the confirmation -> the code `core.service-mode-confirmation-required`, nothing deleted.
6. `organizations.member-removed` for BASIA in A -> their grants in A are gone, those in B stay; reason `member-removed`.
7. `organizations.deleted` for A -> every grant for A is gone, those for B stay.
8. `users.removed` -> no row of that user is left in any OAuth table.
9. `account.password-changed` with `method: "reset"` or `"change"`, and `users.banned` -> every grant of the user is gone, reason `credentials-changed` (`"change"` since 2026-12-24).
10. Two calls within a minute -> one write of `lastUsedAt`; after 61 seconds -> a second one.
11. The worker build loads `subscribers.ts` without Next.js or React.

Mutations to kill: a delete without `userId`, `clientId` or `referenceId`; a subscriber that deletes in all organizations; tokens left when the consent is deleted; only `reset` or only `change` handled; the activity written on each call.

Extra gate: the `gato-ui-screenshots` skill.

## Phase 4: release

### T4.1 Docs, ADR, catalog

Branch `docs/mcp-module`

Files: `docs/20-mcp-module.md` (setup, addresses, security model, limits with and without Redis, what is recorded, troubleshooting from §12), `docs/20b-mcp-module-usage.md` (writing and testing a tool, connecting Claude, Claude Code, ChatGPT and Cursor); one ADR, "MCP tools run as the signed-in user in one organization through a request principal, capped to the organization role and never in service mode"; `docs/adrs/README.md`; one router row in `AGENTS.md` (it has a size limit, and prettier must not touch it); `.agents/skills/gato-new-module/SKILL.md` and `gato-security-review/SKILL.md`; `EXTENSION_POINTS.md`; `.github/README.md`.

Behaviors:

1. `npx vitest run src/__tests__/architecture` -> green, with the size limit and the cited paths.
2. A reader who follows only `docs/20b` can add a tool to a project module and call it from MCP Inspector.

Mutations to kill: none, no code changes. Pages of docs.gatojs.com and the website are separate pull requests.

### T4.2 E2E, real clients, egress check, release

Branch `chore/mcp-release`

Files: `e2e/mcp-*.spec.ts`, `gato/egress-check/` (a leg with `mcp`), the assembly matrix, `gato/modules/mcp.json`.

Behaviors:

1. E2E in both projects: a Node client with a loopback redirect goes through discovery, registration, sign-in, the picker (`multi-org`), consent and `uploads_list`. "Disconnect" -> its next call fails.
2. The production build answers the discovery paths with 200 JSON, not with a page or a redirect.
3. The egress check with the module installed -> no outbound connection.
4. A project created without `mcp` -> no `/api/mcp`, no `.well-known` routes and no OAuth tables.
5. By hand, with results in the pull request: MCP Inspector, Claude Code, a claude.ai connector, ChatGPT, Cursor. Each connects, lists tools and still works after one hour with ten parallel calls.
6. The `gato-security-review` skill on the whole branch -> no open finding.

Mutations to kill: one full `npm run test:mutation:gate` over the module.

### T4.3 Cleanup without a job

Done in the first release (decided on 2026-12-25). The cleanup runs where the rows are created, so it needs no `jobs` module and no worker.

1. A successful registration deletes at most 100 unused apps, the oldest use first. A refused registration deletes nothing.
2. Last used 31 days ago without a consent -> deleted. Exactly 30 days, or 31 days with a consent of anybody -> kept. `disabled` or `skip_consent` -> kept.
3. Picking an organization and ending a grant count as a use. Disconnected yesterday -> kept; 31 days ago -> deleted.
4. A consent that is given during the cleanup survives with its app: the apps are locked with `FOR UPDATE SKIP LOCKED`, then deleted in a second statement that checks the consents again.
5. A stored pick deletes at most 100 picks older than 24 hours, of anybody.
6. A failed cleanup -> one warning; the registration or the pick succeeds.

Mutations to kill: the comparison inverted; a consent check removed; the limit removed; the failure passed on.

## After the launch

About 9 days. Each task gets its details, in the same form, when it is scheduled.

| Task  | Title and result                                                                                                                                                                | Depends on    | Days |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ---- |
| T3.1  | **Writes.** Scope `mcp:write`, permission `mcp.write`, the consent checkbox, `defineCommandTool`, the write limit, and `uploads.delete`                                         | first release | 3    |
| T3.4  | **Organization view.** `/ai-connections` and `mcp.revoke-connection` for owners and admins (Q9, Q13), and the calls of a connection from the call log (not in the estimate yet) | first release | 2    |
| T5.1  | **CIMD opt-in.** `MCP_CLIENT_METADATA_DOCUMENTS`, a fetcher behind the outbound guard, a note in ADR-66. Before 2027-07-28                                                      | first release | 1.5  |
| T0.5b | **Exposure.** `mcp.tools` with `allow`, `deny`, `readOnly`                                                                                                                      | T3.1          | 1    |
| T0.5  | **`mcp.instructions`** in `src/gato.config.ts` (Q10)                                                                                                                            | first release | 0.5  |
| T0.7  | **`GATO_EXPECTED_INSTANCES`** in the core env and the Helm chart, and a warning without Redis (Q15)                                                                             | first release | 0.5  |

Behaviors that are already decided:

- **T3.1:** consent without the checkbox -> `mcp:read offline_access`; with it -> `mcp:read mcp:write offline_access`. A role without `mcp.write` sees no checkbox, and a forged consent with `mcp:write` -> refused. A demoted user's old token loses the write tools on the next call. `uploads_delete` without `confirm` -> `isError`, nothing deleted; with B's file -> the command's failure, the file stays; with A's file -> one audit row with channel `MCP` and one call row with the same correlation id. A destructive tool without `confirm` in its declaration -> `destructive tool uploads.delete must require confirm`. A `global-admin` or `self` command -> refused by the registry. Change number 31 in a minute -> `Too many changes, try again in a minute`. The stored resource gets the new scope after the upgrade. Mutations to kill: `confirm` not required; `run` called instead of `runCommand`; the scope granted without the checkbox or the permission; the write limit not counted.
- **T3.4:** ANNA sees BASIA's grant in A, not the one in B; revoking it leaves B. BASIA -> 404 on the page and a refusal from the command. A user with a grant only in B -> the failure text. In service mode the confirmation is needed. No email in the table. Mutations to kill: `referenceId` or the permission removed; the reason `user` instead of `admin`.
- **T5.1:** without the flag the metadata does not advertise CIMD and no request leaves the server. With it a document whose `client_id` differs from its address, a private address and a redirect are refused. Check first which draft the package follows. Mutations to kill: the flag on by default; the address check removed.
- **T0.5b:** `allow: ["uploads.*"]` with `deny: ["uploads.delete"]` -> only `uploads.list`. `["*"]`, `["uploads"]`, `["uploads.li*"]` and `["nope.*"]` -> an error that names the entry. Mutations to kill: `deny` does not win; the filter only in the list.
- **T0.5:** `""` and 2,001 characters -> an error that names `mcp.instructions`; 2,000 -> accepted; the value of `BETTER_AUTH_SECRET` inside -> refused. The safety text stays last. Mutations to kill: the limit off by one; the secret check removed.
- **T0.7:** missing -> `1`; `3` -> `3`; `0`, `1.5` and `x` -> an error that names the variable. The value 3 without `REDIS_URL` -> one warning; with it -> none. Mutations to kill: zero accepted; the warning with Redis.

Later, with their own plans: tools generated from metrics and reports ([data plan](2026-12-16-data-reports-mcp.md), T4.5), and human approval of changes.

## What the spike proved

Run on 2026-11-28 with better-auth 1.7.27, SDK 2.4.0 and Next.js 16.4.6; the code was thrown away. **It was not run again on today's versions.** The published code of `@better-auth/mcp` is identical in 1.7.27 and 1.7.31.

- The whole flow works: 401, discovery, registration, PKCE, picker, consent, token with `org_id`, tool call through `getOrgContext()`, in both protocol generations on one route.
- Consent can narrow the scopes. It cannot add one that was not requested (400).
- `authorize` and `continue` answer a `fetch` with 200 and `{ redirect: true, url }` instead of a 302. Test helpers must accept both.
- The signed query repeats `ba_param`. Pass the raw query string to `verifyOAuthQueryParams` and to the consent call, never an object.
- The metadata responses have no CORS headers, so the route wrapper adds them.
- Refinements R1 to R6 are in §15 of the spec.
- Outdated since then: `/.well-known/*` no longer skips the proxy (T0.8).

Lessons to read: `mcp-clients-request-only-the-scopes-of-the-401-challenge`, `mcp-sdk-v2-clients-default-to-the-legacy-handshake`, `oauth-token-tables-need-no-session-relation`, `oidc-discovery-needs-the-openid-scope`, `the-oauth-sign-in-response-navigates-by-itself`, `better-auth-checks-the-prisma-schema-at-startup`, all in `docs/lessons/`.

## Risks

- **Refresh races.** Strict rotation and a client that refreshes in parallel can end a connection. Tokens of 15 minutes make it rare; T4.2 tests it.
- **Failed calls behind one address.** Every new connection starts with a 401, and users of hosted Claude share addresses. Sixty in a minute would block valid tokens from there too. T4.2 checks whether the limit needs to be higher.
- **Dynamic registration goes away.** Not before 2027-07-28; T5.1 is the answer.
- **The packages move.** better-auth had four patch releases in five weeks. Bump `better-auth` and `@better-auth/*` together (`gato-upgrade-dependency` skill).
- **One dependency is not on `main`.** A late call log delays phase 2, not phases 0 and 1.

## Not verified

- Sign-in continuation for social sign-in and two-factor, and the error for an expired query: read in the package source, not run.
- The proxy sends `/.well-known/*` to the i18n middleware: the pattern was evaluated, the app was not started.
- How ChatGPT and Cursor register, and how Claude orders parallel refreshes.
- The limits of 120 and 30 for the OAuth endpoints are design values.
