---
title: "Editing `next.config.ts` restarts the dev server and drops an in-memory buffer, so a developer tool needs an epoch the client can notice"
areas: ["frontend"]
topics: ["next", "dev-server", "state", "devtools"]
---

# Editing `next.config.ts` restarts the dev server and drops an in-memory buffer, so a developer tool needs an epoch the client can notice

**In short**: The dev console keeps its entries in memory in the server process. A config change starts a new process with an empty buffer and sequence numbers that begin again, while the open browser tab still holds the old ones.

**Context**: Task 6 and T11b of the dev console plan, from the Phase 0 spike (2026-12-04).

**Problem**:

- A client that asks for entries `since` its last sequence number gets nothing, or the wrong ones, after the restart.
- Entries recorded in the browser would be lost if the client cleared everything.

**Rule**: Give the buffer an epoch id, send it with `hello` and `reset`, and on a new epoch drop the server entries but keep the browser's own records.

**Applies to**: `src/features/devtools/services/collector.ts`, `src/features/devtools/client/stream-client.ts`.
