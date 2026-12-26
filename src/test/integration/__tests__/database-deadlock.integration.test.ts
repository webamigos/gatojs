import { randomUUID } from "node:crypto";
import { Client } from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { prisma } from "@/shared/lib/prisma";
import { createUser, resetDatabase } from "../database";

let writer: Client;
let observer: Client;

async function connect(): Promise<Client> {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  return client;
}

// WHY: Postgres ends the side that looks for the deadlock first, and it must be the TRUNCATE.
// Setting the time needs a right that a plain owner of the database lacks.
async function looksForDeadlocksLast(client: Client): Promise<void> {
  try {
    await client.query("SET deadlock_timeout = '20s'");
  } catch (error) {
    if ((error as { code?: string }).code !== "42501") {
      throw error;
    }
  }
}

async function untilTheTruncateWaits(): Promise<void> {
  await vi.waitFor(
    async () => {
      const { rowCount } = await observer.query(
        `SELECT 1 FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'
           AND query LIKE 'TRUNCATE%'`,
      );
      expect(rowCount).toBe(1);
    },
    { timeout: 5000, interval: 10 },
  );
}

async function deadlocks(): Promise<number> {
  await observer.query("SELECT pg_stat_clear_snapshot()");
  const { rows } = await observer.query<{ deadlocks: number }>(
    `SELECT deadlocks::int AS deadlocks FROM pg_stat_database
     WHERE datname = current_database()`,
  );
  return rows[0]?.deadlocks ?? 0;
}

function resultOf(work: Promise<void>): Promise<string> {
  return work.then(() => "cleared", String);
}

async function refuseTruncates(
  code: string,
  times: number,
  message = "probe refusal",
): Promise<void> {
  await observer.query(`
    CREATE OR REPLACE FUNCTION refuse_truncate_probe() RETURNS trigger AS $$
    BEGIN
      IF nextval('truncate_probe_tries') <= ${times} THEN
        RAISE EXCEPTION '${message}' USING ERRCODE = '${code}';
      END IF;
      RETURN NULL;
    END $$ LANGUAGE plpgsql`);
  await observer.query(
    `CREATE TRIGGER refuse_truncate_probe BEFORE TRUNCATE ON invitations
     EXECUTE FUNCTION refuse_truncate_probe()`,
  );
}

async function truncateTries(): Promise<number> {
  const { rows } = await observer.query<{ tries: number }>(
    `SELECT CASE WHEN is_called THEN last_value ELSE 0 END::int AS tries
     FROM truncate_probe_tries`,
  );
  return rows[0]?.tries ?? 0;
}

async function dropProbe(): Promise<void> {
  await observer.query(
    "DROP TRIGGER IF EXISTS refuse_truncate_probe ON invitations",
  );
  await observer.query("DROP FUNCTION IF EXISTS refuse_truncate_probe()");
  await observer.query("DROP SEQUENCE IF EXISTS truncate_probe_tries");
}

beforeAll(async () => {
  observer = await connect();
});

beforeEach(async () => {
  writer = await connect();
  await looksForDeadlocksLast(writer);
  await dropProbe();
  await resetDatabase();
  await createUser({ email: "ada@example.com" });
  // WHY: a sequence is not rolled back with the TRUNCATE that failed, so it counts every try.
  await observer.query("CREATE SEQUENCE truncate_probe_tries");
});

afterEach(async () => {
  vi.useRealTimers();
  await writer.end();
  await dropProbe();
});

afterAll(async () => {
  await resetDatabase();
  await observer.end();
  await prisma.$disconnect();
});

describe("resetDatabase while a job of the last test still writes", () => {
  it("clears the database after a real deadlock", async () => {
    const before = await deadlocks();
    await writer.query("BEGIN");
    await writer.query("SELECT id FROM users FOR UPDATE");

    const reset = resultOf(resetDatabase());
    await untilTheTruncateWaits();
    await writer.query("SELECT id FROM invitations FOR UPDATE");
    await writer.query("COMMIT");

    await expect(reset).resolves.toBe("cleared");
    await expect(prisma.user.count()).resolves.toBe(0);
    await vi.waitFor(async () => expect(await deadlocks()).toBe(before + 1), {
      timeout: 5000,
    });
  });

  it("clears the database when the fourth deadlock was the last", async () => {
    await refuseTruncates("40P01", 4);

    await expect(resultOf(resetDatabase())).resolves.toBe("cleared");
    await expect(truncateTries()).resolves.toBe(5);
    await expect(prisma.user.count()).resolves.toBe(0);
  });

  it("gives up with the error of Postgres after five deadlocks", async () => {
    await refuseTruncates("40P01", 1000);

    const refusal = await resetDatabase().catch((error: unknown) => error);

    expect(refusal).toMatchObject({
      name: "PrismaClientKnownRequestError",
      code: "P2010",
    });
    expect(String(refusal)).toContain("40P01");
    expect(String(refusal)).toContain("probe refusal");
    await expect(truncateTries()).resolves.toBe(5);
    await expect(prisma.user.count()).resolves.toBe(1);
  });

  it.each(["55P03", "40001", "42501"])(
    "does not try again after the error %s",
    async (code) => {
      await refuseTruncates(code, 1000);

      await expect(resultOf(resetDatabase())).resolves.toContain(code);
      await expect(truncateTries()).resolves.toBe(1);
    },
  );

  it("does not take another error for a deadlock because its text names one", async () => {
    await refuseTruncates("55P03", 1000, "Code: `40P01` deadlock detected");

    await expect(resultOf(resetDatabase())).resolves.toContain("55P03");
    await expect(truncateTries()).resolves.toBe(1);
  });

  it("clears the database after a deadlock when timers are faked", async () => {
    await refuseTruncates("40P01", 1);
    vi.useFakeTimers({
      toFake: ["setTimeout", "setInterval", "Date", "performance"],
    });

    const result = await resultOf(resetDatabase());
    vi.useRealTimers();

    expect(result).toBe("cleared");
    await expect(truncateTries()).resolves.toBe(2);
  });

  it("truncates once when nothing is in the way", async () => {
    await refuseTruncates("40P01", 0);
    await prisma.organization.create({
      data: { id: randomUUID(), name: "Org A", slug: "org-a" },
    });

    await expect(resultOf(resetDatabase())).resolves.toBe("cleared");
    await expect(truncateTries()).resolves.toBe(1);
    await expect(prisma.organization.count()).resolves.toBe(0);
  });
});
