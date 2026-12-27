import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import { runDevLocal, type Child } from "../run";

const LOCAL_ENV =
  "APP_URL=http://localhost:3000\nCOMPOSE_PROJECT_NAME=acme-x1y2z3\n";

const MAILPIT = "Mailpit: http://localhost:8025";

describe("runDevLocal choosing the ports of the app and the worker", () => {
  let root: string;

  const writeEnv = (text: string) => writeFileSync(join(root, ".env"), text);
  const readEnv = () => readFileSync(join(root, ".env"), "utf8");

  const install = (modules: Record<string, object>) =>
    writeFileSync(join(root, ".gato/state.json"), JSON.stringify({ modules }));

  const run = async ({
    busy = [],
    shell = {},
    config = {},
    composeExit = 0,
  }: {
    busy?: number[];
    shell?: Record<string, string | undefined>;
    config?: GatoConfig;
    composeExit?: number;
  } = {}) => {
    const isFree = vi.fn(async (port: number) => !busy.includes(port));
    const compose = vi.fn(async () => composeExit);
    const schema = vi.fn(async () => 0);
    const start = vi.fn<(children: Child[]) => Promise<number>>(
      async () => 130,
    );
    const log = vi.fn<(message: string) => void>();
    const error = vi.fn<(message: string) => void>();
    const code = await runDevLocal([], {
      root,
      slug: "acme",
      env: shell,
      isFree,
      dockerRunning: async () => true,
      containersUsing: async () => [],
      compose,
      databaseIsEmpty: async () => false,
      schema,
      loadConfig: async () => config,
      start,
      ask: async () => "n",
      log,
      error,
    });
    const children = start.mock.calls[0]?.[0] ?? [];
    return {
      code,
      isFree,
      compose,
      schema,
      start,
      children,
      app: children.find(({ name }) => name === "app"),
      worker: children.find(({ name }) => name === "worker"),
      logs: log.mock.calls.map(([message]) => message),
      errors: error.mock.calls.map(([message]) => message),
    };
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "dev-local-ports-"));
    mkdirSync(join(root, ".gato"));
    mkdirSync(join(root, "prisma/migrations/20270104000000_init"), {
      recursive: true,
    });
    install({});
    writeEnv(LOCAL_ENV);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("starts the app as before when its port is free, with no line about ports", async () => {
    const { code, children, logs, errors } = await run();
    expect(code).toBe(130);
    expect(children).toEqual([
      { name: "app", command: "npx", args: ["next", "dev", "--port", "3000"] },
    ]);
    expect(logs).toEqual(["App: http://localhost:3000", MAILPIT]);
    expect(errors).toEqual([]);
  });

  it("moves the app from a busy port for this run and leaves .env alone", async () => {
    const { code, children, logs } = await run({ busy: [3000] });
    expect(code).toBe(130);
    expect(children).toEqual([
      {
        name: "app",
        command: "npx",
        args: ["next", "dev", "--port", "3001"],
        env: { APP_URL: "http://localhost:3001" },
      },
    ]);
    expect(logs).toHaveLength(3);
    expect(logs).toEqual(
      expect.arrayContaining([
        "App: http://localhost:3001",
        "Port 3000 is busy: the app uses 3001 this time. APP_URL in .env is not changed.",
        MAILPIT,
      ]),
    );
    expect(readEnv()).toBe(LOCAL_ENV);
  });

  it("says right after the busy port that sign-in through a provider can fail", async () => {
    writeEnv(`${LOCAL_ENV}AUTH_GOOGLE_CLIENT_ID=id-1\n`);
    const { logs } = await run({ busy: [3000] });
    const moved = logs.indexOf(
      "Port 3000 is busy: the app uses 3001 this time. APP_URL in .env is not changed.",
    );
    expect(moved).toBeGreaterThanOrEqual(0);
    expect(logs[moved + 1]).toBe(
      "Sign-in through an outside provider (such as Google or GitHub) works only on the address registered there, so it can fail this time.",
    );
  });

  it("does not mention sign-in when the app keeps its port", async () => {
    writeEnv(`${LOCAL_ENV}AUTH_GOOGLE_CLIENT_ID=id-1\n`);
    const { logs } = await run();
    expect(logs).toEqual(["App: http://localhost:3000", MAILPIT]);
  });

  it("does not write the new port to the .env that the first run creates", async () => {
    rmSync(join(root, ".env"));
    writeFileSync(
      join(root, ".env.example"),
      "APP_URL=http://localhost:3000\nDATABASE_URL=postgresql://localhost:5432/x\n",
    );
    const { app } = await run({ busy: [3000] });
    expect(app?.args).toEqual(["next", "dev", "--port", "3001"]);
    expect(app?.env).toEqual({ APP_URL: "http://localhost:3001" });
    expect(readEnv()).toBe(
      "APP_URL=http://localhost:3000\nDATABASE_URL=postgresql://localhost:5470/x\nDB_PORT=5470\nMAILPIT_UI_PORT=8045\nMAILPIT_SMTP_PORT=1045\nCOMPOSE_PROJECT_NAME=acme-local\n",
    );
  });

  it("skips every busy port", async () => {
    const { app } = await run({ busy: [3000, 3001] });
    expect(app?.args).toEqual(["next", "dev", "--port", "3002"]);
  });

  it("moves from a busy PORT of .env", async () => {
    writeEnv(
      "PORT=3005\nAPP_URL=http://localhost:3005\nCOMPOSE_PROJECT_NAME=acme-x1y2z3\n",
    );
    const { app } = await run({ busy: [3005] });
    expect(app?.args).toEqual(["next", "dev", "--port", "3006"]);
    expect(app?.env).toEqual({ APP_URL: "http://localhost:3006" });
  });

  it("uses the PORT of the shell in the address that it prints and gives to the app", async () => {
    const { app, logs } = await run({ shell: { PORT: "3970" } });
    expect(app?.args).toEqual(["next", "dev", "--port", "3970"]);
    expect(app?.env).toEqual({ APP_URL: "http://localhost:3970" });
    expect(logs).toEqual(["App: http://localhost:3970", MAILPIT]);
  });

  it.each([
    {
      reason: "the shell chose it",
      appUrl: "http://localhost:3000",
      shell: { PORT: "3970" },
      message:
        "Port 3970 is busy. Stop the program that uses it, or set another PORT.",
    },
    {
      reason: "a tunnel points to it",
      appUrl: "https://demo.example.test",
      shell: {},
      message:
        "Port 3000 is busy. Stop the program that uses it, or set another PORT.",
    },
    {
      reason: "a local HTTPS proxy points to it",
      appUrl: "https://localhost:3000",
      shell: {},
      message:
        "Port 3000 is busy. Stop the program that uses it, or set another PORT.",
    },
  ])(
    "stops before any container when the port is busy and $reason",
    async ({ appUrl, shell, message }) => {
      writeEnv(`APP_URL=${appUrl}\nCOMPOSE_PROJECT_NAME=acme-x1y2z3\n`);
      const { code, compose, schema, start, errors, logs } = await run({
        busy: [3000, 3970],
        shell,
      });
      expect(code).toBe(1);
      expect(errors).toEqual([message]);
      expect(compose).not.toHaveBeenCalled();
      expect(schema).not.toHaveBeenCalled();
      expect(start).not.toHaveBeenCalled();
      expect(logs).toEqual([]);
    },
  );

  it("keeps a tunnel address and starts the app on the port behind it", async () => {
    writeEnv(
      "APP_URL=https://demo.example.test\nCOMPOSE_PROJECT_NAME=acme-x1y2z3\n",
    );
    const { children, logs } = await run();
    expect(children).toEqual([
      { name: "app", command: "npx", args: ["next", "dev", "--port", "3000"] },
    ]);
    expect(logs).toEqual(["App: https://demo.example.test", MAILPIT]);
  });

  it("takes APP_URL from the shell before .env", async () => {
    const { app, logs } = await run({
      shell: { APP_URL: "http://localhost:4000" },
    });
    expect(app?.args).toEqual(["next", "dev", "--port", "4000"]);
    expect(logs).toEqual(["App: http://localhost:4000", MAILPIT]);
  });

  it("keeps 127.0.0.1 in the address after a move", async () => {
    writeEnv(
      "APP_URL=http://127.0.0.1:3000\nCOMPOSE_PROJECT_NAME=acme-x1y2z3\n",
    );
    const { app, logs } = await run({ busy: [3000] });
    expect(app?.env).toEqual({ APP_URL: "http://127.0.0.1:3001" });
    expect(logs).toContain("App: http://127.0.0.1:3001");
  });

  it("leaves a missing APP_URL to the app", async () => {
    writeEnv("COMPOSE_PROJECT_NAME=acme-x1y2z3\n");
    const { children, logs } = await run();
    expect(children).toEqual([
      { name: "app", command: "npx", args: ["next", "dev", "--port", "3000"] },
    ]);
    expect(logs).toEqual(["App: http://localhost:3000", MAILPIT]);
  });

  it("moves only the worker when only its port is busy", async () => {
    install({ jobs: {} });
    const { children, logs } = await run({ busy: [3100] });
    expect(children).toEqual([
      { name: "app", command: "npx", args: ["next", "dev", "--port", "3000"] },
      {
        name: "worker",
        command: "npm",
        args: ["run", "worker:dev"],
        env: { JOBS_WORKER_PORT: "3101" },
      },
    ]);
    expect(logs).toContain(
      "Port 3100 is busy: the worker uses 3101 this time.",
    );
    expect(logs).toContain("App: http://localhost:3000");
  });

  it("gives the new address of the app to the worker and to the jobs link", async () => {
    install({ jobs: {} });
    const { app, worker, logs } = await run({ busy: [3000] });
    expect(app?.env).toEqual({ APP_URL: "http://localhost:3001" });
    expect(worker?.env).toEqual({ APP_URL: "http://localhost:3001" });
    expect(logs).toContain("Jobs admin: http://localhost:3001/admin/jobs");
  });

  it("does not give the worker the port that the app has just taken", async () => {
    install({ jobs: {} });
    writeEnv(
      "APP_URL=http://localhost:3099\nCOMPOSE_PROJECT_NAME=acme-x1y2z3\n",
    );
    const { app, worker } = await run({ busy: [3099] });
    expect(app?.args).toEqual(["next", "dev", "--port", "3100"]);
    expect(worker?.env).toEqual({
      APP_URL: "http://localhost:3100",
      JOBS_WORKER_PORT: "3101",
    });
  });

  it("moves the worker away from the PORT of the shell", async () => {
    install({ jobs: {} });
    const { app, worker } = await run({ shell: { PORT: "3100" } });
    expect(app?.args).toEqual(["next", "dev", "--port", "3100"]);
    expect(worker?.env).toEqual({
      APP_URL: "http://localhost:3100",
      JOBS_WORKER_PORT: "3101",
    });
  });

  it("leaves a wrong JOBS_WORKER_PORT to the worker", async () => {
    install({ jobs: {} });
    writeEnv(`${LOCAL_ENV}JOBS_WORKER_PORT=abc\n`);
    const { code, worker, errors } = await run();
    expect(code).toBe(130);
    expect(worker).toEqual({
      name: "worker",
      command: "npm",
      args: ["run", "worker:dev"],
    });
    expect(errors).toEqual([]);
  });

  it("does not check or mention the worker port without jobs", async () => {
    const { isFree, logs, children } = await run({ busy: [3100] });
    expect(children.map(({ name }) => name)).toEqual(["app"]);
    expect(isFree).not.toHaveBeenCalledWith(3100);
    expect(logs).toEqual(["App: http://localhost:3000", MAILPIT]);
  });

  it("does not move the app to the port of a container", async () => {
    writeEnv(`${LOCAL_ENV}DB_PORT=3001\n`);
    const { app } = await run({ busy: [3000] });
    expect(app?.args).toEqual(["next", "dev", "--port", "3002"]);
  });

  describe("with a service in dev.processes", () => {
    const config: GatoConfig = {
      dev: {
        processes: [
          {
            name: "reports",
            command: "go",
            portEnv: "PORT",
            urlEnv: "REPORTS_SERVICE_URL",
          },
        ],
      },
    };

    it("gives the app its new address next to the address of the service", async () => {
      install({ jobs: {} });
      const { app, worker } = await run({ busy: [3000, 3100], config });
      expect(app?.env).toEqual({
        APP_URL: "http://localhost:3001",
        REPORTS_SERVICE_URL: "http://localhost:4100",
      });
      expect(worker?.env).toEqual({
        APP_URL: "http://localhost:3001",
        JOBS_WORKER_PORT: "3101",
        REPORTS_SERVICE_URL: "http://localhost:4100",
      });
    });

    it("does not give the service the port of the worker or the port that the app moved to", async () => {
      install({ jobs: {} });
      writeEnv(
        "APP_URL=http://localhost:4099\nCOMPOSE_PROJECT_NAME=acme-x1y2z3\nJOBS_WORKER_PORT=4101\n",
      );
      const { app, children } = await run({ busy: [4099], config });
      expect(app?.args).toEqual(["next", "dev", "--port", "4100"]);
      expect(children.find(({ name }) => name === "reports")?.env).toEqual({
        PORT: "4102",
      });
    });
  });

  it("names the ports and the addresses to change when Compose fails", async () => {
    const { code, errors, start } = await run({ composeExit: 1 });
    expect(code).toBe(1);
    expect(errors).toEqual([
      "docker compose up failed (see its output above). If a port is busy, change DB_PORT, MAILPIT_UI_PORT, MAILPIT_SMTP_PORT or REDIS_PORT in .env, and the same port in DATABASE_URL, SMTP_URL or REDIS_URL.",
    ]);
    expect(start).not.toHaveBeenCalled();
  });
});
