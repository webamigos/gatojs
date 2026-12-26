# Outbound webhooks module: plan

Spec: [`2026-12-19-webhooks-module.md`](../specs/2026-12-19-webhooks-module.md). **Decisions accepted by the owner on 2026-12-19:** spec D1 to D16 and open questions 1 to 7 as recommended, except open question 2: the transactional emit is not a task of this plan; it is task T1b of the user events plan (see "Prerequisites"). The plan's own open questions are answered at the end. **Added by the owner on 2026-12-19:** task T0, an architecture test that every data-changing command declares and emits an event, so the event catalog is complete before T4 publishes events as webhooks (spec D17). Base when written: `origin/main` at `a90a1618` (GatoJS 0.120.1, core 0.75.0, `jobs` 0.14.0, `encryption` 0.4.0, `api-keys` 0.9.0, `uploads` 0.11.0, `packages/gato-cli` 0.36.0, `gatoFormat` 21, latest ADR file 105, ADR 101, 103, 104 reserved). Task mode: strict (`npm run task:mode`; the GatoJS repository has `gato/gato.json`).

**Prerequisites:** task T1b "Queued subscribers enqueue in the emitter's transaction" of the user events plan ([`2026-12-17-user-events-and-self-commands.md`](2026-12-17-user-events-and-self-commands.md), ClickUp task [Events: queued subscribers enqueue in the same transaction as the write](https://app.clickup.com/t/1k61qurbwg9)) merged to `main` with that plan's release (its T10). It gives `emit(name, payload, { tx })` in commands and `emitEvent(origin, name, payload, { tx })` outside them, converts `api-keys.create`, `api-keys.revoke`, `api-keys.delete`, `uploads.delete` and `organizations.update-timezone` to pass `tx`, and brings the user event scope that D4 checks against. Re-read the base versions above when `feat/webhooks` is created; they will have moved.

Integration branch: `feat/webhooks`, created from `origin/main` after the prerequisite has merged, before T1. Every task is one branch and one PR into it; versions are bumped once, in T10, which opens the PR from `feat/webhooks` to `main`.

## Who this plan is for

A developer joining in January 2027 should be able to take any task without reading the rest of the repository first. Read in this order: the spec sections "Brief" and "Terms used in this spec", then `AGENTS.md` ("Data and organizations", "Tests that try to break the code"), then the task. Each task names why it exists, its files and signatures, its behaviors with literal expected values, the mutations its tests must kill, what "done" means and how to check it yourself. Skills: `.agents/skills/gato-task/SKILL.md` (how a task runs), `.agents/skills/gato-ship/SKILL.md` (task to PR), `.agents/skills/gato-new-module/SKILL.md` (T6), `.agents/skills/gato-security-review/SKILL.md` (T2, T7, T10), `.agents/skills/gato-code-review/SKILL.md` (T0 adds a rule to it).

What the feature does, in three lines: an organization admin registers an HTTPS endpoint and picks events; the app sends each event as a signed JSON POST from the background worker, with retries over three days, a delivery log, resend, and automatic disabling. Core gets an event id, an SSRF guard and signing helpers that other modules reuse; the transactional emit comes from the user events plan (prerequisite).

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked (`.gato/phase` = `implement` in its worktree).
3. `test-reviewer` runs its checklist and `npm run test:mutation:task -- <changed files>`; every surviving mutant in a changed line is killed, justified as equivalent, or message text.
4. Gates, as listed in each task. Integration tests set `INTEGRATION_DATABASE_URL` and `INTEGRATION_REDIS_URL` to the agent's own containers.

## Messages and locale

User-visible messages are i18n keys in `src/features/webhooks/i18n/{en,pl}.json` (namespace `webhooks`), error codes under `webhooks.errors.*` (ADR-88), email copy under `webhooks.emails.endpoint-disabled.*`. Behaviors assert the `en` text.

| Key                                         | pl                                                                                                                     | en                                                                                                                    |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `webhooks.nav`                              | Webhooki                                                                                                               | Webhooks                                                                                                              |
| `webhooks.title`                            | Webhooki                                                                                                               | Webhooks                                                                                                              |
| `webhooks.description`                      | Wysyłaj zdarzenia organizacji do innych systemów.                                                                      | Send organization events to other systems.                                                                            |
| `webhooks.empty`                            | Nie dodano jeszcze żadnego endpointu.                                                                                  | No endpoints yet.                                                                                                     |
| `webhooks.add`                              | Dodaj endpoint                                                                                                         | Add endpoint                                                                                                          |
| `webhooks.field-url`                        | Adres URL                                                                                                              | URL                                                                                                                   |
| `webhooks.field-description`                | Opis                                                                                                                   | Description                                                                                                           |
| `webhooks.field-events`                     | Zdarzenia                                                                                                              | Events                                                                                                                |
| `webhooks.secret-title`                     | Sekret do podpisywania                                                                                                 | Signing secret                                                                                                        |
| `webhooks.secret-once`                      | Skopiuj sekret teraz. Nie pokażemy go ponownie.                                                                        | Copy the secret now. It will not be shown again.                                                                      |
| `webhooks.status-enabled`                   | Włączony                                                                                                               | Enabled                                                                                                               |
| `webhooks.status-disabled`                  | Wyłączony                                                                                                              | Disabled                                                                                                              |
| `webhooks.status-disabled-failures`         | Wyłączony po powtarzających się błędach                                                                                | Disabled after repeated failures                                                                                      |
| `webhooks.status-disabled-gone`             | Wyłączony: odbiorca zwrócił 410 Gone                                                                                   | Disabled: the receiver answered 410 Gone                                                                              |
| `webhooks.delivery-pending`                 | Oczekuje                                                                                                               | Pending                                                                                                               |
| `webhooks.delivery-succeeded`               | Dostarczono                                                                                                            | Delivered                                                                                                             |
| `webhooks.delivery-failed`                  | Nie dostarczono                                                                                                        | Failed                                                                                                                |
| `webhooks.delivery-canceled`                | Anulowano                                                                                                              | Canceled                                                                                                              |
| `webhooks.resend`                           | Wyślij ponownie                                                                                                        | Resend                                                                                                                |
| `webhooks.send-test`                        | Wyślij wiadomość testową                                                                                               | Send test message                                                                                                     |
| `webhooks.rotate-secret`                    | Wygeneruj nowy sekret                                                                                                  | Rotate secret                                                                                                         |
| `webhooks.rotate-note`                      | Poprzedni sekret działa jeszcze przez 24 godziny.                                                                      | The previous secret keeps working for 24 hours.                                                                       |
| `webhooks.enable`                           | Włącz                                                                                                                  | Enable                                                                                                                |
| `webhooks.disable`                          | Wyłącz                                                                                                                 | Disable                                                                                                               |
| `webhooks.delete`                           | Usuń endpoint                                                                                                          | Delete endpoint                                                                                                       |
| `webhooks.delete-confirm`                   | Usunąć endpoint i jego historię dostaw?                                                                                | Delete the endpoint and its delivery log?                                                                             |
| `webhooks.errors.invalid-url`               | Podaj adres https:// do publicznego serwera.                                                                           | Enter an https:// address of a public server.                                                                         |
| `webhooks.errors.host-not-allowed`          | Ten adres nie jest dozwolony w tej aplikacji.                                                                          | This address is not allowed in this app.                                                                              |
| `webhooks.errors.unknown-event`             | Wybierz zdarzenia z listy.                                                                                             | Choose events from the list.                                                                                          |
| `webhooks.errors.no-events`                 | Wybierz co najmniej jedno zdarzenie.                                                                                   | Choose at least one event.                                                                                            |
| `webhooks.errors.limit-reached`             | Organizacja może mieć najwyżej 10 endpointów.                                                                          | An organization can have at most 10 endpoints.                                                                        |
| `webhooks.errors.endpoint-not-found`        | Nie znaleziono endpointu.                                                                                              | Endpoint not found.                                                                                                   |
| `webhooks.errors.delivery-not-found`        | Nie znaleziono dostawy.                                                                                                | Delivery not found.                                                                                                   |
| `webhooks.errors.endpoint-disabled`         | Endpoint jest wyłączony.                                                                                               | The endpoint is disabled.                                                                                             |
| `webhooks.errors.rotation-pending`          | Poprzedni sekret jest jeszcze ważny. Spróbuj po jego wygaśnięciu albo usuń endpoint i dodaj go ponownie.               | The previous secret is still valid. Try again after it expires, or delete the endpoint and add it again.              |
| `webhooks.errors.failed`                    | Nie udało się zapisać zmian webhooka.                                                                                  | The webhook change could not be saved.                                                                                |
| `webhooks.emails.endpoint-disabled.subject` | Webhook „{description}” został wyłączony                                                                               | Webhook "{description}" was disabled                                                                                  |
| `webhooks.emails.endpoint-disabled.body`    | Od {days} dni nie udało się dostarczyć zdarzeń do {host}. Ostatni błąd: {error}. Sprawdź endpoint i włącz go ponownie. | Events could not be delivered to {host} for {days} days. Last error: {error}. Check the endpoint and enable it again. |
| `webhooks.emails.endpoint-disabled.cta`     | Otwórz endpoint                                                                                                        | Open the endpoint                                                                                                     |
| `webhooks.audit.endpoint-created`           | Dodano endpoint webhooka                                                                                               | Webhook endpoint added                                                                                                |
| `webhooks.audit.endpoint-updated`           | Zmieniono endpoint webhooka                                                                                            | Webhook endpoint changed                                                                                              |
| `webhooks.audit.endpoint-enabled`           | Włączono endpoint webhooka                                                                                             | Webhook endpoint enabled                                                                                              |
| `webhooks.audit.endpoint-disabled`          | Wyłączono endpoint webhooka                                                                                            | Webhook endpoint disabled                                                                                             |
| `webhooks.audit.endpoint-auto-disabled`     | Endpoint webhooka wyłączony automatycznie                                                                              | Webhook endpoint disabled automatically                                                                               |
| `webhooks.audit.endpoint-deleted`           | Usunięto endpoint webhooka                                                                                             | Webhook endpoint deleted                                                                                              |
| `webhooks.audit.secret-rotated`             | Wygenerowano nowy sekret webhooka                                                                                      | Webhook secret rotated                                                                                                |
| `webhooks.audit.delivery-resent`            | Ponownie wysłano zdarzenie webhooka                                                                                    | Webhook delivery resent                                                                                               |
| `webhooks.audit.test-sent`                  | Wysłano testową wiadomość webhooka                                                                                     | Webhook test message sent                                                                                             |
| `webhooks.permissions.manage`               | Zarządzanie webhookami                                                                                                 | Manage webhooks                                                                                                       |

## Waves

| Wave        | Tasks          | Notes                                                                                                                                                                                                                                                                                                                                                             |
| ----------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1           | T0, T1, T2, T3 | disjoint files: `src/__tests__/command-events-guard.test.ts`, `packages/gato-cli/src/scaffold/`, `src/features/uploads/` and the code review skill; events library; `src/shared/lib/outbound/` and `gato-config-security.ts`; `src/shared/lib/signing/` and `outbound/retry.ts` (T3 creates only `retry.ts` in the folder T2 owns, agree the file split up front) |
| 2           | T4             | after T0 (the catalog it flags is complete); `packages/gato-cli/src/generate/` and `extension-points.json` files                                                                                                                                                                                                                                                  |
| 3           | T5, T6         | T5 after T4; T6 after T0, T2, T3, T4. T6 edits only `src/features/webhooks/` and `prisma/schema/webhooks.prisma`                                                                                                                                                                                                                                                  |
| 4           | T7             | needs T1, T2, T3, T6                                                                                                                                                                                                                                                                                                                                              |
| 5           | T8, T9         | UI; docs and ADRs                                                                                                                                                                                                                                                                                                                                                 |
| 6           | T10            | versions, release note, security and branch review, PR to `main`                                                                                                                                                                                                                                                                                                  |
| after merge | T11            | gatojs-docs and gatojs-website                                                                                                                                                                                                                                                                                                                                    |

## Task table

| Task | Title                                                       | Branch                                  | Depends on           | Who                        | Model  | Estimate |
| ---- | ----------------------------------------------------------- | --------------------------------------- | -------------------- | -------------------------- | ------ | -------- |
| T0   | Every data-changing command declares and emits an event     | `feat/webhooks-t0-command-events`       | none                 | senior                     | opus   | 2 days   |
| T1   | Event id and `occurredAt` on every event                    | `feat/webhooks-t1-event-id`             | none                 | senior                     | opus   | 0.5 day  |
| T2   | Outbound guard and `security.outbound`                      | `feat/webhooks-t2-outbound`             | none                 | senior                     | opus   | 2 days   |
| T3   | Signing and retry helpers                                   | `feat/webhooks-t3-signing`              | none                 | senior with junior pairing | opus   | 1 day    |
| T4   | `webhook` flag in the extension point catalog               | `feat/webhooks-t4-catalog`              | T0                   | senior                     | opus   | 1 day    |
| T5   | Payload contract snapshot and comparator                    | `feat/webhooks-t5-schemas`              | T4                   | senior                     | opus   | 1.5 days |
| T6   | Module, data model, endpoint commands and queries           | `feat/webhooks-t6-module`               | T0, T2, T3, T4       | senior                     | opus   | 2.5 days |
| T6b  | Outbound and signing hardening                              | `feat/webhooks-t6b-outbound-hardening`  | T2, T3               | senior                     | opus   | 0.5 day  |
| T6c  | A module that needs a disabled module stops the start       | `feat/webhooks-t6c-module-requirements` | none                 | mid                        | opus   | 0.5 day  |
| T7   | Delivery pipeline, auto-disable, resend and test            | `feat/webhooks-t7-delivery`             | T1, T2, T6, T6b, T6c | senior                     | opus   | 4 days   |
| T8   | Webhooks pages                                              | `feat/webhooks-t8-ui`                   | T6, T7               | junior with senior review  | sonnet | 2 days   |
| T9   | ADR-106, amendments, AGENTS.md, skills                      | `docs/webhooks-t9-adr`                  | T7                   | junior                     | sonnet | 1 day    |
| T10  | Versions, `gatoFormat`, release note, reviews, PR to `main` | `chore/webhooks-t10-release`            | T0 to T9             | junior with senior review  | sonnet | 0.5 day  |
| T11  | gatojs-docs and gatojs-website                              | (other repositories)                    | T10 merged           | junior                     | sonnet | 1 day    |

Total: about 19 working days for one developer with review (the transactional emit, 1.5 days, moved to the user events plan; T7 grew by half a day for the stalled-delivery recovery, the atomic claim and the fan-out recovery; T0, 2 days, added on 2026-12-19); with two lanes about 13. Critical path: T0, T4, T6, T7, T8, T10 (about 12 days).

## T0. Every data-changing command declares and emits an event

**Branch:** `feat/webhooks-t0-command-events` · Depends on: none (the prerequisite user events release gives `users.set-role` its event, see "Backfill") · Status: todo · Who: senior · Estimate: 2 days

Why: webhooks can publish only events that exist (T4 picks them from the catalog). Nothing stops a command from writing organization data without announcing it, so the catalog has silent holes: on `a90a1618`, `users.set-role` changes a global role and emits nothing (user events T3 fixes that one), and `gato new command` (`packages/gato-cli/src/scaffold/templates/command.ts`) generates commands with no `events`, so every scaffolded project command starts with a hole. Owner decision 2026-12-19 (spec D17): an architecture test, built like `src/__tests__/server-entrypoints-guard.test.ts`, turns "writes but emits nothing" into a failing test; a named exception with a reason is the only way out. Declaring an event this way does not make it a public contract: it is an in-process extension point (`experimental` when scaffolded); only `"webhook": true` (T4, spec D3 and D6) publishes a payload to third parties.

Versions: none (integration branch); T10 bumps core, `uploads` and `packages/gato-cli` (see "Versions").

Seams:

- `src/__tests__/command-events-guard.test.ts` (new, core; add it to `gato/modules/core.json` next to `src/__tests__/server-entrypoints-guard.test.ts`). The analysis is in `src/test/command-events.ts` (shipped by core through `src/test/**`, so the scaffold test can run it on a generated project); it parses with the TypeScript compiler API and exports:
  - `findCommandEventProblems(input: { files: readonly { path: string; source: string }[]; exceptions: ReadonlyMap<string, string>; exceptionsLabel: string; mode: "repository" | "project"; installedFeatures: ReadonlySet<string> }): string[]`.
  - It scans every non-test `.ts`/`.tsx` file under `src/` for calls of `defineCommand` imported from `@/shared/lib/commands/define-command` (named import or alias) with an object literal argument, and reads `key` (string literal), `events` (array literal of string literals, `as const` allowed; absent counts as none) and `run` (arrow function, function expression or method).
  - A **write** is a call `<p>.<model>.<method>(...)` with `method` one of `create`, `createMany`, `createManyAndReturn`, `update`, `updateMany`, `updateManyAndReturn`, `upsert`, `delete`, `deleteMany`, or `<p>.$executeRaw` (tagged template or call) and `<p>.$executeRawUnsafe(...)`, where `<p>` is a binding of `prisma` from `@/shared/lib/prisma` (aliases as in the guard test), a parameter of a callback passed to `<prisma>.$transaction`, or a parameter typed `Prisma.TransactionClient`. Reads (`find*`, `count`, `aggregate`, `groupBy`, `$queryRaw`) are not writes.
  - Reach: the `run` body, local top-level functions it calls (transitively), and exported top-level functions of files it imports by a relative path inside the same `src/features/<x>/` (transitively, cycle-safe). So `users.ban` counts as writing through `applyBan` in `./account-write`. Not followed: `@/shared/**`, other features, `packages/`, better-auth (`auth.api.*`).
  - An **emit** is a call of `run`'s third parameter, whatever its name, whose first argument is a string literal listed in `events`; the `{ tx }` third argument from user events T1b is allowed. Emitting an undeclared name already throws `CommandError` at runtime (`run-command.ts` `eventRecorder`) and is not repeated here.
  - `COMMANDS_WITHOUT_EVENTS: ReadonlyMap<string, string>` (command key to reason): the GatoJS list, content in "Backfill". An entry is stale, and a problem, when its command now emits a declared event, or when no command has the key while `src/features/<module of the key>/` exists (an entry of a module the project did not install is skipped, like `isOfMissingFeature` in the guard test).
  - Project exceptions: `command-events.project.json` at the repository root, `{ "commandsWithoutEvents": { "<command key>": "<reason>" } }`, read when present and merged with `COMMANDS_WITHOUT_EVENTS`; the same stale rule; a reason is a non-empty trimmed string; no wildcard. In the GatoJS repository (`gato/gato.json` exists) the file must not exist. `readProjectExceptions(source: string | null, mode: "repository" | "project"): { exceptions: ReadonlyMap<string, string>; problems: string[] }` reads its content.
- `.agents/skills/gato-code-review/SKILL.md`, section "6. Code": one bullet on payload completeness (text in behavior 13), because the test cannot judge what a payload carries.
- `packages/gato-cli/src/scaffold/` (critical in `packages/gato-cli/mutation-gate.json`): `kinds/command.ts` gains `--event <name>`; `names.ts` gains `commandEventName(input: { feature: string; kind: CommandKindName; model: string | null; event: string | undefined }): string | null`; `templates/command.ts` gives `run` the `emit` parameter, `events: ["<name>"]` and the `emit` call after the write; new `templates/events.ts` with `addEventSchema(previous: string | null, input: { path: string; name: string; fields: Readonly<Record<string, string>> }): { next: string } | { problem: string }` (creates `src/features/<x>/events.ts` with `defineEvents` when missing, adds one entry otherwise); `templates/extension-points.ts` gains an `events` section, written like `commands` (`experimental`). The CLI report's next steps add `Add the fields a subscriber needs to <name> in src/features/<x>/events.ts`.
- `src/features/uploads/events.ts`, `src/features/uploads/extension-points.json`, `src/features/uploads/services/commands/create-upload.ts`: the `uploads.created` backfill.

**Event naming rule** (decision; all 22 events on `main` follow it): `<feature>.<subject>-<past participle>` in kebab case, naming what happened (`organizations.member-added`, `users.invitation-canceled`), and `<feature>.<past participle>` when the subject is the feature's own entity (`api-keys.created`, `uploads.deleted`). The scaffold applies it mechanically: the subject is the model in kebab case, dropped when the feature name equals it or equals it plus `s` or `es` (`Invoice` in `invoices` gives `invoices.created`; `LineItem` in `invoices` gives `invoices.line-item-created`); the participle is `created`, `updated` or `deleted` by `--kind`. `--event` overrides the name; it must start with `<feature>.` and be kebab case (the scaffold cannot check the tense; review does).

**Scaffolded payload:** `{ <modelCamel>Id: z.string() }` (`invoiceId`), the shape of `uploads.deleted` and `api-keys.revoked`; for `custom` with `--event`, `z.object({})`. Never `organizationId` (the bus rejects it; the envelope carries it).

**`custom` gets no event unless `--event` is given:** its skeleton writes nothing, so the test has nothing to flag; whoever adds a write gets the test's message (behavior 1) with the file and line. Asking for a name before the command's effect exists would produce placeholder names.

**Why `command-events.project.json` at the root:** the precedents are `mutation-gate.project.json` and T5's `webhook-schemas.project.json`: project-owned JSON next to the list GatoJS owns, never touched by `gato update`, and its diff shows in review. A missing file means "no exceptions", so `gato generate` does not create it (unlike `webhook-schemas.project.json`, where a missing file would be ambiguous). Entries are per command, with no switch for the whole test: a team that opts out names each command and why, and every new command is still checked.

**Backfill.** Inventory at `a90a1618`, checked 2026-12-19; re-check when the branch starts, because the user events release changes the `users.*` commands.

| Command (`defineCommand`)                                           | Write the test sees                                                                      | Events at `a90a1618`                                                        | In this task                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `organizations.update-timezone`                                     | `prisma.organization.update`                                                             | `organizations.timezone-changed`                                            | passes                                                                                                                                                                                                                                                                                                             |
| `uploads.delete`                                                    | `prisma.upload.deleteMany`                                                               | `uploads.deleted`                                                           | passes                                                                                                                                                                                                                                                                                                             |
| `api-keys.create`, `api-keys.revoke`, `api-keys.delete`             | `tx.apiKey.create` and `tx.$executeRaw` (advisory lock); `updateMany`; `deleteMany`      | `api-keys.created`, `api-keys.revoked`, `api-keys.deleted`                  | passes                                                                                                                                                                                                                                                                                                             |
| `users.invite`                                                      | `prisma.invitation.create`, `prisma.invitation.delete`                                   | `users.invited`, `organizations.member-added`                               | passes                                                                                                                                                                                                                                                                                                             |
| `users.ban`, `users.unban`, `users.revoke-sessions`, `users.remove` | `applyBan`, `applyUnban`, `purgeSessions`, `applyRemove` in `account-write.ts`           | `users.banned`, `users.unbanned`, `users.sessions-revoked`, `users.removed` | passes                                                                                                                                                                                                                                                                                                             |
| `users.set-role`                                                    | `applyRole` in `account-write.ts` (`tx.user.updateMany`, `tx.session.deleteMany`)        | none                                                                        | passes once user events T3 (prerequisite) adds `users.role-changed` `{ userId, previousRole, role }`; if that has not merged, wait: no exception for it                                                                                                                                                            |
| `users.start-impersonation`                                         | `prisma.session.deleteMany` in `revokeCreatedSession`, reached through `startAsTarget`   | none                                                                        | exception in `COMMANDS_WITHOUT_EVENTS`, reason: `better-auth creates the impersonation session (auth.api.impersonateUser) and users.impersonation-started is emitted at that edge (src/shared/lib/auth/impersonation-emit.ts); the only Prisma write in run deletes the half-created session when the start fails` |
| `users.send-password-reset`                                         | none (better-auth stores the token)                                                      | `users.password-reset-sent`                                                 | not flagged                                                                                                                                                                                                                                                                                                        |
| `jobs.run-now`                                                      | none inside the feature (`enqueueJob` and `trackAudit` are shared helpers, not followed) | none                                                                        | not flagged; no event: an operator action of a global admin, audited as `job.triggered`                                                                                                                                                                                                                            |
| `jobs.retry`                                                        | none (BullMQ in Redis)                                                                   | none                                                                        | not flagged; audited as `job.retried`                                                                                                                                                                                                                                                                              |

Writes outside `defineCommand`, which the test cannot see (for the record; only the first changes here):

| Function                                                                                        | Write                                                            | Event today                                                                                    | In this task                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createUpload` (`src/features/uploads/services/commands/create-upload.ts`, `POST /api/uploads`) | `prisma.upload.create`                                           | none                                                                                           | add `uploads.created` `{ uploadId: z.string(), purpose: z.string(), mimeType: z.string(), size: z.number().int().nonnegative() }`, `experimental`, no `webhook` flag; no `fileName` (free text a user chose, may carry personal data, spec D3); the create and `emitEvent(eventOrigin(context), "uploads.created", payload, { tx })` in one `prisma.$transaction`, `afterCommit()` after it (user events T1b) |
| `enterOrganizationCommand`                                                                      | `prisma.session.update` (`activeOrganizationId`)                 | none                                                                                           | none: session state, not organization data; a service-mode entry already writes an audit row                                                                                                                                                                                                                                                                                                                  |
| `acceptInvitationCommand`, `changePasswordCommand`, `updateAccountNameCommand`                  | `auth.api.*`                                                     | `users.invitation-accepted` at the better-auth edge; account events from user events T2 and T6 | none                                                                                                                                                                                                                                                                                                                                                                                                          |
| `joinOrganizationCommand`, `createOrganizationWithOwnerCommand`                                 | `prisma.member.create` with `invitation.update`; nested `create` | `organizations.member-added` (`signup-events.ts`); `organizations.created`                     | none                                                                                                                                                                                                                                                                                                                                                                                                          |

The webhooks module's own commands (T6, T7) declare events from the start (see their seams), so they need no entry.

### Behaviors

Fixture sources live in the test; line numbers below are the fixture's.

1. Fixture `src/features/invoices/services/commands/archive-command.ts`: `defineCommand({ key: "invoices.archive", module: "invoices", ... })` whose `run` calls `prisma.invoice.updateMany(...)` on line 9 and declares no `events`; mode `project` -> `["command invoices.archive writes with prisma.invoice.updateMany (src/features/invoices/services/commands/archive-command.ts:9) but declares no event. Declare one in src/features/invoices/events.ts named invoices.<subject>-<past tense>, such as organizations.member-added, add it to the events section of src/features/invoices/extension-points.json and to the command's events, then call emit(\"<name>\", payload) after the write. If the write is not a domain change, add \"invoices.archive\" with a reason to command-events.project.json."]`. Mode `repository` -> the same, with the last sentence `If the write is not a domain change, add "invoices.archive" with a reason to COMMANDS_WITHOUT_EVENTS in src/test/command-events.ts; a human approves the entry.`
2. The same with `events: []` -> the message of behavior 1; with the exception `["invoices.archive", "writes only a cache row"]` -> `[]`.
3. The write moved into a local helper `archiveRow()` (line 4) called from `run` -> the message names `prisma.invoice.updateMany (src/features/invoices/services/commands/archive-command.ts:4)`; moved into `export async function archiveRow()` of `src/features/invoices/services/commands/archive-write.ts` (line 3), imported as `./archive-write` -> names `src/features/invoices/services/commands/archive-write.ts:3`; moved into a helper imported from `@/shared/lib/fixture-write` -> `[]` (pinned limit).
4. `prisma.$transaction(async (db) => { await db.invoice.update(...) })` -> the message names `db.invoice.update`; `tx.$executeRaw` as a tagged template inside a transaction callback -> names `tx.$executeRaw`.
5. A `run` with only `findMany`, `count` and `$queryRaw` -> `[]`.
6. `events: ["invoices.archived"]`, a write, no emit -> `["command invoices.archive declares events invoices.archived but run never emits one. Call emit(\"invoices.archived\", payload) after the write in src/features/invoices/services/commands/archive-command.ts; a declared event that is never emitted reaches no subscriber."]`.
7. `emit(eventName, payload)` with a variable on line 12 -> `["command invoices.archive emits an event whose name is not a string literal (src/features/invoices/services/commands/archive-command.ts:12). Write the name as a string literal from events so this test can read it."]`.
8. The third parameter named `announce`, calling `announce("invoices.archived", { invoiceId: id })` -> `[]`; `emit("invoices.archived", { invoiceId: id }, { tx })` -> `[]`.
9. Stale entries (mode `repository`, label `COMMANDS_WITHOUT_EVENTS`): entry `users.start-impersonation` while the fixture command emits `users.impersonation-started` -> `["COMMANDS_WITHOUT_EVENTS entry users.start-impersonation is stale: the command emits users.impersonation-started now. Remove the entry."]`; entry `ghost.cmd` with `ghost` in `installedFeatures` and no such command -> `["COMMANDS_WITHOUT_EVENTS entry ghost.cmd is stale: no command has this key. Remove the entry."]`; `ghost` not installed -> `[]`. In mode `project` an entry from the file uses the label `command-events.project.json`.
10. Project file checks: `{ "commandsWithoutEvents": { "invoices.archive": "  " } }` -> `["command-events.project.json: commandsWithoutEvents[\"invoices.archive\"] needs a reason"]`; `{ "commandsWithoutEvents": { "*": "all" } }` -> `["command-events.project.json: \"*\" is not a command key; list each command"]`; the file present in the GatoJS repository -> `["command-events.project.json is for projects; in the GatoJS repository add the entry to COMMANDS_WITHOUT_EVENTS with a reason"]`.
11. The real repository: the test over `src/` with `COMMANDS_WITHOUT_EVENTS` -> `[]`; the keys of `COMMANDS_WITHOUT_EVENTS` are exactly `["users.start-impersonation"]`.
12. Integration: `createUpload` of a fixture PNG with purpose `editor-image` in `org-1` -> a plain subscriber of `uploads.created` receives `{ uploadId: <the new row's id>, purpose: "editor-image", mimeType: "image/jpeg", size: <the new row's size> }` (`editor-image` re-encodes the PNG to JPEG) and no `fileName` key; a queued subscriber whose enqueue throws -> no `uploads` row for `org-1` (the stored object is deleted, and a failed delete is logged, as when the row create fails today).
13. `.agents/skills/gato-code-review/SKILL.md` section 6 contains the bullet: `An event payload carries what a subscriber needs without reading the database again: the id of what changed and, for an update, the fields that changed with their previous and new values (as organizations.timezone-changed { previous, timezone }). No organizationId (the envelope carries it), no secret, no free text a user typed unless the event exists to carry it. The command events test checks only that an event is declared and emitted, not what it carries.`
14. Scaffold, fixture project with model `Invoice` in feature `invoices`: `gato new command invoices create-invoice --kind create --model Invoice` -> the command file contains `events: ["invoices.created"],`, a `run` whose parameters are `(_input, context, emit)` and `emit("invoices.created", { invoiceId: created.id });` on the line after the `create`; the new `src/features/invoices/events.ts` is exactly `import { z } from "zod";\nimport { defineEvents } from "@/shared/lib/events/define-events";\n\nexport const events = defineEvents({\n  "invoices.created": z.object({ invoiceId: z.string() }),\n});\n`; the catalog has `events["invoices.created"]` = `{ "stability": "experimental", "description": "Invoice created" }`.
15. `--kind update --model LineItem` in `invoices` -> event `invoices.line-item-updated`, payload `{ lineItemId: z.string() }`, `emit("invoices.line-item-updated", { lineItemId: id });` after the not-found check; `--kind delete --model Invoice` -> `invoices.deleted`, emitted after the not-found check.
16. `--kind custom` without `--event` -> no `events` property, no `emit`, `events.ts` unchanged; `--kind custom --event invoices.reminder-sent` -> `events: ["invoices.reminder-sent"]`, schema `z.object({})`, `emit("invoices.reminder-sent", {});` before the return.
17. Refusals: `--event billing.created` in `invoices` -> `Event "billing.created" must start with "invoices."`; `--event invoices.Created` -> `Event "invoices.Created" must be kebab case after "invoices."`; an event already in `events.ts` -> `Event invoices.created is already declared in src/features/invoices/events.ts; pass --event <name>`; an `events.ts` without a readable `defineEvents({` -> `Cannot edit events in src/features/invoices/events.ts; add invoices.created by hand`.
18. Property (`test.prop`): for any kebab feature `f` and kebab model `m` with `m`, `m + "s"` and `m + "es"` all different from `f`, `commandEventName({ feature: f, kind: "create", model: <pascal of m>, event: undefined })` -> `f + "." + m + "-created"`; with `f` = `m + "s"` -> `f + ".created"`.
19. The scaffold smoke test (fixture project of behavior 14, after `gato generate`) -> the command events test passes on it.
20. A `defineCommand` call on line 4 of the behavior 1 file without a readable key (no argument, a definition that is not an object literal, no `key`, a `key` that is not a string literal) -> `["a defineCommand call has no key this test can read (src/features/invoices/services/commands/archive-command.ts:4). Pass an object literal with key as a string literal, such as \"invoices.archive\"."]`, also with an exception for `invoices.archive`; two such calls -> one problem each, with its own line.
21. Key `invoices.archive` on a call on line 4 whose `run` is missing or cannot be resolved (wrapped in a call such as `withRetry(...)`, imported from outside the feature, a name the file does not define), with or without `events` -> `["command invoices.archive has a run this test cannot read (src/features/invoices/services/commands/archive-command.ts:4). Write run as a function in this file or import one from the same feature."]`; with an exception for `invoices.archive` -> `[]`.

Known limits, pinned by the tests (a write reached only this way is not seen):

- a helper in `@/shared/**` or another feature;
- a helper that is a method of an object, a default export of a constant or arrow function, or a re-export through an `index.ts`;
- a client used through bracket access (`prisma["invoice"]`), a cast (`(prisma as Db)`) or a destructured transaction parameter.

### Mutations to kill

- A write method dropped from the list (each of `update`, `deleteMany`, `upsert`, `$executeRaw`) -> behaviors 1, 4.
- Transaction callback parameters not treated as Prisma -> behavior 4.
- Relative imports inside the feature not followed -> behavior 3.
- `events: []` treated as a declaration -> behavior 2.
- Any call, or any first argument, counted as an emit -> behaviors 6, 7.
- Stale-entry check removed, or a missing feature not skipped -> behavior 9.
- Empty reason or wildcard accepted, or the project file accepted in the GatoJS repository -> behavior 10.
- Scaffold: emit missing or before the write, subject not dropped, `custom` given an event by default -> behaviors 14 to 16.
- `--event` prefix or kebab check removed -> behavior 17.

Done when: behaviors pass, the real repository has exactly one exception (`users.start-impersonation`), the `packages/gato-cli` mutation gate passes for `src/scaffold/`, `npm run gato -- generate` leaves no diff, `npm run verify` is green.

How to verify yourself: `npm run test -- command-events-guard`; remove `emit("uploads.deleted", ...)` from `upload-commands.ts` locally and run it again: the message names the command, the file and what to do; revert. In a scratch project from `create-gato-app`, run `npm run gato -- new command <feature> <name> --kind create --model <Model>`, then `npm run verify`.

Gates: `npm run verify`; `npm run test:integration` (behavior 12); `npm run test:mutation:task -- <files>` at the root and in `packages/gato-cli`; the `gato-code-review` skill.

## T1. Event id and `occurredAt` on every event

**Branch:** `feat/webhooks-t1-event-id` · Depends on: none · Status: todo · Who: senior · Estimate: 0.5 day

Why: a webhook receiver deduplicates by `webhook-id`, which must be the same for every retry and resend of one event, so the event needs an id when it is emitted. Today the envelope has none (`src/shared/lib/events/define-events.ts:20-27`). Spec D1.

Why this task stays here and not in the user events plan: the transactional emit (user events T1b) does not need a public id, and the user events plan needs only an internal per-emit id for user-event job keys (its decision 12, one `randomUUID()` per `emit`). Webhooks are the first consumer of a public `event.id`. This task makes that per-emit id the envelope's `id`, so there is one id per emit, not two.

Versions: none (integration branch).

Seams:

- `src/shared/lib/events/define-events.ts`: `DomainEvent` gains `readonly id: string` and `readonly occurredAt: string` (ISO 8601 with milliseconds and `Z`).
- `src/shared/lib/events/event-bus.ts`: `EventBusInput` gains `newId?: () => string` and `now?: () => Date` (defaults `newId` from `@/shared/lib/ids` and `() => new Date()`); `emit` sets both on the frozen envelope after the payload parse, for organization and user events; `defaultJobKey` is unchanged for organization events, and for user events it hashes `event.id` in place of the per-emit `randomUUID()` of user events decision 12 (same behavior: one job per emit). The transactional path of user events T1b (`emit(..., { tx })` and its `afterCommit`) reuses the same envelope, so the queued and the plain subscribers see the same `id`.
- `src/shared/lib/devtools/kinds.ts`: `EventEntryData` gains `id: string | null` (`null` for emits rejected before an envelope exists; `depth-exceeded` keeps its id).
- Tests that build envelopes by hand (`src/shared/lib/events/__tests__/`, audit subscriber tests) get the two fields; no behavior of an existing subscriber changes.

### Behaviors

1. A bus built with `newId: () => "0190a000-0000-7000-8000-000000000001"` and `now: () => new Date("2026-12-19T10:00:00.000Z")`; `emit({ organizationId: "org-1", actorUserId: "u-1" }, "organizations.timezone-changed", { previous: null, timezone: "Europe/Warsaw" })` -> the subscriber receives `{ id: "0190a000-0000-7000-8000-000000000001", occurredAt: "2026-12-19T10:00:00.000Z", name: "organizations.timezone-changed", scope: "organization", organizationId: "org-1", actorUserId: "u-1", serviceMode: false, impersonatedBy: null, payload: { previous: null, timezone: "Europe/Warsaw" } }`, frozen.
2. Two emits with the same origin and payload on a bus with the real `newId` -> two different `id` values, both matching `/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/`.
3. A queued subscriber without `jobKey` receives two emits with an identical payload -> `enqueueJob` called twice with the **same** `jobKey` (unchanged deduplication); a queued subscriber with `jobKey: (event) => event.id` -> two different keys. A user event emitted twice with the same payload -> two different default keys (user events decision 12 still holds).
4. An emit rejected with `"unknown-event"`, `"scope-mismatch"` or `"invalid-payload"` -> the dev console entry has `id: null` and that `rejected` value; an emit over the depth limit (`rejected: "depth-exceeded"`) already has an envelope -> its entry keeps that envelope's `id`; a successful emit -> `id` equals the envelope id.
5. A subscriber that tries `event.id = "x"` in strict mode -> throws `TypeError`; the next subscriber sees the original id.
6. `emit(origin, "api-keys.created", payload, { tx: "tx-1" })` with one queued and one plain subscriber, then `afterCommit()` -> the queued payload function and the plain subscriber see the same `event.id`.

### Mutations to kill

- `id` or `occurredAt` missing from the envelope -> behavior 1.
- One id per bus instead of per emit -> behavior 2.
- `defaultJobKey` of an organization event switched to the event id -> behavior 3 (a user event hashes `event.id` by design).
- Envelope not frozen after adding fields -> behavior 5.
- A second id minted in `afterCommit` -> behavior 6.

Done when: every behavior passes, existing event, command and audit tests pass with only the added fields, `npm run verify` is green.

How to verify yourself: `npm run test -- src/shared/lib/events src/features/audit-logs`; in `npm run dev`, change the organization timezone and see the event's `id` in the dev console Events tab.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill.

## T2. Outbound guard and `security.outbound`

**Branch:** `feat/webhooks-t2-outbound` · Depends on: none · Status: todo · Who: senior · Estimate: 2 days

Why: the worker will POST to URLs typed by organization admins. Without a guard, `https://169.254.169.254/...`, `http://localhost:5432` or a hostname that later resolves to `10.0.0.5` (DNS rebinding) reaches internal services. Spec D10, security review section 9 (`docs/specs/2026-12-05-security-review.md:122`). The guard is core so the delivery channels module reuses it (D15).

Versions: none (integration branch).

Seams:

- `src/shared/lib/outbound/policy.ts`: `export interface OutboundPolicy { allowedHosts?: readonly string[]; allowPrivateNetworks?: boolean; allowHttp?: boolean }`; `export function outboundPolicy(config: GatoConfig, targetEnv: TargetEnv): OutboundPolicy` (`allowHttp` true only for `local` and `test`); `export function outboundStartupWarning(policy: OutboundPolicy): string | null` (T7 logs it).
- `src/shared/lib/outbound/blocked-address.ts`: `export function isBlockedAddress(address: string, options?: { allowPrivateNetworks?: boolean }): boolean` (ranges of spec D10; `allowPrivateNetworks` lifts only `10/8`, `172.16/12`, `192.168/16`, `100.64/10`, `fc00::/7`, and never the cloud metadata addresses `100.100.100.200` and `fd00:ec2::254` inside them).
- `src/shared/lib/outbound/check-url.ts`: `export type OutboundUrlProblem = "invalid-url" | "scheme" | "credentials" | "host" | "port" | "not-allowed"`; `export function checkOutboundUrl(url: string, policy: OutboundPolicy): { ok: true; url: URL } | { ok: false; problem: OutboundUrlProblem }`. No DNS.
- `src/shared/lib/outbound/safe-fetch.ts`: `export interface SafeFetchResult { status: number; headers: Record<string, string>; bodySnippet: string; durationMs: number }`; `export type SafeFetchErrorCode = "blocked-address" | "dns" | "connect" | "timeout" | "tls" | "response-too-large"`; `export class SafeFetchError extends Error { name = "SafeFetchError"; code: SafeFetchErrorCode }`; `export async function safeFetch(url: string, init: { method: "POST"; headers: Record<string, string>; body: string; signal?: AbortSignal }, policy: OutboundPolicy, io?: { lookup?: LookupAll; request?: typeof https.request }): Promise<SafeFetchResult>`. Resolves with `dns.lookup(host, { all: true })`, checks every address, connects through the `lookup` option to the first checked address, never follows `3xx`, connect timeout 5 000 ms, total 15 000 ms, reads at most 65 536 bytes, keeps the first 1 024 characters.
- `src/shared/lib/modules/gato-config-security.ts`: `GatoSecurity.outbound?: { allowedHosts?: readonly string[]; allowPrivateNetworks?: boolean }`; `securityProblems` validates each host (`example.com` or `*.example.com`, lowercase, no scheme, port or path).
- `src/shared/lib/outbound/index.ts` exports the above. Add `src/shared/lib/outbound/` to `mutation-gate.json` `critical`.

### Behaviors

1. `isBlockedAddress` -> `true` for `"127.0.0.1"`, `"10.1.2.3"`, `"172.31.255.255"`, `"192.168.0.1"`, `"169.254.169.254"`, `"100.64.0.1"`, `"0.0.0.0"`, `"224.0.0.1"`, `"::1"`, `"fe80::1"`, `"fd00::1"`, `"::ffff:127.0.0.1"`, `"::ffff:a9fe:a9fe"`, `"64:ff9b::a9fe:a9fe"`; `false` for `"93.184.215.14"`, `"172.32.0.1"`, `"2606:4700::1111"`.
2. `isBlockedAddress("10.1.2.3", { allowPrivateNetworks: true })` -> `false`; `("169.254.169.254", { allowPrivateNetworks: true })` -> `true`; `("127.0.0.1", { allowPrivateNetworks: true })` -> `true`.
3. Property (`test.prop`): any IPv4 address `a.b.c.d` in `10.0.0.0/8` and its IPv4-mapped IPv6 form -> both `true`.
4. `checkOutboundUrl(url, {})`: `"https://hooks.example.com/in"` -> `ok: true`; `"http://hooks.example.com/in"` -> `problem: "scheme"`; with `{ allowHttp: true }` -> `ok: true`; `"https://user:pw@hooks.example.com"` -> `"credentials"`; `"https://localhost/x"` -> `"host"`; `"https://printer.local/x"` -> `"host"`; `"https://intranet/x"` -> `"host"`; `"https://127.0.0.1/x"` -> `"host"`; `"https://[::1]/x"` -> `"host"`; `"https://hooks.example.com:22/x"` -> `"port"`; `"https://hooks.example.com:8443/x"` -> `ok: true`; `"ftp://x.example.com"` -> `"scheme"`; `"not a url"` -> `"invalid-url"`; a URL of 2 049 characters -> `"invalid-url"`.
5. `checkOutboundUrl("https://a.partner.example/x", { allowedHosts: ["*.partner.example"] })` -> `ok: true`; `"https://partner.example/x"` -> `"not-allowed"`; `{ allowedHosts: [] }` with any host -> `"not-allowed"`.
6. `safeFetch` with a fake `lookup` returning `[{ address: "93.184.215.14", family: 4 }, { address: "10.0.0.5", family: 4 }]` -> rejects `SafeFetchError` with `code: "blocked-address"`; no request made.
7. DNS rebinding: a fake `lookup` that returns `93.184.215.14` on the first call and `127.0.0.1` on later calls -> `safeFetch` calls `lookup` exactly once and the fake `request` receives a `lookup` option that yields `93.184.215.14`; the `Host` header is `hooks.example.com`.
8. A fake server answering `302` with `Location: http://169.254.169.254/` -> result `{ status: 302 }`, exactly one request made.
9. A fake server that does not answer within 15 000 ms (fake timers) -> `SafeFetchError` `code: "timeout"`; a body of 70 000 bytes -> `code: "response-too-large"`; a body of 2 000 characters -> `bodySnippet` has 1 024 characters.
10. `applyGatoConfig(modules, defineGatoConfig({ security: { outbound: { allowedHosts: ["https://x.example"] } } }))` -> `GatoConfigError` with `security.outbound.allowedHosts[0]: use a host name such as example.com or *.example.com`.
11. `outboundPolicy(config, "production").allowHttp` -> `false`; `"local"` -> `true`; `"staging"` -> `false`.
12. `isBlockedAddress` -> `true` with and without `allowPrivateNetworks` for `"fd00:ec2::254"`, `"100.100.100.200"`, `"::ffff:100.100.100.200"`, `"64:ff9b::6464:64c8"`, `"168.63.129.16"`, `"fec0::1"`, `"64:ff9b:1::1"`, `"2002::1"`, `"2001::1"`, `"::ffff:0:5db8:d70e"`.
13. `safeFetch` error codes: a URL that `checkOutboundUrl` refuses -> `blocked-address`, before any lookup; an empty DNS answer -> `dns`; no connection within 5 000 ms of the connection attempt -> `connect`; a DNS lookup that never answers -> `timeout` at 15 000 ms; a connection lost in the middle of the body -> `connect`; an aborted `signal` -> rejects with the signal's reason.
14. `checkOutboundUrl`: a fragment -> `"invalid-url"`; `https:` on port 80 or 8080 -> `"port"`, also with `allowHttp`; `http:` on 80 or 8080 with `allowHttp` -> `ok: true`; `"https://10.0.0.5/x"` with `allowPrivateNetworks` -> `ok: true`, while loopback and metadata literals stay `"host"`; `*.partner.example` matches `a.b.partner.example`; one trailing dot of a host name is stripped before matching, and `safeFetch` sends `Host` and the TLS server name without it; an empty label (`"https://localhost../x"`, `"https://hooks..example.com/x"`) -> `"host"`.
15. `security.outbound.allowedHosts` with an IP literal (`10.0.0.5`), a single label (`intranet`), a wildcard over a single label (`*.com`) or a trailing dot (`example.com.`) -> the problem of behavior 10.
16. `outboundStartupWarning({ allowPrivateNetworks: true })` -> `security.outbound.allowPrivateNetworks is on: webhooks can reach private network addresses`; `outboundStartupWarning({})` -> `null`.

### Mutations to kill

- One range removed from the blocked list (each of metadata, loopback, mapped IPv6) -> behavior 1.
- Only the first DNS answer checked -> behavior 6.
- Second resolution at connect -> behavior 7.
- Redirect followed -> behavior 8.
- Timeout or size cap removed or raised -> behavior 9.
- `allowPrivateNetworks` lifting metadata or loopback -> behavior 2.
- Wildcard matching the apex domain -> behavior 5.
- `allowHttp` true in production -> behavior 11.

Done when: behaviors pass without network access (all I/O through the `io` fakes or a local test server on `127.0.0.1` reached through a test-only policy), `npm run verify` is green, the `gato-security-review` skill reports no finding on the diff.

How to verify yourself: `npm run test -- src/shared/lib/outbound src/shared/lib/modules`.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T3. Signing and retry helpers

**Branch:** `feat/webhooks-t3-signing` · Depends on: none · Status: todo · Who: senior with junior pairing · Estimate: 1 day

Why: receivers verify messages with Standard Webhooks libraries, so the signature must match the specification byte for byte; data-sync will verify inbound calls with the same code, and delivery channels will retry on the same schedule. Spec D7, D9, D15.

Versions: none (integration branch).

Seams:

- `src/shared/lib/signing/webhook-signature.ts`: `export function createWebhookSecret(random?: (bytes: number) => Buffer): string` (`whsec_` + base64 of 32 bytes); `export function signWebhook(input: { secrets: readonly string[]; id: string; timestamp: number; body: string }): string` (space-separated `v1,<base64>`, one per secret, in order); `export type WebhookVerifyProblem = "missing-header" | "timestamp" | "signature"`; `export function verifyWebhook(input: { secrets: readonly string[]; headers: Record<string, string | undefined>; body: string; toleranceSeconds?: number; now?: () => number }): { ok: true } | { ok: false; problem: WebhookVerifyProblem }` (default tolerance 300 s, constant-time compare).
- `src/shared/lib/outbound/retry.ts`: `export const STANDARD_RETRY_SCHEDULE_MS: readonly number[]` = `[5_000, 300_000, 1_800_000, 7_200_000, 18_000_000, 36_000_000, 50_400_000, 72_000_000, 86_400_000]`; `export function retryDelayMs(input: { attempt: number; schedule?: readonly number[]; retryAfterSeconds?: number; random?: () => number }): number | null` (`attempt` is the number of the failed attempt, 1-based; `null` when the schedule is exhausted; ±10 % jitter; a `Retry-After` up to 86 400 s replaces the delay when longer).
- `src/shared/lib/signing/index.ts`. Add `src/shared/lib/signing/` to `mutation-gate.json` `critical`.

### Behaviors

1. Standard Webhooks reference vector: secret `whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw`, id `msg_p5jXN8AQM9LWM0D4loKWxJek`, timestamp `1614265330`, body `{"test": 2432232314}` -> `signWebhook` returns `v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=`.
2. `verifyWebhook` with that secret, headers `webhook-id`, `webhook-timestamp: "1614265330"`, `webhook-signature` of behavior 1, `now: () => 1614265330` -> `{ ok: true }`; `now: () => 1614265631` (301 s later) -> `{ ok: false, problem: "timestamp" }`; body with one character changed -> `"signature"`; no `webhook-id` header -> `"missing-header"`.
3. Two secrets `[new, old]` -> header `v1,<sig-new> v1,<sig-old>`; `verifyWebhook({ secrets: [old] })` on it -> `{ ok: true }`.
4. `createWebhookSecret(() => Buffer.alloc(32, 1))` -> `"whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE="`; the real one -> matches `/^whsec_[A-Za-z0-9+/]{43}=$/`.
5. Property: for any body string and timestamp, `verifyWebhook` of `signWebhook` output with the same secret and `now` = timestamp -> `{ ok: true }`.
6. `retryDelayMs({ attempt: 1, random: () => 0.5 })` -> `5000`; `{ attempt: 2, random: () => 0.5 }` -> `300000`; `{ attempt: 9, random: () => 0.5 }` -> `86400000`; `{ attempt: 10 }` -> `null`; `{ attempt: 1, random: () => 0 }` -> `4500`; `{ attempt: 1, random: () => 1 }` -> `5500`.
7. `retryDelayMs({ attempt: 1, retryAfterSeconds: 120, random: () => 0.5 })` -> `120000`; `retryAfterSeconds: 2` -> `5000` (shorter than the schedule, ignored); `retryAfterSeconds: 200000` -> `86400000` (capped).
   Jitter applies only to the schedule delay: the result is the longer of the jittered schedule delay and the capped `Retry-After`, which is never jittered.

### Mutations to kill

- Signed content order or separator changed -> behavior 1.
- Hex instead of base64 -> behavior 1.
- Tolerance check removed or off by one -> behavior 2.
- Only the first signature checked -> behavior 3.
- Jitter outside ±10 % or schedule entry changed -> behavior 6.
- `Retry-After` cap removed -> behavior 7.

Done when: behaviors pass, `npm run verify` is green.

How to verify yourself: `npm run test -- src/shared/lib/signing src/shared/lib/outbound/retry`.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill.

## T4. `webhook` flag in the extension point catalog

**Branch:** `feat/webhooks-t4-catalog` · Depends on: T0 · Status: todo · Who: senior · Estimate: 1 day

Why: `stable` promises a stable event key to in-process subscribers; publishing a payload to third parties is a separate opt-in that lives next to the event. Spec D3, D4, open question 1. It runs after T0, so every data-changing command already emits an event and the catalog the flag picks from has no silent holes; an event that T0 added (such as `uploads.created`) is not flagged here, because publishing it is a separate decision (spec D3).

Versions: none (integration branch); T10 bumps `gato-cli` and `gatoFormat`.

Seams:

- `packages/gato-cli/src/generate/` (the extension point generator): event entries accept `"webhook": true` and `"webhookDeprecated": "<replacement event or empty>"`; `src/extension-points.generated.ts` `ExtensionPoint` gains `webhook?: true` and `webhookDeprecated?: string` on events; `EXTENSION_POINTS.md` Events table gets a `Webhook` column (`yes`, `deprecated` or empty).
- Generator problems (fail `gato generate`), prefixed with the file like every other catalog error and joined with `; `: `<file>: event <key>: webhook requires stability "stable"`; `<file>: event <key>: webhookDeprecated requires webhook`.
- `.gato/bin/gato.mjs`: rebuilt with `npm run build --prefix packages/gato-cli` and committed with the generator change, before `npm run gato -- generate` (which runs the bundle).
- `src/shared/lib/events/webhook-events.ts` (new, core, worker-safe): `export function webhookEventNames(catalog: { events: readonly ExtensionPoint[] }): readonly string[]` (sorted by code point; the wider type lets tests pass a fixture catalog); `export function webhookEventProblems(input: { catalog: { events: readonly ExtensionPoint[] }; core: EventMap; events: readonly ModuleEntry<EventMap>[] }): string[]` (`webhook event <key> is not declared on the bus`; `webhook event <key> is user-scoped`, using `findEventScope({ core, events }, name)` from `src/shared/lib/events/event-scope.ts`, which returns `undefined` for an undeclared event).
- `"webhook": true` on the 11 events of spec D3 in `src/features/organizations/extension-points.json`, `src/features/users/extension-points.json`, `src/features/api-keys/extension-points.json`, `src/features/uploads/extension-points.json`.
- `src/shared/lib/events/__tests__/webhook-events-registry.project.test.ts`: the real catalog and registry -> no problems.

### Behaviors

1. A catalog fixture with `"organizations.member-added": { "stability": "stable", "webhook": true, ... }` -> generated line contains `webhook: true`; the Markdown row ends with `| yes |`.
2. `"webhook": true` with `"stability": "experimental"` -> `gato generate` exits non-zero with `src/features/<x>/extension-points.json: event x.y: webhook requires stability "stable"`.
3. `webhookEventNames(real catalog)` -> exactly `["api-keys.created", "api-keys.deleted", "api-keys.revoked", "organizations.member-added", "organizations.member-removed", "organizations.member-role-changed", "organizations.timezone-changed", "uploads.deleted", "users.invitation-accepted", "users.invitation-canceled", "users.invited"]`.
4. A catalog entry `"ghost.event": { webhook: true }` with no bus declaration -> `webhookEventProblems` returns `["webhook event ghost.event is not declared on the bus"]`; `"webhook": true` on the user-scoped `users.banned` -> `["webhook event users.banned is user-scoped"]`.
5. `npm run gato -- generate` on the branch leaves no diff (CI check).

### Mutations to kill

- Stability check removed -> behavior 2.
- Flag not carried into the generated file -> behaviors 1, 3.
- Undeclared or user-scoped event accepted -> behavior 4.

Done when: behaviors pass, `EXTENSION_POINTS.md` shows the column, `npm run verify` is green.

How to verify yourself: `npm run gato -- generate && git diff --stat`; `npm run test -- packages/gato-cli src/shared/lib/events`.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill.

## T5. Payload contract snapshot and comparator

**Branch:** `feat/webhooks-t5-schemas` · Depends on: T4 · Status: todo · Who: senior · Estimate: 1.5 days

Why: once a payload is public, removing or retyping a field breaks receivers the project never sees. A committed snapshot and a comparator make such a change fail in CI. Spec D6.

Versions: none (integration branch).

Seams:

- `src/shared/lib/events/webhook-schemas.ts` (core): `export type WebhookSchemaSnapshot = Record<string, unknown>` (event name to JSON Schema from `z.toJSONSchema(schema)`); `export function webhookSchemaSnapshot(input: { catalog: WebhookEventCatalog; core: EventMap; events: readonly ModuleEntry<EventMap>[] }): WebhookSchemaSnapshot` (the catalog names the webhook events and carries `webhookDeprecated`; a webhook event that nothing declares throws); `export interface BreakingChange { event: string; path: string; change: "event-removed" | "property-removed" | "type-changed" | "became-required" | "new-required" | "became-optional" | "became-nullable" | "enum-value-removed" }`; `export function breakingChanges(previous: WebhookSchemaSnapshot, current: WebhookSchemaSnapshot): BreakingChange[]`.
- `webhook-schemas.gato.json` (repository root, Gato file listed in the core manifest) and `webhook-schemas.project.json` (project-owned, created empty `{}` by `gato generate` when missing; GatoJS events go to the first, project-module events to the second by module origin).
- `src/shared/lib/events/__tests__/webhook-schemas-contract.project.test.ts`: compares both files with the current schemas; fails on any breaking change with `webhook payload <event> <path>: <change>`; fails when the files differ from the current snapshot with `webhook schemas changed additively; run WEBHOOK_SCHEMAS_WRITE=1 npm test -- webhook-schemas-contract`; with that variable set and no breaking change, it rewrites the files.
- Release baseline (a PR cannot edit it): `scripts/gato/webhook-schemas-baseline.ts` (repository only, not shipped): `export function releaseBaselineProblems(input: { baseline: WebhookSchemaSnapshot | null; current: WebhookSchemaSnapshot; baselineFormat: number; currentFormat: number }): string[]`; `null` baseline (the file did not exist at the tag) -> `[]`. A breaking change passes only when both hold: `currentFormat > baselineFormat`, and the **released** baseline marks the changed path deprecated (`"deprecated": true` on the property's JSON Schema, from `.meta({ deprecated: true })` on the Zod field, which `z.toJSONSchema` carries; for `event-removed`, on the event's root schema, which `webhookSchemaSnapshot` sets when the catalog entry has `webhookDeprecated`). Otherwise -> `webhook payload <event> <path>: <change> since <tag>; mark it deprecated in a release first (.meta({ deprecated: true }) on the field, webhookDeprecated on the event), then change it with a gatoFormat bump` when the baseline has no marker, and `webhook payload <event> <path>: <change> since <tag>; a breaking change needs a gatoFormat bump` when the marker is there but the format did not move. So the deprecation period of spec D6 (one release with the marker) is a check, not only a review rule: the marker must be in a released file before the change. Adding the marker is not itself a breaking change for `breakingChanges`. `scripts/gato/__tests__/webhook-schemas-release-baseline.test.ts` reads the baseline with `git show <tag>:webhook-schemas.gato.json` and `<tag>:gato/gato.json`, where `<tag>` is `git describe --tags --abbrev=0 --match "v[0-9]*" HEAD` (the last release reachable from the branch; `actions/checkout` fetches no tags by default, so this task sets `fetch-depth: 0` in the `verify` job of `ci.yml` and the `stryker` job of `mutation.yml`; without a reachable tag the test fails in CI and is skipped with a reason locally). Editing the snapshot in the same PR therefore no longer hides a removed property: the comparison is against the released file. In a project, `webhook-schemas.gato.json` is a Gato file, so a hand edit is reported by `npm run gato -- doctor --files` (part of `npm run verify`); `webhook-schemas.project.json` belongs to the project and the docs say its diff needs a reviewer's eye.
- File check: `scripts/lib/webhook-schemas-files.ts`: `export function checkWebhookSchemaFiles(input: { root: string; current: WebhookSchemaSnapshot; env }): Promise<string[]>`, called by the contract test. There is no npm script: the environment variable is the command (`WEBHOOK_SCHEMAS_WRITE=1 npm test -- webhook-schemas-contract`), and it is refused when `CI` is set. Entries of modules that are not installed (no `src/features/<module>`) are left out of the comparison and kept when the files are written.
- Baseline reader: `readReleaseBaseline(input: { repoDir: string; env }): { tag; baseline; baselineFormat } | { skipReason }` in `scripts/gato/webhook-schemas-baseline.ts`; `releaseBaselineProblems` also takes the `tag`.
- A new field must start optional. `new-required` has no deprecation route: the released snapshot has no such path to mark, so the release baseline always refuses it, also after a `gatoFormat` bump. Making the field required later is `became-required`, which needs the marker in a release and a format bump.
- An approved breaking change needs a manual edit first: the write mode refuses to write over a breaking change, so edit the changed entry in the JSON file by hand (delete the removed event or property, or change its type), then run the write mode for the rest. The release baseline still checks the change.
- The marker is read from the property's own schema, so `.meta({ deprecated: true })` goes last: in `z.string().meta({ deprecated: true }).nullable()` it lands inside `anyOf` and does not count.
- Known gap: the comparator does not look into the value type of a `z.record` (`additionalProperties`) or follow a `$ref`; the same goes for tuple items (`prefixItems`) and intersections (`allOf`). A breaking change there is reported only as an additive one (the file is out of date), so the reviewer of the snapshot diff has to catch it. No current webhook payload uses them.
- `src/features/webhooks` does not exist yet; the old-shape delivery check is T7 behavior 9.
- Decided after the test review: a value that gains another object or array variant (`user` -> `user | bot`, `array<string>` -> `array<string> | array<number>`) is `type-changed`, like `string` -> `string | number`; the finding replaces the property findings of that value. More enum variants of a scalar type stay additive.
- Decided after the test review: an event belongs to a project module by the module's name or by a `src/features/<x>/**` glob in its manifest; a single file listed under a GatoJS feature does not claim it.

### Behaviors

1. `breakingChanges({ "a.b": { type: "object", properties: { x: { type: "string" } }, required: ["x"] } }, { "a.b": { ..., properties: { x: { type: "string" }, y: { type: "string" } }, required: ["x"] } })` -> `[]` (optional property added).
2. Same with `y` added to `required` -> `[{ event: "a.b", path: "y", change: "new-required" }]`.
3. `x` removed -> `[{ event: "a.b", path: "x", change: "property-removed" }]`; `x` changed to `{ type: "number" }` -> `type-changed`; `x` removed from `required` -> `became-optional`; `x` changed to `{ type: ["string", "null"] }` -> `became-nullable`.
4. An enum `["owner", "admin", "member"]` changed to `["owner", "admin"]` -> `[{ ..., path: "role", change: "enum-value-removed" }]`; changed to `["owner", "admin", "member", "viewer"]` -> `[]`.
5. `"a.b"` missing from current -> `[{ event: "a.b", path: "", change: "event-removed" }]`; a new event in current -> `[]`.
6. Nested object property removed at `user.email` -> path `"user.email"`.
7. The committed `webhook-schemas.gato.json` equals `webhookSchemaSnapshot` of the real registry (test passes on the branch).
8. Property: for any snapshot `s`, `breakingChanges(s, s)` -> `[]`.
9. `releaseBaselineProblems({ baseline: { "a.b": <schema with x required, no marker> }, current: { "a.b": <schema without x> }, baselineFormat: 22, currentFormat: 23 })` -> `["webhook payload a.b x: property-removed since v0.130.0; mark it deprecated in a release first (.meta({ deprecated: true }) on the field, webhookDeprecated on the event), then change it with a gatoFormat bump"]` (the test injects `<tag>` = `v0.130.0`); the baseline's `x` with `"deprecated": true` and `currentFormat: 23` -> `[]`; the marker present and `currentFormat: 22` -> `["webhook payload a.b x: property-removed since v0.130.0; a breaking change needs a gatoFormat bump"]`; `baseline: null` -> `[]`; the event `a.b` removed while the baseline's root schema of `a.b` has `"deprecated": true`, with `currentFormat: 23` -> `[]`.
10. A branch that removes a property and rewrites `webhook-schemas.gato.json` to match -> the contract test of behavior 7 passes, the release baseline test fails with the line of behavior 9 (the case a snapshot alone cannot catch).
11. `webhookSchemaSnapshot` of a fixture event whose field is `z.string().meta({ deprecated: true })` -> that property's schema contains `"deprecated": true`; a catalog entry with `"webhookDeprecated": "a.c"` -> the event's root schema contains `"deprecated": true`.

### Mutations to kill

- Each change kind not detected -> behaviors 2 to 6.
- Enum additions reported as breaking -> behavior 4.
- Nested paths not walked -> behavior 6.
- Release baseline ignored, or the format check inverted -> behaviors 9, 10.
- Deprecation marker not required, read from the current snapshot instead of the released one, or not carried into the snapshot -> behaviors 9, 11.

Done when: behaviors pass, both JSON files are committed, the release baseline test runs in CI, `npm run verify` is green.

How to verify yourself: add an optional field to `uploads.deleted` locally, run `npm test -- webhook-schemas-contract` (fails with the write hint), then remove a field (fails with `property-removed`); revert.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill.

## T6. Module, data model, endpoint commands and queries

**Branch:** `feat/webhooks-t6-module` · Depends on: T0, T2, T3, T4 · Status: todo · Who: senior · Estimate: 2.5 days

Why: endpoints are organization data written by admins, so they follow every rule of `AGENTS.md` "Data and organizations": commands with service-mode confirmation, permission, audit, isolation tests. Spec D7, D11, D12. Follow `.agents/skills/gato-new-module/SKILL.md`.

Versions: none (integration branch).

Seams:

- `gato/modules/webhooks.json`: `name: "webhooks"`, `version: "0.1.0"`, `requires: ["jobs", "encryption"]`, `requiresCore` set in T10, files `prisma/schema/webhooks.prisma`, `src/features/webhooks/**`, `src/app/[locale]/(app)/webhooks/**`; `schemaRelations` `Organization` -> `webhookEndpoints WebhookEndpoint[]`, `webhookEvents WebhookEvent[]`, `webhookDeliveries WebhookDelivery[]`, `webhookAttempts WebhookAttempt[]`.
- `prisma/schema/webhooks.prisma` and a migration: the four models of spec D11, ids `@default(uuid(7)) @db.Uuid`, `@@unique([endpointId, eventId, sequence])`, indexes `(organizationId, createdAt)` on each.
- `src/features/webhooks/module.ts`: `key: "webhooks"`, nav `webhooks.list` (`/webhooks`, icon `webhook`, order 86), `routePrefixes: ["/webhooks"]`, `roles: ["owner", "admin"]`, `permissions: { "webhooks.manage": { defaultRoles: ["owner", "admin"], labelKey: "permissions.manage" } }`, `auditActions` for the nine actions of the Messages table, `commands` (the seven of spec D12).
- `src/features/webhooks/extension-points.json`: module `experimental`; nav, commands, permission, and the events below (all `experimental`, none with the `webhook` flag: the module's own events are never sent as webhooks, spec D3).
- `src/features/webhooks/events.ts` (T0 requires an event from every writing command, spec D17): `webhooks.endpoint-created` `{ endpointId: z.string(), host: z.string(), events: z.array(z.string()) }`; `webhooks.endpoint-updated` `{ endpointId: z.string(), changed: z.array(z.enum(["url", "description", "events"])) }`; `webhooks.endpoint-enabled` `{ endpointId: z.string() }`; `webhooks.endpoint-disabled` `{ endpointId: z.string(), reason: z.enum(["manual", "failures", "gone"]) }` (`manual` from `setWebhookEndpointEnabled`, the other two from T7's auto-disable); `webhooks.secret-rotated` `{ endpointId: z.string() }`; `webhooks.endpoint-deleted` `{ endpointId: z.string() }`; T7 adds `webhooks.delivery-resent` and `webhooks.test-sent`. No payload carries the URL path, the secret or ciphertext.
- `src/features/webhooks/contracts/webhook.schemas.ts`: `endpointUrlSchema(policy)`, `createEndpointSchema`, `updateEndpointSchema`, `endpointIdSchema`, `deliveryIdSchema` (description 1 to 200 characters, `events` 1 to 50 unique names from `webhookEventNames`).
- `src/features/webhooks/services/endpoint-secret.ts`: `export async function sealSecret(organizationId: string, secret: string): Promise<string>`; `export async function openSecrets(endpoint: { organizationId: string; secretCiphertext: string; previousSecretCiphertext: string | null; previousSecretExpiresAt: Date | null }, now: Date): Promise<string[]>` (new first; old only before expiry). One previous slot only: `rotateWebhookSecret` refuses with `webhooks.errors.rotation-pending` while `previousSecretExpiresAt` is in the future, so a second rotation can never cut the first one's 24-hour window short (spec D7).
- `src/features/webhooks/services/commands/endpoint-commands.ts` (`"use server"`): `createWebhookEndpoint(input, confirmation?)`, `updateWebhookEndpoint`, `setWebhookEndpointEnabled`, `rotateWebhookSecret`, `deleteWebhookEndpoint`, each `runCommand` of a `defineCommand` from spec D12, each declaring and emitting its event above. Limit 10 under `pg_advisory_xact_lock(hashtext(organizationId))` as in `api-key-commands.ts`. `rotateWebhookSecret` checks and writes in one step: a conditional `updateMany` with `where: { id, organizationId, OR: [{ previousSecretExpiresAt: null }, { previousSecretExpiresAt: { lte: now } }] }`; `count: 0` returns `webhooks.errors.rotation-pending` when the endpoint exists and `webhooks.errors.endpoint-not-found` when it does not, so of two concurrent rotations exactly one stores and returns its secret.
- `setWebhookEndpointEnabled({ id, enabled: false })` changes only the endpoint row: it does not cancel deliveries or touch their `claimToken` and `claimedUntil`. Waiting deliveries end `canceled` at their next attempt (T7 behavior 10), and eager cancellation, with the rule for a send still in flight, belongs to T7's `disableEndpoint` (T7 behavior 26).
- `src/features/webhooks/services/queries/endpoint-queries.ts`: `listWebhookEndpoints()`, `getWebhookEndpoint(id)`; return `{ id, url, description, events, enabled, disabledReason, lastSuccessAt, createdAt }`, never ciphertext.
- `src/features/webhooks/i18n/{en,pl}.json`, `src/features/webhooks/contracts/error-codes.ts`.

- Decided while writing the T6 tests (these win over the lines above and the behaviors below):
  - Error codes are `webhooks.<name>` (`webhooks.invalid-url`), because `defineCommand` accepts two segments only; the messages stay under `errors.<name>` in the i18n files. Read every `webhooks.errors.<name>` in this plan that way.
  - `extension-points.json` lists the five commands that exist after T6; T7 adds the other two with their `defineCommand`. `module.ts` lists all seven.
  - `WebhookDelivery.claimToken` and `claimedUntil` are created in T6 (behavior 16 needs them), not in T7.
  - `WebhookAttempt` is indexed on `(organizationId, startedAt)`; it has no `createdAt`.
  - No migration is committed: `prisma/migrations` is git-ignored in this repository and projects create their own.
  - Owner decision (2026-12-22): while impersonating, `updateWebhookEndpoint` refuses a changed `url` with `core.impersonation-blocked` and writes nothing, also when other fields change in the same call; an update of the description or the events, or one that repeats the current `url`, stays allowed. This narrows behavior 7.
  - Owner decision (2026-12-22): reading needs `webhooks.manage` too. The queries and the pages (T8) call `requirePermission("webhooks.manage")` instead of `requireModuleAccess("webhooks")`, and the nav item `webhooks.list` declares `permission: "webhooks.manage"`, because an endpoint URL often carries a token.
  - After the security review (2026-12-22):
    - An update that changes the events audits both lists: `oldData` gains `events: <old list>`, `newData` gains `events: <new list>`, next to the hosts when the address changes too. Event names are not secret, and a new name can send personal data out.
    - `WebhookEndpoint.createdById` and `WebhookDelivery.createdById` are relations to `User` with `onDelete: SetNull`, like `ApiKey`; the manifest declares `User` -> `createdWebhookEndpoints WebhookEndpoint[]` and `createdWebhookDeliveries WebhookDelivery[]`.
    - The schemas return the address `checkOutboundUrl` approved (`check.url.href`, so a trailing dot of the host is gone too), and that form must pass the check again: one that grows past the length limit when parsed is `webhooks.invalid-url`. The stored address is then the checked one: `" https://HOOKS.example.com/in "` is saved as `https://hooks.example.com/in`, `https://hooks.example.com` as `https://hooks.example.com/`. An update with another spelling of the current address changes nothing and is allowed while impersonating.
    - A description with a control character (`\p{Cc}`) or a text direction override (U+202A to U+202E, U+2066 to U+2069) is refused with `webhooks.failed`; trimming comes first, so an outer line break is just removed.
    - `src/features/webhooks/contracts/webhook.schemas.ts` joins the `critical` list too: it holds the address and event checks.
    - The `webhooks.manage` description in `extension-points.json` says that it covers reading as well.
  - `src/features/webhooks/services/` joins the `critical` list of `mutation-gate.json`, like the services of the other modules that hold secrets.

### Behaviors

1. Owner of `org-1`, `createWebhookEndpoint({ url: "https://hooks.example.com/in", description: "ERP", events: ["uploads.deleted"] })` -> `{ success: true, data: { id: <uuid>, secret: <matches /^whsec_/> } }`; the row's `secretCiphertext` does not contain the secret; one audit row `webhook.endpoint_created` with `newData` `{ host: "hooks.example.com", events: ["uploads.deleted"] }` and no `secret` key.
2. `url: "http://hooks.example.com"` in production -> `{ success: false, code: "webhooks.errors.invalid-url" }`, message `Enter an https:// address of a public server.`; `url: "https://169.254.169.254/latest"` -> the same code; with `security.outbound.allowedHosts: ["*.partner.example"]` and `url: "https://hooks.example.com"` -> `webhooks.errors.host-not-allowed`.
3. `events: ["users.banned"]` -> `webhooks.errors.unknown-event`; `events: []` -> `webhooks.errors.no-events`.
4. An 11th endpoint in `org-1` -> `webhooks.errors.limit-reached`; ten parallel creates on an organization with 5 endpoints -> exactly 10 rows in the end.
5. A `member` of `org-1` -> `{ success: false, code: "core.denied" }`; no row. A project config `modules.webhooks.permissions["webhooks.manage"] = ["owner"]` and an `admin` -> `core.denied`.
6. A superadmin in service mode for `org-1` without confirmation -> the service-mode error; with `{ serviceModeConfirmed: true, organizationId: "org-1" }` -> success, audit row `serviceMode: true`.
7. While impersonating, `createWebhookEndpoint` and `rotateWebhookSecret` -> `core.impersonation-blocked`; `updateWebhookEndpoint` -> allowed.
8. Isolation: endpoint `e-1` of `org-1`; with the context of `org-2`, `updateWebhookEndpoint({ id: "e-1", ... })`, `rotateWebhookSecret({ id: "e-1" })`, `deleteWebhookEndpoint({ id: "e-1" })` -> `webhooks.errors.endpoint-not-found`, row unchanged; `listWebhookEndpoints()` for `org-2` -> `[]`; `getWebhookEndpoint("e-1")` for `org-2` -> `null`.
9. `rotateWebhookSecret({ id })` at `2026-12-19T10:00:00Z` -> a new `secret`, `previousSecretExpiresAt` `2026-12-20T10:00:00.000Z`; `openSecrets(row, 2026-12-19T12:00Z)` -> `[new, old]`; at `2026-12-20T10:00:01Z` -> `[new]`.
10. `setWebhookEndpointEnabled({ id, enabled: true })` on an endpoint with `consecutiveFailures: 25`, `disabledReason: "failures"` -> `enabled: true`, `consecutiveFailures: 0`, `firstFailureAt: null`, `disabledReason: null`; audit `webhook.endpoint_enabled`.
11. `listWebhookEndpoints()` result objects have no key containing `secret` or `Ciphertext`.
12. The module test (`src/features/webhooks/__tests__/module.test.ts`) -> nav, permissions, commands and audit actions match the manifest; `npm run gato -- generate` registers the module.
13. Repeated rotation: after the rotation of behavior 9 (secret A to B at 10:00), a second `rotateWebhookSecret({ id })` at `2026-12-19T11:00:00Z` -> `{ success: false, code: "webhooks.errors.rotation-pending" }`, message `The previous secret is still valid. Try again after it expires, or delete the endpoint and add it again.`; the row is unchanged and `openSecrets(row, 2026-12-19T12:00Z)` still returns `[B, A]`; at `2026-12-20T10:00:01Z` the rotation succeeds (B becomes the previous secret until `2026-12-21T10:00:01.000Z`).

14. Concurrent rotation (integration, real Postgres): two `rotateWebhookSecret({ id })` calls started together with `Promise.all` on an endpoint with no previous secret -> exactly one `{ success: true }` and one `{ success: false, code: "webhooks.errors.rotation-pending" }`; `openSecrets(row, now)[0]` equals the secret the successful call returned.
15. Events: `createWebhookEndpoint` of behavior 1 -> one `webhooks.endpoint-created` `{ endpointId: <the id>, host: "hooks.example.com", events: ["uploads.deleted"] }`; `setWebhookEndpointEnabled({ id, enabled: false })` -> `webhooks.endpoint-disabled` `{ endpointId: id, reason: "manual" }`; `updateWebhookEndpoint({ id, description: "ERP 2" })` -> `webhooks.endpoint-updated` `{ endpointId: id, changed: ["description"] }`; a refused command (behaviors 2 to 8, 13) -> no event; no event payload contains the secret. The T0 test passes with no entry for `webhooks.*`.
16. `setWebhookEndpointEnabled({ id, enabled: false })` on an endpoint with a delivery `status: "pending"`, `claimToken: "claim-a"`, `claimedUntil` `2026-12-19T10:01:00.000Z` -> endpoint `enabled: false`; the delivery row is unchanged (`status: "pending"`, `claimToken: "claim-a"`, `claimedUntil` `2026-12-19T10:01:00.000Z`).

### Mutations to kill

- `organizationId` filter removed from any query or `updateMany` -> behavior 8.
- Permission or `access` removed -> behavior 5.
- `blockedWhenImpersonating` removed -> behavior 7.
- Advisory lock removed -> behavior 4 (parallel case).
- Secret stored in plain text or in the audit row -> behavior 1.
- Rotation window not 24 h, or old secret returned after expiry -> behavior 9.
- A second rotation inside the window allowed (it would overwrite the previous slot) -> behavior 13.
- Rotation check and write split into a read and a separate update -> behavior 14.
- An event not emitted, or emitted on a refusal -> behavior 15.
- URL check skipped in `update` -> behavior 2 (repeat for update).
- Manual disable cancelling deliveries or clearing their claims -> behavior 16.

Done when: behaviors pass (8, 4 and 14 as integration tests, 8 on two organizations), the migration applies on a fresh `_test` database, the architecture test `server-entrypoints-guard` passes, `npm run verify` is green.

How to verify yourself: `npm run test:integration -- webhooks`; `npm run gato -- generate`; in `npm run dev`, call the create command from a test page or the T8 UI once it lands.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T6b. Outbound and signing hardening

**Branch:** `feat/webhooks-t6b-outbound-hardening` · Depends on: T2, T3 · Status: in progress · Who: senior · Estimate: 0.5 day

Why: the security review of T2 and T3 (2026-12-22) found no way past the guard, but `dns.lookup` runs on Node's shared thread pool: two host names whose DNS server never answers occupy every lookup slot, and the sends of all other organizations time out. T7 must not ship on top of that.

Seams:

- `src/shared/lib/outbound/resolve-host.ts`: `export function hostResolver(policy: OutboundPolicy, createResolver?: () => Pick<Resolver, "resolve4" | "resolve6" | "cancel">): LookupAll`, the default `lookup` of `safeFetch`. An IP literal answers itself without DNS, whatever the policy. With `allowPrivateNetworks` it is `dns.lookup` (an intranet name may live in `/etc/hosts`). Otherwise it is a new `dns.promises.Resolver({ timeout: 2_000, tries: 2 })` per call, asking A and AAAA together: one failed family is ignored when the other has answers, IPv4 answers come first, no answer at all rejects.
- `LookupAll` options gain `signal?: AbortSignal`; an abort calls `resolver.cancel()`. `safeFetch` passes its own signal.
- `safeFetch`: an answer with status 101 fails at once with `connect` and destroys the socket, both as an `upgrade` event and as a plain `response` (Node emits the latter when the `Upgrade` headers are missing); an exception thrown while building the request rejects as `SafeFetchError("connect")` with the exception as `cause`; TLS requests pass `rejectUnauthorized: true`, so `NODE_TLS_REJECT_UNAUTHORIZED=0` changes nothing here.
- `blocked-address.ts`: `fd00:ec2::/32` and `fd20:ce::254/128` are never allowed (cloud metadata, DNS and time services); for public IPv6 only `2000::/3` and `64:ff9b::/96` can pass, minus the deny list, which gains `3fff::/20` and, for IPv4, `192.88.99.0/24`. IPv4-mapped input keeps working.
- `webhook-signature.ts`: a secret must hold 24 to 64 bytes (Standard Webhooks); `signWebhook` throws the existing error, `verifyWebhook` ignores such a secret. `verifyWebhook` refuses an id containing `.` with `signature` and a timestamp that is not only digits with `timestamp`; `signWebhook` throws on an id containing `.`.

### Behaviors

1. Policy without `allowPrivateNetworks`, fake resolver with `resolve4 -> ["93.184.216.34"]`, `resolve6 -> ["2606:2800:220:1::1"]` -> `[{ address: "93.184.216.34", family: 4 }, { address: "2606:2800:220:1::1", family: 6 }]`.
2. `resolve6` rejects with `ENODATA` -> the IPv4 answer only; `resolve4` rejects -> the IPv6 answer only; both reject -> rejects, and `safeFetch` reports `dns`.
3. One answer public, one private (`resolve4 -> ["93.184.216.34"]`, `resolve6 -> ["fc00::1"]`) -> `safeFetch` rejects with `blocked-address`, nothing is sent.
4. Host `93.184.216.34` or `[2606:2800:220:1::1]` -> that address; the resolver is never created.
5. `allowPrivateNetworks: true` -> `dns.lookup` is used, the resolver is never created.
6. The signal aborts while both queries hang -> `cancel` is called once; `safeFetch` rejects with `timeout` after 15 s, or with the caller's reason.
7. A server that answers `101 Switching Protocols` -> `SafeFetchError` `connect` well before 15 s; a header value `"a\nb"` -> `SafeFetchError` `connect`, nothing sent.
8. The request options of an https send contain `rejectUnauthorized: true`.
9. `isBlockedAddress` with `{ allowPrivateNetworks: true }`: `fd00:ec2::23`, `fd00:ec2::253`, `fd20:ce::254` -> `true`; `fd00:1::1` -> `false`. Without options: `192.88.99.1`, `3fff::1`, `5f00::1`, `4000::1` -> `true` (also with `allowPrivateNetworks`, which lifts private ranges only); `2606:2800:220:1::1`, `64:ff9b::5db8:d822` (`93.184.216.34`), `93.184.216.34`, `::ffff:93.184.216.34` -> `false`; `64:ff9b::a00:1` (`10.0.0.1`) -> `true`.
10. Secrets of 23 and 65 bytes -> `signWebhook` throws, `verifyWebhook` -> `signature`; 24 and 64 bytes sign and verify.
11. `verifyWebhook` with id `msg_1.1766397600` and a signature valid for the joined text -> `signature`; timestamps `"1e9"`, `" 1766397600"`, `"1766397600.0"`, `"0x69491a60"` (each with a clock set to its numeric value) -> `timestamp`; `signWebhook` with id `a.b` throws.

### Mutations to kill

- `cancel` not called on abort -> 6. The IP literal shortcut removed -> 4. Only the first family checked against the block list -> 3. `allowPrivateNetworks` lifting the cloud ranges -> 9. Either size bound off by one -> 10. The id or timestamp check removed -> 11.

Notes for T7 from the same review: never store or show `SafeFetchError.cause` (it can hold a resolved address); treat a rejection without a `code` as `connect`; show an organization one text for `dns` and `blocked-address`, so an endpoint can't probe internal names; cap concurrent sends per organization.

Gates: as T2 (`npm run verify`, mutations of the touched files, critical-file gate).

## T6c. A module that needs a disabled module stops the start

**Branch:** `feat/webhooks-t6c-module-requirements` · Depends on: none (used by T7) · Status: todo · Who: mid · Estimate: 0.5 day

Why: `src/gato.config.ts` can disable a module that another one needs. With `encryption` off, `webhooks.create-endpoint` fails with a general error; with `jobs` off, endpoints are saved and nothing is ever delivered. The manifest's `requires` is checked only when a module is installed. The same gap exists today between `uploads` and `storage`.

Seams:

- `src/shared/lib/modules/define-module.ts`: `ModuleDef.requires?: readonly string[]` (module keys).
- `src/shared/lib/modules/gato-config.ts`: `gatoConfigProblems` reports every enabled module whose requirement is disabled. A requirement that is not installed at all stays the CLI's job.
- `src/features/uploads/module.ts`: `requires: ["storage"]`; `src/features/webhooks/module.ts`: `requires: ["jobs", "encryption"]` (added when T6 is merged into the integration branch).
- An architecture test: `requires` in each `module.ts` equals `requires` in `gato/modules/<name>.json`, in both directions, so the two lists can't drift. It reads `gato/`, so it lives in `scripts/gato/__tests__/`.

### Behaviors

1. Modules `a` (`requires: ["b"]`) and `b`, config `{ modules: { b: { enabled: false } } }` -> `["modules.b: a needs this module; enable b or disable a"]`.
2. Both disabled -> `[]`. Only `a` disabled -> `[]`. Nothing disabled -> `[]`. `b: { enabled: true }` -> `[]`.
3. `a` and `c` both require disabled `b` -> two problems, in registry order (`a`, then `c`). `a` requires disabled `b` and disabled `d` -> two problems, in the order of `requires`.
4. A chain `a` -> `b` -> `c` with only `c` disabled -> one problem, for `b`.
5. `a` requires `x`, which is not in the registry -> `[]`.
6. The app start (`applyGatoConfig`) with the config of behavior 1 throws with that text, like every other config problem.
7. The shipped registry with `{ modules: { storage: { enabled: false } } }` -> `["modules.storage: uploads needs this module; enable storage or disable uploads"]` (a test in `scripts/gato/__tests__/`, since `uploads` is optional).

### Mutations to kill

- The check for the requiring module being enabled removed -> 2. Only the first requirement or the first module reported -> 3. The architecture comparison made one-directional -> its own fixture test.

The release note (T10) says that a project with `uploads` on and `storage` off no longer starts, and how to fix the config.

Gates: `npm run verify`, mutations of the touched files.

## T7. Delivery pipeline, auto-disable, resend and test

**Branch:** `feat/webhooks-t7-delivery` · Depends on: T1, T2, T3, T6 (and the prerequisite) · Status: todo · Who: senior · Estimate: 4 days

Why: this is the part that sends: fan-out per event, one signed POST per endpoint, retries on the shared schedule, a log, and the rules that stop a dead endpoint. Spec D5, D8, D9, D11, D12. The queued subscribers below enqueue in the emitter's transaction for events whose emitter passes `tx` (prerequisite, user events T1b); the six events emitted at the better-auth edge keep the gap that spec D2 lists.

Versions: none (integration branch).

Seams:

- `src/features/webhooks/subscribers.ts`: one queued subscriber per name in `webhookEventNames(extensionPoints)`, id `webhooks.fan-out.<event name>`, `queued: { job: "webhooks.fan-out", payload: (event) => fanOutPayload(event), jobKey: (event) => "webhooks.fan-out:" + event.id }`.
- `src/features/webhooks/services/fan-out-payload.ts` (Next-free): `export const WEBHOOK_MAX_DATA_BYTES = 49_152`; `export function fanOutPayload(event): { eventId; type; occurredAt; data: Record<string, unknown> | null; dataBytes?: number }` (spec D8, size rule): `data` measured as UTF-8 bytes of `JSON.stringify(event.payload)`; at or under the limit it is carried as is, over it the payload has `data: null` and `dataBytes`, so the outbox insert never exceeds the envelope and never rolls back the emitting write.
- `src/features/webhooks/env.ts`: reads `JOBS_MAX_ENVELOPE_BYTES` (default 65 536) and fails at startup with `webhooks: JOBS_MAX_ENVELOPE_BYTES must be at least 65536` when it is lower.
- `src/features/webhooks/jobs.ts`: `webhooks.fan-out` (organization, payload `{ eventId: idSchema, type: z.string(), occurredAt: z.string(), data: z.record(z.string(), z.unknown()).nullable(), dataBytes: z.number().int().optional() }`, attempts 5, exponential backoff, `retain: { failed: { ageSeconds: 1_209_600 } }`). Recovery of a fan-out that failed all five attempts: the job stays in the failed set for 14 days with its full payload, `jobs.failed` is emitted as for any job, and a global admin reruns it with the existing `jobs.retry` command from `/admin/jobs`; the rerun works from the job payload alone (no `WebhookEvent` row is needed, fan-out is idempotent, and the `createdAt <= occurredAt` filter still holds), so a committed event stays deliverable; `webhooks.deliver` (organization, payload `{ deliveryId: idSchema, attempt: z.number().int().min(1) }`, attempts 1, `timeoutMs` 30 000, `concurrency` 10); `webhooks.prune` (system, `{ days: z.number().int().min(1) }`); schedule `webhooks.prune-daily` (`45 3 * * *`, enabled by default, `{ days: 30 }`); `webhooks.recover` (system, `{ stalledForMs: z.number().int().min(60_000) }`); schedule `webhooks.recover-stalled` (`*/5 * * * *`, enabled by default, `{ stalledForMs: 600_000 }`).
- `src/features/webhooks/services/fan-out.ts`: `export async function fanOutWebhookEvent(payload, ctx: OrganizationJobContext): Promise<{ deliveries: number }>` (upsert `WebhookEvent`; select endpoints with `organizationId`, `enabled: true`, `events: { has: type }` and `createdAt: { lte: occurredAt }`, so an endpoint created after the event never receives it; `createMany` deliveries with `skipDuplicates` and `nextAttemptAt: now`; enqueue `webhooks.deliver` attempt 1 with `jobKey` `<deliveryId>:1`). A payload with `data: null` stores the event with `data: null` and `dataBytes`, and its deliveries end `failed` with `lastError: "payload-too-large"` on their first attempt without an HTTP call.
- Worker startup logs the text of `outboundStartupWarning(policy)` (T2) as a warning when it is not `null`.
- Settled by the T2, T3 and T6 reviews (2026-12-22):
  - `src/shared/lib/outbound/retry.ts` gains the `Retry-After` parser (seconds or an HTTP date, capped as `retryDelayMs` expects). It stays in core because the external services client uses it too.
  - `webhooks.prune` also clears `previousSecretCiphertext` and `previousSecretExpiresAt` of endpoints whose previous secret has expired: a replaced secret must not stay decryptable forever.
  - `webhooks.prune` keeps an event while a delivery of it is `pending` or newer than the retention period: `WebhookDelivery.event` cascades, so deleting the old event would remove a recent resend.
  - Never store or show `SafeFetchError.cause` (it can hold a resolved address). A rejection without a `code` counts as `connect`. An organization sees one text for `dns` and `blocked-address`, so an endpoint can't probe internal names.
  - Concurrent sends are capped at 5 per organization (`MAX_CONCURRENT_SENDS_PER_ORGANIZATION = 5` in `deliver.ts`, half of the job's `concurrency` 10), so slow receivers of one organization don't hold all worker slots. The claim runs in a short transaction that first calls `lockForOrganization(tx, organizationId, "webhooks.send")`, then checks that this attempt can be claimed (else `stale`), then counts the organization's deliveries with a live lease (`claimedUntil >= now`, any status: a canceled one can still be in flight). At 5 or more it makes no HTTP call and claims nothing: it sets `nextAttemptAt` to now + 5 seconds, enqueues the same attempt with `delayMs: 5000` and `jobKey` `<deliveryId>:<attempt>:deferred:<new nextAttemptAt in ms>` in the same transaction, and ends `deferred`. The moved `nextAttemptAt` keeps the recovery job away from a delivery that is only waiting for its turn. The HTTP call stays outside the transaction.
  - `src/shared/lib/tenant-scope/organization-lock.ts`, exported from the index: `export async function lockForOrganization(tx: { $executeRaw: … }, organizationId: string, name: string): Promise<void>`. An organization job refuses raw SQL and has no exit, on purpose, so a job can't take an advisory lock today. The helper runs one fixed statement, `SELECT pg_advisory_xact_lock(hashtext(<name>), hashtext(<organizationId>))`, and nothing else; it reads no rows, so it opens no way to another organization's data. Only this call passes the guard: no general exit is exported. Inside a job of another organization it throws. The existing locks of `api-keys` and `createWebhookEndpoint` stay as they are; the tenant guard plan may move them later.
  - `webhooks.recover` enqueues `webhooks.deliver` with `enqueueJob` and the organization's origin, because `ctx.enqueue` of a system job can't enqueue an organization job.
  - Error codes are `webhooks.<name>`, as in T6, not `webhooks.errors.<name>`.
  - `sendWebhookTest` on a disabled endpoint -> `webhooks.endpoint-disabled`. `resendWebhookDelivery` of a test message -> `webhooks.delivery-not-found` (send a new test instead). A `payload-too-large` delivery changes no endpoint counter: the endpoint did nothing wrong. The email after a `410` has `days: null` and says that the receiver answered `410 Gone`.
  - `parseRetryAfter(value: string | undefined, now: Date): number | undefined` in `retry.ts` returns whole seconds; the cap of 24 hours stays in `retryDelayMs`.
  - `blocked-address` is retried on the same schedule as `dns` (owner's decision, 2026-12-22), so the delivery's status does not tell an organization which internal names exist. The database keeps the exact code for operators; `listWebhookDeliveries`, `getWebhookDelivery` and the `error` of the email give `unreachable-address` for both.
  - `claimToken` and `claimedUntil` already exist (T6).
- `bodySnippet` of `safeFetch` may contain NUL characters or half of a surrogate pair: clean it before saving it to Postgres.
- `src/features/webhooks/services/message.ts`: `export function webhookBody(event: { id; type; occurredAt; organizationId; data }): string` (keys in order `id`, `type`, `timestamp`, `organizationId`, `data`).
- `src/features/webhooks/services/deliver.ts`: `export async function deliverWebhook(payload, ctx, io?: { fetch?: typeof safeFetch; now?: () => Date; random?: () => number; newId?: () => string }): Promise<DeliveryOutcome>`; `export type DeliveryOutcome = "succeeded" | "retry-scheduled" | "failed" | "canceled" | "endpoint-disabled" | "deferred" | "stale"`. Before the HTTP call the job claims the attempt in one statement: `updateMany({ where: { id: deliveryId, organizationId, status: "pending", attempts: attempt - 1, OR: [{ claimedUntil: null }, { claimedUntil: { lt: now } }] }, data: { claimedUntil: now + 60_000 ms, claimToken: newId() } })`; `count: 0` ends the job as `stale` without an HTTP call, so of two jobs that try to claim the same attempt while no lease is live (a recovered one and a late original) only one sends. The 60-second lease is longer than the 15-second send timeout plus the transaction; a worker that crashes after claiming leaves a lease that expires, and the recovery job then re-enqueues the delivery. The claim prevents concurrent sends of one attempt only while its lease is live: a send that stalls past the 60 seconds can still be in flight when recovery claims and sends the same attempt (behavior 24), so two HTTP calls for one attempt can overlap. Delivery is at-least-once with possible concurrent duplicates, not exactly-once (also a crash after the HTTP call and before the result transaction sends that attempt again, spec non-goals); receivers must deduplicate by `webhook-id`, also when two deliveries of one message arrive at the same time, and the T11 receiver docs say so. The lease does not stop a stalled job (the runner's `timeoutMs` abort ends the wait, not the handler), so ownership is checked again at the result: after the HTTP call the handler first checks `ctx.signal` and, when it is aborted, writes nothing and ends `stale`; otherwise one `prisma.$transaction` starts with `updateMany({ where: { id: deliveryId, organizationId, claimToken: <this job's token>, status: "pending" }, data: { attempts, status, nextAttemptAt, lastStatusCode, lastError, claimedUntil: null, claimToken: null } })`; on `count: 0` the same transaction tries `updateMany({ where: { id: deliveryId, organizationId, claimToken: <this job's token>, status: "canceled" }, data: { claimedUntil: null, claimToken: null } })`: `count: 1` means the delivery was canceled while this job's send was in flight (`disableEndpoint` cancels without touching claims), so the job records the `WebhookAttempt` of the HTTP call that did happen, leaves the delivery's `status: "canceled"`, `attempts`, `lastStatusCode`, `lastError` and `nextAttemptAt` unchanged, changes no endpoint counter (the endpoint is already disabled, so no second auto-disable either), enqueues nothing, and ends `canceled`. This does not contradict the zero-row rule of behavior 24: that rule protects the result of a newer owner, and here no other job owns the attempt (the token still matches), so the attempt row overwrites nothing and only keeps the log true to the HTTP calls made. When the second `updateMany` also matches zero rows (the lease expired and a recovered job claimed the attempt with a new token) the job ends as `stale` with nothing else written (no `WebhookAttempt`, no endpoint counters, no next-attempt enqueue) and a `warn` log `webhook result discarded: claim lost`; with `count: 1` the same transaction records the `WebhookAttempt`, updates the endpoint counters, and enqueues the next attempt with `ctx.enqueue(..., { tx, delayMs, jobKey })`; if that transaction fails, the delivery keeps its old `nextAttemptAt` and the recovery job picks it up.
- `src/features/webhooks/services/recover.ts`: `export async function recoverStalledDeliveries(input: { stalledForMs: number }, ctx: SystemJobContext): Promise<{ requeued: number }>`: for each organization (the system job's per-organization dispatch), deliveries with `status: "pending"`, `nextAttemptAt < now - stalledForMs` and `claimedUntil` null or in the past; for each, in one transaction, set `nextAttemptAt: now` and enqueue `webhooks.deliver` `{ deliveryId, attempt: attempts + 1 }` with `jobKey` `<deliveryId>:<attempt>:recovered:<old nextAttemptAt in ms>` (unique per stalled state, so two sweeps do not double-enqueue). Logs the count; writes no audit row.
- `src/features/webhooks/services/endpoint-health.ts`: `export function shouldAutoDisable(endpoint: { consecutiveFailures: number; lastSuccessAt: Date | null; firstFailureAt: Date | null; createdAt: Date }, now: Date): boolean` (20 failures and 5 days since `firstFailureAt`; `null` -> `false`); `export async function disableEndpoint(endpointId, reason: "failures" | "gone", ctx)` (update, cancel pending deliveries with `updateMany({ where: { endpointId, organizationId, status: "pending" }, data: { status: "canceled" } })`, which leaves `claimToken` and `claimedUntil` as they are so an in-flight send recognises its canceled delivery, audit `webhook.endpoint_auto_disabled` with `actorUserId: null`, emit `webhooks.endpoint-disabled`, send the email).
- `src/features/webhooks/emails/endpoint-disabled.tsx`: `defineEmail({ id: "webhooks.endpoint-disabled", props: { description, host, days, error, url } })`; recipients: members of the organization with role `owner` or `admin`.
- `src/features/webhooks/services/commands/delivery-commands.ts` (`"use server"`): `resendWebhookDelivery({ deliveryId }, confirmation?)` emitting `webhooks.delivery-resent` `{ endpointId: z.string(), deliveryId: z.string(), eventId: z.string() }` (the new delivery's id), `sendWebhookTest({ id }, confirmation?)` emitting `webhooks.test-sent` `{ endpointId: z.string(), deliveryId: z.string() }`; both declared in `src/features/webhooks/events.ts` (T0).
- `prisma/schema/webhooks.prisma` (T6's file, edited here): `WebhookDelivery.claimedUntil DateTime?` and `WebhookDelivery.claimToken String?` with their migration.
- `src/features/webhooks/services/queries/delivery-queries.ts`: `listWebhookDeliveries({ endpointId, cursor? })` (50 per page, newest first), `getWebhookDelivery(id)` with attempts.
- Headers sent: `content-type: application/json`, `user-agent: GatoJS-Webhooks/1`, `webhook-id` (event id; a test message's own id), `webhook-timestamp` (Unix seconds at send), `webhook-signature` (T3).

### Behaviors

1. Event `uploads.deleted` id `0190a000-0000-7000-8000-000000000001`, `occurredAt` `2026-12-19T10:00:00.000Z`, org `org-1`, payload `{ uploadId: "up-1" }`; endpoint A subscribed to `uploads.deleted`, endpoint B subscribed to `api-keys.created`, endpoint C of `org-2` subscribed to `uploads.deleted` -> exactly one delivery, for A; the body is `{"id":"0190a000-0000-7000-8000-000000000001","type":"uploads.deleted","timestamp":"2026-12-19T10:00:00.000Z","organizationId":"org-1","data":{"uploadId":"up-1"}}`.
2. The same fan-out payload run twice -> still one `WebhookEvent` and one delivery for A (idempotent).
3. Fake `safeFetch` answering `204` at `now` `2026-12-19T10:00:05Z` -> outcome `succeeded`; delivery `status: "succeeded"`, `attempts: 1`, `lastStatusCode: 204`; endpoint `consecutiveFailures: 0`, `lastSuccessAt` set; headers include `webhook-id: 0190a000-0000-7000-8000-000000000001`, `webhook-timestamp: "1797674405"`, and a `webhook-signature` that `verifyWebhook` accepts with the endpoint's secret.
4. Fake answering `500` on attempt 1, `random: () => 0.5`, `now` `2026-12-19T10:00:05Z` -> outcome `retry-scheduled`; `ctx.enqueue("webhooks.deliver", { deliveryId, attempt: 2 }, { tx: <the transaction>, delayMs: 5000, jobKey: "<deliveryId>:2" })`; one `WebhookAttempt` `{ number: 1, statusCode: 500, error: "http-status" }`; delivery `nextAttemptAt` `2026-12-19T10:00:10.000Z`; endpoint `consecutiveFailures: 1`.
5. Fake answering `500` on attempt 10 -> outcome `failed`, no enqueue, delivery `status: "failed"`.
6. `302` -> attempt recorded `error: "redirect"`, retried; `SafeFetchError` `blocked-address` on attempt 1 -> outcome `retry-scheduled` with `delayMs: 5000` (`random: () => 0.5`), `lastError: "blocked-address"`, the same as `dns` except for the stored code; on attempt 10 -> `failed`; `timeout` -> retried. `getWebhookDelivery` and `listWebhookDeliveries` return `unreachable-address` as the error of a `blocked-address` and of a `dns` delivery and attempt.
7. `410` -> outcome `endpoint-disabled`; endpoint `enabled: false`, `disabledReason: "gone"`; other pending deliveries of the endpoint `canceled`; one email to each owner and admin of `org-1` (assert with `captureMail()`: two recipients for an organization with one owner and one admin, none to a member).
8. Endpoint with `consecutiveFailures: 19`, `firstFailureAt` `2026-12-13T09:00:00Z`, a failure at `2026-12-19T10:00:00Z` -> disabled with `disabledReason: "failures"`, event `webhooks.endpoint-disabled` `{ endpointId, reason: "failures" }`, audit `webhook.endpoint_auto_disabled` with `actorUserId: null`; with `firstFailureAt` `2026-12-15T10:00:00Z` -> stays enabled, also when `lastSuccessAt` is `2026-12-01T10:00:00Z` (`consecutiveFailures: 20`). `shouldAutoDisable` unit: 20 failures and 5 days exactly -> `true`; 19 failures and 30 days -> `false`; 100 failures and 4 days -> `false`.
9. A fan-out payload in the shape of the previous snapshot (an extra key in `data` that the current schema no longer declares, and a missing optional key) -> parses and delivers the stored `data` unchanged.
10. A delivery whose endpoint was disabled after enqueue -> outcome `canceled`, no HTTP call.
11. Size rule (spec D8): `fanOutPayload` of an event whose `data` serializes to 49 152 bytes -> `data` carried unchanged, no `dataBytes`; to 49 153 bytes -> `data: null`, `dataBytes: 49153`. Integration (real Postgres): a test module's command in `org-1` that writes one row and emits a test webhook event `{ blob: <60 000 ASCII characters> }` with `emit(..., { tx })`, endpoint A subscribed to that event -> the command succeeds, its row exists, one `job_outbox` row for `webhooks.fan-out` under the envelope limit; after fan-out and delivery, A's delivery is `status: "failed"`, `lastError: "payload-too-large"`, `attempts: 1`, and the fake `safeFetch` was called 0 times. `webhooks` env with `JOBS_MAX_ENVELOPE_BYTES=32768` -> startup error `webhooks: JOBS_MAX_ENVELOPE_BYTES must be at least 65536`; with `65536` -> no error.
12. `resendWebhookDelivery({ deliveryId })` by an admin of `org-1` -> new delivery `sequence: 1`, same `eventId`, first attempt sends `webhook-id` equal to the original; audit `webhook.delivery_resent`. With the context of `org-2` -> `webhooks.errors.delivery-not-found`. On a disabled endpoint -> `webhooks.errors.endpoint-disabled`. In service mode without confirmation -> the service-mode error.
13. `sendWebhookTest({ id })` -> a delivery with `eventId: null`, body `type: "webhooks.test"`, `data: { "message": "Test message" }`; audit `webhook.test_sent`.
14. End to end (integration, real Postgres and Redis, a local receiver on `127.0.0.1` reached with a test policy `allowPrivateNetworks` plus a test-only loopback override): `api-keys.create` in `org-1` with an endpoint on `api-keys.created` -> the receiver gets one POST within 10 s whose signature verifies; `org-2`'s endpoint gets nothing.
15. `webhooks.prune` with `days: 30` at `2027-01-20` -> deletes events, deliveries and attempts created before `2026-12-21`, keeps newer ones, across organizations through the system job's per-organization dispatch. An event created `2026-12-01` with a delivery created `2027-01-10` (a resend) or still `pending` stays with that delivery. An endpoint with `previousSecretExpiresAt` `2027-01-19T10:00:00.000Z` ends with both previous-secret columns `null`; one that expires `2027-01-20T10:00:00.000Z`, later than the run, is unchanged.
16. No log line, audit row or job payload produced in behaviors 3 to 13 contains the endpoint secret (search the captured logger output and outbox rows for the plaintext).
17. Endpoint D of `org-1`, subscribed to `uploads.deleted`, with `createdAt` `2026-12-19T10:00:01.000Z` (one second after the event's `occurredAt`) -> no delivery for D; endpoint A of behavior 1 (created `2026-12-18`) still gets one.
18. As behavior 4, with `ctx.enqueue` throwing inside the transaction -> the job throws; no `WebhookAttempt` row, delivery `attempts: 0`, `nextAttemptAt` unchanged. `recoverStalledDeliveries({ stalledForMs: 600000 })` 11 minutes later -> `{ requeued: 1 }`, one enqueue of `{ deliveryId, attempt: 1 }` with `jobKey` `<deliveryId>:1:recovered:<old nextAttemptAt in ms>`; a second sweep at once -> `{ requeued: 0 }`. A delivery that is `succeeded`, `failed` or `canceled`, or whose `nextAttemptAt` is 5 minutes old -> not requeued.
19. A `webhooks.deliver` job for attempt 2 when the delivery already has `attempts: 2` -> outcome `stale`, no HTTP call, no row written.
20. Concurrency (integration, real Postgres): two `deliverWebhook({ deliveryId, attempt: 1 })` calls started together with `Promise.all`, a fake `safeFetch` that counts calls and answers `204` after 50 ms -> exactly one fake call; outcomes `["succeeded", "stale"]` in some order; one `WebhookAttempt` row.
21. Crash after the claim: a delivery `pending`, `attempts: 0`, `claimedUntil` `2026-12-19T10:01:00.000Z`, `nextAttemptAt` `2026-12-19T09:50:00.000Z`; `recoverStalledDeliveries({ stalledForMs: 600000 })` at `2026-12-19T10:00:30Z` -> `{ requeued: 0 }` (lease still held); at `2026-12-19T10:01:01Z` -> `{ requeued: 1 }`, and the requeued job claims and sends.
22. A `webhooks.fan-out` job whose `run` throws on all five attempts (a fake that throws `Error("db down")`) -> one `jobs.failed` event with `job: "webhooks.fan-out"`, no delivery; the fake fixed and the job retried with `retryFailedJob` (the function behind `jobs.retry`) -> one delivery for endpoint A of behavior 1, the same body as behavior 1; the job definition's `retain.failed.ageSeconds` is `1209600`.
23. Events: `resendWebhookDelivery` of behavior 12 -> `webhooks.delivery-resent` `{ endpointId: <A>, deliveryId: <the new delivery>, eventId: "0190a000-0000-7000-8000-000000000001" }`; `sendWebhookTest` of behavior 13 -> `webhooks.test-sent` `{ endpointId, deliveryId }`; a refused resend -> no event. The T0 test passes with no entry for `webhooks.*`.
24. Lost claim (fake timers, `newId` returning `"claim-a"` then `"claim-b"`): job A claims attempt 1 at `2026-12-19T10:00:00Z` (token `claim-a`) and its fake `safeFetch` stalls; at `2026-12-19T10:01:01Z` recovery requeues the delivery and job B claims it (token `claim-b`), its fake answers `204` -> B's outcome `succeeded`; then A's fake answers `500` at `2026-12-19T10:01:05Z` -> A's outcome `stale`; the delivery stays `status: "succeeded"`, `attempts: 1`, `lastStatusCode: 204`, `claimToken: null`; exactly one `WebhookAttempt` row (`statusCode: 204`); endpoint `consecutiveFailures: 0`; no enqueue of `{ deliveryId, attempt: 2 }`.
25. Aborted before the result: job A claims (token `claim-a`), its fake answers `500`, and `ctx.signal` is aborted before the fake resolves -> outcome `stale`; no `WebhookAttempt` row, delivery `attempts: 0`, `status: "pending"`, `claimToken: "claim-a"`, `claimedUntil` unchanged; no enqueue.
26. Canceled while in flight (fake timers, `newId` returning `"claim-a"`): delivery D of endpoint A is `pending`, `attempts: 2`, `lastStatusCode: 500`; endpoint A has `consecutiveFailures: 7`. Job A claims attempt 3 at `2026-12-19T10:00:00Z` (token `claim-a`) and its fake `safeFetch` stalls; at `2026-12-19T10:00:10Z` `disableEndpoint(A, "gone", ctx)` runs -> D `status: "canceled"`, `claimToken: "claim-a"`; then A's fake answers `204` at `2026-12-19T10:00:12Z` -> outcome `canceled`; D stays `status: "canceled"`, `attempts: 2`, `lastStatusCode: 500`, with `claimToken: null`, `claimedUntil: null`; exactly one new `WebhookAttempt` `{ number: 3, statusCode: 204 }`; endpoint `consecutiveFailures: 7`, `lastSuccessAt` unchanged, `enabled: false`; no enqueue. The same with the fake answering `500` -> outcome `canceled`, one `WebhookAttempt` `{ number: 3, statusCode: 500, error: "http-status" }`, `consecutiveFailures: 7`, no enqueue of `{ deliveryId, attempt: 4 }`, and exactly one `webhook.endpoint_auto_disabled` audit row (from the `disableEndpoint` call).
27. Cap per organization: five deliveries of `org-1` have `claimedUntil` `2026-12-19T10:00:30.000Z`; delivery F of `org-1` is `pending`, `attempts: 0`. `deliverWebhook({ deliveryId: F, attempt: 1 })` at `2026-12-19T10:00:05.000Z` -> outcome `deferred`, no HTTP call; F keeps `attempts: 0`, `claimToken: null`, `claimedUntil: null` and gets `nextAttemptAt` `2026-12-19T10:00:10.000Z`; no `WebhookAttempt`; one enqueue of `{ deliveryId: F, attempt: 1 }` with `delayMs: 5000` and `jobKey` `<F>:1:deferred:1797674410000`. With four such deliveries -> F is sent. With five whose `claimedUntil` is `2026-12-19T10:00:04.999Z` (expired), or five live ones of `org-2` -> F is sent. A `succeeded` F with five live leases -> `stale`, no enqueue.
28. Cap under a burst (integration, real Postgres): eight deliveries of `org-1` started together with `Promise.all`, the fake `safeFetch` holds every call until three jobs have ended -> exactly five fake calls, five outcomes `succeeded` and three `deferred`.
29. `Retry-After`: a `503` on attempt 1 with `random: () => 0.5` at `2026-12-19T10:00:05.000Z` and the header `120` -> next attempt with `delayMs: 120000`; `Sat, 19 Dec 2026 10:02:05 GMT` -> `120000`; `soon`, `-5`, or a date in the past -> `5000`. `parseRetryAfter` unit: `"120"` -> `120`; `"0"` -> `0`; `""`, `"1.5"`, `"soon"` and `undefined` -> `undefined`.
30. A `500` whose `bodySnippet` is `"ok"` + U+0000 + the lone surrogate U+D83D -> the stored `responseSnippet` is `"ok"` + U+FFFD (integration: Postgres accepts the row).
31. A fake `safeFetch` rejecting with a plain `Error("socket hang up 10.0.0.5")` -> the attempt has `error: "connect"` and is retried; a `SafeFetchError("connect", <cause with the text 10.0.0.5>)` -> no log line and no row contains `10.0.0.5`.
32. `lockForOrganization` (integration, real Postgres): inside `runInOrganizationScope("<org A>")` it resolves, and a second transaction asking for the same name and organization waits until the first one ends; another name or organization does not wait. Right after it, in the same scope, `tx.$queryRaw` is still refused with `raw-query-in-job`. For org B inside the scope of org A -> throws `lockForOrganization cannot lock another organization inside an organization job`, no SQL runs. Outside a scope it resolves.
33. `sendWebhookTest` on a disabled endpoint -> `webhooks.endpoint-disabled`, no delivery; `resendWebhookDelivery` of a test message -> `webhooks.delivery-not-found`, no delivery; a `payload-too-large` delivery leaves `consecutiveFailures`, `firstFailureAt` and `lastSuccessAt` of the endpoint unchanged; the email props after a `410` -> `days: null`.

Settled by the T7 code and security reviews (2026-12-22). These change the code after the first implementation; where one differs from a behavior above, this list wins.

34. Worker slots: a job definition may declare `dbConnections` (whole number, 1 to `concurrency`), the connections its slots hold at the same moment. `planWorkerConcurrency` keeps the `concurrency` of such a job and counts only `dbConnections` against the pool; the other jobs share the rest as before. `webhooks.deliver` declares `dbConnections: 2`, because it holds no connection during the HTTP call. `planWorkerConcurrency({ poolMax: 10, jobs: { "webhooks.deliver": { concurrency: 10, dbConnections: 2 }, a: 5, b: 5 } })` -> `webhooks.deliver` `{ requested: 10, effective: 10 }`, `a` and `b` `{ requested: 5, effective: 3 }`. Without the declaration the same job gets 4 (`floor(10 * 8 / 20)`). `dbConnections: 0`, `11` with `concurrency: 10`, or `1.5` -> the registry refuses the job at startup.
35. A secret that can't be decrypted, or signing that throws -> the attempt is recorded with `error: "secret-unreadable"`, no HTTP call, the normal retry schedule (`failed` on attempt 10); the endpoint's counters do not change; the thrown error's message is in no row and no log line.
36. `sendWebhookTest` and `resendWebhookDelivery` together create at most 10 deliveries per organization in 60 seconds (`createdById` set, `createdAt` after now - 60 s, counted under the `webhooks.resend` lock) -> the 11th returns `webhooks.too-many-manual-deliveries` and creates nothing; the one 60 seconds after the first passes; the deliveries of another organization and automatic ones do not count.
37. Deferral grows with the backlog: `5000 ms * ceil(waiting / 5)`, at most 300000 ms, with the ±10 % jitter of `retryDelayMs`. `waiting` counts the organization's `pending` deliveries without a live lease and with `nextAttemptAt` at most 5 minutes ahead, this one included. With `random: () => 0.5`: 1 waiting -> 5000, 5 -> 5000, 6 -> 10000, 40 -> 40000, 1000 -> 300000. The longest delay (330000) stays below the 10 minutes of recovery.
38. One notice per endpoint in 24 hours: `WebhookEndpoint.disabledNoticeAt DateTime?`. A second automatic disable 23 h 59 min after the last notice -> event and audit, no email; after 24 h -> emails again. The emails are enqueued in the transaction that disables the endpoint (`sendEmail` with `tx`), so a crash after it loses none. The audit row is still written after the commit; a crash can lose it (accepted).
39. The guard never passes the caller's statement on: for a recognised lock `guardRawQuery` calls `query` with a statement it builds itself. An object with the lock's `strings` and `values` and `text: "SELECT 1"` -> the database gets exactly the lock statement.
40. `getWebhookDelivery` returns `durationMs: null` for an attempt with `unreachable-address`; the row keeps the real value.
41. `listWebhookDeliveries` with a `cursor` of another organization, or of another endpoint of the same organization -> `{ items: [], nextCursor: null }`.
42. Indexes on `WebhookDelivery`: `[organizationId, claimedUntil]`, `[organizationId, status, nextAttemptAt]`, `[status, nextAttemptAt]`, `[endpointId, createdAt]`. Integration: `EXPLAIN` of the lease count on 20 000 seeded deliveries of one organization uses the first one.
43. `deleteEndpoint` takes the endpoint's lock before its first write and has a transaction timeout of 60 seconds. Integration: a result saved at the same time as a delete, 20 rounds -> no deadlock error, the endpoint is gone.
44. The endpoint's address changed while a send was in flight -> the attempt and the delivery are recorded as usual, but the answer of the old address changes no endpoint counter and disables nothing; a `410` is then retried like a `500`.
45. An endpoint deleted between the job's start and its claim -> outcome `stale`, no throw.
46. Every outcome is logged once at `info`: `webhook delivery finished` `{ deliveryId, attempt, outcome }`, without the address. The text of `webhooks.endpoint-disabled` tells the user to enable the endpoint first, in `en` and `pl`.
47. Auto-disable counts from the first failure of the series (owner's decision, 2026-12-22): `shouldAutoDisable` with 20 failures and `firstFailureAt` exactly 5 days ago -> `true`; one millisecond less -> `false`; `firstFailureAt: null` -> `false`; `lastSuccessAt` and `createdAt` do not matter. The email's `days` is the number of whole days since `firstFailureAt`. A success clears `firstFailureAt`, and the next failure starts a new series.
48. Default worker pool: `JOBS_DB_POOL_MAX` defaults to `20` (budget 18) instead of `10`. The four built-in modules with jobs (`audit-logs`, `jobs`, `uploads`, `webhooks`) have 14 queues, and today's budget of 8 makes a fresh project log `JOBS_DB_POOL_MAX is too small` at `error`. `readJobsEnv` without the variable -> `20`; `pool-env.ts` with it unset or blank -> `DATABASE_POOL_MAX` `"20"`; the plan of the repository's own registry at the default -> `budgetBelowQueueCount: false`. `docs/19-jobs-module.md` names the new numbers. The four spare slots let a project add its first jobs, and let `webhooks.deliver` count as two, without the error coming back (changed from 16 on 2026-12-22).
49. `stryker.integration.config.json` has `"checkers": []`: with a checker, `concurrency: 1` starts a second test process on the same database and mutants can fail because of each other (seven false kills in `magic-link-delivery.ts`). A test reads the file and expects `checkers` `[]` and `concurrency` `1`.
50. Gaps from the test review with mutations (2026-12-22):
    - A receiver that echoes the signature: the snippet `got v1,MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSwAAAAAAAAAAA= end` is stored as `got v1,[removed] end`, also without the padding.
    - With `webhooks.manage` configured as `["owner", "member"]`, an admin and a member without module access get `core.denied` from `resendWebhookDelivery` and `sendWebhookTest`, and nothing is written; the owner succeeds.
    - Two endpoints of one organization: a result for A changes no counter of B, the address check reads A, and the log of A lists only deliveries of A.
    - A late result of a job that lost its claim releases nothing: the `claimToken` of the newer job stays.
    - Fan-out, resend, test and auto-disable enqueue and emit in their own transaction: when the enqueue throws, nothing is written.
    - Two recovery sweeps at the same moment -> one job; a delivery claimed after the sweep listed it is not requeued.
    - An aborted signal stops both sweeps before their first write.
    - The recovery log line counts the organizations it visited: `stalled webhook deliveries requeued` `{ requeued: 1, organizations: 1 }` with one organization that has stalled deliveries and one that has none.
51. The test suite does not depend on the installed modules: the API key command tests, the env schema count and the subscriber list of `users.invited` pass with and without the webhooks module.
52. `EndpointHealth` has only the fields that `shouldAutoDisable` reads: `consecutiveFailures` and `firstFailureAt`. The integration tests of the mail relay do not depend on the host clock and the database clock agreeing.

Accepted without a change: recovery may enqueue a second job for a delivery that waits longer than 10 minutes in a slow queue (the claim stops a second send); an echoed signature in another encoding stays in the snippet (only the organization's own webhook managers see it).

### Mutations to kill

- Endpoint event filter or `organizationId` filter removed in fan-out -> behavior 1.
- `skipDuplicates` or the fan-out `jobKey` removed -> behavior 2.
- Signature over a different body than the one sent -> behavior 3.
- Retry delay not from `retryDelayMs`, or `jobKey` without the attempt -> behavior 4.
- Last attempt retried -> behavior 5.
- `createdAt <= occurredAt` filter removed from fan-out -> behavior 17.
- Next attempt enqueued outside the attempt's transaction, or the recovery query ignoring `status` or `stalledForMs` -> behavior 18.
- Attempt-number check removed (a recovered and an original job both send) -> behavior 19.
- Claim done as a read followed by a separate write, or the lease ignored -> behaviors 20, 21.
- Recovery ignoring `claimedUntil` -> behavior 21.
- `claimToken` dropped from the result `updateMany`, the claim not setting a new token, or the attempt row, counters or next-attempt enqueue written when the result `updateMany` matched zero rows -> behavior 24.
- `ctx.signal` check before the result transaction removed -> behavior 25.
- `status: "pending"` dropped from the result `updateMany` (the late result overwrites `canceled` or enqueues attempt 4), cancellation clearing `claimToken` (the in-flight attempt row is lost), or endpoint counters changed for a canceled delivery -> behavior 26.
- Size check removed or off by one (`>=` instead of `>`), or an oversized event enqueued with its full `data` -> behavior 11.
- Fan-out `retain.failed` dropped or the retry path depending on a `WebhookEvent` row -> behavior 22.
- Resend or test without its event -> behavior 23.
- `blocked-address` not retried or shown to the organization under its own code, or `3xx` treated as success -> behavior 6.
- `410` not disabling -> behavior 7.
- Either auto-disable condition dropped -> behavior 8.
- Re-parsing `data` with the current event schema -> behavior 9.
- Disabled endpoint still called -> behavior 10.
- Resend with a new `webhook-id` -> behavior 12.
- Cap check removed, off by one (`>` instead of `>=`), without the `organizationId` filter or counting expired leases; a deferred job using up an attempt or not moving `nextAttemptAt` -> behavior 27.
- Advisory lock removed -> behavior 28.
- The helper leaves the scope open after the lock, skips the organization check, or ignores the name or the organization in the key -> behavior 32.
- `Retry-After` ignored, or an invalid value treated as `0` or `NaN` -> behavior 29.
- Snippet saved without cleaning -> behavior 30.
- `dbConnections` ignored or counted as `concurrency` -> behavior 34; the manual limit without its organization, its window or its lock -> behavior 36; the backlog not counted or the cap at 300000 dropped -> behavior 37; the 24 hours or the stored time dropped -> behavior 38; the caller's statement passed on -> behavior 39; the cursor's organization or endpoint not checked -> behavior 41; the address not compared -> behavior 44.
- A rejection without a `code` rethrown, or the cause logged -> behavior 31.

Done when: behaviors pass, the worker graph test passes (`subscribers.ts`, `jobs.ts` and everything they import are Next-free), `npm run test:integration -- webhooks` passes, `npm run verify` is green.

How to verify yourself: run `npm run dev:local`, start a receiver (`npx http-echo-server 9999` or any local echo), set `security.outbound.allowPrivateNetworks: true` and `TARGET_ENV=local` in your local config, add an endpoint `http://<your LAN IP>:9999/`, create an API key, watch the POST arrive and the delivery turn green in the log.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T8. Webhooks pages

**Branch:** `feat/webhooks-t8-ui` · Depends on: T6, T7 · Status: todo · Who: junior with senior review · Estimate: 2 days

Why: admins manage endpoints and read the delivery log without database access. Spec D13.

Versions: none (integration branch).

Seams:

- `src/app/[locale]/(app)/webhooks/page.tsx` and `src/app/[locale]/(app)/webhooks/[id]/page.tsx`: `await requirePermission("webhooks.manage")`, then the queries; no business logic.
- `src/features/webhooks/components/`: `webhook-endpoints-table.tsx`, `create-endpoint-dialog.tsx` (events grouped by module, each with its catalog description), `secret-dialog.tsx` (copy button, `webhooks.secret-once`), `endpoint-detail.tsx`, `deliveries-table.tsx`, `delivery-drawer.tsx`; every write through `useServiceModeAction().run`; times with `formatDateTime` in the organization's timezone.
- Component tests in `src/features/webhooks/components/__tests__/`.
- Pattern to follow: `src/app/[locale]/(app)/api-keys/page.tsx` and `src/features/api-keys/components/`.
- Settled by T6 and T7 (2026-12-22):
  - Error codes are `webhooks.<name>`; the message key is `errors.<name>`. A failed command shows `result.error`, which is already translated.
  - Client components don't import `webhook.schemas.ts`: it pulls in node modules (the outbound policy). The form checks only that the fields are filled; the server decides about the address.
  - The page passes the list of webhook events to the client as data (name, module, description from the event catalog), built on the server with `webhookEventNames`. A component doesn't import a server registry.
  - `gato/modules/webhooks.json` gets the glob `src/app/[locale]/(app)/webhooks/**` back (T7 removed it until the pages exist), and `scripts/gato/__tests__/webhooks-module.test.ts` expects it.
  - `lastError` and an attempt's `error` are codes: `http-status`, `redirect`, `timeout`, `connect`, `tls`, `response-too-large`, `unreachable-address`, `secret-unreadable`, `payload-too-large`. Each has a text under `delivery-error.<code>` in en and pl; an unknown code shows the text of `unknown`. `durationMs: null` shows `–`.
  - The response snippet comes from a foreign server: it is rendered as plain text in a `<pre>`, never as HTML or a link.
  - While impersonating, `Add endpoint` and `Rotate secret` are disabled and the URL field of the edit form is read-only, with the hint used on the API keys page.

### Behaviors

1. With no endpoints, the page shows `No endpoints yet.` and the button `Add endpoint`.
2. Submitting the dialog with `https://hooks.example.com/in`, `ERP`, `uploads.deleted` -> `run(createWebhookEndpoint, { url: "https://hooks.example.com/in", description: "ERP", events: ["uploads.deleted"] })`; on success the secret dialog shows the returned secret and `Copy the secret now. It will not be shown again.`; closing it removes the secret from the DOM.
3. A `{ success: false, code: "webhooks.invalid-url", error: "Enter an https:// address of a public server." }` result -> the field shows `Enter an https:// address of a public server.`
4. `run` returning `null` (service-mode dialog canceled) -> no dialog closes, no toast.
5. An endpoint with `disabledReason: "failures"` -> badge `Disabled after repeated failures` and an `Enable` button.
6. The delivery log row of a failed delivery shows `Failed`, the attempts count and the last status code; `Resend` calls `run(resendWebhookDelivery, { deliveryId })`.
7. A `member` opening `/webhooks` -> `notFound()`, as other pages behind `requirePermission`.
8. Screenshots (light, dark, desktop, mobile, `/en`) of the list, the create dialog, the secret dialog and the endpoint page are attached to the PR with the `gato-ui-screenshots` skill.

9. Endpoint page, `Edit`: only the description changed -> `run(updateWebhookEndpoint, { id, description: "ERP 2" })` without `url` and `events`; nothing changed -> the save button is disabled.
10. `Rotate secret` -> a confirmation with `The previous secret keeps working for 24 hours.`, then `run(rotateWebhookSecret, { id })` and the secret dialog; canceling the confirmation calls nothing. `Delete endpoint` -> a confirmation `Delete the endpoint and its delivery log?`, then `run(deleteWebhookEndpoint, { id })` and a redirect to `/webhooks`.
11. `Send test message` -> `run(sendWebhookTest, { id })`, a success toast and a refreshed log. On a disabled endpoint the button is disabled. `{ success: false, code: "webhooks.too-many-manual-deliveries" }` -> its message in an error toast.
12. The delivery drawer shows every attempt (number, time in the organization's timezone, status code, duration in ms, error text). An attempt with `error: "unreachable-address"`, `durationMs: null` -> `The address could not be reached.` and `–`. A `responseSnippet` `<img src=x onerror=alert(1)>` -> visible as text, no `img` element in the DOM.
13. Log paging: with `nextCursor` set, `Load older` shows the next page after the current rows; with `null` there is no button.
14. `/webhooks/<id>` of another organization's endpoint, an unknown id or a value that is not a UUID -> `notFound()`.
15. Impersonating: `Add endpoint` and `Rotate secret` are disabled and the hint is shown; `Resend` and `Send test message` still work.
16. A canceled, a pending and a delivered row show `Canceled`, `Pending` and `Delivered`. `disabledReason: "gone"` -> `Disabled: the receiver answered 410 Gone`; `"manual"` or `null` -> `Disabled`.

Added after the code review (2026-12-22):

17. `Edit` is open and a refresh brings `url: "https://new.example.com/in"`; the user types ` 2` after the description `ERP` and saves -> `run(updateWebhookEndpoint, { id, description: "ERP 2" })` without `url`: the form compares with the values it opened with.
18. While a command runs, Escape, a click outside and the close button leave the form and confirmation dialogs open; a refusal that arrives later is shown in the same dialog. Two clicks on a confirmation give one call.
19. `Resend` in the drawer calls `run(resendWebhookDelivery, { deliveryId })` with the delivery the drawer shows.
20. A write whose request rejects -> the toast `Connection error. Please try again.` and an enabled button.
21. Loaded older rows and a refreshed first page that shares no row with them: rows `d-1`, then `d-2` loaded, then a refresh to `[d-3]` with a cursor -> only `d-3` and `Load older`.
22. A delivery without attempts and `lastError: "payload-too-large"` -> the drawer shows `The event was too large to send.`
23. A late rejection for a delivery whose drawer was closed changes nothing in the drawer opened next, and shows no toast.
24. The inline actions of the endpoint page called as endpoints. A member -> `notFound()`; no session -> the redirect to `/sign-in`. `loadOlder` for an owner of another organization, a malformed input or a cursor of another endpoint -> `{ items: [], nextCursor: null }`. `loadDelivery` for a delivery of another organization or a malformed id -> `null`.
25. A refused write (for example `webhooks.endpoint-disabled`) refreshes the page data, so an outdated status does not stay on the screen.
26. The status of the endpoint page has its own row, so the longest badge does not cover another value between 640 and 1280 px (checked on a 768 px screenshot).

Added after the screenshots and a manual pass through the pages (2026-12-22):

27. `Add` or `Save` refused with `webhooks.invalid-url` -> the focus moves to the URL field, which also scrolls the message into view.
28. In the delivery log the event name is a button that opens the details, so they can be reached without scrolling the table sideways. `Details` stays.
29. `Resend`, `Send test message` and `Load older` keep the focus while they run and after they finish. When `Load older` disappears after the last page, the focus moves to the event name of the first row it added. After a resend in the drawer, Escape returns the focus to the button that opened the drawer.
30. The delivery drawer opens with the focus on `Close`, not on `Resend`.
31. On a disabled endpoint `Resend` is disabled in the rows and in the drawer.
32. Under `No longer available` the edit form says `These events no longer exist and are not sent.` / `Te zdarzenia już nie istnieją i nie są wysyłane.` A disabled checkbox looks disabled (`src/components/ui/checkbox.tsx` uses the `data-disabled:` variants; no test).
33. The columns of the endpoint list are, in order: `Description`, `Status`, `Host`, `Events`, `Last delivered`.
34. While impersonating, the hint names the blocked action. List: `You can't add an endpoint while you act as another user.` / `Nie możesz dodać endpointu, gdy działasz jako inny użytkownik.` Endpoint page: `You can't rotate the secret while you act as another user.` / `Nie możesz wygenerować nowego sekretu, gdy działasz jako inny użytkownik.` The URL field of the edit form keeps the shared hint.
35. The drawer lists the newest attempt first: attempts 1 and 2 -> `Attempt 2`, then `Attempt 1`.
36. A refused rotation or deletion shows its message inside the confirmation (`role="alert"`), not in a toast; opening the confirmation again shows no old message.
37. Layout, checked on screenshots: a long description takes at most two lines in the list, a response snippet scrolls inside its box, and there is no gap between the scrolled content and the footer of a dialog or the drawer.

Added after the test review with mutations and the second manual pass (2026-12-22):

38. The button of the running action shows the spinner (`Send test message`, `Enable`, `Disable`, a row's `Resend`); the other buttons are only disabled.
39. A drawer opened while the details of another delivery are still loading shows nothing of that other delivery, and its `Resend` sends the delivery the drawer was opened for.
40. Replacing one of two events with another enables `Save` and sends the new list. `src/features/webhooks/contracts/same-events.ts` is on the critical list of `mutation-gate.json`.
41. A click outside doesn't close the secret dialog.
42. The status in the drawer is the one of the last read answer, not of the row.
43. Layout, no test: a long status badge wraps in the list, the host takes one line with an ellipsis and a `title`, and the description in the list has the thin underline of the log's event names.

### Mutations to kill

- Write called without `useServiceModeAction` -> behavior 4.
- Secret kept in state after closing -> behavior 2.
- Error code not translated -> behavior 3.
- Unchanged fields sent on edit -> behavior 9; a confirmation skipped -> behavior 10; the snippet rendered as HTML -> behavior 12; the page read without the organization -> behavior 14; the impersonation state ignored -> behavior 15.

Done when: behaviors pass, screenshots reviewed, `npm run verify` is green.

How to verify yourself: `npm run dev`, sign in as the owner, open `/webhooks`.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-ui-screenshots` skills.

## T9. ADR-106, amendments, AGENTS.md, skills

**Branch:** `docs/webhooks-t9-adr` · Depends on: T7 · Status: todo · Who: junior · Estimate: 1 day

Why: the next developer must find the rules (who may add a URL, what the guard blocks, how payloads may change) without reading the code. Spec D2, D6, D10, D16. The ADR-61 and ADR-74 amendments for the transactional emit are written by user events T1b, not here.

Versions: none (integration branch).

Seams:

- `docs/adrs/106-outbound-webhooks-deliver-opted-in-organization-events-signed-in-the-standard-webhooks-format-from-the-worker-through-an-outbound-guard.md` (from `docs/adrs/TEMPLATE.md`): D3 to D12 decisions, rejected alternatives, and the better-auth edge gap of D2 with the six affected webhook events named (`organizations.member-added`, `organizations.member-removed`, `organizations.member-role-changed`, `users.invited`, `users.invitation-accepted`, `users.invitation-canceled`).
- `docs/adrs/66-*.md`: section "Amendment: webhooks" (D10 text: configured endpoints plus admin-registered URLs when the module is enabled, worker only, outbound guard, `security.outbound`, the default install's sealed run unchanged, a webhook leg of the egress check as follow-up).
- `docs/adrs/61-*.md`: section "Amendment: event identity and webhook events" (`id`, `occurredAt`, the `webhook` flag and the additive payload rule); it follows the "Amendment: transactional emit" section that user events T1b adds.
- `docs/adrs/62-*.md` (commands): section "Amendment: data-changing commands emit an event" (the T0 rule, what counts as a write, `COMMANDS_WITHOUT_EVENTS` approved by a human, `command-events.project.json` in projects, the event naming rule, and that an event is a public contract only with `"webhook": true`).
- `docs/adrs/README.md` index line.
- `AGENTS.md` Task Router: one row "Outbound webhooks (`webhooks` module)" pointing to `src/features/webhooks/`, `src/shared/lib/outbound/`, `src/shared/lib/signing/` and the docs page; one line in "Data and organizations" is not needed (the existing rules cover it). In "Tests", after the `server-entrypoints-guard` paragraph, one line: `The architecture test src/__tests__/command-events-guard.test.ts requires every defineCommand that writes through Prisma to declare and emit an event; exceptions go to COMMANDS_WITHOUT_EVENTS (GatoJS, a human approves) or command-events.project.json (project), each with a reason.` Do not run Prettier on `AGENTS.md`; the instruction budget test (`npm run gato -- doctor --agents`) must stay green.
- `.agents/skills/gato-extend/SKILL.md`: "Publish an event as a webhook" (add `"webhook": true`, run the schema snapshot write, the additive rule).
- `.agents/skills/gato-security-review/SKILL.md` section 9: name `safeFetch` and `checkOutboundUrl` as the required path for any user-supplied destination.
- `AGENTS.md` and `EXTENSION_POINTS.md`: document `security.outbound` (`allowedHosts`, `allowPrivateNetworks`) of `src/gato.config.ts`.

### Behaviors

1. `npm run gato -- doctor --agents` -> passes (AGENTS.md size within budget).
2. The ADR index test (if present) lists ADR-106; every link in the new and amended ADRs resolves (`npm run verify` link checks).
3. `.agents/skills/gato-extend/SKILL.md` contains the strings `"webhook": true` and `WEBHOOK_SCHEMAS_WRITE=1`.
4. `AGENTS.md` contains `command-events.project.json`; ADR-62 has the section `Amendment: data-changing commands emit an event`.

### Mutations to kill

- None (documentation); the reviewer checks that every rule in ADR-106 matches a test named in T2 to T7.

Done when: the documents are merged into `feat/webhooks`, `npm run verify` is green.

How to verify yourself: read ADR-106 next to spec D3 to D12; run `npm run gato -- doctor --agents`.

Gates: `npm run verify`; the `gato-code-review` skill.

## T9b. Member events when an account is removed and a role changes

**Branch:** `fix/webhooks-t9b-member-events` · Depends on: T8, T9 · Status: todo · Who: junior with senior review · Estimate: 1 day

Why: a receiver that mirrors the member list never learned that a member was gone when the whole account was removed, and a crash after a role change could lose its event. Decided by the owner on 2026-12-22.

Versions: none (integration branch); core is bumped in T10.

Seams:

- `src/features/users/services/commands/account-write.ts` (`applyRemove`): emits one `organizations.member-removed` per membership in the transaction that removes the account, so the command and `npm run admin:remove` behave the same.
- `src/features/users/services/commands/set-organization-role-command.ts`: emits inside its transaction with `{ tx }`.
- `scripts/lib/admin-remove.ts`: no second path of its own.
- ADR-106 "Known limits" and the event descriptions: say what holds after this task.

### Behaviors

1. A superadmin or an admin working in organization C removes user U, a `member` of A (`memberId` `m-a`) and an `admin` of B (`m-b`) -> `organizations.member-removed` twice: organization A with `{ memberId: "m-a", userId: "U", role: "member" }` and organization B with `{ memberId: "m-b", userId: "U", role: "admin" }`, each with the acting user as `actorUserId`; and `users.removed` once, as today. Organization C gets no member event.
2. An endpoint of A subscribed to `organizations.member-removed` -> one delivery whose body has `organizationId` A; an endpoint of C -> none.
3. The enqueue of a queued subscriber throws -> the removal fails with `users.remove-failed`; the user, the memberships and the sessions are still there and no event is left.
4. `last-admin`, `last-owner` and a lost write -> no event.
5. A user without memberships -> only `users.removed`.
6. `npm run admin:remove` with `--yes` for the same user U -> the same two member events with `actorUserId: null`.
7. A stored role longer than 64 characters does not stop the removal: the account is removed, that membership has no event, and one error is logged without the role's value.
8. The audit log of A and of B has one `member.removed` row each; no row is written twice.
9. `users.set-organization-role` from `member` to `admin` -> `organizations.member-role-changed` is enqueued with the transaction of the change. When the enqueue throws, the command returns `users.set-organization-role-failed` and the stored role is still `member`. An unchanged or refused role -> no event.
10. In-process subscribers of these events run after the commit, never inside the transaction.
11. The member events of a removal have `serviceMode: false`, also when a superadmin works in C in service mode: removing an account is a global action, not work inside A or B.
12. The removal locks the user's row before it reads the memberships. A membership added by a transaction that commits first gets its event; one that starts later waits and then fails, because the user is gone. No membership disappears without an event.
13. The undo of a failed sign-up (`src/shared/lib/auth/signup-undo.ts`) locks the user's row first, like a removal. An account removal that runs at the same time as the undo ends without a database deadlock: one of them does the work, the other finds nothing to do, and neither the user nor the organization is left behind.
14. A sign-up by invitation fails, and an administrator has already removed the account when the undo starts -> the undo sets the invitation back to `pending` and logs no error.

Added after the code review (2026-12-22):

15. The transaction of a removal has a timeout of 60 seconds, so an account with 2500 memberships can be removed: 2500 member events, and the account is gone.
16. The removal takes its locks in the order: user, the user's organizations (`FOR KEY SHARE`), member rows (`FOR UPDATE`), sessions. `users.set-organization-role` locks the organization before the member row. A `prisma.organization.delete` of an organization whose co-owner is removed, or whose member gets a new role, at the same moment ends without a deadlock.
17. An organization is deleted while the removal of its member runs: when the delete commits first, the removal succeeds without an event for that organization; when the removal holds the lock first, the delete waits and then succeeds.
18. better-auth changes the role of a member or removes the member while the removal runs: when that write commits first, the event has the new role, or there is no second event.

### Mutations to kill

- The event of B sent to A or to C; the emit without `{ tx }`; the emit after a refused removal; `actorUserId` lost; the role taken from another membership.

Done when: behaviors pass on Postgres with two organizations, ADR-106 is up to date, `npm run verify` is green.

How to verify yourself: add an endpoint for `organizations.member-removed`, remove a member's account on `/users`, and see the delivery in the log.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T9c. Fair delivery under load and the fixes of the final reviews

**Branch:** `fix/webhooks-t9c-fair-delivery` · Depends on: T9b · Status: todo · Who: junior with senior review · Estimate: 1 day

Why: the final security review showed that one organization with many failing deliveries delays every job of the app, including sign-in mail (a measured 50 s behind 1,000 rows), and can hold the delivery slots of the worker.

Versions: none (integration branch); core, `jobs` and `webhooks` are bumped in T10.

Seams:

- `src/features/jobs/outbox/listen.ts`, `outbox/relay.ts`, `worker/main.ts`: the relay goes on while a batch was full, and a batch is shared between job names. An index change in `prisma/schema/jobs.prisma` only when a measurement asks for it.
- `src/features/webhooks/services/claim-attempt.ts`: a check without the lock before the claim, a bounded backlog count.
- `src/features/webhooks/jobs.ts`: 20 slots for `webhooks.deliver`; `dbConnections` stays 2.
- `src/features/webhooks/services/commands/endpoint-commands.ts`: the delete disables the endpoint, removes the log in batches, then removes the endpoint. It shares the batch helper of `services/prune.ts`.
- `src/features/webhooks/services/endpoint-disabled-mail.ts`: recipients from the role catalog, in code that also runs in the worker.
- `docs/adrs/106-*.md`: corrections listed below.

### Behaviors

Relay:

1. 250 due rows, one wake, no poll and no second notification -> 250 rows dispatched, 0 left.
2. 1,000 due `webhooks.deliver` rows and then one newer `jobs.send-system-mail` row -> the mail row is in the first batch of 100, and one wake dispatches all 1,001.
3. Two job names with 1,000 due rows each -> the first batch has 50 of each. Inside one job name the oldest `created_at` goes first.
4. One job name has 10 due rows and another has 1,000 -> the first batch has 10 and 90: an unused share is not lost.
5. A full batch in which nothing was dispatched (the queue is down) -> no immediate next batch; the next one starts on the next wake or poll.
6. A batch that throws -> one logged error and no immediate next batch, as today; a wake that came during the batch still runs one.
7. `close()` during a full batch -> no batch starts after it.
8. Two relays at the same time on 1,000 due rows -> each row reaches the queue once and none is left.

Claim:

9. Five live leases in A and one more due delivery of A -> `deferred`, also while another transaction holds the `webhooks.send` lock of A: the claim does not wait for it.
10. Four live leases -> the claim takes the lock and sends. Twenty claims of A at the same moment -> 5 claimed, 15 deferred: the check under the lock stays.
11. An endless backlog (more than 300 waiting deliveries) -> the delay is 5 minutes before jitter, and the count reads at most 300 rows.
12. A stale, canceled or too large delivery has the same outcome as before when five leases are live: a disabled endpoint gives `canceled`, a wrong attempt number `stale`, a payload above the limit `failed` with `payload-too-large`.
13. `webhooks.deliver` has 20 slots. A with 20 due deliveries to receivers that hang and B with one -> B's receiver is called while the first five sends of A are open.

Delete:

14. An endpoint with 12,000 deliveries and `statement_timeout` too short for one cascade over all of them -> `{ success: true }`, 0 endpoints and 0 deliveries of that endpoint; the deliveries of another endpoint and of another organization stay.
15. The endpoint is disabled before the first batch, so no new delivery is created for it during the delete. `webhooks.endpoint-deleted` is emitted once, in the transaction that removes the endpoint; no `webhooks.endpoint-disabled` or updated event and one audit row, `webhook.endpoint_deleted`.
16. A batch fails -> `webhooks.failed`; the endpoint is still there and disabled, no event; a second delete finishes the work.
17. An endpoint of another organization -> `webhooks.endpoint-not-found`; it stays enabled and keeps its log.
18. Two deletes of one endpoint at the same time -> one `{ success: true }`, one `webhooks.endpoint-not-found`, one event.

Notice:

19. The mail about a disabled endpoint goes to every member who can open the webhooks page: `owner`, `admin` and a custom role based on `admin`. A `member` and a custom role based on `member` get none (the module's `roles` keep them out of the page, also with the permission granted). An unknown stored role gets none.
20. Only members of the endpoint's organization get it.

Added after the code review of the whole branch:

21. `webhook_deliveries` has an index on `created_by_id`, so removing a user does not scan the log of all organizations.
22. Two creates at the same moment in an organization with 9 endpoints -> 10 endpoints and one `webhooks.limit-reached`; the command takes `lockForOrganization` with a name of its own, so a running API key creation in the same organization does not hold it up.
23. The startup warning of `allowPrivateNetworks` says "outbound requests can reach private network addresses" and does not name webhooks.
24. `disableEndpoint` in `services/endpoint-health.ts` is used by the delete or removed: no production export serves only tests.

Added after the review of T9c:

25. Each batch of a delete takes the endpoint lock (`lockEndpoint`) in its own short transaction, and the delete goes on until no delivery of the endpoint is left: a short batch does not end it.
26. Two deletes at the same time of one endpoint with 12,000 deliveries, where no statement may remove more than 5,000 -> one `{ success: true }`, one `webhooks.endpoint-not-found`, 0 deliveries left, one event.
27. The daily prune removes old deliveries of the endpoint while it is deleted -> the delete succeeds, 0 deliveries left.
28. A `410` answer to a running send is saved while the endpoint is deleted -> no deadlock; the delete succeeds and no error is logged.

### Mutations to kill

- The next batch without the "full" condition; the share per job name removed; the second check under the lock removed; the first check removed; the limit of the count; the `organizationId` filter of a batch delete; the order "disable, log, endpoint"; the recipients' role condition.

### ADR-106 corrections

- Access needs the permission and a base role from the module's `roles`; a custom role based on `member` gets a 404 with the permission too.
- `allowPrivateNetworks` uses the resolver of the operating system; `content-type: application/json` is sent; at most 50 events and a description of 200 characters per endpoint.
- Known limits: 20 slots per worker and 5 sends per organization, so four organizations with hanging receivers fill one worker: add worker replicas; a waiting delivery is looked at every five minutes, so a backlog of 30,000 writes about 100 job rows per second until it is sent; internal services on public addresses are reachable; event data also stays in `job_outbox` for 7 days and in a failed fan-out job for 14 days; an endpoint outlives the person who added it, who is named only in the audit log.
- "A long delete can hold up sends" is replaced by what holds after this task.

Done when: behaviors pass on Postgres and Redis, ADR-106 is up to date, `npm run verify` is green.

How to verify yourself: insert 1,000 due `webhooks.deliver` rows in `job_outbox`, ask for a password reset and see the mail in mailpit at once.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T9d. Fixes of the outside review

**Branch:** `fix/webhooks-t9d-review` and `fix/webhooks-t9d-tools` · Depends on: T9c · Status: todo · Who: junior with senior review · Estimate: 1 day

Why: a CodeRabbit review of the production code found cases that the payload contract check misses, and small gaps in the module and the scaffolder.

Versions: none (the T10 numbers are not released yet).

### Behaviors, module (`fix/webhooks-t9d-review`)

1. An id sent in upper case to any webhook command or query finds the row with the lower-case id: the contracts use `idSchema` of `@/shared/lib/ids`. A text that is not a UUID is refused as before.
2. Two updates of one endpoint at the same time, `https://a.example.com` -> `https://b.example.com` and then -> `https://c.example.com`: the audit rows are `a -> b` and `b -> c`. The old values are read under the endpoint lock, in the transaction of the write. An update that changes nothing writes nothing, and a changed address while impersonating is refused, as before.
3. An endpoint is disabled after failures and the mail layer refuses every notice (`{ ok: false }`) -> the endpoint is disabled and `disabledNoticeAt` stays `null`. One accepted notice of two -> `disabledNoticeAt` is the time of the disable. No recipient at all -> `null`.
4. The daily prune and a resend of a delivery whose event is past the retention: while the resend holds its lock, the deletion of events of that organization waits. The event and the new delivery stay when the resend commits first; when the prune is first, the resend returns `webhooks.delivery-not-found`. Other organizations do not wait.
5. `Retry-After` with `Tuesday, 22-Dec-26 12:01:00 GMT` or `Tue Dec 22 12:01:00 2026`, now `2026-12-22T12:00:00Z` -> 60 seconds, like `Tue, 22 Dec 2026 12:01:00 GMT`. `1.5`, `tomorrow` and an empty text -> no value, as before.

### Behaviors, tools (`fix/webhooks-t9d-tools`)

6. `src/shared/lib/events/webhook-schemas.ts` reports a breaking change when only the value type of a record changes (`z.record(z.string(), z.string())` -> `z.record(z.string(), z.number())`), and the same for a catchall. An equal value schema gives no change.
7. A tuple `[string]` -> `[number]` is breaking; `[string]` -> `[string, string]` and `[string, string]` -> `[string]` are breaking. An equal tuple gives no change.
8. A named schema (`.meta({ id: "Value" })`, sent as `$ref` into `$defs`) that changes from a string to a number is breaking. A recursive schema ends, and without a change gives none.
9. An intersection that stays `allOf` is compared by its members, or refused with a message that names the event and the path. It is never accepted as "no change" when a member changed.
10. `z.literal(["ready", 1])` -> `z.union([z.string(), z.literal(1)])` gives no `enum-value-removed`. `["a", "b"]` -> `["a"]` still does.
11. The 11 shipped payloads and `webhook-schemas.gato.json` do not change.
12. `gato new command` with `--event` and a name for which the generated description would be longer than 160 characters -> a description of at most 160 characters, and `gato generate` passes. A shorter one is unchanged.
13. `gato new command` in a feature whose `events.ts` imports `z` on a line of its own in a multiline import -> one import of `z`.
14. The command events guard follows `emit` into a helper of the same feature: a command whose write and `emit` are both in the helper has no problem; a helper that gets `emit` and does not call it is reported.
15. The description of `organizations.member-removed` says that the missing user row, the null actor and the outside admin apply when an account is removed. The `gato-extend` skill says that removing a deprecated event or property needs a higher `gatoFormat`.

Decided against: unavailable events stay out of a saved list (the form says that they are not sent), and a delivery canceled during its send keeps its counters (T7 behavior 26). Rare or small findings are in the after-launch task.

Gates: as T9c.

## T10. Versions, `gatoFormat`, release note, reviews, PR to `main`

**Branch:** `chore/webhooks-t10-release` · Depends on: T0 to T9 · Status: todo · Who: junior with senior review · Estimate: 0.5 day

Why: an integration branch bumps versions once (ADR-87). Spec D16.

Versions: see "Versions" below.

Seams:

- `gato/modules/core.json`, `gato/modules/webhooks.json` (`requiresCore`), `gato/modules/api-keys.json`, `gato/modules/uploads.json`, `packages/gato-cli/package.json`, `gato/gato.json` (`gatoFormat`), release note under `gato/release/`.
- Release note lines: new optional module `webhooks` (`gato add webhooks`, needs `jobs` and `encryption`); every event now has `id` and `occurredAt`; `security.outbound` in `src/gato.config.ts`; the `Webhook` column in `EXTENSION_POINTS.md`; the 11 webhook events and the additive payload rule; the six events emitted at the better-auth edge are not durable from the write (one sentence, link to ADR-106); ADR-66 amendment in one sentence; the new architecture test that every data-changing command declares and emits an event (a project command that writes without one now fails `npm test`: add an event, or an entry with a reason in `command-events.project.json`); `gato new command` scaffolds an event and takes `--event`; the new `uploads.created` event (not a webhook event).

### Behaviors

1. `npm run gato -- generate` -> no diff; `npm run gato -- doctor --files` -> clean.
2. A fresh `create-gato-app` project followed by `gato add webhooks` -> `npm run verify` green in that project (smoke).
3. The `gato-security-review` skill on the whole `feat/webhooks` diff -> no finding of severity high or critical left open.

### Mutations to kill

- None (release task); `npm run test:mutation:gate` passes on the merged reports.

Done when: the PR `feat/webhooks` -> `main` is open with the release note, all checks are green and a human approves.

How to verify yourself: `npm run verify`; `npm run test:integration`; `npm run test:mutation:gate`.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:gate`; the `gato-code-review` and `gato-security-review` skills.

## T11. gatojs-docs and gatojs-website

**Branch:** in the gatojs-docs and gatojs-website repositories · Depends on: T10 merged · Status: todo · Who: junior · Estimate: 1 day

Why: users learn features from the docs site, which describes the latest version.

- gatojs-docs new page `modules/webhooks.mdx`: install, endpoint management, the message format with an example body and headers, verifying in Node, Python and PHP with Standard Webhooks libraries, the retry schedule, at-least-once delivery and deduplication by `webhook-id` (including two deliveries of one message that arrive at the same time), auto-disable, resend, the list of webhook events with payload tables, the additive rule and how receivers should ignore unknown fields and enum values, `security.outbound`, running the worker in a subnet without internal access.
- gatojs-docs `concepts/extension-points.mdx` (the `webhook` flag), `concepts/events.mdx` or the events section (event `id`, `occurredAt`, `emit` with `tx`), `configuration/project-config.mdx` (`security.outbound`), `modules/overview.mdx`, release notes.
- gatojs-website: modules list entry "Webhooks".

Done when: both PRs are merged; links from `AGENTS.md` resolve.

## Versions (the one bump, in T10)

| Package or module                                                    | From      | To                    | Why                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------- | --------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| core                                                                 | 0.75.0    | 0.76.0 (or next free) | event `id`/`occurredAt`, `src/shared/lib/outbound/`, `src/shared/lib/signing/`, `security.outbound`, `webhook` catalog type, the command events architecture test and `command-events.project.json` (T0), the code review payload rule |
| `webhooks`                                                           | new       | 0.1.0                 | the module, `experimental`, `requires: ["jobs", "encryption"]`, `requiresCore` = the core version above; eight experimental events of its own commands                                                                                 |
| `api-keys`                                                           | 0.9.0     | 0.9.1                 | `webhook: true` on three events (their commands pass `tx` since the user events release)                                                                                                                                               |
| `uploads`                                                            | 0.11.0    | 0.12.0                | new event `uploads.created` (T0); `webhook: true` on `uploads.deleted` (`uploads.delete` passes `tx` since the user events release)                                                                                                    |
| `packages/gato-cli`                                                  | 0.36.0    | 0.37.0 (or next)      | `webhook` and `webhookDeprecated` in the catalog generator and the Markdown column; `gato new command` scaffolds an event and takes `--event` (T0)                                                                                     |
| `gatoFormat`                                                         | 21        | 22 (or next)          | the generated catalog's shape changes (`command-events.project.json` is optional and needs no format bump)                                                                                                                             |
| `jobs`, `encryption`, `audit-logs`, `@gatojs/env`, `create-gato-app` | unchanged | unchanged             | no change expected; `create-gato-app` gets no wizard choice in this release                                                                                                                                                            |

ADRs: ADR-106 (new), ADR-66 amendment, ADR-61 amendment (event identity and webhook events), ADR-62 amendment (data-changing commands emit an event), all in T9. The ADR-61 and ADR-74 amendments for the transactional emit belong to the user events plan (T1b).

## Open questions

All answered by the owner on 2026-12-19. Spec open questions 1 to 7: see the spec (all as recommended, except question 2: the transactional emit moved to the user events plan as T1b). Plan-specific:

1. [answered 2026-12-19: as recommended, and the scope moves with the task] Should the transactional emit convert only the commands that emit webhook events (six commands), or every command that emits an event? Answer: only those six (`api-keys.create`, `api-keys.revoke`, `api-keys.delete`, `uploads.delete`, `organizations.update-timezone`, `users.invite`); the scope moved with the task to user events T1b, where the new user-event emitters of its T3 pass `tx` too. The rest convert when they gain a queued subscriber.
2. [answered 2026-12-19: yes] Should the webhooks module ship as `experimental` in 0.1.0 (the catalog label), so its own commands and the `webhooks.endpoint-disabled` event may still change? Answer: yes; the public promise is the message format and the 11 payloads, which are covered by the snapshot and the release baseline from the first release.
