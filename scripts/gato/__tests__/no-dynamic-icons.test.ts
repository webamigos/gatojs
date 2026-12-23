// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const SKIPPED = new Set(["__tests__", "node_modules", "dist"]);
const DYNAMIC_IMPORT =
  /\b(?:from|import|require)\s*\(?\s*["']lucide-react\/dynamic(?:IconImports)?(?:\.m?js)?["']/;

function sourceFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((item) => {
    const full = path.join(directory, item.name);
    if (item.isDirectory()) {
      return SKIPPED.has(item.name) ? [] : sourceFiles(full);
    }
    return /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(item.name) &&
      !/\.test\./.test(item.name)
      ? [full]
      : [];
  });
}

const files = ["src", "packages"].flatMap((directory) =>
  sourceFiles(path.join(repoRoot, directory)),
);

const relative = (file: string) =>
  path.relative(repoRoot, file).split(path.sep).join("/");

describe("the dynamic icons of lucide-react", () => {
  it.each([
    'import { DynamicIcon } from "lucide-react/dynamic";',
    "import icons from 'lucide-react/dynamicIconImports';",
    'const icons = await import("lucide-react/dynamic");',
    'export { DynamicIcon } from "lucide-react/dynamic.mjs";',
  ])("are recognised in %s", (line) => {
    expect(DYNAMIC_IMPORT.test(line)).toBe(true);
  });

  it("are looked for in the app and in the packages", () => {
    const paths = files.map(relative);
    expect(paths).toContain("src/shared/components/app-sidebar.tsx");
    expect(paths).toContain("packages/gato-cli/src/generate/index.ts");
  });

  it("are imported by no file of src/ or packages/", () => {
    expect(
      files
        .filter((file) => DYNAMIC_IMPORT.test(fs.readFileSync(file, "utf8")))
        .map(relative),
    ).toEqual([]);
  });
});
