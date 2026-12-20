import { afterEach, describe, expect, it, vi } from "vitest";
import { clackUi, plainUi } from "../clack-ui.js";
import type { SpawnResult } from "../source-download.js";
import { InterruptedError, type Ui } from "../ui.js";
import {
  makePidDir,
  removePidDir,
  startLoopingChild,
  type LoopingChild,
} from "./looping-child.js";

const children: LoopingChild[] = [];
const pidDirs: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  while (children.length > 0) {
    await children.pop()?.cleanup();
  }
  while (pidDirs.length > 0) {
    const dir = pidDirs.pop();
    if (dir) await removePidDir(dir);
  }
});

describe.each([
  ["clackUi", clackUi],
  ["plainUi", plainUi],
] as [string, Ui][])("%s.task", (_name, ui) => {
  it("returns the work's result when nothing interrupts it", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    vi.spyOn(console, "log").mockImplementation(() => {});
    await expect(ui.task("Installing", async () => 42)).resolves.toBe(42);
  });

  it("Ctrl+C during the step ends it with an InterruptedError after the work stops", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    vi.spyOn(console, "log").mockImplementation(() => {});
    const result = ui.task("Installing", async () => {
      process.emit("SIGINT", "SIGINT");
      return { code: 130 };
    });
    await expect(result).rejects.toBeInstanceOf(InterruptedError);
  });

  it("Ctrl+C stops a running child of the step with SIGTERM instead of leaving it running", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    vi.spyOn(console, "log").mockImplementation(() => {});
    const dir = await makePidDir();
    pidDirs.push(dir);
    const finished: SpawnResult[] = [];
    const result = ui.task("Installing", async () => {
      const child = startLoopingChild(dir);
      children.push(child);
      process.emit("SIGINT", "SIGINT");
      finished.push(await child.result);
      return finished;
    });
    await expect(result).rejects.toBeInstanceOf(InterruptedError);
    expect(finished.map((child) => child.code)).toEqual([143]);
  });

  it("leaves no SIGINT listener behind", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    vi.spyOn(console, "log").mockImplementation(() => {});
    const before = process.listenerCount("SIGINT");
    await ui.task("Installing", async () => 1);
    await ui
      .task("Installing", async () => {
        process.emit("SIGINT", "SIGINT");
        return 1;
      })
      .catch(() => null);
    expect(process.listenerCount("SIGINT")).toBe(before);
  });
});

describe("InterruptedError", () => {
  it("has its own name", () => {
    expect(new InterruptedError().name).toBe("InterruptedError");
  });
});
