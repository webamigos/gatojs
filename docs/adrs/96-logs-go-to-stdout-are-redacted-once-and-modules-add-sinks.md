# ADR-96: Logs go to stdout, are redacted once, and modules add sinks

**Status:** Accepted
**Date:** 2026-12-14
**Decided by:** an agent with the owner (spec D1 to D11)

## Context

[ADR-15](15-logging-goes-through-opentelemetry-instead-of-pino.md) put the logger on OpenTelemetry and wrote to the console only outside production without an endpoint. A project created from GatoJS could then change four things only by ejecting a core file: production without `OTEL_EXPORTER_OTLP_ENDPOINT` lost every entry, `LOG_LEVEL` filtered nothing, nothing redacted entries, and there was no seam for a custom destination.

## Decision

- Output: with no OTLP endpoint, `logger` writes one JSON object per line to stdout; with an endpoint it exports over OTLP. `LOG_FORMAT` (`pretty`, `json`, `none`) overrides the default, which is `pretty` for `TARGET_ENV` `local` and `test`.
- Level: `LOG_LEVEL` (`debug`, `info`, `warn`, `error`, `silent`; default `info`) filters every output in the Next server and in the worker. An unknown value stops startup ([ADR-48](48-env-is-validated-at-process-start-and-a-bad-configuration-stops-the-process.md)).
- Redaction: every entry is redacted once in `src/shared/lib/logger.ts`, before any output or sink sees it: sensitive keys, tokens, values of secret env variables and email addresses. A project adds keys through `logging.redactKeys` in `src/gato.config.ts`.
- Sinks: a module file `src/features/<x>/log-sink.ts` exports `logSink = defineLogSink({...})`. `gato generate` registers it in `logSinks` of `src/server-registry.generated.ts`; `src/instrumentation.ts` and the worker `main.ts` install the list. The file is worker-safe: no Next.js or React. A failing sink reports to stderr and never through the logger.
- Format: `gatoFormat` 18 adds the `log-sink.ts` file kind and the `logSinks` export.

## Amendment: failed job attempts and the working directory

2026-12-27.

- The worker logs a failed job attempt (`job attempt failed`) with the name of the error only, because a message can hold personal data. With `TARGET_ENV=local` it also logs the error itself, message and stack, redacted like every entry: a developer could not tell from `ReferenceError` alone what broke.
- The env variables `PWD` and `OLDPWD`, by exactly these names, are not secrets. The shell sets them to a folder, and the `pwd` fragment replaced that folder in every stack. A secret with the same value stays hidden, and so does a `pwd` key of an entry.

## Rejected alternatives

- Require an OTLP endpoint in production: makes OpenTelemetry infrastructure mandatory for a small app.
- JSON in production and OTLP together: stores every entry twice.
- Sinks in `gato.config.ts`: server code in a client-graph entry.
- Moving the redaction library into `packages/observability`: moves a mutation-gated library for no gain; the package takes a `redact` hook instead.

## Consequences

- Production now prints logs. Check what existing call sites log before upgrading.
- A `LOG_LEVEL` outside the five values fails at start.
- Email addresses in log text are masked, including chained addresses.
- `LOG_FORMAT=none` without an endpoint sends logs nowhere; `packages/env` warns at start.
- The Next app does not flush log sinks on SIGTERM; the worker does.

## Enforcement

`scripts/gato/__tests__/logger-release.test.ts`, the logger and redaction tests under `src/shared/lib/__tests__/` and `packages/observability/src/__tests__/`, and the `worker-graph-stays-next-free` architecture test, which names a Next or React import in a sink file.

## Sources

- [Spec](../specs/2026-12-14-logger-dx.md), [plan](../plans/2026-12-14-logger-dx.md), [release note](../notes/2026-12-14-logger-dx-release-note.md).
