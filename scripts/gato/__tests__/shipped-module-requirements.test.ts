import { describe, expect, it } from "vitest";
import { modules } from "@/modules.data.generated";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { gatoConfigProblems } from "@/shared/lib/modules/gato-config";

const registry: readonly ModuleDef[] = modules;

describe("the shipped registry with a needed module disabled", () => {
  it("storage off with uploads on is a config problem", () => {
    expect(
      gatoConfigProblems(registry, {
        modules: { storage: { enabled: false } },
      }),
    ).toEqual([
      "modules.storage: uploads needs this module; enable storage or disable uploads",
    ]);
  });

  it("storage and uploads off together is a valid config", () => {
    expect(
      gatoConfigProblems(registry, {
        modules: { storage: { enabled: false }, uploads: { enabled: false } },
      }),
    ).toEqual([]);
  });

  it("uploads off alone is a valid config", () => {
    expect(
      gatoConfigProblems(registry, {
        modules: { uploads: { enabled: false } },
      }),
    ).toEqual([]);
  });
});
