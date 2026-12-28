import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import {
  audited,
  auditProbe,
  recordInTheRealRegistry,
  resetRegistryProbe,
} from "@/shared/lib/import/__tests__/import-registry.fixture";
import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import {
  accountTables,
  ANNA,
  MAREK_ID,
  MAREK_WITH_HASH,
  membershipsOf,
  ORG_A,
  peopleFile,
  PIOTR_BLOCKED,
  seedPeopleWorld,
} from "./admin-import-users.fixture";
import {
  pauseWriteFor,
  startImportProcess,
  type PausedWrite,
} from "./admin-import-users-process.fixture";

const ZOFIA = {
  sourceId: "20",
  email: "zofia@example.com",
  name: "Zofia Bor",
  status: "active",
  emailVerified: true,
  role: "member",
};
const { host, pathname } = new URL(process.env.DATABASE_URL ?? "");

let directory: string;
let logged: string[];
let errors: string[];

beforeAll(recordInTheRealRegistry);

beforeEach(async () => {
  await resetDatabase();
  resetRegistryProbe();
  await seedPeopleWorld();
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "import-people-stop-"));
  logged = [];
  errors = [];
});

afterEach(() => {
  fs.rmSync(directory, { recursive: true, force: true });
});

afterAll(async () => {
  await prisma.$disconnect();
});

function argumentsFor(content: unknown, ...flags: string[]): string[] {
  const file = path.join(directory, "people.json");
  fs.writeFileSync(file, JSON.stringify(content));
  return [
    "--file",
    file,
    "--organization",
    "acme",
    "--actor",
    "olga@example.com",
    "--allow-owners",
    "--apply",
    "--target",
    `${host}${pathname}`,
    ...flags,
  ];
}

async function run(argv: string[]): Promise<number> {
  const { importPeopleCommand } = await import("../lib/admin-import-users");
  return importPeopleCommand(argv, {
    log: (line) => {
      logged.push(line);
    },
    error: (line) => {
      errors.push(line);
    },
  });
}

async function importedEmails(): Promise<string[]> {
  const users = await prisma.user.findMany({
    where: { email: { in: [ANNA.email, MAREK_WITH_HASH.email, ZOFIA.email] } },
    orderBy: { email: "asc" },
    select: { email: true },
  });
  return users.map(({ email }) => email);
}

describe("an import that gets a stop signal while it writes the second person of three", () => {
  let paused: PausedWrite;

  beforeEach(async () => {
    paused = await pauseWriteFor("members", "user_id", MAREK_ID);
  });

  afterEach(async () => {
    await paused.remove();
  });

  it.each(["SIGINT", "SIGTERM"] as const)(
    "finishes that person, stops, and continues with the same command (%s)",
    async (signal) => {
      const argv = argumentsFor(
        peopleFile(ANNA, MAREK_WITH_HASH, ZOFIA),
        "--map",
        path.join(directory, "users.json"),
      );
      const child = startImportProcess(argv);
      try {
        await paused.reached();
        child.signal(signal);
        // WHY: a slow child could start the third person before it handles the signal.
        await child.printed(/Stopping after the current person/);
        await paused.goOn();
        const { exitCode, output } = await child.finished();

        expect(output).toMatch(/\b2 of 3\b/);
        expect(output).toMatch(/same command/i);
        expect(exitCode).toBe(1);
      } finally {
        await child.stop();
      }
      expect(await importedEmails()).toEqual([
        "anna@example.com",
        "marek@example.com",
      ]);
      expect(await membershipsOf(MAREK_ID)).toEqual([
        { organizationId: ORG_A, role: "member" },
      ]);
      expect(fs.readdirSync(directory)).toEqual(["people.json"]);

      await expect(run(argv)).resolves.toBe(0);

      expect(logged).toContain("created: 1");
      expect(logged).toContain("skipped: 2");
      expect(
        JSON.parse(fs.readFileSync(path.join(directory, "users.json"), "utf8")),
      ).toEqual({
        "17": "958d883a-554d-531e-b6ec-d4f15fbbf01c",
        "18": "becf7963-eb50-56ba-8717-48edfcb4427e",
        "20": "d62494ea-ea26-5559-8edf-fd28a230786d",
      });
    },
  );
});

describe("importPeopleCommand that gets a stop signal", () => {
  const SIGNALS = ["SIGINT", "SIGTERM"] as const;
  let paused: PausedWrite;

  beforeEach(async () => {
    paused = await pauseWriteFor("members", "user_id", MAREK_ID);
  });

  afterEach(async () => {
    await paused.remove();
  });

  it.each(SIGNALS)(
    "stops after the current person, says how many are done, and listens no more (%s)",
    async (signal) => {
      const before = SIGNALS.map((name) => process.listeners(name));
      const others = new Set<unknown>(process.listeners(signal));
      const running = run(
        argumentsFor(
          peopleFile(ANNA, MAREK_WITH_HASH, ZOFIA),
          "--map",
          path.join(directory, "users.json"),
        ),
      );
      await paused.reached();
      const added = process
        .listeners(signal)
        .filter((listener) => !others.has(listener));

      expect(added).toHaveLength(1);
      added.forEach((listener) => listener(signal));
      added.forEach((listener) => listener(signal));
      await paused.goOn();

      await expect(running).resolves.toBe(1);
      expect(logged).toEqual([
        `Database: ${host}${pathname}`,
        "Import",
        "Stopping after the current person...",
      ]);
      expect(errors).toEqual([
        "Stopped: 2 of 3 people are done, and each of them is complete. Run the same command again to continue. It skips the people who are done.",
      ]);
      expect(await importedEmails()).toEqual([
        "anna@example.com",
        "marek@example.com",
      ]);
      expect(fs.readdirSync(directory)).toEqual(["people.json"]);
      expect(SIGNALS.map((name) => process.listeners(name))).toEqual(before);
    },
  );
});

describe("the last lines of an import", () => {
  const COUNTS_OF_ONE = [
    "created: 1",
    "createdBlocked: 0",
    "finished: 0",
    "skipped: 0",
    "blocked: 0",
    "stillBlocked: 0",
    "notMembers: 0",
    "new members with the role member: 1",
  ];

  it("are the counts without --map", async () => {
    await expect(run(argumentsFor(peopleFile(MAREK_WITH_HASH)))).resolves.toBe(
      0,
    );

    expect(logged).toEqual([
      `Database: ${host}${pathname}`,
      "Import",
      ...COUNTS_OF_ONE,
    ]);
    expect(errors).toEqual([]);
  });

  it("name the file of --map, and no draft of it stays", async () => {
    await expect(
      run(
        argumentsFor(
          peopleFile(MAREK_WITH_HASH),
          "--map",
          path.join(directory, "users.json"),
        ),
      ),
    ).resolves.toBe(0);

    expect(logged.at(-1)).toBe(
      "The file of --map has the new id of every person.",
    );
    expect(fs.readdirSync(directory)).toEqual(["people.json", "users.json"]);
  });

  it("say that the people are saved when the file of --map cannot be written then", async () => {
    const map = path.join(directory, "users.json");
    auditProbe.beforeRecord = async () => {
      fs.mkdirSync(map);
    };

    await expect(
      run(argumentsFor(peopleFile(MAREK_WITH_HASH), "--map", map)),
    ).resolves.toBe(1);

    expect(errors).toEqual([
      "The people are saved, but the file of --map could not be written. Run the same command again: it skips the saved people and writes the file.",
    ]);
    expect(await importedEmails()).toEqual(["marek@example.com"]);
    expect(fs.readdirSync(directory)).toEqual(["people.json", "users.json"]);
    expect(fs.readdirSync(map)).toEqual([]);
  });
});

describe("an import whose audit entry cannot be written", () => {
  it("saves the people, says that an entry is missing and ends with 1", async () => {
    let calls = 0;
    auditProbe.beforeRecord = async () => {
      calls += 1;
      if (calls === 1) {
        throw new Error("Confidential 4711");
      }
    };

    await expect(
      run(argumentsFor(peopleFile(ANNA, MAREK_WITH_HASH))),
    ).resolves.toBe(1);

    expect(audited).toHaveLength(1);
    expect(logged).toContain("created: 2");
    expect(errors).toEqual([
      "Row 1: the person is saved, but the audit entry could not be written (Error). Another run does not write it, so note it down.",
    ]);
    expect([...logged, ...errors].join("\n")).not.toContain("Confidential");
    expect(await importedEmails()).toEqual([
      "anna@example.com",
      "marek@example.com",
    ]);
  });

  it("says so also when the entry of a suspension is missing", async () => {
    await run(argumentsFor(peopleFile(MAREK_WITH_HASH)));
    auditProbe.beforeRecord = async () => {
      throw new Error("Confidential 4711");
    };

    await expect(
      run(argumentsFor(peopleFile({ ...MAREK_WITH_HASH, status: "blocked" }))),
    ).resolves.toBe(1);

    expect(errors).toContainEqual(expect.stringMatching(/audit/i));
    expect(
      await prisma.user.count({ where: { id: MAREK_ID, banned: true } }),
    ).toBe(1);
  });
});

describe("the progress of a long import", () => {
  it("is one line after every 500 people", { timeout: 300_000 }, async () => {
    const people = Array.from({ length: 1001 }, (_, index) => ({
      ...PIOTR_BLOCKED,
      sourceId: `old-${index}`,
      email: `old-${index}@example.com`,
    }));

    await expect(run(argumentsFor(peopleFile(...people)))).resolves.toBe(0);

    expect(logged.filter((line) => line.includes("of 1001"))).toEqual([
      expect.stringMatching(/\b500 of 1001\b/),
      expect.stringMatching(/\b1000 of 1001\b/),
    ]);
    expect(logged).toContain("createdBlocked: 1001");
    expect((await accountTables()).members).toHaveLength(2);
  });
});
