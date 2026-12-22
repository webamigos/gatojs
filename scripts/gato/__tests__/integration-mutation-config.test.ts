import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

describe("stryker.integration.config.json", () => {
  it("starts one test process, because every process uses the same database", () => {
    const config: unknown = JSON.parse(
      readFileSync(
        path.join(repoRoot, "stryker.integration.config.json"),
        "utf8",
      ),
    );

    expect(config).toMatchObject({ concurrency: 1, checkers: [] });
  });
});
