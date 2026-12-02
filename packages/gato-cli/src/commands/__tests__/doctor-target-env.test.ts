import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import { writeKitState } from "../../manifest/kit-state.js";
import type { KitState, ModuleManifest } from "../../manifest/schema.js";
import { doctorFiles, targetEnvReportLine } from "../doctor.js";

const INVALID_PROD_LINE =
  'TARGET_ENV: invalid "prod" (one of local, test, e2e, ci, staging, production)';

const ALLOWED = [
  "local",
  "test",
  "e2e",
  "ci",
  "staging",
  "production",
] as const;

describe("targetEnvReportLine", () => {
  it("prints an explicit staging value without a derivation note", () => {
    expect(targetEnvReportLine({ TARGET_ENV: "staging" })).toBe(
      "TARGET_ENV: staging",
    );
  });

  it("derives local when TARGET_ENV and NODE_ENV are both unset", () => {
    expect(targetEnvReportLine({})).toBe(
      "TARGET_ENV: local (derived from NODE_ENV)",
    );
  });

  it("derives local from NODE_ENV=development", () => {
    expect(targetEnvReportLine({ NODE_ENV: "development" })).toBe(
      "TARGET_ENV: local (derived from NODE_ENV)",
    );
  });

  it("derives test from NODE_ENV=test", () => {
    expect(targetEnvReportLine({ NODE_ENV: "test" })).toBe(
      "TARGET_ENV: test (derived from NODE_ENV)",
    );
  });

  it("derives production from NODE_ENV=production", () => {
    expect(targetEnvReportLine({ NODE_ENV: "production" })).toBe(
      "TARGET_ENV: production (derived from NODE_ENV)",
    );
  });

  it("treats an undefined TARGET_ENV entry as unset", () => {
    expect(
      targetEnvReportLine({ TARGET_ENV: undefined, NODE_ENV: "production" }),
    ).toBe("TARGET_ENV: production (derived from NODE_ENV)");
  });

  it("treats an empty TARGET_ENV as unset and derives from NODE_ENV", () => {
    expect(
      targetEnvReportLine({ TARGET_ENV: "", NODE_ENV: "production" }),
    ).toBe("TARGET_ENV: production (derived from NODE_ENV)");
  });

  it("treats a whitespace-only TARGET_ENV as unset and derives from NODE_ENV", () => {
    expect(targetEnvReportLine({ TARGET_ENV: "   ", NODE_ENV: "test" })).toBe(
      "TARGET_ENV: test (derived from NODE_ENV)",
    );
  });

  it("trims and lower-cases an explicit value and prints no derivation note", () => {
    expect(targetEnvReportLine({ TARGET_ENV: " E2E " })).toBe(
      "TARGET_ENV: e2e",
    );
  });

  it("prefers an explicit value over the NODE_ENV derivation", () => {
    expect(
      targetEnvReportLine({ TARGET_ENV: "e2e", NODE_ENV: "production" }),
    ).toBe("TARGET_ENV: e2e");
  });

  it("prints no derivation note when the explicit value equals the derived one", () => {
    expect(
      targetEnvReportLine({ TARGET_ENV: "production", NODE_ENV: "production" }),
    ).toBe("TARGET_ENV: production");
  });

  it("prints an explicit local value without a derivation note", () => {
    expect(targetEnvReportLine({ TARGET_ENV: "local" })).toBe(
      "TARGET_ENV: local",
    );
  });

  it("reports an unknown value with the allowed list instead of throwing", () => {
    expect(targetEnvReportLine({ TARGET_ENV: "prod" })).toBe(INVALID_PROD_LINE);
  });

  it("reports an unknown value even when NODE_ENV would derive a valid one", () => {
    expect(
      targetEnvReportLine({ TARGET_ENV: "prod", NODE_ENV: "production" }),
    ).toBe(INVALID_PROD_LINE);
  });

  it("falls back to local for an unknown NODE_ENV", () => {
    expect(targetEnvReportLine({ NODE_ENV: "staging" })).toBe(
      "TARGET_ENV: local (derived from NODE_ENV)",
    );
  });

  it.each(["constructor", "toString", "__proto__", "hasOwnProperty"])(
    "falls back to local for NODE_ENV=%s instead of an inherited object key",
    (nodeEnv) => {
      expect(targetEnvReportLine({ NODE_ENV: nodeEnv })).toBe(
        "TARGET_ENV: local (derived from NODE_ENV)",
      );
    },
  );

  test.prop([
    fc
      .oneof(
        fc.string(),
        fc.constantFrom(...Object.getOwnPropertyNames(Object.prototype)),
      )
      .filter(
        (value) =>
          !["development", "test", "production"].includes(
            value.trim().toLowerCase(),
          ),
      ),
  ])(
    "falls back to local for any NODE_ENV other than development, test or production",
    (nodeEnv) => {
      expect(targetEnvReportLine({ NODE_ENV: nodeEnv })).toBe(
        "TARGET_ENV: local (derived from NODE_ENV)",
      );
    },
  );

  test.prop([
    fc.constantFrom(...ALLOWED),
    fc.func(fc.boolean()),
    fc.stringMatching(/^[ \t]{0,3}$/),
    fc.stringMatching(/^[ \t]{0,3}$/),
    fc.constantFrom(undefined, "development", "test", "production"),
  ])(
    "prints any allowed value in any case and padding as its lower-case name without a derivation note",
    (value, upper, left, right, nodeEnv) => {
      const variant = [...value]
        .map((char, index) =>
          upper(index) ? char.toUpperCase() : char.toLowerCase(),
        )
        .join("");
      expect(
        targetEnvReportLine({
          TARGET_ENV: `${left}${variant}${right}`,
          NODE_ENV: nodeEnv,
        }),
      ).toBe(`TARGET_ENV: ${value}`);
    },
  );

  test.prop([
    fc
      .stringMatching(/^[a-z0-9_-]{1,12}$/)
      .filter((value) => !(ALLOWED as readonly string[]).includes(value)),
  ])(
    "reports any unknown single-word value as invalid without throwing",
    (value) => {
      expect(targetEnvReportLine({ TARGET_ENV: value })).toBe(
        `TARGET_ENV: invalid "${value}" (one of local, test, e2e, ci, staging, production)`,
      );
    },
  );
});

function sha256(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

function coreManifest(): ModuleManifest {
  return {
    name: "core",
    version: "0.1.0",
    description: "Core",
    requires: [],
    files: ["src/**"],
    dependencies: {},
    devDependencies: {},
    env: [],
    schemaRelations: [],
    compose: null,
    selfhostCompose: null,
    ciSteps: null,
    workspaces: [],
    scripts: {},
    verify: null,
  };
}

function state(): KitState {
  return {
    kitVersion: "0.1.0",
    kitRepo: "https://github.com/webamigos/wa-kit.git",
    kitFormat: 13,
    project: { name: "App", slug: "app" },
    locales: ["pl", "en"],
    modules: {
      core: {
        version: "0.1.0",
        manifest: coreManifest(),
        files: { "src/a.ts": sha256("x") },
      },
    },
    projectModules: {},
    ejected: {},
  };
}

async function projectWith(content: string): Promise<string> {
  const dir = await makeTempDir();
  await writeKitState(dir, state());
  await mkdir(dirname(join(dir, "src/a.ts")), { recursive: true });
  await writeFile(join(dir, "src/a.ts"), content);
  return dir;
}

describe("doctorFiles TARGET_ENV line", () => {
  let log: ReturnType<typeof vi.fn<(line: string) => void>>;

  beforeEach(() => {
    log = vi.fn<(line: string) => void>();
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await removeTempDirs();
  });

  function loggedLines(): string[] {
    return log.mock.calls.map(([line]) => line);
  }

  it("logs the explicit TARGET_ENV from the env it is given", async () => {
    const dir = await projectWith("x");
    await doctorFiles({
      projectDir: dir,
      cli: "gato",
      log,
      env: { TARGET_ENV: "staging" },
    });
    expect(loggedLines()).toContain("TARGET_ENV: staging");
    expect(loggedLines()).toContain("GatoJS files: no changes");
  });

  it("logs the derived value when the env it is given has neither variable", async () => {
    const dir = await projectWith("x");
    await doctorFiles({ projectDir: dir, cli: "gato", log, env: {} });
    expect(loggedLines()).toContain(
      "TARGET_ENV: local (derived from NODE_ENV)",
    );
  });

  it("reads TARGET_ENV from the process environment when no env is given", async () => {
    vi.stubEnv("TARGET_ENV", " Staging ");
    const dir = await projectWith("x");
    await doctorFiles({ projectDir: dir, cli: "gato", log });
    expect(loggedLines()).toContain("TARGET_ENV: staging");
  });

  it("logs the invalid line and still exits 0 for a clean project", async () => {
    const dir = await projectWith("x");
    const result = await doctorFiles({
      projectDir: dir,
      cli: "gato",
      log,
      env: { TARGET_ENV: "prod" },
    });
    expect(result).toEqual({ exitCode: 0 });
    expect(loggedLines()).toContain(INVALID_PROD_LINE);
    expect(loggedLines()).toContain("GatoJS files: no changes");
  });

  it("logs the invalid line and still exits 0 in block mode for a clean project", async () => {
    const dir = await projectWith("x");
    const result = await doctorFiles({
      projectDir: dir,
      mode: "block",
      cli: "gato",
      log,
      env: { TARGET_ENV: "prod" },
    });
    expect(result).toEqual({ exitCode: 0 });
    expect(loggedLines()).toContain(INVALID_PROD_LINE);
  });

  it("keeps exit code 1 in block mode for a modified file when TARGET_ENV is invalid", async () => {
    const dir = await projectWith("y");
    const result = await doctorFiles({
      projectDir: dir,
      mode: "block",
      cli: "gato",
      log,
      env: { TARGET_ENV: "prod" },
    });
    expect(result).toEqual({ exitCode: 1 });
    expect(loggedLines()).toContain(INVALID_PROD_LINE);
    expect(loggedLines()).toContain("  modified  src/a.ts");
  });

  it("keeps exit code 1 in block mode for a modified file when TARGET_ENV is valid", async () => {
    const dir = await projectWith("y");
    const result = await doctorFiles({
      projectDir: dir,
      mode: "block",
      cli: "gato",
      log,
      env: { TARGET_ENV: "staging" },
    });
    expect(result).toEqual({ exitCode: 1 });
    expect(loggedLines()).toContain("TARGET_ENV: staging");
  });

  it("logs the TARGET_ENV line exactly once", async () => {
    const dir = await projectWith("y");
    await doctorFiles({
      projectDir: dir,
      cli: "gato",
      log,
      env: { TARGET_ENV: "staging" },
    });
    expect(
      loggedLines().filter((line) => line.startsWith("TARGET_ENV:")),
    ).toEqual(["TARGET_ENV: staging"]);
  });
});
