// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fc, test } from "@fast-check/vitest";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const database = vi.hoisted(() => {
  const actor = {
    id: "0190a000-0000-7000-8000-00000000c001",
    email: "admin@example.com",
    name: "Admin",
    role: "admin",
    banned: false,
    banExpires: null,
  };
  const organization = {
    id: "0190a000-0000-7000-8000-00000000a001",
    slug: "acme",
    name: "Acme",
    timezone: null,
  };
  const calls: string[] = [];
  const failure: { current: Error | null } = { current: null };
  const rowsByModel: Record<string, { row: object; known: string[] }> = {
    user: { row: actor, known: [actor.email, actor.id] },
    organization: {
      row: organization,
      known: [`"${organization.slug}"`, organization.id],
    },
  };

  function answer(model: string, method: string, query: unknown): unknown {
    calls.push(`${model}.${method}`);
    if (failure.current !== null) {
      throw failure.current;
    }
    const asked = JSON.stringify(query ?? {});
    const stored = rowsByModel[model];
    const found = stored?.known.some((text) => asked.includes(text))
      ? [stored.row]
      : [];
    if (method.startsWith("findMany") || method === "groupBy") {
      return found;
    }
    if (method.startsWith("find")) {
      return found[0] ?? null;
    }
    if (method === "count") {
      return found.length;
    }
    throw new Error(`${model}.${method} writes`);
  }

  const modelOf = (model: string) =>
    new Proxy(
      {},
      {
        get: (_target, method) => async (query: unknown) =>
          answer(model, String(method), query),
      },
    );
  const client: object = new Proxy(
    {
      $extends: () => client,
      $on: () => undefined,
      $connect: async () => undefined,
      $disconnect: async () => undefined,
      $queryRaw: async () => [],
      $queryRawUnsafe: async () => [],
      $transaction: async (work: unknown) =>
        typeof work === "function"
          ? work(client)
          : Promise.all(work as Promise<unknown>[]),
    },
    {
      get: (target, key) => {
        if (typeof key === "symbol" || key === "then") {
          return undefined;
        }
        return Reflect.get(target, key) ?? modelOf(key);
      },
    },
  );
  return { calls, client, failure };
});

vi.mock("@prisma/adapter-pg", () => ({
  PrismaPg: function PrismaPg() {
    return {};
  },
}));
vi.mock("@/generated/prisma/client", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  PrismaClient: function PrismaClient() {
    return database.client;
  },
}));
vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  gatoConfig: {},
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));

const DATABASE = "postgresql://first.example.com:5432/app";
const TARGET = "first.example.com:5432/app";
const USAGE =
  "Usage: --file <json> --organization <slug> --actor <email> [--allow-owners] [--add-memberships] [--map <file>] [--target <host>:<port>/<database>] [--apply]";

const SALT = "00112233445566778899aabbccddeeff";
const KEY = SALT.repeat(4);
const HASH = `${SALT}:${KEY}`;

const MAREK = {
  sourceId: "18",
  email: "marek@example.com",
  name: "Marek Lis",
  status: "active",
  emailVerified: true,
  role: "member",
  createdAt: "2024-04-02T09:30:00.000Z",
};
const ANNA = {
  ...MAREK,
  sourceId: "17",
  email: "anna@example.com",
  name: "Anna Nowak",
};
const CELINA = {
  ...MAREK,
  sourceId: "20",
  email: "celina@example.com",
  name: "Celina Dom",
};

const globalHolder = globalThis as unknown as Record<string, unknown>;

function forgetCachedClients(): void {
  delete globalHolder.prisma;
  delete globalHolder.authPrisma;
}

function stubServerEnv(databaseUrl: string | undefined): void {
  vi.stubEnv("DATABASE_URL", databaseUrl);
  vi.stubEnv("PGPORT", undefined);
  vi.stubEnv("APP_URL", "http://localhost:3000");
  vi.stubEnv("BETTER_AUTH_SECRET", "unit-secret-".padEnd(48, "x"));
  vi.stubEnv("EMAIL_FROM", "Gato Test <noreply@example.com>");
}

async function check(content: unknown, allowOwners = false) {
  const { importPeople } = await import("../admin-import-users");
  return importPeople({
    content,
    organizationSlug: "acme",
    actorEmail: "admin@example.com",
    allowOwners,
    addMemberships: false,
    dryRun: true,
  });
}

function checkRows(...users: unknown[]) {
  return check({ source: "old-app", users });
}

function without(key: keyof typeof MAREK) {
  return Object.fromEntries(
    Object.entries(MAREK).filter(([name]) => name !== key),
  );
}

type Report = Awaited<ReturnType<typeof check>>;

function placesOf({ problems }: Report) {
  return problems.map(({ row, field }) => ({ row, field }));
}

function linesOf({ problems }: Report): string[] {
  return problems.map(({ row, message }) => `row ${row}: ${message}`);
}

beforeAll(async () => {
  stubServerEnv(DATABASE);
  await import("@/shared/lib/auth");
}, 60_000);

beforeEach(() => {
  stubServerEnv(DATABASE);
  database.calls.length = 0;
  database.failure.current = null;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("a file of people", () => {
  it("without problems gives the counts and the ids", async () => {
    await expect(
      checkRows(ANNA, MAREK, { ...CELINA, status: "blocked" }),
    ).resolves.toEqual({
      created: 2,
      createdBlocked: 1,
      finished: 0,
      skipped: 0,
      blocked: 0,
      stillBlocked: 0,
      roles: { member: 2 },
      owners: [],
      stillBlockedEmails: [],
      notMembers: [],
      finishedEmails: [],
      blockedEmails: [],
      hashesIgnored: [],
      otherEmails: [],
      problems: [],
      users: {
        "17": "958d883a-554d-531e-b6ec-d4f15fbbf01c",
        "18": "becf7963-eb50-56ba-8717-48edfcb4427e",
        "20": "d62494ea-ea26-5559-8edf-fd28a230786d",
      },
    });
  });

  it.each<[string, unknown]>([
    ["null", null],
    ["a text", "people"],
    ["a list", [MAREK]],
    ["an empty object", {}],
    ["no source", { users: [MAREK] }],
    ["an empty source", { source: "", users: [MAREK] }],
    ["a source of spaces", { source: "  ", users: [MAREK] }],
    ["no people", { source: "old-app" }],
    ["an empty list of people", { source: "old-app", users: [] }],
    ["an object of people", { source: "old-app", users: { "18": MAREK } }],
    [
      "an unknown key",
      { source: "old-app", users: [MAREK], organization: "acme" },
    ],
  ])("that is or has %s is a problem of the file", async (_name, content) => {
    const report = await check(content);

    expect(report.problems).toContainEqual(expect.objectContaining({ row: 0 }));
    expect(report).toMatchObject({ created: 0, users: {} });
  });

  test.prop([fc.jsonValue()])(
    "with any other JSON gives problems and never people",
    async (content) => {
      const report = await check(content);

      expect(report.problems.length).toBeGreaterThan(0);
      expect(report.users).toEqual({});
    },
  );
});

describe("a row", () => {
  it.each([
    "sourceId",
    "email",
    "name",
    "status",
    "emailVerified",
    "role",
  ] as const)("without %s is a problem of that field", async (key) => {
    const report = await checkRows(ANNA, without(key));

    expect(placesOf(report)).toEqual([{ row: 2, field: key }]);
    expect(report).toMatchObject({ created: 0, users: {} });
  });

  it("without a creation date is accepted", async () => {
    await expect(checkRows(without("createdAt"))).resolves.toMatchObject({
      created: 1,
      problems: [],
    });
  });

  it.each<[string, string, unknown]>([
    ["an empty source id", "sourceId", ""],
    ["a source id of spaces", "sourceId", " \t"],
    ["an email that is not an address", "email", "not-an-address"],
    ["an empty name", "name", ""],
    ["a name longer than the app allows", "name", "a".repeat(101)],
    ["a name with a line break", "name", "Marek\nLis"],
    ["the text true for a verified email", "emailVerified", "true"],
    ["a date that is not a date", "createdAt", "yesterday"],
    ["a status with a capital letter", "status", "Active"],
    ["an empty status", "status", ""],
    ["no value for the status", "status", null],
  ])("with %s is a problem of that field", async (_name, field, value) => {
    const report = await checkRows(ANNA, { ...MAREK, [field]: value });

    expect(placesOf(report)).toEqual([{ row: 2, field }]);
    expect(report).toMatchObject({ created: 0, users: {} });
  });

  it.each<[string, unknown]>([
    ["null", null],
    ["a text", "marek@example.com"],
    ["a list", []],
  ])("that is %s is a problem of the whole row", async (_name, row) => {
    const report = await checkRows(ANNA, row);

    expect(placesOf(report)).toEqual([{ row: 2, field: "" }]);
  });

  it("with another status is told which two are allowed", async () => {
    const { problems } = await checkRows({ ...MAREK, status: "deleted" });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ row: 1, field: "status" });
    expect(problems[0]?.message).toMatch(/\bactive\b/);
    expect(problems[0]?.message).toMatch(/\bblocked\b/);
  });

  it.each([
    ["globalRole", "superadmin"],
    ["isAdmin", true],
    ["banned", false],
    ["id", "0190a000-0000-7000-8000-00000000c001"],
  ])("with the unknown key %s is a problem", async (key, value) => {
    const report = await checkRows(ANNA, { ...MAREK, [key]: value });

    expect(report.problems).toHaveLength(1);
    expect(report.problems[0]?.row).toBe(2);
    expect(
      `${report.problems[0]?.field} ${report.problems[0]?.message}`,
    ).toContain(key);
    expect(report).toMatchObject({ created: 0, users: {} });
  });

  it("with an unknown key is reported without the value of the key", async () => {
    const report = await checkRows({
      ...MAREK,
      oldPassword: "Confidential-4711",
    });

    expect(report.problems).toHaveLength(1);
    expect(JSON.stringify(report)).not.toContain("Confidential-4711");
  });

  it.each(["superadmin", "user", "Member", "", "member,admin"])(
    "with the role %j, which is no role of an organization, is a problem",
    async (role) => {
      const report = await checkRows(ANNA, { ...MAREK, role });

      expect(placesOf(report)).toEqual([{ row: 2, field: "role" }]);
    },
  );

  it("does not stop the check of the rows after it", async () => {
    const report = await checkRows({ ...ANNA, status: "deleted" }, MAREK, {
      ...CELINA,
      role: "superadmin",
    });

    expect(placesOf(report)).toEqual([
      { row: 1, field: "status" },
      { row: 3, field: "role" },
    ]);
  });
});

describe("a row of an owner", () => {
  const file = {
    source: "old-app",
    users: [MAREK, { ...ANNA, role: "owner" }],
  };

  it("is a problem without allowOwners", async () => {
    const report = await check(file, false);

    expect(placesOf(report)).toEqual([{ row: 2, field: "role" }]);
    expect(report).toMatchObject({ created: 0, owners: [], users: {} });
  });

  it("is a problem without allowOwners also for a blocked person", async () => {
    const report = await check(
      {
        source: "old-app",
        users: [MAREK, { ...ANNA, role: "owner", status: "blocked" }],
      },
      false,
    );

    expect(placesOf(report)).toEqual([{ row: 2, field: "role" }]);
    expect(report).toMatchObject({ created: 0, users: {} });
  });

  it("is listed by email with allowOwners", async () => {
    await expect(check(file, true)).resolves.toMatchObject({
      created: 2,
      owners: ["anna@example.com"],
      roles: { member: 1, owner: 1 },
      problems: [],
    });
  });
});

describe("a password hash", () => {
  it("in the format of better-auth is accepted, and is not in the report", async () => {
    const report = await checkRows({ ...MAREK, passwordHash: HASH });

    expect(report).toMatchObject({ created: 1, problems: [] });
    expect(JSON.stringify(report)).not.toContain(SALT);
  });

  it.each([
    [
      "of bcrypt",
      "$2b$12$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyz01234",
    ],
    ["with a salt of 31 characters", `${SALT.slice(1)}:${KEY}`],
    ["with a salt of 33 characters", `0${SALT}:${KEY}`],
    ["with a key of 127 characters", `${SALT}:${KEY.slice(1)}`],
    ["with a key of 129 characters", `${SALT}:${KEY}0`],
    ["in capital letters", HASH.toUpperCase()],
    ["without a salt", KEY],
    ["with a line break at the end", `${HASH}\n`],
    ["that is empty", ""],
    ["with a letter outside hex", `${SALT}:g${KEY.slice(1)}`],
  ])("%s is a problem", async (_name, passwordHash) => {
    const report = await checkRows(ANNA, { ...MAREK, passwordHash });

    expect(placesOf(report)).toEqual([{ row: 2, field: "passwordHash" }]);
    expect(report).toMatchObject({ created: 0, users: {} });
  });

  test.prop([
    fc
      .string({ unit: fc.constantFrom(..."0123456789ABCDEFxyz$:") })
      .map((text) => `secret${text}`),
  ])("that is wrong is never in the report", async (passwordHash) => {
    const report = await checkRows({ ...MAREK, passwordHash });

    expect(placesOf(report)).toEqual([{ row: 1, field: "passwordHash" }]);
    expect(JSON.stringify(report)).not.toContain("secret");
  });

  it("is not in the report when another field of the row is wrong", async () => {
    const report = await checkRows({
      ...MAREK,
      status: "deleted",
      passwordHash: HASH,
    });

    expect(placesOf(report)).toEqual([{ row: 1, field: "status" }]);
    expect(JSON.stringify(report)).not.toContain(SALT);
  });
});

describe("two rows of one person", () => {
  it("with one email in other letters are a problem that names both rows", async () => {
    const report = await checkRows(
      CELINA,
      { ...MAREK, email: "Anna@Example.com" },
      { ...MAREK, sourceId: "21", email: "piotr@example.com" },
      ANNA,
    );

    expect(report.problems.map(({ field }) => field)).toContain("email");
    expect(linesOf(report)).toContainEqual(
      expect.stringMatching(/^(?=.*\b2\b)(?=.*\b4\b)/),
    );
    expect(report).toMatchObject({ created: 0, users: {} });
  });

  it("with one source id are a problem that names both rows", async () => {
    const report = await checkRows(
      CELINA,
      MAREK,
      { ...MAREK, sourceId: "21", email: "piotr@example.com" },
      { ...ANNA, sourceId: "18" },
    );

    expect(report.problems.map(({ field }) => field)).toContain("sourceId");
    expect(linesOf(report)).toContainEqual(
      expect.stringMatching(/^(?=.*\b2\b)(?=.*\b4\b)/),
    );
    expect(report).toMatchObject({ created: 0, users: {} });
  });

  test.prop([fc.array(fc.boolean(), { minLength: 16, maxLength: 16 })])(
    "are found for any letters in the email",
    async (capitals) => {
      const email = [..."anna@example.com"]
        .map((letter, index) =>
          capitals[index] ? letter.toUpperCase() : letter,
        )
        .join("");

      const report = await checkRows(ANNA, { ...MAREK, email });

      expect(report.problems.map(({ field }) => field)).toContain("email");
      expect(report.users).toEqual({});
    },
  );
});

describe("admin:import-users", () => {
  let directory: string;
  let output: string[];

  beforeEach(() => {
    forgetCachedClients();
    vi.resetModules();
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "people-command-"));
    output = [];
  });

  afterEach(() => {
    fs.rmSync(directory, { recursive: true, force: true });
    forgetCachedClients();
  });

  function fileWith(text: string): string {
    const file = path.join(directory, "people.json");
    fs.writeFileSync(file, text);
    return file;
  }

  async function run(argv: string[]): Promise<number> {
    const { importPeopleCommand } = await import("../admin-import-users");
    const print = (line: string) => {
      output.push(line);
    };
    return importPeopleCommand(argv, { log: print, error: print });
  }

  function who(file: string): string[] {
    return [
      "--file",
      file,
      "--organization",
      "acme",
      "--actor",
      "admin@example.com",
    ];
  }

  const MISSING_FILE = "/nowhere/people.json";

  it.each<[string, string[]]>([
    ["no flags", []],
    ["no --file", who(MISSING_FILE).slice(2)],
    [
      "no --organization",
      ["--file", MISSING_FILE, "--actor", "admin@example.com"],
    ],
    ["no --actor", ["--file", MISSING_FILE, "--organization", "acme"]],
    ["an unknown flag", [...who(MISSING_FILE), "--yes"]],
    ["a word that is no flag", [...who(MISSING_FILE), "now"]],
  ])("shows the usage and ends with 1 for %s", async (_name, argv) => {
    await expect(run(argv)).resolves.toBe(1);

    expect(output).toEqual([USAGE]);
    expect(database.calls).toEqual([]);
  });

  it("says that no database was contacted when DATABASE_URL is not set", async () => {
    vi.stubEnv("DATABASE_URL", undefined);

    await expect(run(who(MISSING_FILE))).resolves.toBe(1);

    expect(output).toEqual([
      "DATABASE_URL is not set, so no database was contacted.",
    ]);
    expect(database.calls).toEqual([]);
  });

  it.each<[string, string[], string]>([
    [
      "--apply without --target",
      ["--apply"],
      "Name the database with --target first.example.com:5432/app",
    ],
    [
      "--apply with another server",
      ["--apply", "--target", "second.example.com:5432/app"],
      "--target is second.example.com:5432/app, but DATABASE_URL is first.example.com:5432/app",
    ],
    [
      "another database without --apply",
      ["--target", "first.example.com:5432/other"],
      "--target is first.example.com:5432/other, but DATABASE_URL is first.example.com:5432/app",
    ],
  ])(
    "refuses %s before it reads the file or the database",
    async (_name, flags, message) => {
      await expect(run([...who(MISSING_FILE), ...flags])).resolves.toBe(1);

      expect(output).toEqual([message]);
      expect(database.calls).toEqual([]);
    },
  );

  it("needs the port in DATABASE_URL when PGPORT is set", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://first.example.com/app");
    vi.stubEnv("PGPORT", "6432");

    await expect(
      run([...who(MISSING_FILE), "--apply", "--target", TARGET]),
    ).resolves.toBe(1);

    expect(output).toEqual([
      "PGPORT is set and DATABASE_URL has no port. Write the port in DATABASE_URL.",
    ]);
    expect(database.calls).toEqual([]);
  });

  it("checks a good file, names the database and ends with 0", async () => {
    const file = fileWith(
      JSON.stringify({ source: "old-app", users: [MAREK] }),
    );

    await expect(run(who(file))).resolves.toBe(0);

    expect(output).toContain("Database: first.example.com:5432/app");
    expect(output).toContain("created: 1");
  });

  it("counts 2000 new blocked people apart from the active ones, without lines of progress in a dry run", async () => {
    const users = Array.from({ length: 2000 }, (_, index) => ({
      ...CELINA,
      sourceId: `old-${index}`,
      email: `old-${index}@example.com`,
      status: "blocked",
    }));
    const file = fileWith(
      JSON.stringify({ source: "old-app", users: [...users, MAREK] }),
    );

    await expect(run(who(file))).resolves.toBe(0);

    expect(output).toContain("created: 1");
    expect(output).toContain("createdBlocked: 2000");
    expect(output).toContain("blocked: 0");
    expect(output.join("\n")).not.toContain("of 2001");
  });

  it("ends with 1 and does not quote a file that is not JSON", async () => {
    const file = fileWith("Confidential 4711");

    await expect(run(who(file))).resolves.toBe(1);

    expect(output.join("\n")).not.toBe("");
    expect(output.join("\n")).not.toContain("Confidential");
    expect(output.join("\n")).not.toContain("4711");
  });

  it("ends with 1 for a file that does not exist", async () => {
    await expect(run(who(MISSING_FILE))).resolves.toBe(1);

    expect(output.join("\n")).not.toContain("created: ");
  });

  it("does not quote an error of the database that holds data of a person", async () => {
    const file = fileWith(
      JSON.stringify({ source: "old-app", users: [MAREK] }),
    );
    database.failure.current = new Error("Confidential 4711 of Marek Lis");

    await expect(run(who(file))).resolves.toBe(1);

    expect(database.calls).not.toEqual([]);
    expect(output.join("\n")).not.toContain("Confidential");
    expect(output.join("\n")).not.toContain("Marek Lis");
  });

  it("does not print a hash or the value of an unknown key of a bad row", async () => {
    const file = fileWith(
      JSON.stringify({
        source: "old-app",
        users: [
          { ...MAREK, passwordHash: `$2b$12$${SALT}` },
          { ...ANNA, oldPin: "Confidential-4711" },
        ],
      }),
    );

    await expect(run(who(file))).resolves.toBe(1);

    expect(output).toContainEqual(
      expect.stringMatching(/\brow 1\b.*\bpasswordHash\b/),
    );
    expect(output).toContainEqual(expect.stringMatching(/\brow 2\b/));
    expect(output.join("\n")).not.toContain(SALT);
    expect(output.join("\n")).not.toContain("$2b$");
    expect(output.join("\n")).not.toContain("Confidential-4711");
  });

  it("is a script of package.json", () => {
    const { scripts } = JSON.parse(
      fs.readFileSync(
        path.resolve(import.meta.dirname, "../../../package.json"),
        "utf8",
      ),
    ) as { scripts: Record<string, string> };

    expect(scripts["admin:import-users"]).toBe(
      "tsx scripts/admin-import-users.ts",
    );
  });
});
