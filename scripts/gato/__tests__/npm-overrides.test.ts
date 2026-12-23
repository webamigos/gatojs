import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

interface LockedPackage {
  name?: string;
  version?: string;
}

function read(file: string): string {
  return fs.readFileSync(path.join(repoRoot, file), "utf8");
}

function lockedVersions(name: string): string[] {
  const { packages } = JSON.parse(read("package-lock.json")) as {
    packages: Record<string, LockedPackage>;
  };
  const versions = Object.entries(packages)
    .filter(
      ([location, locked]) =>
        location.endsWith(`node_modules/${name}`) || locked.name === name,
    )
    .map(([, locked]) => String(locked.version));
  return [...new Set(versions)];
}

describe("npm overrides for the Prisma CLI and mail template dependencies", () => {
  it("package.json overrides exactly effect, mysql2 and domutils", () => {
    expect(JSON.parse(read("package.json")).overrides).toEqual({
      "@prisma/config": { effect: "3.22.6" },
      prisma: { mysql2: "3.27.0" },
      domutils: "4.1.2",
    });
  });

  it("the Dockerfile sets the same versions before its separate Prisma install", () => {
    const installs = read("Dockerfile")
      .replace(/\\\n/g, " ")
      .split("\n")
      .filter((line) => /npm install .*\bprisma@/.test(line));

    expect(installs).toHaveLength(1);
    const [beforeInstall] = installs[0].split("npm install");
    expect(beforeInstall).toContain("npm pkg set ");
    expect(beforeInstall.match(/overrides\.[^\s'"]+/g)).toEqual([
      "overrides.@prisma/config.effect=3.22.6",
      "overrides.prisma.mysql2=3.27.0",
    ]);
  });

  it.each([
    ["effect", "3.22.6"],
    ["mysql2", "3.27.0"],
    ["domutils", "4.1.2"],
  ])("package-lock.json has %s only in version %s", (name, version) => {
    expect(lockedVersions(name)).toEqual([version]);
  });
});
