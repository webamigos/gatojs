---
title: 'Stryker cannot copy the `.claude/skills` directory links into its sandbox'
areas: ['testing']
topics: ['stryker', 'skills', 'symlinks']
---

# Stryker cannot copy the `.claude/skills` directory links into its sandbox

**In short**: Since ADR-72 every checkout has `.claude/skills/<name>` links to `.agents/skills/<name>`. Stryker copies the project into `.stryker-tmp` and stops on them, so `.claude/skills` is in `ignorePatterns` of both root Stryker configs.

**Context**: agent skills layout task on 2026-11-28; the test reviewer's root `npm run test:mutation:task` failed before the dry run.

**Problem**: `ERROR Stryker … ENOTSUP: operation not supported on socket, copyfile '…/.claude/skills/gato-task'`. Stryker's sandbox copy treats the directory symlink as a file.

**Rule**: Keep `.claude/skills` in `ignorePatterns` of `stryker.config.json` and `stryker.integration.config.json`. A new generated link directory elsewhere needs the same entry. Tests read skills from `.agents/skills`, never through the links.

**Applies to**: `stryker.config.json`, `stryker.integration.config.json`, `.claude/skills/`.
