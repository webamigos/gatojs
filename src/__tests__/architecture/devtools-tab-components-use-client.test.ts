// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const EXTENSIONS = [".tsx", ".ts", ".jsx", ".js"];

function devtoolsFiles(root: string): string[] {
  const features = path.join(root, "src/features");
  if (!fs.existsSync(features)) {
    return [];
  }
  return fs
    .readdirSync(features, { withFileTypes: true })
    .filter((item) => item.isDirectory())
    .flatMap((item) =>
      ["devtools.ts", "devtools.tsx"]
        .map((name) => path.join(features, item.name, name))
        .filter((file) => fs.existsSync(file)),
    );
}

function relativeSpecifiers(source: string): string[] {
  const patterns = [
    /\bfrom\s+["'](\.[^"']*)["']/g,
    /\bimport\s*\(\s*["'](\.[^"']*)["']/g,
  ];
  return patterns.flatMap((pattern) =>
    [...source.matchAll(pattern)].map((match) => match[1] as string),
  );
}

function resolveFile(from: string, specifier: string): string | null {
  const base = path.resolve(path.dirname(from), specifier);
  const candidates = [
    base,
    ...EXTENSIONS.map((extension) => `${base}${extension}`),
  ];
  return (
    candidates.find(
      (candidate) =>
        fs.existsSync(candidate) && fs.statSync(candidate).isFile(),
    ) ?? null
  );
}

function startsWithUseClient(file: string): boolean {
  const firstStatement = fs
    .readFileSync(file, "utf8")
    .replace(/^\s+/, "")
    .split("\n")[0] as string;
  return /^["']use client["'];?\s*$/.test(firstStatement);
}

function componentsWithoutUseClient(root: string): string[] {
  return devtoolsFiles(root).flatMap((file) =>
    relativeSpecifiers(fs.readFileSync(file, "utf8")).flatMap((specifier) => {
      const target = resolveFile(file, specifier);
      return target === null || startsWithUseClient(target)
        ? []
        : [path.relative(root, target).split(path.sep).join("/")];
    }),
  );
}

function fixtureRoot(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tab-client-"));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), content);
  }
  return root;
}

const DEVTOOLS = `export const devtoolsTabs = [{ component: () => import("./devtools-tab") }];\n`;

describe("devtools tab components", () => {
  it("begin with use client in every real feature", () => {
    expect(componentsWithoutUseClient(repoRoot)).toEqual([]);
  });

  it("detector flags a component file without use client", () => {
    const root = fixtureRoot({
      "src/features/jobs/devtools.ts": DEVTOOLS,
      "src/features/jobs/devtools-tab.tsx": "export default null;\n",
    });

    expect(componentsWithoutUseClient(root)).toEqual([
      "src/features/jobs/devtools-tab.tsx",
    ]);
  });

  it("detector flags a use client that is not the first statement", () => {
    const root = fixtureRoot({
      "src/features/jobs/devtools.ts": DEVTOOLS,
      "src/features/jobs/devtools-tab.tsx":
        'import "x";\n"use client";\nexport default null;\n',
    });

    expect(componentsWithoutUseClient(root)).toEqual([
      "src/features/jobs/devtools-tab.tsx",
    ]);
  });

  it("detector accepts a component file that begins with use client", () => {
    const root = fixtureRoot({
      "src/features/jobs/devtools.ts": DEVTOOLS,
      "src/features/jobs/devtools-tab.tsx":
        '"use client";\n\nexport default null;\n',
    });

    expect(componentsWithoutUseClient(root)).toEqual([]);
  });
});
