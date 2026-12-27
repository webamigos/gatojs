import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const repoRoot = resolve(import.meta.dirname, "../..");
const tsxLoader = pathToFileURL(
  join(repoRoot, "node_modules/tsx/dist/loader.mjs"),
).href;

const FAKE_DOCKER = "#!/usr/bin/env node\n";

// WHY: a child can be stopped in the middle of a write. The rename makes its
// record either complete or absent.
const RECORD = `
const record = (file, value) => {
  const { renameSync, writeFileSync } = process.getBuiltinModule("node:fs");
  const temporary = file + "." + process.pid + ".tmp";
  writeFileSync(temporary, JSON.stringify(value));
  renameSync(temporary, file);
};
`;

const FAKE_RUNNER = `#!/usr/bin/env node
${RECORD}
const [task, detail] = process.argv.slice(2);
const names = { next: "app", run: "worker" };
if (names[task] !== undefined && (task === "next" || detail === "worker:dev")) {
  const { PORT, REPORTS_SERVICE_URL } = process.env;
  record(names[task] + ".json", {
    pid: process.pid,
    args: process.argv.slice(2),
    port: PORT ?? "unset",
    url: REPORTS_SERVICE_URL ?? "unset",
  });
  setInterval(() => {}, 1000);
}
`;

const SERVICE = `
import { spawn } from "node:child_process";
${RECORD}
if (process.argv[2] === "stubborn") process.on("SIGTERM", () => {});
spawn(process.execPath, ["listen.mjs", ...process.argv.slice(2)], { stdio: "inherit" });
const { PORT, REPORTS_PORT, BETTER_AUTH_SECRET, FROM_SHELL } = process.env;
record("../../reports.json", {
  pid: process.pid,
  port: PORT ?? "unset",
  reportsPort: REPORTS_PORT ?? "unset",
  appSecret: BETTER_AUTH_SECRET ?? "unset",
  fromShell: FROM_SHELL ?? "unset",
});
setInterval(() => {}, 1000);
`;

const LISTENER = `
import { createServer } from "node:http";
${RECORD}
if (process.argv[2] === "stubborn") process.on("SIGTERM", () => {});
const port = Number(process.env.REPORTS_PORT ?? process.env.PORT);
createServer((request, response) => response.end("ok")).listen(port, "127.0.0.1", () => {
  console.log("listening");
  record("../../listener.json", { pid: process.pid, port });
});
`;

const RECORDS = ["app", "worker", "reports", "listener"] as const;

type RecordName = (typeof RECORDS)[number];

const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const accepts = (port: number) =>
  new Promise<boolean>((done) => {
    const socket = connect({ port, host: "127.0.0.1" });
    socket.once("connect", () => {
      socket.destroy();
      done(true);
    });
    socket.once("error", () => done(false));
  });

const freePort = async () => {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  server.close();
  await once(server, "close");
  return typeof address === "object" && address !== null ? address.port : 0;
};

describe("scripts/dev-local.ts", () => {
  let root: string;
  let appPort: number;
  let script: ChildProcess | undefined;

  const write = (name: string, text: string, mode = 0o644) => {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text, { mode });
  };

  const writeConfig = (process_: Record<string, unknown>) =>
    write(
      "src/gato.config.ts",
      `import { defineGatoConfig } from "@/shared/lib/modules/gato-config";

export default defineGatoConfig({ dev: { processes: [${JSON.stringify(process_)}] } });
`,
    );

  const service = (extra: Record<string, unknown> = {}) => ({
    name: "reports",
    command: process.execPath,
    args: ["serve.mjs"],
    cwd: "services/reports",
    portEnv: "PORT",
    urlEnv: "REPORTS_SERVICE_URL",
    ...extra,
  });

  const run = (env: Record<string, string> = {}, args: string[] = []) => {
    const child = spawn(
      process.execPath,
      ["--import", tsxLoader, join(repoRoot, "scripts/dev-local.ts"), ...args],
      {
        cwd: root,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          NODE_ENV: "development",
          PATH: `${join(root, "bin")}:${dirname(process.execPath)}:/usr/bin:/bin`,
          HOME: root,
          TMPDIR: tmpdir(),
          TSX_TSCONFIG_PATH: join(repoRoot, "tsconfig.json"),
          ...env,
        },
      },
    );
    script = child;
    const chunks: string[] = [];
    child.stdout.on("data", (chunk) => chunks.push(String(chunk)));
    child.stderr.on("data", (chunk) => chunks.push(String(chunk)));
    return {
      pid: child.pid ?? 0,
      closed: once(child, "close"),
      output: () => chunks.join(""),
    };
  };

  const recordOf = (name: RecordName) =>
    vi.waitFor(
      () =>
        JSON.parse(readFileSync(join(root, `${name}.json`), "utf8")) as Record<
          string,
          unknown
        > & { pid: number; port: number },
      { timeout: 8_000, interval: 20 },
    );

  const expectGone = (pids: number[]) =>
    vi.waitFor(() => expect(pids.filter(isRunning)).toEqual([]), {
      timeout: 1_000,
      interval: 20,
    });

  beforeEach(async () => {
    appPort = await freePort();
    root = realpathSync(mkdtempSync(join(tmpdir(), "dev-local-script-")));
    write("package.json", "{}\n");
    write(".gato/state.json", '{ "modules": { "jobs": {} } }\n');
    write(
      ".env",
      `COMPOSE_PROJECT_NAME=dev-local-script\nAPP_URL=http://localhost:${appPort}\nBETTER_AUTH_SECRET=app-only\n`,
    );
    write("bin/docker", FAKE_DOCKER, 0o755);
    write("bin/npx", FAKE_RUNNER, 0o755);
    write("bin/npm", FAKE_RUNNER, 0o755);
    write("services/reports/serve.mjs", SERVICE);
    write("services/reports/listen.mjs", LISTENER);
  });

  afterEach(() => {
    RECORDS.map((name) => join(root, `${name}.json`))
      .filter((path) => existsSync(path))
      .map(
        (path) =>
          (JSON.parse(readFileSync(path, "utf8")) as { pid: number }).pid,
      )
      .concat(script?.pid ?? [])
      .filter(isRunning)
      .forEach((pid) => process.kill(pid, "SIGKILL"));
    script = undefined;
    rmSync(root, { recursive: true, force: true });
  });

  it("Ctrl+C leaves no process of the service, the app or the worker, and frees the port", async () => {
    writeConfig(service());
    const { pid, closed, output } = run();
    const listener = await recordOf("listener");
    const reports = await recordOf("reports");
    const app = await recordOf("app");
    const worker = await recordOf("worker");

    expect(await accepts(listener.port)).toBe(true);
    expect(reports.port).toBe(String(listener.port));
    expect(app.url).toBe(`http://localhost:${listener.port}`);
    expect(worker.url).toBe(`http://localhost:${listener.port}`);

    process.kill(-pid, "SIGINT");
    const [code] = await closed;

    expect(code).toBe(130);
    await expectGone([reports.pid, listener.pid, app.pid, worker.pid]);
    expect(await accepts(listener.port)).toBe(false);
    expect(output()).toContain("[reports] listening\n");
  });

  it("a second Ctrl+C does not leave a service that ignores SIGTERM", async () => {
    writeConfig(service({ args: ["serve.mjs", "stubborn"] }));
    const { pid, closed } = run();
    const pids = [
      (await recordOf("listener")).pid,
      (await recordOf("reports")).pid,
      (await recordOf("app")).pid,
      (await recordOf("worker")).pid,
    ];

    process.kill(-pid, "SIGINT");
    await vi.waitFor(() => expect(isRunning(pids[2] ?? 0)).toBe(false), {
      timeout: 2_000,
      interval: 20,
    });
    process.kill(-pid, "SIGINT");
    await closed;

    await expectGone(pids);
  });

  it("the service gets the shell's environment without the app's PORT, and nothing from .env", async () => {
    writeConfig(service({ portEnv: "REPORTS_PORT" }));
    const shellPort = String(await freePort());
    const { pid, closed } = run({ PORT: shellPort, FROM_SHELL: "yes" });
    const listener = await recordOf("listener");
    const reports = await recordOf("reports");
    const app = await recordOf("app");

    expect(reports).toEqual({
      pid: reports.pid,
      port: "unset",
      reportsPort: String(listener.port),
      appSecret: "unset",
      fromShell: "yes",
    });
    expect(app.args).toEqual(["next", "dev", "--port", shellPort]);

    process.kill(pid, "SIGTERM");
    const [code] = await closed;
    expect(code).toBe(130);
    await expectGone([reports.pid, listener.pid, app.pid]);
  });

  it("starts a service that lives in a sibling folder of the project", async () => {
    const sibling = `${root}-service`;
    mkdirSync(sibling);
    try {
      writeFileSync(
        join(sibling, "serve.mjs"),
        `${RECORD}
record(${JSON.stringify(join(root, "reports.json"))}, { pid: process.pid, cwd: process.cwd() });
setInterval(() => {}, 1000);
`,
      );
      writeConfig(service({ cwd: `../${basename(sibling)}` }));
      const { pid, closed } = run();
      const reports = await recordOf("reports");
      expect(reports.cwd).toBe(sibling);

      process.kill(-pid, "SIGINT");
      const [code] = await closed;
      expect(code).toBe(130);
      await expectGone([reports.pid]);
    } finally {
      rmSync(sibling, { recursive: true, force: true });
    }
  });

  it("names the command that does not exist and exits with 1", async () => {
    writeConfig(service({ command: "no-such-uv" }));
    const { closed, output } = run();
    const [code] = await closed;
    expect(output()).toContain(
      'Cannot start "reports": no-such-uv not found\n',
    );
    expect(code).toBe(1);
  });

  it("prints a mistake in the config and exits with 1", async () => {
    writeConfig(service({ name: "worker" }));
    const { closed, output } = run();
    const [code] = await closed;
    expect(output()).toBe(
      'Invalid src/gato.config.ts:\n- dev.processes[0].name: "worker" is taken by dev:local\n',
    );
    expect(code).toBe(1);
    expect(existsSync(join(root, "app.json"))).toBe(false);
  });

  it("starts only the app and the worker when the project has no src/gato.config.ts", async () => {
    const { pid, closed } = run();
    const app = await recordOf("app");
    const worker = await recordOf("worker");
    expect(app.url).toBe("unset");
    expect(worker.url).toBe("unset");
    process.kill(-pid, "SIGINT");
    const [code] = await closed;
    expect(code).toBe(130);
    await expectGone([app.pid, worker.pid]);
  });

  describe("the schema of a project without migrations", () => {
    const DIFF = [
      "prisma",
      "migrate",
      "diff",
      "--from-empty",
      "--to-config-datasource",
      "--exit-code",
    ];
    const SHELL_DATABASE = "postgresql://shell@localhost:1/shell";

    const writeNpx = (onDiff: string) =>
      write(
        "bin/npx",
        `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const isDiff = args[2] === "diff";
const call = {
  args,
  database: process.env.DATABASE_URL ?? "unset",
  answers: isDiff || args[0] !== "prisma" ? "" : fs.readFileSync(0, "utf8"),
};
fs.appendFileSync("calls.jsonl", JSON.stringify(call) + "\\n");
if (isDiff) {
  fs.writeSync(1, "[+] Added tables\\n  - secret_ledger\\n");
  ${onDiff}
}
`,
        0o755,
      );

    const calls = () =>
      readFileSync(join(root, "calls.jsonl"), "utf8")
        .trim()
        .split("\n")
        .map(
          (line) =>
            JSON.parse(line) as {
              args: string[];
              database: string;
              answers: string;
            },
        );

    beforeEach(() => {
      write(".gato/state.json", '{ "modules": {} }\n');
    });

    it("creates the first migration when migrate diff exits 0, on the database it checked", async () => {
      writeNpx("process.exitCode = 0;");
      const { closed, output } = run({ DATABASE_URL: SHELL_DATABASE });
      await closed;

      expect(calls()).toEqual([
        { args: DIFF, database: SHELL_DATABASE, answers: "" },
        {
          args: ["prisma", "migrate", "dev", "--name", "init"],
          database: SHELL_DATABASE,
          answers: "",
        },
        expect.objectContaining({
          args: ["next", "dev", "--port", String(appPort)],
        }),
      ]);
      expect(output()).toContain(
        "Created the first migration in prisma/migrations. Commit this folder: other people and the deployment need it.\n",
      );
      expect(output()).not.toContain("Added tables");
      expect(output()).not.toContain("secret_ledger");
    });

    it("only pushes when migrate diff exits 2, and hides its list of tables", async () => {
      writeNpx("process.exitCode = 2;");
      const { closed, output } = run({ DATABASE_URL: SHELL_DATABASE });
      await closed;

      expect(calls()).toEqual([
        { args: DIFF, database: SHELL_DATABASE, answers: "" },
        {
          args: ["prisma", "db", "push"],
          database: SHELL_DATABASE,
          answers: "",
        },
        expect.objectContaining({
          args: ["next", "dev", "--port", String(appPort)],
        }),
      ]);
      expect(output()).toContain(
        "  npx prisma migrate resolve --applied 0_init\nThen commit prisma/migrations.\n",
      );
      expect(output()).not.toContain("Added tables");
      expect(output()).not.toContain("secret_ledger");
    });

    it("applies the schema without the update advertisement of Prisma", async () => {
      write(
        "bin/npx",
        `#!/usr/bin/env node
const fs = require("node:fs");
const [tool, , detail] = process.argv.slice(2);
if (tool === "prisma" && detail !== "diff") {
  fs.writeFileSync("schema-env.json", JSON.stringify(process.env));
}
`,
        0o755,
      );
      const { closed } = run({ DATABASE_URL: SHELL_DATABASE });
      await closed;

      expect(
        JSON.parse(readFileSync(join(root, "schema-env.json"), "utf8")),
      ).toMatchObject({
        PRISMA_HIDE_UPDATE_MESSAGE: "1",
        DATABASE_URL: SHELL_DATABASE,
      });
    });

    it("does not hang on a list of tables larger than a pipe holds", async () => {
      writeNpx(
        'fs.writeSync(1, "  - secret_ledger\\n".repeat(20_000)); process.exitCode = 2;',
      );
      const { closed, output } = run();
      await closed;

      expect(calls()[1]?.args).toEqual(["prisma", "db", "push"]);
      expect(output()).not.toContain("secret_ledger");
    });

    it.each([
      { ending: "exits 1", onDiff: "process.exitCode = 1;" },
      { ending: "exits 3", onDiff: "process.exitCode = 3;" },
      { ending: "exits 127", onDiff: "process.exitCode = 127;" },
      {
        ending: "is killed by a signal",
        onDiff: 'process.kill(process.pid, "SIGKILL");',
      },
    ])(
      "stops before any schema command when migrate diff $ending",
      async ({ onDiff }) => {
        writeNpx(onDiff);
        const { closed, output } = run();
        const [code] = await closed;

        expect(calls().map(({ args }) => args)).toEqual([DIFF]);
        expect(output()).toContain("Cannot read the database");
        expect(output()).not.toContain("secret_ledger");
        expect(code).toBe(1);
      },
    );

    const failing = (text: string, exit = 1) =>
      `fs.writeSync(2, ${JSON.stringify(text)}); process.exitCode = ${exit};`;

    it.each([
      {
        form: "plain",
        onDiff: failing(
          "Loaded Prisma config from prisma.config.ts.\n\nError: P1003\n\nDatabase `shell` does not exist\n\n",
        ),
      },
      {
        form: "coloured",
        onDiff: failing(
          "\u001b[1m\u001b[31mError: \u001b[39m\u001b[22m\u001b[31mP1003\n\n\u001b[39m\u001b[31mDatabase `shell` does not exist\u001b[39m\n\n",
        ),
      },
      {
        form: "split into two writes",
        onDiff: `fs.writeSync(2, "Error: P1"); setTimeout(() => { ${failing("003\n\nDatabase `shell` does not exist\n\n")} }, 150);`,
      },
    ])(
      "creates the first migration when the database does not exist yet ($form P1003), without showing an error",
      async ({ onDiff }) => {
        writeNpx(onDiff);
        const { closed, output } = run({ DATABASE_URL: SHELL_DATABASE });
        await closed;

        expect(calls()).toEqual([
          { args: DIFF, database: SHELL_DATABASE, answers: "" },
          {
            args: ["prisma", "migrate", "dev", "--name", "init"],
            database: SHELL_DATABASE,
            answers: "",
          },
          expect.objectContaining({
            args: ["next", "dev", "--port", String(appPort)],
          }),
        ]);
        expect(output()).toContain(
          "Created the first migration in prisma/migrations. Commit this folder: other people and the deployment need it.\n",
        );
        const plainOutput = stripVTControlCharacters(output());
        expect(plainOutput).not.toContain("Error:");
        expect(plainOutput).not.toContain("P1003");
        expect(plainOutput).not.toContain("does not exist");
        expect(plainOutput).not.toContain("Cannot read the database");
      },
    );

    it.each([
      {
        failure: "P1001 for a host named P1003",
        onDiff: failing(
          "Error: P1001\n\nCan't reach database server at `P1003:5432`\n\n",
        ),
        reason: "Can't reach database server at `P1003:5432`",
      },
      {
        failure: "P1000",
        onDiff: failing(
          "Error: P1000\n\nAuthentication failed against database server\n\n",
        ),
        reason: "Authentication failed against database server",
      },
      {
        failure: "an error without a code that mentions port 1003",
        onDiff: failing("Error: connect ECONNREFUSED 127.0.0.1:1003\n"),
        reason: "Error: connect ECONNREFUSED 127.0.0.1:1003",
      },
      {
        failure: "a longer code that starts with P1003",
        onDiff: failing("Error: P10031\n\nAnother problem\n\n"),
        reason: "Another problem",
      },
      {
        failure: "P1003 with an exit code other than 1",
        onDiff: failing(
          "Error: P1003\n\nDatabase `shell` does not exist\n\n",
          127,
        ),
        reason: "Database `shell` does not exist",
      },
    ])(
      "stops and shows Prisma's reason for $failure",
      async ({ onDiff, reason }) => {
        writeNpx(onDiff);
        const { closed, output } = run();
        const [code] = await closed;

        expect(calls().map(({ args }) => args)).toEqual([DIFF]);
        expect(output()).toContain(reason);
        expect(output()).toContain("Cannot read the database");
        expect(output()).not.toContain("secret_ledger");
        expect(code).toBe(1);
      },
    );

    it("stops with only the short error when npx cannot be started", async () => {
      rmSync(join(root, "bin/npx"));
      write("bin/docker", "#!/bin/sh\nexit 0\n", 0o755);
      const { closed, output } = run({ PATH: join(root, "bin") });
      const [code] = await closed;

      expect(output()).toBe("Cannot read the database\n");
      expect(code).toBe(1);
    });
  });

  describe("--reset --yes", () => {
    const writeDocker = (psOutput: string, psExit = 0) =>
      write(
        "bin/docker",
        `#!/usr/bin/env node
${RECORD}
const args = process.argv.slice(2);
if (args[0] === "ps") {
  record("ps.json", args);
  process.stdout.write(${JSON.stringify(psOutput)});
  process.exitCode = ${psExit};
}
`,
        0o755,
      );

    const dataFile = () => join(root, "volumes/postgres/PG_VERSION");

    beforeEach(() => {
      write("volumes/postgres/PG_VERSION", "16");
    });

    it("keeps the data that a container of another project uses and names the container", async () => {
      writeDocker("other-db-1\n");
      const { closed, output } = run({}, ["--reset", "--yes"]);
      const [code] = await closed;

      expect(existsSync(dataFile())).toBe(true);
      expect(output()).toContain(
        "volumes/postgres is used by a running container (other-db-1)",
      );
      expect(code).toBe(1);
      expect(JSON.parse(readFileSync(join(root, "ps.json"), "utf8"))).toEqual([
        "ps",
        "--filter",
        `volume=${root}/volumes/postgres`,
        "--format",
        "{{.Names}}",
      ]);
    });

    it("names each container when docker prints several lines", async () => {
      writeDocker("other-db-1\nthird-db\n");
      const { closed, output } = run({}, ["--reset", "--yes"]);
      const [code] = await closed;

      expect(existsSync(dataFile())).toBe(true);
      expect(output()).toContain(
        "volumes/postgres is used by a running container (other-db-1, third-db)",
      );
      expect(code).toBe(1);
    });

    it("keeps the data when docker ps fails", async () => {
      writeDocker("", 1);
      const { closed, output } = run({}, ["--reset", "--yes"]);
      const [code] = await closed;

      expect(existsSync(dataFile())).toBe(true);
      expect(output()).toContain("docker ps failed");
      expect(code).toBe(1);
    });

    it("deletes the data when no container uses it", async () => {
      writeDocker("");
      const { closed } = run({}, ["--reset", "--yes"]);
      const [code] = await closed;

      expect(code).toBe(0);
      expect(existsSync(dataFile())).toBe(false);
      expect(existsSync(join(root, "volumes/postgres"))).toBe(true);
    });
  });
});
