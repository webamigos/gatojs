import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { Client } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { integrationDatabaseUrl } from "../database-url";
import { prepareWorkerDatabases } from "../worker-databases";

const redisUrl = process.env.INTEGRATION_REDIS_URL;
const PROJECT = `workers_${randomUUID().slice(0, 8)}`;
const TEMPLATE = `${PROJECT}_test`;
const FIRST = `${PROJECT}_1_test`;
const SECOND = `${PROJECT}_2_test`;
const DROPS_DATABASES = { timeout: 180_000 };

let admin: Client;
const opened: Client[] = [];

function urlOf(database: string): string {
  const url = new URL(process.env.DATABASE_URL ?? "");
  url.pathname = `/${database}`;
  return url.toString();
}

async function openAt(connectionString: string): Promise<Client> {
  const client = new Client({ connectionString });
  client.on("error", () => undefined);
  await client.connect();
  opened.push(client);
  return client;
}

async function currentDatabase(client: Client): Promise<string> {
  const { rows } = await client.query<{ name: string }>(
    "SELECT current_database() AS name",
  );
  return rows[0]?.name ?? "";
}

async function tablesOf(client: Client): Promise<string[]> {
  const { rows } = await client.query<{ name: string }>(
    `SELECT tablename AS name FROM pg_tables
     WHERE schemaname = 'public'
       AND tablename IN ('members', 'organizations', 'users')
     ORDER BY tablename`,
  );
  return rows.map(({ name }) => name);
}

async function organizationNames(client: Client): Promise<string[]> {
  const { rows } = await client.query<{ name: string }>(
    "SELECT name FROM organizations ORDER BY name",
  );
  return rows.map(({ name }) => name);
}

async function addOrganization(client: Client, name: string): Promise<void> {
  await client.query(
    "INSERT INTO organizations (id, name, slug) VALUES ($1, $2, $3)",
    [randomUUID(), name, name],
  );
}

async function prepareTwo(): Promise<void> {
  await prepareWorkerDatabases({
    databaseUrl: urlOf(TEMPLATE),
    workers: 2,
    query: async (sql) => {
      await admin.query(sql);
    },
  });
}

async function closeOpened(): Promise<void> {
  await Promise.allSettled(opened.map((client) => client.end()));
  opened.length = 0;
}

describe("the database of this test process", () => {
  afterAll(closeOpened);

  it("carries the number of the process and has the schema", async () => {
    const client = await openAt(process.env.DATABASE_URL ?? "");
    const name = await currentDatabase(client);

    expect(name).toMatch(/_[1-9][0-9]?_test$/);
    expect(name.endsWith(`_${process.env.VITEST_POOL_ID}_test`)).toBe(true);
    expect(await tablesOf(client)).toEqual([
      "members",
      "organizations",
      "users",
    ]);
  });

  it("is the one that INTEGRATION_DATABASE_URL names", async () => {
    const own = await openAt(process.env.DATABASE_URL ?? "");
    const integration = await openAt(integrationDatabaseUrl());

    expect(await currentDatabase(integration)).toBe(await currentDatabase(own));
  });

  it.skipIf(!redisUrl)(
    "comes with a Redis database that exists, under both names",
    async () => {
      expect(process.env.REDIS_URL).toBe(redisUrl);
      const redis = new Redis(redisUrl ?? "", { maxRetriesPerRequest: 1 });
      try {
        const id = await redis.client("ID");
        const list = (await redis.client("LIST")) as string;
        const own = list
          .split("\n")
          .find((line) => line.startsWith(`id=${id} `));
        const index = Number(new URL(redisUrl ?? "").pathname.slice(1));

        expect(own).toContain(` db=${index} `);
      } finally {
        await redis.quit();
      }
    },
  );
});

describe("the databases of two workers", DROPS_DATABASES, () => {
  // WHY: a project of its own is copied, so the test never drops a database that another process uses.
  beforeAll(async () => {
    admin = new Client({ connectionString: urlOf("postgres") });
    await admin.connect();
    const own = decodeURIComponent(
      new URL(process.env.DATABASE_URL ?? "").pathname.slice(1),
    );
    const base = own.replace(/_[0-9]+_test$/, "_test");
    await admin.query(
      `CREATE DATABASE "${TEMPLATE}" TEMPLATE "${base.replaceAll('"', '""')}"`,
    );
  }, DROPS_DATABASES.timeout);

  afterEach(closeOpened, DROPS_DATABASES.timeout);

  afterAll(async () => {
    await admin.query(`DROP DATABASE IF EXISTS "${FIRST}" WITH (FORCE)`);
    await admin.query(`DROP DATABASE IF EXISTS "${SECOND}" WITH (FORCE)`);
    await admin.query(`DROP DATABASE IF EXISTS "${TEMPLATE}" WITH (FORCE)`);
    await admin.end();
  }, DROPS_DATABASES.timeout);

  it("are two databases with the schema that do not see each other's rows", async () => {
    await prepareTwo();
    const first = await openAt(urlOf(FIRST));
    const second = await openAt(urlOf(SECOND));
    await addOrganization(first, "only-in-first");

    expect(await currentDatabase(first)).toBe(FIRST);
    expect(await currentDatabase(second)).toBe(SECOND);
    expect(await tablesOf(first)).toEqual([
      "members",
      "organizations",
      "users",
    ]);
    expect(await tablesOf(second)).toEqual([
      "members",
      "organizations",
      "users",
    ]);
    expect(await organizationNames(first)).toEqual(["only-in-first"]);
    expect(await organizationNames(second)).toEqual([]);
  });

  it("start empty again after a run that left rows and an open connection", async () => {
    await prepareTwo();
    const left = await openAt(urlOf(SECOND));
    await addOrganization(left, "left-behind");

    await prepareTwo();

    const again = await openAt(urlOf(SECOND));
    expect(await tablesOf(again)).toEqual([
      "members",
      "organizations",
      "users",
    ]);
    expect(await organizationNames(again)).toEqual([]);
  });

  it("are not created when the name of the project has no _test at the end", async () => {
    const { rows: before } = await admin.query(
      "SELECT datname FROM pg_database WHERE datname LIKE $1 ORDER BY datname",
      [`${PROJECT}%`],
    );

    await expect(
      prepareWorkerDatabases({
        databaseUrl: urlOf(PROJECT),
        workers: 1,
        query: async (sql) => {
          await admin.query(sql);
        },
      }),
    ).rejects.toThrow(/must end with _test/);

    const { rows: after } = await admin.query(
      "SELECT datname FROM pg_database WHERE datname LIKE $1 ORDER BY datname",
      [`${PROJECT}%`],
    );
    expect(after).toEqual(before);
    expect(after).toContainEqual({ datname: TEMPLATE });
  });
});
