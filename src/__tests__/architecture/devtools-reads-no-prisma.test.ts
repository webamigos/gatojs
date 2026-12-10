// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const devtoolsRoot = path.join(repoRoot, "src/features/devtools");

function productionFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "__tests__" ? [] : productionFiles(full);
    }
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)
      ? [full]
      : [];
  });
}

const forbidden = /["'](@\/shared\/lib\/prisma|@\/generated\/prisma)[^"']*["']/;

describe("devtools stays off Prisma", () => {
  it("has production files to check", () => {
    expect(productionFiles(devtoolsRoot).length).toBeGreaterThan(5);
  });

  it("imports neither the Prisma client nor the generated types", () => {
    const offenders = productionFiles(devtoolsRoot)
      .filter((file) => forbidden.test(fs.readFileSync(file, "utf8")))
      .map((file) => path.relative(repoRoot, file));

    expect(offenders).toEqual([]);
  });
});
