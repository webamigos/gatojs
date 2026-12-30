// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const SIDEBAR = [
  "src/shared/components/app-sidebar.tsx",
  "src/shared/components/sidebar-nav.tsx",
];
const HOW_TO_FIX = `Import navIcons only in the sidebar (${SIDEBAR.join(", ")}), so public pages do not load the icons. If this project has its own sidebar, add its path to SIDEBAR in this test (first: npx gato eject <this test> --reason "own sidebar").`;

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
    /["'][^"']*\/nav-icons\.generated["']/.test(fs.readFileSync(file, "utf8")),
  )
  .map((file) => path.relative(repoRoot, file).split(path.sep).join("/"));

describe("src/nav-icons.generated.ts", () => {
  it("is generated", () => {
    expect(
      fs.existsSync(path.join(repoRoot, "src/nav-icons.generated.ts")),
      "Run: npx gato generate",
    ).toBe(true);
  });

  it("is imported by no file other than the sidebar", () => {
    expect(
      importers.filter((file) => !SIDEBAR.includes(file)),
      HOW_TO_FIX,
    ).toEqual([]);
  });
});
