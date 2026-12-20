// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import dotenv from "dotenv";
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

describe(".env.example: PORT", () => {
  const lines = readRootFile(".env.example").split("\n");

  it("has a commented PORT=3000 line under APP_URL", () => {
    const appUrl = lines.indexOf("APP_URL=http://localhost:3000");
    const port = lines.indexOf("# PORT=3000");
    expect(appUrl).toBeGreaterThan(-1);
    expect(port - appUrl).toBeGreaterThanOrEqual(1);
    expect(port - appUrl).toBeLessThanOrEqual(2);
  });

  it("does not set PORT when copied as .env", () => {
    expect(
      Object.keys(dotenv.parse(readRootFile(".env.example"))),
    ).not.toContain("PORT");
  });
});
