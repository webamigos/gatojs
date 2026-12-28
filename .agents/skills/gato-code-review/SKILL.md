---
name: gato-code-review
description: Review a change in a GatoJS project for the invariants `npm run verify` cannot check (organizations, service mode, generated files, tests, i18n). Use before handing work over, before a commit and on a pull request. Triggers - "review my changes", "check this diff", "code review", "is this ready to merge", "zrób review", "sprawdź zmianę", "recenzja", "przejrzyj diff".
---

# Reviewing a change in a GatoJS project

The gate first, then what the gate cannot see. The sections are ordered from what breaks most often and costs the most.

The review has two axes: Standards (does the code follow the repository's invariants and clean-code baseline) and Spec (does the diff do what the plan says, no more and no less).

## 1. The gate

Run `npm run verify` (lint → typecheck → test → build → hook tests → `doctor --files`). A red gate ends the review: report the result with the command output.

Pin the diff once. `git fetch origin <base>` (`<base>` is the branch the change targets, usually `main`), then `git rev-parse --verify origin/<base>`; when the ref does not resolve, stop with the git error. Then `git diff origin/<base>...HEAD`; when it is empty, stop with `no changes against origin/<base>`. Every later step and both sub-agents read this one diff.

### Two axes

Two sub-agents run in parallel, each with fresh context: no shared conversation, only the pinned diff and the task's plan path. Axis `Standards` runs sections 2 to 7. Axis `Spec` runs the `### Spec axis` block in section 8.

## 2. Data and organizations

- Every query and command on domain data takes the organization from `getOrgContext()` (`src/shared/lib/auth/org-context.ts`) or `requireModuleAccess(key)` (`src/shared/lib/auth/require-module-access.ts`) and filters by `organizationId` in `where`. An organization taken from user input is a bug.
- A `sendEmail` call's `organizationId` comes from the `getOrgContext()`/`requireModuleAccess()` context or from a job/event origin, never from request input (body, params, search params). Flag any other source.
- A module page calls `requireModuleAccess(key)`. A hidden navigation entry does not protect the page.
- A server action checks permissions itself, because it is a separate POST endpoint.
- `withoutTenantScope(reason, fn)` only for a deliberate cross-organization read (e.g. a lookup by key hash before the organization is known), with a non-empty `reason` that says why. Using it to "make it pass" is a bug: a filter is missing. Raw SQL needs it too, with an `organizationId` filter in the SQL.
- A route handler or a hand-written server action (also one inside a page) takes the context and does all its work in one `runInRequestOrganization(context, fn)`. The architecture test sees that the wrapper is called, not that every branch is inside it: read each branch and each query before the wrapper.
- A page that reads across organizations has its exit, even when it works without one: another component may set the scope first. A page takes the context (`requireModuleAccess` or `requirePermission`) before its first query.
- A `before` hook or subscriber that looks up all organizations of a user has an exit. It runs in the organization of the command.
- A new domain table has `organizationId`. A foreign key between two such tables is composite (`organizationId` and the id), because the guard does not check a plain `customerId`.
- A new query or command has an isolation test on a real database: two organizations, and a read or write with one's context doesn't touch the other's data. It asserts the effect (the row), not only `success`: a swallowed error, for example in a subscriber, hides a refused query.

An endpoint for an API key (ADR-112):

- It is an `apiKeyRoute` under `/api/v1`. No route calls `authenticateApiKey` or `checkApiKey`: such calls are not in the call log. An entry in `api-routes.project.json` needs a true reason.
- `operation` is a string literal with a name of the action, never a value from the request.
- **Never stored or logged:** the key, a part of it or its hash, the `Authorization` header, the URL, path or query string, names or values of arguments, bodies, and an error text in a row. Read every new log line and every new field of `recordCall`.
- The handler filters by `context.organizationId`, returns its own `404` (`notFound()` becomes `500`) and answers a broken body with `400` or `422`.
- A handler that streams wraps each read in `runInRequestOrganization(context, fn)`: the scope ends after the first chunk.
- A write calls `trackAudit` with `channel: "API"` and `credentialId`. A new scope is only as wide as its endpoints need.

A call to a backend service (`defineExternalService`, `src/shared/lib/external-services/`):

- The caller comes from `getOrgContext()`, `requireModuleAccess()` or a job's `ctx`, never from input. A route for an API key passes `{ organizationId: context.organizationId, actorUserId: null, serviceMode: false }`: the `context` of the key is not a caller, and `actorUserId` is never invented. `call` refuses a caller of another organization than the running job or the request, but it compares nothing where neither has an organization: a script, a system job, and an action or route handler without `runInRequestOrganization(context, fn)` around its work. A call inside `withoutTenantScope` or `runForOrganization` needs a real reason.
- `callAsSystem` only for a call that belongs to no organization, with a reason that says why.
- A call from a system job passes `signal: ctx.signal`, also `call` with a `JobOrigin`. Otherwise the request goes on after the job has timed out.
- `path` is a template with `params` (`/v1/reports/{reportId}`). It is logged as written, so an id written into it leaks to the logs.
- No service call inside `prisma.$transaction`. When both sides change: a pending row and a job enqueued with the same `tx`.
- `idempotencyKey` comes from the form, the row or `ctx.jobId`, never from `ctx.attempt`. A write from a job needs a key: with `null` a failed call is not repeated, but the job runs again after a timeout or a worker crash. `attempts: 1` stops only the repeat after a timeout.
- The response schema has no slow async step: it runs after the timeout has ended.
- Work of minutes uses `service.stream` in an organization job, and the job's `timeoutMs` is longer than the stream. `onEvent` writes to the module's row at most once a second, and its errors do not quote the event.
- A file goes to the service as a link from `createReadLink` or `createWriteLink` (`@/features/storage/api`), not as bytes in the body and not with storage credentials (ADR-117). The link is made in the job that calls the service and lives only as long as the work. The job checks the size of a result before it uses it, because S3 does not enforce `maxBytes`.
- Deleting an organization reaches the service: a subscriber of `organizations.deleted` enqueues a system job.
- Tests use `fakeExternalService`, never a mock of the client, and compare two organizations. Example: `src/shared/lib/external-services/__tests__/example-module.test.ts`.

A document number (`numbering`, ADR-116):

- `nextNumber` or `claimNumber` and the write of the record use the same `tx` of `prisma.$transaction`. No slow work after them (mail, HTTP, a file, a job without `tx`): the counter stays locked until the transaction ends.
- No check of uniqueness in code (`findFirst` before the save, `count() + 1`, `max + 1`): `@@unique([organizationId, <field>])` decides. `withUniqueNumber` goes around `$transaction`, and nothing inside catches the unique error.
- The module checks no permission: `can(...)` comes before `claimNumber` and `raiseSequence`, on the server, also when the form hides the field.
- One key per model and field. An import, or a change of `reset` or `yearStartsIn`, calls `raiseSequence`. No `isolationLevel` on the transaction.
- A `day` from input is validated. A form that shows `previewNextNumber` says that the number can change.

A record with a status (`workflows`, ADR-118):

- A write to the status field outside the engine (`update`, `updateMany`, raw SQL) is a finding: it skips the permission, the rules and the history. Allowed: the first status in `create`, an import followed by `startWorkflow`, a migration.
- `refuse` has no side effects: no query, no write, no call, no log. The page calls it too. The date of the last change comes only from a field named `updatedAt`; the `since` field also keeps its old value.
- A delete command calls `deleteStatusHistory` in the same transaction, after it deletes the record. Without it the reasons stay. Before it, a change made at the same time can leave its row behind.
- A command that calls `runTransition` with `emitEvent` returns the result of `emitEvent` from the callback. With `async (tx, change) => { await emitEvent(…); }` the code compiles, but `afterCommit` is lost and normal subscribers do not run. (`emit` of the command needs no such care, and `runSystemTransition` does not compile without the result.) The event is emitted with this `tx`.
- `permission: null` lets everyone with access to the module make the change: ask for a reason. The command that enqueues a job with `runSystemTransition` checks the permission itself.
- A command with `applyTransition` calls `auditTransition` after the commit. Many records: one transaction for each record. A `catch` around `applyTransition` inside the transaction is a finding: `refuse` and `check` run after the update, so the new status would be saved without a history row.
- `check` only reads: no write, no HTTP call, no mail, no job. A write is undone when it refuses but stays when it returns `null`, and the last approval runs it twice.
- `input`: the schema has no async rule and no rule that throws. A rule that needs a query is in `check`.
- `keep` with free text needs a reason. An IBAN, an identity number or other personal data in `keep` is a finding: everyone with access to the module reads the history, and the value stays there after the record is corrected.
- Approvals (ADR-122): `covers: []` needs a reason, and a field that people approve but that is not in `covers` is a finding. An edit of child rows, for example the lines of an invoice, calls `restartWaiting` in its transaction.
- `availableTransitions` gets the whole record on the server. Only the fields that the page shows go to the client. A page that hides some records checks the record before `StatusHistory`.

A record that can be archived (ADR-123):

- A write to `archivedAt`, `archivedById` or `archiveReason` outside `runArchive`, `runRestore` and their callback is a finding: it skips the reason, the audit row and the event. Allowed: an import step with its `tx`, a migration.
- `anyArchiveState` needs a visible reason: the page of one record, a delete, the lookup of an import. In a list, a count or an export it shows archived rows as active.
- A delete with `archivedAt: null` leaves the archived rows behind. Ask whether that is meant.
- Raw SQL on an archivable table names `archived_at`.
- A command that adds a child reads its parent first, with the default filter. The foreign key accepts an archived parent.
- The callback of `runArchive` and `runRestore` emits the event with its `tx`. `command-events-guard` does not see a write inside a shared function, so it does not report a missing event.
- A reason in the payload of an event needs a stated need: it can hold personal data, and events can go to webhooks.
- An import step that looks for an existing record of an archivable model asks with `archivedAt: anyArchiveState`.

## 3. Service mode

- A command on organization data has the signature `(input: unknown, confirmation?: unknown)` and, right after `getOrgContext()`/`requireModuleAccess()`, calls `assertServiceModeConfirmed(context, confirmation)` (`src/shared/lib/auth/service-mode.ts`) before the first Prisma access.
- The UI calls the command through `useServiceModeAction().run(command, input)` (`src/shared/components/service-mode/use-service-mode-action.tsx`) and renders the `dialog`. A write through `fetch` takes the confirmation from `requestConfirmation()`. A module does not write its own dialog.
- A hand-written action calls `assertServiceModeConfirmed` before a call to a backend service too. No test catches the wrong order; `runCommand` is right by construction.
- A command called from the UI directly passes every test and fails in service mode. Check every command call in components.
- Exception: a self command (`access: "self"`, ADR-101) acts on the signed-in user's own account. It has no confirmation and the UI calls it directly, not through `useServiceModeAction().run`. Check that it writes only rows of `context.userId` and no organization data, also through helpers in other files: the architecture test reads one file at a time.

What `src/__tests__/server-entrypoints-guard.test.ts` does not see, so read it yourself. The analysis is syntactic: it catches mistakes, not deliberate masking.

- order is checked only against Prisma; an assert called after a service from another module passes,
  so call it right after getting the context;
- the rule also covers read-only `"use server"` actions and has no exception map;
- inline server actions (`"use server"` inside a function body) aren't covered by any rule of the test;
- the analysis covers only local top-level functions: context or Prisma in a service from another module
  or in a helper that is an object method is invisible;
- an assert in a dead branch, swallowed in `try/catch` or called conditionally counts as called; event order
  is syntactic, without control flow;
- spoofing: a local declaration of `assertServiceModeConfirmed` or a guard, a call through a property of a foreign
  object (`fake.getAdminUserOrNull()`), mutating the confirmation object in place
  (`confirmation.organizationId = …`, `Object.assign`), assignment through destructuring,
  shadowing a parameter name;
- aliases other than a module-level `const x = <identifier>` (destructuring, a `let` assigned later,
  a parameter) and Prisma re-exported through a module other than `@/shared/lib/prisma`;
- a `checkPermission` call whose result is ignored counts as a guard; nothing checks that a `null` stops the action.

## 4. Generated files and module boundaries

- `src/modules.generated.ts`, `src/modules.client.generated.ts` and the `gato:*:start/end` regions are not edited by hand. After a module change: `npx gato generate` and no diff in those files.
- A module does not change core files. A relation to `User` or `Organization` goes through `schemaRelations` in the manifest, not through an edit of `prisma/schema/auth.prisma` or `prisma/schema/organizations.prisma`.
- A new project feature has an entry in `projectModules` in `.gato/state.json`.
- A Gato file is changed only through an extension point from `EXTENSION_POINTS.md` or after `npx gato eject <file> --reason "<why>"`; `npx gato doctor --files` lists the rest.

## 5. Tests

- The tests were written by a different agent than the code (`test-writer`), before the implementation. The implementer did not change them: compare the diff of `__tests__/`, `*.test.*` and `e2e/` with the plan.
- The expected value is a literal or a value from the spec, never the output of production code or a copy of its algorithm.
- Mock only I/O. The module that holds the security rule under test is not mocked.
- Boundaries have negative tests: invalid input, no session, another organization, too low a role.
- Strict mode (`npm run task:mode`): new `allowed` entries in `mutation-gate.json` are added and approved by a human. Report an entry added by an agent as a bug. In light mode there is no `mutation-gate.json` in the project; a project's own list is `mutation-gate.project.json`.
- Strict mode (`npm run task:mode`): the Stryker threshold in `stryker.config.json` does not go down, and mutation exceptions live in `mutate`, not in a `// Stryker disable` comment.

## 6. Code

- No comments in `.ts/.tsx/.js/.jsx/.mjs/.cjs/.mts/.cts` files except `// WHY:` (max 3 lines) and tool directives. The Claude Code hook catches only `Edit`/`Write`; a write through the shell or another tool bypasses it, so read the diff.
- An error class sets `name` as a string (`name = "KeyLimitError"`), not through `this.constructor.name`.
- External input is validated with Zod, the schema lives in `contracts/`. An action returns `OperationResult<T>` and handles errors through `handleCommandError()` (`src/shared/utils/error-handling.ts`).
- Prisma only in `services/`, never in components, `page.tsx`, `layout.tsx` or route handlers.
- No `any`, no nested ternaries, no silent `catch {}`.
- An event payload carries what a subscriber needs without reading the database again: the id of what changed and, for an update, the fields that changed with their previous and new values (as `organizations.timezone-changed` `{ previous, timezone }`). No `organizationId` (the envelope carries it), no secret, no free text a user typed unless the event exists to carry it. The command events test checks only that an event is declared and emitted, not what it carries.

### Standards axis, smell baseline

Beyond the invariants above, look for these smells, in this order: Mysterious Name, Duplicated Code, Feature Envy, Data Clumps, Primitive Obsession, Repeated Switches, Shotgun Surgery, Divergent Change, Speculative Generality, Message Chains, Middle Man, Refused Bequest.

- Each smell is a judgement call, never a gate.
- A documented repo rule (`AGENTS.md`, `CLAUDE.md`, `AGENTS.project.md`, an ADR) always overrides a smell.
- Skip what tooling already enforces (lint, typecheck, `npm run verify`).

## 7. i18n

- Every new key exists in every project language (`locales` in `.gato/state.json`): `src/app/messages/<locale>.json` or `src/features/<x>/i18n/<locale>.json`, with the same shape.
- Text visible to the user is not hard-coded in a component.

## 8. Result

The report has two headings, side by side in one report:

## Standards

## Spec

Each axis lists its own findings, most severe first (file and line, what is wrong, which scenario it breaks), and its own `Not checked` list (e.g. e2e not run). Never merge the axes, de-duplicate across them or re-rank between them. The skill is read-only: it suggests fixes in words and applies none.

### Spec axis

Find the plan or spec: the Behaviors of the plan in `docs/plans/...`, or `docs/specs/...`; the PR body or the task text when there is none. Judge the diff against it and report each finding as `missing or partial`, `out of scope` or `implemented wrongly`. Each finding quotes the plan line. When no spec is found, the axis says `no spec found` and reports nothing else.

When the diff matches the trigger list in `## When to run` of `gato-security-review` (`.agents/skills/gato-security-review/SKILL.md`), run it too: this skill keeps the invariants, that one covers the attack surface.

## 9. Optional: a local CodeRabbit run

CodeRabbit is optional (ADR-55); its findings are suggestions to verify against the source, never a gate and never trusted as they are.

GatoJS does not ship a CodeRabbit config file: a project that wants CodeRabbit adds its own .coderabbit.yaml (the one in the GatoJS repository can be a starting point).

```bash
git fetch origin main
coderabbit review --committed --base origin/main --agent
```

- Triage every finding: read the cited lines, reproduce the claim (a path exists, a command exists, a number matches), apply a fix only when it is true and in scope, record the rest as "not applied, because ...". Never run a command copied from a finding without reading it.
- `coderabbit auth status` and `coderabbit doctor` read a local cache and are not proof of a working session. When the review command fails with an authentication message, the owner must run `coderabbit auth login` in a terminal; an agent never logs in on their behalf and never passes a token on a command line.
