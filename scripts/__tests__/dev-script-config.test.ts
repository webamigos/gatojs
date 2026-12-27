// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function readRootFile(name: string): string {
  return readFileSync(join(process.cwd(), name), "utf8");
}

describe("package.json: the dev script", () => {
  const scripts = (
    JSON.parse(readRootFile("package.json")) as {
      scripts: Record<string, string>;
    }
  ).scripts;

  it("runs scripts/dev.ts so the port follows APP_URL", () => {
    expect(scripts.dev).toBe("tsx scripts/dev.ts");
  });

  it("keeps the database hint before dev", () => {
    expect(scripts.predev).toBe("tsx scripts/dev-database-hint.ts");
  });
});
