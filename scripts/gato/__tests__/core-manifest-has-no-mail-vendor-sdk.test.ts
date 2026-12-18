// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

describe("the core manifest", () => {
  it("declares no mail vendor SDK, which ships in mail-* modules", () => {
    const core = JSON.parse(
      readFileSync(path.join(repoRoot, "gato/modules/core.json"), "utf8"),
    ) as { dependencies?: Record<string, string> };

    expect(Object.keys(core.dependencies ?? {})).not.toContain("resend");
    expect(Object.keys(core.dependencies ?? {})).not.toContain(
      "@aws-sdk/client-sesv2",
    );
    expect(Object.keys(core.dependencies ?? {})).not.toContain(
      "@aws-sdk/client-ses",
    );
  });
});
