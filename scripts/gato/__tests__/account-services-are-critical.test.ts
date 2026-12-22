import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("mutation gate critical list", () => {
  it("covers the account services", () => {
    const { critical } = JSON.parse(
      readFileSync(join(process.cwd(), "mutation-gate.json"), "utf8"),
    ) as { critical: string[] };

    expect(critical).toContain("src/features/account/services/");
  });
});
