---
title: '`.dockerignore` excluded `.claude`, so a shipped script that imports `.claude/hooks/protect-tests.mjs` failed the image build typecheck; re-include `.claude/hooks`'
areas: ['ci', 'deploy']
topics: ['docker', 'dockerignore', 'typecheck', 'hooks']
---

# `.dockerignore` excluded `.claude`, so a shipped script that imports `.claude/hooks/protect-tests.mjs` failed the image build typecheck; re-include `.claude/hooks`

**In short**: `scripts/lib/task-guard.ts` imports the hook's test-path regex instead of copying it. The Docker build context left out `.claude`, so `tsc` inside the build could not resolve the import and the image build failed, while the same typecheck passed locally.

**Context**: 2026-12-05, factory T4 (`npm run task:guard`, PR 232).

**Problem**: The build stage typechecks everything the context contains. Files outside the context are invisible to it, so an import of a file the `.dockerignore` removes works on a developer machine and fails only in the image build.

**Rule**:

- A shipped file imports from an ignored directory only after `.dockerignore` re-includes it. `.dockerignore` now has `.claude/*` followed by `!.claude/hooks` (commit `c38ec4f7`).
- When a new import crosses into a dot-directory, build the image or check `.dockerignore` before pushing.

**Applies to**: `.dockerignore`, `docker/worker.Dockerfile`, and any script under `scripts/` that imports from `.claude/`.
