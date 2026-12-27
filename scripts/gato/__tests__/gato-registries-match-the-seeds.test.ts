import { describe, expect, it } from "vitest";
import { legalConfig } from "@/features/legal/legal.config";
import gatoConfig from "@/gato.config";
import { GATO_CONFIG, GATO_LEGAL_CONFIG } from "@/test/gato-registries";

describe("the settings a shipped test gets in a project", () => {
  it("are the settings of the GatoJS repository", () => {
    expect(GATO_CONFIG).toEqual(gatoConfig);
    expect(GATO_LEGAL_CONFIG).toEqual(legalConfig);
  });
});
