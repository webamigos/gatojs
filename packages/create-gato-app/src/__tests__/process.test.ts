import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnProcess, stopChildren } from "../process.js";
import {
  makePidDir,
  removePidDir,
  startLoopingChild,
  type LoopingChild,
} from "./looping-child.js";

const started: LoopingChild[] = [];
const pidDirs: string[] = [];

async function pidDir(): Promise<string> {
  const dir = await makePidDir();
  pidDirs.push(dir);
  return dir;
}

beforeEach(() => {
  started.length = 0;
});

afterEach(async () => {
  while (started.length > 0) {
    await started.pop()?.cleanup();
  }
  while (pidDirs.length > 0) {
    const dir = pidDirs.pop();
    if (dir) await removePidDir(dir);
  }
});

async function looping(name?: string): Promise<LoopingChild> {
  const child = startLoopingChild(await pidDir(), name);
  started.push(child);
  return child;
}

describe("stopChildren", () => {
  it("sends SIGTERM to a running piped child, which closes with code 143", async () => {
    const child = await looping();
    expect(stopChildren()).toBe(1);
    await expect(child.result).resolves.toMatchObject({ code: 143 });
  });

  it("forgets a child once it closed, so a second call signals nobody", async () => {
    const child = await looping();
    expect(stopChildren()).toBe(1);
    await child.result;
    expect(stopChildren()).toBe(0);
  });

  it("signals every running child and counts them", async () => {
    const dir = await pidDir();
    const first = startLoopingChild(dir, "first");
    const second = startLoopingChild(dir, "second");
    started.push(first, second);
    expect(stopChildren()).toBe(2);
    await expect(first.result).resolves.toMatchObject({ code: 143 });
    await expect(second.result).resolves.toMatchObject({ code: 143 });
    expect(stopChildren()).toBe(0);
  });

  it("does not count a child that already exited on its own", async () => {
    await expect(
      spawnProcess(process.execPath, ["-e", "process.exit(3)"], {
        stdio: "pipe",
      }),
    ).resolves.toMatchObject({ code: 3 });
    expect(stopChildren()).toBe(0);
  });

  it("does not count a child that failed to start", async () => {
    await expect(
      spawnProcess("create-gato-app-no-such-command-xyz", [], {
        stdio: "pipe",
      }),
    ).rejects.toThrow();
    expect(stopChildren()).toBe(0);
  });

  it("signals nobody when no child was ever started", () => {
    expect(stopChildren()).toBe(0);
  });
});
