import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runDevLocal } from "../run";

const exampleEnv =
  "DATABASE_URL=postgresql://postgres:postgres@localhost:5432/x\nSMTP_URL=smtp://localhost:1025\nAPP_URL=http://localhost:3000\n";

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
  isFree: vi.fn(async () => true),
  compose: vi.fn<
    (args: string[], env?: Record<string, string>) => Promise<number>
  >(async () => 0),
  schema: vi.fn<(args: string[]) => Promise<number>>(async () => 0),
  start: vi.fn<(children: { name: string }[]) => Promise<number>>(
    async () => 130,
  ),
  ask: vi.fn<(question: string) => Promise<string>>(async () => "n"),
  log: vi.fn(),
  error: vi.fn(),
  ...overrides,
});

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
    expect(deps.schema).toHaveBeenCalledWith(["prisma", "db", "push"]);
    expect(deps.start.mock.calls[0][0].map((c) => c.name)).toEqual(["app"]);
    expect(code).toBe(130);
    expect(readFileSync(join(root, ".env"), "utf8")).toBe(
      "DATABASE_URL=postgresql://postgres:postgres@localhost:5470/x\nSMTP_URL=smtp://localhost:1045\nAPP_URL=http://localhost:3000\nDB_PORT=5470\nMAILPIT_UI_PORT=8045\nMAILPIT_SMTP_PORT=1045\n",
    );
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

  it("explains a Docker failure and stops before the schema and the app", async () => {
    const deps = makeDeps(root, { compose: vi.fn(async () => 1) });
    const code = await runDevLocal([], deps);
    expect(code).toBe(1);
    expect(deps.error).toHaveBeenCalledWith(
      "Docker is not running or Compose failed: start Docker and run the command again",
    );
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
      "Delete the local database and uploads volumes of gato-project-local? [y/N]",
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
