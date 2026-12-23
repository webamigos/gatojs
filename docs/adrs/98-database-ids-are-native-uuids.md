# ADR-98: Database ids are native uuids

**Status:** Accepted
**Date:** 2026-12-16
**Decided by:** an agent with the owner (spec D1 to D8)

## Context

Ids came in two shapes. Six GatoJS tables used `@default(uuid()) @db.Uuid`, and the eight core tables that better-auth also writes used `@default(cuid())` on `text`, while better-auth filled them with its own 32-character string. Every `organizationId` and `userId` foreign key was `text`. Two shapes meant two validation rules, text keys that are larger and unordered, and no single place that says what an id looks like.

## Decision

Every primary key and every foreign key is a native Postgres `uuid` column.

- GatoJS tables (`OrganizationModuleSetup`, `ApiKey`, `AuditLog`, `OrganizationDataKey`, `JobOutbox`, `JobOrganizationSlot`, `Upload` and every project module): `id String @id @default(uuid(7)) @db.Uuid`. UUIDv7 is time-ordered, so inserts stay close together in the index.
- The seven tables better-auth writes (`User`, `Session`, `Account`, `Verification`, `Organization`, `Member`, `Invitation`): `@default(uuid(4)) @db.Uuid`. `betterAuth({ advanced: { database: { generateId: "uuid" } } })` in `src/shared/lib/auth/index.ts` leaves the id to the Prisma default, and better-auth's own ids that are not stored (the synthetic user of a duplicate sign-up) are v4, so a v7 user id would tell the two answers apart. Deterministic verification ids stay UUID-shaped and fit the column.
- Every foreign key is `@db.Uuid`, including `Session.activeOrganizationId`, `Session.impersonatedBy` and `AuditLog.impersonatedBy`. `AuditLog.entityId`, `AuditLog.credentialId` and `Account.accountId` stay `text` (they hold ids GatoJS does not own).
- `src/shared/lib/ids/` (worker-safe): `newId()` returns a UUIDv7 for raw SQL inserts and code that creates an id itself, `idSchema` is `z.uuid()` that lower-cases the value, and `isId(value)` is the boolean form.
- `testId(label)` in `src/test/ids.ts` returns a deterministic UUID (version 8) from a label, so `testId("org-a")` is the same in every run; a test that asserts an exact id writes the literal.
- A malformed id is rejected before it reaches a `uuid` column. Contracts use `idSchema`, and a failure maps to the command's existing "not found" code. Better-auth endpoints are covered by `src/shared/lib/auth/malformed-id-guard.ts`, called first in `hooks.before`: it answers 400 with code `core.invalid-input` (the message in the request's locale) for the id fields of `/organization/*` (body `organizationId`, `memberId`, `invitationId`, `memberIdOrEmail` without `@`; query `id`, `organizationId`, `userId`) and `/admin/*` (body `userId`, query `id`). `null` and absent values pass. On the accept, reject and get invitation endpoints the id may arrive as a link value (`<id>_<signature>`); `readInvitationLinkValue` takes the id out of it before the check.
- No data migration is shipped. A project created on an earlier version, or a local development, `_test` or `_e2e` database, has `text` ids and must be recreated: `prisma db push` cannot cast `text` to `uuid`. New projects get uuid columns in their `init` migration.

## Rejected alternatives

- `cuid` on `text` everywhere: keeps better-auth's defaults, but leaves two id shapes in the schema and no native key type.
- UUIDv4 everywhere: one rule, but random keys scatter inserts across the index; v7 costs nothing where GatoJS owns the write.
- UUIDv7 everywhere through `generateId: () => newId()`: deterministic verification ids become base64url and fail on a `uuid` column, and better-auth starts to require a verified email for every accepted invitation unless an option is set by hand, while GatoJS also accepts the signed link value.
- ULID: time-ordered, but not a native Postgres type; it would need `text` or a conversion.
- Postgres 18 `uuidv7()` as the column default: needs Postgres 18 in compose, CI, Helm and the self-hosting docs; Postgres 16 is used everywhere.
- A hand-written SQL migration for existing data: there is no project with data to keep, and it would be untested text.

## Consequences

- A new model declares `id String @id @default(uuid(7)) @db.Uuid` and every foreign key `@db.Uuid`; a raw SQL insert passes `newId()`.
- A raw query that compares an id column with text casts one side (`ANY(${ids}::uuid[])`, `organization_id::text`).
- An id from a client goes through `idSchema` or `isId` before a query; a Prisma error on a malformed id is a missing check.
- Tests use `testId(...)` instead of literals such as `"org-a"`; a `"user-1"` fails the column.
- A better-auth upgrade must keep `generateId: "uuid"` (see `gato-upgrade-dependency`).
- Projects on an earlier GatoJS version have no upgrade path for existing data.

## Enforcement

`src/__tests__/architecture/prisma-ids-are-native-uuids.test.ts` (parser in `src/test/prisma-schema-ids.ts`) reads every `prisma/schema/*.prisma` file, project modules included, and fails with the file, model and field. Behaviors of the helpers and the guard are covered by unit and integration tests next to `src/shared/lib/ids/` and `src/shared/lib/auth/`.

## Sources

- Spec `docs/specs/2026-12-15-uuid-ids.md` (D1 to D8), plan `docs/plans/2026-12-15-uuid-ids.md`.
