// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readSnapshot } from "../../../src/features/devtools/services/snapshot";

describe("devtools snapshot in the GatoJS repository", () => {
  it("reports the gatoFormat of gato/gato.json", () => {
    const manifest = JSON.parse(
      readFileSync(path.join(process.cwd(), "gato/gato.json"), "utf8"),
    ) as { gatoFormat: number };
    expect(readSnapshot().core.gatoFormat).toBe(manifest.gatoFormat);
  });
});
