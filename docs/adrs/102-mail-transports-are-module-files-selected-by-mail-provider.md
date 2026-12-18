# ADR-102: Mail transports are module files selected by MAIL_PROVIDER; vendor adapters ship as modules

**Status:** Accepted
**Date:** 2026-12-17
**Decided by:** an agent with the owner (mail transports spec D1 to D15, `docs/specs/2026-12-17-mail-transports.md`)

## Context

Mail went out through a hard-coded `switch` in core: SMTP (nodemailer) and Resend were built in, and Amazon SES worked only over its SMTP endpoint. A project that wanted Postmark, SES through its API or an internal relay had to eject a Gato file. Every vendor SDK also sat in core, so every project installed `resend` whether it used it or not. [ADR-18](18-mail-is-sent-through-smtp-then-resend-then-a-log-line.md) and [ADR-64](64-production-mail-needs-a-configured-provider-or-explicit-console.md) fixed the provider choice and the production rule; [ADR-93](93-modules-send-mail-through-one-core-api-that-runs-in-the-worker.md) made `sendEmail` the one entry point and put it in the worker. Nothing yet said where a new provider lives.

## Decision

A mail transport is a module file, `src/features/<x>/mail-transport.ts`, that exports `mailTransport = defineMailTransport({ id, send, detectFrom? })`. `gato generate` lists it in `moduleMailTransports` of `src/server-registry.generated.ts`, as it does for `log-sink.ts` (the file kind that [ADR-96](96-logs-go-to-stdout-are-redacted-once-and-modules-add-sinks.md) introduced), so `gatoFormat` moves by one.

- **Selection.** `MAIL_PROVIDER` is a built-in id (`smtp`, `console`) or the `id` of an enabled transport (`^[a-z][a-z0-9-]{1,31}$`; `smtp` and `console` are reserved). An unknown id fails at startup and suggests the nearest known one. Detection with `MAIL_PROVIDER` unset keeps ADR-18's order: SMTP, then a transport that declares `detectFrom` (the variable that selects it, for example `RESEND_API_KEY`), then `console`. The production rule of ADR-64 is unchanged.
- **Contract.** Core keeps the whole pipeline: validation, rendering, the queue decision (`sensitive` mail is never queued), attachment resolution, the test tap, `console`, redaction and the dev console entry. A transport only maps a provider-neutral `MailTransportMessage` and a `MailTransportContext` (`templateId`, `sensitive`, `delivery`, `idempotencyKey`, `attempt`, `signal`) to a vendor call and returns `{ id }`.
- **Errors.** `send` throws `new MailTransportError(message, { permanent: true })` for a failure a retry cannot fix. On the queued path a permanent failure stops the job at once; any other error is transient and retried. Unknown errors count as transient.
- **Variables.** A transport validates its own variables in the module's `env.ts` with `requiredForProvider("MAIL_PROVIDER", "<id>", [...])`; secret names end in `_API_KEY`, `_TOKEN` or `_SECRET` so the logger masks them.
- **Worker.** The file is worker-safe: no Next.js, no React. The vendor SDK is loaded with a dynamic `import()` inside `send`.
- **Vendor adapters are modules.** Core is vendor-neutral: it ships SMTP and `console` only. Resend moves out of core into the optional module `mail-resend` (transport id `resend`), and Amazon SES through its API ships as the module `mail-ses` (id `ses`). A project's own transport is a project module (`projectModules`) with the same files.

## Rejected alternatives

- A project file `src/gato.mail.ts`: a shorter path, but no home for env validation and a second way to do one thing.
- A `mail.transport` entry in `gato.config.ts`: the config is data and the worker imports it, so a function there would break the worker.
- The id equal to the module key (`MAIL_PROVIDER=mail-ses`): leaks folder naming into deployment settings.
- Keeping Resend in core as an internal transport: the SDK stays in every project, and core stays tied to a vendor.
- Passing the `sendEmail` input to the transport: a vendor adapter could then skip the `sensitive` rule, the test tap or redaction.

## Consequences

- Adding Postmark is one module with `mail-transport.ts` and `env.ts`; no core file changes and no eject.
- A project that used Resend runs `npm run gato -- add mail-resend` after the update. Without it startup fails with a message naming the module; mail never falls back to `console` silently. `gato update` prints the same hint.
- A permanent failure (SMTP 5xx, a vendor 4xx other than 408 and 429) is no longer retried on the queued path; it shows in `/admin/jobs` after one attempt.
- `@gatojs/env` lists only `smtp` and `console` in `MAIL_PROVIDERS`, and `MailConfig` has a `transport` variant.
- ADR-18 and ADR-64 stay valid; this ADR adds the place where further providers live.

## Enforcement

- `src/shared/lib/mail/__tests__/transport.test.ts` for `defineMailTransport` (id pattern, reserved ids) and `MailTransportError`.
- `src/__tests__/architecture/worker-graph-stays-next-free.test.ts` and `src/__tests__/architecture/mail-public-surface.test.ts` for the worker-safe file and the public surface.
- `src/__tests__/architecture/extension-points-mail.test.ts` for the `mail.transport` extension point.
- The tests of `src/features/mail-resend/` and `src/features/mail-ses/` for field mapping and error classification.
