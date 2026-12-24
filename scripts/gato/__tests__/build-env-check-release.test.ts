// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function read(file: string): string {
  return fs.readFileSync(path.join(repoRoot, file), "utf8");
}

describe("the build environment check in the released files", () => {
  it("runs before next build", () => {
    const { scripts } = JSON.parse(read("package.json")) as {
      scripts: Record<string, string>;
    };

    expect(scripts.prebuild).toBe("tsx scripts/check-build-env.ts");
    expect(scripts.build).toBe("next build");
  });

  it("is documented in .env.example but stays off", () => {
    const example = read(".env.example");

    expect(example).toMatch(/^# GATO_BUILD_ENV_CHECK=/m);
    expect(Object.keys(dotenv.parse(example))).not.toContain(
      "GATO_BUILD_ENV_CHECK",
    );
  });
});
