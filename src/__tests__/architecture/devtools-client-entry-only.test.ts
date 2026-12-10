// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const clientDir = "src/features/devtools/client";
const EXACT_SPECIFIER = "@/features/devtools/client";
const ALLOWED_IMPORTERS = [
  "src/features/devtools/components/console-slot.tsx",
  "src/app/[locale]/gato-devtools/page.tsx",
];

function sourceFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "__tests__" || entry.name === "node_modules"
        ? []
        : sourceFiles(full);
    }
    return /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(entry.name) &&
      !/\.test\./.test(entry.name)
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

function pointsAtClient(file: string, specifier: string): boolean {
  if (specifier.includes("features/devtools/client")) {
    return true;
  }
  if (!specifier.startsWith(".")) {
    return false;
  }
  const resolved = path
    .relative(repoRoot, path.resolve(path.dirname(file), specifier))
    .split(path.sep)
    .join("/");
  return resolved === clientDir || resolved.startsWith(`${clientDir}/`);
}

const outsideClient = sourceFiles(path.join(repoRoot, "src"))
  .filter((file) => {
    const relative = path.relative(repoRoot, file).split(path.sep).join("/");
    return !relative.startsWith(`${clientDir}/`);
  })
  .map((file) => ({
    relative: path.relative(repoRoot, file).split(path.sep).join("/"),
    specifiers: specifiersIn(fs.readFileSync(file, "utf8")).filter((s) =>
      pointsAtClient(file, s),
    ),
  }))
  .filter(({ specifiers }) => specifiers.length > 0);

describe("the dev console client entry", () => {
  it("is imported only through the exact specifier", () => {
    const wrong = outsideClient.flatMap(({ relative, specifiers }) =>
      specifiers
        .filter((specifier) => specifier !== EXACT_SPECIFIER)
        .map((specifier) => `${relative}: ${specifier}`),
    );

    expect(wrong).toEqual([]);
  });

  it("is imported only by the console slot and the devtools page", () => {
    const importers = outsideClient.map(({ relative }) => relative);

    expect(
      importers.filter((file) => !ALLOWED_IMPORTERS.includes(file)),
    ).toEqual([]);
  });

  it("is imported by the console slot", () => {
    expect(outsideClient.map(({ relative }) => relative)).toContain(
      "src/features/devtools/components/console-slot.tsx",
    );
  });
});
