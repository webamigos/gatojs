# Outbound webhooks module: plan

Spec: [`2026-12-19-webhooks-module.md`](../specs/2026-12-19-webhooks-module.md). **Decisions accepted by the owner on 2026-12-19:** spec D1 to D16 and open questions 1 to 7 as recommended, except open question 2: the transactional emit is not a task of this plan; it is task T1b of the user events plan (see "Prerequisites"). The plan's own open questions are answered at the end. Base when written: `origin/main` at `a90a1618` (GatoJS 0.120.1, core 0.75.0, `jobs` 0.14.0, `encryption` 0.4.0, `api-keys` 0.9.0, `uploads` 0.11.0, `packages/gato-cli` 0.36.0, `gatoFormat` 21, latest ADR file 105, ADR 101, 103, 104 reserved). Task mode: strict (`npm run task:mode`; the GatoJS repository has `gato/gato.json`).

**Prerequisites:** task T1b "Queued subscribers enqueue in the emitter's transaction" of the user events plan ([`2026-12-17-user-events-and-self-commands.md`](2026-12-17-user-events-and-self-commands.md), ClickUp task [Events: queued subscribers enqueue in the same transaction as the write](https://app.clickup.com/t/1k61qurbwg9)) merged to `main` with that plan's release (its T10). It gives `emit(name, payload, { tx })` in commands and `emitEvent(origin, name, payload, { tx })` outside them, converts `api-keys.create`, `api-keys.revoke`, `api-keys.delete`, `uploads.delete` and `organizations.update-timezone` to pass `tx`, and brings the user event scope that D4 checks against. Re-read the base versions above when `feat/webhooks` is created; they will have moved.

Integration branch: `feat/webhooks`, created from `origin/main` after the prerequisite has merged, before T1. Every task is one branch and one PR into it; versions are bumped once, in T10, which opens the PR from `feat/webhooks` to `main`.

## Who this plan is for

A developer joining in January 2027 should be able to take any task without reading the rest of the repository first. Read in this order: the spec sections "Brief" and "Terms used in this spec", then `AGENTS.md` ("Data and organizations", "Tests that try to break the code"), then the task. Each task names why it exists, its files and signatures, its behaviors with literal expected values, the mutations its tests must kill, what "done" means and how to check it yourself. Skills: `.agents/skills/gato-task/SKILL.md` (how a task runs), `.agents/skills/gato-ship/SKILL.md` (task to PR), `.agents/skills/gato-new-module/SKILL.md` (T6), `.agents/skills/gato-security-review/SKILL.md` (T2, T7, T10).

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

| Wave        | Tasks          | Notes                                                                                                                                                                                                                                                                                |
| ----------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1           | T1, T2, T3, T4 | disjoint files: events library; `src/shared/lib/outbound/` and `gato-config-security.ts`; `src/shared/lib/signing/` and `outbound/retry.ts` (T3 creates only `retry.ts` in the folder T2 owns, agree the file split up front); `packages/gato-cli` and `extension-points.json` files |
| 2           | T5, T6         | T5 after T4; T6 after T2, T3, T4. T6 edits only `src/features/webhooks/` and `prisma/schema/webhooks.prisma`                                                                                                                                                                         |
| 3           | T7             | needs T1, T2, T3, T6                                                                                                                                                                                                                                                                 |
| 4           | T8, T9         | UI; docs and ADRs                                                                                                                                                                                                                                                                    |
| 5           | T10            | versions, release note, security and branch review, PR to `main`                                                                                                                                                                                                                     |
| after merge | T11            | gatojs-docs and gatojs-website                                                                                                                                                                                                                                                       |

## Task table

| Task | Title                                                       | Branch                       | Depends on     | Who                        | Model  | Estimate |
| ---- | ----------------------------------------------------------- | ---------------------------- | -------------- | -------------------------- | ------ | -------- |
| T1   | Event id and `occurredAt` on every event                    | `feat/webhooks-t1-event-id`  | none           | senior                     | opus   | 0.5 day  |
| T2   | Outbound guard and `security.outbound`                      | `feat/webhooks-t2-outbound`  | none           | senior                     | opus   | 2 days   |
| T3   | Signing and retry helpers                                   | `feat/webhooks-t3-signing`   | none           | senior with junior pairing | opus   | 1 day    |
| T4   | `webhook` flag in the extension point catalog               | `feat/webhooks-t4-catalog`   | none           | senior                     | opus   | 1 day    |
| T5   | Payload contract snapshot and comparator                    | `feat/webhooks-t5-schemas`   | T4             | senior                     | opus   | 1.5 days |
| T6   | Module, data model, endpoint commands and queries           | `feat/webhooks-t6-module`    | T2, T3, T4     | senior                     | opus   | 2.5 days |
| T7   | Delivery pipeline, auto-disable, resend and test            | `feat/webhooks-t7-delivery`  | T1, T2, T3, T6 | senior                     | opus   | 3.5 days |
| T8   | Webhooks pages                                              | `feat/webhooks-t8-ui`        | T6, T7         | junior with senior review  | sonnet | 2 days   |
| T9   | ADR-106, amendments, AGENTS.md, skills                      | `docs/webhooks-t9-adr`       | T7             | junior                     | sonnet | 1 day    |
| T10  | Versions, `gatoFormat`, release note, reviews, PR to `main` | `chore/webhooks-t10-release` | T1 to T9       | junior with senior review  | sonnet | 0.5 day  |
| T11  | gatojs-docs and gatojs-website                              | (other repositories)         | T10 merged     | junior                     | sonnet | 1 day    |

Total: about 16.5 working days for one developer with review (the transactional emit, 1.5 days, moved to the user events plan; T7 grew by half a day for the stalled-delivery recovery); with two lanes about 11. Critical path: T2 (or T4), T6, T7, T8, T10 (about 10.5 days).

## T1. Event id and `occurredAt` on every event

**Branch:** `feat/webhooks-t1-event-id` · Depends on: none · Status: todo · Who: senior · Estimate: 0.5 day

Why: a webhook receiver deduplicates by `webhook-id`, which must be the same for every retry and resend of one event, so the event needs an id when it is emitted. Today the envelope has none (`src/shared/lib/events/define-events.ts:20-27`). Spec D1.

Why this task stays here and not in the user events plan: the transactional emit (user events T1b) does not need a public id, and the user events plan needs only an internal per-emit id for user-event job keys (its decision 12, one `randomUUID()` per `emit`). Webhooks are the first consumer of a public `event.id`. This task makes that per-emit id the envelope's `id`, so there is one id per emit, not two.

Versions: none (integration branch).

Seams:

- `src/shared/lib/events/define-events.ts`: `DomainEvent` gains `readonly id: string` and `readonly occurredAt: string` (ISO 8601 with milliseconds and `Z`).
- `src/shared/lib/events/event-bus.ts`: `EventBusInput` gains `newId?: () => string` and `now?: () => Date` (defaults `newId` from `@/shared/lib/ids` and `() => new Date()`); `emit` sets both on the frozen envelope after the payload parse, for organization and user events; `defaultJobKey` is unchanged for organization events, and for user events it hashes `event.id` in place of the per-emit `randomUUID()` of user events decision 12 (same behavior: one job per emit). The transactional path of user events T1b (`emit(..., { tx })` and its `afterCommit`) reuses the same envelope, so the queued and the plain subscribers see the same `id`.
- `src/shared/lib/devtools/kinds.ts`: `EventEntryData` gains `id: string | null` (`null` for rejected emits).
- Tests that build envelopes by hand (`src/shared/lib/events/__tests__/`, audit subscriber tests) get the two fields; no behavior of an existing subscriber changes.

### Behaviors

1. A bus built with `newId: () => "0190a000-0000-7000-8000-000000000001"` and `now: () => new Date("2026-12-19T10:00:00.000Z")`; `emit({ organizationId: "org-1", actorUserId: "u-1" }, "organizations.timezone-changed", { previous: null, timezone: "Europe/Warsaw" })` -> the subscriber receives `{ id: "0190a000-0000-7000-8000-000000000001", occurredAt: "2026-12-19T10:00:00.000Z", name: "organizations.timezone-changed", organizationId: "org-1", actorUserId: "u-1", serviceMode: false, impersonatedBy: null, payload: { previous: null, timezone: "Europe/Warsaw" } }`, frozen.
2. Two emits with the same origin and payload on a bus with the real `newId` -> two different `id` values, both matching `/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/`.
3. A queued subscriber without `jobKey` receives two emits with an identical payload -> `enqueueJob` called twice with the **same** `jobKey` (unchanged deduplication); a queued subscriber with `jobKey: (event) => event.id` -> two different keys. A user event emitted twice with the same payload -> two different default keys (user events decision 12 still holds).
4. An emit with an invalid payload -> the dev console entry has `id: null` and `rejected: "invalid-payload"`; a successful emit -> `id` equals the envelope id.
5. A subscriber that tries `event.id = "x"` in strict mode -> throws `TypeError`; the next subscriber sees the original id.
6. `emit(origin, "api-keys.created", payload, { tx: "tx-1" })` with one queued and one plain subscriber, then `afterCommit()` -> the queued payload function and the plain subscriber see the same `event.id`.

### Mutations to kill

- `id` or `occurredAt` missing from the envelope -> behavior 1.
- One id per bus instead of per emit -> behavior 2.
- `defaultJobKey` switched to the event id -> behavior 3.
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

- `src/shared/lib/outbound/policy.ts`: `export interface OutboundPolicy { allowedHosts?: readonly string[]; allowPrivateNetworks?: boolean; allowHttp?: boolean }`; `export function outboundPolicy(config: GatoConfig, targetEnv: TargetEnv): OutboundPolicy` (`allowHttp` true only for `local` and `test`).
- `src/shared/lib/outbound/blocked-address.ts`: `export function isBlockedAddress(address: string, options?: { allowPrivateNetworks?: boolean }): boolean` (ranges of spec D10; `allowPrivateNetworks` lifts only `10/8`, `172.16/12`, `192.168/16`, `100.64/10`, `fc00::/7`).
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
10. `defineGatoConfig({ security: { outbound: { allowedHosts: ["https://x.example"] } } })` -> `GatoConfigError` with `security.outbound.allowedHosts[0]: use a host name such as example.com or *.example.com`.
11. `outboundPolicy(config, "production").allowHttp` -> `false`; `"local"` -> `true`; `"staging"` -> `false`.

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

**Branch:** `feat/webhooks-t4-catalog` · Depends on: none · Status: todo · Who: senior · Estimate: 1 day

Why: `stable` promises a stable event key to in-process subscribers; publishing a payload to third parties is a separate opt-in that lives next to the event. Spec D3, D4, open question 1.

Versions: none (integration branch); T10 bumps `gato-cli` and `gatoFormat`.

Seams:

- `packages/gato-cli/src/generate/` (the extension point generator): event entries accept `"webhook": true` and `"webhookDeprecated": "<replacement event or empty>"`; `src/extension-points.generated.ts` `ExtensionPoint` gains `webhook?: true` and `webhookDeprecated?: string` on events; `EXTENSION_POINTS.md` Events table gets a `Webhook` column (`yes`, `deprecated` or empty).
- Generator problems (fail `gato generate`): `event <key>: webhook requires stability "stable"`; `event <key>: webhookDeprecated requires webhook`.
- `src/shared/lib/events/webhook-events.ts` (new, core, worker-safe): `export function webhookEventNames(catalog: typeof extensionPoints): readonly string[]` (sorted); `export function webhookEventProblems(input: { catalog; core: EventMap; events: readonly ModuleEntry<EventMap>[] }): string[]` (`webhook event <key> is not declared on the bus`; `webhook event <key> is user-scoped`, using `eventScope` from the user events plan, which is on `main` before this plan starts).
- `"webhook": true` on the 11 events of spec D3 in `src/features/organizations/extension-points.json`, `src/features/users/extension-points.json`, `src/features/api-keys/extension-points.json`, `src/features/uploads/extension-points.json`.
- `src/shared/lib/events/__tests__/webhook-events-registry.test.ts`: the real catalog and registry -> no problems.

### Behaviors

1. A catalog fixture with `"organizations.member-added": { "stability": "stable", "webhook": true, ... }` -> generated line contains `webhook: true`; the Markdown row ends with `| yes |`.
2. `"webhook": true` with `"stability": "experimental"` -> `gato generate` exits non-zero with `event x.y: webhook requires stability "stable"`.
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

- `src/shared/lib/events/webhook-schemas.ts` (core): `export type WebhookSchemaSnapshot = Record<string, unknown>` (event name to JSON Schema from `z.toJSONSchema(schema, { io: "output" })`); `export function webhookSchemaSnapshot(input: { names: readonly string[]; core: EventMap; events: readonly ModuleEntry<EventMap>[] }): WebhookSchemaSnapshot`; `export interface BreakingChange { event: string; path: string; change: "event-removed" | "property-removed" | "type-changed" | "became-required" | "new-required" | "became-optional" | "became-nullable" | "enum-value-removed" }`; `export function breakingChanges(previous: WebhookSchemaSnapshot, current: WebhookSchemaSnapshot): BreakingChange[]`.
- `webhook-schemas.gato.json` (repository root, Gato file listed in the core manifest) and `webhook-schemas.project.json` (project-owned, created empty `{}` by `gato generate` when missing; GatoJS events go to the first, project-module events to the second by module origin).
- `src/shared/lib/events/__tests__/webhook-schemas-contract.test.ts`: compares both files with the current schemas; fails on any breaking change with `webhook payload <event> <path>: <change>`; fails when the files differ from the current snapshot with `webhook schemas changed additively; run WEBHOOK_SCHEMAS_WRITE=1 npm test -- webhook-schemas-contract`; with that variable set and no breaking change, it rewrites the files.
- Release baseline (a PR cannot edit it): `scripts/gato/webhook-schemas-baseline.ts` (repository only, not shipped): `export function releaseBaselineProblems(input: { baseline: WebhookSchemaSnapshot | null; current: WebhookSchemaSnapshot; baselineFormat: number; currentFormat: number }): string[]`; `null` baseline (the file did not exist at the tag) -> `[]`; any breaking change while `currentFormat <= baselineFormat` -> `webhook payload <event> <path>: <change> since <tag>; a breaking change needs a gatoFormat bump and a deprecation period`. `scripts/gato/__tests__/webhook-schemas-release-baseline.test.ts` reads the baseline with `git show <tag>:webhook-schemas.gato.json` and `<tag>:gato/gato.json`, where `<tag>` is `git describe --tags --abbrev=0 --match "v[0-9]*" HEAD` (the last release reachable from the branch; CI checks out with `fetch-depth: 0`, so tags are present). Editing the snapshot in the same PR therefore no longer hides a removed property: the comparison is against the released file. In a project, `webhook-schemas.gato.json` is a Gato file, so a hand edit is reported by `npm run gato -- doctor --files` (part of `npm run verify`); `webhook-schemas.project.json` belongs to the project and the docs say its diff needs a reviewer's eye.
- `src/features/webhooks` does not exist yet; the old-shape delivery check is T7 behavior 9.

### Behaviors

1. `breakingChanges({ "a.b": { type: "object", properties: { x: { type: "string" } }, required: ["x"] } }, { "a.b": { ..., properties: { x: { type: "string" }, y: { type: "string" } }, required: ["x"] } })` -> `[]` (optional property added).
2. Same with `y` added to `required` -> `[{ event: "a.b", path: "y", change: "new-required" }]`.
3. `x` removed -> `[{ event: "a.b", path: "x", change: "property-removed" }]`; `x` changed to `{ type: "number" }` -> `type-changed`; `x` removed from `required` -> `became-optional`; `x` changed to `{ type: ["string", "null"] }` -> `became-nullable`.
4. An enum `["owner", "admin", "member"]` changed to `["owner", "admin"]` -> `[{ ..., path: "role", change: "enum-value-removed" }]`; changed to `["owner", "admin", "member", "viewer"]` -> `[]`.
5. `"a.b"` missing from current -> `[{ event: "a.b", path: "", change: "event-removed" }]`; a new event in current -> `[]`.
6. Nested object property removed at `user.email` -> path `"user.email"`.
7. The committed `webhook-schemas.gato.json` equals `webhookSchemaSnapshot` of the real registry (test passes on the branch).
8. Property: for any snapshot `s`, `breakingChanges(s, s)` -> `[]`.
9. `releaseBaselineProblems({ baseline: { "a.b": <schema with x required> }, current: { "a.b": <schema without x> }, baselineFormat: 22, currentFormat: 22 })` -> `["webhook payload a.b x: property-removed since <tag>; a breaking change needs a gatoFormat bump and a deprecation period"]` (the test injects `<tag>` = `v0.130.0`); the same with `currentFormat: 23` -> `[]`; `baseline: null` -> `[]`.
10. A branch that removes a property and rewrites `webhook-schemas.gato.json` to match -> the contract test of behavior 7 passes, the release baseline test fails with the line of behavior 9 (the case a snapshot alone cannot catch).

### Mutations to kill

- Each change kind not detected -> behaviors 2 to 6.
- Enum additions reported as breaking -> behavior 4.
- Nested paths not walked -> behavior 6.
- Release baseline ignored, or the format check inverted -> behaviors 9, 10.

Done when: behaviors pass, both JSON files are committed, the release baseline test runs in CI, `npm run verify` is green.

How to verify yourself: add an optional field to `uploads.deleted` locally, run `npm test -- webhook-schemas-contract` (fails with the write hint), then remove a field (fails with `property-removed`); revert.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill.

## T6. Module, data model, endpoint commands and queries

**Branch:** `feat/webhooks-t6-module` · Depends on: T2, T3, T4 · Status: todo · Who: senior · Estimate: 2.5 days

Why: endpoints are organization data written by admins, so they follow every rule of `AGENTS.md` "Data and organizations": commands with service-mode confirmation, permission, audit, isolation tests. Spec D7, D11, D12. Follow `.agents/skills/gato-new-module/SKILL.md`.

Versions: none (integration branch).

Seams:

- `gato/modules/webhooks.json`: `name: "webhooks"`, `version: "0.1.0"`, `requires: ["jobs", "encryption"]`, `requiresCore` set in T10, files `prisma/schema/webhooks.prisma`, `src/features/webhooks/**`, `src/app/[locale]/(app)/webhooks/**`; `schemaRelations` `Organization` -> `webhookEndpoints WebhookEndpoint[]`, `webhookEvents WebhookEvent[]`, `webhookDeliveries WebhookDelivery[]`, `webhookAttempts WebhookAttempt[]`.
- `prisma/schema/webhooks.prisma` and a migration: the four models of spec D11, ids `@default(uuid(7)) @db.Uuid`, `@@unique([endpointId, eventId, sequence])`, indexes `(organizationId, createdAt)` on each.
- `src/features/webhooks/module.ts`: `key: "webhooks"`, nav `webhooks.list` (`/webhooks`, icon `webhook`, order 86), `routePrefixes: ["/webhooks"]`, `roles: ["owner", "admin"]`, `permissions: { "webhooks.manage": { defaultRoles: ["owner", "admin"], labelKey: "permissions.manage" } }`, `auditActions` for the nine actions of the Messages table, `commands` (the seven of spec D12).
- `src/features/webhooks/extension-points.json`: module `experimental`; nav, commands, permission, event `webhooks.endpoint-disabled` (experimental, no `webhook` flag).
- `src/features/webhooks/events.ts`: `webhooks.endpoint-disabled` `{ endpointId: z.string(), reason: z.enum(["failures", "gone"]) }`.
- `src/features/webhooks/contracts/webhook.schemas.ts`: `endpointUrlSchema(policy)`, `createEndpointSchema`, `updateEndpointSchema`, `endpointIdSchema`, `deliveryIdSchema` (description 1 to 200 characters, `events` 1 to 50 unique names from `webhookEventNames`).
- `src/features/webhooks/services/endpoint-secret.ts`: `export async function sealSecret(organizationId: string, secret: string): Promise<string>`; `export async function openSecrets(endpoint: { organizationId: string; secretCiphertext: string; previousSecretCiphertext: string | null; previousSecretExpiresAt: Date | null }, now: Date): Promise<string[]>` (new first; old only before expiry). One previous slot only: `rotateWebhookSecret` refuses with `webhooks.errors.rotation-pending` while `previousSecretExpiresAt` is in the future, so a second rotation can never cut the first one's 24-hour window short (spec D7).
- `src/features/webhooks/services/commands/endpoint-commands.ts` (`"use server"`): `createWebhookEndpoint(input, confirmation?)`, `updateWebhookEndpoint`, `setWebhookEndpointEnabled`, `rotateWebhookSecret`, `deleteWebhookEndpoint`, each `runCommand` of a `defineCommand` from spec D12. Limit 10 under `pg_advisory_xact_lock(hashtext(organizationId))` as in `api-key-commands.ts`.
- `src/features/webhooks/services/queries/endpoint-queries.ts`: `listWebhookEndpoints()`, `getWebhookEndpoint(id)`; return `{ id, url, description, events, enabled, disabledReason, lastSuccessAt, createdAt }`, never ciphertext.
- `src/features/webhooks/i18n/{en,pl}.json`, `src/features/webhooks/contracts/error-codes.ts`.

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

### Mutations to kill

- `organizationId` filter removed from any query or `updateMany` -> behavior 8.
- Permission or `access` removed -> behavior 5.
- `blockedWhenImpersonating` removed -> behavior 7.
- Advisory lock removed -> behavior 4 (parallel case).
- Secret stored in plain text or in the audit row -> behavior 1.
- Rotation window not 24 h, or old secret returned after expiry -> behavior 9.
- A second rotation inside the window allowed (it would overwrite the previous slot) -> behavior 13.
- URL check skipped in `update` -> behavior 2 (repeat for update).

Done when: behaviors pass (8 and 4 as integration tests on two organizations), the migration applies on a fresh `_test` database, the architecture test `server-entrypoints-guard` passes, `npm run verify` is green.

How to verify yourself: `npm run test:integration -- webhooks`; `npm run gato -- generate`; in `npm run dev`, call the create command from a test page or the T8 UI once it lands.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T7. Delivery pipeline, auto-disable, resend and test

**Branch:** `feat/webhooks-t7-delivery` · Depends on: T1, T2, T3, T6 (and the prerequisite) · Status: todo · Who: senior · Estimate: 3.5 days

Why: this is the part that sends: fan-out per event, one signed POST per endpoint, retries on the shared schedule, a log, and the rules that stop a dead endpoint. Spec D5, D8, D9, D11, D12. The queued subscribers below enqueue in the emitter's transaction for events whose emitter passes `tx` (prerequisite, user events T1b); the six events emitted at the better-auth edge keep the gap that spec D2 lists.

Versions: none (integration branch).

Seams:

- `src/features/webhooks/subscribers.ts`: one queued subscriber per name in `webhookEventNames(extensionPoints)`, id `webhooks.fan-out.<event name>`, `queued: { job: "webhooks.fan-out", payload: (event) => ({ eventId: event.id, type: event.name, occurredAt: event.occurredAt, data: event.payload }), jobKey: (event) => "webhooks.fan-out:" + event.id }`.
- `src/features/webhooks/jobs.ts`: `webhooks.fan-out` (organization, payload `{ eventId: idSchema, type: z.string(), occurredAt: z.string(), data: z.record(z.string(), z.unknown()) }`, attempts 5); `webhooks.deliver` (organization, payload `{ deliveryId: idSchema, attempt: z.number().int().min(1) }`, attempts 1, `timeoutMs` 30 000, `concurrency` 10); `webhooks.prune` (system, `{ days: z.number().int().min(1) }`); schedule `webhooks.prune-daily` (`45 3 * * *`, enabled by default, `{ days: 30 }`); `webhooks.recover` (system, `{ stalledForMs: z.number().int().min(60_000) }`); schedule `webhooks.recover-stalled` (`*/5 * * * *`, enabled by default, `{ stalledForMs: 600_000 }`).
- `src/features/webhooks/services/fan-out.ts`: `export async function fanOutWebhookEvent(payload, ctx: OrganizationJobContext): Promise<{ deliveries: number }>` (upsert `WebhookEvent`; select endpoints with `organizationId`, `enabled: true`, `events: { has: type }` and `createdAt: { lte: occurredAt }`, so an endpoint created after the event never receives it; `createMany` deliveries with `skipDuplicates` and `nextAttemptAt: now`; enqueue `webhooks.deliver` attempt 1 with `jobKey` `<deliveryId>:1`).
- `src/features/webhooks/services/message.ts`: `export function webhookBody(event: { id; type; occurredAt; organizationId; data }): string` (keys in order `id`, `type`, `timestamp`, `organizationId`, `data`); `export const WEBHOOK_MAX_BODY_BYTES = 65_536`.
- `src/features/webhooks/services/deliver.ts`: `export async function deliverWebhook(payload, ctx, io?: { fetch?: typeof safeFetch; now?: () => Date; random?: () => number }): Promise<DeliveryOutcome>`; `export type DeliveryOutcome = "succeeded" | "retry-scheduled" | "failed" | "canceled" | "endpoint-disabled" | "stale"`. A job whose `attempt` is not `delivery.attempts + 1`, or whose delivery is no longer `pending`, ends as `stale` without an HTTP call (so a recovered job and a late original never both send). After the HTTP call, one `prisma.$transaction` records the `WebhookAttempt`, updates the delivery (`attempts`, `status`, `nextAttemptAt`, `lastStatusCode`, `lastError`) and the endpoint counters, and enqueues the next attempt with `ctx.enqueue(..., { tx, delayMs, jobKey })`; if that transaction fails, the delivery keeps its old `nextAttemptAt` and the recovery job picks it up.
- `src/features/webhooks/services/recover.ts`: `export async function recoverStalledDeliveries(input: { stalledForMs: number }, ctx: SystemJobContext): Promise<{ requeued: number }>`: for each organization (the system job's per-organization dispatch), deliveries with `status: "pending"` and `nextAttemptAt < now - stalledForMs`; for each, in one transaction, set `nextAttemptAt: now` and enqueue `webhooks.deliver` `{ deliveryId, attempt: attempts + 1 }` with `jobKey` `<deliveryId>:<attempt>:recovered:<old nextAttemptAt in ms>` (unique per stalled state, so two sweeps do not double-enqueue). Logs the count; writes no audit row.
- `src/features/webhooks/services/endpoint-health.ts`: `export function shouldAutoDisable(endpoint: { consecutiveFailures: number; lastSuccessAt: Date | null; firstFailureAt: Date | null; createdAt: Date }, now: Date): boolean` (20 failures and 5 days since the later of `lastSuccessAt` and `createdAt`); `export async function disableEndpoint(endpointId, reason: "failures" | "gone", ctx)` (update, cancel pending deliveries, audit `webhook.endpoint_auto_disabled` with `actorUserId: null`, emit `webhooks.endpoint-disabled`, send the email).
- `src/features/webhooks/emails/endpoint-disabled.tsx`: `defineEmail({ id: "webhooks.endpoint-disabled", props: { description, host, days, error, url } })`; recipients: members of the organization with role `owner` or `admin`.
- `src/features/webhooks/services/commands/delivery-commands.ts` (`"use server"`): `resendWebhookDelivery({ deliveryId }, confirmation?)`, `sendWebhookTest({ id }, confirmation?)`.
- `src/features/webhooks/services/queries/delivery-queries.ts`: `listWebhookDeliveries({ endpointId, cursor? })` (50 per page, newest first), `getWebhookDelivery(id)` with attempts.
- Headers sent: `content-type: application/json`, `user-agent: GatoJS-Webhooks/1`, `webhook-id` (event id; a test message's own id), `webhook-timestamp` (Unix seconds at send), `webhook-signature` (T3).

### Behaviors

1. Event `uploads.deleted` id `0190a000-0000-7000-8000-000000000001`, `occurredAt` `2026-12-19T10:00:00.000Z`, org `org-1`, payload `{ uploadId: "up-1" }`; endpoint A subscribed to `uploads.deleted`, endpoint B subscribed to `api-keys.created`, endpoint C of `org-2` subscribed to `uploads.deleted` -> exactly one delivery, for A; the body is `{"id":"0190a000-0000-7000-8000-000000000001","type":"uploads.deleted","timestamp":"2026-12-19T10:00:00.000Z","organizationId":"org-1","data":{"uploadId":"up-1"}}`.
2. The same fan-out payload run twice -> still one `WebhookEvent` and one delivery for A (idempotent).
3. Fake `safeFetch` answering `204` at `now` `2026-12-19T10:00:05Z` -> outcome `succeeded`; delivery `status: "succeeded"`, `attempts: 1`, `lastStatusCode: 204`; endpoint `consecutiveFailures: 0`, `lastSuccessAt` set; headers include `webhook-id: 0190a000-0000-7000-8000-000000000001`, `webhook-timestamp: "1797674405"`, and a `webhook-signature` that `verifyWebhook` accepts with the endpoint's secret.
4. Fake answering `500` on attempt 1, `random: () => 0.5`, `now` `2026-12-19T10:00:05Z` -> outcome `retry-scheduled`; `ctx.enqueue("webhooks.deliver", { deliveryId, attempt: 2 }, { tx: <the transaction>, delayMs: 5000, jobKey: "<deliveryId>:2" })`; one `WebhookAttempt` `{ number: 1, statusCode: 500, error: "http-status" }`; delivery `nextAttemptAt` `2026-12-19T10:00:10.000Z`; endpoint `consecutiveFailures: 1`.
5. Fake answering `500` on attempt 10 -> outcome `failed`, no enqueue, delivery `status: "failed"`.
6. `302` -> attempt recorded `error: "redirect"`, retried; `SafeFetchError` `blocked-address` -> outcome `failed` at once (no retry), `lastError: "blocked-address"`; `timeout` -> retried.
7. `410` -> outcome `endpoint-disabled`; endpoint `enabled: false`, `disabledReason: "gone"`; other pending deliveries of the endpoint `canceled`; one email to each owner and admin of `org-1` (assert with `captureMail()`: two recipients for an organization with one owner and one admin, none to a member).
8. Endpoint with `consecutiveFailures: 19`, `lastSuccessAt` `2026-12-13T09:00:00Z`, a failure at `2026-12-19T10:00:00Z` -> disabled with `disabledReason: "failures"`, event `webhooks.endpoint-disabled` `{ endpointId, reason: "failures" }`, audit `webhook.endpoint_auto_disabled` with `actorUserId: null`; with `lastSuccessAt` `2026-12-15T10:00:00Z` -> stays enabled (`consecutiveFailures: 20`). `shouldAutoDisable` unit: 20 failures and 5 days exactly -> `true`; 19 failures and 30 days -> `false`; 100 failures and 4 days -> `false`.
9. A fan-out payload in the shape of the previous snapshot (an extra key in `data` that the current schema no longer declares, and a missing optional key) -> parses and delivers the stored `data` unchanged.
10. A delivery whose endpoint was disabled after enqueue -> outcome `canceled`, no HTTP call.
11. A body of 65 537 bytes -> outcome `failed`, `lastError: "payload-too-large"`, no HTTP call.
12. `resendWebhookDelivery({ deliveryId })` by an admin of `org-1` -> new delivery `sequence: 1`, same `eventId`, first attempt sends `webhook-id` equal to the original; audit `webhook.delivery_resent`. With the context of `org-2` -> `webhooks.errors.delivery-not-found`. On a disabled endpoint -> `webhooks.errors.endpoint-disabled`. In service mode without confirmation -> the service-mode error.
13. `sendWebhookTest({ id })` -> a delivery with `eventId: null`, body `type: "webhooks.test"`, `data: { "message": "Test message" }`; audit `webhook.test_sent`.
14. End to end (integration, real Postgres and Redis, a local receiver on `127.0.0.1` reached with a test policy `allowPrivateNetworks` plus a test-only loopback override): `api-keys.create` in `org-1` with an endpoint on `api-keys.created` -> the receiver gets one POST within 10 s whose signature verifies; `org-2`'s endpoint gets nothing.
15. `webhooks.prune` with `days: 30` at `2027-01-20` -> deletes events, deliveries and attempts created before `2026-12-21`, keeps newer ones, across organizations through the system job's per-organization dispatch.
16. No log line, audit row or job payload produced in behaviors 3 to 13 contains the endpoint secret (search the captured logger output and outbox rows for the plaintext).
17. Endpoint D of `org-1`, subscribed to `uploads.deleted`, with `createdAt` `2026-12-19T10:00:01.000Z` (one second after the event's `occurredAt`) -> no delivery for D; endpoint A of behavior 1 (created `2026-12-18`) still gets one.
18. As behavior 4, with `ctx.enqueue` throwing inside the transaction -> the job throws; no `WebhookAttempt` row, delivery `attempts: 0`, `nextAttemptAt` unchanged. `recoverStalledDeliveries({ stalledForMs: 600000 })` 11 minutes later -> `{ requeued: 1 }`, one enqueue of `{ deliveryId, attempt: 1 }` with `jobKey` `<deliveryId>:1:recovered:<old nextAttemptAt in ms>`; a second sweep at once -> `{ requeued: 0 }`. A delivery that is `succeeded`, `failed` or `canceled`, or whose `nextAttemptAt` is 5 minutes old -> not requeued.
19. A `webhooks.deliver` job for attempt 2 when the delivery already has `attempts: 2` -> outcome `stale`, no HTTP call, no row written.

### Mutations to kill

- Endpoint event filter or `organizationId` filter removed in fan-out -> behavior 1.
- `skipDuplicates` or the fan-out `jobKey` removed -> behavior 2.
- Signature over a different body than the one sent -> behavior 3.
- Retry delay not from `retryDelayMs`, or `jobKey` without the attempt -> behavior 4.
- Last attempt retried -> behavior 5.
- `createdAt <= occurredAt` filter removed from fan-out -> behavior 17.
- Next attempt enqueued outside the attempt's transaction, or the recovery query ignoring `status` or `stalledForMs` -> behavior 18.
- Attempt-number check removed (a recovered and an original job both send) -> behavior 19.
- `blocked-address` retried, or `3xx` treated as success -> behavior 6.
- `410` not disabling -> behavior 7.
- Either auto-disable condition dropped -> behavior 8.
- Re-parsing `data` with the current event schema -> behavior 9.
- Disabled endpoint still called -> behavior 10.
- Resend with a new `webhook-id` -> behavior 12.

Done when: behaviors pass, the worker graph test passes (`subscribers.ts`, `jobs.ts` and everything they import are Next-free), `npm run test:integration -- webhooks` passes, `npm run verify` is green.

How to verify yourself: run `npm run dev:local`, start a receiver (`npx http-echo-server 9999` or any local echo), set `security.outbound.allowPrivateNetworks: true` and `TARGET_ENV=local` in your local config, add an endpoint `http://<your LAN IP>:9999/`, create an API key, watch the POST arrive and the delivery turn green in the log.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T8. Webhooks pages

**Branch:** `feat/webhooks-t8-ui` · Depends on: T6, T7 · Status: todo · Who: junior with senior review · Estimate: 2 days

Why: admins manage endpoints and read the delivery log without database access. Spec D13.

Versions: none (integration branch).

Seams:

- `src/app/[locale]/(app)/webhooks/page.tsx` and `src/app/[locale]/(app)/webhooks/[id]/page.tsx`: `await requireModuleAccess("webhooks")`, then the queries; no business logic.
- `src/features/webhooks/components/`: `webhook-endpoints-table.tsx`, `create-endpoint-dialog.tsx` (events grouped by module, each with its catalog description), `secret-dialog.tsx` (copy button, `webhooks.secret-once`), `endpoint-detail.tsx`, `deliveries-table.tsx`, `delivery-drawer.tsx`; every write through `useServiceModeAction().run`; times with `formatDateTime` in the organization's timezone.
- Component tests in `src/features/webhooks/components/__tests__/`.

### Behaviors

1. With no endpoints, the page shows `No endpoints yet.` and the button `Add endpoint`.
2. Submitting the dialog with `https://hooks.example.com/in`, `ERP`, `uploads.deleted` -> `run(createWebhookEndpoint, { url: "https://hooks.example.com/in", description: "ERP", events: ["uploads.deleted"] })`; on success the secret dialog shows the returned secret and `Copy the secret now. It will not be shown again.`; closing it removes the secret from the DOM.
3. A `{ success: false, code: "webhooks.errors.invalid-url" }` result -> the field shows `Enter an https:// address of a public server.`
4. `run` returning `null` (service-mode dialog canceled) -> no dialog closes, no toast.
5. An endpoint with `disabledReason: "failures"` -> badge `Disabled after repeated failures` and an `Enable` button.
6. The delivery log row of a failed delivery shows `Failed`, the attempts count and the last status code; `Resend` calls `run(resendWebhookDelivery, { deliveryId })`.
7. A `member` opening `/webhooks` -> the module access redirect (as other module pages).
8. Screenshots (light, dark, desktop, mobile, `/en`) of the list, the create dialog, the secret dialog and the endpoint page are attached to the PR with the `gato-ui-screenshots` skill.

### Mutations to kill

- Write called without `useServiceModeAction` -> behavior 4.
- Secret kept in state after closing -> behavior 2.
- Error code not translated -> behavior 3.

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
- `docs/adrs/README.md` index line.
- `AGENTS.md` Task Router: one row "Outbound webhooks (`webhooks` module)" pointing to `src/features/webhooks/`, `src/shared/lib/outbound/`, `src/shared/lib/signing/` and the docs page; one line in "Data and organizations" is not needed (the existing rules cover it). Do not run Prettier on `AGENTS.md`; the instruction budget test (`npm run gato -- doctor --agents`) must stay green.
- `.agents/skills/gato-extend/SKILL.md`: "Publish an event as a webhook" (add `"webhook": true`, run the schema snapshot write, the additive rule).
- `.agents/skills/gato-security-review/SKILL.md` section 9: name `safeFetch` and `checkOutboundUrl` as the required path for any user-supplied destination.

### Behaviors

1. `npm run gato -- doctor --agents` -> passes (AGENTS.md size within budget).
2. The ADR index test (if present) lists ADR-106; every link in the new and amended ADRs resolves (`npm run verify` link checks).
3. `.agents/skills/gato-extend/SKILL.md` contains the strings `"webhook": true` and `WEBHOOK_SCHEMAS_WRITE=1`.

### Mutations to kill

- None (documentation); the reviewer checks that every rule in ADR-106 matches a test named in T2 to T7.

Done when: the documents are merged into `feat/webhooks`, `npm run verify` is green.

How to verify yourself: read ADR-106 next to spec D3 to D12; run `npm run gato -- doctor --agents`.

Gates: `npm run verify`; the `gato-code-review` skill.

## T10. Versions, `gatoFormat`, release note, reviews, PR to `main`

**Branch:** `chore/webhooks-t10-release` · Depends on: T1 to T9 · Status: todo · Who: junior with senior review · Estimate: 0.5 day

Why: an integration branch bumps versions once (ADR-87). Spec D16.

Versions: see "Versions" below.

Seams:

- `gato/modules/core.json`, `gato/modules/webhooks.json` (`requiresCore`), `gato/modules/api-keys.json`, `gato/modules/uploads.json`, `packages/gato-cli/package.json`, `gato/gato.json` (`gatoFormat`), release note under `gato/release/`.
- Release note lines: new optional module `webhooks` (`gato add webhooks`, needs `jobs` and `encryption`); every event now has `id` and `occurredAt`; `security.outbound` in `src/gato.config.ts`; the `Webhook` column in `EXTENSION_POINTS.md`; the 11 webhook events and the additive payload rule; the six events emitted at the better-auth edge are not durable from the write (one sentence, link to ADR-106); ADR-66 amendment in one sentence.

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

- gatojs-docs new page `modules/webhooks.mdx`: install, endpoint management, the message format with an example body and headers, verifying in Node, Python and PHP with Standard Webhooks libraries, the retry schedule, auto-disable, resend, the list of webhook events with payload tables, the additive rule and how receivers should ignore unknown fields and enum values, `security.outbound`, running the worker in a subnet without internal access.
- gatojs-docs `concepts/extension-points.mdx` (the `webhook` flag), `concepts/events.mdx` or the events section (event `id`, `occurredAt`, `emit` with `tx`), `configuration/project-config.mdx` (`security.outbound`), `modules/overview.mdx`, release notes.
- gatojs-website: modules list entry "Webhooks".

Done when: both PRs are merged; links from `AGENTS.md` resolve.

## Versions (the one bump, in T10)

| Package or module                                                    | From      | To                    | Why                                                                                                                         |
| -------------------------------------------------------------------- | --------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| core                                                                 | 0.75.0    | 0.76.0 (or next free) | event `id`/`occurredAt`, `src/shared/lib/outbound/`, `src/shared/lib/signing/`, `security.outbound`, `webhook` catalog type |
| `webhooks`                                                           | new       | 0.1.0                 | the module, `experimental`, `requires: ["jobs", "encryption"]`, `requiresCore` = the core version above                     |
| `api-keys`                                                           | 0.9.0     | 0.9.1                 | `webhook: true` on three events (their commands pass `tx` since the user events release)                                    |
| `uploads`                                                            | 0.11.0    | 0.11.1                | `webhook: true` on `uploads.deleted` (`uploads.delete` passes `tx` since the user events release)                           |
| `packages/gato-cli`                                                  | 0.36.0    | 0.37.0 (or next)      | `webhook` and `webhookDeprecated` in the catalog generator and the Markdown column                                          |
| `gatoFormat`                                                         | 21        | 22 (or next)          | the generated catalog's shape changes                                                                                       |
| `jobs`, `encryption`, `audit-logs`, `@gatojs/env`, `create-gato-app` | unchanged | unchanged             | no change expected; `create-gato-app` gets no wizard choice in this release                                                 |

ADRs: ADR-106 (new), ADR-66 amendment, ADR-61 amendment (event identity and webhook events), all in T9. The ADR-61 and ADR-74 amendments for the transactional emit belong to the user events plan (T1b).

## Open questions

All answered by the owner on 2026-12-19. Spec open questions 1 to 7: see the spec (all as recommended, except question 2: the transactional emit moved to the user events plan as T1b). Plan-specific:

1. [answered 2026-12-19: as recommended, and the scope moves with the task] Should the transactional emit convert only the commands that emit webhook events (six commands), or every command that emits an event? Answer: only those six (`api-keys.create`, `api-keys.revoke`, `api-keys.delete`, `uploads.delete`, `organizations.update-timezone`, `users.invite`); the scope moved with the task to user events T1b, where the new user-event emitters of its T3 pass `tx` too. The rest convert when they gain a queued subscriber.
2. [answered 2026-12-19: yes] Should the webhooks module ship as `experimental` in 0.1.0 (the catalog label), so its own commands and the `webhooks.endpoint-disabled` event may still change? Answer: yes; the public promise is the message format and the 11 payloads, which are covered by the snapshot and the release baseline from the first release.
