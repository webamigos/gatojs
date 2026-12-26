# ADR-106: Outbound webhooks deliver opted-in organization events, signed in the Standard Webhooks format, from the worker through an outbound guard

**Status:** Accepted
**Date:** 2026-12-22
**Decided by:** the owner (spec D1 to D17 on 2026-12-19, later decisions on 2026-12-22), written up by an agent

## Context

An organization wants another system to learn that something happened in the app: a member joined, an API key was revoked, a file was deleted. Without webhooks that system polls the organization API.

Three things make this more than an HTTP call. The payload becomes a contract with systems the project does not control. The address comes from a user, so the server could be made to call an internal service (server-side request forgery, SSRF), and [ADR-66](66-the-app-calls-only-configured-endpoints-and-the-build-fetches-only-packages.md) said that the app calls only configured endpoints. And a lost message looks to the receiver as if nothing happened.

## Decision

The optional module `webhooks` (`src/features/webhooks/`, needs `jobs` and `encryption`) lets an organization register up to 10 endpoints. Each has an address, a description of at most 200 characters, a list of at most 50 events and a signing secret. The worker sends one signed `POST` per event and endpoint. Three parts live in core, because other modules need them too: `src/shared/lib/outbound/`, `src/shared/lib/signing/` and `lockForOrganization` in `src/shared/lib/tenant-scope/organization-lock.ts`.

### Events

- **Opt-in.** An event can be sent only when its entry in `extension-points.json` has `"webhook": true`. It must be `stable` and organization-scoped. `stable` alone promises a key to code in the same repository; the flag promises a payload to strangers. GatoJS publishes 11 events, listed in the Webhook column of `EXTENSION_POINTS.md`. The events of the `webhooks` module itself are not among them, so webhooks cannot loop.
- **No wildcard.** An endpoint names each event. It never receives an event that was added later unless someone selects it.
- **Organization events only.** A user-scoped event belongs to a person who can be in several organizations, so no organization's endpoint gets it. There are no app-wide endpoints.
- **Additive payloads.** `webhook-schemas.gato.json` and `webhook-schemas.project.json` hold the JSON Schema of every webhook payload, and a test fails on a breaking change. The rule is in [ADR-61](61-domain-events-run-subscribers-after-success.md#amendment-event-identity-and-webhook-events).

### Message and signature

- **Body:** `{ "id", "type", "timestamp", "organizationId", "data" }`. `id` is the event's id, `timestamp` is the time of the event and `data` is its payload. The body does not say who caused the event or whether it happened in service mode.
- **Headers:** `webhook-id` (the same id), `webhook-timestamp` (Unix seconds of this attempt) and `webhook-signature` (`v1,` and an HMAC-SHA256 in base64), as in [Standard Webhooks](https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md). `content-type` is `application/json` and `user-agent` is `GatoJS-Webhooks/1`.
- **Same id every time.** Retries and resends of an event carry the same `webhook-id`. A test message has an id of its own.
- **Secret:** `whsec_` and 32 random bytes in base64, made by the server, stored with `encryptForOrganization` and shown once: after the endpoint is created and after each rotation. No query returns it.
- **Rotation:** the old secret works for 24 hours. During that time every message carries two signatures, the new one first. A second rotation in that time is refused. To replace a leaked secret at once, delete the endpoint and add it again.

### Pipeline

1. A queued subscriber per webhook event enqueues `webhooks.fan-out`, with the event id in the job key. When the emitter passes `tx`, the job commits or rolls back with the write.
2. `webhooks.fan-out` stores the event and creates one delivery for each enabled endpoint that lists the event and existed when it happened. It can run twice without a second delivery. It has 5 attempts, and a failed job stays for 14 days, so a global admin can run it again from `/admin/jobs`.
3. `webhooks.deliver` makes one attempt. It claims the delivery in a short transaction, sends the request outside any transaction, then saves the result, the attempt and the next job in a second transaction.
4. `webhooks.recover-stalled` runs every 5 minutes and enqueues again a pending delivery that is more than 10 minutes late and that no job holds.
5. `webhooks.prune-daily` deletes events and finished deliveries with their attempts after 30 days, and old secrets that have expired.

**Delivery is at least once.** A claim holds the delivery for 60 seconds with its own token. While it is live, no other job sends the same attempt, and a job that lost its claim cannot overwrite a newer result. A crash after the request still sends the attempt again. A receiver must deduplicate by `webhook-id`, also when two copies arrive together. There is no ordering.

**Size.** `data` over 48 KB (49,152 bytes) is not sent. The write that caused the event stands, and the delivery ends as `payload-too-large`, which does not count against the endpoint.

**Fair share.** An organization has at most 5 sends in flight, a quarter of the 20 slots of one worker. A sixth waits 5 seconds for every 5 deliveries waiting in the organization, at most 5 minutes, with ±10 % jitter. Waiting uses up no attempt, and at most 300 waiting deliveries are counted. The job looks for a free send first without a lock, so a long backlog does not queue for the lock in the shared slots. It looks again under `lockForOrganization`, the only raw SQL that the tenant guard lets an organization job run, so the limit holds. Before that, the outbox relay shares each batch between job names ([ADR-74](74-jobs-are-enqueued-through-a-transactional-outbox-relayed-by-the-worker.md)), so waiting deliveries do not hold up mail. The job declares `dbConnections: 2`, because its slots mostly wait for a receiver and hold no database connection then.

**Manual sends.** Tests and resends together are limited to 10 per organization in 60 seconds. A resend is a new delivery of the same event. Neither works on a disabled endpoint.

### Success, retries and auto-disable

- **Success** is any `2xx` whose response body has at most 64 KB. Everything else is a failure: another status, a redirect (never followed), a timeout, a connection or certificate error, a larger response.
- **Retries:** 10 attempts over about three days, after 5 s, 5 min, 30 min, 2 h, 5 h, 10 h, 14 h, 20 h and 24 h, with ±10 % jitter. A longer `Retry-After` replaces the delay, up to 24 hours.
- **A refused address is retried like a failed DNS lookup.** The guard's `blocked-address` and `dns` follow the same schedule, and the organization sees both as `unreachable-address`, without a duration. Otherwise the log would tell an organization which internal names exist. The database keeps the exact code for operators.
- **An unreadable secret** (`secret-unreadable`) is retried too, but it is not the receiver's fault, so it does not count against the endpoint.
- **Auto-disable** needs both: 20 failed attempts in a row, and 5 days since the first failure of that series. A success ends the series.
- **`410 Gone`** disables the endpoint at once.
- **Disabling** cancels the endpoint's waiting deliveries, emits `webhooks.endpoint-disabled` and mails the members whose role opens the webhooks page (see [Access and privacy](#access-and-privacy)), in one transaction. There is at most one notice per endpoint in 24 hours. Someone has to enable the endpoint again, which resets the counters.
- **When an admin disables an endpoint,** its waiting deliveries stay pending and are canceled when their next attempt is due. An endpoint enabled before that still gets them.
- **Deleting** disables the endpoint first, so it gets no new deliveries, then removes its log in batches of 5,000 deliveries until none is left, then removes the endpoint and emits `webhooks.endpoint-deleted` in one transaction. When a step fails, the endpoint stays disabled and a second delete finishes the work. Each batch is a transaction of its own that takes the endpoint's lock, so it cannot deadlock with a second delete or with a result that is being saved. The stored events stay until they are 30 days old; the daily prune removes them then.
- **When the address changes during a send,** the answer of the old address is logged, but it changes no counter and disables nothing. A `410` is then retried at the new address.

### Outbound guard

`checkOutboundUrl` checks an address when it is saved, without any network access. `safeFetch` checks it again on every send, in the worker.

- **Address:** `https:` (`http:` only when `TARGET_ENV` is `local` or `test`), at most 2,048 characters, no user info, no fragment, a public IP address or a name with a dot that is not local (`.localhost`, `.local`, `.internal`, `.home.arpa`). The port is 443 or 1024 and above, without 8080; `http:` may also use 80 and 8080.
- **DNS:** every send resolves the name again and is refused when any answer is a blocked address. The connection goes only to the addresses that were checked (Node tries at most four of them in turn), so a DNS answer that changes in between has no effect. The names are resolved over DNS directly; with `allowPrivateNetworks` the resolver of the operating system is used, so `/etc/hosts` and local search rules count too.
- **Blocked:** everything that is not public, plus the metadata and platform addresses of cloud providers. The list is in `src/shared/lib/outbound/blocked-address.ts`.
- **Limits:** 5 seconds to connect, 15 seconds in total, 64 KB of response. The log keeps the first 1,024 characters of the response and removes a signature that the receiver sent back. The certificate is always checked, also with `NODE_TLS_REJECT_UNAUTHORIZED=0`.
- **Operator policy:** `security.outbound` in `src/gato.config.ts`. `allowedHosts` limits the hosts (`example.com`, or `*.example.com` for its subdomains). An empty list refuses new addresses and every send. `allowPrivateNetworks: true` opens private ranges for an intranet, but never loopback, link-local or metadata addresses, and the worker logs a warning at startup.

### Access and privacy

- Reading and writing need the permission `webhooks.manage` (owners and admins by default), because an address often carries a token. They also need `owner` or `admin` as the role or as the base of a custom role, because the module's `roles` name only these two. A custom role based on `member` gets a 404 also when it grants the permission.
- The endpoint list, audit rows, events and the notice show only the host. The full address is on the endpoint's own page.
- While impersonating, nobody can create an endpoint, rotate a secret or change an address: each would let the impersonator read the organization's events later.

## Known limits

- **Six events can be lost in a crash.** better-auth commits the write before GatoJS can emit `organizations.member-added`, `organizations.member-removed`, `organizations.member-role-changed`, `users.invited`, `users.invitation-accepted` and `users.invitation-canceled`. A crash, or a failed insert, between that commit and the job row loses the webhook. This holds for changes made through better-auth's endpoints. `users.set-organization-role`, `users.remove` and `npm run admin:remove` enqueue in the transaction of the change, so their member events are not lost. A receiver that needs an exact member list must not rely on these events alone.
- **A membership with an overlong stored role is removed without an event.** Removing an account sends `organizations.member-removed` for each membership in the transaction that deletes the account. A stored role over 64 characters does not fit the event. It does not stop the removal, but that membership gets no webhook and no `member.removed` audit row, only an error in the log with the ids.
- **A member can be announced as removed twice.** When someone removes the member, or the member leaves, through better-auth while the removal of the account already holds the member row, better-auth waits, finds no row and still emits. The organization then gets two `organizations.member-removed` webhooks with different ids and two `member.removed` audit rows. A receiver should treat a removal of an unknown `memberId` as done.
- **The audit row of an auto-disable is written after the commit.** A crash in between loses the row, not the change, the event for queued subscribers or the notice.
- **The last edit wins.** When two admins edit the event list of one endpoint at the same time, the second save replaces the first list. The audit row of each save holds the list it read and the list it wrote.
- **Four organizations can fill one worker.** A worker has 20 slots for deliveries and an organization has 5 sends, so four organizations whose receivers hang take all slots for up to 15 seconds at a time. The deliveries of others wait. Add worker replicas when that happens.
- **A large backlog writes many job rows.** A waiting delivery is looked at every five minutes, and each look writes a row to `job_outbox`. A backlog of 30,000 deliveries writes about 100 rows per second until it is sent, and the rows stay for 7 days.
- **A burst of one organization can hold the worker's connections for a moment.** While fewer than 5 of its sends are running, each of its claims waits for the send lock with a database connection open, up to 20 at a time. That is the whole default pool, so another job can fail to start a transaction. Set `JOBS_DB_POOL_MAX` above 20.
- **A delete can hold up sends for a moment.** A send to the endpoint can wait for the batch that removes its delivery, while it holds the organization's send lock. It waits for one batch, not for the whole log. The daily prune does not take the endpoint's lock, so a delete at the same time can, rarely, deadlock with it. Then one of the two fails: the prune job is retried, and a failed delete can be repeated.
- **Internal services on public addresses are reachable.** The guard allows every public address, also one that your cloud network gives to an internal machine, and the public address of the app itself. Do not protect such a service only by its network.
- **Event data is also kept outside the log.** It stays in `job_outbox` for 7 days after the job was handed to the queue, and in a failed fan-out job for 14 days, also when the organization has no endpoint for the event. Removing a user does not remove these copies.
- **An endpoint outlives the person who added it.** It belongs to the organization and keeps sending after that person has left. The pages do not show who added it; only the audit log does.
- **An empty or narrowed `allowedHosts` counts as failures.** Sends to a host that is no longer allowed fail as `unreachable-address`, so such an endpoint is disabled in the end.

## Rejected alternatives

- Offering every `stable` event: it would publish payloads with an email address or a free-text reason without anyone deciding so.
- A version number per event with parallel schemas: additive changes solve the same problem with one schema.
- Actor fields in the body: they show support work to the organization's integrations. A field can be added later, but not removed.
- Showing the secret again on request, or letting an admin choose it: the first lets every later session read it, the second invites weak secrets. Storing a hash, as `api-keys` does, cannot sign.
- One job per event that loops over the endpoints: one dead receiver would delay the others. BullMQ's own backoff cannot express the schedule or `Retry-After`.
- Sending in the request: the user would wait for a stranger's server.
- Ending a delivery at once on `blocked-address`: the different outcome would reveal internal names.
- Counting the 5 days from the last success: one bad minute could disable an endpoint that rarely gets events.
- Only global admins may add an address, or only addresses from a fixed list: in an app with many organizations the organization's admin is the customer. An operator who wants this sets `allowedHosts`.
- Keeping the guard and the signing inside the module: other modules that call user-supplied addresses would copy them.

## Consequences

- To publish an event, follow "Publish an event as a webhook" in the `gato-extend` skill. From then on its payload only grows.
- Code that calls an address supplied by a user uses `safeFetch` in a job, never `fetch`. `safeFetch` sends only `POST` today.
- An emitter whose event must not be lost passes `tx` to `emit`.
- The app does not start when `src/gato.config.ts` disables `jobs` or `encryption` but not `webhooks`.
- `JOBS_MAX_ENVELOPE_BYTES` below 65,536 stops the start while the module is enabled.
- Operators who want a second barrier run the worker in a subnet without access to internal services.

## Enforcement

- Tests of the module: `src/features/webhooks/`, in the `__tests__` directories (unit tests, and integration tests on Postgres and Redis with two organizations). The scenarios of the delivery pipeline run on both.
- Tests of the core parts: `src/shared/lib/outbound/__tests__/`, `src/shared/lib/signing/__tests__/` and `src/shared/lib/tenant-scope/__tests__/organization-lock*.test.ts`.
- The event list and the payloads: `src/shared/lib/events/__tests__/webhook-events-registry.test.ts`, `src/shared/lib/events/__tests__/webhook-events-registry.project.test.ts`, `src/shared/lib/events/__tests__/webhook-schemas-contract.project.test.ts` and `scripts/gato/__tests__/webhook-schemas-release-baseline.test.ts`.
- `src/features/webhooks/services/` and `src/features/webhooks/contracts/webhook.schemas.ts` are on the critical list of `mutation-gate.json`.
- Convention only: that new code uses `safeFetch` for a user-supplied address. The `gato-security-review` skill asks for it.

## Sources

- Spec [2026-12-19-webhooks-module.md](../specs/2026-12-19-webhooks-module.md), D1 to D17. Where the spec and this ADR differ, this ADR is right.
- Plan [2026-12-19-webhooks-module.md](../plans/2026-12-19-webhooks-module.md), tasks T0 to T9c.
- Amendments: [ADR-61](61-domain-events-run-subscribers-after-success.md#amendment-event-identity-and-webhook-events), [ADR-62](62-gato-commands-run-through-define-command-with-before-hooks-only.md#amendment-data-changing-commands-emit-an-event), [ADR-66](66-the-app-calls-only-configured-endpoints-and-the-build-fetches-only-packages.md#amendment-webhooks).
