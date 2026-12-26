// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function outsideModuleRegion(file: string): string[] {
  const lines = fs.readFileSync(path.join(repoRoot, file), "utf8").split("\n");
  const kept: string[] = [];
  let inRegion = false;
  for (const line of lines) {
    if (line.includes("gato:modules:start")) {
      inRegion = true;
    } else if (line.includes("gato:modules:end")) {
      inRegion = false;
    } else if (!inRegion) {
      kept.push(line);
    }
  }
  return kept;
}

describe.each([".env.example", ".env.selfhost.example"])(
  "%s documents the optional core REDIS_URL",
  (file) => {
    const lines = outsideModuleRegion(file);
    const index = lines.findIndex((line) => /^#\s*REDIS_URL=/.test(line));

    it("has a commented REDIS_URL line outside the gato:modules region", () => {
      expect(index).toBeGreaterThanOrEqual(0);
    });

    it("keeps it a comment, so an unset REDIS_URL stays the default", () => {
      expect(lines.some((line) => /^REDIS_URL=/.test(line))).toBe(false);
    });

    it("explains in the lines above that it enables the shared auth rate limit", () => {
      const explanation = lines
        .slice(Math.max(0, index - 4), index)
        .join("\n")
        .toLowerCase();

      expect(explanation).toContain("rate limit");
      expect(explanation).toContain("optional");
    });
  },
);
