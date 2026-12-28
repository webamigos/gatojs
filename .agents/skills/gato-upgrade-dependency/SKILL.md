---
name: gato-upgrade-dependency
description: Upgrade an npm dependency in a GatoJS project or in GatoJS itself, especially libraries with their own tables (better-auth, Prisma) and Next.js. Use when updating a package, on `npm audit` or dependabot alerts. Triggers - "upgrade dependency", "bump package", "update Next.js", "update Prisma", "new better-auth version", "npm audit", "podbij zależność", "zaktualizuj pakiet", "nowa wersja better-auth", "aktualizacja Next.js".
---

# Upgrading a dependency

A lesson from an earlier project: better-auth 1.4 → 1.7 passed the unit tests and the build and broke sign-in. Only the e2e tests caught it. The gate for an upgrade is e2e, not `npm run verify`.

## Order

1. **Changelog** from the current version to the target: breaking changes, schema migrations, required Node and peer dependency versions.
2. **Upgrade** one library (or one family, e.g. `prisma` with `@prisma/client` and `@prisma/adapter-pg`) per commit. `npm install <package>@<version>` with the lockfile.
3. `npm run verify`, then `npm run test:all`: in a project `verify` leaves out the tests of unchanged GatoJS code, and a new library version can break that code.
4. `npm run test:integration:all` (a `*_test` database, locally `docker compose up -d db`).
5. `npm run test:e2e` (needs `docker compose up -d`). Prisma refuses a database reset from an agent without the user's consent, so e2e is run by a human or by an agent after the user's explicit consent.
6. Security: `npm audit`.

## Libraries with their own tables

**better-auth** has tables in `prisma/schema/auth.prisma` and `prisma/schema/organizations.prisma`, configuration in `src/shared/lib/auth/` and the `admin` and `organization` plugins.

- Look in the changelog for new and changed model fields. A schema change needs a migration: `npx prisma migrate dev --name <name>`, then `npm run db:generate`.
- Don't change the `gato:relations` regions by hand. Module relations come from `schemaRelations` in the manifests and `npx gato generate` writes them.
- Ids: `advanced.database.generateId` in `src/shared/lib/auth/index.ts` must stay `"uuid"`, because the id columns are native `uuid`. After an upgrade check that new id paths (`forceAllowId`, `encodeDeterministicId`, other places that build an id) still produce UUIDs, and run `npm run test:integration:all`; a 32-character id fails on the column.
- The `before` hook on `/admin/*` (protection of `superadmin` accounts) compares better-auth endpoint paths with the `ADMIN_TARGET_PATHS` list (`src/shared/lib/auth/admin-access.ts`). Renamed paths in a new version switch the protection off silently: compare the list with the `admin` plugin's endpoints.
- `membershipLimit` of the `organization` plugin is a function on purpose: better-auth uses a number also as the default page size of member lists. After an upgrade `organization-member-limit.test.ts` (`src/shared/lib/auth/__tests__/`) must still show a page of 100.
- e2e (`e2e/core-auth.spec.ts`, `e2e/multi-org.spec.ts`) cover invitation and sign-in, sign-up with and without the gate, and password reset. They don't cover impersonation or admin actions: check those by hand or with integration tests.

**Prisma**: after the upgrade `npm run db:generate`, `npm run typecheck`, `npm run test:integration:all`. Check that `npx prisma migrate dev` creates no empty or unexpected migration.

- Look in the changelog for a new operation, above all a new nested write (like `connectOrCreate`). The archive filter knows the operations by name (`src/shared/lib/archive/archive-filter.ts` and `src/shared/lib/archive/archive-writes.ts`), so a new one passes through without a filter or a refusal. `src/shared/lib/archive/__tests__/archive-filter-writes.test.ts` lists them by the types of Prisma, so `npm run typecheck` fails there on a new one: decide what the filter does with it, do not only add it to the list. Send the fix to the `webamigos/gatojs` repo.
- The tenant guard and the archive filter read the internal fields `_runtimeDataModel` and `_engineConfig.inlineSchema` of the client. When one is missing, the app stops at start.

## Next.js

- Upgrade with the codemod: `npx --yes @next/codemod@latest upgrade <version>`, then review the diff.
- `next dev` started by an agent may append a block to `AGENTS.md`. Don't commit it: `git restore AGENTS.md`.
- e2e run on the standalone server (`node .next/standalone/server.js`), so build changes show up only there.

## GatoJS or project

- **In a project:** the upgrade is a local change. No tool carries fixes from GatoJS into an existing project. If the upgrade needs a code fix that would help other projects, send it as a PR to the `webamigos/gatojs` repo.
- **In GatoJS:** every dependency has an owner in a `gato/modules/<x>.json` manifest. Change the version in `package.json` (with the lockfile) and in the owner's manifest in the same section, bump the module `version`, run `npx gato state sync`. The ownership test in the CLI gate stops a forgotten manifest. Details: https://docs.gatojs.com/contributing/kit-repository.

## Report

Version before and after, breaking changes from the changelog and what was done about them, results of `verify`, integration tests and e2e (or explicitly "e2e not run"), the `npm audit` result.
