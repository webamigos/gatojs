---
name: gato-extend
description: Change how GatoJS behaves in a project without editing Gato files - find the extension point in `EXTENSION_POINTS.md` (project config, nav item, slot, component handle, event, queued subscriber, command hook, better-auth hook, permission, organization setup, job, schedule, import from another app, file saved from server code), and eject a file with a reason only when none fits. Use before editing a file owned by a GatoJS module, when the protect-gato-files hook blocks an edit, or when asked to change, hide, replace, disable, react to or block core behaviour. Triggers - "change the dashboard", "hide the menu item", "replace the invite dialog", "when a member is removed", "block deleting a file", "disable api keys", "zmień zachowanie rdzenia", "podmień komponent", "ukryj moduł".
---

# Extending GatoJS without editing Gato files

A Gato file has a content hash in `modules.*.files` of `.gato/state.json`; every `npx gato update` replaces it, so an edit there is lost or conflicts with a security fix. Change behaviour from project files through the keys in `EXTENSION_POINTS.md`: it is generated from each module's `src/features/<x>/extension-points.json`, checked against the code by `src/__tests__/architecture/extension-points-exist.test.ts`, and lists every key with its module, label and one line of description. A missing extension point is a GatoJS bug, not a reason to edit the file.

## 1. Pick the point

| I want to…                                                                               | Point             | Where                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| switch off a module, change who sees it                                                  | module key        | `enabled: false` or `access` under modules.&lt;key&gt; in src/gato.config.ts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| reorder or hide a menu item                                                              | nav item          | modules.&lt;module&gt;.nav in src/gato.config.ts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| put menu items in a group that opens and closes                                          | project config    | `navGroups` in src/gato.config.ts; see "Group the menu"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| change who holds a permission                                                            | permission        | modules.&lt;module&gt;.permissions in src/gato.config.ts; in code `can(context, key)`, never a role comparison                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| show my component on a core page (dashboard, header, account, users table)               | slot              | `defineContribution` in `src/features/<x>/slots.ts` (server slot) or `src/features/<x>/client-slots.ts` (client slot); hide or reorder other contributions under modules.&lt;owner&gt;.slots                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| replace a core component, or wrap it to change its props                                 | component handle  | `defineComponentOverride` in `src/features/<x>/components.ts`, or `defineGatoComponents` in src/gato.components.ts, keyed by handle id                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| do something after a core operation                                                      | event             | `defineSubscribers` in `src/features/<x>/subscribers.ts`; runs after success, a failure is logged and does not undo the operation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| do something after a core operation, with retries                                        | queued subscriber | `defineSubscribers` with `queued: { job, payload }` in `src/features/<x>/subscribers.ts`; the module requires `jobs`; the job is an organization job, or a system job for a user event (https://docs.gatojs.com/modules/jobs)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| react to a change of a user's own account (name, password, global role, ban, removal)    | user event        | `defineSubscribers` in `src/features/<x>/subscribers.ts` on `account.profile-updated`, `account.password-changed`, `users.role-changed`, `users.banned`, `users.unbanned`, `users.sessions-revoked`, `users.password-reset-sent` or `users.removed`; `run` for work in the request, `queued` with a `system` job for retries; `event.organizationId` is `null`, the person is `event.payload.userId`, and payloads carry no profile values: read the current row (it is gone after `users.removed`); not an `after` hook on `/update-user` (ADR-101)                                                                                                                                                                    |
| react to a job that failed for good                                                      | event             | a subscriber of `jobs.failed` (organization jobs only); delivered at least once, so key on `jobId`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| run background work, or work on a schedule                                               | job, schedule     | `defineJobs` and `defineSchedules` in `src/features/<x>/jobs.ts`, enqueue with `enqueueJob` (pass `tx` to commit with your write); the project enables or moves a schedule under modules.&lt;module&gt;.schedules in src/gato.config.ts, the default timezone is its top-level `timezone`                                                                                                                                                                                                                                                                                                                                                                                                                               |
| stop a core command or change its input                                                  | command           | a `before` hook in `src/features/<x>/command-hooks.ts` (`defineCommandHooks`): throw a domain error or return the changed input                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| add a rule to a self-service action (for example refuse a reserved name)                 | self command      | a `before` hook with `scope: "self"` on `account.update-name` in `src/features/<x>/command-hooks.ts`: `{ id: "<x>.<name>", scope: "self", before(input, context) }`, where `context` is a `SelfContext` without an organization; throw a coded error or return the changed input; a hook without `scope` fails on a self command; it does not see names set at sign-up, by an invite or by a social provider (ADR-101)                                                                                                                                                                                                                                                                                                  |
| stop or follow a better-auth endpoint (role change, member removal, accepted invitation) | better-auth path  | a `before` or `after` hook in the module's `src/features/<x>/auth.ts` plugin; a `before` hook runs after the core checks (impersonation, closed paths), so it must not widen a request the core already approved; the limits on `name` and `image` are checked again after it                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| create data for every new organization                                                   | setup             | `defineSetup` in `src/features/<x>/setup.ts` (idempotent); existing organizations: `npm run setup:organizations`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| turn my code on for one organization or for everybody, without a deployment | feature flag | `flags.ts` in `src/features/<x>/`, the module `feature-flags`; see "Feature flags" below |
| show my module's records in the dev console                                              | dev console tab   | `defineDevtoolsTab` in `src/features/<x>/devtools.ts`, records from `devtoolsProbe.record("<x>.<kind>", () => data)`; see "Dev console tabs" below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| let AI assistants read data of my module                                                 | MCP tool          | `defineQueryTool` in `src/features/<x>/mcp-tools.ts`; see "Declare a tool for AI assistants (MCP)" below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| add my own data to a user (profile, per-member facts)                                    | own model         | a model keyed by `userId` in my module, back-relation through `schemaRelations`; never write `User`; see "Extending the user" in `gato-new-module`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| send log entries to my own destination                                                   | log sink          | `logSink = defineLogSink({ name, level?, write, flush? })` in `src/features/<x>/log-sink.ts`; worker-safe, no Next or React; gets entries after the level check and redaction                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| send mail through another provider (Postmark, an internal relay)                         | mail transport    | `mailTransport = defineMailTransport({ id, send, detectFrom? })` in `src/features/<x>/mail-transport.ts` (a project module); select it with `MAIL_PROVIDER=<id>`; worker-safe, no Next or React; variables in the module's `env.ts`; throw `new MailTransportError("rejected", { permanent: true })` for a failure a retry cannot fix; test with `mailTransportMessage()` and `useMailTransport()`; `mail-resend` and `mail-ses` are examples; see "Add a mail transport" below                                                                                                                                                                                                                                         |
| redact more fields in log entries                                                        | redact keys       | `logging.redactKeys` in src/gato.config.ts (data only; applies once `instrumentation.ts` or the worker has started)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| logo                                                                                     | branding          | `branding.logo` in src/gato.config.ts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| replace a core email (reset, invitation, welcome, impersonation notice)                  | email template    | a file that default-exports `overrideEmail(original, { subject, render })` (same id), registered as `{ replace: () => import("...") }` under `modules.<key>.emails.<id>` in src/gato.config.ts; ids are in the "Email templates" section of `EXTENSION_POINTS.md`; no eject                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| change a message or an email's text (any locale)                                         | message override  | `defineMessageOverrides` in `src/gato.messages.ts` (default export), keyed by locale and message key; see "Change a message or email text" below; no eject of a JSON file                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| restyle every email (logo, colors, footer)                                               | email branding    | `branding.email` in src/gato.config.ts; build your own templates with `EmailLayout` from `@/shared/lib/mail/layout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| app name, description, title template, icons, Open Graph image                           | project config    | `app` in src/gato.config.ts (`name`, `description` as a string or per locale, `titleTemplate` with one `%s`, `icons`, `openGraph.image`); checked by `gatoConfigProblems`; an `https://` icon URL also needs its origin under `security.csp.directives["img-src"]`                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| the page after sign-in                                                                   | project config    | `app.homePath` in src/gato.config.ts: the nav `href` of an enabled module open to every member, no `.` or `..`, no `%`, no locale prefix; default `/dashboard`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| change a security header on pages                                                        | project config    | `security.headers` in src/gato.config.ts (name to value; no `Content-Security-Policy*`, no `Set-Cookie`); the CSP schema is `security.csp` (`mode`, `directives`, `reportUri`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| run code before or after the proxy (maintenance page, IP block, redirect, extra header)  | seed file         | `src/gato.proxy.ts`, default export `defineProxyHooks({ before?, after? })` from `@/shared/lib/proxy/`; order: public-file skip, `before(request)` (a returned response ends the chain), next-intl, security headers and CSP, `after(request, response)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| allow an analytics origin, an embed or an image host; set CSP mode                       | project config    | `security.csp` in src/gato.config.ts: add origins per directive under `directives` (`connect-src`, `img-src`, `frame-src`), `mode` of `enforce`, `report-only` or `off`, `reportUri`; a server-rendered project `next/script` needs `nonce={await getCspNonce()}` from `@/shared/lib/proxy/csp-nonce`, because `'strict-dynamic'` ignores host allowlists                                                                                                                                                                                                                                                                                                                                                               |
| refuse or only log a query that leaves the organization of the request                   | project config    | `security.requestTenantGuard` in src/gato.config.ts: `"error"` refuses (new projects have it), `"warn"` or no key logs `TENANT_GUARD_WARNING` once per query kind; a missing filter always throws                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| limit or widen where user-supplied addresses (webhook endpoints) may point               | project config    | `security.outbound` in src/gato.config.ts: `allowedHosts` (`example.com`, or `*.example.com` for its subdomains; `[]` allows none), `allowPrivateNetworks: true` for an intranet (never loopback, link-local or metadata addresses)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| let organizations receive my event through webhooks                                      | event             | `"webhook": true` in `src/features/<x>/extension-points.json`; see "Publish an event as a webhook" below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| change `next.config` (plugin, redirect, option)                                          | seed file         | `src/gato.next.ts`, default export `(config, { phase }) => config`; runs last, GatoJS re-checks `output: "standalone"`, its `serverExternalPackages` and its headers; relative imports only (ESLint rejects `@/`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| start my own service (Python, Go, ...) together with the app                             | project config    | `dev.processes` in src/gato.config.ts (`name`, `command`, `args`, `cwd`, `portEnv`, `urlEnv`), read only by `npm run dev:local`; the service gets its port in `portEnv`, the app and the worker get its URL in `urlEnv`; its secrets come from its own env file or the shell, never from the app's `.env`; example in `README.md`                                                                                                                                                                                                                                                                                                                                                                                       |
| change the font                                                                          | seed file         | `src/gato.fonts.ts`, export `fontVariables` (the class string for `<html>`); `--font-sans` and `--font-mono` are remapped in src/theme.css                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| add a banner or link to the sign-in page (or sign-up, forgot or reset password)          | slot              | `defineContribution("auth.sign-in.header", ...)` (or `.footer`; `auth.sign-up.*`, `auth.forgot-password.*`, `auth.reset-password.*`, `auth.methods` next to the provider buttons) in `src/features/<x>/slots.ts`; the viewer is anonymous: only `public` modules show, never read the session; hide or reorder under `modules.auth.slots`                                                                                                                                                                                                                                                                                                                                                                               |
| replace the sign-up form (or sign-in, forgot or reset password)                          | component handle  | `auth.sign-up-form` (`auth.sign-in-form`, `auth.forgot-password-form`, `auth.reset-password-form`) in src/gato.components.ts; the server keeps every rule (gate, password length, fields); a replacement calls `authClient` and sends `signupFields`, and never posts a native form to `/api/auth/sign-in/social` (the CSP `form-action` blocks it)                                                                                                                                                                                                                                                                                                                                                                     |
| add a sign-up field or consent                                                           | sign-up field     | `defineSignupFields([...])` in `src/features/<x>/signup.ts` (ids `<x>.<name>`; kinds text, email, tel, select, checkbox, consent; a consent has `href` and `version` and is never pre-checked; `unavailable: true` on a required field, while its module cannot finish a sign-up, refuses every password and social sign-up with `SIGNUP_HANDLER_FAILED` before anything is written; on an optional field it does not stop a first social sign-in from the sign-in page) and `defineSignupHandler` in `src/features/<x>/signup.server.ts` that stores the values in my module's own model (worker-safe, no Next or React); then `gato generate`; a required field turns off implicit social sign-up on the sign-in page |
| turn on Google, GitHub or Microsoft sign-in                                              | project config    | `auth.socialProviders: [{ id: "google" }, ...]` in src/gato.config.ts (order = button order; options `label`, `scopes`, `disableSignUp`, Google `hostedDomain`, Microsoft `tenantId`); secrets in env `AUTH_<ID>_CLIENT_ID` and `AUTH_<ID>_CLIENT_SECRET`; register the redirect URI `${APP_URL}/api/auth/callback/<id>`; superadmins need `auth.socialSignInForSuperadmin: true`                                                                                                                                                                                                                                                                                                                                       |
| change password or session length, require email verification                            | project config    | `auth.password.minLength` (8 to 128), `auth.session.expiresInDays` (1 to 90) and `refreshAfterHours`, `auth.emailVerification: "required"` (needs a real mail provider; existing unverified users must verify) in src/gato.config.ts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| change how many members an organization can have                                         | project config    | `auth.organizationMemberLimit` (1 to 1000000, default 10000) in src/gato.config.ts; it covers accepted invitations and members added through better-auth, not people who join through sign-up                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| turn on sign-in by email link, or turn passwords off                                     | project config    | `auth.magicLink: true` (or `{ expiresInMinutes }`, 5 to 60, default 15) in src/gato.config.ts; `auth.password.enabled: false` turns password sign-in, sign-up and reset off; it needs `auth.magicLink` and a real mail provider, because mail is then the only way in besides social sign-in                                                                                                                                                                                                                                                                                                                                                                                                                            |
| turn on two-factor sign-in (authenticator app and backup codes)                          | project config    | `auth.twoFactor: true` in src/gato.config.ts; needs password sign-in and a migration when the tables are not there yet; each user turns it on in the account page and needs a verified email; a user who has it signs in only with a password and a code, so a link, a provider and my own sign-in plugin are refused for them (ADR-113)                                                                                                                                                                                                                                                                                                                                                                                |
| add, hide or reorder a user menu item                                                    | client slot       | `defineContribution("app.user-menu", ...)` in `src/features/<x>/client-slots.ts`; hide or reorder under `modules.app.slots["app.user-menu"]` (core slots use the key `app`; the Account link is `account.user-menu-link`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| colours and fonts                                                                        | seed file         | `src/theme.css` (project-owned after `create`); error and warning text use `--destructive-text` and `--warning-text`, by default made from `--destructive` and `--warning`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| set defaults of environment variables for everybody who clones the project               | managed file      | `.env.example` (`.env.selfhost.example` for self-hosting), no eject; `npx gato update` merges new variables into it. The project owns the part outside the region from `gato:modules:start` to `gato:modules:end`; the next `npx gato generate` overwrites edits inside it. For a module's variable, add a second line with your value below `gato:modules:end`: the last one wins. A provider that needs a key, such as `MAIL_PROVIDER=resend`, gets a placeholder like `re_change_me` here, never a real key                                                                                                                                                                                                          |
| project rules for agents                                                                 | companion file    | `AGENTS.project.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

src/gato.config.ts is a seed file shipped by `create` with one setting, `defineGatoConfig({ security: { requestTenantGuard: "error" } })`, not created by hand; `src/gato.next.ts` and `src/gato.fonts.ts` are seeds too, see ADR-100. src/gato.config.ts is a project file (edit it with `defineGatoConfig` from `src/shared/lib/modules/gato-config.ts`). The worker imports it too: plain data, no client components. Component handle choices go in src/gato.components.ts (`defineGatoComponents` from `src/shared/lib/modules/component-overrides.ts`, keyed by handle id), which only the client registry imports; lazy `import()` of client components lives there.

## 2. Rules

- Use only keys listed in `EXTENSION_POINTS.md`. A `stable` key changes only with a `gatoFormat` bump and a release note naming the old and new key; an `experimental` key can change in any release, so cover your use of it with a test.
- Name everything you add after your module: contribution, override, hook and subscriber ids, your events, commands and permissions are `<your-module>.<name>`.
- A wrong key fails loudly: `npm run typecheck` rejects it in `defineGatoConfig`, importing the registry throws, and the architecture tests name it. Fix the key; never silence the check.
- Your module's own points (its nav ids, slots, handles, events, commands, permissions) go into `src/features/<x>/extension-points.json` with `stability` and a one-line `description`; then `npx gato generate`. Never edit `EXTENSION_POINTS.md` or `src/extension-points.generated.ts` by hand.
- Server code (Prisma, `getOrgContext()`) stays out of `module.ts`, `slots.ts`, `client-slots.ts`, `components.ts`, src/gato.components.ts and src/gato.config.ts; it belongs in `subscribers.ts`, `command-hooks.ts`, `setup.ts` or `services/`.
- A column for the users table is `defineColumnContribution("users.table.columns", { id, priority, header, cell })` from `@/shared/lib/modules/column-slots`, in `client-slots.ts`. It shows data for the current page only and cannot be sorted, searched or filtered (ADR-114). The cell gets `{ row, organizationId }`. Core has no hook that loads data for all ids of the page: a cell that needs more than `row` loads it itself by `row.id`, so a page makes up to 100 such reads. Keep them small, and check access and `organizationId` on the server.
- A subscriber, hook or setup that touches data filters by the organization it receives, like any other query.
- Subscribers of a disabled module do not run. A `run` subscriber that must (cleanup that ends access) sets `runsWhileModuleDisabled: true`; it must then work without the module's env and without `requireModuleEnabled`. A queued subscriber cannot have the flag.
- A `before` hook and a subscriber of a command run in the organization scope of that command, so the tenant guard refuses a query for another organization and raw SQL. One that looks up all organizations of a user needs `withoutTenantScope(reason, fn)` from `@/shared/lib/tenant-scope`. A refused hook fails the command; a refused subscriber only leaves `Event subscriber failed` in the log, so test its effect (the row), not the success of the command.
- A subscriber of `organizations.member-removed` also runs when the whole account was removed, once per membership. Then the user row is gone: do not write a foreign key to `event.payload.userId`, and do not require the row in a job (`findUnique`, not `findUniqueOrThrow`). `event.actorUserId` is `null` (`npm run admin:remove`) or a global admin who may not be a member of the organization. There may be no session, and a session can belong to another organization, so use `event.organizationId`, never `getOrgContext()`. Several calls can run one after another before the admin gets an answer: put slow work in a `queued` subscriber.
- **Subscribers, audit sinks, log sinks and command hooks must not use Next or React: they also run in the worker** (events a job emits, `jobs.failed`, `trackAudit` in a job, commands a job runs). The same goes for `jobs.ts`, `events.ts`, `setup.ts`, `auth.ts`, `module.ts` and everything they import: no component, `next/*`, `next-intl` or `@/modules.generated`. Put shared logic in a plain `services/` file that both the UI and the subscriber import. The worker build and the architecture test `worker-graph-stays-next-free` name the file that breaks it.
- A job handler has no session: no `getOrgContext()`, `requireModuleAccess()`, `headers()` or `cookies()`. It uses `ctx.organizationId`, calls services that take `organizationId`, and must be safe to run twice (delivery is at least once). Details: https://docs.gatojs.com/modules/jobs.
- An organization job cannot run raw SQL and cannot use `withoutTenantScope`: the tenant guard throws. The one exception for raw SQL is `lockForOrganization(tx, ctx.organizationId, "<x>.<name>")` from `@/shared/lib/tenant-scope`, an advisory lock held until the transaction ends.
- A job that mostly waits for another service, outside a transaction, declares `dbConnections` next to `concurrency` in `defineJobs`: the most Postgres connections its slots hold at once. The worker then keeps all its slots and counts only those connections against `JOBS_DB_POOL_MAX`.
- The idempotency key toward an external API is `ctx.jobId`, never `ctx.attempt`, which changes on every retry.

## Publish an event as a webhook

An organization receives your event through the `webhooks` module only when you publish it. Its payload then becomes a contract with systems you do not control (ADR-106).

1. Check the payload in `src/features/<x>/events.ts`: ids and facts, no secret, no personal data a receiver does not need. A user event (`userEvent(...)`) cannot be published.
2. In `src/features/<x>/extension-points.json` set `"stability": "stable"` and `"webhook": true` on the event.
3. Emit it with `{ tx }` inside the write's transaction, so a crash cannot lose it.
4. Run `npx gato generate`, then `WEBHOOK_SCHEMAS_WRITE=1 npm test -- webhook-schemas-contract`, and commit the changed `webhook-schemas.project.json` (in GatoJS itself: `webhook-schemas.gato.json`).

From then on the payload only grows:

- Allowed: a new optional property, a new enum value. Run the command of step 4 again.
- Refused by the test: removing an event, a property or an enum value, changing a type, a new required property, or making a property required, optional or nullable.
- To retire an event, add `"webhookDeprecated": "<replacement event>"` (or `""`) next to `"webhook": true`; to retire a property, put `.meta({ deprecated: true })` last on its schema. Both are still sent. Remove them in a later release: the write command refuses a breaking change, so delete the entry from the JSON file by hand first. In GatoJS itself, removing a deprecated event or property also needs a higher `gatoFormat` in `gato/gato.json` than in the last release.
- `data` over 48 KB is not sent; the delivery fails as `payload-too-large`.

## Add a mail transport

A transport sends the finished message through one provider. Core has already validated, rendered, queued or not, resolved attachments and redacted; the transport only maps fields to the vendor call.

```ts
export const mailTransport = defineMailTransport({
  id: "postmark",
  async send(message, context) {
    const { ServerClient } = await import("postmark");
    const response = await new ServerClient(env.POSTMARK_TOKEN).sendEmail({ ... });
    return { id: response.MessageID };
  },
});
```

- `id` matches `^[a-z][a-z0-9-]{1,31}$`; `smtp` and `console` are reserved. Operators set `MAIL_PROVIDER=<id>`; an unknown id fails at startup.
- Put the transport in a project module (`projectModules`) with `src/features/<x>/mail-transport.ts` and `env.ts`; run `npx gato generate`. The variables are validated in `env.ts` (`requiredForProvider("MAIL_PROVIDER", "<id>", [...])`); name secrets `*_API_KEY`, `*_TOKEN` or `*_SECRET` so logs mask them.
- `detectFrom` is the variable that selects the transport when `MAIL_PROVIDER` is unset (SMTP still wins).
- `context` carries `sensitive` (turn off click and open tracking), `idempotencyKey`, `attempt`, `signal` and `templateId`. Pass the signal to the vendor call: a direct send aborts it after 30 seconds, a queued send passes the job's signal.
- `mail-ses` cannot honour `sensitive`: SES has no per-message tracking switch. Keep click and open tracking off on the SES configuration set (`SES_CONFIGURATION_SET`), or SES rewrites the links in password reset and sign-in mail.
- Throw `MailTransportError` with `permanent: true` for rejected recipients, bad credentials or a refused payload; any other error is retried on the queued path.
- Load the vendor SDK inside `send`. For a provider that wants raw MIME, `buildRawMailMessage` from `@/shared/lib/mail` builds it; `formatSender` from the same entry point turns `message.from` into a `From` header value.
- Test the field mapping with `mailTransportMessage()` and the whole path with `useMailTransport(transport)` from `@/shared/lib/mail/testing`. The `mail-ses` module's tests are the model.

## Group the menu

When the sidebar gets long, put entries in a group. A person opens it with a click:

```ts
export default defineGatoConfig({
  navGroups: {
    settings: {
      label: { en: "Settings" },
      icon: "settings",
      order: 90,
      items: ["users.list", "audit-logs.list"],
    },
  },
});
```

- `items` are the ids in the "Nav items" section of `EXTENSION_POINTS.md`, shown in this order. An entry of your own module needs an `id` in the `nav` of its `module.ts`. An entry can be in one group only.
- `label` has a text for every locale in `.gato/state.json` `locales`. `order` places the group among the entries outside groups.
- `icon` is a [lucide](https://lucide.dev/icons) name, written as a string in this file. Run `npx gato generate` after you add or change it; a wrong name stops the command.
- A person sees only the entries they may open, and no empty group. A group protects nothing: the pages check access themselves.
- Groups are closed at the start, except the one with the current page. The browser remembers what the person opened, in the cookie `sidebar`. If your privacy page is your own, add that cookie to it.

## Add an organization role

A custom organization role is a built-in base (`member` or `admin`) plus permission grants, declared in `src/gato.config.ts` (ADR-108):

```ts
export default defineGatoConfig({
  organizationRoles: {
    accountant: {
      base: "member",
      label: { en: "Accountant" },
      permissions: ["invoices.view", "invoices.issue"],
    },
  },
});
```

- Name: `^[a-z][a-z0-9-]{0,31}$`, not `owner`, `admin`, `member`, `user` or `superadmin`; at most 20 roles. `ownerOnly: true` lets only an owner (or a global admin) assign the role.
- `label` has one entry per locale in `.gato/state.json` `locales` (a new project has only `en`) and no other; a missing or extra locale fails at startup.
- `permissions` are keys a module declares (`<resource>.<action>`, listed in the "Permissions" section of `EXTENSION_POINTS.md`). Your own keys go into your module's `defineModule({ permissions })`. A built-in role's grants change only under `modules.<module>.permissions`, and module access lists (`roles`, `multiOrgRoles`) take built-in roles only: a custom role passes them through its base.
- Pages: `await requirePermission("invoices.issue")` from `@/shared/lib/auth/require-permission` (module access, then the permission; `notFound()` when denied).
- Actions and commands: `defineCommand({ permission: "invoices.issue" })`, or `const context = await checkPermission(key)` from `@/shared/lib/auth/require-permission` (`null` when denied) or `can(context, key)` from `@/shared/lib/auth/permissions`, then return `failure("<module>.<code>")` with an i18n message. Never call `notFound()` in a server action. `assertServiceModeConfirmed` still runs before Prisma.
- `requirePermission` doesn't replace `requireModuleEnabled(key)` at a module's route handlers and actions that skip `requireModuleAccess`.
- Never compare `memberRole` (or `orgRole`) with a role name in code; ask `can(context, key)`, so a role you add later works without a code change.
- Nothing invites as or changes a role to `owner`. Every path that invites or changes a member's role decides with `decideRoleAssignment` (`src/shared/lib/auth/role-assignment.ts`) and pickers list `assignableRoles(...)`; don't write `member.role` around them.
- Removing a role: reassign its members first. A stored role that is no longer declared acts as `member` and logs `ORGANIZATION_ROLE_UNKNOWN`; a pending invitation with it joins as `member`.

## Feature flags

With the module `feature-flags` a feature lists its flags in `src/features/<x>/flags.ts`:

```ts
import { defineFlag } from "@/features/feature-flags/api";

export const aiSummary = defineFlag({
  key: "<x>.ai-summary",
  label: { en: "AI summary" },
  default: false,
  removeBy: "2027-06-30",
});

export const flags = [aiSummary];
```

- Run `npx gato generate`, then ask on the server: `await isFlagEnabled(aiSummary, context.organizationId)`. `null` asks about the whole
  app. It also works in a job.
- A flag has `removeBy` (a day, written as text) or `permanent` (the reason). After that day `npx gato doctor` asks to remove it.
- A global admin changes values on `/admin/flags`. Other servers see a change within 10 seconds.
- When the database does not answer, a flag keeps its last known value for 5 minutes, then takes `default`. Choose a `default` that is safe.
- A flag is not a permission: a server action checks permissions as usual. A client component gets the answer as a prop.
- In tests: `setFlagsForTest({ "<x>.ai-summary": true })` from `@/features/feature-flags/testing`.
- The Flags tab of the dev console shows which value won and which flags a request asked about.

## Dev console tabs

A module adds a tab to the development console from `src/features/<x>/devtools.ts`:
`export const devtoolsTabs = [defineDevtoolsTab({ id: "<x>.<name>", priority, label, labelKey?, kinds: ["<x>.<kind>"], component: () => import("./devtools/<name>-tab") })]`
(`defineDevtoolsTab` is in `@/features/devtools/contracts/devtools-tabs`). The component is a `"use client"` file with a default export
taking `{ entries, snapshot }`. Record with `devtoolsProbe.record("<x>.<kind>", () => data)` from `@/shared/lib/devtools/probe`
(`useDevtoolsRecordOnce` in client code); it does nothing without a console and a throw in the builder never reaches your code. Then
`npx gato generate` writes `src/devtools.generated.ts`.

- Ids and kinds start with the module key; a wrong prefix, a duplicate id or a tab with no kinds fails the registry.
- Put the tab in `devtools.ts`, never in `client-slots.ts`: the client registry ships to production, `devtools.ts` is imported only
  by the generated file that the production build replaces with a stub.
- Record only what a developer needs; the sink redacts secrets by key and value but does not know your data.
- The point is `experimental`; the catalog is the "Dev console tabs" section of `EXTENSION_POINTS.md`.

## Declare a tool for AI assistants (MCP)

A module declares read-only tools in `src/features/<x>/mcp-tools.ts`. The optional `mcp` module serves them to AI apps:
`npx gato add mcp`. Without it a declaration is checked and listed, but nothing calls it. Tools that change data do not exist yet.

Start with `npx gato new mcp-tool <x> <name>`: it writes the tool, a query with the organization filter and the `extension-points.json` entry, then runs `gato generate`.
`--kind get` reads one record by id, `--query <name>` uses a query you already have, `--permission <key>` limits who may use the tool.
Then edit the title, the description and the fields. The result looks like this:

```ts
import { z } from "zod";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import { listQuery } from "./services/queries/list-query";

export const mcpTools = defineMcpTools("invoices", {
  "invoices.list": defineQueryTool({
    title: "List invoices",
    description:
      "Lists the invoices of the organization, newest first. When hasMore is true, add the number of returned items to offset to read on.",
    input: z.object({
      limit: z.number().int().min(1).max(100).default(50),
      offset: z.number().int().min(0).max(10_000).default(0),
    }),
    output: z.object({
      items: z.array(z.object({ id: z.string(), number: z.string() })),
      hasMore: z.boolean(),
    }),
    permission: "invoices.view",
    run: async ({ limit, offset }) => {
      const rows = await listQuery(limit + 1, offset);
      return {
        items: rows.slice(0, limit).map(({ id, number }) => ({ id, number })),
        hasMore: rows.length > limit,
      };
    },
  }),
});
```

- `run` calls a normal query that takes the organization from its guard and filters by `organizationId`. The organization is never an input, and there is no session to read.
- `permission` hides the tool from people without it; the module must declare the key. The query needs its own guard too: `requirePermission("invoices.view")` instead of `requireModuleAccess("invoices")`.
- The key is `<module>.<name>` (`a-z`, `0-9`, `-`; at most 64 characters); AI apps see `invoices_list`. The input is a plain `z.object()` without a credential field (`token`, `apiKey`, `password`, `cookie` and similar names).
- `output` is a required `z.object()`, and only its fields leave the app: no secrets, storage keys, signed links or emails of other people. Use types that JSON has (`z.iso.datetime()` and `toISOString()`, not `z.date()`).
- A result has at most 50,000 characters of JSON. A longer one has its largest top-level list halved, with `truncated: true` and `hasMore: true`; one row over the limit fails the call.
- The caller reads the text of a `codedError("invoices.<code>")`, from `errors` in the module's messages. Any other error becomes "The operation failed" with a reference to the log. A record that is missing or belongs to another organization is `null`, not an error.
- Tests: a unit test of the input, the permission and the fields, and an isolation test that calls the tool with `callAs` from `src/shared/lib/mcp-tools/__tests__/tool-caller-fixture.ts`.
- Without the scaffold, add each key under `mcpTools` in the module's `extension-points.json`; `npx gato generate` writes `src/mcp-tools.generated.ts`. A wrong declaration fails the project's tests.
- Never import `mcp-tools.ts` yourself: it must stay out of the worker and the client bundle.

## Import data from another app

An import is a script, not a page (ADR-120). Write the steps in your module, for example in src/features/requests/services/old-app-import.ts:

```ts
import {
  defineImport,
  defineImportStep,
} from "@/shared/lib/import/define-import";
import { oldRequestSchema } from "../contracts/old-request.schemas";

export const requestsImport = defineImport({
  key: "old-app",
  steps: [
    defineImportStep({
      name: "requests",
      row: oldRequestSchema,
      write: async (tx, row, ctx) => {
        const id = ctx.id("request", row.id);
        const { organizationId } = ctx;
        const existing = await tx.request.findFirst({
          where: { id, organizationId },
          select: { id: true },
        });
        if (existing) {
          return "skipped";
        }
        await tx.request.create({
          data: {
            id,
            organizationId,
            title: row.title,
            createdById: ctx.userId(row.authorId),
            createdAt: row.createdAt,
          },
        });
        return "created";
      },
    }),
  ],
});
```

Then a script, for example scripts/import-old-app.ts:

```ts
import dotenv from "dotenv";

dotenv.config({ path: [".env.local", ".env"], quiet: true });

async function main(): Promise<void> {
  const { importCommand } = await import("./lib/import-cli");
  const { requestsImport } =
    await import("@/features/requests/services/old-app-import");
  const { readOldRequests } = await import("./read-old-requests");
  const { prisma } = await import("@/shared/lib/prisma");
  try {
    process.exitCode = await importCommand(process.argv.slice(2), {
      definition: requestsImport,
      readRows: async () => ({ requests: await readOldRequests() }),
      log: (line) => process.stdout.write(`${line}\n`),
      error: (line) => process.stderr.write(`${line}\n`),
    });
  } finally {
    await prisma.$disconnect();
  }
}

void main();
```

- Run it with `npx tsx`, `--organization <id>` and `--actor <user id>` (an owner or administrator of that organization). Without `--apply` it is a dry run: it saves nothing and prints the counts, the bad rows and the address of the database that the client uses. `--apply` needs `--target <host>:<port>/<database>`, equal to that address.
- `readRows` returns an object: the name of a step and its rows. Two rows of one step with the same `id` are a problem. Steps run in their order in `steps`, so a parent goes before its children, and `ctx.id("request", row.requestId)` gives the id of the parent.
- Return `"skipped"` for a row that exists. After an error correct the source and run the script again: saved rows stay and are skipped.
- **An archivable model** (it has `archivedAt`): add `archivedAt: anyArchiveState` from `@/shared/lib/archive/archive-state` to the `where` of `existing`. Without it the step does not see an archived record, creates it again and stops with `P2002`. For a record that was archived in the old app write `archivedAt`, `archivedById` and `archiveReason` in `create`, with the same time for a parent and its children: `runArchive` and `runRestore` throw in an import.
- `ctx.userId(oldId)` reads the JSON file of `--users` (old id to user id). An unknown person is `null` and counted as `unknownAuthors`.
- Write only through `tx`. A file with `defineImport` or `defineImportStep` must not import `@/shared/lib/prisma`; the architecture test `import-steps-write-through-tx` names it.
- A step runs under the rules of an organization job: no other organization, no User rows, no raw SQL.
- `sendEmail`, `enqueueJob` and `ctx.job.enqueue` throw. Events reach no subscriber and no webhook. Audit entries are written after the row is saved. Nothing stops a `fetch` to another service, so do not call one.
- The report has no values of rows. Set `createdAt` and `updatedAt` from the source, and sort lists by `createdAt`, because imported ids are not ordered by time.
- Run the whole import on a copy of the database before the real day.

## Save, open and delete a file from server code

`@/features/uploads/api` (`uploads` module) works in a command, a job, an import step and an `apiKeyRoute` handler. The first argument is the context you already have: from `getOrgContext()`, the `ctx` of an organization job, `ctx.job` in an import step, or the API key context.

A query of your own that reads `Upload` (its name or size) uses `uploadScope` from the same file: `uploadScope.where(context, { organizationId, ...filters })` for a person, `...uploadScope.every("<reason>")` in a job.

In a route, `context` is that first argument and `request` is the request:

```ts
import { saveUpload } from "@/features/uploads/api";

const saved = await saveUpload(
  context,
  { purpose: "invoice-pdf", fileName: "invoice.pdf", content: pdf },
  { signal: request.signal },
);
if (!saved.ok) {
  return Response.json({ error: saved.code }, { status: 422 });
}
```

With a transaction, for example in a command, the file and your record are saved together:

```ts
const saved = await prisma.$transaction(async (tx) => {
  const file = await saveUpload(context, input, { tx });
  if (!file.ok) {
    throw codedError(file.code);
  }
  await tx.invoice.create({
    data: { organizationId, number, uploadId: file.upload.id },
  });
  return file;
});
await saved.afterCommit();
```

In an import step (`write: async (tx, row, ctx) => …`) the runner owns the transaction, so `afterCommit()` is called in the step, and its work waits for the commit:

```ts
const file = await saveUpload(
  ctx.job,
  { id: ctx.id("file", row.id), purpose: "invoice-pdf", fileName, content },
  { tx },
);
if (!file.ok) {
  if (file.code === "uploads.exists") {
    return "skipped";
  }
  throw codedError(file.code);
}
await file.afterCommit();
return "created";
```

- **The functions check no permissions.** Check them first. The organization comes only from the context, never from input; `openUpload(ctx, id)` and `deleteUpload(ctx, id)` answer `uploads.not-found` for a file of another organization.
- `content` is a `Uint8Array` or `{ stream, size }` with the exact size. The purpose is declared in `uploadPurposes` of your `module.ts`; its size and type rules hold for the real bytes. A refusal is `{ ok: false, code }`, and the stream is cancelled.
- **A file with its own rule of access** (an issued document, a result, a payslip): `visibility: "server"` in the purpose. `/api/uploads/<id>` answers 404 for everybody, the upload routes refuse the purpose, and the list, `uploads.delete` and the MCP tools do not see the file. Give it out with your own route: check the record first, then `openUpload`. The `url` in the answer of `saveUpload` does not work for it. The value is saved with each file, so a purpose changed to `"server"` later does not close the files saved before.
- **Without `tx`** the file is written first and the row after it, in a short transaction. The event and the audit entry are done when the call returns. Use this for slow content, such as the body of a request or a download. To link the file to a record, write the record next, and call `deleteUpload` when that fails.
- **The process stops half-way** (without `tx`). Between the file and its row in `uploads`: the daily cleanup removes the file, as below. Between that row and your record: the file has a row, so the cleanup never removes it, and it stays until somebody calls `deleteUpload`. Use `{ tx }` when that must not happen, or save with your own `id`, so that a retry finds the file (`uploads.exists`) and only writes the record.
- **With `{ tx }`** the row belongs to your transaction. Call `await saved.afterCommit()` after the commit, never before it; only in an import step call it inside the step. The transaction holds a database connection during the whole write and Prisma ends it after 5 seconds by default, so pass only small content that is already in memory. An error is thrown when the row cannot be written: let it roll back the transaction.
- **`afterCommit()` forgotten**: no event for ordinary subscribers and no audit entry. After `deleteUpload` the file also stays in the storage until the daily cleanup. It is a schedule of the `jobs` module, and it removes files that have no row and are older than 24 hours, for the purposes that a module still declares. After a rollback do not call it: a saved file is left to the same cleanup, a deleted one stays with its row.
- `signal` stops a save: the promise rejects with `signal.reason`, and no row and no file stay. In a job the signal of the job counts too, so a timeout ends the save. A stop that comes while the row is being written is too late. A stream stops at once; a write of bytes or of a resized image ends first, and then the promise rejects.
- `id` (a UUID) is for imports and retries: `ctx.id("file", row.id)`. A taken id gives `uploads.exists`. Of two saves at the same moment the one that finishes first wins. A save waits while another open transaction has the same id, for up to 30 seconds, and can then answer `uploads.storage-failed`; a retry with the same id answers `uploads.exists` when the other one was committed. Read the storage key from the row, never build it from the id. Do not replace a public file under its old id: browsers keep `/api/uploads/<id>` for a year.
- A purpose with `resizeImage` gives `uploads.resize-unavailable` in the worker, because the worker has no `sharp`. Save such images in the app or in a script.
- `openUpload` throws when the storage does not answer. It does not see a row of a transaction that is still open.

## Change a message or email text

Override copy from `src/gato.messages.ts`, a project file the server and the worker both import (plain data, no React):

```ts
import { defineMessageOverrides } from "@/i18n/message-overrides";

export default defineMessageOverrides({
  en: {
    auth: {
      "sign-in-title": "Welcome back",
      emails: { "password-reset": { subject: "Reset your password" } },
    },
  },
});
```

- Keys are the paths in `src/app/messages/<locale>.json` and `src/features/<module>/i18n/<locale>.json` (locales: `.gato/state.json` `locales`; GatoJS itself: `pl` and `en`); email copy is under `<module>.emails.<name>` (for example `auth.emails.password-reset.subject`, and `auth.emails.password-reset.intro` for the body). The list of keys is the "Messages" section of `EXTENSION_POINTS.md`; a typo fails `npm run typecheck`, and editors autocomplete the keys.
- Values are ICU messages. An override may use only the placeholders and rich-text tags the original has; quote a literal apostrophe or brace with ICU quoting (`'{'`, `''`). A wrong key, locale, placeholder or syntax fails when messages load; a subject must not contain a line break.
- Overrides of a module you disabled are ignored, not an error.
- Never eject a JSON message file to change copy: an eject turns every later `gato update` into a three-way merge. A key renamed or removed by a GatoJS release is listed under "Message keys" in its release note and shows up as a `tsc` error in this file.
- A replacement email (`overrideEmail`) gets the same copy through `t(key)` in its context.

## 3. None fits: eject and ask for a point

1. Check again: search `EXTENSION_POINTS.md` for the module, and read the module's docs on https://docs.gatojs.com.
2. Tell the user that no extension point covers the change and that ejecting makes the file theirs: `npx gato update` then merges it three-way instead of replacing it.
3. With their agreement: `npx gato eject <file> --reason "<what the project needs and why no point fits>"`, then make the smallest change. `npx gato doctor --files` lists ejected and modified Gato files.
4. Draft an issue for `webamigos/gatojs`, titled `Extension point: <what>`: the behaviour the project needs, the ejected file and lines, the kind (slot, handle, event, command hook, config) and the key you would expect (`<module>.<name>`). Show the draft; file it only when the user says so.

Generated files (`src/modules.generated.ts`, `src/modules.client.generated.ts`, `src/extension-points.generated.ts`, `EXTENSION_POINTS.md`) and `gato:*` regions are never edited or ejected: change the manifest or the module files and run `npx gato generate`.
