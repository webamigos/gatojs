import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, vi } from "vitest";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import { withProjectModulesDisabled } from "./project-modules";

export const REGISTRY_CONFIG = Symbol.for("gato.test.registry-config");

export const GATO_CONFIG: GatoConfig = {
  security: { requestTenantGuard: "error" },
};
export const GATO_LEGAL_CONFIG = {
  cookieCategories: [],
  consentVersion: 1,
  termsVersion: 1,
};

type RegistryConfig = (config: GatoConfig) => GatoConfig;
type TestGlobals = { [REGISTRY_CONFIG]?: RegistryConfig };
type GatoState = {
  modules?: Record<string, { files?: Record<string, string> }>;
  ejected?: Record<string, unknown>;
};

const CHECKS_THE_PROJECT =
  /^src\/__tests__\/(?:architecture\/|env-example\.test\.ts$)|\.project\.(?:test\.tsx?|integration\.test\.ts)$/;

// WHY: a project whose state file is missing or broken still runs its tests, with its own registries.
function readState(directory: string): GatoState {
  try {
    return JSON.parse(
      readFileSync(path.join(directory, ".gato/state.json"), "utf8"),
    ) as GatoState;
  } catch (error) {
    if (
      error instanceof SyntaxError ||
      (error as NodeJS.ErrnoException).code === "ENOENT"
    ) {
      return {};
    }
    throw error;
  }
}

export function isGatoTest(
  testPath: string,
  directory: string = process.cwd(),
): boolean {
  const file = path.relative(directory, testPath).split(path.sep).join("/");
  if (CHECKS_THE_PROJECT.test(file)) {
    return false;
  }
  const { modules = {}, ejected = {} } = readState(directory);
  const hash = Object.values(modules)
    .map(({ files }) => files?.[file])
    .find((recorded) => recorded !== undefined);
  if (hash === undefined || Object.hasOwn(ejected, file)) {
    return false;
  }
  // WHY: Stryker prepends "// @ts-nocheck" to every file in its sandbox, so no hash matches there.
  if (process.env.STRYKER_MUTATOR_WORKER) {
    return true;
  }
  return (
    createHash("sha256").update(readFileSync(testPath)).digest("hex") === hash
  );
}

export function installGatoRegistries(
  testPath: string | undefined = expect.getState().testPath,
  directory: string = process.cwd(),
): void {
  const globals = globalThis as TestGlobals;
  delete globals[REGISTRY_CONFIG];
  if (testPath === undefined || !isGatoTest(testPath, directory)) {
    return;
  }
  const { modules: disabledModules } = withProjectModulesDisabled(
    { default: {} },
    directory,
  ).default;
  const registryConfig: RegistryConfig = (config) => ({
    ...config,
    modules: { ...config.modules, ...disabledModules },
  });
  globals[REGISTRY_CONFIG] = registryConfig;
  // WHY: Vitest resolves consecutive pending mocks in parallel, so of two for one path either could win;
  // an unmock between them ends the first group, and the mocks of the last install stay.
  vi.doUnmock("@/gato.config");
  vi.doUnmock("@/gato.components");
  vi.doUnmock("@/gato.messages");
  vi.doUnmock("@/features/legal/legal.config");
  vi.doMock("@/gato.config", () => ({ default: registryConfig(GATO_CONFIG) }));
  vi.doMock("@/gato.components", () => ({ default: {} }));
  vi.doMock("@/gato.messages", () => ({ default: {} }));
  vi.doMock("@/features/legal/legal.config", () => ({
    legalConfig: GATO_LEGAL_CONFIG,
  }));
}
