// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runStep } from "../lib/run-step";

const node = (script: string, ...args: string[]) => [
  process.execPath,
  "-e",
  script,
  ...args,
];

const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const SLEEP = "setInterval(() => {}, 1000);";
const IGNORE_SIGTERM = "process.on('SIGTERM', () => {});";
const REPORT_PID =
  "require('node:fs').writeFileSync(process.argv[1], String(process.pid));";
const START_GRANDCHILD =
  "require('node:child_process').spawn(process.execPath, ['-e', process.argv[2], process.argv[3]], { stdio: 'ignore' });";

describe("runStep", () => {
  let directory: string;
  let logFile: string;
  let childFile: string;
  let grandchildFile: string;

  const options = (signal = new AbortController().signal) => ({
    cwd: directory,
    env: process.env,
    logFile,
    signal,
  });

  const logged = () => fs.readFileSync(logFile, "utf8");

  const pidIn = (file: string) =>
    vi.waitFor(
      () => {
        const pid = Number(fs.readFileSync(file, "utf8"));
        expect(pid).toBeGreaterThan(0);
        return pid;
      },
      { timeout: 10_000, interval: 25 },
    );

  const expectGone = (pid: number) =>
    vi.waitFor(() => expect(isRunning(pid)).toBe(false), {
      timeout: 5_000,
      interval: 25,
    });

  beforeEach(() => {
    directory = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "run-step-")),
    );
    logFile = path.join(directory, "verify.log");
    childFile = path.join(directory, "child.pid");
    grandchildFile = path.join(directory, "grandchild.pid");
  });

  afterEach(() => {
    for (const file of [childFile, grandchildFile]) {
      if (fs.existsSync(file)) {
        const pid = Number(fs.readFileSync(file, "utf8"));
        if (pid > 0 && isRunning(pid)) {
          process.kill(pid, "SIGKILL");
        }
      }
    }
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it("appends both outputs of a passing command to the log", async () => {
    fs.writeFileSync(logFile, "earlier step\n");
    const result = await runStep(
      node("console.log('to stdout'); console.error('to stderr');"),
      options(),
    );
    expect(result).toEqual({ ok: true });
    expect(logged()).toContain("earlier step\n");
    expect(logged()).toContain("to stdout");
    expect(logged()).toContain("to stderr");
    expect(logged()).not.toContain("exit code");
    expect(logged()).not.toContain("killed by");
  });

  it("runs the command in the given directory with the given environment", async () => {
    await runStep(node("console.log(process.cwd(), process.env.STEP_MARK);"), {
      ...options(),
      env: { ...process.env, STEP_MARK: "from-the-caller" },
    });
    expect(logged()).toContain(`${directory} from-the-caller`);
  });

  it("logs the exit code of a failing command", async () => {
    expect(await runStep(node("process.exit(3);"), options())).toEqual({
      ok: false,
    });
    expect(logged()).toContain("exit code 3");
  });

  it("logs the signal that killed the command", async () => {
    expect(
      await runStep(node("process.kill(process.pid, 'SIGKILL');"), options()),
    ).toEqual({ ok: false });
    expect(logged()).toContain("killed by SIGKILL");
  });

  it("fails and names a program that does not exist", async () => {
    expect(await runStep(["no-such-program-here"], options())).toEqual({
      ok: false,
    });
    expect(logged()).toContain("no-such-program-here");
  });

  it.each([
    ["stop on SIGTERM", "", ""],
    ["ignore SIGTERM in the command", IGNORE_SIGTERM, ""],
    ["ignore SIGTERM in its child", "", IGNORE_SIGTERM],
  ])(
    "stops the command and its child on abort when they %s",
    async (_case, commandSetup, childSetup) => {
      const controller = new AbortController();
      const step = runStep(
        node(
          `${commandSetup}${START_GRANDCHILD}${REPORT_PID}${SLEEP}`,
          childFile,
          `${childSetup}${REPORT_PID}${SLEEP}`,
          grandchildFile,
        ),
        options(controller.signal),
      );
      const child = await pidIn(childFile);
      const grandchild = await pidIn(grandchildFile);
      const start = performance.now();
      controller.abort();
      expect(await step).toEqual({ ok: false });
      expect(performance.now() - start).toBeLessThan(10_000);
      await expectGone(child);
      await expectGone(grandchild);
      expect(logged()).toMatch(/killed by SIG(TERM|KILL)/);
    },
    30_000,
  );

  it("fails within the test timeout when the signal has already fired", async () => {
    expect(await runStep(node(SLEEP), options(AbortSignal.abort()))).toEqual({
      ok: false,
    });
  });
});
