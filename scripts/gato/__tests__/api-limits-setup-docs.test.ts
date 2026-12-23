import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function readFile(file: string): string {
  return fs.readFileSync(path.join(repoRoot, file), "utf8");
}

describe("the setup texts of the API limits", () => {
  it("the nginx example replaces the address sent by the caller instead of appending to it", () => {
    const nginx = readFile("docs/self-hosting.md")
      .split("```")
      .find((block) => block.startsWith("nginx\n"));

    expect(nginx).toContain("proxy_set_header X-Forwarded-For $remote_addr;");
    expect(nginx).not.toContain("$proxy_add_x_forwarded_for");
  });

  it(".env.example says above REDIS_URL that the API limits use it too", () => {
    const lines = readFile(".env.example").split("\n");
    const redisUrl = lines.findIndex((line) => line.startsWith("# REDIS_URL="));

    expect(lines.slice(redisUrl - 3, redisUrl).join("\n")).toMatch(/\bAPI\b/);
  });
});
