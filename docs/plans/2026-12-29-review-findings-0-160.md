# Findings from the review of an example project at 0.160.0: plan

Source: an automated review of `webamigos/gatojs-examples` PR #9 (a project updated to GatoJS 0.160.0). The files it commented on are GatoJS files, so the fixes go here. Base: `main` at `186f85c78` (`core` 0.112.0, `workflows` 0.8.0). Task mode: strict (`npm run task:mode`). One task, one PR.

Integration branch: none. Status: proposed. Branch: `fix/review-findings-0-160`. Versions: `core` 0.112.1, `workflows` 0.8.1, `uploads` 0.15.1 (an import test of uploads changes in review round 1).

## Verified current state

| # | Finding | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | `block-comments` treats a whole checkout under a folder named `generated` as exempt | Confirmed | `decide` resolves the path to an absolute one (`.claude/hooks/block-comments.mjs:149-160`) and `check` tests `EXEMPT_PATH` (`/(^|\/)(node_modules|generated|components\/ui)\//`, `:10`) on the absolute path and on its real target (`:125-128`). In `/tmp/generated/app`, `src/a.ts` becomes `/tmp/generated/app/src/a.ts`, which matches `/generated/`. Before #723 the relative path was tested as given |
| 2 | `protect-tests` blocks every edit in a checkout under a folder named `e2e` | Confirmed | `judgedInputs` holds the absolute path and the real target (`.claude/hooks/protect-tests.mjs:37-41`); `TEST_PATH` (`:14`) matches the ancestor `/e2e/` of `/home/e2e/app/src/main.ts` |
| 3 | `resend-invitation-command.test.ts` asserts on Prisma mocks | Confirmed | "an owner without a global role is denied before the invitation is read" ends with `expect(database.prisma.invitation.findFirst).not.toHaveBeenCalled()` and the same for `updateMany` (`src/features/organizations/services/commands/__tests__/resend-invitation-command.test.ts:1178-1184`) |
| 4a | A type-only named specifier counts as a caller | Confirmed | `importIn` skips only `importClause.isTypeOnly` and `ExportDeclaration.isTypeOnly` (`src/features/workflows/__tests__/seed-transition-callers.test.ts:31-37`); `import { type SeedMember } from "…/seed"` has neither flag |
| 4b | A re-export of an imported binding is not found | Confirmed | `export { seedTransition };` has no `moduleSpecifier`, so `specifierOf` gives `""` (`:27-29`, `:35-36`) and the import alone has `passesOn: false` |
| 4c | The import callers test shares the logic | Confirmed | `src/features/workflows/__tests__/history-import-callers.test.ts:25-82` is the same code with another module list |
| 5 | The import report shows any code of the right shape | Confirmed | `importErrorName` shows `name code` when `isModuleCodeShape(code)` (`src/shared/lib/import/import-error-name.ts:12-18`); `codedError("workflows.acme-payroll")` passes the shape. The integration case for a value after the prefix uses `"Confidential 4711"`, which the shape already rejects (`run-import.integration.test.ts:832-837`) |

Declared codes: a command error code is declared by its message, `<namespace>.errors.<name>` in the module's i18n files (`resolveCommandResult`, `src/shared/lib/commands/command-errors.ts:17-40`); `command-error-codes.test.ts` keeps the locales in parity. MCP already treats the messages of the default locale as the list of codes that may leave the app (`src/features/mcp/services/tool-failure.ts:18-28`, `loadMessages(defaultLocale)`). There is no other registry. `loadMessages` is used by worker code already (`src/features/workflows/services/digest-content.ts:4`).

## Decisions

1. **Hooks: the root a path is classified against** is the project of the path: `phaseDirOf` (outermost `.gato/state.json` up to the git root, else the git root), else the session folder (`CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd()`), all as real paths. The given path keeps its last segment unresolved (its folder is resolved, so `/var` and `/private/var` agree), the target is the real path; each gets its own root. A path outside its root (`..` or another drive) is classified by its file name alone: names above the root never count. Both hooks use one helper in `project-dir.mjs`. Separators become `/`.
2. **`block-comments`** keeps "skip only when every candidate is exempt" and "check when any candidate is a code file"; exemption is tested on the project-relative forms.
3. **`protect-tests`** blocks when any project-relative form is a test path, as today with absolute forms. `isTestPath` stays a pure classifier of the string it gets.
4. **Callers analysis** moves to `scripts/lib/architecture/entry-callers.ts` (a core file, mutated by Stryker), used by both workflows tests. The two test files keep their own fixtures and add the new ones.
5. **Import report:** a code is shown only when it has the shape and a string message at `<namespace>.errors.<name>` in the messages of the default locale (`loadMessages(defaultLocale)`, with project overrides). `importErrorName` takes the messages as an argument, so it stays pure; `run-import.ts` loads them when a row fails. A row value equal to a declared code name (`history-exists`) still shows that code; that says no more than the code itself.

## Files and signatures

- `.claude/hooks/project-dir.mjs`: `export function projectRelativePath(path: string /* absolute */, fallbackDir: string): string`.
- `.claude/hooks/hook-failure.mjs`: `export function sessionDirOf(input): string` = `process.env.CLAUDE_PROJECT_DIR ?? input.cwd (string) ?? process.cwd()`.
- `.claude/hooks/block-comments.mjs`: `check(input, realPath?, projectPaths = [path, realPath ?? path])`; `decide` passes the two project-relative forms.
- `.claude/hooks/protect-tests.mjs`: `decide` judges the two project-relative forms; `isTestPath`, `isBlocked`, `readPhase` unchanged.
- `scripts/lib/architecture/entry-callers.ts`: `export interface GuardedEntry { entryFile: string; modules: readonly string[] }`, `export function forbiddenCallers(root: string, entry: GuardedEntry): string[]` (repo-relative paths, sorted as `listFiles` returns them).
- `src/shared/lib/import/import-error-name.ts`: `export function importErrorName(error: unknown, messages: Record<string, unknown>): string`.
- `src/shared/lib/import/run-import.ts`: passes `await loadMessages(defaultLocale)`.

## Behaviors

Hooks (CLI runs with `CLAUDE_PROJECT_DIR` set explicitly; `<t>` is a fresh real temp folder):

- B1. Checkout `<t>/generated/app` with `.gato/state.json`, session there: a `Write` of `// note\nexport const a = 1;\n` to `src/a.ts` (relative and absolute) → exit 2, stderr starts `Blocked: this edit adds code comments.`
- B2. Same with only `.git` in `<t>/generated/app` → exit 2. Same with neither, `CLAUDE_PROJECT_DIR=<t>/generated/app` → exit 2.
- B3. In `<t>/generated/app`: `src/components/ui/a.ts` and `src/generated/a.ts` and `node_modules/x/a.ts` → exit 0.
- B4. In `<t>/generated/app`: `src/a.ts` is a symlink to `src/components/ui/a.ts` → exit 2; `src/components/ui/a.ts` is a symlink to `src/lib/a.ts` → exit 2.
- B5. In `<t>/app` (no project, no git, session `<t>/app`): a write to `<t>/generated/x.ts` → exit 2 (outside the root: file name only).
- B6. Git root `<t>/repo` with project `<t>/repo/generated/app` (`.gato/state.json`): `src/a.ts` of the project → exit 2.
- B7. `projectRelativePath`: `<t>/generated/app/src/a.ts` with `.gato/state.json` in `app` → `"src/a.ts"`; a path outside → its file name (`"x.ts"`); a symlink keeps its own name (`src/link.ts` → `"src/link.ts"`); the folder `<t>` reached through a folder symlink gives the same result as through its real path.
- B8. Checkout `<t>/e2e/app` with `.gato/state.json` and `.gato/phase` = `implement`, session there: an edit of `src/main.ts` → exit 0, stderr `""`; of `e2e/helpers.ts`, `e2e/x.spec.ts`, `src/__tests__/a.ts`, `src/a.test.ts` → exit 2 with `Blocked: implementation phase (.gato/phase = implement), tests are read-only.`
- B9. Same checkout with only `.git` (phase in `<t>/e2e/app`) → `src/main.ts` exit 0, `e2e/helpers.ts` exit 2.
- B10. In `<t>/e2e/app` with phase `implement`: `src/lib.ts` as a symlink to `src/__tests__/a.test.ts` → exit 2; `src/x/a.test.ts` as a symlink to `src/x/lib.ts` → exit 2.
- B11. Git root `<t>/repo`, project `<t>/repo/e2e/app` with phase `implement`, session at `<t>/repo`: `<t>/repo/e2e/app/src/main.ts` → exit 0.
- B12. Every existing hook test stays green.

Resend invitation (test only):

- B13. One organization, owner without a global role: with `invitation.findFirst`, `findUnique`, `update` and `updateMany` set to reject with `new Error("read before the permission check")`, `resendInvitationCommand({ invitationId: id })` → `DENIED` (the literal object of the file). No assertion on a mock. A hand mutation that moves the permission check after the read turns it red.

Callers analysis (`forbiddenCallers`, both entries; fixtures in both test files):

- B14. `src/app/x/page.ts` with `import { type SeedMember } from "@/features/workflows/seed";` → `[]`.
- B15. `src/features/invoices/services/seeding.ts` with `export { type SeedMember } from "@/features/workflows/seed";` → `[]`.
- B16. `src/app/x/page.ts` with `import { type SeedMember, seedTransition } from "@/features/workflows/seed";` → `["src/app/x/page.ts"]`.
- B17. `src/features/invoices/services/seeding.ts` with `import { seedTransition } from "@/features/workflows/seed";\nexport { seedTransition };\n` → `[that file]`; with `export { seedTransition as run };` → `[that file]`; with `import { seedTransition as run } …;\nexport { run };` → `[that file]`; with `import * as seed …;\nexport { seed };` → `[that file]`.
- B18. `import { seedTransition } from "…/seed";\nexport { type seedTransition };` in a feature file → `[]`; `import { seedTransition } …;\nconst other = 1;\nexport { other };` → `[]`.
- B19. The same for `importStatusHistory` and `@/features/workflows/import` in the import callers test. Every existing fixture keeps its result; this repository has no caller (`[]`).

Import report (`importErrorName(error, messages)` with `messages = { core: { errors: { "invalid-input": "Invalid input" } }, workflows: { title: "Workflows", errors: { "history-exists": "History exists", group: { a: "x" } } } }`):

- B20. `new DomainError("x", { code: "workflows.history-exists" })` → `"DomainError workflows.history-exists"`; `codedError("core.invalid-input")` → `"DomainError core.invalid-input"`; `HistoryExistsError` with that code → `"HistoryExistsError workflows.history-exists"`.
- B21. `codedError("workflows.acme-payroll")` → `"DomainError"`; `codedError("john.doe")` → `"DomainError"`; `"workflows.title"` → `"DomainError"`; `"workflows.group"` → `"DomainError"`; `"workflows.constructor"` → `"DomainError"`; `"users.history-exists"` → `"DomainError"`; a subclass with `"workflows.acme-payroll"` → its bare name; with `messages = {}` the declared code → `"DomainError"`.
- B22. A declared code that breaks the shape is still hidden: messages with `errors: { "Upper": "x" }` and code `"workflows.Upper"` → `"DomainError"`.
- B23. Prisma, plain errors and non-errors keep today's results; the property tests keep holding with the messages above.
- B24. Integration: a step that throws `codedError(\`workflows.${row.title}\`)` for a row titled `"acme-payroll"` → report error `"DomainError"`, and `acme-payroll` appears in no log entry; the existing `workflows.history-exists` case still reports `"DomainError workflows.history-exists"`.

## Mutations to kill

Hooks (`.mjs`, out of Stryker's reach; checked by hand under `node --test`, each reverted after):

- H1. `block-comments`: the given path judged absolute again (B1, B4 first link).
- H2. `block-comments`: the target judged absolute again (B4 second link, B1).
- H3. `projectRelativePath` resolves the last segment of the given path (B4 first link, B7 symlink).
- H4. `projectRelativePath` without the outside-the-root rule (B5, B7 outside).
- H5. `projectRelativePath` ignores the project and uses the git root (B6, B11) or always the fallback folder (B2, B6).
- H6. `projectRelativePath` uses the logical, not the real, folder (B7 folder symlink, B1 on macOS `/var`).
- H7. `protect-tests`: the given path or the target judged absolute again (B8 `src/main.ts`).
- H8. `protect-tests`: only one of the two forms judged (B10).
- H9. The `\\` → `/` replacement removed: equivalent on POSIX; named in the report.

TypeScript (Stryker):

- M1. `importErrorName` without the message lookup (B21 `acme-payroll`).
- M2. Lookup outside `errors` (B21 `workflows.title`), a non-string accepted (B21 `group`, `constructor`), the shape check removed (B22).
- M3. `forbiddenCallers`: specifier-level `isTypeOnly` ignored (B14, B15) or applied to the whole declaration (B16); local export not traced (B17); type-only local export traced (B18); an unrelated local export counted (B18).
- M4. Every existing mutant of the moved code stays killed.

## Review round 1 (gato-code-review and gato-security-review)

Found on the first implementation, verified against `origin/main` by running both hook versions on the same fixture:

- R1. A folder symlink hides a segment: with `src/__tests__ -> support`, a write to `src/__tests__/helper.ts` passed `protect-tests`; with `src/widgets -> components/ui`, a comment in `src/widgets/a.ts` passed `block-comments`. Cause: Decision 1 resolved the folders of the given path, so the typed path was never judged.
- R2. A nested `.git` (a fixture repository inside `__tests__/`) becomes the root and cuts off `__tests__/`.
- R3. A symlink whose target lies in an `e2e/` folder of another repository was judged by the target's file name only.
- R4. `loadMessages` ran inside the failure handler and, in a dry run, inside the transaction: a broken `src/gato.messages.ts` replaced the row failure and a cold load counted against `timeoutMs`.
- R5. The three script callers (`scripts/lib/import-command.ts`, `admin-import-users.ts`, `admin-import-users-run.ts`) pass `{}` and so show no domain code.

Decisions, replacing Decision 1 where they differ:

6. **Logical and real forms.** Every path is judged in two forms: logical (the path as typed, its root found by walking the typed folders: outermost `.gato/state.json` up to the nearest `.git`, else that git root, else the session folder as given) and real (folders resolved, root from `phaseDirOf`, else the real session folder). A form outside its root is the file name. `block-comments` skips only when every form of the path and of its target is exempt.
7. **`protect-tests` also judges inside the folder that holds the phase.** For each folder whose phase file says `implement`, the path and its target are also judged relative to that folder (as given and real), when they lie inside it. Block when any form is a test path. So a nested `.git` cannot cut off a segment that the locking folder sees, and a target in another repository is judged inside its own project.
8. **Messages are loaded once per run**, after the rows are checked and before the first write, outside any transaction. A load error fails the run before anything is written.
9. **Scripts show no domain code.** The script messages keep the bare name, as before #718: they are printed to the operator, but they do not need the code, and loading messages there means making three synchronous helpers async. `importErrorName(error, {})` stays, pinned by a test.

Signatures added: `.claude/hooks/project-dir.mjs` `export function projectRelativePaths(path, fallbackDir): string[]` (`[logical, real]`; `projectRelativePath` stays the real form) and `export function pathsInside(dir, path): string[]` (the forms of `path`, as given and with real folders, relative to `dir` and to its real path, only those inside; `[]` when none).

Behaviors added:

- B25. `block-comments`, git project: folder symlink `src/widgets -> components/ui`, a write of `// note\nexport const a = 1;\n` to `src/widgets/a.ts` → exit 2.
- B26. `protect-tests`, git project with `.gato/phase` = `implement`, session at the project: `src/__tests__` a folder symlink to `src/support`, a write to `src/__tests__/helper.ts` → exit 2; `e2e` a folder symlink to a folder outside the project, a write to `e2e/global-setup.ts` → exit 2; an empty `.git` file in `src/x/__tests__/fixtures/repo/`, a write to `src/x/__tests__/fixtures/repo/helper.ts` → exit 2; `src/lib.ts` a symlink to `<t>/other/e2e/helper.ts` where `<t>/other` has `.git` → exit 2.
- B27. `protect-tests` in `<t>/e2e/app` (state file, phase `implement`): `src/shared` a folder symlink to `src/lib`, a write to `src/shared/x.ts` → exit 0.
- B28. `projectRelativePaths`: `<t>/p` with `.gato/state.json`, `src/link-dir -> real-dir`: `<t>/p/src/link-dir/a.ts` → `["src/link-dir/a.ts", "src/real-dir/a.ts"]`; `<t>/alias -> <t>/p`: `<t>/alias/src/a.ts` → `["src/a.ts", "src/a.ts"]`; `.git` in `<t>/p` and in `<t>/p/src/__tests__/repo`: `<t>/p/src/__tests__/repo/h.ts` → `["h.ts", "h.ts"]`. `pathsInside("<t>/p", "<t>/p/src/__tests__/repo/h.ts")` contains `"src/__tests__/repo/h.ts"`; `pathsInside("<t>/p", "<t>/q/a.ts")` → `[]`.
- B29. When `loadMessages` rejects with `new Error("messages unavailable")`, `runImport` (dry run and not) rejects with that error and no row of the import exists afterwards.
- B30. `importErrorMessage(codedError("core.invalid-input"))` → `"The import failed: DomainError"`.

Mutations added: H10 the logical form dropped (B25, B26 first two); H11 the locking-folder forms dropped (B26 nested `.git`); H12 the target's own-project form dropped (B26 last); M5 messages loaded inside the failure handler again (B29 ordering: no row written); M6 a script passes real messages (B30).

## Out of scope

- `export default seedTransition` and `export const run = seedTransition` are not traced; the analysis is syntactic, as the review of the architecture tests says.
