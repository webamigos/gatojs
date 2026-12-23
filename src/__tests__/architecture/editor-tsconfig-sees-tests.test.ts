// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import config from "../../../next.config";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const TEST_FILE =
  "src/__tests__/architecture/editor-tsconfig-sees-tests.test.ts";
const DOM_TEST_FILE = "src/features/devtools/client/__tests__/panel.test.tsx";
const TEST_HELPER = "src/test/test-locales.ts";
const APP_FILE = "src/features/organizations/services/signup-membership.ts";
const GENERATED_LOCALES = "src/i18n/locales.generated.ts";

const TEST_PATH = /(^|\/)__tests__\/|\.test\.tsx?$|^src\/test\//;

function parseConfig(fileName: string): ts.ParsedCommandLine {
  const parsed = ts.getParsedCommandLineOfConfigFile(
    path.join(repoRoot, fileName),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
        throw new Error(
          ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
        );
      },
    },
  );
  if (parsed === undefined) {
    throw new Error(`${fileName} could not be read`);
  }
  expect(parsed.errors.map((error) => error.messageText)).toEqual([]);
  return parsed;
}

function projectFiles(parsed: ts.ParsedCommandLine): string[] {
  return parsed.fileNames.map((fileName) =>
    path.relative(repoRoot, fileName).split(path.sep).join("/"),
  );
}

function resolveFrom(
  parsed: ts.ParsedCommandLine,
  specifier: string,
  importer: string,
): string | undefined {
  const resolved = ts.resolveModuleName(
    specifier,
    path.join(repoRoot, importer),
    parsed.options,
    ts.sys,
  ).resolvedModule?.resolvedFileName;
  return resolved === undefined
    ? undefined
    : path.relative(repoRoot, resolved).split(path.sep).join("/");
}

describe("tsconfig.json, the config editors read", () => {
  const editor = () => parseConfig("tsconfig.json");
  const files = () => projectFiles(editor());

  it.each([TEST_FILE, DOM_TEST_FILE, TEST_HELPER, "e2e/helpers.ts", APP_FILE])(
    "lists %s",
    (file) => {
      expect(files()).toContain(file);
    },
  );

  it("resolves @/ imports inside a test file", () => {
    expect(resolveFrom(editor(), "@/i18n/config", TEST_FILE)).toBe(
      "src/i18n/config.ts",
    );
    expect(resolveFrom(editor(), "@/test/ids", DOM_TEST_FILE)).toBe(
      "src/test/ids.ts",
    );
  });

  it("resolves the locales to the generated file, not the test locales", () => {
    expect(resolveFrom(editor(), "@/i18n/locales.generated", APP_FILE)).toBe(
      GENERATED_LOCALES,
    );
  });
});

describe("tsconfig.app.json, the app config for next build and tsc", () => {
  const app = () => parseConfig("tsconfig.app.json");
  const files = () => projectFiles(app());

  it("extends tsconfig.json", () => {
    const raw = ts.parseConfigFileTextToJson(
      "tsconfig.app.json",
      readFileSync(path.join(repoRoot, "tsconfig.app.json"), "utf8"),
    );
    expect(raw.error).toBeUndefined();
    expect(raw.config.extends).toBe("./tsconfig.json");
  });

  it("lists app code", () => {
    const listed = files();
    expect(listed).toContain(APP_FILE);
    expect(listed).toContain("src/i18n/config.ts");
  });

  it("lists no test file and no test helper", () => {
    const listed = files();
    expect(listed).not.toContain(TEST_FILE);
    expect(listed).not.toContain(DOM_TEST_FILE);
    expect(listed).not.toContain(TEST_HELPER);
    expect(listed.filter((file) => TEST_PATH.test(file))).toEqual([]);
  });

  it("resolves the locales to the generated file", () => {
    expect(resolveFrom(app(), "@/i18n/locales.generated", APP_FILE)).toBe(
      GENERATED_LOCALES,
    );
  });
});

describe("tsconfig.test.json, the config that typechecks tests", () => {
  const testConfig = () => parseConfig("tsconfig.test.json");
  const files = () => projectFiles(testConfig());

  it.each([TEST_FILE, DOM_TEST_FILE, TEST_HELPER, APP_FILE])(
    "lists %s",
    (file) => {
      expect(files()).toContain(file);
    },
  );

  it("resolves the locales to the test locales from app code and from tests", () => {
    expect(
      resolveFrom(testConfig(), "@/i18n/locales.generated", APP_FILE),
    ).toBe(TEST_HELPER);
    expect(
      resolveFrom(testConfig(), "@/i18n/locales.generated", TEST_FILE),
    ).toBe(TEST_HELPER);
  });

  it("resolves other @/ imports to src", () => {
    expect(resolveFrom(testConfig(), "@/i18n/config", TEST_FILE)).toBe(
      "src/i18n/config.ts",
    );
  });
});

describe("the typecheck and the build use the app and test configs", () => {
  it.each(["phase-production-build", "phase-development-server"])(
    "next.config points Next at tsconfig.app.json in %s",
    (phase) => {
      expect(config(phase).typescript?.tsconfigPath).toBe("tsconfig.app.json");
    },
  );
});
