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

const prismaAllowList: Record<string, string> = {
  "src/features/devtools/services/guard-state.ts":
    "reads the User role behind getOrgContext and the service-mode guard",
};

describe("devtools stays off Prisma", () => {
  it("allows Prisma in exactly one file", () => {
    expect(Object.keys(prismaAllowList)).toEqual([
      "src/features/devtools/services/guard-state.ts",
    ]);
  });

  it("has production files to check", () => {
    expect(productionFiles(devtoolsRoot).length).toBeGreaterThan(5);
  });

  it("imports neither the Prisma client nor the generated types", () => {
    const offenders = productionFiles(devtoolsRoot)
      .map((file) => path.relative(repoRoot, file).split(path.sep).join("/"))
      .filter((relative) => !(relative in prismaAllowList))
      .filter((relative) =>
        forbidden.test(fs.readFileSync(path.join(repoRoot, relative), "utf8")),
      );

    expect(offenders).toEqual([]);
  });
});
