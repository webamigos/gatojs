// @vitest-environment node
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import {
  installGatoRegistries,
  isGatoTest,
  REGISTRY_CONFIG,
} from "../gato-registries";

const CONTENT = "original\n";
const HASH = "25718360e05d3c2d0963d1381e9dd4dae5fca789244ee4b9f861adcc0cc96218";
const CONTENT_IN_THE_SANDBOX = "// @ts-nocheck\noriginal\n";
const GATO_TEST = "src/features/auth/__tests__/sign-up.test.ts";

let directory: string;

function write(file: string, content: string): string {
  const target = path.join(directory, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
  return target;
}

function writeState(state: unknown): void {
  write(".gato/state.json", JSON.stringify(state));
}

function configSeenByRegistries(config: GatoConfig): GatoConfig | undefined {
  return (
    globalThis as {
      [REGISTRY_CONFIG]?: (config: GatoConfig) => GatoConfig;
    }
  )[REGISTRY_CONFIG]?.(config);
}

beforeEach(() => {
  vi.stubEnv("STRYKER_MUTATOR_WORKER", undefined);
  directory = mkdtempSync(path.join(tmpdir(), "gato-registries-"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(directory, { recursive: true, force: true });
  for (const file of [
    "@/gato.config",
    "@/gato.components",
    "@/gato.messages",
    "@/features/legal/legal.config",
  ]) {
    vi.doUnmock(file);
  }
  installGatoRegistries();
  vi.resetModules();
});

describe("isGatoTest", () => {
  it.each([
    ["an unchanged test of GatoJS", GATO_TEST, CONTENT, {}, true],
    ["a test of GatoJS that the project changed", GATO_TEST, "new", {}, false],
    [
      "a test that the project ejected",
      GATO_TEST,
      CONTENT,
      { [GATO_TEST]: { reason: "ours" } },
      false,
    ],
    [
      "a test of the project",
      "src/features/partners/__tests__/partners.test.ts",
      CONTENT,
      {},
      false,
    ],
  ])("%s", (_name, file, content, ejected, expected) => {
    writeState({
      modules: { core: { files: { [GATO_TEST]: HASH } } },
      ejected,
    });

    expect(isGatoTest(write(file, content), directory)).toBe(expected);
  });

  it.each([
    ["src/__tests__/architecture/email-catalog.test.ts", false],
    ["src/shared/lib/events/__tests__/registry-events.project.test.ts", false],
    ["src/__tests__/env-example.test.ts", false],
    ["src/__tests__/instrumentation.test.ts", true],
    ["packages/env/src/__tests__/env-example.test.ts", true],
    ["src/__tests__/env-example.test.tsx", true],
    ["src/shared/lib/__tests__/a.project.test.ts.snapshot.test.ts", true],
  ])("%s of GatoJS gets the GatoJS registries: %s", (file, expected) => {
    writeState({ modules: { core: { files: { [file]: HASH } } } });

    expect(isGatoTest(write(file, CONTENT), directory)).toBe(expected);
  });
});

describe("isGatoTest with several modules in the state", () => {
  it.each([
    ["records other files", { files: { "src/other.test.ts": "0" } }],
    ["has no files", {}],
  ])("finds the test in a later module when the first %s", (_name, first) => {
    writeState({
      modules: { first, core: { files: { [GATO_TEST]: HASH } } },
    });

    expect(isGatoTest(write(GATO_TEST, CONTENT), directory)).toBe(true);
  });
});

describe("isGatoTest in the sandbox of Stryker, which changes the content of every file", () => {
  it.each(["0", "3"])(
    "counts a recorded test as a test of GatoJS in worker %s",
    (worker) => {
      vi.stubEnv("STRYKER_MUTATOR_WORKER", worker);
      writeState({ modules: { core: { files: { [GATO_TEST]: HASH } } } });

      expect(
        isGatoTest(write(GATO_TEST, CONTENT_IN_THE_SANDBOX), directory),
      ).toBe(true);
    },
  );

  it.each([
    ["is not set", undefined],
    ["is empty", ""],
  ])("compares the content when STRYKER_MUTATOR_WORKER %s", (_name, worker) => {
    vi.stubEnv("STRYKER_MUTATOR_WORKER", worker);
    writeState({ modules: { core: { files: { [GATO_TEST]: HASH } } } });

    expect(
      isGatoTest(write(GATO_TEST, CONTENT_IN_THE_SANDBOX), directory),
    ).toBe(false);
  });

  it("keeps a test that no module recorded as a test of the project", () => {
    vi.stubEnv("STRYKER_MUTATOR_WORKER", "0");
    writeState({ modules: { core: { files: { [GATO_TEST]: HASH } } } });

    expect(
      isGatoTest(
        write(
          "src/features/partners/__tests__/partners.test.ts",
          CONTENT_IN_THE_SANDBOX,
        ),
        directory,
      ),
    ).toBe(false);
  });

  it("keeps an ejected test as a test of the project", () => {
    vi.stubEnv("STRYKER_MUTATOR_WORKER", "0");
    writeState({
      modules: { core: { files: { [GATO_TEST]: HASH } } },
      ejected: { [GATO_TEST]: { reason: "ours" } },
    });

    expect(
      isGatoTest(write(GATO_TEST, CONTENT_IN_THE_SANDBOX), directory),
    ).toBe(false);
  });

  it.each([
    "src/__tests__/architecture/email-catalog.test.ts",
    "src/shared/lib/events/__tests__/registry-events.project.test.ts",
    "src/shared/lib/events/__tests__/registry-events.project.integration.test.ts",
    "src/__tests__/env-example.test.ts",
  ])("keeps %s, which checks the project, on its registries", (file) => {
    vi.stubEnv("STRYKER_MUTATOR_WORKER", "0");
    writeState({ modules: { core: { files: { [file]: HASH } } } });

    expect(isGatoTest(write(file, CONTENT_IN_THE_SANDBOX), directory)).toBe(
      false,
    );
  });
});

describe("isGatoTest without a readable state", () => {
  it("is false when the state file is missing or is not JSON", () => {
    const file = write(GATO_TEST, CONTENT);

    expect(isGatoTest(file, directory)).toBe(false);
    write(".gato/state.json", "not json");
    expect(isGatoTest(file, directory)).toBe(false);
  });

  it("fails when the state exists but cannot be read", () => {
    const file = write(GATO_TEST, CONTENT);
    mkdirSync(path.join(directory, ".gato/state.json"), { recursive: true });

    expect(() => isGatoTest(file, directory)).toThrow(/EISDIR/);
  });
});

describe("installGatoRegistries", () => {
  function installFor(file: string): void {
    writeState({
      modules: { auth: { files: { [GATO_TEST]: HASH } } },
      projectModules: { partners: {} },
    });
    write("src/features/partners/module.ts", "export {};");
    installGatoRegistries(write(file, CONTENT), directory);
    vi.resetModules();
  }

  it("disables the project's modules for a test of GatoJS and keeps the config the test chose", () => {
    installFor(GATO_TEST);

    expect(
      configSeenByRegistries({
        timezone: "Europe/Berlin",
        modules: { jobs: { enabled: false } },
      }),
    ).toEqual({
      timezone: "Europe/Berlin",
      modules: { jobs: { enabled: false }, partners: { enabled: false } },
    });
  });

  it("disables the project's modules for a recorded test that Stryker changed", () => {
    vi.stubEnv("STRYKER_MUTATOR_WORKER", "0");
    writeState({
      modules: { auth: { files: { [GATO_TEST]: HASH } } },
      projectModules: { partners: {} },
    });
    write("src/features/partners/module.ts", "export {};");
    installGatoRegistries(write(GATO_TEST, CONTENT_IN_THE_SANDBOX), directory);

    expect(configSeenByRegistries({})).toEqual({
      modules: { partners: { enabled: false } },
    });
  });

  it("gives a test of GatoJS the settings GatoJS ships", async () => {
    installFor(GATO_TEST);

    expect((await import("@/gato.config")).default).toEqual({
      security: { requestTenantGuard: "error" },
      modules: { partners: { enabled: false } },
    });
  });

  it("gives a test of GatoJS the components, messages and legal settings GatoJS ships", async () => {
    installFor(GATO_TEST);

    // WHY: a project can lack each of these files, and a plain import of a missing file fails in
    // TypeScript and in Vitest; importMock finds the mock either way.
    for (const [file, exports] of [
      ["@/gato.components", { default: {} }],
      ["@/gato.messages", { default: {} }],
      [
        "@/features/legal/legal.config",
        {
          legalConfig: {
            cookieCategories: [],
            consentVersion: 1,
            termsVersion: 1,
          },
        },
      ],
    ] as const) {
      expect({ ...(await vi.importMock<object>(file)) }).toEqual(exports);
    }
  });

  it("puts the hook under the key that the generated registries read", () => {
    installFor(GATO_TEST);

    expect(
      Reflect.get(globalThis, Symbol.for("gato.test.registry-config")),
    ).toBeTypeOf("function");
  });

  it("clears the hook and installs nothing when no test file is running", () => {
    installFor(GATO_TEST);
    const getState = vi
      .spyOn(expect, "getState")
      .mockReturnValue({ ...expect.getState(), testPath: undefined });
    try {
      installGatoRegistries(undefined, directory);
    } finally {
      getState.mockRestore();
    }

    expect(configSeenByRegistries({})).toBeUndefined();
  });

  it("changes nothing for a test of the project", () => {
    installFor("src/features/partners/__tests__/partners.test.ts");

    expect(configSeenByRegistries({})).toBeUndefined();
  });

  it("clears what an earlier test file installed", () => {
    installFor(GATO_TEST);
    installFor("src/features/partners/__tests__/partners.test.ts");

    expect(configSeenByRegistries({})).toBeUndefined();
  });
});

describe.skipIf(!existsSync(path.resolve("gato/gato.json")))(
  "in the GatoJS repository",
  () => {
    it("no test gets replaced registries", () => {
      expect(configSeenByRegistries({})).toBeUndefined();
    });
  },
);
