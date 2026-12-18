import { Prisma } from "@/generated/prisma/client";
import {
  isRecord,
  readField,
  type ScopeDataModel,
} from "@/shared/lib/tenant-scope/organization-scope-check";
import { readScopeDataModel } from "@/shared/lib/tenant-scope/tenant-scope-extension";
import { profileProblems } from "./user-profile-rules";

const USER_MODEL = "User";
const PROFILE_FIELDS = ["name", "image"] as const;

type ProfileField = (typeof PROFILE_FIELDS)[number];

export class UserProfileRuleError extends Error {
  name = "UserProfileRuleError";

  constructor(field: ProfileField) {
    super(`user.${field} breaks the profile rules`);
  }
}

function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}

function writtenValue(value: unknown): unknown {
  return isRecord(value) && "set" in value ? value.set : value;
}

function assertProfileFields(data: Record<string, unknown>): void {
  for (const field of PROFILE_FIELDS) {
    if (profileProblems({ [field]: writtenValue(data[field]) }).length > 0) {
      throw new UserProfileRuleError(field);
    }
  }
}

type Relations = readonly (readonly [field: string, target: string])[];

type RelationIndex = Readonly<Record<string, { relations: Relations }>>;

function relationIndexOf(dataModel: ScopeDataModel): RelationIndex {
  return Object.fromEntries(
    Object.entries(dataModel).map(([model, { fields }]) => [
      model,
      {
        relations: fields
          .filter((field) => field.kind === "object")
          .map((field) => [field.name, field.type] as const),
      },
    ]),
  );
}

function assertWrite(
  index: RelationIndex,
  model: string,
  relations: Relations,
  data: unknown,
): void {
  if (!isRecord(data)) {
    return;
  }
  if (model === USER_MODEL) {
    assertProfileFields(data);
  }
  for (const [field, target] of relations) {
    const value = data[field];
    if (isRecord(value)) {
      assertNestedWrites(index, target, value);
    }
  }
}

function assertRows(index: RelationIndex, model: string, rows: unknown): void {
  const { relations } = index[model];
  for (const row of listOf(rows)) {
    assertWrite(index, model, relations, row);
  }
}

type NestedPayloads = (entry: unknown) => unknown[];

// WHY: a to-one nested update takes either { where?, data } or the data itself; checking both
// shapes leaves no unchecked field, and the keys "where"/"data" are not fields of a model.
const NESTED_PAYLOADS = new Map<string, NestedPayloads>([
  ["create", (entry) => [entry]],
  ["createMany", (entry) => listOf(readField(entry, "data"))],
  ["update", (entry) => [entry, readField(entry, "data")]],
  ["updateMany", (entry) => [readField(entry, "data")]],
  [
    "upsert",
    (entry) => [readField(entry, "create"), readField(entry, "update")],
  ],
  ["connectOrCreate", (entry) => [readField(entry, "create")]],
]);

function assertNestedWrites(
  index: RelationIndex,
  model: string,
  relationWrite: Record<string, unknown>,
): void {
  const rows = Object.entries(relationWrite)
    .filter(([operation]) => NESTED_PAYLOADS.has(operation))
    .flatMap(([operation, payload]) =>
      listOf(payload).flatMap(NESTED_PAYLOADS.get(operation)!),
    );
  assertRows(index, model, rows);
}

type WritePayloads = (args: Record<string, unknown>) => unknown[];

const WRITE_PAYLOADS = new Map<string, WritePayloads>([
  ["create", (args) => [args.data]],
  ["createMany", (args) => listOf(args.data)],
  ["createManyAndReturn", (args) => listOf(args.data)],
  ["update", (args) => [args.data]],
  ["updateMany", (args) => [args.data]],
  ["updateManyAndReturn", (args) => [args.data]],
  ["upsert", (args) => [args.create, args.update]],
]);

function assertModelWrite(
  index: RelationIndex,
  model: string,
  operation: string,
  args: unknown,
): void {
  const payloadsOf = WRITE_PAYLOADS.get(operation);
  if (payloadsOf !== undefined && isRecord(args)) {
    assertRows(index, model, payloadsOf(args));
  }
}

export const userProfileExtension = Prisma.defineExtension((client) => {
  const index = relationIndexOf(readScopeDataModel(client));
  return client.$extends({
    name: "user-profile-rules",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          assertModelWrite(index, model, operation, args);
          return query(args);
        },
      },
    },
  });
});
