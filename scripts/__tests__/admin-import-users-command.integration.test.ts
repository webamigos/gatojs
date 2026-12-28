import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import {
  accountTables,
  ANNA,
  CORRECT_HORSE_HASH,
  MAREK,
  MAREK_BLOCKED,
  MAREK_ID,
  peopleFile,
  PIOTR_BLOCKED,
  seedPeopleWorld,
} from "./admin-import-users.fixture";

const {
  host,
  pathname,
  username: USER,
  password: PASSWORD,
} = new URL(process.env.DATABASE_URL ?? "");
const TARGET = `${host}${pathname}`;
const APPLY = ["--apply", "--target", TARGET];
const RIGHTS = 0o777;

let directory: string;
let logged: string[];
let errors: string[];

function write(name: string, content: unknown): string {
  const file = path.join(directory, name);
  fs.writeFileSync(file, JSON.stringify(content));
  return file;
}

async function run(content: unknown, ...flags: string[]): Promise<number> {
  const { importPeopleCommand } = await import("../lib/admin-import-users");
  return importPeopleCommand(
    [
      "--file",
      write("people.json", content),
      "--organization",
      "acme",
      "--actor",
      "olga@example.com",
      ...flags,
    ],
    {
      log: (line) => {
        logged.push(line);
      },
      error: (line) => {
        errors.push(line);
      },
    },
  );
}

function shown(): string {
  return [...logged, ...errors].join("\n");
}

beforeEach(async () => {
  await resetDatabase();
  await seedPeopleWorld();
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "import-people-"));
  logged = [];
  errors = [];
});

afterEach(() => {
  fs.rmSync(directory, { recursive: true, force: true });
  expect(shown()).not.toContain(`${USER}:${PASSWORD}`);
  expect(shown()).not.toContain("745fef53599e60a7a13fd872b6bf670c");
  expect(shown()).not.toContain("ab5411c8796cff4e162487ef5a9facf4");
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("admin:import-users without --apply", () => {
  it("prints the database, the counts, the people per role and each owner, and saves nothing", async () => {
    const before = await accountTables();

    await expect(
      run(peopleFile(ANNA, MAREK, PIOTR_BLOCKED), "--allow-owners"),
    ).resolves.toBe(0);

    expect(logged).toContain(`Database: ${TARGET}`);
    expect(shown()).toMatch(/dry run/i);
    expect(logged).toEqual(
      expect.arrayContaining([
        "created: 2",
        "createdBlocked: 1",
        "finished: 0",
        "skipped: 0",
        "blocked: 0",
        "stillBlocked: 0",
        "notMembers: 0",
      ]),
    );
    expect(logged).toContainEqual(expect.stringMatching(/\bmember\b.*\b1\b/));
    expect(logged).toContainEqual(expect.stringMatching(/\bowner\b.*\b1\b/));
    expect(shown()).toContain("anna@example.com");
    expect(errors).toEqual([]);
    expect(await accountTables()).toEqual(before);
  });

  it("does not write the map file", async () => {
    const map = path.join(directory, "users.json");

    await expect(run(peopleFile(MAREK), "--map", map)).resolves.toBe(0);

    expect(fs.existsSync(map)).toBe(false);
  });

  it("does a dry run with the right --target", async () => {
    await expect(run(peopleFile(MAREK), "--target", TARGET)).resolves.toBe(0);

    expect(await prisma.user.count()).toBe(3);
  });

  it("is refused with a wrong --target", async () => {
    await expect(
      run(peopleFile(MAREK), "--target", "localhost:5432/other"),
    ).resolves.toBe(1);

    expect(errors).toEqual([
      `--target is localhost:5432/other, but DATABASE_URL is ${TARGET}`,
    ]);
  });
});

describe("admin:import-users with --apply", () => {
  it("saves the people", async () => {
    await expect(run(peopleFile(MAREK), ...APPLY)).resolves.toBe(0);

    expect(logged).toContain("created: 1");
    expect(shown()).not.toMatch(/dry run/i);
    expect(
      await prisma.user.count({ where: { email: "marek@example.com" } }),
    ).toBe(1);
  });

  it.each([
    ["without --target", ["--apply"]],
    [
      "with another database",
      ["--apply", "--target", "db.example.com:5432/other"],
    ],
  ])("saves nobody %s", async (_name, flags) => {
    const before = await accountTables();

    await expect(run(peopleFile(MAREK), ...flags)).resolves.toBe(1);

    expect(errors.join("\n")).toContain(TARGET);
    expect(await accountTables()).toEqual(before);
  });

  it("refuses an owner without --allow-owners", async () => {
    const before = await accountTables();

    await expect(run(peopleFile(MAREK, ANNA), ...APPLY)).resolves.toBe(1);

    expect(errors).toContainEqual(expect.stringMatching(/\brow 2\b.*\brole\b/));
    expect(await accountTables()).toEqual(before);
  });

  it("prints every problem with its row and field, and saves nobody", async () => {
    const before = await accountTables();

    await expect(
      run(
        peopleFile(
          MAREK,
          { ...ANNA, status: "deleted" },
          { ...PIOTR_BLOCKED, passwordHash: `x${CORRECT_HORSE_HASH}` },
        ),
        "--allow-owners",
        ...APPLY,
      ),
    ).resolves.toBe(1);

    expect(errors).toContainEqual(
      expect.stringMatching(/\brow 2\b.*\bstatus\b/),
    );
    expect(errors).toContainEqual(
      expect.stringMatching(/\brow 3\b.*\bpasswordHash\b/),
    );
    expect(await accountTables()).toEqual(before);
  });

  it("names the people who stay blocked and ends with 0", async () => {
    await run(peopleFile(MAREK_BLOCKED), ...APPLY);
    logged = [];

    await expect(run(peopleFile(MAREK), ...APPLY)).resolves.toBe(0);

    expect(logged).toContain("stillBlocked: 1");
    expect(shown()).toContain("marek@example.com");
    expect(
      await prisma.user.count({ where: { id: MAREK_ID, banned: true } }),
    ).toBe(1);
  });

  it("names an existing person who is blocked, first in a dry run", async () => {
    await run(peopleFile(MAREK), ...APPLY);
    for (const flags of [[], APPLY]) {
      logged = [];

      await expect(run(peopleFile(MAREK_BLOCKED), ...flags)).resolves.toBe(0);

      expect(logged).toContain("blocked: 1");
      expect(logged).toContain("createdBlocked: 0");
      expect(shown()).toContain("marek@example.com");
    }
  });

  it("warns about a row with another email than the account, and ends with 0", async () => {
    await run(peopleFile(MAREK), ...APPLY);
    logged = [];

    await expect(
      run(
        peopleFile(PIOTR_BLOCKED, { ...MAREK, email: "eve@example.com" }),
        ...APPLY,
      ),
    ).resolves.toBe(0);

    expect([...logged, ...errors]).toContainEqual(
      expect.stringMatching(/^(?=.*\brows? 2\b)(?=.*email)/i),
    );
  });

  it("names the row whose hash is not used", async () => {
    await run(peopleFile(MAREK), ...APPLY);
    await prisma.member.deleteMany({ where: { userId: MAREK_ID } });
    await prisma.account.create({
      data: { userId: MAREK_ID, providerId: "google", accountId: "google-18" },
    });
    logged = [];

    await expect(
      run(
        peopleFile(PIOTR_BLOCKED, {
          ...MAREK,
          passwordHash: CORRECT_HORSE_HASH,
        }),
        "--add-memberships",
        ...APPLY,
      ),
    ).resolves.toBe(0);

    expect([...logged, ...errors]).toContainEqual(
      expect.stringMatching(/^(?=.*\brows? 2\b)(?=.*(hash|password))/i),
    );
  });

  it("names the people without a membership and the flag that adds them, and ends with 0", async () => {
    await run(peopleFile(MAREK), ...APPLY);
    await prisma.member.deleteMany({ where: { userId: MAREK_ID } });
    const before = await accountTables();
    logged = [];

    await expect(run(peopleFile(MAREK), ...APPLY)).resolves.toBe(0);

    expect(logged).toContain("notMembers: 1");
    expect(shown()).toContain("marek@example.com");
    expect(shown()).toContain("--add-memberships");
    expect(await accountTables()).toEqual(before);
  });

  it("adds the people without a membership with --add-memberships", async () => {
    await run(peopleFile(MAREK), ...APPLY);
    await prisma.member.deleteMany({ where: { userId: MAREK_ID } });
    logged = [];

    await expect(
      run(peopleFile(MAREK), "--add-memberships", ...APPLY),
    ).resolves.toBe(0);

    expect(logged).toContain("finished: 1");
    expect(shown()).toContain("marek@example.com");
    expect(logged).toContain("notMembers: 0");
    expect(await prisma.member.count({ where: { userId: MAREK_ID } })).toBe(1);
  });

  it.each([
    ["an unknown organization", ["--organization", "gamma"]],
    ["a person who may not import", ["--actor", "celina@example.com"]],
  ])("ends with 1 and one message for %s", async (_name, flags) => {
    const before = await accountTables();

    await expect(run(peopleFile(MAREK), ...flags, ...APPLY)).resolves.toBe(1);

    expect(errors).toHaveLength(1);
    expect(errors[0]).not.toBe("");
    expect(await accountTables()).toEqual(before);
  });
});

describe("the --map file of admin:import-users", () => {
  function mapFile(): string {
    return path.join(directory, "users.json");
  }

  function rights(file: string): number {
    return fs.statSync(file).mode & RIGHTS;
  }

  it("holds the ids of all people, also blocked ones, and only its owner can read it", async () => {
    await expect(
      run(
        peopleFile(ANNA, MAREK, PIOTR_BLOCKED),
        "--allow-owners",
        "--map",
        mapFile(),
        ...APPLY,
      ),
    ).resolves.toBe(0);

    expect(JSON.parse(fs.readFileSync(mapFile(), "utf8"))).toEqual({
      "17": "958d883a-554d-531e-b6ec-d4f15fbbf01c",
      "18": "becf7963-eb50-56ba-8717-48edfcb4427e",
      "19": "23949d2b-9c6d-5fbd-8747-a35ed9a9fc24",
    });
    expect(rights(mapFile())).toBe(0o600);
  });

  it("replaces an older file and takes away its wider rights", async () => {
    fs.writeFileSync(mapFile(), `{"99":"${"x".repeat(500)}"}`);
    fs.chmodSync(mapFile(), 0o644);

    await run(peopleFile(MAREK), "--map", mapFile(), ...APPLY);

    expect(JSON.parse(fs.readFileSync(mapFile(), "utf8"))).toEqual({
      "18": "becf7963-eb50-56ba-8717-48edfcb4427e",
    });
    expect(rights(mapFile())).toBe(0o600);
  });

  it("is written again, complete, by a run that skips everybody", async () => {
    await run(peopleFile(MAREK, PIOTR_BLOCKED), ...APPLY);

    await run(peopleFile(MAREK, PIOTR_BLOCKED), "--map", mapFile(), ...APPLY);

    expect(JSON.parse(fs.readFileSync(mapFile(), "utf8"))).toEqual({
      "18": "becf7963-eb50-56ba-8717-48edfcb4427e",
      "19": "23949d2b-9c6d-5fbd-8747-a35ed9a9fc24",
    });
  });

  it("is not written when a row has a problem", async () => {
    await expect(
      run(
        peopleFile(MAREK, { ...PIOTR_BLOCKED, role: "superadmin" }),
        "--map",
        mapFile(),
        ...APPLY,
      ),
    ).resolves.toBe(1);

    expect(fs.existsSync(mapFile())).toBe(false);
  });

  it.each([
    ["in a folder that does not exist", () => ["missing", "users.json"]],
    ["that is a folder", () => ["."]],
  ])("%s stops the run before anybody is created", async (_name, parts) => {
    const before = await accountTables();
    const map = path.join(directory, ...parts());

    await expect(run(peopleFile(MAREK), "--map", map, ...APPLY)).resolves.toBe(
      1,
    );

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("--map");
    expect(await accountTables()).toEqual(before);
  });

  it("stays as it was when the person may not import", async () => {
    fs.writeFileSync(mapFile(), '{"1":"kept"}');

    await expect(
      run(
        peopleFile(MAREK),
        "--actor",
        "celina@example.com",
        "--map",
        mapFile(),
        ...APPLY,
      ),
    ).resolves.toBe(1);

    expect(fs.readFileSync(mapFile(), "utf8")).toBe('{"1":"kept"}');
  });

  it("stays as it was when a row has a problem", async () => {
    fs.writeFileSync(mapFile(), '{"1":"kept"}');

    await run(
      peopleFile({ ...MAREK, role: "superadmin" }),
      "--map",
      mapFile(),
      ...APPLY,
    );

    expect(fs.readFileSync(mapFile(), "utf8")).toBe('{"1":"kept"}');
  });
});
