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
  directory = mkdtempSync(path.join(tmpdir(), "gato-registries-"));
});

afterEach(() => {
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
    ["src/__tests__/instrumentation.test.ts", true],
  ])("%s of GatoJS gets the GatoJS registries: %s", (file, expected) => {
    writeState({ modules: { core: { files: { [file]: HASH } } } });

    expect(isGatoTest(write(file, CONTENT), directory)).toBe(expected);
  });
});

describe("isGatoTest without a readable state", () => {
  it("is false when the state file is missing or is not JSON", () => {
    const file = write(GATO_TEST, CONTENT);

    expect(isGatoTest(file, directory)).toBe(false);
    write(".gato/state.json", "not json");
    expect(isGatoTest(file, directory)).toBe(false);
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

  it("gives a test of GatoJS the settings GatoJS ships", async () => {
    installFor(GATO_TEST);

    expect((await import("@/gato.config")).default).toEqual({
      security: { requestTenantGuard: "error" },
      modules: { partners: { enabled: false } },
    });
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
