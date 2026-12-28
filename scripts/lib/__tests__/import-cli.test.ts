// @vitest-environment node
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { z } from "zod";

const mocks = vi.hoisted(() => ({
  PrismaPg: vi.fn(),
  query: vi.fn(),
}));

vi.mock("@prisma/adapter-pg", () => ({ PrismaPg: mocks.PrismaPg }));
vi.mock("@/generated/prisma/client", async (importOriginal) => {
  const client = {
    organization: { findUnique: mocks.query },
    member: { findFirst: mocks.query },
    $transaction: mocks.query,
    $extends: () => client,
  };
  return {
    ...(await importOriginal<object>()),
    PrismaClient: function PrismaClient() {
      return client;
    },
  };
});

const ORGANIZATION = "0190a000-0000-7000-8000-00000000a001";
const ACTOR = "0190a000-0000-7000-8000-00000000c001";
const WHO = ["--organization", ORGANIZATION, "--actor", ACTOR];
const FIRST = "postgresql://first.example.com:5432/app";
const SECOND = "postgresql://second.example.com:5432/app";
const USAGE =
  "Usage: --organization <id> --actor <user id> [--users <file>] [--target <host>:<port>/<database>] [--apply]";

const globalHolder = globalThis as unknown as Record<string, unknown>;
const readRows = vi.fn();
let output: string[];

async function runLoadedWith(
  { atLoad, later }: { atLoad: string | undefined; later?: string },
  argv: string[],
): Promise<number> {
  vi.stubEnv("DATABASE_URL", atLoad);
  const { importCommand } = await import("../import-cli");
  const { defineImport, defineImportStep } =
    await import("@/shared/lib/import/define-import");
  if (later !== undefined) {
    vi.stubEnv("DATABASE_URL", later);
  }
  return importCommand(argv, {
    definition: defineImport({
      key: "old-app",
      steps: [
        defineImportStep({
          name: "people",
          row: z.object({ id: z.string() }),
          write: async () => "created",
        }),
      ],
    }),
    readRows,
    log: (line: string) => {
      output.push(line);
    },
    error: (line: string) => {
      output.push(line);
    },
  });
}

function forgetCachedClients() {
  delete globalHolder.prisma;
  delete globalHolder.authPrisma;
}

beforeAll(async () => {
  await import("../import-cli");
}, 60_000);

beforeEach(() => {
  forgetCachedClients();
  vi.resetModules();
  vi.stubEnv("PGPORT", undefined);
  mocks.PrismaPg.mockReset().mockImplementation(function () {
    return {};
  });
  mocks.query.mockReset().mockResolvedValue(null);
  readRows.mockReset().mockResolvedValue({ people: [{ id: "1" }] });
  output = [];
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  forgetCachedClients();
});

describe("the database that the import command names", () => {
  it.each([
    ["does not change", undefined],
    ["changes after the client was created", SECOND],
  ])("is the one of the client when DATABASE_URL %s", async (_name, later) => {
    await expect(runLoadedWith({ atLoad: FIRST, later }, WHO)).resolves.toBe(1);

    expect(output).toEqual([
      "Database: first.example.com:5432/app",
      "Dry run: nothing is saved without --apply",
      "There is no organization 0190a000-0000-7000-8000-00000000a001",
    ]);
  });

  it("is the one that --apply accepts", async () => {
    await runLoadedWith({ atLoad: FIRST, later: SECOND }, [
      ...WHO,
      "--apply",
      "--target",
      "first.example.com:5432/app",
    ]);

    expect(output.slice(0, 2)).toEqual([
      "Database: first.example.com:5432/app",
      "Import",
    ]);
    expect(readRows).toHaveBeenCalledTimes(1);
  });

  it("is compared with --target, not the later DATABASE_URL", async () => {
    await expect(
      runLoadedWith({ atLoad: FIRST, later: SECOND }, [
        ...WHO,
        "--apply",
        "--target",
        "second.example.com:5432/app",
      ]),
    ).resolves.toBe(1);

    expect(output).toEqual([
      "--target is second.example.com:5432/app, but DATABASE_URL is first.example.com:5432/app",
    ]);
    expect(readRows).not.toHaveBeenCalled();
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it.each([
    ["missing", undefined, undefined],
    ["empty", "", undefined],
    ["missing until the client was created", undefined, SECOND],
  ])(
    "is not contacted when DATABASE_URL is %s",
    async (_name, atLoad, later) => {
      await expect(runLoadedWith({ atLoad, later }, WHO)).resolves.toBe(1);

      expect(output).toEqual([
        "DATABASE_URL is not set, so no database was contacted.",
      ]);
      expect(readRows).not.toHaveBeenCalled();
      expect(mocks.query).not.toHaveBeenCalled();
    },
  );

  it("needs its port when PGPORT is set", async () => {
    vi.stubEnv("PGPORT", "6432");

    await expect(
      runLoadedWith({ atLoad: "postgresql://first.example.com/app" }, [
        ...WHO,
        "--apply",
        "--target",
        "first.example.com:5432/app",
      ]),
    ).resolves.toBe(1);

    expect(output).toEqual([
      "PGPORT is set and DATABASE_URL has no port. Write the port in DATABASE_URL.",
    ]);
    expect(readRows).not.toHaveBeenCalled();
    expect(mocks.query).not.toHaveBeenCalled();
  });
});

describe("the messages of the import command", () => {
  it.each([
    ["an unknown option", [...WHO, "--yes"]],
    ["a missing organization", ["--actor", ACTOR]],
    ["a missing person", ["--organization", ORGANIZATION]],
  ])("show the usage for %s", async (_name, argv) => {
    await expect(runLoadedWith({ atLoad: FIRST }, argv)).resolves.toBe(1);

    expect(output).toEqual([USAGE]);
    expect(readRows).not.toHaveBeenCalled();
  });

  it("show only the name of an error that quotes the data", async () => {
    readRows.mockImplementation(async () => JSON.parse("Confidential 4711"));

    await expect(runLoadedWith({ atLoad: FIRST }, WHO)).resolves.toBe(1);

    expect(output).toEqual([
      "Database: first.example.com:5432/app",
      "Dry run: nothing is saved without --apply",
      "The import failed: SyntaxError",
    ]);
    expect(mocks.query).not.toHaveBeenCalled();
  });
});
