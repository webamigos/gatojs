// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const ALLOWED = "src/features/devtools/client/tabs/module-tabs.tsx";

function sourceFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((item) => {
    const full = path.join(directory, item.name);
    if (item.isDirectory()) {
      return item.name === "__tests__" || item.name === "node_modules"
        ? []
        : sourceFiles(full);
    }
    return /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(item.name) &&
      !/\.test\./.test(item.name)
      ? [full]
      : [];
  });
}

const importers = sourceFiles(path.join(repoRoot, "src"))
  .filter((file) =>
    /["']@\/devtools\.generated["']/.test(fs.readFileSync(file, "utf8")),
  )
  .map((file) => path.relative(repoRoot, file).split(path.sep).join("/"));

describe("src/devtools.generated.ts", () => {
  it("is imported only by the module tabs of the stripped client", () => {
    expect(importers).toEqual([ALLOWED]);
  });
});
