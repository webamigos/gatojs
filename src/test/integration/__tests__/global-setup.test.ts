// @vitest-environment node
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface Command {
  file: string;
  args: string[];
  options: { env: NodeJS.ProcessEnv; stdio?: unknown; encoding?: string };
}

type Callback = (error: Error | null, stdout: string, stderr: string) => void;

const {
  events,
  commands,
  openDatabases,
  clients,
  extensions,
  pushResult,
  purge,
} = vi.hoisted(() => ({
  events: [] as string[],
  commands: [] as Command[],
  openDatabases: [] as string[],
  clients: {
    connect: 0,
    end: 0,
    connectedTo: [] as string[],
    openAtCopy: [] as string[][],
  },
  extensions: { createdIn: [] as string[], fail: false },
  pushResult: { value: { status: 0, stdout: "in sync", stderr: "" } },
  purge: { exitCode: 0, running: 0, mostRunning: 0 },
}));

vi.mock("pg", () => ({
  Client: class {
    database: string;
    constructor({ connectionString }: { connectionString: string }) {
      this.database = new URL(connectionString).pathname.slice(1);
    }
    async connect() {
      clients.connect += 1;
      clients.connectedTo.push(this.database);
      openDatabases.push(this.database);
    }
    async query(text: string) {
      events.push(text);
      if (/EXTENSION/.test(text)) {
        extensions.createdIn.push(this.database);
        if (extensions.fail) {
          throw new Error("extension is not available");
        }
      }
      if (/ TEMPLATE /.test(text)) {
        clients.openAtCopy.push([...openDatabases]);
      }
      return { rowCount: 1, rows: [{}] };
    }
    async end() {
      clients.end += 1;
      openDatabases.splice(openDatabases.indexOf(this.database), 1);
    }
  },
}));

vi.mock("ioredis", () => ({
  Redis: class extends EventEmitter {
    status = "ready";
    async connect() {}
    async config() {
      return ["databases", "16"];
    }
    async quit() {
      return "OK";
    }
    disconnect() {}
  },
}));

vi.mock("node:child_process", () => {
  function start(file: string, args: string[], options: Command["options"]) {
    commands.push({ file, args, options });
    events.push([file, ...args].join(" "));
    if (args.includes("jobs:purge")) {
      purge.running += 1;
      purge.mostRunning = Math.max(purge.mostRunning, purge.running);
    }
  }
  function finish(args: string[]): number {
    if (!args.includes("jobs:purge")) {
      return pushResult.value.status;
    }
    purge.running -= 1;
    return purge.exitCode;
  }
  return {
    spawnSync: (file: string, args: string[], options: Command["options"]) => {
      start(file, args, options);
      return { ...pushResult.value, status: finish(args) };
    },
    execFileSync: (
      file: string,
      args: string[],
      options: Command["options"],
    ) => {
      start(file, args, options);
      if (finish(args) !== 0) {
        throw new Error("Command failed");
      }
      return "";
    },
    execFile: (
      file: string,
      args: string[],
      options: Command["options"],
      callback?: Callback,
    ) => {
      start(file, args, options);
      setImmediate(() => {
        const failed = finish(args) !== 0;
        callback?.(failed ? new Error("Command failed") : null, "", "");
      });
      return new EventEmitter();
    },
    spawn: (file: string, args: string[], options: Command["options"]) => {
      start(file, args, options);
      const child = new EventEmitter();
      setImmediate(() => {
        const exitCode = finish(args);
        child.emit("exit", exitCode, null);
        child.emit("close", exitCode, null);
      });
      return child;
    },
  };
});

vi.mock("@/shared/config/project", () => ({
  project: { slug: "fixture-app" },
}));

import type { TestProject } from "vitest/node";
import globalSetup from "../global-setup";

const SHOP_TEST = "postgresql://localhost:5432/shop_test";
const PUSH = "npx prisma db push";
const DROP_FIRST = 'DROP DATABASE IF EXISTS "shop_1_test" WITH (FORCE)';
const DATABASE_EXISTS = "SELECT 1 FROM pg_database WHERE datname = $1";
const CREATE_TRGM = 'CREATE EXTENSION IF NOT EXISTS "pg_trgm"';
const CREATE_CITEXT = 'CREATE EXTENSION IF NOT EXISTS "citext"';
const COPY_FIRST = 'CREATE DATABASE "shop_1_test" TEMPLATE "shop_test"';

interface Run {
  workers?: string;
  redisDatabases?: string;
}

// WHY: Vitest gives test.env to the test processes only; the global setup sees it in the config of
// the project it gets, never in its own process.env.
function setUp({ workers = "1", redisDatabases = "16" }: Run = {}) {
  const env = {
    TARGET_ENV: "test",
    INTEGRATION_RUN_WORKERS: workers,
    INTEGRATION_RUN_REDIS_DATABASES: redisDatabases,
  };
  return globalSetup({ config: { env } } as unknown as TestProject);
}

let stdoutWrite: ReturnType<typeof vi.spyOn>;
let stderrWrite: ReturnType<typeof vi.spyOn>;

function pushes(): Command[] {
  return commands.filter(({ args }) => args.includes("push"));
}

function purges(): Command[] {
  return commands.filter(({ args }) => args.includes("jobs:purge"));
}

beforeEach(() => {
  events.length = 0;
  commands.length = 0;
  openDatabases.length = 0;
  clients.connect = 0;
  clients.end = 0;
  clients.connectedTo = [];
  clients.openAtCopy = [];
  Object.assign(extensions, { createdIn: [], fail: false });
  pushResult.value = { status: 0, stdout: "in sync", stderr: "" };
  Object.assign(purge, { exitCode: 0, running: 0, mostRunning: 0 });
  vi.stubEnv("INTEGRATION_WORKERS", undefined);
  vi.stubEnv("INTEGRATION_RUN_WORKERS", undefined);
  vi.stubEnv("INTEGRATION_RUN_REDIS_DATABASES", undefined);
  vi.stubEnv("INTEGRATION_DATABASE_URL", SHOP_TEST);
  vi.stubEnv("INTEGRATION_REDIS_URL", undefined);
  stdoutWrite = vi
    .spyOn(process.stdout, "write")
    .mockImplementation(() => true);
  stderrWrite = vi
    .spyOn(process.stderr, "write")
    .mockImplementation(() => true);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("integration globalSetup", () => {
  it("pushes the schema once with the test database url and writes nothing", async () => {
    await setUp();

    expect(pushes()).toHaveLength(1);
    const [{ file, args, options }] = pushes();
    expect(file).toBe("npx");
    expect(args).toEqual(["prisma", "db", "push"]);
    expect(options.env.DATABASE_URL).toBe(
      "postgresql://localhost:5432/shop_test",
    );
    expect(options.stdio).toBe("pipe");
    expect(options.encoding).toBe("utf8");
    expect(stdoutWrite).not.toHaveBeenCalled();
    expect(stderrWrite).not.toHaveBeenCalled();
  });

  it("copies the pushed schema into the database of the one worker", async () => {
    await setUp();

    expect(
      events.filter((event) => /^npx|^DROP| TEMPLATE /.test(event)),
    ).toEqual([PUSH, DROP_FIRST, COPY_FIRST]);
  });

  it("copies it for every worker of the run", async () => {
    await setUp({ workers: "3" });

    expect(
      events.filter((event) => /^npx|^DROP| TEMPLATE /.test(event)),
    ).toEqual([
      PUSH,
      DROP_FIRST,
      COPY_FIRST,
      'DROP DATABASE IF EXISTS "shop_2_test" WITH (FORCE)',
      'CREATE DATABASE "shop_2_test" TEMPLATE "shop_test"',
      'DROP DATABASE IF EXISTS "shop_3_test" WITH (FORCE)',
      'CREATE DATABASE "shop_3_test" TEMPLATE "shop_test"',
    ]);
  });

  it("prepares one worker when the config passed no numbers", async () => {
    vi.stubEnv("INTEGRATION_REDIS_URL", "redis://localhost:6379/15");

    await globalSetup({ config: { env: {} } } as unknown as TestProject);

    expect(
      events.filter((event) => /^npx|^DROP| TEMPLATE /.test(event)),
    ).toEqual([PUSH, DROP_FIRST, COPY_FIRST]);
    expect(purges().map(({ options }) => options.env.REDIS_URL)).toEqual([
      "redis://localhost:6379/15",
    ]);
  });

  it("has no connection of its own to the database that is copied", async () => {
    await setUp();

    expect(clients.openAtCopy).toHaveLength(1);
    expect(clients.openAtCopy[0]).not.toContain("shop_test");
    expect(clients.end).toBe(clients.connect);
  });

  it("purges the job queues of the worker once, with the test prefix and without force", async () => {
    vi.stubEnv("INTEGRATION_REDIS_URL", "redis://localhost:6379/15");

    await setUp();

    expect(purges()).toHaveLength(1);
    const [{ file, args, options }] = purges();
    expect(file).toBe("npm");
    expect(args).toEqual(["run", "--if-present", "jobs:purge", "--", "--yes"]);
    expect(options.env.JOBS_PREFIX).toBe("fixture-app_test");
    expect(options.env.REDIS_URL).toBe("redis://localhost:6379/15");
  });

  it.each([
    [
      "redis://localhost:6379/15",
      "16",
      [
        "redis://localhost:6379/15",
        "redis://localhost:6379/14",
        "redis://localhost:6379/13",
      ],
    ],
    [
      "redis://localhost:6379/15",
      "32",
      [
        "redis://localhost:6379/15",
        "redis://localhost:6379/16",
        "redis://localhost:6379/17",
      ],
    ],
    [
      undefined,
      "16",
      [
        "redis://localhost:6379/0",
        "redis://localhost:6379/1",
        "redis://localhost:6379/2",
      ],
    ],
  ])(
    "purges every worker database of %s with %s databases at the same time",
    async (redisUrl, redisDatabases, purged) => {
      vi.stubEnv("INTEGRATION_REDIS_URL", redisUrl);

      await setUp({ workers: "3", redisDatabases });

      expect(
        purges().map(({ options }) =>
          (options.env.REDIS_URL ?? "").replace(/:6379\/?$/, ":6379/0"),
        ),
      ).toEqual(purged);
      expect(purges().map(({ options }) => options.env.JOBS_PREFIX)).toEqual([
        "fixture-app_test",
        "fixture-app_test",
        "fixture-app_test",
      ]);
      expect(purge.mostRunning).toBe(3);
      expect(purge.running).toBe(0);
    },
  );

  it("rejects when a purge of INTEGRATION_REDIS_URL fails", async () => {
    vi.stubEnv("INTEGRATION_REDIS_URL", "redis://localhost:6379/15");
    purge.exitCode = 1;

    await expect(setUp({ workers: "2" })).rejects.toThrow();
    expect(purges()).toHaveLength(2);
  });

  it("goes on without Redis when INTEGRATION_REDIS_URL is not set", async () => {
    purge.exitCode = 1;

    await expect(setUp({ workers: "2" })).resolves.not.toThrow();
    expect(purges()).toHaveLength(2);
  });

  it("purges as the test environment, whatever TARGET_ENV the shell or an env file has", async () => {
    vi.stubEnv("INTEGRATION_REDIS_URL", "redis://localhost:6379/15");

    vi.stubEnv("TARGET_ENV", undefined);
    await setUp();
    vi.stubEnv("TARGET_ENV", "production");
    await setUp();

    expect(purges().map(({ options }) => options.env.TARGET_ENV)).toEqual([
      "test",
      "test",
    ]);
  });

  it("rejects with the captured output and the database name when the push exits with 1, and copies nothing", async () => {
    pushResult.value = { status: 1, stdout: "", stderr: "schema error" };

    await expect(setUp()).rejects.toThrow(/schema error/);
    await expect(setUp()).rejects.toThrow(/shop_test/);
    expect(events).not.toContain(DROP_FIRST);
    expect(events).not.toContain(COPY_FIRST);
  });

  it("rejects before connecting or running a command when the database name does not end in _test", async () => {
    vi.stubEnv("INTEGRATION_DATABASE_URL", "postgresql://localhost:5432/shop");

    await expect(setUp()).rejects.toThrow(/must end with _test/);

    expect(clients.connect).toBe(0);
    expect(commands).toEqual([]);
  });
});

describe("integration globalSetup in a repository of its own", () => {
  const startedIn = process.cwd();
  let repository: string;

  function addMigration(name: string, sql: string) {
    const directory = path.join(repository, "prisma", "migrations", name);
    mkdirSync(directory, { recursive: true });
    writeFileSync(path.join(directory, "migration.sql"), sql);
  }

  beforeEach(() => {
    repository = mkdtempSync(path.join(tmpdir(), "gato-global-setup-"));
    process.chdir(repository);
  });

  afterEach(() => {
    process.chdir(startedIn);
    rmSync(repository, { recursive: true, force: true });
  });

  it("creates the extensions of the migrations after the database and before the push and the copies", async () => {
    addMigration("001_names", "CREATE EXTENSION citext;");
    addMigration("002_search", "CREATE EXTENSION IF NOT EXISTS pg_trgm;");

    await setUp();

    expect(events.filter((event) => !event.includes("jobs:purge"))).toEqual([
      DATABASE_EXISTS,
      CREATE_CITEXT,
      CREATE_TRGM,
      PUSH,
      DROP_FIRST,
      COPY_FIRST,
    ]);
  });

  it("creates them in the test database and closes that connection before the copy", async () => {
    addMigration("001_search", "CREATE EXTENSION IF NOT EXISTS pg_trgm;");

    await setUp();

    expect(extensions.createdIn).toEqual(["shop_test"]);
    expect(clients.openAtCopy).toEqual([["postgres"]]);
    expect(clients.end).toBe(clients.connect);
  });

  it("neither pushes nor copies when an extension cannot be created", async () => {
    addMigration("001_search", "CREATE EXTENSION IF NOT EXISTS pg_trgm;");
    extensions.fail = true;

    await expect(setUp()).rejects.toThrow(/pg_trgm/);

    expect(commands).toEqual([]);
    expect(events).not.toContain(COPY_FIRST);
    expect(clients.connect).toBe(2);
    expect(clients.end).toBe(2);
  });

  it.each([
    ["has no migrations directory", undefined],
    ["has migrations without extensions", "CREATE TABLE a (id text);"],
  ])(
    "never connects to the test database when the repository %s",
    async (_repository, sql) => {
      if (sql !== undefined) {
        addMigration("001_init", sql);
      }

      await setUp();

      expect(clients.connectedTo).toEqual(["postgres", "postgres"]);
      expect(events.filter((event) => !event.includes("jobs:purge"))).toEqual([
        DATABASE_EXISTS,
        PUSH,
        DROP_FIRST,
        COPY_FIRST,
      ]);
    },
  );
});
