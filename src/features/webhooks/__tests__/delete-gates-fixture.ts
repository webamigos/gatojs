import { Client } from "pg";
import { vi } from "vitest";
import { prisma } from "@/shared/lib/prisma";

const HELD_GATES = 60;

const GATE_KEYS = {
  beforeStatement: 7201,
  afterStatement: 7202,
  row: 7203,
} as const;

// WHY: a step ends before the statement_timeout of 30 s cancels a statement at a gate, and the
// transaction around the steps outlives a step, so a stuck step reports itself.
const STEP_LIMIT_MS = 25_000;
export const HELD_TRANSACTION_MS = 40_000;

type Gate = keyof typeof GATE_KEYS;

// WHY: the pool sets its own statement_timeout, and a real one depends on the speed of the machine.
// The trigger cancels a statement as Postgres does once it removes more than 5000 deliveries,
// also when the statement is the cascade of another delete.
const WATCH_DELETES = [
  "CREATE TABLE test_delivery_deletes (id serial PRIMARY KEY, removed int, enabled boolean)",
  "CREATE TABLE test_delivery_delete_failure (at_statement int)",
  "CREATE SEQUENCE test_delivery_delete_statements",
  "CREATE SEQUENCE test_delivery_delete_starts",
  `CREATE FUNCTION test_gate_delivery_statement() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE
    statement_number int;
  BEGIN
    IF pg_trigger_depth() > 1 THEN
      RETURN NULL;
    END IF;
    statement_number := nextval('test_delivery_delete_starts');
    PERFORM set_config('test.delete_statement', statement_number::text, true);
    PERFORM pg_advisory_xact_lock_shared(${GATE_KEYS.beforeStatement}, statement_number);
    RETURN NULL;
  END $$`,
  `CREATE FUNCTION test_gate_delivery_row() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    PERFORM pg_advisory_xact_lock_shared(${GATE_KEYS.row}, 1);
    RETURN OLD;
  END $$`,
  `CREATE FUNCTION test_watch_delivery_deletes() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE
    statement_number int;
    removed_rows int;
    is_enabled boolean;
  BEGIN
    statement_number := nullif(current_setting('test.delete_statement', true), '')::int;
    IF statement_number IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock_shared(${GATE_KEYS.afterStatement}, statement_number);
    END IF;
    SELECT count(*) INTO removed_rows FROM removed;
    IF removed_rows = 0 THEN
      RETURN NULL;
    END IF;
    IF removed_rows > 5000 THEN
      RAISE EXCEPTION 'canceling statement due to statement timeout' USING ERRCODE = '57014';
    END IF;
    IF nextval('test_delivery_delete_statements') = (SELECT at_statement FROM test_delivery_delete_failure) THEN
      RAISE EXCEPTION 'the batch failed';
    END IF;
    SELECT bool_or(enabled) INTO is_enabled FROM webhook_endpoints
      WHERE id IN (SELECT endpoint_id FROM removed);
    INSERT INTO test_delivery_deletes (removed, enabled) VALUES (removed_rows, is_enabled);
    RETURN NULL;
  END $$`,
  `CREATE TRIGGER test_gate_delivery_statement BEFORE DELETE ON webhook_deliveries
    FOR EACH STATEMENT EXECUTE FUNCTION test_gate_delivery_statement()`,
  `CREATE TRIGGER test_gate_delivery_row BEFORE DELETE ON webhook_deliveries
    FOR EACH ROW EXECUTE FUNCTION test_gate_delivery_row()`,
  `CREATE TRIGGER test_watch_delivery_deletes AFTER DELETE ON webhook_deliveries
    REFERENCING OLD TABLE AS removed
    FOR EACH STATEMENT EXECUTE FUNCTION test_watch_delivery_deletes()`,
];
const STOP_WATCHING = [
  "DROP TRIGGER IF EXISTS test_watch_delivery_deletes ON webhook_deliveries",
  "DROP TRIGGER IF EXISTS test_gate_delivery_row ON webhook_deliveries",
  "DROP TRIGGER IF EXISTS test_gate_delivery_statement ON webhook_deliveries",
  "DROP FUNCTION IF EXISTS test_watch_delivery_deletes()",
  "DROP FUNCTION IF EXISTS test_gate_delivery_row()",
  "DROP FUNCTION IF EXISTS test_gate_delivery_statement()",
  "DROP TABLE IF EXISTS test_delivery_deletes, test_delivery_delete_failure",
  "DROP SEQUENCE IF EXISTS test_delivery_delete_statements, test_delivery_delete_starts",
];

async function runStatements(statements: readonly string[]): Promise<void> {
  for (const statement of statements) {
    await prisma.$executeRawUnsafe(statement);
  }
}

export async function watchDeletes(): Promise<void> {
  await runStatements(STOP_WATCHING);
  await runStatements(WATCH_DELETES);
}

export function stopWatchingDeletes(): Promise<void> {
  return runStatements(STOP_WATCHING);
}

export function forgetDeletes(): Promise<void> {
  return runStatements([
    "TRUNCATE test_delivery_deletes, test_delivery_delete_failure",
    "ALTER SEQUENCE test_delivery_delete_statements RESTART",
    "ALTER SEQUENCE test_delivery_delete_starts RESTART",
  ]);
}

export async function failDeleteStatement(number: number): Promise<void> {
  await prisma.$executeRawUnsafe(
    "INSERT INTO test_delivery_delete_failure VALUES ($1::int)",
    number,
  );
}

export function removedByStatement(): Promise<
  { removed: number; enabled: boolean | null }[]
> {
  return prisma.$queryRawUnsafe(
    "SELECT removed, enabled FROM test_delivery_deletes ORDER BY id",
  );
}

export interface Running<T> {
  settled: () => boolean;
  result: Promise<PromiseSettledResult<T>>;
}

export function watched<T>(work: Promise<T>): Running<T> {
  let hasSettled = false;
  const result = Promise.allSettled([work]).then(([outcome]) => {
    hasSettled = true;
    return outcome;
  });
  return { settled: () => hasSettled, result };
}

// WHY: the gates belong to a connection of their own, so waiting work can't starve the test.
export async function openGates() {
  const control = new Client({ connectionString: process.env.DATABASE_URL });
  await control.connect();

  async function hold(gate: Gate, from = 1, to = from): Promise<void> {
    await control.query(
      "SELECT pg_advisory_lock($1::int, number) FROM generate_series($2::int, $3::int) AS number",
      [GATE_KEYS[gate], from, to],
    );
  }

  async function release(gate: Gate, number = 1): Promise<void> {
    const { rows } = await control.query<{ released: boolean }>(
      "SELECT pg_advisory_unlock($1::int, $2::int) AS released",
      [GATE_KEYS[gate], number],
    );
    if (rows[0]?.released !== true) {
      throw new Error(`the gate ${gate} ${number} was not held`);
    }
  }

  async function waitingSessions(): Promise<number> {
    const { rows } = await control.query<{ waiting: number }>(
      `SELECT count(DISTINCT held.pid)::int AS waiting FROM pg_locks AS held
      JOIN pg_stat_activity AS activity ON activity.pid = held.pid
      WHERE NOT held.granted AND activity.datname = current_database()`,
    );
    return rows[0]?.waiting ?? 0;
  }

  async function sessionsBlockedBy(processId: number): Promise<number> {
    const { rows } = await control.query<{ blocked: number }>(
      `SELECT count(*)::int AS blocked FROM pg_stat_activity
      WHERE datname = current_database() AND $1::int = ANY(pg_blocking_pids(pid))`,
      [processId],
    );
    return rows[0]?.blocked ?? 0;
  }

  async function untilAllWait(
    works: Running<unknown>[],
    isEnough: () => boolean = () => false,
  ): Promise<void> {
    await vi.waitFor(
      async () => {
        if (isEnough()) {
          return;
        }
        const unsettled = works.filter(({ settled }) => !settled()).length;
        if ((await waitingSessions()) !== unsettled) {
          throw new Error("some work still runs");
        }
      },
      { timeout: STEP_LIMIT_MS, interval: 10 },
    );
  }

  async function stepThrough(
    works: Running<unknown>[],
    from: number,
  ): Promise<void> {
    for (let number = from; number <= HELD_GATES; number += 1) {
      await untilAllWait(works);
      await release("beforeStatement", number);
    }
  }

  return {
    hold,
    holdStatementsFrom: (from: number) =>
      hold("beforeStatement", from, HELD_GATES),
    release,
    sessionsBlockedBy,
    untilAllWait,
    stepThrough,
    close: () => control.end(),
  };
}

export type Gates = Awaited<ReturnType<typeof openGates>>;
