// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import dotenv from "dotenv";
import { describe, expect, it } from "vitest";
import { parseEnv } from "@gatojs/env";

function read(name: string): string {
  return readFileSync(join(process.cwd(), name), "utf8");
}

describe.each([".env.example", ".env.selfhost.example"])(
  "%s: logging variables",
  (file) => {
    it("declares LOG_LEVEL=info", () => {
      expect(dotenv.parse(read(file)).LOG_LEVEL).toBe("info");
    });

    it("keeps LOG_FORMAT as a commented line, so it is unset when copied", () => {
      const lines = read(file).split("\n");
      expect(lines).toContain("# LOG_FORMAT=");
      expect(dotenv.parse(read(file))).not.toHaveProperty("LOG_FORMAT");
    });

    it("documents the allowed values on the line above each variable", () => {
      const lines = read(file).split("\n");
      expect(lines[lines.indexOf("LOG_LEVEL=info") - 1]).toContain(
        "debug, info, warn, error, silent",
      );
      expect(lines[lines.indexOf("# LOG_FORMAT=") - 1]).toContain(
        "pretty, json, none",
      );
    });
  },
);

describe(".env.example parsed with the core schema", () => {
  it("yields LOG_LEVEL info and no LOG_FORMAT", () => {
    const parsed = parseEnv(dotenv.parse(read(".env.example")), []);
    expect(parsed.LOG_LEVEL).toBe("info");
    expect(parsed.LOG_FORMAT).toBeUndefined();
  });
});
