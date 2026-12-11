// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const GENERATED_FILE = "src/devtools.generated.ts";

function sourceFiles(directory: string): string[] {
  if (!fs.existsSync(directory)) {
    return [];
  }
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

function specifiersIn(source: string): string[] {
  const patterns = [
    /\bfrom\s+["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']/g,
    /\bimport\s+["']([^"']+)["']/g,
    /\brequire\s*\(\s*["']([^"']+)["']/g,
  ];
  return patterns.flatMap((pattern) =>
    [...source.matchAll(pattern)].map((match) => match[1] as string),
  );
}

function resolveSpecifier(
  root: string,
  file: string,
  specifier: string,
): string | null {
  let absolute: string | null = null;
  if (specifier.startsWith("@/")) {
    absolute = path.join(root, "src", specifier.slice(2));
  } else if (specifier.startsWith(".")) {
    absolute = path.resolve(path.dirname(file), specifier);
  }
  if (absolute === null) {
    return null;
  }
  return path
    .relative(root, absolute)
    .split(path.sep)
    .join("/")
    .replace(/\.(ts|tsx|js|jsx|mjs)$/, "");
}

function tabFileViolations(root: string): string[] {
  return sourceFiles(path.join(root, "src")).flatMap((file) => {
    const relative = path.relative(root, file).split(path.sep).join("/");
    if (relative === GENERATED_FILE) {
      return [];
    }
    return specifiersIn(fs.readFileSync(file, "utf8")).flatMap((specifier) => {
      const target = resolveSpecifier(root, file, specifier);
      const match = target?.match(/^src\/features\/([^/]+)\/devtools[^/]*$/);
      if (match === null || match === undefined) {
        return [];
      }
      const ownFolder = `src/features/${match[1]}/`;
      return relative.startsWith(ownFolder)
        ? []
        : [`${relative} imports ${specifier}`];
    });
  });
}

function fixtureRoot(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tab-files-"));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), content);
  }
  return root;
}

describe("devtools tab files", () => {
  it("are imported only from the generated file or from their own folder", () => {
    expect(tabFileViolations(repoRoot)).toEqual([]);
  });

  it("detector flags an import from another feature", () => {
    const root = fixtureRoot({
      "src/features/jobs/devtools.ts": "export const devtoolsTabs = [];\n",
      "src/features/mail/service.ts":
        'import { devtoolsTabs } from "@/features/jobs/devtools";\n',
    });

    expect(tabFileViolations(root)).toEqual([
      "src/features/mail/service.ts imports @/features/jobs/devtools",
    ]);
  });

  it("detector flags a dynamic import of a tab component from shared code", () => {
    const root = fixtureRoot({
      "src/features/jobs/devtools-tab.tsx": "export default null;\n",
      "src/shared/lib/x.ts":
        'void import("../../features/jobs/devtools-tab");\n',
    });

    expect(tabFileViolations(root)).toEqual([
      "src/shared/lib/x.ts imports ../../features/jobs/devtools-tab",
    ]);
  });

  it("detector allows the generated file and the feature's own folder", () => {
    const root = fixtureRoot({
      "src/devtools.generated.ts":
        'import { devtoolsTabs } from "@/features/jobs/devtools";\n',
      "src/features/jobs/devtools.ts":
        'export const devtoolsTabs = [import("./devtools-tab")];\n',
      "src/features/jobs/components/a.tsx":
        'import "@/features/jobs/devtools-tab";\n',
    });

    expect(tabFileViolations(root)).toEqual([]);
  });
});
