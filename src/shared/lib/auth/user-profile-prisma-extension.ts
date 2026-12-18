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

function relationTarget(
  dataModel: ScopeDataModel,
  model: string,
  key: string,
): string | undefined {
  return dataModel[model]?.fields.find(
    (field) => field.name === key && field.kind === "object",
  )?.type;
}

function assertWrite(
  dataModel: ScopeDataModel,
  model: string,
  data: unknown,
): void {
  if (!isRecord(data)) {
    return;
  }
  if (model === USER_MODEL) {
    assertProfileFields(data);
  }
  for (const [key, value] of Object.entries(data)) {
    const target = relationTarget(dataModel, model, key);
    if (target !== undefined && isRecord(value)) {
      assertNestedWrites(dataModel, target, value);
    }
  }
}

function assertRows(
  dataModel: ScopeDataModel,
  model: string,
  rows: unknown,
): void {
  for (const row of listOf(rows)) {
    assertWrite(dataModel, model, row);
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
  dataModel: ScopeDataModel,
  model: string,
  relationWrite: Record<string, unknown>,
): void {
  for (const [operation, payload] of Object.entries(relationWrite)) {
    const payloadsOf = NESTED_PAYLOADS.get(operation);
    if (payloadsOf === undefined) {
      continue;
    }
    for (const entry of listOf(payload)) {
      assertRows(dataModel, model, payloadsOf(entry));
    }
  }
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
  dataModel: ScopeDataModel,
  model: string,
  operation: string,
  args: unknown,
): void {
  const payloadsOf = WRITE_PAYLOADS.get(operation);
  if (payloadsOf !== undefined && isRecord(args)) {
    assertRows(dataModel, model, payloadsOf(args));
  }
}

export const userProfileExtension = Prisma.defineExtension((client) => {
  const dataModel = readScopeDataModel(client);
  return client.$extends({
    name: "user-profile-rules",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          assertModelWrite(dataModel, model, operation, args);
          return query(args);
        },
      },
    },
  });
});
