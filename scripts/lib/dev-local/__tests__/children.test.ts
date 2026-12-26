import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startChildren } from "../children";
import type { Child } from "../run";

const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
const LISTENED = [...STOP_SIGNALS, "exit"] as const;

// WHY: a real signal would end the test runner as soon as the code forgets to listen to it.
function listenersAddedSince(before: Map<string, unknown[]>, event: string) {
  return process
    .listeners(event as NodeJS.Signals)
    .filter((listener) => !before.get(event)?.includes(listener));
}

const blockUntil = (isTrue: () => boolean) => {
  const cell = new Int32Array(new SharedArrayBuffer(4));
  for (let poll = 0; poll < 1_000 && !isTrue(); poll += 1) {
    Atomics.wait(cell, 0, 0, 10);
  }
};

// WHY: the other child waits only for the file to exist, so it must never be
// there without the pid.
const REPORT_PID =
  "require('node:fs').writeFileSync(process.argv[1] + '.tmp', String(process.pid)); require('node:fs').renameSync(process.argv[1] + '.tmp', process.argv[1]);";
const STAY = "setInterval(() => {}, 1000);";
const IGNORE_SIGTERM = "process.on('SIGTERM', () => {});";

const exitWhenPresent = (code: number) =>
  `const wait = setInterval(() => { if (process.argv.slice(2).every((file) => require('node:fs').existsSync(file))) { clearInterval(wait); process.exitCode = ${code}; } }, 10);`;

const SAVE_ON_SIGTERM =
  "process.on('SIGTERM', () => setTimeout(() => { console.log('saved'); process.exit(0); }, 300));";

const spawning = (script: string, pidFile: string) =>
  `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(script)}, ${JSON.stringify(pidFile)}], { stdio: 'inherit' }).unref();`;

describe("startChildren", () => {
  let directory: string;
  let lines: string[];
  let errors: string[];
  let listenersBefore: Map<string, unknown[]>;

  const file = (name: string) => join(directory, name);

  const pidOf = (name: string) =>
    Number(readFileSync(file(`${name}.pid`), "utf8"));

  const expectGone = (name: string) =>
    vi.waitFor(() => expect(isRunning(pidOf(name))).toBe(false), {
      timeout: 1_000,
      interval: 20,
    });

  const hasReportedPid = (name: string) =>
    existsSync(file(`${name}.pid`)) && pidOf(name) > 0;

  const untilRunning = (name: string) =>
    vi.waitFor(() => expect(hasReportedPid(name)).toBe(true), {
      timeout: 10_000,
      interval: 20,
    });

  const deliver = (event: (typeof LISTENED)[number]) =>
    listenersAddedSince(listenersBefore, event).forEach((listener) =>
      listener(event as NodeJS.Signals),
    );

  const listenersLeft = () =>
    LISTENED.flatMap((event) => listenersAddedSince(listenersBefore, event));

  const node = (
    name: string,
    script: string,
    args: string[] = [],
    extra: Partial<Child> = {},
  ): Child => ({
    name,
    command: process.execPath,
    args: ["-e", script, file(`${name}.pid`), ...args],
    ...extra,
  });

  const start = (children: Child[], graceMs = 5_000) =>
    startChildren(children, {
      log: (line) => lines.push(line),
      error: (line) => errors.push(line),
      graceMs,
    });

  beforeEach(() => {
    directory = realpathSync(mkdtempSync(join(tmpdir(), "dev-children-")));
    lines = [];
    errors = [];
    listenersBefore = new Map(
      LISTENED.map((event) => [
        event,
        process.listeners(event as NodeJS.Signals),
      ]),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    readdirSync(directory)
      .filter((name) => name.endsWith(".pid"))
      .map((name) => Number(readFileSync(file(name), "utf8")))
      .filter((pid) => pid > 0 && isRunning(pid))
      .forEach((pid) => process.kill(pid, "SIGKILL"));
    rmSync(directory, { recursive: true, force: true });
  });

  it.each([3, 0])(
    "a service that ends with code %i stops the app and gives that exit code",
    async (exitCode) => {
      const code = await start([
        node("app", REPORT_PID + STAY),
        node("reports", exitWhenPresent(exitCode), [file("app.pid")]),
      ]);
      expect(code).toBe(exitCode);
      expect(isRunning(pidOf("app"))).toBe(false);
    },
  );

  it("the app that ends stops the service and gives its exit code", async () => {
    const code = await start([
      node("app", exitWhenPresent(4), [file("reports.pid")]),
      node("reports", REPORT_PID + STAY),
    ]);
    expect(code).toBe(4);
    expect(isRunning(pidOf("reports"))).toBe(false);
  });

  it("keeps the first exit code when a stopped process ends with another one", async () => {
    const code = await start([
      node(
        "app",
        `process.on('SIGTERM', () => process.exit(7));${REPORT_PID}${STAY}`,
      ),
      node("reports", exitWhenPresent(3), [file("app.pid")]),
    ]);
    expect(code).toBe(3);
  });

  it("gives 1 when a service is killed by a signal", async () => {
    const code = await start([
      node("reports", "process.kill(process.pid, 'SIGKILL');"),
    ]);
    expect(code).toBe(1);
  });

  it("a command that does not exist stops the app with a clear message", async () => {
    const code = await start([
      node("app", REPORT_PID + STAY),
      {
        name: "reports",
        command: "uv",
        args: ["run"],
        cwd: directory,
        env: { PATH: directory },
      },
    ]);
    expect(errors).toEqual(['Cannot start "reports": uv not found']);
    expect(code).toBe(1);
    if (existsSync(file("app.pid"))) {
      expect(isRunning(pidOf("app"))).toBe(false);
    }
  });

  it("finishes when the only process cannot start", async () => {
    const code = await start([
      { name: "reports", command: "no-such-command-of-reports", args: [] },
    ]);
    expect(code).toBe(1);
    expect(errors).toEqual([
      'Cannot start "reports": no-such-command-of-reports not found',
    ]);
  });

  it("a file that is not executable is reported with the reason of the system", async () => {
    const command = file("serve");
    writeFileSync(command, "echo\n");
    chmodSync(command, 0o644);
    const code = await start([{ name: "reports", command, args: [] }]);
    expect(code).toBe(1);
    expect(errors).toEqual([`Cannot start "reports": spawn ${command} EACCES`]);
  });

  it("passes args to the process as they are, without a shell", async () => {
    await start([
      {
        name: "reports",
        command: process.execPath,
        args: [
          "-e",
          "console.log(JSON.stringify(process.argv.slice(1)))",
          "$HOME",
          "two words",
          "*",
          `; touch ${file("injected")}`,
          "",
        ],
      },
    ]);
    expect(lines).toEqual([
      `[reports] ["$HOME","two words","*","; touch ${file("injected")}",""]`,
    ]);
    expect(existsSync(file("injected"))).toBe(false);
  });

  it("does not read a command with spaces as a command line", async () => {
    const code = await start([
      { name: "reports", command: "node --version", args: [] },
    ]);
    expect(code).toBe(1);
    expect(errors).toEqual([
      'Cannot start "reports": node --version not found',
    ]);
  });

  it("prefixes every line of both outputs with the name, up to the last words of a process that fails", async () => {
    const code = await start([
      node(
        "reports",
        "process.stdout.write('ready\\nlistening\\n'); process.stderr.write('Traceback\\nboom'); process.exitCode = 3;",
      ),
    ]);
    expect(code).toBe(3);
    expect([...lines].sort()).toEqual([
      "[reports] Traceback",
      "[reports] boom",
      "[reports] listening",
      "[reports] ready",
    ]);
  });

  it("runs a relative command inside its cwd", async () => {
    mkdirSync(file("service/bin"), { recursive: true });
    writeFileSync(file("service/bin/serve"), "#!/bin/sh\npwd -P\n");
    chmodSync(file("service/bin/serve"), 0o755);
    const code = await start([
      {
        name: "reports",
        command: "./bin/serve",
        args: [],
        cwd: file("service"),
      },
    ]);
    expect(code).toBe(0);
    expect(lines).toEqual([`[reports] ${file("service")}`]);
  });

  it("adds env to the environment of the shell, for that process only", async () => {
    const show =
      "console.log(process.env.REPORTS_PORT, process.env.PATH === undefined);";
    await start([
      {
        name: "reports",
        command: process.execPath,
        args: ["-e", show],
        env: { REPORTS_PORT: "4100" },
      },
    ]);
    await start([
      { name: "app", command: process.execPath, args: ["-e", show] },
    ]);
    expect(lines).toEqual(["[reports] 4100 false", "[app] undefined false"]);
  });

  it("a service that ends by itself does not leave its own child behind", async () => {
    const code = await start([
      node(
        "reports",
        spawning(REPORT_PID + STAY, file("grandchild.pid")) +
          exitWhenPresent(3),
        [file("grandchild.pid")],
      ),
    ]);
    expect(code).toBe(3);
    await expectGone("grandchild");
  });

  it("kills a child of the service that ignores SIGTERM, also when the service has obeyed", async () => {
    const code = await start(
      [
        node("app", exitWhenPresent(3), [
          file("reports.pid"),
          file("grandchild.pid"),
        ]),
        node(
          "reports",
          spawning(IGNORE_SIGTERM + REPORT_PID + STAY, file("grandchild.pid")) +
            REPORT_PID +
            STAY,
        ),
      ],
      200,
    );
    expect(code).toBe(3);
    await expectGone("grandchild");
  });

  it("kills a service that ignores SIGTERM after the grace time", async () => {
    const code = await start(
      [
        node("app", exitWhenPresent(3), [file("reports.pid")]),
        node("reports", IGNORE_SIGTERM + REPORT_PID + STAY),
      ],
      200,
    );
    expect(code).toBe(3);
    expect(isRunning(pidOf("reports"))).toBe(false);
  });

  it("lets a service finish its work within the grace time", async () => {
    await start([
      node("app", exitWhenPresent(3), [file("reports.pid")]),
      node(
        "reports",
        `process.on('SIGTERM', () => setTimeout(() => { console.log('saved'); process.exit(0); }, 200));${REPORT_PID}${STAY}`,
      ),
    ]);
    expect(lines).toEqual(["[reports] saved"]);
  });

  it.each(STOP_SIGNALS)(
    "%s stops the app and the service and gives 130",
    async (signal) => {
      const running = start([
        node("app", REPORT_PID + STAY),
        node("reports", REPORT_PID + STAY),
      ]);
      await untilRunning("app");
      await untilRunning("reports");

      deliver(signal);

      expect(await running).toBe(130);
      expect(isRunning(pidOf("app"))).toBe(false);
      expect(isRunning(pidOf("reports"))).toBe(false);
    },
  );

  it("a signal repeated within 200 ms is the same key press, so the service still finishes its work", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const running = start([
      node("reports", SAVE_ON_SIGTERM + REPORT_PID + STAY),
    ]);
    await untilRunning("reports");

    deliver("SIGINT");
    deliver("SIGINT");
    now.mockReturnValue(1_000_200);
    deliver("SIGTERM");

    expect(await running).toBe(130);
    expect(lines).toEqual(["[reports] saved"]);
  });

  it("a signal repeated after 200 ms kills a service that ignores the first one, without the grace time", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const running = start([
      node("reports", IGNORE_SIGTERM + REPORT_PID + STAY),
    ]);
    await untilRunning("reports");

    deliver("SIGINT");
    now.mockReturnValue(1_000_201);
    deliver("SIGINT");

    expect(await running).toBe(130);
    expect(isRunning(pidOf("reports"))).toBe(false);
  });

  it("kills a service that ignores SIGTERM when this process exits unexpectedly", async () => {
    const running = start([
      node("reports", IGNORE_SIGTERM + REPORT_PID + STAY),
    ]);
    await untilRunning("reports");

    deliver("exit");

    await expectGone("reports");
    expect(await running).toBe(1);
  });

  it("does not leave the app behind when the next process has an argument that cannot be passed", async () => {
    const running = start([
      node("app", IGNORE_SIGTERM + REPORT_PID + STAY),
      {
        name: "reports",
        command: process.execPath,
        get args() {
          blockUntil(() => hasReportedPid("app"));
          return ["null\0byte"];
        },
      },
    ]);

    await expect(running).rejects.toHaveProperty(
      "code",
      "ERR_INVALID_ARG_VALUE",
    );
    await expectGone("app");
    expect(listenersLeft()).toEqual([]);
  });

  it("leaves no listener on this process", async () => {
    await start([node("reports", "")]);

    expect(listenersLeft()).toEqual([]);
  });
});
