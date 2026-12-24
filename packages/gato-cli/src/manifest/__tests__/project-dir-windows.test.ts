import { describe, expect, it, vi } from "vitest";
import { fileFromUserDir } from "../project-dir.js";

vi.mock("node:path", async (importOriginal) => {
  const { win32 } = await importOriginal<typeof import("node:path")>();
  return { ...win32, default: win32 };
});

vi.mock("node:fs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:fs")>()),
  existsSync: (path: string) => path === "C:\\app\\src\\a.ts",
}));

describe("fileFromUserDir with Windows paths", () => {
  it.each([
    ["the project root", "C:\\app", "src/a.ts"],
    ["src", "C:\\app\\src", "a.ts"],
  ])("gives src/a.ts to a user in %s", (_name, userDir, file) => {
    expect(fileFromUserDir({ projectDir: "C:\\app", userDir, file })).toBe(
      "src/a.ts",
    );
  });
});
