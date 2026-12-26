---
title: 'npm accepts a hand-written lockfile entry without `integrity` and never adds it later, so let npm write lockfile entries'
areas: ['dependencies', 'kit']
topics: ['npm', 'lockfile', 'gato-cli', 'create']
---

# npm accepts a hand-written lockfile entry without `integrity` and never adds it later, so let npm write lockfile entries

**In short**: `create-gato-app --skip-install` left a lockfile without `gato-cli`, so `npm ci` failed. Adding the entry by hand passes `npm ci`, but the lockfile then stays without `resolved` and `integrity`. The wizard runs `npm install --package-lock-only` instead.

**Context**: The fix for `npm ci` in a `--skip-install` project, 2026-12-26, npm 10.9.9 and 11.21.1.

**Problem**:

- `npm ci --dry-run` passes with only `version` in the entry, but a real `npm ci` then does not link `node_modules/.bin/gato`: npm reads `bin` from the lockfile.
- A later `npm install` keeps the entry as it is, so the missing `integrity` gets committed.

**Rule**: Do not write registry packages into a lockfile by hand. Run `npm install --package-lock-only --ignore-scripts`; it takes about a second and leaves the lockfile untouched when the registry is not reachable. Check a lockfile change with a real `npm ci`, not only with `--dry-run`.

**Applies to**: `packages/create-gato-app/src/wizard.ts`, `packages/gato-cli/src/assemble/package-lock.ts`.
