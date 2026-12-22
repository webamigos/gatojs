import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { spawnProcess } from "../process.js";

type SpawnCall = {
  command: string;
  args: readonly string[];
  options: Record<string, unknown>;
};

const spawnCalls = vi.hoisted((): SpawnCall[] => []);

vi.mock("node:child_process", () => ({
  spawn: (
    command: string,
    args: readonly string[],
    options: Record<string, unknown>,
  ) => {
    spawnCalls.push({ command, args, options });
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill: () => true,
    });
    setImmediate(() => child.emit("close", 0, null));
    return child;
  },
}));

const originalPlatform = Object.getOwnPropertyDescriptor(process, "platform");
const originalComSpec = process.env.ComSpec;

function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, "platform", {
    value: platform,
    configurable: true,
  });
}

beforeEach(() => {
  spawnCalls.length = 0;
});

afterEach(() => {
  if (originalPlatform) {
    Object.defineProperty(process, "platform", originalPlatform);
  }
  if (originalComSpec === undefined) {
    delete process.env.ComSpec;
  } else {
    process.env.ComSpec = originalComSpec;
  }
});

describe("spawnProcess on win32", () => {
  it("runs npm through ComSpec with verbatim, cmd-quoted arguments and no shell", async () => {
    setPlatform("win32");
    process.env.ComSpec = "C:\\Windows\\system32\\cmd.exe";

    const result = await spawnProcess("npm", ["install"], {
      cwd: "/tmp/x",
      stdio: "pipe",
    });

    expect(result.code).toBe(0);
    expect(spawnCalls).toHaveLength(1);
    const [call] = spawnCalls;
    expect(call?.command).toBe("C:\\Windows\\system32\\cmd.exe");
    expect(call?.args).toEqual([
      "/d",
      "/s",
      "/v:off",
      "/c",
      '"npm ^^^"install^^^""',
    ]);
    expect(call?.options).toMatchObject({
      windowsVerbatimArguments: true,
      cwd: "/tmp/x",
    });
    expect(call?.options.shell).not.toBe(true);
  });

  it("falls back to cmd.exe when ComSpec is unset", async () => {
    setPlatform("win32");
    delete process.env.ComSpec;

    await spawnProcess("npm", ["install"], { cwd: "/tmp/x", stdio: "pipe" });

    expect(spawnCalls[0]?.command).toBe("cmd.exe");
    expect(spawnCalls[0]?.options.windowsVerbatimArguments).toBe(true);
  });

  it("spawns a non-shim command such as git directly without verbatim arguments", async () => {
    setPlatform("win32");
    process.env.ComSpec = "C:\\Windows\\system32\\cmd.exe";

    await spawnProcess("git", ["status"], { cwd: "/tmp/x", stdio: "pipe" });

    expect(spawnCalls).toHaveLength(1);
    expect(spawnCalls[0]?.command).toBe("git");
    expect(spawnCalls[0]?.args).toEqual(["status"]);
    expect(spawnCalls[0]?.options.windowsVerbatimArguments).toBe(false);
  });

  it("rejects an npm argument with a line break before spawning anything", async () => {
    setPlatform("win32");
    process.env.ComSpec = "C:\\Windows\\system32\\cmd.exe";

    const pending = spawnProcess("npm", ["a\nb"], {
      cwd: "/tmp/x",
      stdio: "pipe",
    });

    await expect(pending).rejects.toThrow(TypeError);
    await expect(pending).rejects.toThrow(/line break/);
    expect(spawnCalls).toHaveLength(0);
  });
});

describe("spawnProcess on linux", () => {
  it("spawns npm directly with its arguments untouched", async () => {
    setPlatform("linux");
    process.env.ComSpec = "C:\\Windows\\system32\\cmd.exe";

    await spawnProcess("npm", ["install"], { cwd: "/tmp/x", stdio: "pipe" });

    expect(spawnCalls).toHaveLength(1);
    expect(spawnCalls[0]?.command).toBe("npm");
    expect(spawnCalls[0]?.args).toEqual(["install"]);
    expect(spawnCalls[0]?.options).toMatchObject({
      windowsVerbatimArguments: false,
      cwd: "/tmp/x",
    });
  });
});
