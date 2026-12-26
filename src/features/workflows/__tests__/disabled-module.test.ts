import { describe, expect, it } from "vitest";
import {
  applyGatoConfig,
  GatoConfigError,
} from "@/shared/lib/modules/gato-config";
import workflowsModule from "../module";
import { requestsModule } from "./requests-module-fixture";

describe("the workflows module turned off in the project config", () => {
  it("stops the app when a module of the project needs it", () => {
    const start = () =>
      applyGatoConfig([workflowsModule, requestsModule], {
        modules: { workflows: { enabled: false } },
      });

    expect(start).toThrow(GatoConfigError);
    expect(start).toThrow(
      "modules.workflows: requests needs this module; enable workflows or disable requests",
    );
  });
});
