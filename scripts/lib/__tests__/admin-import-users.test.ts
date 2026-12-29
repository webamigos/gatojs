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
  const queries: string[] = [];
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
    queries.push(asked);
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
  return { calls, client, failure, queries };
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

async function checkFile(content: unknown) {
  const { checkPeopleFile } = await import("../admin-import-users-file");
  return checkPeopleFile(content, { allowOwners: false });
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
  database.queries.length = 0;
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

  it.each<[string, unknown]>([
    ["cannot be compared", { length: { toString: 0 } }],
    ["is 0", { length: 0 }],
  ])(
    "with an object as people whose length %s is told only that people must be a list",
    async (_name, users) => {
      await expect(checkFile({ source: "old-app", users })).resolves.toEqual({
        people: [],
        problems: [
          { row: 0, field: "users", message: "must be a list of people" },
        ],
      });
    },
  );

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
    ["cannot be compared", { length: { toString: 0 } }],
    ["is 255", { length: 255 }],
  ])(
    "with an object as email whose length %s is told only that it must be an email address",
    async (_name, email) => {
      await expect(
        checkFile({ source: "old-app", users: [{ ...MAREK, email }] }),
      ).resolves.toEqual({
        people: [],
        problems: [
          { row: 1, field: "email", message: "must be an email address" },
        ],
      });
    },
  );

  it("with a text of 255 characters that is no email address is told both, the address first", async () => {
    await expect(
      checkFile({
        source: "old-app",
        users: [{ ...MAREK, email: "a".repeat(255) }],
      }),
    ).resolves.toEqual({
      people: [],
      problems: [
        { row: 1, field: "email", message: "must be an email address" },
        { row: 1, field: "email", message: "is longer than 254 characters" },
      ],
    });
  });

  it("without an email is told only that it must be an email address", async () => {
    await expect(
      checkFile({ source: "old-app", users: [without("email")] }),
    ).resolves.toEqual({
      people: [],
      problems: [
        { row: 1, field: "email", message: "must be an email address" },
      ],
    });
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

describe("the creation date of a person", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-01-01T00:00:00.000Z"),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    "1970-01-01T00:00:00.000Z",
    "1970-01-01T02:00:00+02:00",
    "2024-04-02T11:30:00.000+02:00",
    "2026-01-01T00:00:00.000Z",
  ])("can be %s", async (createdAt) => {
    await expect(checkRows({ ...MAREK, createdAt })).resolves.toMatchObject({
      created: 1,
      problems: [],
    });
  });

  it.each([
    "1969-12-31T23:59:59.999Z",
    "1970-01-01T00:00:00+02:00",
    "2026-01-01T00:00:00.001Z",
    "2026-01-01T00:00:00-02:00",
  ])("cannot be %s", async (createdAt) => {
    await expect(checkRows({ ...MAREK, createdAt })).resolves.toMatchObject({
      created: 0,
      problems: [
        { row: 1, field: "createdAt", message: "must be between 1970 and now" },
      ],
    });
  });
});

describe("a file of 1001 people", () => {
  it("asks the database about each person once", async () => {
    const users = Array.from({ length: 1001 }, (_, index) => ({
      ...MAREK,
      sourceId: `old-${index}`,
      email: `old-${index}@example.com`,
    }));

    await expect(checkRows(...users)).resolves.toMatchObject({ created: 1001 });

    const asked = database.queries.join("\n");
    for (const email of [
      "old-0@example.com",
      "old-499@example.com",
      "old-500@example.com",
      "old-1000@example.com",
    ]) {
      expect(asked.split(`"${email}"`)).toHaveLength(2);
    }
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

  it("are two people when only the letters of the source id differ", async () => {
    const report = await checkRows(
      { ...MAREK, sourceId: "Ab" },
      { ...ANNA, sourceId: "aB" },
    );

    expect(report).toMatchObject({ created: 2, problems: [] });
    expect(Object.keys(report.users)).toEqual(["Ab", "aB"]);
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
    ["an empty --map", [...who(MISSING_FILE), "--map", ""]],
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

  const DRY_RUN = [
    "Database: first.example.com:5432/app",
    "Dry run: nothing is saved without --apply",
  ];

  function person(number: number, changes: object) {
    return {
      ...MAREK,
      sourceId: `p-${number}`,
      email: `p-${number}@example.com`,
      ...changes,
    };
  }

  it("prints these lines and no others for a good file", async () => {
    const file = fileWith(
      JSON.stringify({ source: "old-app", users: [MAREK] }),
    );

    await expect(run(who(file))).resolves.toBe(0);

    expect(output).toEqual([
      ...DRY_RUN,
      "created: 1",
      "createdBlocked: 0",
      "finished: 0",
      "skipped: 0",
      "blocked: 0",
      "stillBlocked: 0",
      "notMembers: 0",
      "new members with the role member: 1",
      "Nothing was saved. To import, run the same command with --apply --target first.example.com:5432/app",
    ]);
  });

  it("prints what is wrong with every row, in the order of the rows", async () => {
    const file = fileWith(
      JSON.stringify({
        source: "old-app",
        users: [
          MAREK,
          person(2, { sourceId: " 17" }),
          person(3, { email: "not-an-address" }),
          person(4, { email: `${"a".repeat(243)}@example.com` }),
          person(5, { name: "" }),
          person(6, { status: "deleted" }),
          person(7, { emailVerified: "true" }),
          person(8, { role: 5 }),
          person(9, { role: "superadmin" }),
          person(10, { role: "owner" }),
          person(11, { passwordHash: `0${HASH}` }),
          person(12, { passwordHash: `${HASH}0` }),
          person(13, { createdAt: "yesterday" }),
          person(14, { createdAt: "2099-01-01T00:00:00.000Z" }),
          null,
          person(16, {
            old_Pin2: 1,
            "4711Secret": 1,
            "old pin": 1,
            ["k".repeat(40)]: 1,
            ["k".repeat(41)]: 1,
          }),
          person(17, { email: "" }),
          person(18, { email: "" }),
          person(19, { email: "MAREK@Example.com" }),
          person(20, { sourceId: "18" }),
          person(21, { email: "strasse@example.com" }),
          person(22, { email: "stra\u00dfe@example.com" }),
          person(23, { email: `${"a".repeat(242)}@example.com` }),
        ],
      }),
    );

    await expect(run(who(file))).resolves.toBe(1);

    expect(output).toEqual([
      ...DRY_RUN,
      "row 2, sourceId: must be a text that is not empty, without spaces at either end",
      "row 3, email: must be an email address",
      "row 4, email: is longer than 254 characters",
      "row 5, name: must be a text of 1 to 100 characters without line breaks and control characters",
      'row 6, status: must be "active" or "blocked"',
      "row 7, emailVerified: must be true or false",
      "row 8, role: must be a text",
      "row 9, role: must be a role of an organization: owner, admin, member",
      "row 10, role: an owner is imported only with --allow-owners",
      "row 11, passwordHash: must be a hash made by better-auth: 32 and 128 characters 0-9 and a-f with a colon between them. Leave it out, and the person uses Forgot password",
      "row 12, passwordHash: must be a hash made by better-auth: 32 and 128 characters 0-9 and a-f with a colon between them. Leave it out, and the person uses Forgot password",
      "row 13, createdAt: must be a date and time such as 2024-03-01T08:00:00.000Z",
      "row 14, createdAt: must be between 1970 and now",
      "row 15: must be an object",
      "row 16: unknown key: old_Pin2, (not shown), (not shown), kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk, (not shown)",
      "row 17, email: must be an email address",
      "row 18, email: must be an email address",
      "row 19, email: the same as in row 1",
      "row 20, sourceId: the same as in row 1",
      "row 22, email: must be an email address",
      "Problems: 20. Nobody was imported. Correct the file and run the command again.",
    ]);
  });

  it.each<[string, unknown, string]>([
    ["null", null, "the file: must be an object with source and users"],
    [
      "a source with a space at the end",
      { source: "old-app ", users: [MAREK] },
      "the file, source: must be the name of the old app, without spaces at either end",
    ],
    [
      "an object of people",
      { source: "old-app", users: { "18": MAREK } },
      "the file, users: must be a list of people",
    ],
    [
      "an empty list of people",
      { source: "old-app", users: [] },
      "the file, users: must have at least one person",
    ],
    [
      "an unknown key",
      { source: "old-app", users: [MAREK], organization: "acme" },
      "the file: unknown key: organization",
    ],
  ])("says what is wrong with a file with %s", async (_name, content, line) => {
    await expect(run(who(fileWith(JSON.stringify(content))))).resolves.toBe(1);

    expect(output).toEqual([
      ...DRY_RUN,
      line,
      "Problems: 1. Nobody was imported. Correct the file and run the command again.",
    ]);
  });

  it.each([
    ["is not JSON", () => fileWith("Confidential 4711")],
    ["does not exist", () => MISSING_FILE],
  ])("says that a file that %s cannot be read", async (_name, file) => {
    await expect(run(who(file()))).resolves.toBe(1);

    expect(output).toEqual([
      ...DRY_RUN,
      "--file must name a JSON file that can be read. Nobody was imported.",
    ]);
  });

  it("names only the kind of an error of the database", async () => {
    database.failure.current = new TypeError("Confidential 4711 of Marek Lis");

    await expect(
      run(who(fileWith(JSON.stringify({ source: "old-app", users: [MAREK] })))),
    ).resolves.toBe(1);

    expect(output).toEqual([...DRY_RUN, "The import failed: TypeError"]);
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

describe("the printed report", () => {
  it("names the people of every list and the rows", async () => {
    const { reportLines } = await import("../admin-import-users-output");

    expect(
      reportLines({
        created: 3,
        createdBlocked: 1,
        finished: 1,
        skipped: 2,
        blocked: 1,
        stillBlocked: 1,
        roles: { owner: 2, member: 2 },
        owners: ["anna@example.com", "celina@example.com"],
        finishedEmails: ["marek@example.com"],
        blockedEmails: ["piotr@example.com"],
        stillBlockedEmails: ["zofia@example.com"],
        notMembers: ["eve@example.com"],
        hashesIgnored: [4],
        otherEmails: [5, 7],
        problems: [],
        users: {},
      }),
    ).toEqual([
      "created: 3",
      "createdBlocked: 1",
      "finished: 1",
      "skipped: 2",
      "blocked: 1",
      "stillBlocked: 1",
      "notMembers: 1",
      "new members with the role owner: 2",
      "new members with the role member: 2",
      "New owners of the organization:",
      "  anna@example.com",
      "  celina@example.com",
      "finished: these people had an account, and this file adds them to the organization:",
      "  marek@example.com",
      "blocked: these people had an account, and this file blocks it:",
      "  piotr@example.com",
      "stillBlocked: these people stay blocked. An import never unblocks a person, do it in the app:",
      "  zofia@example.com",
      "notMembers: these people have an account, but are not members of this organization. Nothing changes for them without --add-memberships:",
      "  eve@example.com",
      "Row 4: the password hash is not used, because the account is in use already. The person signs in as before or uses Forgot password.",
      "Rows 5, 7: the account has another email in the app than the file. Nothing changes for it. Check that it is the same person.",
    ]);
  });

  it("names each reason of the missing audit entries once", async () => {
    const { lostAuditLines } = await import("../admin-import-users-output");

    expect(
      lostAuditLines(
        new Map([
          [1, "Error"],
          [3, "TypeError"],
          [4, "Error"],
        ]),
      ),
    ).toEqual([
      "Rows 1, 3, 4: the person is saved, but the audit entry could not be written (Error, TypeError). Another run does not write it, so note it down.",
    ]);
  });
});
