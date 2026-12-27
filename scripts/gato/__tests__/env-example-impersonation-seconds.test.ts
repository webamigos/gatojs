// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import dotenv from "dotenv";
import { describe, expect, it } from "vitest";
import { parseEnv } from "@gatojs/env";

function readEnvExample(): string {
  return readFileSync(join(process.cwd(), ".env.example"), "utf8");
}

describe(".env.example: IMPERSONATION_SESSION_SECONDS", () => {
  it("declares the variable blank outside the modules region", () => {
    const coreSection = readEnvExample().split("# gato:modules:start")[0];
    const declared = dotenv.parse(coreSection);
    expect(Object.keys(declared)).toContain("IMPERSONATION_SESSION_SECONDS");
    expect(declared.IMPERSONATION_SESSION_SECONDS).toBe("");
  });

  it("sits next to ADMIN_IMPERSONATION", () => {
    const names = Object.keys(dotenv.parse(readEnvExample()));
    const distance =
      names.indexOf("IMPERSONATION_SESSION_SECONDS") -
      names.indexOf("ADMIN_IMPERSONATION");
    expect(Math.abs(distance)).toBe(1);
  });

  it("parses to the 1800 second default when copied as .env", () => {
    const parsed = parseEnv(dotenv.parse(readEnvExample()), []);
    expect(parsed.IMPERSONATION_SESSION_SECONDS).toBe(1800);
  });
});
