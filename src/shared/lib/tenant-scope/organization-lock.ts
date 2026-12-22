import { isDeepStrictEqual } from "node:util";
import { Prisma } from "@/generated/prisma/client";
import { currentOrganizationScope } from "./organization-scope";
import { readField } from "./organization-scope-model";

const LOCK_OPERATION = "$executeRaw";

interface LockingTransaction {
  $executeRaw(statement: Prisma.Sql): PromiseLike<number>;
}

function lockStatement(name: string, organizationId: string): Prisma.Sql {
  return Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${name}), hashtext(${organizationId}))`;
}

// WHY: the caller's object can carry other SQL than the fields compared here, so the guard runs
// the returned statement. Recognizing one statement leaves no moment in which raw SQL passes.
export function organizationLockIn(
  operation: string,
  args: unknown,
  organizationId: string,
): Prisma.Sql | null {
  const values = readField(args, "values");
  const name: unknown = Array.isArray(values) ? values[0] : undefined;
  if (operation !== LOCK_OPERATION || typeof name !== "string") {
    return null;
  }
  const lock = lockStatement(name, organizationId);
  const isLock =
    isDeepStrictEqual(readField(args, "strings"), lock.strings) &&
    isDeepStrictEqual(values, lock.values);
  return isLock ? lock : null;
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
