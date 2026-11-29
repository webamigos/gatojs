---
title: A new generated file needs entries in `.prettierignore` and the eslint ignores, or lint-staged reformats it and `generate` leaves a diff
areas: [process]
topics: [generator, lint-staged, prettier, eslint]
---

# A new generated file needs the lint ignores

**In short:** when `wa generate` starts writing a new file, add it to `.prettierignore` and to the ignore list in
`eslint.config.mjs` in the same commit. Otherwise the commit hook reformats it and the next `generate` rewrites it,
so `wa generate && git diff --exit-code` fails in CI.

## Context

Jobs Task 3 added `src/modules.data.generated.ts` and `src/server-registry.generated.ts`. The generator writes long
single-line `export const` statements, as it does for `src/modules.generated.ts`.

## Problem

lint-staged runs Prettier and ESLint on staged `.ts` files. The existing generated files are listed in
`.prettierignore` and in the `globalIgnores` of `eslint.config.mjs`; the new ones were not, so Prettier wrapped their
lines at commit time. The committed text then differed from what `generate` writes, and the generate check stopped
being clean.

## Rule

A new entry in `GENERATED_FILES` (`packages/gato-cli/src/generate/index.ts`) also goes into `kit/kit.json`
`generatedFiles`, `.prettierignore` and the `eslint.config.mjs` ignores. After committing, run `npm run wa --
generate` and check that `git status` is clean.

## Applies to

Any generator change that adds an output file (registries, catalogs, locale lists).
