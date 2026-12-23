# CLAUDE.md

Hard rules for this repository. Full instructions: @AGENTS.md

Read `AGENTS.project.md` first when it exists: project rules there win over generic advice, never over these hard rules.

## Where the code comes from

Core and module code comes from GatoJS (`.gato/state.json`); send general fixes to the `webamigos/gatojs` repo.

## Skills

Skills live in `.agents/skills/<name>/SKILL.md`; `.claude/skills/<name>` is a generated, git-ignored link
(`npm run gato -- skills link`, also run by `postinstall` and `npm run gato -- generate`). Add or change skills in `.agents/skills/`.

## Data

Queries on domain data always go through `getOrgContext()` and an `organizationId` filter.

- `getOrgContext()` from `src/shared/lib/auth/org-context.ts`; never read `activeOrganizationId` from the session yourself.
- Module pages are protected by `requireModuleAccess(key)`; server actions check permissions themselves.
- A route handler or hand-written server action takes the context, then does all its work in one
  `runInRequestOrganization(context, fn)`; `runCommand`, `apiKeyRoute` and pages need no wrapper.
- An endpoint for an API key is an `apiKeyRoute` (skill `gato-new-module`); never call `authenticateApiKey` in a route.
- A deliberate cross-organization read and raw SQL go only in `withoutTenantScope(reason, fn)`.
- Commands on organization data: `(input, confirmation?)`; after `getOrgContext()`/`requireModuleAccess()` they call
  `assertServiceModeConfirmed(context, confirmation)` before Prisma; the UI calls them through `useServiceModeAction().run`
  (a write outside a server action: `requestConfirmation()` from the same hook, `null` = cancelled).

## No comments in code

- No comments in `.ts/.tsx/.js/.jsx/.mjs/.cjs/.mts/.cts` files; code explains itself through names.
- Allowed only: `// WHY: …` (max 3 lines) for a non-obvious reason, and tool directives
  (`@ts-expect-error`, `eslint-disable…`, `@vitest-environment`, `prettier-ignore`, shebang).
- The `.claude/hooks/block-comments.mjs` hook blocks all other comments.

## Generated files

- Don't edit `src/*.generated.ts` (modules, modules.client, modules.data, server-registry, extension-points) or `gato:*:start/end` regions.
  Run `npm run gato -- generate`.
- A module does not edit core files.

## Tests

- Both modes: a task's tests are written by a different agent (`test-writer`) than the code, before the implementation; the
  implementer doesn't change them (`.gato/phase` = `implement` turns on the `.claude/hooks/protect-tests.mjs` hook).
- Both modes: the expected value is a literal or a value from the spec, never the output of production code.
- In strict mode (the GatoJS repository, or a project with `Task mode: strict`; `npm run task:mode` prints the mode) the reviewer
  (`test-reviewer`) runs `npm run test:mutation:task -- <files>` and `npm run test:mutation:gate`; a surviving mutant in a
  critical file without an `allowed` entry blocks the task. A human adds entries.

## Gate

`npm run verify` before handing work over. Commits: Conventional Commits, lowercase subject.
