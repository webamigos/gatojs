import { fc } from "@fast-check/vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import vitestConfig from "../../vitest.config";

// WHY: under jsdom Vite rewrites new URL("…", import.meta.url) to the page origin, so this file compares disk paths.
const vitestConfigDir = resolve(import.meta.dirname, "../..");

let globalConfigBeforeTest = fc.readConfigureGlobal();

const seedAfterLoadingSetup = async (worker: string | undefined) => {
  fc.resetConfigureGlobal();
  vi.stubEnv("STRYKER_MUTATOR_WORKER", worker);
  vi.resetModules();
  await import("../../vitest.setup");
  return fc.readConfigureGlobal().seed;
};

const loadSetupWithoutProjectEnvFiles = async () => {
  vi.doMock("dotenv", () => ({ default: { config: () => ({ parsed: {} }) } }));
  vi.resetModules();
  try {
    await import("../../vitest.setup");
  } finally {
    vi.doUnmock("dotenv");
  }
};

const staticImportSpecifiersOfSetup = () => {
  const source = ts.createSourceFile(
    "vitest.setup.ts",
    readFileSync(join(vitestConfigDir, "vitest.setup.ts"), "utf8"),
    ts.ScriptTarget.Latest,
  );
  return source.statements
    .filter(ts.isImportDeclaration)
    .map(
      (declaration) => (declaration.moduleSpecifier as ts.StringLiteral).text,
    );
};

const topLevelCallIndex = (callee: string) => {
  const source = ts.createSourceFile(
    "vitest.setup.ts",
    readFileSync(join(vitestConfigDir, "vitest.setup.ts"), "utf8"),
    ts.ScriptTarget.Latest,
  );
  return source.statements.findIndex(
    (statement) =>
      ts.isExpressionStatement(statement) &&
      ts.isCallExpression(statement.expression) &&
      statement.expression.expression.getText(source) === callee,
  );
};

beforeEach(() => {
  globalConfigBeforeTest = fc.readConfigureGlobal();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  fc.configureGlobal(globalConfigBeforeTest);
});

describe("vitest.setup.ts", () => {
  it("Vitest ładuje plik ustawień przed każdym plikiem testów", () => {
    const setupFiles = [vitestConfig.test?.setupFiles ?? []].flat();

    expect(setupFiles.map((file) => resolve(vitestConfigDir, file))).toContain(
      join(vitestConfigDir, "vitest.setup.ts"),
    );
  });

  it("w procesie Strykera 0 ustawia seed fast-check 42", async () => {
    expect(await seedAfterLoadingSetup("0")).toBe(42);
  });

  it("procesy Strykera 0 i 3 startujące w innym czasie dostają ten sam seed 42", async () => {
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    const seedInWorker0 = await seedAfterLoadingSetup("0");
    vi.setSystemTime(new Date("2031-07-15T12:34:56.789Z"));
    const seedInWorker3 = await seedAfterLoadingSetup("3");

    expect([seedInWorker0, seedInWorker3]).toEqual([42, 42]);
  });

  it("ponowne załadowanie w procesie Strykera 1 daje ten sam seed 42", async () => {
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    const seedOnFirstLoad = await seedAfterLoadingSetup("1");
    vi.setSystemTime(new Date("2031-07-15T12:34:56.789Z"));
    const seedOnSecondLoad = await seedAfterLoadingSetup("1");

    expect([seedOnFirstLoad, seedOnSecondLoad]).toEqual([42, 42]);
  });

  it("bez STRYKER_MUTATOR_WORKER nie ustawia seeda, więc fast-check losuje go przy każdym przebiegu", async () => {
    expect(await seedAfterLoadingSetup(undefined)).toBeUndefined();
  });

  it("sets LOG_LEVEL=silent when neither LOG_LEVEL nor TEST_LOG_LEVEL is set", async () => {
    vi.stubEnv("LOG_LEVEL", undefined);
    vi.stubEnv("TEST_LOG_LEVEL", undefined);

    await loadSetupWithoutProjectEnvFiles();

    expect(process.env.LOG_LEVEL).toBe("silent");
  });

  it("ignores a LOG_LEVEL=info coming from an env file when TEST_LOG_LEVEL is not set", async () => {
    vi.stubEnv("LOG_LEVEL", "info");
    vi.stubEnv("TEST_LOG_LEVEL", undefined);

    await loadSetupWithoutProjectEnvFiles();

    expect(process.env.LOG_LEVEL).toBe("silent");
  });

  it("uses TEST_LOG_LEVEL=debug as the logger level", async () => {
    vi.stubEnv("LOG_LEVEL", "info");
    vi.stubEnv("TEST_LOG_LEVEL", "debug");
    vi.resetModules();

    await import("../../vitest.setup");

    expect(process.env.LOG_LEVEL).toBe("debug");
  });

  it("uses TEST_LOG_LEVEL=warn when LOG_LEVEL is not set", async () => {
    vi.stubEnv("LOG_LEVEL", undefined);
    vi.stubEnv("TEST_LOG_LEVEL", "warn");
    vi.resetModules();

    await import("../../vitest.setup");

    expect(process.env.LOG_LEVEL).toBe("warn");
  });

  it("hides the project's env files from GatoJS tests after loading them", () => {
    const loadsEnvFiles = topLevelCallIndex("dotenv.config");
    const hidesProjectEnv = topLevelCallIndex("hideProjectEnvFromGatoTest");

    expect(loadsEnvFiles).toBeGreaterThanOrEqual(0);
    expect(hidesProjectEnv).toBeGreaterThan(loadsEnvFiles);
  });

  it("does not statically import fast-check, so ordinary test files do not pay for loading it", () => {
    const specifiers = staticImportSpecifiersOfSetup();

    expect(specifiers).toContain("dotenv");
    expect(specifiers).not.toContain("@fast-check/vitest");
    expect(specifiers).not.toContain("fast-check");
  });

  it("does not load @fast-check/vitest outside a Stryker process", async () => {
    let loads = 0;
    vi.doMock("@fast-check/vitest", () => {
      loads += 1;
      return { fc: { configureGlobal: () => undefined } };
    });
    vi.stubEnv("STRYKER_MUTATOR_WORKER", undefined);
    vi.resetModules();

    try {
      await import("../../vitest.setup");
    } finally {
      vi.doUnmock("@fast-check/vitest");
    }

    expect(loads).toBe(0);
  });
});

type ProjectConfig = {
  test?: {
    name?: string;
    environment?: string;
    include?: string[];
  };
};

const configuredProjects = () =>
  (vitestConfig.test?.projects ?? []) as ProjectConfig[];

const projectNamed = (name: string) =>
  configuredProjects().find((project) => project.test?.name === name)?.test;

describe("vitest.config.ts environment split", () => {
  it("declares the projects app-dom, app and packages", () => {
    expect(configuredProjects().map((project) => project.test?.name)).toEqual([
      "app-dom",
      "app",
      "packages",
    ]);
  });

  it("runs src .test.tsx files in project app-dom on jsdom", () => {
    expect(projectNamed("app-dom")).toMatchObject({
      environment: "jsdom",
      include: ["src/**/*.test.tsx"],
    });
  });

  it("runs .test.ts files of src, scripts and e2e in project app on node", () => {
    expect(projectNamed("app")).toMatchObject({
      environment: "node",
      include: ["src/**/*.test.ts", "scripts/**/*.test.ts", "e2e/**/*.test.ts"],
    });
  });

  it("keeps project packages on node for packages sources", () => {
    expect(projectNamed("packages")).toMatchObject({
      environment: "node",
      include: ["packages/*/src/**/*.test.ts"],
    });
  });

  it("does not let a test file match the include patterns of two projects", () => {
    const appDomInclude = projectNamed("app-dom")?.include ?? [];
    const appInclude = projectNamed("app")?.include ?? [];

    expect(appDomInclude.some((pattern) => appInclude.includes(pattern))).toBe(
      false,
    );
    expect(appInclude.some((pattern) => pattern.endsWith(".tsx"))).toBe(false);
    expect(appDomInclude.some((pattern) => pattern.endsWith(".test.ts"))).toBe(
      false,
    );
  });
});
