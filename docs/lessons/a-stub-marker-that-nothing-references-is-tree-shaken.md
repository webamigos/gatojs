---
title: "A marker string in a stub is tree-shaken unless the exported code uses it, so a bundle check can pass because it cannot see the stub"
areas: ["ci"]
topics: ["next", "bundle", "tree-shaking", "check"]
---

# A marker string in a stub is tree-shaken unless the exported code uses it, so a bundle check can pass because it cannot see the stub

**In short**: A constant that only exists to be found in the build output disappears when nothing reads it. A "stripped" check that scans for the real client's marker then passes on a build where the stub vanished as well.

**Context**: Task 4 of the dev console plan, from the Phase 0 spike (2026-12-04).

**Problem**:

- The check looked for the client marker and found none, which looks clean.
- A scan on the wrong directory or a build that lost the stub gives the same answer.

**Rule**: Reference the marker from the exported stub component so it survives, and make the check fail when it does not find the stub's marker ("refusing to report a clean build"). A guard must prove it can see what it looks for.

**Applies to**: `src/features/devtools/client/stub.tsx`, `scripts/lib/check-devtools-stripped.ts`.
