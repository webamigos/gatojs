// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

describe("the QR encoder of the account page", () => {
  it.each(["package.json", "gato/modules/core.json"])(
    "is a runtime dependency in %s, so generated projects install it",
    (file) => {
      const manifest = JSON.parse(
        readFileSync(path.join(repoRoot, file), "utf8"),
      ) as { dependencies?: Record<string, string> };

      expect(manifest.dependencies?.uqr).toBe("^0.1.3");
    },
  );
});
