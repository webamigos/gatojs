import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import type { GatoDevProcess } from "@/shared/lib/modules/gato-config-dev";
import { runDevLocal, type Child } from "../run";

const REUSED_ENV =
  "COMPOSE_PROJECT_NAME=acme\nAPP_URL=http://localhost:3000\nDATABASE_URL=postgresql://localhost:5432/x\nBETTER_AUTH_SECRET=app-only\n";

const reports: GatoDevProcess = {
  name: "reports",
  command: "uv",
  args: ["run", "uvicorn", "app:app"],
  cwd: "services/reports",
  portEnv: "PORT",
  urlEnv: "REPORTS_SERVICE_URL",
};

const drawings: GatoDevProcess = {
  name: "drawings",
  command: "go",
  portEnv: "PORT",
  urlEnv: "DRAWINGS_SERVICE_URL",
};

describe("runDevLocal with dev.processes", () => {
  let root: string;

  const install = (modules: Record<string, object>) =>
    writeFileSync(join(root, ".gato/state.json"), JSON.stringify({ modules }));

  const writeEnv = (text: string) => writeFileSync(join(root, ".env"), text);

  const makeDeps = (
    config: GatoConfig,
    overrides: {
      env?: Record<string, string | undefined>;
      isFree?: (port: number) => Promise<boolean>;
      loadConfig?: () => Promise<GatoConfig>;
    } = {},
  ) => ({
    root,
    slug: "acme",
    env: {},
    isFree: vi.fn(async () => true),
    dockerRunning: vi.fn(async () => true),
    containersUsing: vi.fn(async () => []),
    compose: vi.fn(async () => 0),
    databaseIsEmpty: vi.fn(async () => true),
    schema: vi.fn(async () => 0),
    start: vi.fn<(children: Child[]) => Promise<number>>(async () => 130),
    ask: vi.fn(async () => "n"),
    log: vi.fn(),
    error: vi.fn(),
    loadConfig: async () => config,
    ...overrides,
  });

  const childrenOf = async (
    config: GatoConfig,
    overrides: Parameters<typeof makeDeps>[1] = {},
  ) => {
    const deps = makeDeps(config, overrides);
    await runDevLocal([], deps);
    expect(deps.error.mock.calls).toEqual([]);
    const children = deps.start.mock.calls[0]?.[0] ?? [];
    return Object.fromEntries(children.map((child) => [child.name, child]));
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "dev-local-processes-"));
    mkdirSync(join(root, ".gato"));
    mkdirSync(join(root, "services/reports"), { recursive: true });
    install({});
    writeEnv(REUSED_ENV);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("starts the service in its folder with a free port and gives its URL to the app and the worker", async () => {
    install({ jobs: {} });
    const children = await childrenOf({ dev: { processes: [reports] } });

    expect(Object.keys(children).sort()).toEqual(["app", "reports", "worker"]);
    expect(children.reports).toEqual({
      name: "reports",
      command: "uv",
      args: ["run", "uvicorn", "app:app"],
      cwd: join(root, "services/reports"),
      env: { PORT: "4100" },
    });
    expect(children.app).toEqual({
      name: "app",
      command: "npx",
      args: ["next", "dev", "--port", "3000"],
      env: { REPORTS_SERVICE_URL: "http://localhost:4100" },
    });
    expect(children.worker).toEqual({
      name: "worker",
      command: "npm",
      args: ["run", "worker:dev"],
      env: { REPORTS_SERVICE_URL: "http://localhost:4100" },
    });
  });

  it("starts no worker for a project without jobs", async () => {
    const children = await childrenOf({ dev: { processes: [reports] } });
    expect(Object.keys(children).sort()).toEqual(["app", "reports"]);
  });

  it("without args and cwd runs the bare command in the project root", async () => {
    const children = await childrenOf({ dev: { processes: [drawings] } });
    expect(children.drawings).toEqual({
      name: "drawings",
      command: "go",
      args: [],
      cwd: root,
      env: { PORT: "4100" },
    });
  });

  it("resolves a sibling folder from the project root and keeps an absolute path", async () => {
    const sibling = `${root}-service`;
    mkdirSync(sibling);
    try {
      const children = await childrenOf({
        dev: {
          processes: [
            { ...reports, cwd: `../${basename(sibling)}` },
            { ...drawings, cwd: sibling },
          ],
        },
      });
      expect(children.reports?.cwd).toBe(sibling);
      expect(children.drawings?.cwd).toBe(sibling);
    } finally {
      rmSync(sibling, { recursive: true, force: true });
    }
  });

  it("gives two services different ports and both URLs to the app, even when every port looks free", async () => {
    const children = await childrenOf({
      dev: { processes: [reports, drawings] },
    });
    expect(children.reports?.env).toEqual({ PORT: "4100" });
    expect(children.drawings?.env).toEqual({ PORT: "4101" });
    expect(children.app?.env).toEqual({
      REPORTS_SERVICE_URL: "http://localhost:4100",
      DRAWINGS_SERVICE_URL: "http://localhost:4101",
    });
  });

  it("prints the URL of every service", async () => {
    const deps = makeDeps({ dev: { processes: [reports, drawings] } });
    await runDevLocal([], deps);
    expect(deps.log).toHaveBeenCalledWith("reports: http://localhost:4100");
    expect(deps.log).toHaveBeenCalledWith("drawings: http://localhost:4101");
  });

  it("writes the port to the variable named in portEnv", async () => {
    const children = await childrenOf({
      dev: { processes: [{ ...reports, portEnv: "REPORTS_PORT" }] },
    });
    expect(children.reports?.env).toEqual({ REPORTS_PORT: "4100" });
  });

  it("skips a port that is busy", async () => {
    const children = await childrenOf(
      { dev: { processes: [reports] } },
      { isFree: async (port) => port !== 4100 && port !== 4101 },
    );
    expect(children.reports?.env).toEqual({ PORT: "4102" });
    expect(children.app?.env).toEqual({
      REPORTS_SERVICE_URL: "http://localhost:4102",
    });
  });

  it("does not take the port of the app, which is still free at that moment", async () => {
    writeEnv("COMPOSE_PROJECT_NAME=acme\nAPP_URL=http://localhost:4100\n");
    const children = await childrenOf({ dev: { processes: [reports] } });
    expect(children.app?.args).toEqual(["next", "dev", "--port", "4100"]);
    expect(children.reports?.env).toEqual({ PORT: "4101" });
  });

  it("does not take a port of a Compose service", async () => {
    writeEnv(
      "COMPOSE_PROJECT_NAME=acme\nDB_PORT=4100\nMAILPIT_UI_PORT=4101\nMAILPIT_SMTP_PORT=4102\n",
    );
    const children = await childrenOf({ dev: { processes: [reports] } });
    expect(children.reports?.env).toEqual({ PORT: "4103" });
  });

  it("keeps the PORT of the shell for the app only", async () => {
    const children = await childrenOf(
      { dev: { processes: [reports] } },
      { env: { PORT: "3009" } },
    );
    expect(children.app?.args).toEqual(["next", "dev", "--port", "3009"]);
    expect(children.reports?.env).toEqual({ PORT: "4100" });
  });

  it("replaces a URL that the shell or .env already sets", async () => {
    writeEnv(
      "COMPOSE_PROJECT_NAME=acme\nREPORTS_SERVICE_URL=http://localhost:8000\n",
    );
    const children = await childrenOf(
      { dev: { processes: [reports] } },
      { env: { REPORTS_SERVICE_URL: "http://localhost:9000" } },
    );
    expect(children.app?.env).toEqual({
      REPORTS_SERVICE_URL: "http://localhost:4100",
    });
  });

  it("returns the exit code of the started processes", async () => {
    const deps = {
      ...makeDeps({ dev: { processes: [reports] } }),
      start: vi.fn(async () => 3),
    };
    await expect(runDevLocal([], deps)).resolves.toBe(3);
  });

  it.each([[{}], [{ dev: {} }], [{ dev: { processes: [] } }]])(
    "starts what it started before and checks only the ports of the app and the worker with the config %j",
    async (config) => {
      install({ jobs: {} });
      const isFree = vi.fn<(port: number) => Promise<boolean>>(
        async () => true,
      );
      const deps = makeDeps(config, { isFree });
      await runDevLocal([], deps);
      expect(deps.start.mock.calls).toEqual([
        [
          [
            {
              name: "app",
              command: "npx",
              args: ["next", "dev", "--port", "3000"],
            },
            { name: "worker", command: "npm", args: ["run", "worker:dev"] },
          ],
        ],
      ]);
      expect(
        [...new Set(isFree.mock.calls.map(([port]) => port))].sort(),
      ).toEqual([3000, 3100]);
    },
  );

  it("refuses the name app before it touches Docker or .env", async () => {
    rmSync(join(root, ".env"));
    writeFileSync(join(root, ".env.example"), "A=1\n");
    const deps = makeDeps({
      dev: { processes: [{ ...reports, name: "app" }] },
    });
    const code = await runDevLocal([], deps);
    expect(code).toBe(1);
    expect(deps.error.mock.calls).toEqual([
      [
        'Invalid src/gato.config.ts:\n- dev.processes[0].name: "app" is taken by dev:local',
      ],
    ]);
    expect(deps.dockerRunning).not.toHaveBeenCalled();
    expect(deps.compose).not.toHaveBeenCalled();
    expect(deps.start).not.toHaveBeenCalled();
    expect(existsSync(join(root, ".env"))).toBe(false);
  });

  it("lists every problem of the config in one message", async () => {
    const deps = makeDeps({
      dev: {
        processes: [{ ...reports, command: " ", urlEnv: "DATABASE_URL" }],
      },
    });
    await runDevLocal([], deps);
    expect(deps.error.mock.calls).toEqual([
      [
        "Invalid src/gato.config.ts:\n- dev.processes.reports.command: must not be blank\n- dev.processes.reports.urlEnv: DATABASE_URL is set by dev:local",
      ],
    ]);
  });

  it("stops with the message of a config that cannot be loaded", async () => {
    const deps = makeDeps(
      {},
      {
        loadConfig: async () => {
          throw new Error("Unexpected token in src/gato.config.ts");
        },
      },
    );
    await expect(runDevLocal([], deps)).resolves.toBe(1);
    expect(deps.error.mock.calls).toEqual([
      ["Unexpected token in src/gato.config.ts"],
    ]);
    expect(deps.compose).not.toHaveBeenCalled();
    expect(deps.start).not.toHaveBeenCalled();
  });

  it.each([[["--down"]], [["--reset", "--yes"]]])(
    "%j still works with an invalid config",
    async (argv) => {
      const deps = makeDeps({
        dev: { processes: [{ ...reports, name: "app" }] },
      });
      await expect(runDevLocal(argv, deps)).resolves.toBe(0);
      expect(deps.error.mock.calls).toEqual([]);
    },
  );

  it("stops when no port from 4100 is free", async () => {
    const deps = makeDeps(
      { dev: { processes: [reports] } },
      { isFree: async (port) => port < 4100 },
    );
    await expect(runDevLocal([], deps)).resolves.toBe(1);
    expect(deps.error.mock.calls).toEqual([
      ["No free port found for reports from 4100"],
    ]);
    expect(deps.start).not.toHaveBeenCalled();
  });

  test.prop(
    [
      fc.integer({ min: 1, max: 5 }),
      fc.uniqueArray(fc.integer({ min: 4100, max: 4112 })),
      fc.integer({ min: 4100, max: 4112 }),
    ],
    { numRuns: 40 },
  )(
    "never gives a service a busy port, the port of the app or the port of another service",
    async (count, busy, appPort) => {
      const children = await childrenOf(
        {
          dev: {
            processes: ["a", "b", "c", "d", "e"]
              .slice(0, count)
              .map((name) => ({
                name,
                command: "go",
                portEnv: "PORT",
                urlEnv: `${name.toUpperCase()}_URL`,
              })),
          },
        },
        {
          env: { PORT: String(appPort) },
          isFree: async (port) => port === appPort || !busy.includes(port),
        },
      );
      const ports = Object.values(children)
        .filter((child) => child.name !== "app")
        .map((child) => Number(child.env?.PORT));
      expect(ports).toHaveLength(count);
      expect(new Set(ports).size).toBe(count);
      expect(ports).not.toContain(appPort);
      expect(ports.filter((port) => busy.includes(port))).toEqual([]);
    },
  );
});
