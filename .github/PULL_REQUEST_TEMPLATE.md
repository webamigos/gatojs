## What and why

<!-- What changed and what problem it solves. Link the issue: Fixes #123. -->

## How it was verified

<!-- What you ran and what it said. Screenshots for UI changes. -->

## Checklist

- [ ] `npm run verify` passes (and `npm run verify --prefix packages/gato-cli` or `--prefix packages/create-gato-app` for tool package changes)
- [ ] Self-reviewed against `.agents/skills/gato-code-review/SKILL.md` (CodeRabbit is optional)
- [ ] Tests added or updated; a bug fix has a test that fails without the fix
- [ ] Queries and commands on organization data go through `getOrgContext()` / `requireModuleAccess()` and filter by `organizationId`; commands call `assertServiceModeConfirmed`
- [ ] No edits to generated files or `gato:*` regions (`npx gato generate` run instead)
- [ ] Changed GatoJS files: owning module `version` bumped in `gato/modules/<module>.json` and `npx gato state sync` run
- [ ] User-facing text added to both `pl` and `en` messages
- [ ] Breaking change: an entry with `"release": "next"` in `gato/breaking-changes.json` says what to do
- [ ] Prisma schema change: migration notes for projects included
- [ ] A decision worth recording has an ADR in `docs/adrs/`; a non-obvious gotcha has a lesson in `docs/lessons/` and a line in `docs/lessons.md`
