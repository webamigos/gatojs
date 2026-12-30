# AGENTS.md

`CLAUDE.md` holds the hard rules and imports this file; keep the two consistent.
Read `AGENTS.project.md` first when it exists: project rules there win over generic advice, never over the hard rules.

## What this is

A Next.js app assembled from **GatoJS**: the core (auth, organizations, users, account, dashboard)
plus modules.

**Core and module code comes from GatoJS (`.gato/state.json`); send general fixes to the `webamigos/gatojs` repo as a PR.**
Make project-specific changes locally.

GatoJS documentation: https://docs.gatojs.com. It describes the latest version; the project's is in `.gato/state.json`.

## Priorities

correctness → maintainability → readability → consistency → performance → delivery speed.

## Task Router

Skills live in `.agents/skills/` (see "Agent tools").

| Task | Where to look |
| --- | --- |
| Changing GatoJS behaviour (hide, replace, react, block) | `EXTENSION_POINTS.md`; skill `gato-extend` (`.agents/skills/gato-extend/SKILL.md`); never edit a Gato file without `npx gato eject` |
| New feature or module | `npx gato new feature <x>` (then `model, query, command, page, mcp-tool, workflow`; `--dry-run` previews); skill `gato-new-module`; `projectModules` in `.gato/state.json`; https://docs.gatojs.com/guides/build-a-feature, https://docs.gatojs.com/guides/finish-a-feature |
| Data about a user (profile, per-member facts) | skill `gato-new-module`, section "Extending the user"; own a model keyed by `userId`, never write `User` outside users/auth/admin scripts (`only-owners-write-the-user-model.test.ts`) |
| Query or command on organization data | `src/shared/lib/auth/org-context.ts`; "Data and organizations" below; https://docs.gatojs.com/concepts/organizations |
| Cross-organization read | `withoutTenantScope(reason, fn)` from `src/shared/lib/tenant-scope/`, only with a reason; https://docs.gatojs.com/concepts/organizations |
| Service mode | `src/shared/lib/auth/service-mode.ts`, `src/shared/components/service-mode/use-service-mode-action.tsx`; https://docs.gatojs.com/concepts/superadmin-and-service-mode |
| Auth and roles | `src/shared/lib/auth/`; https://docs.gatojs.com/concepts/auth-and-roles |
| Custom organization roles and permissions | `organizationRoles` in `src/gato.config.ts`; `src/shared/lib/auth/role-catalog.ts`, `role-assignment.ts`, `require-permission.ts`; skill `gato-extend` |
| Auth customization (slots, sign-up fields, social providers, auth settings) | `auth` in `src/gato.config.ts` (password, `password.enabled`, `magicLink`, `twoFactor`, session, `emailVerification`, `socialProviders`; secrets in env `AUTH_<ID>_CLIENT_ID`/`_SECRET`); `src/features/<x>/signup.ts` (`defineSignupFields`) and `signup.server.ts` (`defineSignupHandler`); slots and form handles: skill `gato-extend` |
| Prisma migration | `prisma/schema/`; https://docs.gatojs.com/guides/database-and-migrations |
| Environment variable | `packages/env/` (`@gatojs/env`: core schema, `httpUrl()`, `blankAsUndefined()`, `allOrNone`, `requiredForProvider`; `TARGET_ENV` in `packages/env/src/target-env.ts`: where the app runs, unset derives from `NODE_ENV`, production and staging rules key on it), `src/env.ts` (`import { env } from "@/env"`), `src/features/<x>/env.ts`, `.env.example`; https://docs.gatojs.com/configuration/environment-variables |
| i18n | `src/app/messages/`, `src/features/<x>/i18n/`; project locales: `gato locales` (`locales`, `defaultLocale` in `.gato/state.json`); command errors are codes (`failure(code)`, `codedError(code)`) with `errors` messages, never literals; https://docs.gatojs.com/guides/i18n |
| Mail | `src/shared/lib/mail/` (`sendEmail`, `defineEmail`, `src/features/<x>/emails/`, `@/shared/lib/mail/testing`); a new provider is a transport: `mail-transport.ts` (`defineMailTransport`, `MAIL_PROVIDER=<id>`), see skill `gato-extend`; modules `mail-resend`, `mail-ses`; https://docs.gatojs.com/guides/email |
| Files (`uploads` module) | https://docs.gatojs.com/modules/uploads |
| API keys (`api-keys` module), an endpoint for a key | `apiKeyRoute`; skill `gato-new-module`, section "An endpoint for an API key"; https://docs.gatojs.com/modules/api-keys |
| Business record: status, number, archive (`workflows`, `numbering`) | skill `gato-new-module`: "A record with a status", "A document number", "A record that can be archived"; change status only via the module; https://docs.gatojs.com/modules/workflows, https://docs.gatojs.com/modules/numbering |
| Audit log | `trackAudit` in `src/shared/lib/audit.ts`; `audit-logs` module: https://docs.gatojs.com/modules/audit-logs |
| Background jobs, schedules, queued subscribers, the worker, `/admin/jobs` (`jobs` module) | `jobs.ts` in `src/features/<x>/` (`defineJobs`, `defineSchedules`) and `enqueueJob` from `src/shared/lib/jobs/`; skill `gato-extend`; https://docs.gatojs.com/modules/jobs. **Subscribers, audit sinks and command hooks must not use Next or React: they also run in the worker** (the worker build and an architecture test name the offending file); a job has no session, so no `getOrgContext()` in a handler |
| Outbound webhooks (`webhooks` module), calling an address a user supplied | module code in src/features/webhooks/; core: `src/shared/lib/outbound/` (`safeFetch`, never `fetch`), `src/shared/lib/signing/`; publish an event: skill `gato-extend`; https://docs.gatojs.com/modules/webhooks |
| Call an external backend service | `src/shared/lib/external-services/` (`defineExternalService`, tests: `fakeExternalService`); https://docs.gatojs.com/guides/external-backend |
| Dates and timezone | `src/shared/lib/timezone/` (`formatDateTime`, `resolveTimezone`); `context.timezone` from `getOrgContext()`, `ctx.timezone` in a job; show and compute dates in the organization's timezone, never the server's; a day without an hour is a text `YYYY-MM-DD` |
| A select with search, a date field, a date range filter | `src/shared/components/fields/`; skill `gato-new-module`, section "A select and a date" |
| See what a request did (commands, events, SQL, tenant-scope refusals) | the dev console, development only (`src/features/devtools/`, `GATO_DEVTOOLS=false` turns it off); a module tab: skill `gato-extend` (`devtools.ts`, `defineDevtoolsTab`) |
| Project settings (name, metadata, home path, headers, next.config, font, user menu) | `src/gato.config.ts` (`app`, `security.csp` with origins per directive, `security.outbound`: `allowedHosts`, `allowPrivateNetworks` for user-supplied addresses), `src/gato.proxy.ts` (`defineProxyHooks` before/after), `src/gato.next.ts`, `src/gato.fonts.ts`; skill `gato-extend` |
| Generated files, `gato` CLI | `npx gato generate`; https://docs.gatojs.com/concepts/module-registry, https://docs.gatojs.com/cli/overview |
| Dependency upgrade | skill `gato-upgrade-dependency` |
| Spec or plan for a feature | skills `gato-spec` (`.agents/skills/gato-spec/SKILL.md`), `gato-plan` (`.agents/skills/gato-plan/SKILL.md`); documents go to docs/specs/ and docs/plans/ in the project |
| Plan task to pull request | skill `gato-ship` (`.agents/skills/gato-ship/SKILL.md`); one task, one branch, one PR; a human squash-merges it |
| Task with tests (feature, fix, module) | skill `gato-task` (`.agents/skills/gato-task/SKILL.md`); without skills: "Running a task" below |
| Tests and mutations | "Tests" below; `.claude/agents/test-writer.md`, `.claude/agents/test-reviewer.md`, `mutation-gate.json` (the repository's list; projects use `mutation-gate.project.json`); https://docs.gatojs.com/guides/testing, https://docs.gatojs.com/guides/ai-agents |
| Screenshots of new UI for a PR / visual check | skill `gato-ui-screenshots` (`.agents/skills/gato-ui-screenshots/SKILL.md`); light and dark, desktop and mobile, posted to the PR through the `ui-screenshots` branch |
| Reviewing a change | skill `gato-code-review` (`.agents/skills/gato-code-review/SKILL.md`, plain Markdown); CodeRabbit is optional, not a gate |
| Security review of a change or of the project | skill `gato-security-review` (`.agents/skills/gato-security-review/SKILL.md`); read-only; run by gato-ship when the diff touches a sensitive area |

## Commands

Run `npm install` first: without it `npx gato` downloads a stranger's package.

```bash
npm run verify               # gate: lint → typecheck → test → build → hook tests → doctor --files
npm run dev                  # dev server (port 3000)
npm run dev:local            # full local stack in its own Compose project on free ports
npm run build                # production build (output: standalone)
npm test                     # Vitest; projects skip unchanged GatoJS (all: test:all)
npm run test:e2e             # build + Playwright (needs docker compose up -d)
npm run test:integration     # on Postgres (all: test:integration:all)
npm run test:mutation        # Stryker on logic (incremental)
npm run test:mutation:integration   # Stryker under the integration tests (needs the database)
npm run test:mutation:gate   # critical-file gate (mutation-gate.json)
npm run test:mutation:task -- src/a.ts,src/b.ts   # mutations only in the task's changed lines (--all-lines, --split <n>, --checkers typescript, --no-gate)
npm run task:mode            # prints the task mode: light or strict
npm run task:guard -- --base <tests-commit>   # exits 1 when a test file changed since the tests commit
npm run admin:create -- --email <email>   # first admin + first organization
npm run admin:remove -- --email <email> [--yes]   # retire an account (server access, no actor)
npm run admin:reset-two-factor -- --email <email> [--yes]   # lost phone: second factor off
npx gato doctor --agents     # agent setup: hooks, phase file, skill links, AGENTS.md size
npx gato generate            # refresh generated files and .claude/skills links
npx gato new <kind> <args>   # scaffold a feature, model, query, command or page (--dry-run, --json)
npx gato skills link         # only .claude/skills links
npx gato update <version>    # move to a newer GatoJS version
npx prisma migrate dev --name <name>     # new migration
```

## Agent tools

- Project skills live in `.agents/skills/<name>/SKILL.md`, the one copy every agent reads (Codex and Cursor read
  `.agents/skills`). Add your own skills there too.
- Claude Code reads only `.claude/skills/`, so `npx gato generate`, `npx gato skills link` and `postinstall`
  create `.claude/skills/<name>` as a link to `.agents/skills/<name>`.
  The links are git-ignored. A real directory there is never overwritten: the command warns.
  On a clone without an install, the `SessionStart` hook runs the link step.
- Hooks (`.claude/hooks/`) and the test subagents (`.claude/agents/`) work only in Claude Code. Other agents follow the
  same rules themselves: while `.gato/phase` says `implement`, don't edit `__tests__/`, `*.test.*`, `*.spec.*` or `e2e/`;
  no comments in code (rules below); never edit a Gato file or a generated file (`npx gato doctor --files`, part of
  `npm run verify`, reports a changed Gato file); run `test-writer` and `test-reviewer` as separate sessions with the
  agent file as the prompt.

## Hard rules

### Data and organizations

- **Queries on domain data always go through `getOrgContext()` and an `organizationId` filter.**
  `getOrgContext()` (`src/shared/lib/auth/org-context.ts`) returns `{ userId, organizationId, orgRole, userRole, serviceMode }`
  from the session and throws `NoOrganizationError` when the user has no active organization. Prisma does not filter
  automatically: every domain query filters explicitly, or a runtime guard (`src/shared/lib/tenant-scope/`) throws
  `TenantScopeError`. In a request's organization scope it also refuses another organization's id, also in nested reads
  and writes and on `Member`/`Invitation`, and raw SQL. `runCommand` and `getOrgContext()` in a page set the scope.
- **A route handler or hand-written server action (also one inside a page) sets the scope itself:** take the context
  (`getOrgContext()`, `checkPermission(key)`, `null` = denied), confirm service mode for a write, then do all the work
  in one `runInRequestOrganization(context, async () => …)` from `@/shared/lib/tenant-scope`. A test finds a missing
  wrapper, not a query on a branch outside it.
- **An endpoint for an API key is an `apiKeyRoute`** under `/api/v1`: it checks the module, key, scope and limits, sets the
  organization scope and writes the call log. Never call `authenticateApiKey` in a route. `operation` is a string literal;
  never log the key, URL or body. A test finds a missing wrapper.
- A deliberate cross-organization read and raw SQL go only in `withoutTenantScope(reason, fn)`; filter the SQL by
  `organizationId` yourself. An organization job has no such exit.
- `security.requestTenantGuard` in `src/gato.config.ts`: `"error"` refuses, `"warn"` (or no key) only logs the scope's rules.
- Module pages are protected by `requireModuleAccess(key)` (`src/shared/lib/auth/require-module-access.ts`), which reads
  the module registry. Hiding a navigation entry is not protection.
- A module's route handler or server action that doesn't call `requireModuleAccess` starts with `isModuleEnabled(key)`
  (route: `404`) or `requireModuleEnabled(key)` (`src/shared/lib/modules/require-module-enabled.ts`); a test checks it.
- Every server action checks permissions itself (it is a POST endpoint outside the page layout).
- Self commands (`access: "self"`) act on the signed-in user's own account, are not organization data and have no
  service-mode confirmation; the UI calls them directly, not through `useServiceModeAction().run`.
- **Commands on organization data confirm service mode.** The contract:
  - signature `(input: unknown, confirmation?: unknown)`;
  - right after `getOrgContext()` or `requireModuleAccess()`, call
    `assertServiceModeConfirmed(context, confirmation)` (`src/shared/lib/auth/service-mode.ts`), before the first
    Prisma access;
  - or return `runCommand(command, input, confirmation)` for a `defineCommand` command (`src/shared/lib/commands/`):
    it runs the guards, the confirmation and other modules' `before` hooks in a fixed order;
  - in service mode (`serviceMode: true`) without the confirmation `{ serviceModeConfirmed: true, organizationId }`
    of the active organization, the command returns `core.service-mode-confirmation-required`;
    outside service mode only a missing confirmation or a confirmation of the active organization passes (a stale tab after switching organizations gets an error);
  - the UI calls the command through `useServiceModeAction().run(command, input)`
    (`src/shared/components/service-mode/use-service-mode-action.tsx`) and renders the returned `dialog`;
    after "Cancel", `run` returns `null`. A write outside a server action (`fetch` to a route handler) takes the
    confirmation from the same hook's `requestConfirmation()` and passes it to the server; `null` means "Cancel". Modules
    don't write their own dialog. A command called from the UI directly in service mode fails, and no test catches that.

### No comments in code

- No comments in `.ts/.tsx/.js/.jsx/.mjs/.cjs/.mts/.cts` files. Code explains itself through names.
- Allowed only: `// WHY: …` (max 3 lines) for a non-obvious reason, and tool directives
  (`@ts-expect-error`, `eslint-disable…`, `@vitest-environment`, `prettier-ignore`, shebang).
- The `.claude/hooks/block-comments.mjs` hook (PreToolUse on `Edit|Write`) blocks other comments.

### Modules and generated files

- A module does not edit core files. The only joining points: the generated files `src/modules.generated.ts`,
  `src/modules.client.generated.ts`, `src/modules.data.generated.ts`, `src/server-registry.generated.ts`
  (worker-safe: no Next.js or React imports) and marker regions:
  - `prisma/schema/auth.prisma`, `prisma/schema/organizations.prisma`: `// gato:relations:start/end`
  - `.env.example`: `# gato:modules:start/end`
  - `docker-compose.yml`: `# gato:services:start/end`
  - `docker-compose.selfhost.yml`: `# gato:services:start/end`
  - `.env.selfhost.example`: `# gato:modules:start/end`
  - `.github/workflows/ci.yml`, `.github/workflows/mutation.yml`: `# gato:ci-integration:start/end`
  - `Dockerfile`, `docker/worker.Dockerfile`: `# gato:workspaces:start/end`
- Gato files (a content hash in `modules.*.files` of `.gato/state.json`) are protected: use an extension point from
  `EXTENSION_POINTS.md`, or `npx gato eject <file> --reason "<why>"`. The `.claude/hooks/protect-gato-files.mjs`
  hook blocks edits of one and of generated files.
- Don't edit generated files or regions by hand. Run `npx gato generate`. CI checks that `generate` leaves no diff.
- Features written in the project (not from GatoJS) have an entry in `projectModules` in `.gato/state.json`: just a
  `manifest` (with `src/features/<x>/**` in `files`), no version or hashes. `gato generate` registers them after the GatoJS
  modules; `gato state sync` leaves them alone. Core tests compare the registry with core modules only (`src/test/core-modules.ts`),
  so a new feature doesn't require changing core files.
- Every module: `src/features/<x>/module.ts` with `export default defineModule({...})`; optionally `env.ts`
  (`envSchema`), `auth.ts` (`authPlugin`), `auth-client.ts` (`authClientPlugin`), `i18n/{pl,en}.json`.

### Structure

```
src/features/<x>/
├── components/          React + __tests__/
├── contracts/           types and Zod schemas (*.types.ts, *.schemas.ts)
└── services/
    ├── commands/        writes: "use server", return OperationResult<T>
    └── queries/         reads
src/shared/{lib,components,utils,types,config}
src/components/ui        shadcn (base-ui)
src/app/[locale]/(auth|app)
```

- Business logic doesn't go into components, `page.tsx`, `layout.tsx` or route handlers.
- Prisma only in commands/queries/services, never in the UI.
- Validate every external input with Zod; schemas live in `contracts/`.
- Server actions: validation → authorization → service call; they return `OperationResult<T>`
  and handle errors through `handleCommandError()`.
- Look for an existing implementation first. Don't introduce new patterns without a need.
- No nested ternaries (`no-nested-ternary`), no silent `catch {}`, no `any`.
- Set an error class's `name` as a string: a field `name = "KeyLimitError"` or `this.name = "KeyLimitError"` as a separate
  constructor statement (not inside an `if` or a function). ESLint rejects `this.constructor.name`, `new.target.name` and
  `KeyLimitError.name`, because the build minifies class names, and flags a class that extends `Error` directly without its
  own `name` outside tests, `e2e/` and `*.d.ts` files. Add your own `no-restricted-syntax` selectors in `eslint.config.mjs` with
  `...restrictedSyntax([{ selector, message }])` from `@gatojs/eslint-config`: a later `no-restricted-syntax` replaces the list.
- Lint rules live in `packages/eslint-config` (`@gatojs/eslint-config`; `/next` for the app, `/node` for Node tools):
  `eqeqeq`, `curly`, `no-nested-ternary`, `consistent-type-imports`, and `no-console` outside tests (the logger is the output).

### Auth

- better-auth with the `admin` and `organization` plugins. Global roles: `user | admin | superadmin`; organization roles:
  `owner | admin | member`.
- `superadmin` is the service account of the team that builds and supports the app:
  it has everything `admin` has, plus impersonation (except of other superadmins).
  An admin can't perform any `ADMIN_TARGET_PATHS` action on a superadmin account (role, ban, removal, password, email,
  impersonation, sessions) or grant the `superadmin` role (a `before` hook on `/admin/*`). `ADMIN_IMPERSONATION=true`
  lets an admin impersonate a regular `user`.
- A superadmin can enter any organization, always one at a time (no aggregate views). Without a membership,
  `getOrgContext()` returns `orgRole: "owner"` and `serviceMode: true` (service mode): a banner names
  the organization, and every data change needs confirmation (contract in "Data and organizations").
- Second factor (`twoFactor: true`): a user who has it gets a session only on `SECOND_FACTOR_SESSION_PATHS` (`src/shared/lib/auth/two-factor-session-guard.ts`).
  Add the path of a new sign-in method only when it asks for the factor itself, with a test.
- Lost phone: a backup code, then a global admin (`users.reset-two-factor`), then `admin:reset-two-factor` on the server.
- Custom organization roles: `organizationRoles` in `src/gato.config.ts` (a `member` or `admin` base plus permission grants).
  Pages check with `requirePermission(key)`, actions with `checkPermission(key)` or `can()`; never compare `memberRole`
  strings. Every invitation and role change goes through `decideRoleAssignment` (`src/shared/lib/auth/role-assignment.ts`); nothing invites as or changes a role to `owner`.
- Sign-up goes through a server-side gate: with `AUTH_PUBLIC_SIGNUP=false` only with a valid `invitationId` (the link's value).
- A password reset signs the user out of every session (`revokeSessionsOnPasswordReset: true`); keep it on.
- `MULTI_ORG=false`: one organization (the oldest); `MULTI_ORG=true`: every sign-up creates its own
  organization, and the sidebar shows `OrgSwitcher`.
- First admin: `npm run admin:create -- --email <email>` (without `--password` it is generated and printed once, only to a terminal; without one pass `--password` or `ADMIN_PASSWORD`).
  `--role superadmin` creates a service account (default `admin`); the script never lowers an existing account's role.

### i18n

- next-intl, `localePrefix: "as-needed"`. A project's languages are `locales` and `defaultLocale` in `.gato/state.json`: a BCP 47 language code
  with an optional region (such as `de`, `pt-BR`, `es-419`); a new project has `en` only. Change them with `gato locales <codes> [--default <code>]`
  (`gato locales` lists, `gato locales fill <code>` fills a locale); never edit `src/i18n/locales.generated.ts`.
- A module's strings live in `src/features/<x>/i18n/<locale>.json` for every locale in `locales`; shared ones in `src/app/messages/<locale>.json`.
  GatoJS ships `pl` and `en`; files of other locales start as English copies, and `gato add`/`update` fill missing keys from English.
- Never assume `pl` or `en` exists in a project: use the request locale or the default locale. Shipped tests run on the fixed `pl`/`en`
  locales in `src/test/test-locales.ts`.
- Three TypeScript configs: `tsconfig.json` lists every file (editors read it), `tsconfig.app.json` drops tests for `next build`
  and the app typecheck, `tsconfig.test.json` maps the locales to `src/test/test-locales.ts` for the test typecheck.

### Mail

- `MAIL_PROVIDER` is `smtp`, `console` or the id of a module transport such as `resend` (module `mail-resend`) or `ses`
  (module `mail-ses`). Detection: SMTP (`SMTP_URL`, mailpit in dev/e2e, or `SMTP_HOST`) wins over a transport that declares
  a detection variable (`RESEND_API_KEY`), else mail is only logged. An unknown id fails at startup. `TARGET_ENV=production`
  needs a provider or `MAIL_PROVIDER=console`; `staging` without one only warns.
- A custom transport is a project module's `src/features/<x>/mail-transport.ts` (`defineMailTransport`) with its
  variables in the module's `env.ts`; never import a vendor SDK or `nodemailer` outside it.

## Tests

- Unit/integration: Vitest + Testing Library, files in `__tests__/` next to the code.
- Environments: `.test.tsx` runs on jsdom, `.test.ts` on node; a `.ts` test that uses the DOM declares `// @vitest-environment jsdom`.
- E2E: Playwright in `e2e/`. Two projects with separate servers (`node .next/standalone/server.js`):
  `core-auth` (port 3000, `MULTI_ORG=false`, `AUTH_PUBLIC_SIGNUP=false`) and
  `multi-org` (port 3001, `MULTI_ORG=true`, `AUTH_PUBLIC_SIGNUP=true`).
  `globalSetup` resets the database (only when its name ends with `_e2e`) and runs `admin:create`. Emails are read by `getLastMail(to)` from the mailpit API.
- A bugfix comes with a test that fails without the fix.
- Integration: `*.integration.test.ts`, run with `npm run test:integration` (separate config
  `vitest.integration.config.ts`, not part of `npm test`). Database from `INTEGRATION_DATABASE_URL`
  (default address in `src/test/integration/database-url.ts`, database `<project_name>_test`); the name must end with
  `_test`, because `resetDatabase()` wipes tables. Locally: `docker compose up -d db`. Helpers in
  `src/test/integration/`. Every new query or command on domain data gets an isolation test:
  two organizations, and a read or write with one's context doesn't touch the other's data.
- The architecture test `src/__tests__/server-entrypoints-guard.test.ts` requires every exported
  function in a `"use server"` file and in `services/queries/` to call a session guard (`getOrgContext`,
  `requireModuleAccess`, `getAdminUserOrNull`, …) before accessing Prisma. Add an exception to
  `UNGUARDED_ALLOWED` with a justification.
- The same test requires every exported function in a `"use server"` file that calls `getOrgContext` or
  `requireModuleAccess` (directly, through a local helper, an import alias or a module constant) to also call
  `assertServiceModeConfirmed` before the first Prisma access. The analysis is syntactic: it catches mistakes,
  not deliberate masking. Call the assert right after getting the context: the test checks the order only against Prisma.
  The other limits of the test are in the `gato-code-review` skill (`.agents/skills/gato-code-review/SKILL.md`).
- The architecture test `src/__tests__/command-events-guard.test.ts` requires every `defineCommand` that writes through
  Prisma to declare and emit an event; exceptions go to `COMMANDS_WITHOUT_EVENTS` (GatoJS, a human approves) or
  `command-events.project.json` (project), each with a reason.

### Tests that try to break the code

A test written by the code's author, after the code, reproduces the author's assumptions and passes trivially
(why: https://docs.gatojs.com/guides/ai-agents).

- **Task mode.** `npm run task:mode` prints `light` or `strict`. The GatoJS repository (it has `gato/gato.json`) is always
  strict. A project is light unless `AGENTS.project.md` has the line `Task mode: strict`. A project that edited the shipped
  `mutation-gate.json` moves its entries to `mutation-gate.project.json` (the shipped list is the repository's).

**Both modes:**

- **Plan:** every task has a "Behaviors" section (input → expected result as a literal).
- **Tester ≠ implementer.** A task's tests are written by the `test-writer` subagent (`.claude/agents/test-writer.md`)
  from the plan and signatures, before the implementation; their red run is visible.
- **Tests are read-only for the implementer.** Before starting it, the orchestrator writes
  `implement` to `.gato/phase` in the implementer's working copy (its worktree, not the main copy),
  and the `.claude/hooks/protect-tests.mjs` hook blocks edits to `__tests__/`, `*.test.*`, `*.spec.*` and `e2e/`.
  After the implementation the orchestrator deletes the file. The implementer reports a wrong test instead of fixing it.
- **Running a task** (the `gato-task` skill; an agent without skills follows these steps). The orchestrator,
  the main agent session, writes neither tests nor code:
  1. `npm run task:mode`; plan with "Behaviors" (strict: also "Mutations to kill"), saved as a spec or plan file;
  2. `test-writer` writes the tests from the plan and signatures and shows a red run for the right reason;
  3. the orchestrator writes `implement` to `.gato/phase` in the implementer's working copy;
  4. the implementer makes the tests green without touching them and reports a wrong test;
  5. the orchestrator removes the phase file;
  6. `test-reviewer` runs its checklist; strict mode adds the mutation steps below;
  7. gates: `npm run verify`, `npm run test:integration` for data code, the `gato-code-review` skill.
  The superpowers plugin is optional.
- **The expected value is a literal** or a value from the spec. Never compute it with production code,
  a copy of its algorithm, a loop or a helper.
- **Boundaries get negative tests:** invalid input, no session, another organization, too low a role,
  a failing dependency.
- **Mock only I/O.** Don't mock the module that contains the security rule under test,
  and don't assert on the mock itself.
- **Pure functions with an invariant** (parsers, serialization, normalization, slug) get `test.prop`
  from `@fast-check/vitest`.

**Strict mode only** (the GatoJS repository, or a project with `Task mode: strict`):

- **Plan:** every task also has a "Mutations to kill" section (e.g. "removing the `organizationId` filter"). In light mode
  a plan may name it for the project's own security code; the reviewer then runs Stryker on those files only.
- **The test reviewer** (`.claude/agents/test-reviewer.md`) runs
  `npm run test:mutation:task -- <task files>`. Every surviving mutant in changed lines is a gap
  (back to the tester), an equivalent mutant (with a justification) or message/log text. Security
  logic (auth, organizations, roles, guards, sign-up) can't have gaps. `test:mutation:task` runs the critical-file
  gate on the reports it wrote (`--no-gate` skips it); `npm run test:mutation:gate` alone reads the full, integration and task reports.
- Full run: `npm run test:mutation` (Stryker, incremental mode, report in `reports/mutation/`).
  It's not part of `npm run verify` or automatic CI: mutations run locally (the reviewer on every
  task, a full run before a GatoJS release); `.github/workflows/mutation.yml` runs only by hand. The run fails below the `thresholds.break` threshold (75%, baseline 77%).
  Never lower the threshold to let a change through.
- **Critical-file gate** (`npm run test:mutation:gate`, `mutation-gate.json`, plus `mutation-gate.project.json` in a project):
  in files on the `critical` list (auth, organizations, users, the gate) every surviving mutant must be killed or have an
  `allowed` entry with a justification: an equivalent mutant, message/log only, or a deliberate config constant. A human adds
  and approves entries in a PR; an agent only proposes them. A stale entry (mutant already killed) also stops the gate.
  A mutant killed in the unit or the integration report counts as killed. Mutation exceptions go in `mutate`
  in `stryker.config.json`, not in a `// Stryker disable` comment.

## Commits

Conventional Commits, lowercase subject. Husky runs lint-staged and commitlint.
Pull requests are squash-merged: the PR title becomes the commit on `main`, so it is a Conventional Commit
(the `PR title` workflow checks it), and the release note or a `BREAKING CHANGE:` footer goes in the PR description.
Before handing work over: `npm run verify`.
