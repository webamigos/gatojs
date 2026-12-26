// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import { runChild } from "../run-child";

const SIGNALS = ["SIGINT", "SIGTERM"] as const;
type ForwardedSignal = (typeof SIGNALS)[number];

const WAIT_FOR_SIGNAL = `
  process.on("SIGINT", () => process.exit(21));
  process.on("SIGTERM", () => process.exit(22));
  setTimeout(() => process.exit(99), 5000);
  require("node:fs").writeFileSync(process.env.READY_FILE, "");
`;
const DIE_FROM_SIGNAL = `
  setTimeout(() => process.exit(99), 5000);
  require("node:fs").writeFileSync(process.env.READY_FILE, "");
`;
const KILL_ITSELF = `
  setTimeout(() => process.exit(99), 5000);
  process.kill(process.pid, process.env.OWN_SIGNAL);
`;
const COMPARE_STREAMS = `
  const { fstatSync } = require("node:fs");
  const streams = [0, 1, 2].map((fd) => {
    const { dev, ino } = fstatSync(fd, { bigint: true });
    return dev + ":" + ino;
  });
  process.exit(streams.join() === process.env.PARENT_STREAMS ? 0 : 1);
`;

let directory: string;
let readyFile: string;
let listenersBefore: Record<ForwardedSignal, NodeJS.SignalsListener[]>;

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "run-child-"));
  readyFile = path.join(directory, "ready");
  listenersBefore = {
    SIGINT: process.listeners("SIGINT"),
    SIGTERM: process.listeners("SIGTERM"),
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const signal of SIGNALS) {
    for (const listener of addedListeners(signal)) {
      process.off(signal, listener);
    }
  }
  fs.rmSync(directory, { recursive: true, force: true });
});

function addedListeners(signal: ForwardedSignal): NodeJS.SignalsListener[] {
  return process
    .listeners(signal)
    .filter((listener) => !listenersBefore[signal].includes(listener));
}

function runNode(
  script: string,
  env: Record<string, string> = {},
): Promise<number> {
  return runChild(process.execPath, ["-e", script], {
    env: { ...process.env, ...env },
  });
}

async function signalReaches(script: string, signal: ForwardedSignal) {
  const exitCode = runNode(script, { READY_FILE: readyFile });
  await vi.waitFor(() => expect(fs.existsSync(readyFile)).toBe(true), 4000);
  for (const listener of addedListeners(signal)) {
    listener(signal);
  }
  return exitCode;
}

describe("runChild: the exit code", () => {
  it("is 0 for a child that succeeds", async () => {
    expect(await runNode("process.exit(0)")).toBe(0);
  });

  it("is the code of a child that fails", async () => {
    expect(await runNode("process.exit(3)")).toBe(3);
  });

  it.each([
    ["SIGINT", 130],
    ["SIGTERM", 143],
    ["SIGKILL", 137],
  ] as const)(
    "names the signal when the child ends by its own %s",
    async (signal, code) => {
      expect(await runNode(KILL_ITSELF, { OWN_SIGNAL: signal })).toBe(code);
    },
  );
});

describe("runChild: a command that does not exist", () => {
  let consoleError: MockInstance<typeof console.error>;

  beforeEach(() => {
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("resolves 1", async () => {
    expect(await runChild("no-such-command", [])).toBe(1);
  });

  it("says once which command did not start and why", async () => {
    await runChild("no-such-command", []);

    expect(consoleError.mock.calls).toEqual([
      ["Cannot start no-such-command: spawn no-such-command ENOENT"],
    ]);
  });

  it.each(SIGNALS)("leaves no %s listener behind", async (signal) => {
    const countBefore = process.listenerCount(signal);

    await runChild("no-such-command", []);

    expect(process.listenerCount(signal)).toBe(countBefore);
  });

  it("is not reported for a child that starts and fails", async () => {
    expect(await runNode("process.exit(3)")).toBe(3);
    expect(consoleError.mock.calls).toEqual([]);
  });
});

describe("runChild: what the child gets", () => {
  it("has the given environment", async () => {
    expect(
      await runNode("process.exit(Number(process.env.WANTED_CODE))", {
        WANTED_CODE: "7",
      }),
    ).toBe(7);
  });

  it("runs in a shell when asked to", async () => {
    expect(await runChild("exit 5", [], { shell: true })).toBe(5);
  });

  it("shares the input and output streams of its parent", async () => {
    const parentStreams = [0, 1, 2].map((fd) => {
      const { dev, ino } = fs.fstatSync(fd, { bigint: true });
      return `${dev}:${ino}`;
    });

    expect(
      await runNode(COMPARE_STREAMS, {
        PARENT_STREAMS: parentStreams.join(","),
      }),
    ).toBe(0);
  });
});

describe("runChild: signals", () => {
  it.each([
    ["SIGINT", 21],
    ["SIGTERM", 22],
  ] as const)(
    "hands %s on to the child and waits for its exit code",
    async (signal, code) => {
      expect(await signalReaches(WAIT_FOR_SIGNAL, signal)).toBe(code);
    },
  );

  it.each([
    ["SIGINT", 130],
    ["SIGTERM", 143],
  ] as const)(
    "names the signal when a forwarded %s ends the child",
    async (signal, code) => {
      expect(await signalReaches(DIE_FROM_SIGNAL, signal)).toBe(code);
    },
  );

  it("stops listening for signals when the child ends", async () => {
    await runNode("process.exit(0)");

    expect(addedListeners("SIGINT")).toEqual([]);
    expect(addedListeners("SIGTERM")).toEqual([]);
  });
});
