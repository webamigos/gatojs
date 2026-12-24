import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { readField } from "@/shared/lib/tenant-scope/organization-scope-check";
import { readScopeDataModel } from "@/shared/lib/tenant-scope/tenant-scope-extension";
import { DomainError } from "@/shared/utils/error-handling";
import type { Numbering } from "../define-numbering";

type DatabaseNames = Readonly<
  Record<
    string,
    {
      dbName?: string | null;
      fields: readonly { name: string; dbName?: string | null }[];
    }
  >
>;

const LONGEST_POSTGRES_NAME = 63;
const UNIQUE_SUFFIX = "_key";

function uniqueIndexOf({ model, field }: Numbering): string {
  const models = readScopeDataModel(prisma) as DatabaseNames;
  const { dbName, fields } = models[model];
  const columnOf = (name: string) =>
    fields.find((candidate) => candidate.name === name)?.dbName ?? name;
  // WHY: Prisma cuts a long default index name in this way, and Postgres reports the cut name.
  return (
    [dbName ?? model, columnOf("organizationId"), columnOf(field)]
      .join("_")
      .slice(0, LONGEST_POSTGRES_NAME - UNIQUE_SUFFIX.length) + UNIQUE_SUFFIX
  );
}

function violatedIndexOf(error: unknown): unknown {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== "P2002"
  ) {
    return undefined;
  }
  return ["driverAdapterError", "cause", "constraint", "index"].reduce<unknown>(
    readField,
    error.meta,
  );
}

export async function withUniqueNumber<T>(
  numbering: Numbering,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (violatedIndexOf(error) !== uniqueIndexOf(numbering)) {
      throw error;
    }
    const code = "numbering.number-taken";
    throw new DomainError(code, { code, cause: error });
  }
}
