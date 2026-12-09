// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const readJson = (relative: string): Record<string, unknown> =>
  JSON.parse(readFileSync(path.join(repoRoot, relative), "utf8")) as Record<
    string,
    unknown
  >;

describe("core manifest ownership", () => {
  const hasManifest = existsSync(path.join(repoRoot, "gato/modules/core.json"));

  it.skipIf(!hasManifest)("owns the devtools feature directory", () => {
    const files = readJson("gato/modules/core.json").files as string[];
    expect(files).toContain("src/features/devtools/**");
  });

  it.skipIf(!hasManifest)("owns the devtools route handlers", () => {
    const files = readJson("gato/modules/core.json").files as string[];
    expect(files).toContain("src/app/api/gato/devtools/**");
  });

  it.skipIf(!hasManifest)(
    "does not yet own the console page glob that matches no file",
    () => {
      const files = readJson("gato/modules/core.json").files as string[];
      expect(files).not.toContain("src/app/[locale]/gato-devtools/**");
    },
  );
});

describe("mutation gate critical list", () => {
  it("covers the devtools services and the shared redaction", () => {
    const critical = readJson("mutation-gate.json").critical as string[];
    expect(critical).toContain("src/features/devtools/services/");
    expect(critical).toContain("src/shared/lib/redaction/");
  });

  it("keeps the existing critical prefixes", () => {
    const critical = readJson("mutation-gate.json").critical as string[];
    expect(critical).toEqual(
      expect.arrayContaining([
        "src/shared/lib/auth/",
        "src/shared/lib/tenant-scope/",
        "src/features/users/services/",
        "scripts/gato/ratchet/",
      ]),
    );
  });
});
