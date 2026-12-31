# ADR-127: A flag is described in code, and the database holds only its value

**Status:** Accepted
**Date:** 2026-12-31
**Decided by:** the owner (spec), an agent (details)

## Context

A team wants to turn a part of the app on for one organization, and to stop a broken part at once. Until now every such change needed a deployment.

## Decision

- A feature describes its flags in `src/features/<x>/flags.ts` with `defineFlag`. `gato generate` puts them in `moduleFlags`. Each flag has a date of removal or a reason why it stays.
- Code asks `isFlagEnabled(flag, organizationId)`. "Off for everybody" wins, then the value of the organization, then the value of the app, then the default.
- Each process keeps the values in memory for 10 seconds. When the database does not answer, the last known values work for 5 minutes, then the default.
- When only a part of the values is known, the answer is the default. Otherwise a flag could be on for an organization that has it off.
- A question about another organization than the one of the current job or request is refused, also when the memory has the answer.

## Rejected alternatives

- Flags created on a screen: a typing mistake in a key shows only at run time, and a new environment needs setup.
- A query at each question: a page with many flags would ask the database many times.
- Redis: a new service for a delay of 10 seconds that nobody notices.

## Consequences

- A flag hides a feature that is not ready. It does not protect data; permissions do.
- While a page renders, a flag has one answer. A server action, a route and a job ask once and pass the answer on.
- A flag that stops something dangerous has `default: false`, because this is the answer after a start without a database.

## Enforcement

Tests in `src/features/feature-flags/__tests__/`; the module is on the critical list in `mutation-gate.json`. The type of `defineFlag` requires `removeBy` or `permanent`.

## Sources

- `docs/specs/2026-12-31-feature-flags.md`, `docs/plans/2026-12-31-feature-flags.md`.
