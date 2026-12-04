// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const readme = readFileSync(path.join(repoRoot, "README.md"), "utf8");

function lineContaining(fragment: string): string {
  return readme.split("\n").find((line) => line.includes(fragment)) ?? "";
}

describe("README module notes", () => {
  it.each([
    "docker compose --profile s3 up -d",
    "`worker:build`",
    "`worker:start`",
    "npm run gato -- doctor --jobs",
    "/admin/jobs",
    "https://docs.gatojs.com/modules/jobs",
  ])("mentions %s", (literal) => {
    expect(readme).toContain(literal);
  });

  it("writes the uploads line conditionally", () => {
    expect(lineContaining("--profile s3")).toContain("jeśli");
  });

  it("writes the jobs line conditionally", () => {
    expect(lineContaining("`worker:start`")).toContain("jeśli");
  });

  it("explains that migrate deploy only applies existing migrations", () => {
    expect(readme).toContain("prisma migrate deploy");
    expect(readme).toContain("No pending migrations");
  });

  it("never uses the npm run form for worker scripts", () => {
    expect(readme).not.toMatch(/npm run worker:/);
  });

  it("never mentions the old gato-project-worker image name", () => {
    expect(readme).not.toContain("gato-project-worker");
  });
});
