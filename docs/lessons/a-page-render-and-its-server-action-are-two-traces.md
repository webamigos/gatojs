---
title: "A page render and the server action it calls are two traces, so group by the request that issued the entry, not by the page"
areas: ["architecture"]
topics: ["next", "opentelemetry", "server-actions", "requests"]
---

# A page render and the server action it calls are two traces, so group by the request that issued the entry, not by the page

**In short**: Next.js finishes the render span before a server action runs, and the action starts its own root span. Entries recorded in the action do not share a trace id with the page.

**Context**: Task 9 and T12 of the dev console plan, from the Phase 0 spike (2026-12-04); the root span's path decides the page (decision of 2026-12-10); Next 16.5 root spans carry no server-action id.

**Problem**:

- A timeline built from the trace id of the page misses every command the page's actions ran.
- The action's request has the page's path but no action id on its root span.

**Rule**: Attribute an entry to a page from its request's root span path, show the render and the actions as separate requests, and read the action id from the `next-action` header when you need one.

**Applies to**: `src/features/devtools/services/request-pages.ts`, `request-identity.ts`, `telemetry.ts`.
