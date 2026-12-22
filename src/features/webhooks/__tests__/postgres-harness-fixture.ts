import { Client, type QueryArrayResult } from "pg";
import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";

const DELIVERIES_READ = /^\s*SELECT\b[\s\S]*\bFROM\b[\s\S]*webhook_deliveries/i;
const COUNTED = /^\s*SELECT\s+COUNT\(/i;

let mostDeliveriesRead = 0;

function textOf(query: unknown): string {
  if (typeof query === "string") {
    return query;
  }
  return String((query as { text?: unknown } | null)?.text ?? "");
}

function noteDeliveriesRead(text: string, result: QueryArrayResult): void {
  if (!DELIVERIES_READ.test(text) || !Array.isArray(result.rows)) {
    return;
  }
  const read = COUNTED.test(text)
    ? Number(result.rows[0]?.[0] ?? 0)
    : result.rows.length;
  mostDeliveriesRead = Math.max(mostDeliveriesRead, read);
}

const sendQuery = Client.prototype.query as (...args: unknown[]) => unknown;

function watchedQuery(this: Client, ...args: unknown[]): unknown {
  const running = sendQuery.apply(this, args);
  if (!(running instanceof Promise)) {
    return running;
  }
  return running.then((result: QueryArrayResult) => {
    noteDeliveriesRead(textOf(args[0]), result);
    return result;
  });
}

Object.assign(Client.prototype, { query: watchedQuery });

async function isBlocked(): Promise<boolean> {
  const [state] = await prisma.$queryRaw<{ blocked: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'
    ) AS blocked`;
  return state?.blocked ?? false;
}

async function reset(): Promise<void> {
  await resetDatabase();
  mostDeliveriesRead = 0;
}

export const postgresHarness = {
  store: "Postgres",
  reset,
  isBlocked,
  mostDeliveriesRead: () => mostDeliveriesRead,
};
