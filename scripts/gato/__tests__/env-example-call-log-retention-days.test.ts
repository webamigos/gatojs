// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import dotenv from "dotenv";
import { describe, expect, it } from "vitest";
import { parseEnv } from "@gatojs/env";

const validCore = {
  DATABASE_URL: "postgresql://localhost:5432/wa",
  BETTER_AUTH_SECRET: "s".repeat(32),
  APP_URL: "http://localhost:3000",
  EMAIL_FROM: "Gato Project <noreply@example.com>",
};

function coreSection(file: string): string {
  return readFileSync(join(process.cwd(), file), "utf8").split(
    "# gato:modules:start",
  )[0];
}

describe.each([".env.example", ".env.selfhost.example"])(
  "%s: CALL_LOG_RETENTION_DAYS",
  (file) => {
    it("names it once outside the modules region, under a comment with the default and the limit", () => {
      const lines = coreSection(file).split("\n");
      const places = lines.flatMap((line, index) =>
        /^(# )?CALL_LOG_RETENTION_DAYS=/.test(line) ? [index] : [],
      );
      expect(places).toHaveLength(1);

      const comment = lines[places[0] - 1];
      expect(comment).toMatch(/^# /);
      expect(comment).toContain("30");
      expect(comment).toContain("365");
    });

    it("means 30 days when copied", () => {
      const declared = dotenv.parse(coreSection(file)).CALL_LOG_RETENTION_DAYS;

      expect(
        parseEnv({ ...validCore, CALL_LOG_RETENTION_DAYS: declared }, [])
          .CALL_LOG_RETENTION_DAYS,
      ).toBe(30);
    });
  },
);
