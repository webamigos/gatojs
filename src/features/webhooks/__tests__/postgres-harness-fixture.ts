import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";

async function isBlocked(): Promise<boolean> {
  const [state] = await prisma.$queryRaw<{ blocked: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'
    ) AS blocked`;
  return state?.blocked ?? false;
}

export const postgresHarness = {
  store: "Postgres",
  reset: resetDatabase,
  isBlocked,
};
