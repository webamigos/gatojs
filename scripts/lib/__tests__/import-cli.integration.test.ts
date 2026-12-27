import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { z } from "zod";
import { prisma } from "@/shared/lib/prisma";
import {
  defineImport,
  defineImportStep,
} from "@/shared/lib/import/define-import";
import {
  ORG_A,
  ORG_B,
  SAME_TITLE_IN_ROW_2,
  seedImportWorld,
  setupRow,
  setupsImport,
  setupTitlesOf,
  THREE_ROWS,
  type ImportWorld,
} from "@/shared/lib/import/__tests__/import-world.fixture";
import { resetDatabase } from "@/test/integration/database";
import { rowsOfOrganization } from "@/test/integration/organization-rows";
import { importCommand } from "../import-cli";

const {
  host,
  pathname,
  username: USER,
  password: PASSWORD,
} = new URL(process.env.DATABASE_URL ?? "");
const TARGET = `${host}${pathname}`;
const DATABASE = pathname.slice(1);
const CREDENTIALS = `${USER}:${PASSWORD}`;

let world: ImportWorld;
let rowsOfB: Awaited<ReturnType<typeof rowsOfOrganization>>;
let directory: string;
let output: string[];

const readRows = vi.fn();

function run(
  argv: string[],
  options: { definition?: ReturnType<typeof defineImport> } = {},
): Promise<number> {
  return importCommand(argv, {
    definition: setupsImport,
    readRows,
    log: (line: string) => {
      output.push(line);
    },
    error: (line: string) => {
      output.push(line);
    },
    ...options,
  });
}

const who = () => ["--organization", ORG_A, "--actor", world.anna];
const APPLY = ["--apply", "--target", TARGET];

function writeUsers(content: string): string {
  const file = path.join(directory, "users.json");
  fs.writeFileSync(file, content);
  return file;
}

const authorsImport = defineImport({
  key: "old-app",
  steps: [
    defineImportStep({
      name: "setups",
      row: setupRow,
      write: async (_tx, row, ctx) =>
        ctx.userId(row.id) === null ? "skipped" : "created",
    }),
  ],
});

beforeEach(async () => {
  await resetDatabase();
  world = await seedImportWorld();
  rowsOfB = await rowsOfOrganization(ORG_B);
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "import-cli-"));
  output = [];
  readRows.mockResolvedValue({ setups: THREE_ROWS });
});

afterEach(async () => {
  vi.unstubAllEnvs();
  fs.rmSync(directory, { recursive: true, force: true });
  expect(await rowsOfOrganization(ORG_B)).toEqual(rowsOfB);
  expect(output.join("\n")).not.toContain(CREDENTIALS);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the import command", () => {
  it("without --apply prints the counts and the database, and saves nothing", async () => {
    await expect(run(who())).resolves.toBe(0);

    const shown = output.join("\n");
    expect(shown).toContain("created: 3");
    expect(shown).toContain("skipped: 0");
    expect(shown).toContain(TARGET);
    expect(await setupTitlesOf(ORG_A)).toEqual([]);
  });

  it("with --apply and the right target saves the rows, and skips them the next time", async () => {
    await expect(run([...who(), ...APPLY])).resolves.toBe(0);
    expect(output.join("\n")).toContain("created: 3");
    output = [];

    await expect(run([...who(), ...APPLY])).resolves.toBe(0);

    const shown = output.join("\n");
    expect(shown).toContain("created: 0");
    expect(shown).toContain("skipped: 3");
    expect(await setupTitlesOf(ORG_A)).toEqual(["first", "second", "third"]);
  });

  it.each([
    ["a dry run", []],
    ["--apply", APPLY],
  ])(
    "prints the step, row and field of bad rows without the value and ends with 1 in %s",
    async (_name, flags) => {
      readRows.mockResolvedValue({
        setups: [
          THREE_ROWS[0],
          { ...THREE_ROWS[1], finishedAt: "Confidential text" },
        ],
      });

      await expect(run([...who(), ...flags])).resolves.toBe(1);

      expect(output).toContainEqual(
        expect.stringMatching(/setups.*\b2\b.*finishedAt/),
      );
      expect(output.join("\n")).not.toContain("Confidential");
      expect(await setupTitlesOf(ORG_A)).toEqual([]);
    },
  );

  it("prints the step and the source id of a database error and ends with 1", async () => {
    readRows.mockResolvedValue({ setups: SAME_TITLE_IN_ROW_2 });

    await expect(run([...who(), ...APPLY])).resolves.toBe(1);

    expect(output).toContainEqual(expect.stringMatching(/setups.*\b18\b/));
    expect(output).toContain(
      "setups, row 2, source id 18: PrismaClientKnownRequestError P2002",
    );
    expect(await setupTitlesOf(ORG_A)).toEqual(["first"]);
  });

  it("names a row that is not an object and a failed row without an id", async () => {
    const notesImport = defineImport({
      key: "old-app",
      steps: [
        defineImportStep({
          name: "notes",
          row: z.object({ text: z.string() }),
          write: async () => {
            throw new Error("boom");
          },
        }),
      ],
    });
    readRows.mockResolvedValueOnce({ notes: [null] });
    await expect(run(who(), { definition: notesImport })).resolves.toBe(1);
    readRows.mockResolvedValueOnce({ notes: [{ text: "a note" }] });
    await expect(run(who(), { definition: notesImport })).resolves.toBe(1);

    expect(output).toContain("notes, row 1: (the row)");
    expect(output).toContain("notes, row 1, source id (none): Error");
  });

  it.each([
    ["--apply without --target", ["--apply"], [TARGET]],
    [
      "--apply with another database",
      ["--apply", "--target", "localhost:5432/other"],
      [TARGET, "localhost:5432/other"],
    ],
    [
      "--apply with the same database on another server",
      ["--apply", "--target", `db.example.com:5432/${DATABASE}`],
      [TARGET, `db.example.com:5432/${DATABASE}`],
    ],
  ])(
    "refuses %s before it reads the source",
    async (_name, flags, addresses) => {
      await expect(run([...who(), ...flags])).resolves.toBe(1);

      for (const address of addresses) {
        expect(output.join("\n")).toContain(address);
      }
      expect(readRows).not.toHaveBeenCalled();
      expect(await setupTitlesOf(ORG_A)).toEqual([]);
    },
  );

  it.each([
    ["no --organization", () => ["--actor", world.anna]],
    ["no --actor", () => ["--organization", ORG_A]],
    ["an unknown option", () => [...who(), "--yes"]],
  ])("refuses %s before it reads the source", async (_name, argv) => {
    await expect(run(argv())).resolves.toBe(1);

    expect(output.join("\n")).not.toBe("");
    expect(readRows).not.toHaveBeenCalled();
  });

  it("refuses a wrong --target also without --apply, before it reads the source", async () => {
    await expect(
      run([...who(), "--target", "localhost:5432/app"]),
    ).resolves.toBe(1);

    expect(output.join("\n")).toContain("localhost:5432/app");
    expect(output.join("\n")).toContain(TARGET);
    expect(readRows).not.toHaveBeenCalled();
  });

  it("does a dry run when the right --target is given without --apply", async () => {
    await expect(run([...who(), "--target", TARGET])).resolves.toBe(0);

    expect(output.join("\n")).toContain("created: 3");
    expect(await setupTitlesOf(ORG_A)).toEqual([]);
  });

  it("prints and writes to the database of the client after DATABASE_URL changes", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://other.example.com:5432/other");

    await expect(run([...who(), ...APPLY])).resolves.toBe(0);

    const [connected] = await prisma.$queryRaw<{ name: string }[]>`
      SELECT current_database()::text AS name`;
    expect(connected).toEqual({ name: DATABASE });
    expect(output[0]).toBe(`Database: ${TARGET}`);
    expect(output.join("\n")).not.toContain("other.example.com");
    expect(await setupTitlesOf(ORG_A)).toEqual(["first", "second", "third"]);
  });

  it("refuses the address that DATABASE_URL got after the client was created", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://other.example.com:5432/other");

    await expect(
      run([...who(), "--apply", "--target", "other.example.com:5432/other"]),
    ).resolves.toBe(1);

    expect(output).toEqual([
      `--target is other.example.com:5432/other, but DATABASE_URL is ${TARGET}`,
    ]);
    expect(readRows).not.toHaveBeenCalled();
    expect(await setupTitlesOf(ORG_A)).toEqual([]);
  });

  it.each([
    ["a dry run", []],
    ["--apply", APPLY],
  ])(
    "ends with 1 and names the unknown step of the rows in %s",
    async (_name, flags) => {
      readRows.mockResolvedValue({ setups: THREE_ROWS, seups: THREE_ROWS });

      await expect(run([...who(), ...flags])).resolves.toBe(1);

      expect(output).toContainEqual(expect.stringMatching(/\bseups\b/));
      expect(await setupTitlesOf(ORG_A)).toEqual([]);
    },
  );

  it("ends with 1 for a person who may not import", async () => {
    await expect(
      run(["--organization", ORG_A, "--actor", world.marek, ...APPLY]),
    ).resolves.toBe(1);

    expect(output.join("\n")).not.toBe("");
    expect(await setupTitlesOf(ORG_A)).toEqual([]);
  });

  it("gives the steps the users of the --users file", async () => {
    const file = writeUsers(JSON.stringify({ "17": world.marek }));

    await expect(
      run([...who(), "--users", file], { definition: authorsImport }),
    ).resolves.toBe(0);

    const shown = output.join("\n");
    expect(shown).toContain("created: 1");
    expect(shown).toContain("skipped: 2");
    expect(shown).toContain("unknownAuthors: 2");
  });

  it.each([
    ["is not JSON", "Confidential 4711"],
    ["is a list", '["Confidential 4711"]'],
    ["has a value that is not an id", '{"17":"Confidential 4711"}'],
    ["has a number", '{"17":4711}'],
  ])(
    "refuses a --users file that %s, without its content",
    async (_name, content) => {
      const file = writeUsers(content);

      await expect(run([...who(), "--users", file])).resolves.toBe(1);

      expect(output.join("\n")).toContain("--users");
      expect(output.join("\n")).not.toContain("4711");
      expect(output.join("\n")).not.toContain("Confidential");
    },
  );

  it("refuses a --users file that does not exist", async () => {
    await expect(
      run([...who(), "--users", path.join(directory, "missing.json")]),
    ).resolves.toBe(1);

    expect(output.join("\n")).toContain("--users");
  });
});
