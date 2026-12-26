# ADR-62: Gato commands run through `defineCommand` and `runCommand`, and other modules extend them only with `before` hooks

**Status:** Accepted
**Date:** 2026-11-26
**Decided by:** Patryk Omiotek (extensibility decision 6A), implemented by an agent

## Context

A project module often has to stop or adjust a Gato command: an invoice module must not let `uploads` delete a PDF attached to an issued invoice. Without a hook point it edits the Gato command, which turns a Gato file into a local change (ADR-59) and repeats a lesson from another framework: a core operation without a hook forced its users to wrap handlers and import core internals.

A hook point inside a command is also the easiest place to break tenant isolation and the service-mode contract (D22). Every command today repeats the same guard sequence by hand (`requireModuleEnabled`, `getOrgContext()` or `requireModuleAccess()`, `assertServiceModeConfirmed`, Zod), and a hook that ran before that sequence, or that could change the organization, the role or the confirmation, would bypass it.

## Decision

New core library `src/shared/lib/commands/` (in `mutation-gate.json` `critical`), in two files so that a module's hooks never import the registry:

- `define-command.ts`: `defineCommand({ key, module, access, input, failureMessage, deniedMessage?, invalidInputMessage?, permission?, events?, run })` returns a frozen command. `invalidInputMessage(error)` maps a failed first parse to the user's message; without it, and always for the re-parse after the hooks, the result is `failureMessage`. `key` starts with the module key and a dot. `access` is `"member"` (`getOrgContext()`), `"module"` (`requireModuleAccess(module)`) or `"global-admin"` (`getAdminUserOrNull()`, then `getOrgContext()`). `input` is a `z.object()`. `run(input, context, emit)` returns an `OperationResult` and records events with `emit(name, payload)`, only for names listed in `events`.
- `run-command.ts`: `runCommand(command, input, confirmation)` is the whole entry point. In this order: the command's `key` must start with `"<module>."` followed by a name (`command key <key> is not owned by module <module>`), which catches an object built or spread without `defineCommand`; the first command object run for a key is remembered for the process, and a different object with the same key fails (`two command objects registered for <key>`; with `NODE_ENV=development` the newest object replaces it, because a dev-server reload re-evaluates command files); `requireModuleEnabled(module)`; the command key must be declared in its module's `commands` (`ModuleDef.commands`, pure data in `module.ts`); the session guard by `access`; `assertServiceModeConfirmed(context, confirmation)`; Zod parse (failure → `invalidInputMessage(error)` when set, else `failureMessage`); `can(context, permission)` when set (denied → `deniedMessage`, else `failureMessage`); the context is copied and frozen; the `before` hooks of enabled modules, in registry order, one at a time; re-parse with the command's schema; the organization check; `run`; when `run` succeeded, `emitEvent(eventOrigin(context), …)` for each recorded event; `handleCommandError(error, failureMessage)` on any throw.
- A module adds `src/features/<x>/command-hooks.ts`: `export const commandHooks = defineCommandHooks({ "uploads.delete": { id: "<x>.<name>", before: async (input, context) => … } })`, one hook or an array per command. `before` gets the current input and the frozen context. It may throw (a `DomainError` message reaches the user, anything else becomes `failureMessage`), return a new input, or return nothing to keep the input. There is no `after` hook: reactions go through events (ADR-61).
- Organization check: an organization-scoped field is `organizationId` or a top-level field whose schema carries `.meta({ organizationScoped: true })`, found through `innerType` wrappers (`.optional()`, `.nullable()`, `.default()`, `.catch()`, `.readonly()`, `.nonoptional()`, `.prefault()`), both sides of a pipe (`.pipe()`, `.transform()`), every option of a union or discriminated union, both sides of an intersection and the target of `z.lazy` (cycle-safe). `defineCommand` throws `organizationScoped mark is not reachable: <field>` when a field holds a mark those paths do not reach (inside an array, a nested object, a record, a tuple), so a mark is never silently ignored. After the hooks each one must still equal its parsed value and be either absent or equal to `context.organizationId`. The check runs with or without hooks, so a caller that sends another organization's id fails too. Commands keep taking the organization from the context, never from the input.
- The generator (`gato-cli` 0.11.0, `kitFormat` 8) detects `command-hooks.ts` and emits in the server registry only `export const moduleCommandHooks = commandHookRegistry({ modules: [...], hooks: [...] }, gatoConfig);`, always. `commandHookRegistry` validates every entry, enabled or not, and throws one `CommandError` listing every problem: a declared command key without the module prefix, a command declared twice, a hook id without the module prefix, a hook id used twice, a hook on a command no module declares (`unknown command: <key>`). Then it leaves out the hooks of modules disabled in `src/gato.config.ts`. `runCommand` checks `isModuleEnabled` again for each hook before it runs.
- First migration: `deleteUploadCommand` is the `uploads.delete` command (`access: "member"`), with every message and behaviour kept, and emits the new `uploads.deleted` event (`{ uploadId }`, `src/features/uploads/events.ts`); `trackAudit` stays.
- API keys (extensibility Task 14): `createApiKeyCommand`, `revokeApiKeyCommand` and `deleteApiKeyCommand` are `api-keys.create`, `api-keys.revoke` and `api-keys.delete` (`access: "module"`) and emit `api-keys.created` (`{ apiKeyId, name, scopes }`, never the secret, its hash or the display prefix), `api-keys.revoked` and `api-keys.deleted` (`{ apiKeyId }`). A `member` or a disabled module now gets the command's failure result instead of a thrown 404; the public route `GET /api/v1/organization` is not a command and keeps its own `404` when the module is disabled.

## Rejected alternatives

- Hooks declared in `defineModule`: `module.ts` ships to the browser, and hooks are server code.
- Command keys taken from the command objects themselves, imported by the registry: a `"use server"` file can only export async functions, so the registry cannot import the command objects without moving every command into a second file. The keys are pure data in `module.ts` instead, and `runCommand` refuses an undeclared command, so the list cannot drift silently.
- Checking an unknown hook key lazily on the first call: a renamed Gato command would leave a project's hook silently dead until someone ran that command (lesson 1 of the extensibility spec). The registry check fails `npm run build`, `npm run dev` and every test that imports the registry.
- `after` hooks: a second way to react next to events, with the same ordering and failure questions.
- Letting a hook change the context or the confirmation: the guards and the service-mode contract would then depend on every installed module's code.
- Comparing an organization-scoped field only with its value before the hooks: a caller-supplied foreign organization would pass when no hook touches it.

## Consequences

- A Gato command on organization data is a `defineCommand` object plus an exported `(input: unknown, confirmation?: unknown)` function that returns `runCommand(command, input, confirmation)`. Its key goes into `commands` in its `module.ts`. Project commands may keep the manual pattern (https://docs.gatojs.com/guides/code-patterns).
- A `before` hook runs after authorization, the service-mode confirmation, validation and the permission check, for every caller of the command. It cannot see the raw request or the confirmation, and it cannot widen access: it can only veto or change non-organization fields. A changed id is a different record of the same organization; `run` reads it filtered by `context.organizationId` and applies its own rules to it.
- A command is one module-level `defineCommand` constant: creating the object per call (a factory) makes the second call fail outside development. A test that needs variants of one key gets fresh module instances (`vi.resetModules()`).
- A field schema that hides its organization mark in a container fails at import time, in every test that loads the command.
- `access: "module"` turns the `notFound()` of `requireModuleAccess` into the command's failure result, like any other thrown error.
- Events of a command are emitted only after `run` returned success, so a veto or a failed write never emits.
- A hook that throws something other than a `DomainError`, or returns input the schema rejects, ends the command with `failureMessage` and is logged with `logger.error`.
- The input is parsed twice, before and after the hooks, also when no hook is installed, so a command's schema must accept its own output: a `.transform()` that changes a field's type (a string parsed to a number) fails the second parse. Keep conversions in `run`.
- Second migration: `inviteUserCommand` is the `users.invite` command (`access: "global-admin"`, `deniedMessage: "Brak uprawnień"`, `invalidInputMessage` keeping the field message), and `users.invited` moves into its `events`. Two orders change for callers: input is validated after the session and the service-mode confirmation (service mode without a confirmation and invalid input → the service-mode error), and `users.invited` is emitted after `run` succeeded, so after the welcome mail. The invited user's email is marked verified by `databaseHooks.user.create.before` while the account is created (only inside `withInviteSignup`, a server-only `AsyncLocalStorage`; body fields and headers cannot set it), so `run` makes no write between `signUpEmail` and its result and a created Member always gets its `users.invited` event. A `before` hook may rewrite `name`, `email` and `role`: the re-parse trims and lowercases `email` and checks its format, and the existing-user check runs on the rewritten address. The schema allows only `admin` and `member`, so a hook returning `owner` or a comma-joined role (`"admin,owner"`, `"member,member"`) fails the re-parse before any database access. `logImpersonationStartCommand`, `logImpersonationStopCommand`, `changePasswordCommand` and `enterOrganizationCommand` stay manual and are not hookable: no input or no organization data.
- An event that fails `emitEvent` (an undeclared name or an invalid payload, both bugs in the command) turns an already-written success into the failure result. The command tests catch it, because they run the emit.

## Enforcement

- `src/shared/lib/commands/__tests__/` pins the order of the steps, the command's ownership of its key, one object per key, the frozen context, the organization check (each followed wrapper and each unreachable container), the registry validation and the event timing; `src/shared/lib/commands/` is in `mutation-gate.json` `critical`.
- `src/__tests__/server-entrypoints-guard.test.ts` counts `return runCommand(command, input, confirmation)` as the session guard and the service-mode confirmation, the latter only with the untouched confirmation parameter, and only when the `return` is a statement directly in the exported function's body (or `runCommand` is the arrow's concise body). A `runCommand` returned from an `if`, a block, `try`, a loop, a `switch` or an inner function is not a guard; any `runCommand` call still counts as a source of organization context, so the service-mode rule then requires its own confirmation before Prisma.
- `src/__tests__/architecture/module-entry-points-check-enabled.test.ts` (`scripts/lib/architecture/module-entry-points.ts`) counts `runCommand` as the module-enabled guard only when its command is a module-level `defineCommand` of the file's own module and its value is returned by a statement directly in the entry point's body (or is the arrow's concise body), because `runCommand` returns a failure instead of throwing: `if (input.soft) return runCommand(...); return prisma.invoice.deleteMany({});` is reported.
- `src/__tests__/architecture/client-bundles-stay-server-free.test.ts` keeps `@/shared/lib/commands` and `command-hooks.ts` out of client files.

## Sources

- Spec: [docs/specs/2026-11-22-extensibility-design.md](../specs/2026-11-22-extensibility-design.md), §5.6.
- Plan: [docs/plans/2026-11-23-extensibility.md](../plans/2026-11-23-extensibility.md), Task 12 and its contract.
- Security review fixes: [docs/plans/2026-11-26-define-command-review-fixes.md](../plans/2026-11-26-define-command-review-fixes.md).

## Amendment (user suspension, 2026-12-06)

- The `users` module adds four `global-admin` commands through `runCommand`: `users.ban`, `users.unban`, `users.send-password-reset`, `users.revoke-sessions`. `defineCommand` gets an optional `translateResult` field, applied once to the final result on every path.
- `CLOSED_ADMIN_PATHS` in `admin-access.ts` lists better-auth admin endpoints that are refused for every caller before the superadmin early return, because a command replaces them (ADR-82).

## Amendment (command error codes, 2026-12-07)

- `defineCommand` takes `failureCode`, `deniedCode` and `invalidInputCode`; `OperationResult` carries an optional `code`, and `runCommand` turns it into text for the request locale on every path (ADR-88). The `*Message` fields stay accepted and are deprecated.

## Amendment (self commands and transactional emit, 2026-12-22)

- Amended by [ADR-101](101-user-level-facts-are-user-scoped-events-and-account-audit-rows-self-service-writes-are-self-commands.md): `access` can also be `"self"`, a command on the signed-in user's own account without an organization; a `before` hook for it declares `scope: "self"`; and `emit` takes `{ tx }`, which enqueues the queued subscribers in the command's transaction, before `run` returns.

## Amendment: data-changing commands emit an event

2026-12-22, [ADR-106](106-outbound-webhooks-deliver-opted-in-organization-events-signed-in-the-standard-webhooks-format-from-the-worker-through-an-outbound-guard.md).

- **Rule.** A `defineCommand` command that writes through Prisma declares at least one event in `events` and emits it in `run`. `src/__tests__/command-events-guard.test.ts` checks it, in GatoJS and in projects.
- **What counts as a write:** `create`, `createMany`, `createManyAndReturn`, `update`, `updateMany`, `updateManyAndReturn`, `upsert`, `delete`, `deleteMany`, `$executeRaw` and `$executeRawUnsafe`, on `prisma` or on a transaction client. The test follows functions in the same file and functions imported by a relative path inside the same feature.
- **What the test does not see:** a write in `src/shared/`, in another feature, in a package or inside better-auth (`auth.api.*`), and code that is not a `defineCommand` command. It checks that an event is declared and emitted, not what it carries. The `gato-code-review` skill covers the payload.
- **Exceptions** name one command and a reason. GatoJS keeps them in `COMMANDS_WITHOUT_EVENTS` (`src/test/command-events.ts`), and a human approves each entry. A project keeps them in `command-events.project.json`: `{ "commandsWithoutEvents": { "<command key>": "<reason>" } }`. There is no wildcard, and an entry that is no longer needed fails the test.
- **Event names** say what happened: `<feature>.<subject>-<past participle>` in kebab case (`organizations.member-added`), or `<feature>.<past participle>` when the subject is the feature's own entity (`api-keys.created`). `gato new command` writes the event, its schema and the emit; `--event` sets another name.
- **An event is not a public contract by itself.** It is an extension point for code in the same project. Only an event with `"webhook": true` promises its payload to receivers outside ([ADR-61](61-domain-events-run-subscribers-after-success.md#amendment-event-identity-and-webhook-events)).

## Amendment (an input schema must accept its own output, 2026-12-26)

The input is still parsed again after the `before` hooks. Before the hooks, `runCommand` now also checks that the schema gives the same value for its own output (`isDeepStrictEqual`). Until now only a refused second parse failed, so `z.coerce.number().transform((n) => n * 100)` turned `"5"` into `50000` in silence.

| `NODE_ENV`       | Enabled hooks | A failed check                                                                               |
| ---------------- | ------------- | -------------------------------------------------------------------------------------------- |
| not `production` | any           | The command fails before the first hook                                                      |
| `production`     | none          | `run` gets the value of the first parse, with one `logger.warn` per command key in a process |
| `production`     | at least one  | The command fails before the first hook, because the parse after the hooks cannot be skipped |

- The error is a `CommandError`: `input schema of <key> does not accept its own output: move the .transform() into run`. A second parse that is refused, that throws or that gives another value fails the check. The message `before hooks returned invalid input for <key>` stays only for what a hook returned. Neither the error nor the warning holds an input value.
- Without enabled hooks `run` always gets the value of the first parse. With enabled hooks the input is always parsed again after the last hook, also when no hook returned a value, because a hook can change the input in place. The organization check runs in every case, on the value that `run` gets.
- Production without hooks does not fail, because the difference can depend on the data: trimming a text and then cutting it works for most texts and must not fail for some users only.
- Rejected: skipping the second parse when a command has no hooks. It hides the problem until the first hook arrives, and then the data changes in silence.
- Known limits: a value made inside a `.transform()` on each parse (an id, a date) counts as a change; a `.transform()` that changes a `z.date()` value in place, or a value that happens to stay the same (`0 * 100`), is not seen. On Node 22 `isDeepStrictEqual` says that two separate invalid dates differ, wherever they are (a field, a list, a Map key or value, a Set member), so a `.transform()` that makes an invalid `Date` on each parse fails the check; `z.date()` and `z.coerce.date()` refuse an invalid date before that, `NaN` is equal everywhere, and Node 24 says the dates are equal.
- The switch is `NODE_ENV`, not `TARGET_ENV`: a built server on staging acts like production ([ADR-78](78-target-env-names-where-the-app-runs-and-node-env-only-says-how-it-was-built.md)).
- Code: `src/shared/lib/commands/repeatable-input.ts` and `run-command.ts`. Enforcement: `src/shared/lib/commands/__tests__/run-command-input-twice.test.ts`, and `scripts/gato/__tests__/shipped-commands-accept-their-own-input.test.ts` for the commands GatoJS ships.
