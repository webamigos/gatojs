// @vitest-environment node
import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface Command {
  file: string;
  args: string[];
  options: { env: NodeJS.ProcessEnv; stdio?: unknown; encoding?: string };
}

type Callback = (error: Error | null, stdout: string, stderr: string) => void;

const { events, commands, openDatabases, clients, pushResult } = vi.hoisted(
  () => ({
    events: [] as string[],
    commands: [] as Command[],
    openDatabases: [] as string[],
    clients: { connect: 0, end: 0, openAtCopy: [] as string[][] },
    pushResult: { value: { status: 0, stdout: "in sync", stderr: "" } },
  }),
);

vi.mock("pg", () => ({
  Client: class {
    database: string;
    constructor({ connectionString }: { connectionString: string }) {
      this.database = new URL(connectionString).pathname.slice(1);
    }
    async connect() {
      clients.connect += 1;
      openDatabases.push(this.database);
    }
    async query(text: string) {
      events.push(text);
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
  function note(file: string, args: string[], options: Command["options"]) {
    commands.push({ file, args, options });
    events.push([file, ...args].join(" "));
  }
  function resultOf(args: string[]) {
    return args.includes("push")
      ? pushResult.value
      : { status: 0, stdout: "", stderr: "" };
  }
  return {
    spawnSync: (file: string, args: string[], options: Command["options"]) => {
      note(file, args, options);
      return resultOf(args);
    },
    execFileSync: (
      file: string,
      args: string[],
      options: Command["options"],
    ) => {
      note(file, args, options);
      return "";
    },
    execFile: (
      file: string,
      args: string[],
      options: Command["options"],
      callback?: Callback,
    ) => {
      note(file, args, options);
      queueMicrotask(() => callback?.(null, "", ""));
      return new EventEmitter();
    },
    spawn: (file: string, args: string[], options: Command["options"]) => {
      note(file, args, options);
      const child = new EventEmitter();
      setImmediate(() => {
        child.emit("exit", 0, null);
        child.emit("close", 0, null);
      });
      return child;
    },
  };
});

vi.mock("@/shared/config/project", () => ({
  project: { slug: "fixture-app" },
}));

import globalSetup from "../global-setup";

const SHOP_TEST = "postgresql://localhost:5432/shop_test";
const PUSH = "npx prisma db push";
const DROP_FIRST = 'DROP DATABASE IF EXISTS "shop_1_test" WITH (FORCE)';
const COPY_FIRST = 'CREATE DATABASE "shop_1_test" TEMPLATE "shop_test"';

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
  clients.openAtCopy = [];
  pushResult.value = { status: 0, stdout: "in sync", stderr: "" };
  vi.stubEnv("INTEGRATION_WORKERS", "1");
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
    await globalSetup();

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
    await globalSetup();

    expect(
      events.filter((event) => /^npx|^DROP| TEMPLATE /.test(event)),
    ).toEqual([PUSH, DROP_FIRST, COPY_FIRST]);
  });

  it("has no connection of its own to the database that is copied", async () => {
    await globalSetup();

    expect(clients.openAtCopy).toHaveLength(1);
    expect(clients.openAtCopy[0]).not.toContain("shop_test");
    expect(clients.end).toBe(clients.connect);
  });

  it("purges the job queues of the worker once, with the test prefix and without force", async () => {
    vi.stubEnv("INTEGRATION_REDIS_URL", "redis://localhost:6379/15");

    await globalSetup();

    expect(purges()).toHaveLength(1);
    const [{ file, args, options }] = purges();
    expect(file).toBe("npm");
    expect(args).toEqual(["run", "--if-present", "jobs:purge", "--", "--yes"]);
    expect(options.env.JOBS_PREFIX).toBe("fixture-app_test");
    expect(options.env.REDIS_URL).toBe("redis://localhost:6379/15");
  });

  it("purges as the test environment, whatever TARGET_ENV an env file has", async () => {
    vi.stubEnv("INTEGRATION_REDIS_URL", "redis://localhost:6379/15");
    vi.stubEnv("TARGET_ENV", undefined);

    await globalSetup();

    expect(purges().map(({ options }) => options.env.TARGET_ENV)).toEqual([
      "test",
    ]);
  });

  it("rejects with the captured output and the database name when the push exits with 1, and copies nothing", async () => {
    pushResult.value = { status: 1, stdout: "", stderr: "schema error" };

    await expect(globalSetup()).rejects.toThrow(/schema error/);
    await expect(globalSetup()).rejects.toThrow(/shop_test/);
    expect(events).not.toContain(DROP_FIRST);
    expect(events).not.toContain(COPY_FIRST);
  });

  it("rejects before connecting or running a command when the database name does not end in _test", async () => {
    vi.stubEnv("INTEGRATION_DATABASE_URL", "postgresql://localhost:5432/shop");

    await expect(globalSetup()).rejects.toThrow(/must end with _test/);

    expect(clients.connect).toBe(0);
    expect(commands).toEqual([]);
  });

  it("rejects a wrong INTEGRATION_WORKERS and drops nothing", async () => {
    vi.stubEnv("INTEGRATION_WORKERS", "many");

    await expect(globalSetup()).rejects.toThrow(
      new Error(
        'INTEGRATION_WORKERS must be a whole number from 1 to 16 (got: "many")',
      ),
    );
    expect(events.filter((event) => event.startsWith("DROP"))).toEqual([]);
  });
});
