import { describe, expect, it, vi } from "vitest";
import { prepareWorkerDatabases } from "../worker-databases";

function recordingQuery() {
  const statements: string[] = [];
  const query = async (sql: string): Promise<void> => {
    statements.push(sql);
  };
  return { statements, query };
}

describe("prepareWorkerDatabases", () => {
  it("drops and copies the database of every worker, one after another", async () => {
    const { statements, query } = recordingQuery();

    await prepareWorkerDatabases({
      databaseUrl: "postgresql://localhost:5432/shop_test?schema=public",
      workers: 3,
      query,
    });

    expect(statements).toEqual([
      'DROP DATABASE IF EXISTS "shop_1_test" WITH (FORCE)',
      'CREATE DATABASE "shop_1_test" TEMPLATE "shop_test"',
      'DROP DATABASE IF EXISTS "shop_2_test" WITH (FORCE)',
      'CREATE DATABASE "shop_2_test" TEMPLATE "shop_test"',
      'DROP DATABASE IF EXISTS "shop_3_test" WITH (FORCE)',
      'CREATE DATABASE "shop_3_test" TEMPLATE "shop_test"',
    ]);
  });

  it("prepares one numbered database for one worker", async () => {
    const { statements, query } = recordingQuery();

    await prepareWorkerDatabases({
      databaseUrl: "postgresql://localhost:5432/shop_test",
      workers: 1,
      query,
    });

    expect(statements).toEqual([
      'DROP DATABASE IF EXISTS "shop_1_test" WITH (FORCE)',
      'CREATE DATABASE "shop_1_test" TEMPLATE "shop_test"',
    ]);
  });

  it("doubles a quote in the name, so the name cannot end the statement", async () => {
    const { statements, query } = recordingQuery();

    await prepareWorkerDatabases({
      databaseUrl: `postgresql://localhost:5432/${encodeURIComponent('a"; DROP DATABASE "live_test')}`,
      workers: 1,
      query,
    });

    expect(statements).toEqual([
      'DROP DATABASE IF EXISTS "a""; DROP DATABASE ""live_1_test" WITH (FORCE)',
      'CREATE DATABASE "a""; DROP DATABASE ""live_1_test" TEMPLATE "a""; DROP DATABASE ""live_test"',
    ]);
  });

  it("uses the decoded name of an encoded address", async () => {
    const { statements, query } = recordingQuery();

    await prepareWorkerDatabases({
      databaseUrl: "postgresql://localhost:5432/My%20shop-x_test",
      workers: 1,
      query,
    });

    expect(statements).toEqual([
      'DROP DATABASE IF EXISTS "My shop-x_1_test" WITH (FORCE)',
      'CREATE DATABASE "My shop-x_1_test" TEMPLATE "My shop-x_test"',
    ]);
  });

  it.each([
    ["shop", "shop"],
    ["shop_test_old", "shop_test_old"],
    ["shop_TEST", "shop_TEST"],
    ["shop?schema=x_test", "shop"],
    ["postgres", "postgres"],
    ["", ""],
  ])("refuses the database %j before any statement", async (path, name) => {
    const { statements, query } = recordingQuery();

    await expect(
      (async () =>
        prepareWorkerDatabases({
          databaseUrl: `postgresql://localhost:5432/${path}`,
          workers: 2,
          query,
        }))(),
    ).rejects.toThrow(
      new Error(
        `Integration tests wipe the database, so its name must end with _test (got: "${name}")`,
      ),
    );
    expect(statements).toEqual([]);
  });

  it("waits for each statement before it sends the next one", async () => {
    const statements: string[] = [];
    const drop = Promise.withResolvers<void>();
    const prepared = prepareWorkerDatabases({
      databaseUrl: "postgresql://localhost:5432/shop_test",
      workers: 2,
      query: (sql) => {
        statements.push(sql);
        return drop.promise;
      },
    });
    await new Promise((resolve) => setImmediate(resolve));

    expect(statements).toEqual([
      'DROP DATABASE IF EXISTS "shop_1_test" WITH (FORCE)',
    ]);

    drop.resolve();
    await prepared;
    expect(statements).toHaveLength(4);
  });

  it("stops at the first statement that fails and passes the error on", async () => {
    const query = vi
      .fn<(sql: string) => Promise<void>>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("source database is being accessed"));

    await expect(
      prepareWorkerDatabases({
        databaseUrl: "postgresql://localhost:5432/shop_test",
        workers: 2,
        query,
      }),
    ).rejects.toThrow("source database is being accessed");
    expect(query.mock.calls).toEqual([
      ['DROP DATABASE IF EXISTS "shop_1_test" WITH (FORCE)'],
      ['CREATE DATABASE "shop_1_test" TEMPLATE "shop_test"'],
    ]);
  });
});
