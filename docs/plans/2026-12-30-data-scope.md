# Who sees which record: plan

Date: 2026-12-30 · Status: in progress · Branch `feat/data-scope`

This is task T7 of [the plan for existing apps](2026-12-27-existing-app-import.md), decisions D14 to D16 of [its spec](../specs/2026-12-27-existing-app-import.md). The behaviors 1 to 12 and the mutations listed there hold. This file adds what the code of today needs.

## Checked in the code

| Claim                                                                | Status   | Evidence                                                                                            |
| -------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------- |
| The tenant guard finds `organizationId` inside `AND`                 | verified | `src/shared/lib/tenant-scope/tenant-scope.ts:170`, `organization-scope-check.ts:116`                |
| The archive filter finds `archivedAt` inside `AND`                   | verified | `COMBINATORS` in `src/shared/lib/archive/archive-conditions.ts:11`                                  |
| `can()` throws for an unknown permission, but only when it is called | verified | `src/shared/lib/auth/permissions.ts`; the definition must check it earlier, with `permissionModule` |
| `Upload` is read in seven more files than the list                   | verified | open, read, save, store, delete, the delete command and the cleanup job                             |
| A context of an API key or a job has no `userId`                     | verified | `ApiKeyContext`, `OrganizationJobContext`                                                           |

## Decisions

1. **`own` is any Prisma condition of the model, made from the context.** So a team is `{ team: { members: { some: { userId } } } }`, and a record visible through another one is `{ requests: { some: { createdById: userId } } }`. No separate shapes, no list of teams in the context. `own` is synchronous.
2. **`filters` must contain `organizationId`**, by type. The scope does not add it, because the rule is that each query names it.
3. **The test counts every delegate method except the ones that only create.** `create`, `createMany` and `createManyAndReturn` show nobody a record. The receiver may have any name (`prisma`, `tx`, `database`).
4. **An include or select is found through the Prisma schema**, also nested and inside `_count`.
5. **Exceptions are a list with reasons, by `path#function`.** GatoJS keeps its own in the helper, a project in `data-scope.project.json`. An empty reason and a stale entry fail. `uploads` needs them for its technical reads: the link of a file checks the organization only (D15).
6. **Not found by the test, and documented:** a query built in a helper of another file, a scope that is mentioned and not used, a condition on a relation in `where`, raw SQL.

## Signatures

`src/shared/lib/auth/data-scope.ts`:

```ts
export type PersonContext = Pick<
  OrgContext,
  "userId" | "organizationId" | "userRole" | "orgRole" | "memberRole"
>;

export function defineDataScope<Model extends ScopedModel>(definition: {
  model: Model;
  everyRecord: string;
  own: (context: PersonContext) => WhereOf<Model>;
}): DataScope<Model>;

interface DataScope<Model> {
  readonly model: Model;
  where(
    context: PersonContext,
    filters: WhereOf<Model> & { organizationId: string },
  ): { AND: WhereOf<Model>[] };
  every(reason: string): Record<string, never>;
  assertVisible(
    db: DataScopeClient,
    context: PersonContext,
    id: string,
    filters?: WhereOf<Model>,
  ): Promise<void>;
}
```

- `ScopedModel` is a model with `id` and `organizationId`; `WhereOf<Model>` is its `WhereInput`. `DataScopeClient` is `prisma` or a transaction.
- `where` with the permission: `{ AND: [filters] }`. Without it: `{ AND: [filters, own] }`.
- `where` and `assertVisible` with a missing or empty `userId` throw `DataScopeContextError`: `The data scope of Request needs a person. A job or an API key uses every("<reason>").`
- `every("")` and `every("  ")` throw `DataScopeReasonError`: `every() of the data scope of Request needs a reason.`
- An `own` that returns `undefined`, an empty object, or an object with an `undefined` value at the top level throws `DataScopeConditionError`: `own of the data scope of Request returned no condition.` Prisma drops such a condition, so the person would see everything.
- An unknown `everyRecord` throws `UnknownPermissionError` in `defineDataScope`.
- `assertVisible` throws `DomainError` with the code `core.record-not-found`, also for an id that is not a UUID, without a query. It selects only `id`.

`scripts/lib/architecture/data-scopes.ts`:

```ts
export interface DataScopeSource {
  path: string;
  source: string;
}
export function findDataScopes(
  files: readonly DataScopeSource[],
): { model: string; name: string; path: string }[];
export function findUnscopedUses(
  files: readonly DataScopeSource[],
  prismaSchema: string,
): Finding[];
export const DATA_SCOPE_EXCEPTIONS: Readonly<Record<string, string>>;
```

- `Finding.key` is `<path>#<function>`, the outermost named function, method or constant; one finding for a function and a model. A use outside any function has the key `<path>#<module>`.
- `Finding.message`: `src/features/requests/list.ts#listRequests reads Request without its data scope. Use requestScope.where(...), requestScope.assertVisible(...) or requestScope.every("<reason>").`
- A function passes when it calls `where`, `every` or `assertVisible` of a scope of that model, also under an import alias.
- `runTransition`, `runArchive` and `getStatusHistoryQuery` count as a use of the model of the workflow or archive definition they get, when that definition is found in the files by its name.

## Added after the tests were written

1. `runRestore` and the component `<StatusHistory workflow={...}>` count as a use too, like `runTransition`, `runArchive` and `getStatusHistoryQuery`.
2. `_count: true` in an include or select of a model counts every list relation of that model, so it is a use of each related model with a scope.
3. `DataScopeConditionError` also for an `undefined`, an empty object or an empty list at any depth of `own`. Prisma 7.10.1 drops an empty `OR` inside `AND`, so a person without a team would see every record (checked on Postgres). Allowed, because they match nothing or are a real condition: an empty `in` list, and an empty object under `some`, `none` and `isNot`. Under a negation (`NOT`, `not`, `none`, `isNot`, `every`) nothing empty is allowed, because there it matches everything. The documentation shows `{ teamId: { in: teamIds } }` in place of a list of `OR`.
4. `where` with another `organizationId` in `filters` than in the context throws `DataScopeOrganizationError`: `The filters of the data scope of Request name another organization.` The error does not repeat the id.
5. Exceptions: `readDataScopeExceptions(source)` returns `{ exceptions, problems }`; `findDataScopeProblems({ files, prismaSchema, exceptions, shippedExceptions })` returns `string[]`; the file is `{ "withoutDataScope": { "<path>#<function>": "<reason>" } }`. A stale shipped exception fails only in the GatoJS repository.

## Added after the test review

The review ran conditions on Postgres that pass the check and still match every record.

1. `DataScopeConditionError` also for: an object whose only key is `mode`; an empty text in `contains`, `startsWith` or `endsWith`; any object that is not a plain record, a list or a known value. Known values: `Date`, a typed array or `Buffer`, `Prisma.Decimal`, the three JSON nulls of Prisma and a field reference. So a promise, a function, a `Map` and an instance of a class are refused, whatever is in them.
2. A `defineDataScope` call whose `model` the architecture test cannot read is a problem of its own, not silence: `src/features/requests/scope.ts: write the model of defineDataScope as a string, for example model: "Request". The test cannot read it otherwise.` The test reads through `as const`, `satisfies`, parentheses and `!`, for scopes, workflows and archives. A definition held in a constant of the same file is read too.
3. A result of `where` that is spread, or that stands inside an `OR` list, is a problem: `src/features/requests/list.ts#listRequests spreads requestScope.where(...) or puts it in an OR. Pass the other conditions as filters.`
4. `applyTransition` counts as a use, like `runTransition`.
5. A call without arguments counts only for `findMany`, `findFirst`, `findFirstOrThrow`, `count` and `deleteMany`: Prisma's other methods need one. So `http.request.delete()` is no finding.
6. Limits that stay, written in the skill and the ADR: one scoped call covers its whole function, a delegate taken apart (`const { findMany } = prisma.request`, `prisma[model]`), a relation read with the fluent API, a nested write, an include built by a function.

Details settled after these tests:

- An object with only `mode` is refused as the value of a field. A record level may have a column with this name: the top level of `own`, an entry of `AND`, `OR` and `NOT`, and the value of `is`, `isNot`, `some`, `none` and `every`. So `{ customer: { mode: "x" } }` is refused and `{ customer: { is: { mode: "x" } } }` passes.
- An empty text is also refused in the JSON operators `string_contains`, `string_starts_with` and `string_ends_with`.
- A model in a constant is not read: it is the problem of point 2.
- `data-scope.project.json` cannot excuse the problems of points 2 and 3.
- `applyTransitionWithActor` counts too. The workflow may be any argument of these calls.
- Another object with the name of a model and an argument, such as `cache.request.delete(id)`, stays a finding. The project renames it or writes an exception.

## Tasks

1. Tests (test-writer): `src/shared/lib/auth/__tests__/data-scope.test.ts`, `data-scope.integration.test.ts`, `src/__tests__/architecture/scoped-models-use-their-scope.test.ts`.
2. Code, and `uploadScope` in `src/features/uploads/services/upload-scope.ts` used by `list-uploads-query.ts`.
3. ADR 125, `gato-new-module` ("Who sees which record"), the row in `EXTENSION_POINTS.md` if core surfaces are listed there, AGENTS.md within its budget.
4. Review, mutations, versions (core minor, uploads patch), pull request; then the documentation site.
