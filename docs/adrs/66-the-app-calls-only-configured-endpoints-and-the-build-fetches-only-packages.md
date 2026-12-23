# ADR-66: At runtime the app calls only configured endpoints, and the build fetches only packages and base images

**Status:** Accepted (amended 2026-12-22: webhooks; 2026-12-23: external services)
**Date:** 2026-11-27
**Decided by:** Patryk (self-hosting spec, section 7 and decisions 8.4 and 9.2), written up by an agent

## Context

A company that self-hosts a GatoJS project often has to show that nothing leaves its network: no telemetry, no font
or asset downloads, no analytics, no "check for updates". The app depends on Next.js, Prisma, better-auth, sharp,
nodemailer and the AWS SDK, each with its own idea of what to send home, and those calls do not live in GatoJS code,
so a review or a code guard cannot see them. Ragen found seven such services on its appliance only by running it on a
network with no route out (Ragen lesson `an-offline-claim-needs-a-sealed-run-not-a-review`).

## Decision

- **Runtime:** the running app (and its one-shot `migrate` and `tools` containers) connects only to endpoints the
  operator configured: the database, mail (`SMTP_*` or Resend), storage (`S3_ENDPOINT`) and OpenTelemetry
  (`OTEL_EXPORTER_OTLP_ENDPOINT`). Nothing else: no lookups of third-party hosts, no telemetry, no update checks.
- **Build:** `docker build` fetches npm packages and base images and nothing else. Fonts are served from the
  repository (`next/font/local`), and Next.js and Prisma telemetry are off in the image
  (`NEXT_TELEMETRY_DISABLED=1`, `CHECKPOINT_DISABLE=1`).
- **Proof at runtime is a sealed run, not a review.** `kit/egress-check` runs `docker-compose.selfhost.yml` on one
  `internal: true` network, with the app image built from the checkout, and captures every packet on the network's
  bridge with tcpdump. Every service resolves through a resolver address inside the network that answers nothing, so
  each lookup of a name that is not a container is a packet the capture sees, on Docker 24 and on Docker 26 and later
  alike (from Docker 26 an internal network neither forwards lookups to an outside resolver nor gives containers a
  default route). A packet to an address outside the network, or a lookup sent to that resolver, fails the check with
  the container and the name or address it asked for.
- **The check proves it can see before it reports a clean result.** A canary container looks up
  `egress-canary.invalid` and, where it has a default route, connects to `192.0.2.1:80`; a capture that missed
  either stops the run with "capture saw no canary attempt; refusing to report a clean result".
- **When it runs** (decision 9.2): `.github/workflows/egress-check.yml` on pull requests that touch `Dockerfile`,
  `docker-compose.selfhost.yml`, `.env.selfhost.example`, the mailer, `src/features/uploads/**`, `packages/env/**`,
  `package-lock.json` or the check itself, and by hand (`workflow_dispatch`); two legs, local storage and the MinIO
  profile. It is a GatoJS-repository tool (`kitOnly`); projects get the runbook section, not the workflow.
- **Scope** (decision 8.4): runtime only. The build may fetch packages and base images; a fully offline install bundle
  is a later step.

## Rejected alternatives

- An allowlist of domains: it goes out of date while it stays green, and it reads what the code intends, not what the
  network sees.
- Sampling sockets on the host (`lsof`, `ss`): misses lookups that fail before a socket opens and the first seconds
  after start, and on Docker Desktop the containers are not host processes.
- Relying on `internal: true` alone: it stops the traffic but reports nothing, so a dependency that phones home stays
  invisible until an install without internet breaks on it.
- Running the check on every pull request: it builds the image and starts the whole stack (several minutes); the
  paths in decision 9.2 cover what can add a call.

## Consequences

- A new dependency or service that calls home fails the check on its pull request; the fix is its switch (an
  environment variable or setting) in the `Dockerfile` or the Compose file, named after the host it stopped.
- The check sees only what the scenario exercises: sign-in, an invitation sent through a relay inside the network, an
  upload and a download, plus whatever the containers do on start. A new feature with its own outbound path needs a
  step in `kit/egress-check/src/scenario.ts`.
- A connection to the bridge's own address (the Docker host) is not reported; on Docker 26 and later nothing can reach
  it from an internal network anyway.

## Amendment: jobs

The `jobs` worker (`docker/worker.Dockerfile`) follows the same rule. It calls only the Redis configured in `REDIS_URL`
and the database configured in `DATABASE_URL`; it fetches no URL on start and makes no telemetry or update check. The
worker dashboard has no outbound calls: its assets are served from the image and it opens no connection beyond Redis
and the database. A job handler that needs another endpoint reaches it only through a configured, documented variable,
as any other feature does. The egress check gets a `jobs` leg in a follow-up change (Task 18b) that runs the worker
and a job inside the sealed network and fails on any other destination.

## Amendment: webhooks

2026-12-22, [ADR-106](106-outbound-webhooks-deliver-opted-in-organization-events-signed-in-the-standard-webhooks-format-from-the-worker-through-an-outbound-guard.md).

- **The rule now has one exception.** With the `webhooks` module installed and enabled, the app also calls the addresses that an organization's owners and admins registered (anyone with the permission `webhooks.manage`). Without the module nothing changes, and the claim of the sealed run stands.
- **Only the worker calls them, and only through the outbound guard** (`safeFetch` in `src/shared/lib/outbound/`). The web app checks the text of an address when it is saved and does not look its name up. The guard refuses private, loopback, link-local and metadata addresses, checks DNS on every send and follows no redirects.
- **The operator decides how far it reaches** with `security.outbound` in `src/gato.config.ts`. `allowedHosts` limits the hosts, and an empty list allows none. `allowPrivateNetworks: true` opens private ranges for an intranet, never loopback, link-local or metadata addresses.
- **Not proved by a sealed run yet.** The egress check has no step that sends a webhook. That is a follow-up.

## Amendment: external services

2026-12-23, [ADR-111](111-modules-call-their-own-backend-through-one-signed-client-with-a-required-caller.md).

- The list of endpoints that the running app may call gets one more entry: "and services declared by an installed module, only at the URL in that module's documented env variable".
- **This is not an exception to the rule.** The operator sets the URL, never a user. The address may be private, but link-local and metadata addresses are refused, and redirects are not followed.
- The default install declares no service, so the claim of the sealed run stands. The egress check has no step that calls a declared service.

## Enforcement

- `src/__tests__/architecture/fonts-are-not-fetched-at-build.test.ts` (no `next/font/google`).
- `src/__tests__/architecture/third-party-telemetry-stays-off.test.ts` (telemetry switches in the `Dockerfile`, no
  analytics SDKs).
- `.github/workflows/egress-check.yml` with `kit/egress-check` (`sealCompose`, `findEscapes`, `verdict` unit-tested;
  the sealed run on both storage providers).

## Sources

- Spec `docs/specs/2026-11-22-self-hosting-design.md` sections 4.1, 4.3, 7, 8.4 and 9.2.
- Plans `docs/plans/2026-11-23-self-hosting.md` (Task 7) and
  `docs/plans/2026-11-27-egress-check.md` (Docker 24 and 28 probes).
- Ragen `scripts/appliance-egress-check.mts`, `infra/appliance/egress-check/Dockerfile`.
- moby CVE-2024-29018 fix (Docker 26.0) and moby/moby#47832 (Docker 26.1.3, lookups forwarded into internal networks).
