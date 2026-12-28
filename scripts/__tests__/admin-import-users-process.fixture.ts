import { spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import { Client } from "pg";
import { expect, vi } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const LOCK_KEY = 4711;
const REACHED_WITHIN_MS = 40_000;
const PRINTED_WITHIN_MS = 20_000;

export interface PausedWrite {
  reached(): Promise<void>;
  goOn(): Promise<void>;
  remove(): Promise<void>;
}

// WHY: a trigger that waits for a lock of the test stops the import in the middle of one known
// person, in a real database and also in another process, without a sleep.
export async function pauseWriteFor(
  table: "members" | "audit_logs",
  column: "user_id" | "entity_id",
  id: string,
): Promise<PausedWrite> {
  const holder = new Client({ connectionString: process.env.DATABASE_URL });
  await holder.connect();
  await holder.query("DROP FUNCTION IF EXISTS pause_import() CASCADE");
  await holder.query(`
    CREATE FUNCTION pause_import() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.${column}::text = '${id}' THEN
        PERFORM pg_advisory_xact_lock(${LOCK_KEY});
      END IF;
      RETURN NEW;
    END $$`);
  await holder.query(`
    CREATE TRIGGER pause_import BEFORE INSERT ON ${table}
    FOR EACH ROW EXECUTE FUNCTION pause_import()`);
  await holder.query(`SELECT pg_advisory_lock(${LOCK_KEY})`);

  return {
    reached: () =>
      vi.waitFor(
        async () => {
          const { rows } = await holder.query(
            `SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
              AND objid = ${LOCK_KEY}
              AND database = (SELECT oid FROM pg_database
                WHERE datname = current_database())`,
          );
          expect(rows).toHaveLength(1);
        },
        { timeout: REACHED_WITHIN_MS, interval: 50 },
      ),
    goOn: async () => {
      await holder.query(`SELECT pg_advisory_unlock(${LOCK_KEY})`);
    },
    remove: async () => {
      await holder.query(`SELECT pg_advisory_unlock_all()`);
      await holder.query("DROP FUNCTION IF EXISTS pause_import() CASCADE");
      await holder.end();
    },
  };
}

export function startImportProcess(argv: readonly string[]) {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "scripts/admin-import-users.ts", ...argv],
    {
      cwd: REPO_ROOT,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NO_COLOR: "1" },
    },
  );
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (text: string) => {
      output += text;
    });
  }
  const closed = once(child, "close") as Promise<[number | null]>;
  const printed = (pattern: RegExp) =>
    new Promise<void>((resolve, reject) => {
      const settle = (error?: Error) => {
        clearTimeout(timer);
        child.stdout.off("data", check);
        child.stderr.off("data", check);
        if (error) {
          reject(error);
          return;
        }
        resolve();
      };
      const fail = (reason: string) =>
        settle(
          new Error(`The import ${reason} ${pattern}. Its output:\n${output}`),
        );
      const check = () => {
        if (pattern.test(output)) {
          settle();
        }
      };
      const timer = setTimeout(
        () => fail(`had ${PRINTED_WITHIN_MS} ms and did not print`),
        PRINTED_WITHIN_MS,
      );
      child.stdout.on("data", check);
      child.stderr.on("data", check);
      check();
      void closed.then(() => fail("ended before it printed"));
    });
  return {
    printed,
    signal: (name: "SIGINT" | "SIGTERM") => child.kill(name),
    stop: async () => {
      child.kill("SIGKILL");
      await closed;
    },
    finished: async () => {
      const [exitCode] = await closed;
      return { exitCode, output };
    },
  };
}
