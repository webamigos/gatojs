// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function read(relative: string): string {
  return fs.readFileSync(path.join(repoRoot, relative), "utf8");
}

describe("the better-auth configuration keeps secondaryStorage unset (ADR-82)", () => {
  const authConfig = read("src/shared/lib/auth/index.ts");

  it("never mentions secondaryStorage", () => {
    expect(authConfig).not.toContain("secondaryStorage");
  });

  it("shares the rate limit counters through rateLimit.customStorage", () => {
    expect(authConfig).toContain("customStorage");
  });

  it("never sets rateLimit.storage, which customStorage would shadow", () => {
    expect(authConfig).not.toMatch(/\bstorage\s*:/);
  });
});
