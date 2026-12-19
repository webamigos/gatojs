import { afterEach, describe, expect, it, vi } from "vitest";
import { clackUi, plainUi } from "../clack-ui.js";
import { InterruptedError, type Ui } from "../ui.js";

afterEach(() => {
  vi.restoreAllMocks();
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
