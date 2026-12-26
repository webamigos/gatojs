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
} from "vitest";
import { createExtensions } from "../migration-extensions";
import { prepareWorkerDatabases } from "../worker-databases";

const PROJECT = `extensions_${randomUUID().slice(0, 8)}`;
const FRESH = `${PROJECT}_test`;
const COPY = `${PROJECT}_1_test`;
const DROPS_DATABASES = { timeout: 180_000 };

let admin: Client;

function urlOf(database: string): string {
  const url = new URL(process.env.DATABASE_URL ?? "");
  url.pathname = `/${database}`;
  return url.toString();
}

async function rowsIn(
  database: string,
  sql: string,
): Promise<Record<string, unknown>[]> {
  const client = new Client({ connectionString: urlOf(database) });
  await client.connect();
  try {
    const { rows } = await client.query<Record<string, unknown>>(sql);
    return rows;
  } finally {
    await client.end();
  }
}

async function addSearchIndex(database: string): Promise<void> {
  await rowsIn(database, "CREATE TABLE products (name text)");
  await rowsIn(
    database,
    "CREATE INDEX products_name ON products USING gin (name gin_trgm_ops)",
  );
}

async function openConnections(): Promise<number> {
  const { rows } = await admin.query<{ open: number }>(
    "SELECT count(*)::int AS open FROM pg_stat_activity WHERE datname = $1",
    [FRESH],
  );
  return rows[0]?.open ?? -1;
}

async function dropDatabases(): Promise<void> {
  await admin.query(`DROP DATABASE IF EXISTS "${COPY}" WITH (FORCE)`);
  await admin.query(`DROP DATABASE IF EXISTS "${FRESH}" WITH (FORCE)`);
}

describe("createExtensions on a fresh database", DROPS_DATABASES, () => {
  beforeAll(async () => {
    admin = new Client({ connectionString: urlOf("postgres") });
    await admin.connect();
  });

  // WHY: template0 has no extension that someone added to the template1 of a shared server.
  beforeEach(async () => {
    await admin.query(`CREATE DATABASE "${FRESH}" TEMPLATE template0`);
  }, DROPS_DATABASES.timeout);

  afterEach(dropDatabases, DROPS_DATABASES.timeout);

  afterAll(async () => {
    await admin.end();
  });

  it("has no trigram operator class before the call", async () => {
    await expect(addSearchIndex(FRESH)).rejects.toThrow(
      'operator class "gin_trgm_ops" does not exist',
    );
  });

  it("accepts a trigram index after the call", async () => {
    await createExtensions(urlOf(FRESH), ["pg_trgm"]);

    await expect(addSearchIndex(FRESH)).resolves.toBeUndefined();
  });

  it("accepts a second call with the same name", async () => {
    await createExtensions(urlOf(FRESH), ["pg_trgm"]);
    await createExtensions(urlOf(FRESH), ["pg_trgm"]);

    expect(
      await rowsIn(
        FRESH,
        "SELECT extname FROM pg_extension WHERE extname = 'pg_trgm'",
      ),
    ).toEqual([{ extname: "pg_trgm" }]);
  });

  it("creates an extension whose name needs quotes", async () => {
    await createExtensions(urlOf(FRESH), ["uuid-ossp"]);

    expect(
      await rowsIn(
        FRESH,
        "SELECT extname FROM pg_extension WHERE extname = 'uuid-ossp'",
      ),
    ).toEqual([{ extname: "uuid-ossp" }]);
  });

  it("lets the database be copied right away, and the copy accepts a trigram index", async () => {
    await createExtensions(urlOf(FRESH), ["pg_trgm"]);

    await prepareWorkerDatabases({
      databaseUrl: urlOf(FRESH),
      workers: 1,
      query: async (sql) => {
        await admin.query(sql);
      },
    });

    await expect(addSearchIndex(COPY)).resolves.toBeUndefined();
  });

  it("says which extension of the migrations the server does not have and closes the connection", async () => {
    const error: unknown = await createExtensions(urlOf(FRESH), [
      "no_such_extension",
    ]).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
    const { message, cause } = error as Error;
    expect(message).toContain("no_such_extension");
    expect(message).toContain("prisma/migrations");
    expect(cause).toBeInstanceOf(Error);
    expect((cause as Error).message).toContain(
      'extension "no_such_extension" is not available',
    );
    await expect.poll(openConnections, { timeout: 5_000 }).toBe(0);
  });

  it("never runs a name as SQL", async () => {
    await expect(
      createExtensions(urlOf(FRESH), [
        'pg_trgm"; CREATE TABLE injected (id text); SELECT 1 AS "a',
      ]),
    ).rejects.toThrow(/prisma\/migrations/);

    expect(
      await rowsIn(
        FRESH,
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
      ),
    ).toEqual([]);
  });
});
