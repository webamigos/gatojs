---
title: "`headers()` is async in Next 16, so a synchronous probe cannot read the request cookie; resolve the session where the code is already async"
areas: ["architecture"]
topics: ["next", "headers", "probes", "devtools"]
---

# `headers()` is async in Next 16, so a synchronous probe cannot read the request cookie; resolve the session where the code is already async

**In short**: A probe such as `devtoolsProbe.record` is synchronous and sits in code that may run outside a request scope, where `headers()` throws. It cannot await the cookie itself.

**Context**: Task 5 and T6 of the dev console plan, decision D7 of the spike (2026-12-04).

**Problem**:

- An await inside a probe changes the timing of the code it observes.
- Outside a request, `headers()` throws; the probe must not.

**Rule**: Resolve the session from `headers()` where the code is already async, wrapped so a missing request scope gives an unattributed entry, and let the synchronous probe only enqueue the record.

**Applies to**: `src/features/devtools/services/attribution.ts`, `src/shared/lib/devtools/probe.ts`.
