// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { describe, expect, it } from "vitest";
import { moduleByKey } from "@/shared/lib/auth/permissions";

const repoRoot = path.resolve(import.meta.dirname, "../../../..");
const readText = (relative: string) =>
  readFileSync(path.join(repoRoot, relative), "utf8");
const readJson = (relative: string): Record<string, unknown> =>
  JSON.parse(readText(relative)) as Record<string, unknown>;

describe("devtools module registration", () => {
  it("is registered with the console route prefix, public, without navigation", () => {
    expect(moduleByKey("devtools")).toMatchObject({
      key: "devtools",
      public: true,
      nav: [],
      routePrefixes: ["/gato-devtools"],
    });
  });
});

describe("devtools extension points file", () => {
  it("is experimental with the console description", () => {
    expect(readJson("src/features/devtools/extension-points.json")).toEqual({
      stability: "experimental",
      description:
        "Development-only console showing commands, events, queries and requests of the running app",
    });
  });
});

describe(".env.example devtools variables", () => {
  const source = readText(".env.example");
  const coreSection = source.split("# gato:modules:start")[0];

  it("declares GATO_DEVTOOLS blank and GATO_DEVTOOLS_SQL_PARAMS=false in the core part", () => {
    const parsed = dotenv.parse(coreSection);
    expect(parsed.GATO_DEVTOOLS).toBe("");
    expect(parsed.GATO_DEVTOOLS_SQL_PARAMS).toBe("false");
  });

  it("places them after TARGET_ENV", () => {
    const targetEnvAt = coreSection.indexOf("\nTARGET_ENV=");
    expect(targetEnvAt).toBeGreaterThan(-1);
    expect(coreSection.indexOf("\nGATO_DEVTOOLS=")).toBeGreaterThan(
      targetEnvAt,
    );
    expect(coreSection.indexOf("\nGATO_DEVTOOLS_SQL_PARAMS=")).toBeGreaterThan(
      coreSection.indexOf("\nGATO_DEVTOOLS="),
    );
  });
});

describe("core manifest ownership", () => {
  const hasManifest = existsSync(path.join(repoRoot, "gato/modules/core.json"));

  it.skipIf(!hasManifest)("owns the devtools feature directory", () => {
    const files = readJson("gato/modules/core.json").files as string[];
    expect(files).toContain("src/features/devtools/**");
  });

  it.skipIf(!hasManifest)(
    "does not yet own route globs that match no file",
    () => {
      const files = readJson("gato/modules/core.json").files as string[];
      expect(files).not.toContain("src/app/api/gato/devtools/**");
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
