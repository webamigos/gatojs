import { setTimeout as pause } from "node:timers/promises";
import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";

const TIME_TO_REACH_THE_LOCK_MS = 400;

// WHY: the writes of "first" are not committed while the command runs, so a command without
// the lock reads the old rows. With the lock it waits for them.
export async function runWhileUncommitted<T>(
  first: (tx: DataScopeClient) => Promise<void>,
  command: () => Promise<T>,
): Promise<T> {
  const written = Promise.withResolvers<void>();
  const commit = Promise.withResolvers<void>();
  const other = withoutTenantScope("test: another request", () =>
    prisma.$transaction(async (tx) => {
      await first(tx);
      written.resolve();
      await commit.promise;
    }),
  );
  await Promise.race([written.promise, other]);
  const answer = command();
  await pause(TIME_TO_REACH_THE_LOCK_MS);
  commit.resolve();
  await other;
  return answer;
}
