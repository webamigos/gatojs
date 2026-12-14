# Release note: logger DX (squash body for `feat(logger)`, `feat(gato-cli)`)

GatoJS releases are cut by semantic-release from the squash commits (ADR-54), so this text is the body of the squash merge of `feat/logger-dx` and the source for the GitHub release. See ADR-96.

## What changed

- Production without `OTEL_EXPORTER_OTLP_ENDPOINT` now writes JSON to stdout, one object per line (`time`, `level`, `msg`, `service`, attributes, `trace_id` and `span_id` when a span is active). Before, those entries were dropped.
- `LOG_LEVEL` is an enum (`debug`, `info`, `warn`, `error`, `silent`, default `info`) and filters every output: console, stdout JSON, OTLP and sinks, in the Next server and in the worker.
- `LOG_FORMAT` (`pretty`, `json`, `none`) chooses the console output. Default: `pretty` for `TARGET_ENV` `local` and `test`, `none` when an OTLP endpoint is set, else `json`. `packages/env` warns at start for `none` without an endpoint.
- Every entry is redacted once before any output or sink: sensitive keys, JWTs, URL credentials, values of secret env variables and email addresses.
- `src/features/<x>/log-sink.ts` exports `logSink = defineLogSink({ name, level?, write, flush? })`. `gato generate` registers it in `logSinks`; `instrumentation.ts` and the worker install the list. The file is worker-safe: no Next or React.
- `logging.redactKeys` in `src/gato.config.ts` adds redaction keys without ejecting a core file.
- `captureLogs()` in `src/test/logs.ts` captures entries in tests.
- Versions: core 0.68.0, jobs 0.12.0 (requires core `>=0.68.0`), `@gatojs/observability` 0.2.0, `@gatojs/env` 0.6.0, gato-cli 0.31.0, create-gato-app 0.4.15, gatoFormat 18.

## Upgrade

- gatoFormat 17 -> 18: run `gato update`. gato-cli 0.31.0 reads the older formats; an older gato-cli stops with "update gato-cli".
- A bad `LOG_LEVEL` (for example `verbose` or `trace`) now stops startup with `LOG_LEVEL: must be one of debug, info, warn, error, silent`. Fix the value before upgrading.
- Production now prints logs. Check what your code logs (call sites, attributes) before it reaches a log collector.
- Email masking also masks chained addresses in free text, so a log line with several addresses shows each one masked.
- Development without `LOG_LEVEL` no longer prints `debug`.
- Development with an OTLP endpoint now also prints to the console; set `LOG_FORMAT=none` to stop it.

## Security hardening

A security review of the logger tightened redaction before release:

- Patterns run on a bounded window of each string (`maxStringLength` plus the longest secret plus 512 characters), and every quantifier is bounded, so a very long log value can no longer stall the process.
- More secret shapes are redacted: `Bearer` tokens, the `better-auth.session_token` cookie, and the values of `token=`, `api_key=`, `access_token=`, `secret=` and `password=` (query strings and libpq strings). Email addresses used as object keys are masked.
- Keys containing `pass`, `pwd` or `credential`, or ending in `_key`, `-key` or `Key`, are sensitive; plain `key`, `keys` and `keyboard` are not.
- Objects and Maps keep at most 100 keys plus a `"[TRUNCATED]"` count; `Buffer` and `Uint8Array` values print as `[Binary <n> bytes]`; each attribute is capped in bytes.
- A log sink that logs through the logger no longer recurses, and a failing sink prints only the error name on stderr.

## Follow-ups

- The Next app does not flush log sinks on SIGTERM yet; the worker does.
- An audit of existing `logger` call sites for secrets and noise.
- gatojs-docs pages: configuration/environment-variables and a logging guide.
- Per-module log levels and `logger.child({ module })` (spec D7).
