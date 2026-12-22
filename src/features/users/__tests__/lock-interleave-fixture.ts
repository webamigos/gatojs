import { vi } from "vitest";
import { prisma } from "@/shared/lib/prisma";

export type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export async function backendPid(tx: Tx): Promise<number> {
  const [row] = await tx.$queryRaw<{ pid: number }[]>`
    SELECT pg_backend_pid() AS pid`;
  return row?.pid ?? 0;
}

export async function pidsBlockedBy(pid: number): Promise<number[]> {
  const rows = await prisma.$queryRaw<{ pid: number }[]>`
    SELECT pid
      FROM pg_stat_activity
     WHERE datname = current_database()
       AND ${pid}::int = ANY(pg_blocking_pids(pid))`;
  return rows.map((row) => row.pid);
}

export async function firstPidBlockedBy(pid: number): Promise<number> {
  return vi.waitFor(
    async () => {
      const [blocked] = await pidsBlockedBy(pid);
      if (blocked === undefined) {
        throw new Error(`nothing waits for backend ${pid}`);
      }
      return blocked;
    },
    { timeout: 10_000, interval: 20 },
  );
}

export async function interleaveWhileHolding(
  hold: (tx: Tx) => Promise<unknown>,
  first: () => Promise<unknown>,
  second: () => Promise<unknown>,
): Promise<[unknown, unknown]> {
  const running: Promise<unknown>[] = [];
  try {
    await prisma.$transaction(
      async (tx) => {
        const pid = await backendPid(tx);
        await hold(tx);
        running.push(first());
        const firstPid = await firstPidBlockedBy(pid);
        running.push(second());
        await firstPidBlockedBy(firstPid);
      },
      { timeout: 30_000, maxWait: 30_000 },
    );
  } catch (error) {
    await Promise.allSettled(running);
    throw error;
  }
  await Promise.allSettled(running);
  const [firstResult, secondResult] = await Promise.all(running);
  return [firstResult, secondResult];
}

// WHY: both sides write or lock the held member row, so holding it keeps the first one in
// the middle of its work until the second one waits for the first.
export async function interleave(
  held: { userId: string; organizationId: string },
  first: () => Promise<unknown>,
  second: () => Promise<unknown>,
): Promise<[unknown, unknown]> {
  return interleaveWhileHolding(
    (tx) => tx.$queryRaw`
      SELECT id FROM members
       WHERE user_id = ${held.userId}::uuid
         AND organization_id = ${held.organizationId}::uuid
         FOR UPDATE`,
    first,
    second,
  );
}

export async function untilWaitingOrSettled(
  started: Promise<unknown>,
): Promise<"waiting" | "settled"> {
  let settled = false;
  const markSettled = () => {
    settled = true;
  };
  started.then(markSettled, markSettled);
  return vi.waitFor(
    async () => {
      const [row] = await prisma.$queryRaw<{ waiting: number }[]>`
        SELECT count(*)::int AS waiting
          FROM pg_stat_activity
         WHERE datname = current_database()
           AND cardinality(pg_blocking_pids(pid)) > 0`;
      if (settled) {
        return "settled";
      }
      if ((row?.waiting ?? 0) === 0) {
        throw new Error("the second writer has not reached a lock");
      }
      return "waiting";
    },
    { timeout: 10_000, interval: 20 },
  );
}
