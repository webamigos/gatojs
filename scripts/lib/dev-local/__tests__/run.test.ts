import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runDevLocal } from "../run";

const exampleEnv =
  "DATABASE_URL=postgresql://localhost:5432/x\nSMTP_URL=smtp://localhost:1025\nAPP_URL=http://localhost:3000\n";

const makeRoot = (
  modules: Record<string, object>,
  migrations: string[] = [],
) => {
  const root = mkdtempSync(join(tmpdir(), "dev-local-run-"));
  mkdirSync(join(root, ".gato"));
  writeFileSync(join(root, ".gato/state.json"), JSON.stringify({ modules }));
  writeFileSync(join(root, ".env.example"), exampleEnv);
  mkdirSync(join(root, "prisma/migrations"), { recursive: true });
  migrations.forEach((name) =>
    mkdirSync(join(root, "prisma/migrations", name)),
  );
  return root;
};

const makeDeps = (root: string, overrides = {}) => ({
  root,
  slug: "gato-project",
  env: {} as Record<string, string | undefined>,
  isFree: vi.fn<(port: number) => Promise<boolean>>(async () => true),
  dockerRunning: vi.fn(async () => true),
  containersUsing: vi.fn<(path: string) => Promise<string[]>>(async () => []),
  compose: vi.fn<
    (args: string[], env?: Record<string, string>) => Promise<number>
  >(async () => 0),
  databaseIsEmpty: vi.fn(async () => true),
  schema: vi.fn<(args: string[]) => Promise<number>>(async () => 0),
  start: vi.fn<(children: { name: string }[]) => Promise<number>>(
    async () => 130,
  ),
  ask: vi.fn<(question: string) => Promise<string>>(async () => "n"),
  log: vi.fn(),
  error: vi.fn(),
  loadConfig: async () => ({}),
  ...overrides,
});

const checkedPorts = (deps: ReturnType<typeof makeDeps>) =>
  [...new Set(deps.isFree.mock.calls.map(([port]) => port))].sort();

describe("runDevLocal", () => {
  let root: string;
  beforeEach(() => {
    root = makeRoot({ "api-keys": {} });
  });

  it("starts the stack, applies the schema and starts only the app without jobs", async () => {
    const deps = makeDeps(root);
    const code = await runDevLocal([], deps);
    expect(deps.compose).toHaveBeenCalledWith(
      ["-p", "gato-project-local", "up", "-d", "--wait", "db", "mail"],
      expect.objectContaining({
        DB_PORT: "5470",
        MAILPIT_UI_PORT: "8045",
        MAILPIT_SMTP_PORT: "1045",
      }),
    );
    expect(deps.schema.mock.calls).toEqual([
      [["prisma", "migrate", "dev", "--name", "init"]],
    ]);
    expect(deps.start.mock.calls[0][0].map((c) => c.name)).toEqual(["app"]);
    expect(code).toBe(130);
    expect(
      readFileSync(join(root, ".env"), "utf8")
        .split("\n")
        .filter((line) => line !== "")
        .sort(),
    ).toEqual([
      "APP_URL=http://localhost:3000",
      "COMPOSE_PROJECT_NAME=gato-project-local",
      "DATABASE_URL=postgresql://localhost:5470/x",
      "DB_PORT=5470",
      "MAILPIT_SMTP_PORT=1045",
      "MAILPIT_UI_PORT=8045",
      "SMTP_URL=smtp://localhost:1045",
    ]);
  });

  it("starts redis and the worker with jobs and migrates when a migration exists", async () => {
    const jobsRoot = makeRoot({ jobs: {} }, ["20260101_init"]);
    const deps = makeDeps(jobsRoot);
    await runDevLocal([], deps);
    expect(deps.compose.mock.calls[0][0]).toEqual([
      "-p",
      "gato-project-local",
      "up",
      "-d",
      "--wait",
      "db",
      "mail",
      "redis",
    ]);
    expect(deps.schema).toHaveBeenCalledWith(["prisma", "migrate", "deploy"]);
    expect(deps.start.mock.calls[0][0].map((c) => c.name)).toEqual([
      "app",
      "worker",
    ]);
  });

  it("prints the URLs", async () => {
    const deps = makeDeps(root);
    await runDevLocal([], deps);
    const printed = deps.log.mock.calls.map((c) => String(c[0])).join("\n");
    expect(printed).toContain("App: http://localhost:3000");
    expect(printed).toContain("Mailpit: http://localhost:8045");
  });

  it("explains a Compose failure and stops before the schema and the app", async () => {
    const deps = makeDeps(root, { compose: vi.fn(async () => 1) });
    const code = await runDevLocal([], deps);
    expect(code).toBe(1);
    expect(deps.error).toHaveBeenCalledWith(
      "docker compose up failed (see its output above). If a port is busy, change DB_PORT, MAILPIT_UI_PORT, MAILPIT_SMTP_PORT or REDIS_PORT in .env, and the same port in DATABASE_URL, SMTP_URL or REDIS_URL.",
    );
    expect(deps.error).not.toHaveBeenCalledWith(
      "Docker is not running: start Docker and run the command again.",
    );
    expect(deps.schema).not.toHaveBeenCalled();
    expect(deps.start).not.toHaveBeenCalled();
  });

  it("stops before Compose when Docker is not running", async () => {
    const deps = makeDeps(root, { dockerRunning: vi.fn(async () => false) });
    const code = await runDevLocal([], deps);
    expect(code).toBe(1);
    expect(deps.error).toHaveBeenCalledWith(
      "Docker is not running: start Docker and run the command again.",
    );
    expect(deps.error).not.toHaveBeenCalledWith(
      "docker compose up failed (see its output above). If a port is busy, change DB_PORT, MAILPIT_UI_PORT, MAILPIT_SMTP_PORT or REDIS_PORT in .env, and the same port in DATABASE_URL, SMTP_URL or REDIS_URL.",
    );
    expect(deps.compose).not.toHaveBeenCalled();
    expect(deps.schema).not.toHaveBeenCalled();
    expect(deps.start).not.toHaveBeenCalled();
  });

  it("stops the project with --down and keeps volumes", async () => {
    const deps = makeDeps(root);
    const code = await runDevLocal(["--down"], deps);
    expect(deps.compose.mock.calls[0][0]).toEqual([
      "-p",
      "gato-project-local",
      "down",
    ]);
    expect(code).toBe(0);
    expect(deps.start).not.toHaveBeenCalled();
  });

  it("asks before --reset and exits 1 without calling Compose on anything but y", async () => {
    const deps = makeDeps(root, { ask: vi.fn(async () => "yes please") });
    const code = await runDevLocal(["--reset"], deps);
    expect(deps.ask).toHaveBeenCalledWith(
      "Delete the local data of gato-project-local (postgres, redis, minio and uploads in volumes)? [y/N]",
    );
    expect(code).toBe(1);
    expect(deps.compose).not.toHaveBeenCalled();
  });

  it("runs down -v after y", async () => {
    const deps = makeDeps(root, { ask: vi.fn(async () => "y") });
    const code = await runDevLocal(["--reset"], deps);
    expect(deps.compose.mock.calls[0][0]).toEqual([
      "-p",
      "gato-project-local",
      "down",
      "-v",
    ]);
    expect(code).toBe(0);
  });

  it("skips the question with --reset --yes", async () => {
    const deps = makeDeps(root);
    await runDevLocal(["--reset", "--yes"], deps);
    expect(deps.ask).not.toHaveBeenCalled();
    expect(deps.compose.mock.calls[0][0]).toEqual([
      "-p",
      "gato-project-local",
      "down",
      "-v",
    ]);
  });

  it("reports an unknown option and exits 1 without running anything", async () => {
    const deps = makeDeps(root);
    const code = await runDevLocal(["--bogus"], deps);
    expect(code).toBe(1);
    expect(deps.error).toHaveBeenCalledWith("Unknown option: --bogus");
    expect(deps.compose).not.toHaveBeenCalled();
  });
});

describe("runDevLocal start flow", () => {
  const rootWith = (
    options: {
      example?: string;
      migrations?: string[];
      files?: string[];
      noDir?: boolean;
      modules?: Record<string, object>;
    } = {},
  ) => {
    const root = mkdtempSync(join(tmpdir(), "dev-local-flow-"));
    mkdirSync(join(root, ".gato"));
    writeFileSync(
      join(root, ".gato/state.json"),
      JSON.stringify({ modules: options.modules ?? {} }),
    );
    writeFileSync(join(root, ".env.example"), options.example ?? "A=1\n");
    if (!options.noDir) {
      mkdirSync(join(root, "prisma/migrations"), { recursive: true });
    }
    (options.migrations ?? []).forEach((name) =>
      mkdirSync(join(root, "prisma/migrations", name)),
    );
    (options.files ?? []).forEach((name) =>
      writeFileSync(join(root, "prisma/migrations", name), ""),
    );
    return root;
  };

  it("creates the first migration when prisma/migrations is missing", async () => {
    const deps = makeDeps(rootWith({ noDir: true }));
    await runDevLocal([], deps);
    expect(deps.schema.mock.calls).toEqual([
      [["prisma", "migrate", "dev", "--name", "init"]],
    ]);
  });

  it("creates the first migration when prisma/migrations holds only files", async () => {
    const deps = makeDeps(
      rootWith({ files: ["migration_lock.toml", ".gitignore"] }),
    );
    await runDevLocal([], deps);
    expect(deps.schema.mock.calls).toEqual([
      [["prisma", "migrate", "dev", "--name", "init"]],
    ]);
  });

  it("deploys migrations when a subfolder sits next to files", async () => {
    const deps = makeDeps(
      rootWith({
        files: ["migration_lock.toml"],
        migrations: ["20260101_init"],
      }),
    );
    await runDevLocal([], deps);
    expect(deps.schema).toHaveBeenCalledWith(["prisma", "migrate", "deploy"]);
  });

  it("returns 1 and starts nothing when the schema step fails", async () => {
    const deps = makeDeps(rootWith(), { schema: vi.fn(async () => 1) });
    const code = await runDevLocal([], deps);
    expect(code).toBe(1);
    expect(deps.start).not.toHaveBeenCalled();
    expect(deps.log).not.toHaveBeenCalled();
  });

  it("falls back to http://localhost:3000 without APP_URL", async () => {
    const deps = makeDeps(rootWith());
    await runDevLocal([], deps);
    expect(deps.log).toHaveBeenCalledWith("App: http://localhost:3000");
  });

  it("uses a custom APP_URL", async () => {
    const deps = makeDeps(
      rootWith({ example: "APP_URL=http://localhost:3100\n" }),
    );
    await runDevLocal([], deps);
    expect(deps.log).toHaveBeenCalledWith("App: http://localhost:3100");
  });

  it("spawns next dev on port 3000 for the app without jobs", async () => {
    const deps = makeDeps(rootWith());
    await runDevLocal([], deps);
    expect(deps.start).toHaveBeenCalledWith([
      { name: "app", command: "npx", args: ["next", "dev", "--port", "3000"] },
    ]);
  });

  it("spawns next dev on the port of APP_URL", async () => {
    const deps = makeDeps(
      rootWith({ example: "APP_URL=http://localhost:3005\n" }),
    );
    await runDevLocal([], deps);
    expect(deps.start).toHaveBeenCalledWith([
      { name: "app", command: "npx", args: ["next", "dev", "--port", "3005"] },
    ]);
  });

  it("spawns next dev on the PORT from the environment", async () => {
    const deps = makeDeps(
      rootWith({ example: "APP_URL=http://localhost:3005\n" }),
      { env: { PORT: "3009" } },
    );
    await runDevLocal([], deps);
    expect(deps.start).toHaveBeenCalledWith([
      {
        name: "app",
        command: "npx",
        args: ["next", "dev", "--port", "3009"],
        env: { APP_URL: "http://localhost:3009" },
      },
    ]);
  });

  it("spawns next dev and npm run worker:dev with jobs", async () => {
    const deps = makeDeps(rootWith({ modules: { jobs: {} } }));
    await runDevLocal([], deps);
    expect(deps.start).toHaveBeenCalledWith([
      { name: "app", command: "npx", args: ["next", "dev", "--port", "3000"] },
      { name: "worker", command: "npm", args: ["run", "worker:dev"] },
    ]);
  });
});

describe("runDevLocal with the project's Compose project", () => {
  const rootWithEnv = (
    envFile: string,
    modules: Record<string, object> = { "api-keys": {} },
  ) => {
    const root = makeRoot(modules);
    writeFileSync(join(root, ".env"), envFile);
    return root;
  };

  const readEnv = (root: string) => readFileSync(join(root, ".env"), "utf8");

  const reusedEnv =
    "COMPOSE_PROJECT_NAME=acme-x1y2z3\nDATABASE_URL=postgresql://localhost:5432/x\nSMTP_URL=smtp://localhost:1025\n";

  it("reuses the project named in .env with the Compose default ports and probes only the port of the app", async () => {
    const root = rootWithEnv(reusedEnv);
    const deps = makeDeps(root, { slug: "acme" });
    await runDevLocal([], deps);
    expect(deps.compose).toHaveBeenCalledWith(
      ["-p", "acme-x1y2z3", "up", "-d", "--wait", "db", "mail"],
      { DB_PORT: "5432", MAILPIT_UI_PORT: "8025", MAILPIT_SMTP_PORT: "1025" },
    );
    expect(checkedPorts(deps)).toEqual([3000]);
    expect(readEnv(root)).toBe(reusedEnv);
  });

  it("passes the Compose defaults for redis and minio when reusing a project", async () => {
    const envFile =
      "COMPOSE_PROJECT_NAME=acme-x1y2z3\nDATABASE_URL=postgresql://localhost:5432/x\nSTORAGE_PROVIDER=s3\n";
    const root = rootWithEnv(envFile, { jobs: {}, storage: {} });
    const deps = makeDeps(root, { slug: "acme" });
    await runDevLocal([], deps);
    expect(deps.compose.mock.calls[0][0]).toEqual([
      "-p",
      "acme-x1y2z3",
      "up",
      "-d",
      "--wait",
      "db",
      "mail",
      "redis",
      "minio",
      "minio-init",
    ]);
    expect(deps.compose.mock.calls[0][1]).toEqual(
      expect.objectContaining({
        DB_PORT: "5432",
        MAILPIT_UI_PORT: "8025",
        MAILPIT_SMTP_PORT: "1025",
        REDIS_PORT: "6379",
        MINIO_PORT: "9000",
        MINIO_CONSOLE_PORT: "9001",
      }),
    );
    expect(checkedPorts(deps)).toEqual([3000, 3100]);
    expect(readEnv(root)).toBe(envFile);
  });

  it("passes the DB_PORT from .env when reusing and leaves .env unchanged", async () => {
    const envFile =
      "COMPOSE_PROJECT_NAME=acme-x1y2z3\nDATABASE_URL=postgresql://localhost:5433/x\nDB_PORT=5433\n";
    const root = rootWithEnv(envFile);
    const deps = makeDeps(root, { slug: "acme" });
    await runDevLocal([], deps);
    expect(deps.compose).toHaveBeenCalledWith(
      ["-p", "acme-x1y2z3", "up", "-d", "--wait", "db", "mail"],
      { DB_PORT: "5433", MAILPIT_UI_PORT: "8025", MAILPIT_SMTP_PORT: "1025" },
    );
    expect(checkedPorts(deps)).toEqual([3000]);
    expect(readEnv(root)).toBe(envFile);
  });

  it("prefers a port from the shell over .env when reusing", async () => {
    const envFile = "COMPOSE_PROJECT_NAME=acme-x1y2z3\nDB_PORT=5433\n";
    const root = rootWithEnv(envFile);
    const deps = makeDeps(root, {
      slug: "acme",
      env: { DB_PORT: "5434" },
    });
    await runDevLocal([], deps);
    expect(deps.compose.mock.calls[0][1]).toEqual(
      expect.objectContaining({ DB_PORT: "5434" }),
    );
    expect(readEnv(root)).toBe(envFile);
  });

  it("prints the Mailpit URL on the default port when reusing", async () => {
    const deps = makeDeps(rootWithEnv(reusedEnv), { slug: "acme" });
    await runDevLocal([], deps);
    expect(deps.log).toHaveBeenCalledWith("Mailpit: http://localhost:8025");
  });

  it("lets a shell COMPOSE_PROJECT_NAME win over .env", async () => {
    const root = rootWithEnv(reusedEnv);
    const deps = makeDeps(root, {
      slug: "acme",
      env: { COMPOSE_PROJECT_NAME: "other" },
    });
    await runDevLocal([], deps);
    expect(deps.compose.mock.calls[0][0]).toEqual([
      "-p",
      "other",
      "up",
      "-d",
      "--wait",
      "db",
      "mail",
    ]);
    expect(checkedPorts(deps)).toEqual([3000]);
  });

  it("falls back to <slug>-local, picks free ports and writes the name to .env once", async () => {
    const root = makeRoot({ "api-keys": {} });
    const deps = makeDeps(root, { slug: "acme" });
    await runDevLocal([], deps);
    expect(deps.compose).toHaveBeenCalledWith(
      ["-p", "acme-local", "up", "-d", "--wait", "db", "mail"],
      expect.objectContaining({
        DB_PORT: "5470",
        MAILPIT_UI_PORT: "8045",
        MAILPIT_SMTP_PORT: "1045",
      }),
    );
    expect(deps.isFree).toHaveBeenCalled();
    expect(readEnv(root).match(/^COMPOSE_PROJECT_NAME=.*$/gm)).toEqual([
      "COMPOSE_PROJECT_NAME=acme-local",
    ]);

    const second = makeDeps(root, { slug: "acme" });
    await runDevLocal([], second);
    expect(second.compose).toHaveBeenCalledWith(
      ["-p", "acme-local", "up", "-d", "--wait", "db", "mail"],
      { DB_PORT: "5470", MAILPIT_UI_PORT: "8045", MAILPIT_SMTP_PORT: "1045" },
    );
    expect(readEnv(root).match(/^COMPOSE_PROJECT_NAME=.*$/gm)).toEqual([
      "COMPOSE_PROJECT_NAME=acme-local",
    ]);
  });

  it("treats an empty COMPOSE_PROJECT_NAME in .env as unset", async () => {
    const root = rootWithEnv(
      "COMPOSE_PROJECT_NAME=\nDATABASE_URL=postgresql://localhost:5432/x\n",
    );
    const deps = makeDeps(root, { slug: "acme" });
    await runDevLocal([], deps);
    expect(deps.compose.mock.calls[0][0]).toEqual([
      "-p",
      "acme-local",
      "up",
      "-d",
      "--wait",
      "db",
      "mail",
    ]);
    expect(deps.isFree).toHaveBeenCalled();
  });

  it("stops the project named in .env with --down", async () => {
    const deps = makeDeps(rootWithEnv(reusedEnv), { slug: "acme" });
    const code = await runDevLocal(["--down"], deps);
    expect(deps.compose.mock.calls[0][0]).toEqual([
      "-p",
      "acme-x1y2z3",
      "down",
    ]);
    expect(code).toBe(0);
  });

  it("names the project from .env in the --reset question", async () => {
    const deps = makeDeps(rootWithEnv(reusedEnv), { slug: "acme" });
    await runDevLocal(["--reset"], deps);
    expect(deps.ask).toHaveBeenCalledWith(
      "Delete the local data of acme-x1y2z3 (postgres, redis, minio and uploads in volumes)? [y/N]",
    );
  });

  it("resets the project named in .env with --reset --yes", async () => {
    const deps = makeDeps(rootWithEnv(reusedEnv), { slug: "acme" });
    const code = await runDevLocal(["--reset", "--yes"], deps);
    expect(deps.compose.mock.calls[0][0]).toEqual([
      "-p",
      "acme-x1y2z3",
      "down",
      "-v",
    ]);
    expect(code).toBe(0);
  });

  it("stops the shell-named project with --down", async () => {
    const deps = makeDeps(rootWithEnv(reusedEnv), {
      slug: "acme",
      env: { COMPOSE_PROJECT_NAME: "other" },
    });
    await runDevLocal(["--down"], deps);
    expect(deps.compose.mock.calls[0][0]).toEqual(["-p", "other", "down"]);
  });
});
