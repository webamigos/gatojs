import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PrismaPg } from "@prisma/adapter-pg";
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
import { dateColumnToDay, dayToDateColumn } from "@/shared/lib/timezone";
import {
  assertTestDatabase,
  integrationDatabaseUrl,
} from "@/test/integration/database-url";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const reports = path.join(repoRoot, "reports");

const SCHEMA = `generator client {
  provider = "prisma-client"
  output   = "./client"
}

datasource db {
  provider = "postgresql"
}

model DateColumnProbe {
  id  Int      @id
  day DateTime @db.Date

  @@map("date_column_probe")
}
`;

interface ProbeRow {
  id: number;
  day: Date;
}

interface ProbeClient {
  dateColumnProbe: {
    create(args: { data: ProbeRow }): Promise<ProbeRow>;
    findUniqueOrThrow(args: { where: { id: number } }): Promise<ProbeRow>;
    findMany(args: {
      where: { day: { gte: Date; lte: Date } };
      orderBy: { id: "asc" };
    }): Promise<ProbeRow[]>;
  };
  $disconnect(): Promise<void>;
}

interface GeneratedClientModule {
  PrismaClient: new (options: { adapter: PrismaPg }) => ProbeClient;
}

let folder: string | undefined;
let sql: Client | undefined;
let prisma: ProbeClient | undefined;

function connected<T>(client: T | undefined): T {
  if (client === undefined) {
    throw new Error("The probe is not prepared");
  }
  return client;
}

function generateClient(directory: string): void {
  const schema = path.join(directory, "schema.prisma");
  writeFileSync(schema, SCHEMA);
  const { status, stdout, stderr } = spawnSync(
    "npx",
    ["prisma", "generate", "--schema", schema],
    { cwd: repoRoot, encoding: "utf8" },
  );
  if (status !== 0) {
    throw new Error(`prisma generate failed:\n${stdout}\n${stderr}`);
  }
}

beforeAll(async () => {
  const connectionString = integrationDatabaseUrl();
  assertTestDatabase(connectionString);
  mkdirSync(reports, { recursive: true });
  folder = mkdtempSync(path.join(reports, "date-column-"));
  generateClient(folder);
  sql = new Client({ connectionString });
  await sql.connect();
  await sql.query("DROP TABLE IF EXISTS date_column_probe");
  await sql.query(
    "CREATE TABLE date_column_probe (id integer PRIMARY KEY, day date NOT NULL)",
  );
  const { PrismaClient } = (await import(
    pathToFileURL(path.join(folder, "client/client.ts")).href
  )) as GeneratedClientModule;
  prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
});

beforeEach(async () => {
  await connected(sql).query("DELETE FROM date_column_probe");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await prisma?.$disconnect();
  await sql?.query("DROP TABLE IF EXISTS date_column_probe");
  await sql?.end();
  if (folder !== undefined) {
    rmSync(folder, { recursive: true, force: true });
  }
});

describe.each([
  ["America/New_York", 3],
  ["Pacific/Kiritimati", 4],
])("a date column on a server in %s", (serverZone, localDateOfUtcMidnight) => {
  beforeEach(() => {
    vi.stubEnv("TZ", serverZone);
    expect(new Date("2026-03-04T00:00:00.000Z").getDate()).toBe(
      localDateOfUtcMidnight,
    );
  });

  it.each(["2026-03-04", "0100-01-01", "9999-12-31"])(
    "stores %s and reads it back as the same day",
    async (day) => {
      await connected(prisma).dateColumnProbe.create({
        data: { id: 1, day: dayToDateColumn(day) },
      });

      const stored = await connected(sql).query(
        "SELECT day::text AS day FROM date_column_probe",
      );
      expect(stored.rows).toEqual([{ day }]);

      const row = await connected(prisma).dateColumnProbe.findUniqueOrThrow({
        where: { id: 1 },
      });
      expect(dateColumnToDay(row.day)).toBe(day);
    },
  );

  it("finds the rows from the first day through the last day of a range", async () => {
    await connected(sql).query(
      `INSERT INTO date_column_probe (id, day)
       VALUES (1, '2026-02-28'), (2, '2026-03-01'), (3, '2026-03-31'), (4, '2026-04-01')`,
    );

    const rows = await connected(prisma).dateColumnProbe.findMany({
      where: {
        day: {
          gte: dayToDateColumn("2026-03-01"),
          lte: dayToDateColumn("2026-03-31"),
        },
      },
      orderBy: { id: "asc" },
    });

    expect(rows.map(({ id }) => id)).toEqual([2, 3]);
  });
});
