// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { server } = vi.hoisted(() => ({
  server: {
    urls: [] as string[],
    queries: [] as string[],
    connects: 0,
    ends: 0,
    failure: undefined as { on: string; error: Error } | undefined,
  },
}));

vi.mock("pg", () => ({
  Client: class {
    constructor({ connectionString }: { connectionString: string }) {
      server.urls.push(connectionString);
    }
    async connect() {
      server.connects += 1;
    }
    async query(text: string) {
      server.queries.push(text);
      if (server.failure && text.includes(server.failure.on)) {
        throw server.failure.error;
      }
      return { rowCount: 0, rows: [] };
    }
    async end() {
      server.ends += 1;
    }
  },
}));

import {
  createExtensions,
  extensionsInMigrations,
} from "../migration-extensions";

const SHOP_TEST = "postgresql://owner:s3cret-word@localhost:5432/shop_test";

let migrations: string;

function addMigration(name: string, sql: string) {
  mkdirSync(path.join(migrations, name), { recursive: true });
  writeFileSync(path.join(migrations, name, "migration.sql"), sql);
}

function extensionsOf(sql: string): string[] {
  addMigration("001_only", sql);
  return extensionsInMigrations(migrations);
}

beforeEach(() => {
  migrations = mkdtempSync(path.join(tmpdir(), "gato-migrations-"));
  Object.assign(server, {
    urls: [],
    queries: [],
    connects: 0,
    ends: 0,
    failure: undefined,
  });
});

afterEach(() => {
  rmSync(migrations, { recursive: true, force: true });
});

describe("extensionsInMigrations", () => {
  it.each([
    ["with IF NOT EXISTS", "CREATE EXTENSION IF NOT EXISTS pg_trgm;"],
    ["without IF NOT EXISTS", "CREATE EXTENSION pg_trgm;"],
    ["in lower case", "create extension if not exists pg_trgm;"],
    ["with extra spaces", "CREATE   EXTENSION  IF  NOT   EXISTS   pg_trgm  ;"],
    ["over many lines", "CREATE\nEXTENSION\r\n\tIF NOT\nEXISTS\n  pg_trgm\n;"],
    ["with an unquoted name in capitals", "CREATE EXTENSION PG_TRGM;"],
    ["with a quoted name", 'CREATE EXTENSION IF NOT EXISTS "pg_trgm";'],
    ["with a schema", "CREATE EXTENSION pg_trgm WITH SCHEMA public;"],
    ["without a semicolon at the end", "CREATE EXTENSION pg_trgm"],
    ["between other statements", "SELECT 1;CREATE EXTENSION pg_trgm;SELECT 2;"],
  ])("finds an extension written %s", (_form, sql) => {
    expect(extensionsOf(sql)).toEqual(["pg_trgm"]);
  });

  it("reads a quoted name with a hyphen and a schema", () => {
    expect(
      extensionsOf('CREATE EXTENSION "uuid-ossp" WITH SCHEMA public;'),
    ).toEqual(["uuid-ossp"]);
  });

  it("keeps the case of a quoted name", () => {
    expect(extensionsOf('CREATE EXTENSION "PG_Trgm";')).toEqual(["PG_Trgm"]);
  });

  it("reads a doubled quote in a quoted name as one quote", () => {
    expect(extensionsOf('CREATE EXTENSION "a""b";')).toEqual(['a"b']);
  });

  it("returns every extension of one migration in the order of the file", () => {
    expect(
      extensionsOf(
        'CREATE EXTENSION pg_trgm;\nCREATE EXTENSION "uuid-ossp";\nCREATE EXTENSION citext;',
      ),
    ).toEqual(["pg_trgm", "uuid-ossp", "citext"]);
  });

  it("returns each extension once, in the order of the migration directories", () => {
    addMigration(
      "002_search",
      "CREATE EXTENSION pg_trgm;\nCREATE EXTENSION citext;",
    );
    addMigration("001_names", "CREATE EXTENSION IF NOT EXISTS citext;");

    expect(extensionsInMigrations(migrations)).toEqual(["citext", "pg_trgm"]);
  });

  it("counts an unquoted and a quoted spelling of one name as one extension", () => {
    expect(
      extensionsOf('CREATE EXTENSION CITEXT;\nCREATE EXTENSION "citext";'),
    ).toEqual(["citext"]);
  });

  it.each([
    ["a line comment", "-- CREATE EXTENSION postgis;"],
    [
      "a line comment after a statement",
      "SELECT 1; -- CREATE EXTENSION postgis;",
    ],
    ["a block comment", "/* CREATE EXTENSION postgis; */"],
    ["a block comment over lines", "/*\nCREATE EXTENSION postgis;\n*/"],
    ["DROP EXTENSION", "DROP EXTENSION citext;"],
    ["DROP EXTENSION IF EXISTS", "DROP EXTENSION IF EXISTS citext;"],
    [
      "a string literal",
      "INSERT INTO notes VALUES ('run CREATE EXTENSION postgis first');",
    ],
    [
      "a string literal with a doubled quote",
      "INSERT INTO notes VALUES ('it''s CREATE EXTENSION postgis');",
    ],
    [
      "a quoted identifier",
      'ALTER TABLE notes ADD COLUMN "the CREATE EXTENSION postgis note" text;',
    ],
    ["an empty file", ""],
  ])("finds nothing in %s", (_form, sql) => {
    expect(extensionsOf(sql)).toEqual([]);
  });

  it.each([
    [
      "two hyphens in a string literal",
      "INSERT INTO notes VALUES ('a -- b'); CREATE EXTENSION citext;",
    ],
    [
      "a comment start in a string literal",
      "INSERT INTO notes VALUES ('a /* b'); CREATE EXTENSION citext; /* end */",
    ],
    [
      "two hyphens in a quoted identifier",
      'ALTER TABLE notes ADD COLUMN "a -- b" text; CREATE EXTENSION citext;',
    ],
    [
      "a comment start in a quoted identifier",
      'ALTER TABLE notes ADD COLUMN "a /* b" text; CREATE EXTENSION citext; /* end */',
    ],
  ])("finds a statement after %s", (_form, sql) => {
    expect(extensionsOf(sql)).toEqual(["citext"]);
  });

  it("still finds the statements around comments", () => {
    expect(
      extensionsOf(
        "-- CREATE EXTENSION postgis;\nCREATE EXTENSION citext;\n/* CREATE EXTENSION hstore; */ CREATE EXTENSION pg_trgm; /* end */",
      ),
    ).toEqual(["citext", "pg_trgm"]);
  });

  it("returns nothing when the directory does not exist", () => {
    expect(extensionsInMigrations(path.join(migrations, "missing"))).toEqual(
      [],
    );
  });

  it("skips migration_lock.toml and a directory without migration.sql", () => {
    writeFileSync(
      path.join(migrations, "migration_lock.toml"),
      'provider = "postgresql"',
    );
    mkdirSync(path.join(migrations, "001_empty"));
    addMigration("002_search", "CREATE EXTENSION pg_trgm;");

    expect(extensionsInMigrations(migrations)).toEqual(["pg_trgm"]);
  });

  test.prop([
    fc.mixedCase(fc.constant("create extension if not exists pg_trgm;")),
  ])("finds pg_trgm in any mix of upper and lower case", (sql) => {
    expect(extensionsOf(sql)).toEqual(["pg_trgm"]);
  });

  // WHY: Postgres refuses these names itself: a slash, a backslash, a double hyphen, or a
  // hyphen at either end.
  test.prop([
    fc.string({ minLength: 1 }).filter((name) => !/[/\\]|--|^-|-$/.test(name)),
  ])("gives back any quoted name unchanged", (name) => {
    expect(
      extensionsOf(`CREATE EXTENSION "${name.replaceAll('"', '""')}";`),
    ).toEqual([name]);
  });
});

describe("createExtensions", () => {
  it("does not connect without names", async () => {
    await createExtensions(SHOP_TEST, []);

    expect(server.urls).toEqual([]);
    expect(server.connects).toBe(0);
  });

  it("creates every extension in the given database over one closed connection", async () => {
    await createExtensions(SHOP_TEST, ["citext", "uuid-ossp"]);

    expect(server.urls).toEqual([
      "postgresql://owner:s3cret-word@localhost:5432/shop_test",
    ]);
    expect(server.queries).toEqual([
      'CREATE EXTENSION IF NOT EXISTS "citext"',
      'CREATE EXTENSION IF NOT EXISTS "uuid-ossp"',
    ]);
    expect(server.connects).toBe(1);
    expect(server.ends).toBe(1);
  });

  it("doubles a quote in a name", async () => {
    await createExtensions(SHOP_TEST, ['a"b"c']);

    expect(server.queries).toEqual([
      'CREATE EXTENSION IF NOT EXISTS "a""b""c"',
    ]);
  });

  it("names the failed extension and the migrations, keeps the cause and closes the connection", async () => {
    const refused = new Error("permission denied");
    server.failure = { on: "postgis", error: refused };

    const error: unknown = await createExtensions(SHOP_TEST, [
      "citext",
      "postgis",
      "pg_trgm",
    ]).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
    const { message, cause } = error as Error;
    expect(message).toContain("postgis");
    expect(message).toContain("prisma/migrations");
    expect(message).not.toContain("s3cret-word");
    expect(cause).toBe(refused);
    expect(server.ends).toBe(1);
  });
});
