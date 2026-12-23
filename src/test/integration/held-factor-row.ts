import { Client } from "pg";
import { pause } from "@/test/integration/pause";

const POLL_MS = 25;
const TIMEOUT_MS = 10_000;

export interface HeldFactorRow {
  waitForBlocked(count: number): Promise<void>;
  release(): Promise<void>;
}

// WHY: reads of the row still work and every write to it waits, so a request that checks a code
// stays unfinished until the test lets it go. Date may be faked, so the timeout uses performance.
export async function holdFactorRow(userId: string): Promise<HeldFactorRow> {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  await client.query("BEGIN");
  const held = await client.query(
    "SELECT id FROM two_factors WHERE user_id = $1 FOR UPDATE",
    [userId],
  );
  if (held.rowCount !== 1) {
    await client.end();
    throw new Error("the user has no two-factor row to hold");
  }
  let released = false;

  async function blocked(): Promise<number> {
    await client.query("SELECT pg_stat_clear_snapshot()");
    const { rows } = await client.query<{ waiting: number }>(
      "SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
    );
    return rows[0]?.waiting ?? 0;
  }

  return {
    async waitForBlocked(count) {
      const deadline = performance.now() + TIMEOUT_MS;
      while (!released && (await blocked()) < count) {
        if (performance.now() > deadline) {
          throw new Error(`fewer than ${count} requests wait for the row`);
        }
        await pause(POLL_MS);
      }
    },
    async release() {
      if (released) {
        return;
      }
      released = true;
      await client.query("COMMIT");
      await client.end();
    },
  };
}
