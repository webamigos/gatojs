import { isDeepStrictEqual } from "node:util";
import { Prisma } from "@/generated/prisma/client";
import { currentOrganizationScope } from "./organization-scope";
import { readField } from "./organization-scope-check";

const LOCK_OPERATION = "$executeRaw";

interface LockingTransaction {
  $executeRaw(statement: Prisma.Sql): PromiseLike<number>;
}

function lockStatement(name: string, organizationId: string): Prisma.Sql {
  return Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${name}), hashtext(${organizationId}))`;
}

// WHY: the guard recognizes the statement by its exact text and organization instead of opening
// for a while, so there is no moment and no context in which other raw SQL would pass.
export function isOrganizationLock(
  operation: string,
  args: unknown,
  organizationId: string,
): boolean {
  const values = readField(args, "values");
  const name: unknown = Array.isArray(values) ? values[0] : undefined;
  if (operation !== LOCK_OPERATION || typeof name !== "string") {
    return false;
  }
  const expected = lockStatement(name, organizationId);
  return (
    isDeepStrictEqual(readField(args, "strings"), expected.strings) &&
    isDeepStrictEqual(values, expected.values)
  );
}

export async function lockForOrganization(
  tx: LockingTransaction,
  organizationId: string,
  name: string,
): Promise<void> {
  const scope = currentOrganizationScope();
  if (scope !== undefined && scope !== organizationId) {
    throw new Error(
      "lockForOrganization cannot lock another organization inside an organization job",
    );
  }
  await tx.$executeRaw(lockStatement(name, organizationId));
}
