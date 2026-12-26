// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import dotenv from "dotenv";
import { describe, expect, it } from "vitest";
import { parseEnv } from "@gatojs/env";

function readEnvExample(): string {
  return readFileSync(join(process.cwd(), ".env.example"), "utf8");
}

describe(".env.example: MAIL_MAX_MESSAGE_BYTES", () => {
  it("declares the variable blank outside the modules region", () => {
    const coreSection = readEnvExample().split("# gato:modules:start")[0];
    const declared = dotenv.parse(coreSection);
    expect(Object.keys(declared)).toContain("MAIL_MAX_MESSAGE_BYTES");
    expect(declared.MAIL_MAX_MESSAGE_BYTES).toBe("");
  });

  it("parses to the 10485760 byte default when copied as .env", () => {
    const parsed = parseEnv(dotenv.parse(readEnvExample()), []);
    expect(parsed.MAIL_MAX_MESSAGE_BYTES).toBe(10485760);
  });
});
