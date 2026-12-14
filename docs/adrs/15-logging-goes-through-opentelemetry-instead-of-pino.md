# ADR-15: The logger is built on OpenTelemetry instead of pino

**Status:** Accepted, partly superseded by ADR-96
**Date:** 2026-10-26
**Decided by:** the plan 1 executor (ruling R15)

## Context

The design doc and plan 1 assumed a pino logger "as in the sources". The source repositories had a logger built on OpenTelemetry, with no pino, and plan 1 required porting code from the sources rather than writing it anew.

## Decision

`logger` in `src/shared/lib/logger.ts` has `debug`, `info`, `warn` and `error` methods (a message and optional attributes) and sends records through the OpenTelemetry logs API. Since the `observability` package ([ADR-56](56-workspace-packages-replace-d29.md)) the logger is created by `createLogger` from `@gatojs/observability` with the project slug. When `OTEL_EXPORTER_OTLP_ENDPOINT` is set, `src/instrumentation.ts` registers an OTLP export (the OpenTelemetry transport protocol) over HTTP to `<endpoint>/v1/logs`, with the service name from `OTEL_SERVICE_NAME` or `project.slug`. The logger writes to the console only when `NODE_ENV` is not `production` and no endpoint is set. [ADR-96](96-logs-go-to-stdout-are-redacted-once-and-modules-add-sinks.md) replaced the output rules: production without an endpoint writes JSON to stdout, `LOG_LEVEL` filters every output, and every entry is redacted before any output.

## Rejected alternatives

- pino (design doc §3, plan 1 "Tech Stack").

## Consequences

- The logger sends entries through OpenTelemetry; see ADR-96 for where they are written and how they are filtered.
- The environment validation report at process start goes through `console.error`, not `logger`, because it runs before the logger is configured ([ADR-48](48-env-is-validated-at-process-start-and-a-bad-configuration-stops-the-process.md)).
- `LOG_LEVEL` is validated by the env schema (`debug`, `info`, `warn`, `error`, `silent`) and the logger filters every output by it.
- Mutation testing does not cover the logger (an exclusion in `stryker.config.json`, [ADR-26](26-mutation-testing-and-a-gate-for-critical-files.md)).

## Superseded claims (before ADR-96)

- In production without `OTEL_EXPORTER_OTLP_ENDPOINT`, `logger` entries reach neither the console nor an export, so they are not visible in the service logs.
- The environment validation report went through `console.error` because without an export the entry would vanish.
- `LOG_LEVEL` was validated by the env schema, but the logger does not read it and does not filter by level.

## Enforcement

There is no lint rule against `console.log`, so logging through `logger` is only a convention. `packages/observability/src/__tests__/create-logger.test.ts` and `src/shared/lib/__tests__/logger.test.ts` test the logger.

## Sources

- Ruling R15 in the [plan 1 handoff](../notes/2026-10-26-plan-1-handoff.md); [design doc](../specs/2026-10-26-wa-kit-design.md) §3.
