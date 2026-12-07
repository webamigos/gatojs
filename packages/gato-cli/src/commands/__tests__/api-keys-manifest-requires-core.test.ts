import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { moduleManifestSchema } from "../../manifest/schema.js";
import { assertCoreSatisfies } from "../../manifest/core-range.js";

const MANIFEST = path.resolve(
  __dirname,
  "../../../../../gato/modules/api-keys.json",
);

const present = existsSync(MANIFEST);

function manifest() {
  return moduleManifestSchema.parse(JSON.parse(readFileSync(MANIFEST, "utf8")));
}

describe.skipIf(!present)("api-keys manifest requiresCore", () => {
  it("declares a lower bound on core as >=major.minor.patch", () => {
    expect(manifest().requiresCore).toMatch(/^>=\d+\.\d+\.\d+$/);
  });

  it("refuses the core 0.60.25 that has no error codes, naming api-keys and the installed version", () => {
    const { name, requiresCore } = manifest();

    expect(() =>
      assertCoreSatisfies([{ name, requiresCore }], "0.60.25"),
    ).toThrow(
      /^module api-keys requires core >=\d+\.\d+\.\d+, installed 0\.60\.25$/,
    );
  });

  it("accepts a core far above the lower bound", () => {
    const { name, requiresCore } = manifest();

    expect(() =>
      assertCoreSatisfies([{ name, requiresCore }], "99.0.0"),
    ).not.toThrow();
  });
});
