import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  allowedWorkers,
  DEFAULT_INTEGRATION_WORKERS,
  requestedWorkers,
  workerDatabaseUrl,
  workerRedisIndex,
  workerRedisUrl,
} from "../workers";

interface Address {
  start: string;
  user?: string;
  password?: string;
}

function address({ start, user = "", password = "" }: Address): string {
  const url = new URL(start);
  url.username = encodeURIComponent(user);
  url.password = encodeURIComponent(password);
  return url.toString();
}

function databaseNameOf(url: string): string {
  return decodeURIComponent(new URL(url).pathname.slice(1));
}

function redisIndexOf(url: string): number {
  return Number(new URL(url).pathname.slice(1));
}

describe("requestedWorkers", () => {
  it("is 4 when INTEGRATION_WORKERS is not set", () => {
    expect(DEFAULT_INTEGRATION_WORKERS).toBe(4);
    expect(requestedWorkers(undefined)).toBe(4);
  });

  it("is 4 when INTEGRATION_WORKERS is empty", () => {
    expect(requestedWorkers("")).toBe(4);
  });

  it.each([
    ["1", 1],
    ["2", 2],
    ["9", 9],
    ["10", 10],
    ["16", 16],
  ])("reads %s", (value, workers) => {
    expect(requestedWorkers(value)).toBe(workers);
  });

  it.each([
    "0",
    "17",
    "100",
    "-1",
    "+4",
    "1.5",
    "4.0",
    "4abc",
    "abc",
    "1e1",
    "0x4",
    "04",
    " ",
    " 4",
    "4 ",
    "4\n",
    "4,2",
    "NaN",
    "Infinity",
  ])("refuses %j and names the variable and the value", (value) => {
    expect(() => requestedWorkers(value)).toThrow(
      new Error(
        `INTEGRATION_WORKERS must be a whole number from 1 to 16 (got: "${value}")`,
      ),
    );
  });
});

describe("workerDatabaseUrl", () => {
  it("puts the number of the worker before _test and keeps the query string", () => {
    expect(
      workerDatabaseUrl("postgresql://localhost:5432/gato_project_test?x=1", 2),
    ).toBe("postgresql://localhost:5432/gato_project_2_test?x=1");
  });

  it("gives the first worker a numbered database too", () => {
    expect(
      workerDatabaseUrl("postgresql://localhost:5432/gato_project_test", 1),
    ).toBe("postgresql://localhost:5432/gato_project_1_test");
  });

  it("writes a number of two digits in full", () => {
    expect(
      workerDatabaseUrl("postgresql://localhost:5432/gato_project_test", 16),
    ).toBe("postgresql://localhost:5432/gato_project_16_test");
  });

  it("changes only the last _test of the name", () => {
    expect(
      workerDatabaseUrl("postgresql://localhost:5432/a_test_test", 3),
    ).toBe("postgresql://localhost:5432/a_test_3_test");
  });

  it("numbers a name that already ends with a number", () => {
    expect(
      workerDatabaseUrl("postgresql://localhost:5432/shop_2_test", 2),
    ).toBe("postgresql://localhost:5432/shop_2_2_test");
  });

  it("leaves _test in the host, the user, the password and the query alone", () => {
    const url = new URL(
      workerDatabaseUrl(
        address({
          start: "postgresql://db_test:5433/shop_test?application_name=a_test",
          user: "user_test",
          password: "pass_test",
        }),
        2,
      ),
    );

    expect(url.host).toBe("db_test:5433");
    expect(url.username).toBe("user_test");
    expect(url.password).toBe("pass_test");
    expect(url.search).toBe("?application_name=a_test");
    expect(url.pathname).toBe("/shop_2_test");
  });

  it("keeps a password with reserved characters", () => {
    const url = new URL(
      workerDatabaseUrl(
        address({
          start: "postgresql://localhost:5432/shop_test",
          user: "app",
          password: "p@ss/w:rd?#%",
        }),
        4,
      ),
    );

    expect(url.username).toBe("app");
    expect(decodeURIComponent(url.password)).toBe("p@ss/w:rd?#%");
    expect(url.hostname).toBe("localhost");
    expect(url.pathname).toBe("/shop_4_test");
  });

  it("keeps the options of a query string", () => {
    expect(
      new URL(
        workerDatabaseUrl(
          "postgresql://localhost/shop_test?sslmode=require&options=-c%20geqo%3Doff",
          2,
        ),
      ).search,
    ).toBe("?sslmode=require&options=-c%20geqo%3Doff");
  });

  it.each([
    ["a space", "my%20shop_test", "my shop_2_test"],
    ["the suffix itself", "shop%5Ftest", "shop_2_test"],
    ["a slash", "a%2Fb_test", "a/b_2_test"],
    ["a question mark", "a%3Fb_test", "a?b_2_test"],
    ["a percent sign", "a%2520b_test", "a%20b_2_test"],
    ["a quote", "a%22b_test", 'a"b_2_test'],
    ["letters outside ASCII", "sk%C5%82ad_test", "skład_2_test"],
  ])("reads a name with %s encoded", (_label, encoded, name) => {
    const url = workerDatabaseUrl(`postgresql://localhost:5432/${encoded}`, 2);

    expect(databaseNameOf(url)).toBe(name);
    expect(new URL(url).search).toBe("");
  });

  it.each([
    ["gato_project", "gato_project"],
    ["gato_project_e2e", "gato_project_e2e"],
    ["gato_project_test_old", "gato_project_test_old"],
    ["gato_project_TEST", "gato_project_TEST"],
    ["shop?schema=x_test", "shop"],
    ["", ""],
  ])("refuses the database %j", (path, name) => {
    expect(() =>
      workerDatabaseUrl(`postgresql://localhost:5432/${path}`, 2),
    ).toThrow(
      new Error(
        `Integration tests wipe the database, so its name must end with _test (got: "${name}")`,
      ),
    );
  });

  test.prop([
    fc.string({ minLength: 1, unit: "grapheme" }).filter((name) => {
      return name.isWellFormed() && name !== "." && name !== "..";
    }),
    fc.uniqueArray(fc.integer({ min: 1, max: 16 }), {
      minLength: 2,
      maxLength: 2,
    }),
  ])(
    "gives two workers two test databases of the same project",
    (name, [one, other]) => {
      const base = `postgresql://localhost:5432/${encodeURIComponent(name)}_test`;
      const first = databaseNameOf(workerDatabaseUrl(base, one));
      const second = databaseNameOf(workerDatabaseUrl(base, other));

      expect(first).not.toBe(second);
      expect(first.startsWith(name)).toBe(true);
      expect(second.startsWith(name)).toBe(true);
      expect(first.endsWith("_test")).toBe(true);
      expect(second.endsWith("_test")).toBe(true);
    },
  );
});

describe("workerRedisIndex", () => {
  it.each([
    { base: 0, databases: 16, indexes: [0, 1, 2, 3] },
    { base: 5, databases: 16, indexes: [5, 6, 7, 8] },
    { base: 12, databases: 16, indexes: [12, 13, 14, 15] },
    { base: 13, databases: 16, indexes: [13, 12, 11, 10] },
    { base: 14, databases: 16, indexes: [14, 13, 12, 11] },
    { base: 15, databases: 16, indexes: [15, 14, 13, 12] },
    { base: 15, databases: 32, indexes: [15, 16, 17, 18] },
    { base: 0, databases: 4, indexes: [0, 1, 2, 3] },
    { base: 3, databases: 4, indexes: [3, 2, 1, 0] },
  ])(
    "gives 4 workers $indexes from $base with $databases databases",
    ({ base, databases, indexes }) => {
      expect([
        workerRedisIndex({ base, worker: 1, workers: 4, databases }),
        workerRedisIndex({ base, worker: 2, workers: 4, databases }),
        workerRedisIndex({ base, worker: 3, workers: 4, databases }),
        workerRedisIndex({ base, worker: 4, workers: 4, databases }),
      ]).toEqual(indexes);
    },
  );

  it("gives one worker the base index, also in the last database", () => {
    expect(
      workerRedisIndex({ base: 15, worker: 1, workers: 1, databases: 16 }),
    ).toBe(15);
    expect(
      workerRedisIndex({ base: 0, worker: 1, workers: 1, databases: 1 }),
    ).toBe(0);
  });

  it("chooses the direction for the run and not for the worker", () => {
    expect(
      workerRedisIndex({ base: 14, worker: 2, workers: 2, databases: 16 }),
    ).toBe(15);
    expect(
      workerRedisIndex({ base: 14, worker: 2, workers: 3, databases: 16 }),
    ).toBe(13);
  });

  test.prop([
    fc
      .integer({ min: 1, max: 32 })
      .chain((databases) =>
        fc.record({
          databases: fc.constant(databases),
          base: fc.integer({ min: 0, max: databases - 1 }),
          workers: fc.integer({ min: 1, max: Math.min(16, databases) }),
        }),
      )
      .chain((run) =>
        fc.record({
          run: fc.constant(run),
          one: fc.integer({ min: 1, max: run.workers }),
          other: fc.integer({ min: 1, max: run.workers }),
        }),
      ),
  ])(
    "never gives an index that does not exist or belongs to another worker",
    ({ run, one, other }) => {
      let indexes: [number, number];
      try {
        indexes = [
          workerRedisIndex({ ...run, worker: one }),
          workerRedisIndex({ ...run, worker: other }),
        ];
      } catch {
        expect(run.base + run.workers).toBeGreaterThan(run.databases);
        expect(run.workers).toBeGreaterThan(run.base + 1);
        return;
      }

      expect(indexes[0]).toBeGreaterThanOrEqual(0);
      expect(indexes[0]).toBeLessThan(run.databases);
      expect(indexes[0] === indexes[1]).toBe(one === other);
    },
  );
});

describe("workerRedisUrl", () => {
  it("puts the index of the worker in the path", () => {
    expect(
      workerRedisUrl({
        redisUrl: "redis://localhost:6379/15",
        worker: 2,
        workers: 4,
        databases: 16,
      }),
    ).toBe("redis://localhost:6379/14");
  });

  it("counts from database 0 when the address names none", () => {
    expect(
      workerRedisUrl({
        redisUrl: "redis://localhost:6379",
        worker: 3,
        workers: 4,
        databases: 16,
      }),
    ).toBe("redis://localhost:6379/2");
    expect(
      workerRedisUrl({
        redisUrl: "redis://localhost:6379/",
        worker: 3,
        workers: 4,
        databases: 16,
      }),
    ).toBe("redis://localhost:6379/2");
  });

  it("leaves the first worker in the database of the address", () => {
    const first = (redisUrl: string) =>
      redisIndexOf(
        workerRedisUrl({ redisUrl, worker: 1, workers: 4, databases: 16 }),
      );

    expect(first("redis://localhost:6379")).toBe(0);
    expect(first("redis://localhost:6379/7")).toBe(7);
    expect(first("redis://localhost:6379/15")).toBe(15);
  });

  it("keeps the scheme, the user, the password, the host and the query string", () => {
    const url = new URL(
      workerRedisUrl({
        redisUrl: address({
          start: "rediss://cache.example:6380/3?family=6",
          user: "app",
          password: "p@ss/3:x",
        }),
        worker: 2,
        workers: 4,
        databases: 16,
      }),
    );

    expect(url.protocol).toBe("rediss:");
    expect(url.username).toBe("app");
    expect(decodeURIComponent(url.password)).toBe("p@ss/3:x");
    expect(url.host).toBe("cache.example:6380");
    expect(url.pathname).toBe("/4");
    expect(url.search).toBe("?family=6");
  });

  it("keeps a password without a user", () => {
    const url = new URL(
      workerRedisUrl({
        redisUrl: address({ start: "redis://localhost:6379", password: "pw" }),
        worker: 2,
        workers: 2,
        databases: 16,
      }),
    );

    expect(url.username).toBe("");
    expect(url.password).toBe("pw");
    expect(url.pathname).toBe("/1");
  });
});

describe("allowedWorkers", () => {
  it.each([
    { requested: 4, base: 0, databases: 16, freeConnections: 97, allowed: 4 },
    { requested: 4, base: 0, databases: 16, freeConnections: 80, allowed: 4 },
    { requested: 4, base: 0, databases: 16, freeConnections: 79, allowed: 1 },
    { requested: 4, base: 0, databases: 16, freeConnections: 0, allowed: 1 },
    { requested: 4, base: 0, databases: 4, freeConnections: 400, allowed: 4 },
    { requested: 4, base: 0, databases: 3, freeConnections: 400, allowed: 1 },
    { requested: 4, base: 0, databases: 1, freeConnections: 400, allowed: 1 },
    { requested: 2, base: 0, databases: 2, freeConnections: 40, allowed: 2 },
    { requested: 2, base: 0, databases: 2, freeConnections: 39, allowed: 1 },
    {
      requested: 16,
      base: 0,
      databases: 16,
      freeConnections: 320,
      allowed: 16,
    },
    { requested: 16, base: 0, databases: 16, freeConnections: 319, allowed: 1 },
    { requested: 1, base: 0, databases: 1, freeConnections: 0, allowed: 1 },
  ])(
    "allows $allowed of $requested with $databases Redis databases and $freeConnections free connections",
    ({ requested, base, databases, freeConnections, allowed }) => {
      expect(
        allowedWorkers({
          requested,
          redis: { base, databases },
          freeConnections,
        }),
      ).toBe(allowed);
    },
  );

  it.each([
    { requested: 4, base: 15, databases: 16, allowed: 4 },
    { requested: 4, base: 12, databases: 16, allowed: 4 },
    { requested: 4, base: 13, databases: 16, allowed: 4 },
    { requested: 4, base: 3, databases: 4, allowed: 4 },
    { requested: 4, base: 1, databases: 4, allowed: 1 },
    { requested: 4, base: 2, databases: 4, allowed: 1 },
    { requested: 4, base: 1, databases: 5, allowed: 4 },
    { requested: 4, base: 2, databases: 5, allowed: 1 },
    { requested: 10, base: 8, databases: 16, allowed: 1 },
    { requested: 10, base: 9, databases: 16, allowed: 10 },
    { requested: 10, base: 6, databases: 16, allowed: 10 },
    { requested: 10, base: 7, databases: 16, allowed: 1 },
    { requested: 1, base: 2, databases: 4, allowed: 1 },
  ])(
    "allows $allowed of $requested from Redis database $base of $databases",
    ({ requested, base, databases, allowed }) => {
      expect(
        allowedWorkers({
          requested,
          redis: { base, databases },
          freeConnections: 400,
        }),
      ).toBe(allowed);
    },
  );

  it.each([
    { requested: 4, freeConnections: 80, allowed: 4 },
    { requested: 4, freeConnections: 79, allowed: 1 },
    { requested: 16, freeConnections: 320, allowed: 16 },
  ])(
    "without Redis allows $allowed of $requested with $freeConnections free connections",
    ({ requested, freeConnections, allowed }) => {
      expect(allowedWorkers({ requested, redis: null, freeConnections })).toBe(
        allowed,
      );
    },
  );
});
