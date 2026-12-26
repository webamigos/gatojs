# ADR-13: GatoJS commits no migrations; a project commits its own

**Status:** Accepted
**Date:** 2026-10-26 (ignoring by a file only in the GatoJS repository since 2026-10-28)
**Decided by:** the author of the design doc (§5 and §9); the plan 1 executor (rulings R2 and R22); Jakub (plan 2 decision D8: ignore through a nested `.gitignore` instead of a line in the root `.gitignore`)

## Context

A project's database schema depends on the chosen modules: each module adds its own schema file and relations in regions ([ADR-03](03-modules-never-edit-the-core-they-are-seen-through-generated-files-and-regions.md), [ADR-14](14-the-prisma-schema-is-split-into-files-and-the-client-is-generated-into-src-generated-prisma.md)). The sources do not state the reason outright, but from the assembly model a migration history of GatoJS would not fit a project with a different set of modules. In production a project applies migrations with `node_modules/.bin/prisma migrate deploy`, which takes only the migrations committed in the repository.

## Decision

GatoJS ships no `prisma/migrations/` directory and ignores it with `prisma/migrations/.gitignore` (content: `*` and `!.gitignore`). That file is on the `kitOnly` list in `kit/kit.json`, so `wa create` does not copy it and the ignoring works only in the GatoJS repository. Every copy of the GatoJS repository creates its own migration (`npx prisma migrate dev --name init`). A client project commits its migrations.

## Rejected alternatives

None recorded.

## Consequences

- The root `.gitignore` does not ignore `prisma/migrations/`, so in a project migrations reach the repository with no extra steps. Without committed migrations `prisma migrate deploy` has nothing to apply and the production database gets no schema.
- Tests work without committed migrations: the schema is created by `src/test/integration/global-setup.ts` (`prisma db push`) and `e2e/global-setup.ts`, and `.github/workflows/e2e.yml` creates a migration during the run. Before the push, the integration setup creates the Postgres extensions that the `CREATE EXTENSION` statements in `prisma/migrations` name, because `db push` does not run migrations.
- `wa update` does not ship data migrations either; it only suggests `npx prisma migrate dev --name kit-<version>` ([ADR-47](47-update-moves-the-whole-project-to-one-kit-version-with-a-three-way-merge-and-conflicts-in-files.md)). `docs/self-hosting.md` states the same for the self-hosted stack: GatoJS ships no migrations, and `migrate` applies the project's own.

## Enforcement

In the GatoJS repository: the file `prisma/migrations/.gitignore`. In a client project there is no ignoring, because the file is in `kitOnly` and `wa create` does not copy it. That a project commits its migrations: convention only.

## Sources

- [Design doc](../specs/2026-10-26-wa-kit-design.md) §5 and §9; rulings R2 and R22 in the [plan 1 handoff](../notes/2026-10-26-plan-1-handoff.md); [plan 2](../plans/2026-10-27-wa-kit-plan-2-cli.md), decision D8; `kit/kit.json` (`kitOnly`).

## Amendment (`dev:local`, 2026-12-26)

- In a project without migrations and with an empty database, or one that does not exist yet, `npm run dev:local` creates the first migration (`prisma migrate dev --name init`) and asks the person to commit `prisma/migrations`. It used to run `prisma db push`, and the first own `prisma migrate dev` then asked to reset the database.
- A database that already has tables only gets `prisma db push`, and `dev:local` prints the two commands that record its current state as the migration `0_init`. It never runs `migrate dev` or a reset on such a database.
- The GatoJS repository keeps `db push`. `dev:local` recognizes it by the file `gato/gato.json`, which a project never gets.
- Enforcement: `scripts/lib/dev-local/__tests__/schema.test.ts`, `scripts/lib/dev-local/__tests__/run-schema.test.ts` and `scripts/__tests__/dev-local-script.test.ts`.
