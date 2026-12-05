---
name: gato-new-module
description: A new feature in a GatoJS project (a project module in `projectModules`) or a new GatoJS module. Walks through `defineModule`, the manifest, `gato generate`, schema and migration, organization isolation tests. Triggers - "new module", "new feature", "add a feature", "scaffold module", "new section of the app", "new database model", "nowy moduł", "nowa funkcja", "dodaj feature", "nowa sekcja aplikacji", "nowy model w bazie".
---

# A new feature or module

The full walk-through on the `notes` example: https://docs.gatojs.com/guides/build-a-feature and https://docs.gatojs.com/guides/finish-a-feature.

## 1. Project feature or GatoJS module

- **Project feature** (default): code for this client only. An entry in `projectModules` in `.gato/state.json`, just a `manifest`, no version or hashes. `gato state sync` leaves it alone.
- **GatoJS module**: a feature many projects need. It is built in the `webamigos/gatojs` repo as `gato/modules/<x>.json`, with a version and an owner for every file and dependency (https://docs.gatojs.com/contributing/new-kit-module).

In neither case does a module edit core files. Change core behaviour (a slot, a component override, an event, a command hook, configuration) through the keys in `EXTENSION_POINTS.md`, following the `gato-extend` skill (`.agents/skills/gato-extend/SKILL.md`). Describe the module's own points (navigation ids, slots, events, commands, permissions) in `src/features/<x>/extension-points.json` and run `npm run gato -- generate`.

## 2. Steps

Run `npm run task:mode` first.

1. **Directory and definition:** `src/features/<x>/module.ts` with `export default defineModule({...})`, strings in `src/features/<x>/i18n/<locale>.json` for every language in `locales` in `.gato/state.json`. Optionally `src/features/<x>/env.ts` (`envSchema`), `src/features/<x>/auth.ts` and `src/features/<x>/auth-client.ts`.
2. **`projectModules` entry:** the key equals `manifest.name`, `files` has the pattern `src/features/<x>/**`. Without the entry `npm run gato -- generate` prints `No changes` and the feature does not reach the registry.
3. `npm run gato -- generate`. Don't fix generated files or `gato:*` regions by hand.
4. **Schema:** the model in its own file `prisma/schema/<x>.prisma`, with a required `organizationId`, an `@@index([organizationId])` index and a relation to `Organization` with `onDelete: Cascade`. Declare the back-relation field on `Organization` (or `User`) in the manifest's `schemaRelations`; the generator writes it. A model with a scalar `organizationId` is covered by the organization guard automatically: a query without an `organizationId` filter throws `TenantScopeError`.
5. **Migration:** `npx prisma migrate dev --name <name>`, then `npm run db:generate` (`migrate dev` does not generate the client). The project commits the migration directory; GatoJS does not commit migrations.
6. **Contracts:** types and Zod schemas in `contracts/`.
7. **Tests, implementation and gates:** run `npm run task:mode` first, then follow the `gato-task` skill (`.agents/skills/gato-task/SKILL.md`): a plan with "Behaviours" (and "Mutations to kill" in strict mode), tests from `test-writer` before the code, the implementation with locked tests, `test-reviewer` (with mutation testing in strict mode), the gates. For a module also:
   - every query and command has an isolation test on a real database (`*.integration.test.ts`, helpers in `src/test/integration/`): two organizations, and a read or write with one's context doesn't touch the other's data;
   - a query in `services/queries/` after `getOrgContext()` or `requireModuleAccess(key)`, with an `organizationId` filter;
   - a command in `services/commands/` with `"use server"`, signature `(input: unknown, confirmation?: unknown)`, `assertServiceModeConfirmed(context, confirmation)` before Prisma, result `OperationResult<T>`;
   - or a command through `defineCommand` from `src/shared/lib/commands/define-command.ts`, when other modules must be able to stop it with a `before` hook: the export `(input, confirmation?)` returns `runCommand(command, input, confirmation)` directly, and the command key (`<x>.<name>`) goes into `commands` in `module.ts` (https://docs.gatojs.com/guides/command-hooks#hookable-commands-in-your-own-module, ADR-62);
   - a component calls the command through `useServiceModeAction().run`;
   - a page in `src/app/[locale]/(app)/<x>/` protected by `requireModuleAccess(key)`.

## 3. Pitfalls

- Prisma reports a missing back-relation and suggests `prisma format` or a manual edit. Do neither: add `schemaRelations` and run `npm run gato -- generate`.
- No `npm run db:generate` after a migration: TypeScript doesn't know the model (`Property '<x>' does not exist on type 'PrismaClient'`).
- A cross-organization read only through `withoutTenantScope(reason, fn)` with a reason. Usually this means a missing filter, not a need for an exception.
- An API route (`src/app/**/route.ts`) or a `"use server"` file in `src/app/` outside the `files` patterns of every module (except `core`), including a project's own route, has no module: `src/__tests__/architecture/module-entry-points-check-enabled.test.ts` reports each of its methods (`<path>#GET`), because the guard has no key. Fix: add the route directory to the entry's `files` (for example `src/app/api/<x>/**`) and start every method with `if (!isModuleEnabled("<x>"))` returning 404, or with `await requireModuleAccess("<x>")`. Don't change the `ALLOWED` map in the core test.
- `src/__tests__/server-entrypoints-guard.test.ts` is syntactic: it doesn't see the context or Prisma in a service from another file. Call the guard and the assert in the action itself.
- Core tests compare the registry with core modules only (`src/test/core-modules.ts`), so a new feature doesn't require changing core tests. If a core test fails, look for the bug in the feature.
