import type { Prisma } from "@/generated/prisma/client";

export interface TakenLock {
  sql: string;
  values: unknown[];
}

export const RECORD_LOCK_SQL =
  "SELECT pg_advisory_xact_lock(hashtext(?), hashtext(?))";

export function recordingLock(onLock: () => void = () => undefined) {
  const taken: TakenLock[] = [];
  return {
    taken,
    $executeRaw: async (statement: Prisma.Sql): Promise<number> => {
      taken.push({ sql: statement.sql, values: [...statement.values] });
      onLock();
      return 1;
    },
  };
}
