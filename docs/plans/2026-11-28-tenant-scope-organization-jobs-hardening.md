# Task 4b: harden the organization job scope (core, critical)

**Branch:** `feat/tenant-scope-organization-jobs` (PR #144, on top of Task 4) · **Files:** `src/shared/lib/tenant-scope/`
(`tenant-scope.ts`, `tenant-scope-extension.ts`), `docs/03-dane-i-organizacje.md`.

An independent review found that `runInOrganizationScope` only checks models with an `organizationId` column and only
the top-level `where`/`data`. All five findings were verified against the code:

1. `Organization` has no `organizationId`, so `organization.delete({ where: { id: other } })`,
   `organization.update({ where: { id: other }, data: { auditLogs: { deleteMany: {} } } })` and
   `organization.findMany({ include: { apiKeys: true } })` pass inside a scope.
2. `User`/`Session`/`Account` have no column either, and `isPayloadWithin` only looks at keys named `organizationId` and
   `organization`, so `user.update({ data: { members: { deleteMany: {} } } })`,
   `auditLog.update({ where: { organizationId: O, id }, data: { user: { update: { members: { deleteMany: {} } } } } })`
   and `organization.update({ where: { id: O }, data: { members: { connect: { id: memberOfOtherOrg } } } })` pass.
3. `include`/`select` are never inspected:
   `auditLog.findMany({ where: { organizationId: O }, include: { user: { include: { members: { include: { organization: true } } } } } })`
   returns other organizations.
4. `$queryRaw`/`$executeRaw` (and the `Unsafe` variants) do not go through `$allModels`, so they run unchecked.
5. `isPayloadWithin` walks Json values, so `auditLog.create({ data: { organizationId: O, oldData: { organizationId: "org-b" } } })`
   is a false positive.

## Design

The in-scope check becomes model aware. It reads the Prisma runtime data model (`client._runtimeDataModel`, shape
`{ models: { [model]: { fields: [{ name, kind: "scalar" | "object" | "enum", type }] } } }`); the `prisma-client`
generator exports no public DMMF.

New and changed signatures:

```ts
// tenant-scope.ts
export interface ScopeField { name: string; kind: string; type: string }
export type ScopeDataModel = Readonly<Record<string, { fields: readonly ScopeField[] }>>;
export const SCOPE_WRITABLE_IDENTITY_MODELS: readonly string[]; // [] for now
export function isModelQueryWithinOrganization(
  dataModel: ScopeDataModel, model: string, operation: string, args: unknown, organizationId: string,
): boolean;
// isWithinOrganization(operation, args, organizationId) keeps its current behaviour (model-less fallback).

// tenant-scope-extension.ts
export function readScopeDataModel(client: unknown): ScopeDataModel; // throws Error when the client has none
export async function guardTenantQuery<T>(params, isScoped?, hasOrganization?, dataModel?: ScopeDataModel): Promise<T>;
export async function guardRawQuery<T>(operation: string, args: unknown, query: (args: unknown) => Promise<T>): Promise<T>;
export const tenantScopeExtension; // Prisma.defineExtension((client) => client.$extends({...})), reads the data model once
```

- Inside a scope `guardTenantQuery` uses only `dataModel` (`hasOrganization` keeps its meaning outside a scope). Without a
  `dataModel` inside a scope it fails closed: `TenantScopeError` `"<model>.<op> outside job organization"`.
- Outside a scope nothing changes.
- Every violation keeps the message `"<lowercased top-level model>.<operation> outside job organization"`, except raw SQL:
  `TenantScopeError` with `model: "$raw"`, `operation: "<raw op>"`, message `"<raw op> is not allowed in an organization job"`.

Terms (scope `O`): *org model* = a model with a scalar `organizationId` (includes `Member`, `Invitation`); *identity
model* = `User`, `Session`, `Account`; *pinned where* = the existing `isWherePinnedTo` (a string, `equals` or a
non-empty `in` of only `O`, compound unique selector, `AND` any, `OR` all); for `Organization` the same rules apply to
`id`.

## Zachowania (behaviours)

Fixture: the real data model (or a literal subset with `Organization`, `Member`, `AuditLog` incl. Json `oldData`/`newData`,
`User`, `Session`, `Account`, `ApiKey`). Scope `"org-a"`; `"org-b"` is another organization.

### 1. Organization row pinned

- pass: `organization.findUnique({ where: { id: "org-a" } })`, `findMany({ where: { id: { equals: "org-a" } } })`,
  `count({ where: { id: { in: ["org-a"] } } })`, `update({ where: { id: "org-a" }, data: { name: "n" } })`,
  `findFirst({ where: { AND: [{ id: "org-a" }, { slug: "s" }] } })`.
- throw `organization.<op> outside job organization`: `delete({ where: { id: "org-b" } })`, `findMany({})`,
  `findMany({ where: { slug: "s" } })`, `count({})`, `aggregate({})`, `groupBy({ by: ["id"] })`,
  `findMany({ where: { id: { in: ["org-a", "org-b"] } } })`, `findMany({ where: { id: { not: "org-b" } } })`,
  `update({ where: { id: "org-b" }, data: { auditLogs: { deleteMany: {} } } })`,
  `update({ where: { id: "org-a" }, data: { id: "org-b" } })`, `create({ data: { name, slug } })`,
  `createMany`, `upsert({ where: { id: "org-a" }, create: {...}, update: {} })`.
- `organization.findMany({ include: { apiKeys: true } })` throws; `findUnique({ where: { id: "org-a" }, include: { apiKeys: true, members: true } })`
  passes (children of the pinned organization row).

### 2. Identity models and nested writes

- `user.update`, `user.create`, `user.delete`, `user.deleteMany`, `user.updateMany`, `user.upsert`, `session.update`
  (incl. `data: { activeOrganizationId: "org-b" }`), `session.create`, `account.update` → throw
  (`user.update outside job organization`, ...). `user.findUnique({ where: { id: "u" }, select: { name: true } })` passes.
- nested ops into an identity model: only `connect`/`disconnect` pass
  (`auditLog.create({ data: { organizationId: "org-a", action, entityType, user: { connect: { id: "u" } } } })` passes);
  `auditLog.update({ where: { organizationId: "org-a", id: "x" }, data: { user: { update: { members: { deleteMany: {} } } } } })`,
  `... user: { create: {...} }`, `user: { connectOrCreate }`, `user: { upsert }`, `user: { delete: true }` throw.
- nested ops into an org model need a pinned where at any depth:
  `organization.update({ where: { id: "org-a" }, data: { auditLogs: { deleteMany: {} } } })` throws;
  `... auditLogs: { deleteMany: { organizationId: "org-a" } }` passes;
  `members: { connect: { id: "m-b" } }` throws, `members: { connect: { id: "m", organizationId: "org-a" } }` passes;
  same for `set`, `disconnect`, `delete` (an object or an array; every entry pinned), `updateMany` (`{ where, data }`),
  `update` (`{ where, data }`; without `where` it throws), `upsert` (`{ where, create, update }`), `connectOrCreate`
  (`{ where, create }`); `deleteMany: [{ organizationId: "org-a" }, {}]` throws; `disconnect: true`/`delete: true` throw.
- nested `create`/`createMany: { data }`/`connectOrCreate.create`/`upsert.create` into an org model: every entry needs
  `organizationId: "org-a"` (an entry without it throws, even under a pinned `Organization` parent — fail closed).
- nested relation to `Organization`: only `{ connect: { id: "org-a" } }` (unchanged).
- an unknown operation key inside a nested relation write throws.

### 3. include / select

- `auditLog.findMany({ where: { organizationId: "org-a" }, include: { user: { include: { members: { include: { organization: true } } } } } })` throws.
- `auditLog.findMany({ where: { organizationId: "org-a" }, include: { organization: true } })` passes;
  `include: { user: true }` passes; `select: { id: true, user: { select: { name: true } } }` passes.
- `user.findUnique({ where: { id: "u" }, include: { members: true } })` throws;
  `include: { members: { where: { organizationId: "org-a" }, include: { organization: true } } }` passes.
- `member.findMany({ where: { organizationId: "org-a" }, include: { user: { include: { invitations: true } } } })` throws.
- `select` follows the same rules as `include` (`select: { members: true }` from a user throws; `select: { members: { where: { organizationId: "org-a" } } }` passes).
- `organization` reached from an unpinned row (e.g. `session.findMany({ select: { user: { select: { members: { select: { organization: true } } } } } })`) throws.
- `_count`: `user.findUnique({ where: { id: "u" }, select: { _count: { select: { members: true } } } })` throws,
  `_count: true` on a user throws; on a pinned organization `_count: { select: { apiKeys: true } }` passes.
- include/select on write operations (e.g. `auditLog.update({ ..., include: { user: { include: { members: true } } } })`) throws.

### 4. Raw SQL

- inside a scope `$queryRaw`, `$executeRaw`, `$queryRawUnsafe`, `$executeRawUnsafe` → `TenantScopeError`
  `{ model: "$raw", operation: "$queryRaw", message: "$queryRaw is not allowed in an organization job" }`, query not called.
- outside a scope the query is called once with the same args object and its result returned
  (`api-key-commands.ts` takes an advisory lock with `$executeRaw`).
- integration: `prisma.$queryRaw\`SELECT 1\`` outside a scope works; inside throws; inside an interactive transaction
  `tx.$executeRaw` inside a scope throws.

### 5. Json fields

- `auditLog.create({ data: { organizationId: "org-a", action: "a", entityType: "e", oldData: { organizationId: "org-b" }, newData: { organization: { connect: { id: "org-b" } } } } })` passes;
  same for `update`/`upsert` data. A non-Json field is still checked (`organizationId: "org-b"` next to them throws).

### Extension and data model

- `readScopeDataModel({ _runtimeDataModel: { models: M } })` returns `M`; `readScopeDataModel({})` and `readScopeDataModel(null)` throw.
- `guardTenantQuery` in a scope without `dataModel` throws; outside a scope without `dataModel` behaves as before.
- integration on the real client (two organizations): findings 1–4 reproduced with real queries throw and leave the other
  organization's rows untouched; A's pinned query still returns only A.

## Mutations to kill

`Organization` treated like a model without a column (no id pin); `id` pin accepting `in` with another id; identity
writes allowed; nested `connect`/`disconnect` allowed for org models without a pin; `deleteMany: {}` accepted; only the
first entry of an array checked; nested create without `organizationId` accepted; include `true` into an org model
accepted from a non-Organization row; include walk not recursing into nested `include`/`select`; `_count` ignored;
raw hook passing inside the scope; raw hook blocking outside the scope; Json skip applied to non-Json fields; missing
data model failing open.

## Known limits (docs/03)

6. Creates that set the organization only through `organization: { connect }` (no scalar `organizationId`) are refused,
   and so are nested creates into org-model relations of `Organization` (Prisma fills the column there) — fail closed.
7. better-auth reads `Member` by `userId` without an organization filter: they throw inside a job.
8. `Session.activeOrganizationId` (and any `User`/`Session`/`Account` write) is refused inside a job.
9. Relation filters in `where` (`user: { members: { some: ... } }`) are not inspected; raw SQL, including advisory locks,
   is not available inside a job.

**Gates:** touched unit + integration tests, lint, typecheck, `wa kit sync` + `generate` + `git diff --exit-code`,
`npm run test:mutation:task` on the changed files, `npm run test:mutation:gate`, `npm run verify`.
