# Four fixes from the harness audit

Accepted by the owner on 2026-12-23. One branch (`chore/harness-audit-fixes`), one pull request. Mode: strict.

The weekly harness audit of 2026-12-23 found no weakened gate and four things to repair in the tools that agents work with.

Seams for all: `scripts/lib/architecture/cited-paths.ts`, `.claude/hooks/block-comments.mjs`, a new script in `scripts/gato/`, `AGENTS.md`, `.agents/skills/gato-ship/SKILL.md`, `.agents/skills/gato-code-review/SKILL.md`. Versions: core patch. No new `allowed` entry in `mutation-gate.json`.

## H1. A new project passes `verify` before its first migration

**Why.** `gato create` and then `npm run verify` fails in one test: `gato-ui-screenshots/SKILL.md` cites `prisma/migrations`, and a new project does not have that directory before its first migration. CI does not see it, because it migrates first.

**Behaviors** (`findMissingCitedPaths(markdown, exists)` with `exists` that always answers `false`)

1. `` `prisma/migrations` `` -> `[]`
2. `` `prisma/migrations/` `` -> `[]`
3. `` `prisma/migrations#a` `` -> `[]`
4. `` `prisma/migrations/20260101000000_init/migration.sql` `` -> `["prisma/migrations/20260101000000_init/migration.sql"]`
5. `` `prisma/schema/` `` -> `["prisma/schema/"]`
6. `checkCitedPaths(root)` on a temporary project that has only `AGENTS.md` with `` `prisma/migrations` `` -> `[]`

**Mutations to kill:** the exception also covers paths inside the directory; the exception covers all of `prisma/`; the form with the slash is not covered.

## H2. The comment hook accepts `/*` inside a regular expression

**Why.** `block-comments.mjs` takes `/*` in a regular expression for the start of a comment and then blocks every line after it. An agent then has to work around a guard to write correct code.

**Behaviors** (`commentLines(source)`; the hook as a process: exit 0 allows, exit 2 blocks)

1. `const GLOB = /^src\/features\/([^/*]+)\/\*\*$/;` -> `[]`
2. The line of 1, then `export const added = 1;` -> `[]`
3. Writing a new file with the content of 2 -> exit 0
4. Adding `export const added = 1;` to a copy of `packages/gato-cli/src/manifest/feature-glob.ts` -> exit 0
5. `/* note */`, `const a = 1; /* note */`, `call(/* note */ 1)`, `const a = {/* note */}`, `const a = [/* note */ 1]`, `call(1,/* note */ 2)`, `const a =/* note */ 1` -> each line is reported
6. A `/* first` line, a `second` line and a `third */` line -> all three are reported, and a code line after them is not
7. `const a = 1;/* note */` -> reported
8. `const a = 1/* note */;` -> reported. A comment glued to a value is still a comment; only `/*` inside a regular expression is let through.
9. `const URL_PATTERN = /https?:\/\/[^/*]+/; /* note */` -> reported
10. Every case of the existing hook tests keeps its result.

**Mutations to kill:** `/*` is no longer reported after code; the block state is not entered; the regular expression is skipped to the end of the line, so a comment after it is lost.

## H3. `scripts/gato/verify-assembled.ts`: check a created project before a pull request

**Why.** `npm run verify` runs in the repository, where all modules are present. CI also creates projects with some modules missing (the `Assemble` jobs). Since 2026-12-16 those jobs were red on 24 commits while `CI` was green on the same commit. Agents cannot see that locally, and nothing tells them to look.

**What.** A script for the GatoJS repository only. It creates a project in a new temporary directory with `gato create` from this checkout, installs it, and runs the same lint, types, tests and build that `Assemble` runs. Default variants: `core` (no modules) and `jobs`. They do not depend on each other, so their steps may overlap, but the script never runs more than two at a time. It needs no database: it stops where `Assemble` starts the integration tests. If the `build` or `verify` of a project does need variables, take the ones that the `Assemble` job sets, without secrets.

It has no entry in the root `package.json`, because that file is copied into projects with all its scripts (the rule in `gato/CLAUDE.md`). It is not part of `npm run verify`, because it takes minutes.

**Interface**

- `npx tsx scripts/gato/verify-assembled.ts` -> variants `core` and `jobs`
- with the argument `core` -> only `core`; with `jobs+audit-logs` -> one project with both modules
- The pure part is `parseVariants(args: readonly string[]): { name: string; modules: string[] }[]` in `scripts/gato/lib/assembled-variants.ts`; the script around it is thin.

**Behaviors**

1. `parseVariants([])` -> `[{ name: "core", modules: [] }, { name: "jobs", modules: ["jobs"] }]`
2. `parseVariants(["core"])` -> `[{ name: "core", modules: [] }]`
3. `parseVariants(["jobs+audit-logs"])` -> `[{ name: "jobs+audit-logs", modules: ["jobs", "audit-logs"] }]`
4. `parseVariants(["core", "core"])` -> one `core`
5. `parseVariants([""])`, `parseVariants(["jobs+"])`, `parseVariants(["+jobs"])`, `parseVariants(["core+jobs"])` -> throws an error that contains the bad argument in quotes
6. `parseVariants(["../x"])`, `parseVariants(["--all"])` -> throws the same way (names match `^[a-z][a-z0-9-]*$`)
7. One variant fails -> the others still finish, the summary names the failed variant, its failed step and its log file, and the exit code is 1. All pass -> exit code 0 and the temporary directories are removed. After a failure the failed project stays and its path is printed.
8. No script in the root `package.json` mentions `verify-assembled`.
9. `gato-ship/SKILL.md`, step 5, tells the agent to run `npx tsx scripts/gato/verify-assembled.ts` before the pull request, only in the GatoJS repository (it has `gato/gato.json`).
10. `parseVariants(["jobs+jobs"])` -> throws the same way as 5.

**Mutations to kill:** duplicates are kept; the name check is dropped; a failed variant still gives exit code 0.

## H4. Room in `AGENTS.md`

**Why.** The file has 31,704 of 31,744 allowed bytes, so the next row breaks the size test. Agents read it on every task.

**What.** Text only, no new rule and no lost rule:

- The list "Known limits" of `server-entrypoints-guard.test.ts` moves to `gato-code-review/SKILL.md`, because a reviewer needs it. `AGENTS.md` keeps one sentence that names the skill, and keeps this advice: call `assertServiceModeConfirmed` right after getting the context.
- The references to ADR numbers go: projects get `AGENTS.md` but not `docs/adrs`. Where a number was the only source of an explanation, the sentence keeps the explanation.

**Behaviors**

1. `AGENTS.md` is at most 30,600 bytes.
2. `AGENTS.md` does not match `/ADR-\d/`.
3. `gato-code-review/SKILL.md` contains every point of the old list.
4. The existing tests of the instruction files pass.

Also, in the same pull request, text corrected: `gato/README.md` (the `combo` matrix has more entries than it lists; point to the workflow instead of repeating them) and `docs/lessons/check-a-created-project-with-its-own-install.md` (`npm run gato`, `.gato/bin/gato.mjs` and `gatojs.yml` instead of the old names; name the new script).
