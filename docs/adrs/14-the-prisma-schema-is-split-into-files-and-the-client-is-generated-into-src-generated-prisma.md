# ADR-14: The Prisma schema is split into several files; the client is generated into `src/generated/prisma`

**Status:** Accepted
**Date:** 2026-10-26
**Decided by:** the author of the design doc (§9, multi-file schema); the plan 1 executor (ruling R16, client directory)

## Context

A module must add its own models without editing the core schema file ([ADR-03](03-modules-never-edit-the-core-they-are-seen-through-generated-files-and-regions.md)). With a single schema file every module would change the same file.

## Decision

- The schema is split into files in `prisma/schema/`: `base.prisma` (generator and datasource), `auth.prisma`, `organizations.prisma`. A module adds its own file `prisma/schema/<module>.prisma`. `prisma.config.ts` points at the directory (`schema: "prisma/schema"`).
- Back-relations in core models (`User`, `Organization`) go into `wa:relations` regions from the `schemaRelations` field of a manifest.
- The Prisma client (generator `prisma-client`) is built into `src/generated/prisma` (a directory in `.gitignore`) by the `postinstall` script (`prisma generate`), and code imports it from `@/generated/prisma/client`. The connection is created by `src/shared/lib/prisma.ts` through `@prisma/adapter-pg` and a `pg` pool.

## Rejected alternatives

- One schema file, as in the source repositories (design doc §9: splitting the files is part of the work of porting the code).

## Consequences

- After installing dependencies the client is ready. When it is missing (for example after an install with `--ignore-scripts`), run `npm run db:generate`.
- A relation field in a core model is added through a manifest and the generator, not by hand in `auth.prisma` or `organizations.prisma`.

## Enforcement

- Configuration in `prisma.config.ts` and `prisma/schema/base.prisma`; `npm run typecheck` fails without a generated client.
- A manual change to regions: the `verify` job in `.github/workflows/ci.yml` ([ADR-04](04-generated-files-are-committed-and-byte-equal-to-the-generator-output.md)).
- Module models in their own file: convention only.

## Sources

- [Design doc](../specs/2026-10-26-wa-kit-design.md) §4.2, §4.3 and §9; ruling R16 in the [plan 1 handoff](../notes/2026-10-26-plan-1-handoff.md).
