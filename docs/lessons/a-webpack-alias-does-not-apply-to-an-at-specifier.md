---
title: "A webpack alias does not apply to an `@/` specifier, so the production stub of the dev console client must be set for each bundler and proved by scanning the build"
areas: ["frontend"]
topics: ["next", "turbopack", "webpack", "alias"]
---

# A webpack alias does not apply to an `@/` specifier, so the production stub of the dev console client must be set for each bundler and proved by scanning the build

**In short**: In the dev console spike, a webpack alias for `@/features/devtools/client` did not apply to the `@/` specifier, so the stub was not swapped in on that bundler; only a scan of the build output showed it.

**Context**: Task 4 of the dev console plan, from the Phase 0 spike (2026-12-04).

**Problem**:

- An alias keyed on the `@/...` form is not matched by webpack for an import that the TypeScript path mapping resolves.
- The page still rendered in development, so only a production build and a scan of its output showed that the real client shipped.

**Rule**: Set the replacement for each bundler (`turbopack.resolveAlias` and the webpack alias) in the form that bundler matches, and prove it with a scan of `.next` (`npm run check:devtools-stripped`), not with a render.

**Applies to**: `next.config.ts`, `src/features/devtools/client/stub.tsx`, `scripts/check-devtools-stripped.ts`.
