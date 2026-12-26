import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runDevLocal } from "../run";

const NOTE_NEW =
  "Created the first migration in prisma/migrations. Commit this folder: other people and the deployment need it.";

const NOTE_PUSHED = `This database was made without migrations. Before your first "prisma migrate dev", record its current state, or Prisma will ask to delete the data:
  npx prisma migrate diff --from-empty --to-schema prisma/schema --script -o prisma/migrations/0_init/migration.sql
  npx prisma migrate resolve --applied 0_init
Then commit prisma/migrations.`;

const DEPLOY_FAILED =
  "Applying the database schema failed. If Prisma printed P3005, this database was made without migrations. To keep the data, mark each migration whose tables already exist: npx prisma migrate resolve --applied <name>. To start again with an empty database: npm run dev:local -- --reset.";

describe("runDevLocal applying the schema", () => {
  let root: string;
  let events: string[];

  const write = (path: string, text = "") => {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  };

  const makeDeps = (
    options: {
      isEmpty?: () => Promise<boolean>;
      schemaExit?: number;
      composeExit?: number;
    } = {},
  ) => ({
    root,
    slug: "acme",
    env: {},
    isFree: vi.fn(async () => true),
    dockerRunning: vi.fn(async () => true),
    containersUsing: vi.fn(async () => []),
    compose: vi.fn(async (args: string[]) => {
      events.push(`compose ${args.join(" ")}`);
      return options.composeExit ?? 0;
    }),
    databaseIsEmpty: vi.fn(async () => {
      events.push("check");
      return (options.isEmpty ?? (async () => true))();
    }),
    schema: vi.fn(async (args: string[]) => {
      events.push(args.join(" "));
      return options.schemaExit ?? 0;
    }),
    start: vi.fn(async () => {
      events.push("start");
      return 130;
    }),
    ask: vi.fn(async () => "y"),
    log: vi.fn((message: string) => {
      if (message === NOTE_NEW) {
        events.push("note-new");
      }
      if (message === NOTE_PUSHED) {
        events.push("note-pushed");
      }
    }),
    error: vi.fn<(message: string) => void>(),
    loadConfig: async () => ({}),
  });

  const isEmpty = async () => true;
  const hasTables = async () => false;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "dev-local-schema-"));
    events = [];
    write(".gato/state.json", '{ "modules": {} }');
    write(
      ".env",
      "COMPOSE_PROJECT_NAME=acme\nAPP_URL=http://localhost:3000\nDATABASE_URL=postgresql://localhost:5432/x\n",
    );
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("creates the first migration on an empty database, then says to commit it, then starts the app", async () => {
    const deps = makeDeps({ isEmpty });
    expect(await runDevLocal([], deps)).toBe(130);
    expect(events).toEqual([
      "compose -p acme up -d --wait db mail",
      "check",
      "prisma migrate dev --name init",
      "note-new",
      "start",
    ]);
    expect(deps.schema.mock.calls).toEqual([
      [["prisma", "migrate", "dev", "--name", "init"]],
    ]);
    expect(deps.error).not.toHaveBeenCalled();
  });

  it("only pushes to a database with tables, then prints how to record its state, then starts the app", async () => {
    const deps = makeDeps({ isEmpty: hasTables });
    expect(await runDevLocal([], deps)).toBe(130);
    expect(events).toEqual([
      "compose -p acme up -d --wait db mail",
      "check",
      "prisma db push",
      "note-pushed",
      "start",
    ]);
    expect(deps.schema.mock.calls).toEqual([[["prisma", "db", "push"]]]);
    expect(deps.ask).not.toHaveBeenCalled();
    expect(deps.error).not.toHaveBeenCalled();
  });

  it("deploys existing migrations without checking the database and without a note", async () => {
    write("prisma/migrations/20270104000000_init/migration.sql");
    const deps = makeDeps({ isEmpty });
    expect(await runDevLocal([], deps)).toBe(130);
    expect(events).toEqual([
      "compose -p acme up -d --wait db mail",
      "prisma migrate deploy",
      "start",
    ]);
    expect(deps.log.mock.calls).toEqual([
      ["App: http://localhost:3000"],
      ["Mailpit: http://localhost:8025"],
    ]);
  });

  it("pushes in the GatoJS repository without checking the database and without a note", async () => {
    write("gato/gato.json", "{}");
    write("prisma/migrations/.gitignore", "*\n!.gitignore\n");
    const deps = makeDeps({ isEmpty });
    expect(await runDevLocal([], deps)).toBe(130);
    expect(events).toEqual([
      "compose -p acme up -d --wait db mail",
      "prisma db push",
      "start",
    ]);
    expect(deps.log.mock.calls).toEqual([
      ["App: http://localhost:3000"],
      ["Mailpit: http://localhost:8025"],
    ]);
  });

  it("treats a project with its own gato folder but no gato/gato.json as a project", async () => {
    write("gato/notes.md");
    const deps = makeDeps({ isEmpty });
    await runDevLocal([], deps);
    expect(deps.schema.mock.calls).toEqual([
      [["prisma", "migrate", "dev", "--name", "init"]],
    ]);
  });

  it.each([".gitignore", "migration_lock.toml"])(
    "counts prisma/migrations with only %s as no migrations, also for a database with tables",
    async (file) => {
      write(`prisma/migrations/${file}`);
      const deps = makeDeps({ isEmpty: hasTables });
      await runDevLocal([], deps);
      expect(deps.schema.mock.calls).toEqual([[["prisma", "db", "push"]]]);
    },
  );

  it.each([
    { state: "an empty database", check: isEmpty },
    { state: "a database with tables", check: hasTables },
  ])(
    "stops without a note when the schema command fails on $state",
    async ({ check }) => {
      const deps = makeDeps({ isEmpty: check, schemaExit: 1 });
      expect(await runDevLocal([], deps)).toBe(1);
      expect(deps.error.mock.calls).toEqual([
        ["Applying the database schema failed"],
      ]);
      expect(deps.schema).toHaveBeenCalledTimes(1);
      expect(deps.log).not.toHaveBeenCalled();
      expect(deps.start).not.toHaveBeenCalled();
    },
  );

  it("keeps the short error when the push fails in the GatoJS repository", async () => {
    write("gato/gato.json", "{}");
    const deps = makeDeps({ schemaExit: 1 });
    expect(await runDevLocal([], deps)).toBe(1);
    expect(deps.error.mock.calls).toEqual([
      ["Applying the database schema failed"],
    ]);
    expect(deps.start).not.toHaveBeenCalled();
  });

  it("explains P3005 when the deploy of existing migrations fails, and resets nothing itself", async () => {
    write("prisma/migrations/20270104000000_init/migration.sql");
    const deps = makeDeps({ schemaExit: 1 });
    expect(await runDevLocal([], deps)).toBe(1);
    expect(deps.error.mock.calls).toEqual([[DEPLOY_FAILED]]);
    expect(events).toEqual([
      "compose -p acme up -d --wait db mail",
      "prisma migrate deploy",
    ]);
    expect(deps.log).not.toHaveBeenCalled();
  });

  it("stops before any schema command when the database cannot be read", async () => {
    const deps = makeDeps({
      isEmpty: async () => {
        throw new Error("Cannot read the database");
      },
    });
    expect(await runDevLocal([], deps)).toBe(1);
    expect(deps.error.mock.calls).toEqual([["Cannot read the database"]]);
    expect(deps.schema).not.toHaveBeenCalled();
    expect(deps.log).not.toHaveBeenCalled();
    expect(deps.start).not.toHaveBeenCalled();
  });

  it("does not check the database when the containers did not start", async () => {
    const deps = makeDeps({ composeExit: 1 });
    expect(await runDevLocal([], deps)).toBe(1);
    expect(events).toEqual(["compose -p acme up -d --wait db mail"]);
  });
});
