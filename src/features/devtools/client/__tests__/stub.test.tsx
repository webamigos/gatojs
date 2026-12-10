// @vitest-environment node
import { describe, expect, it } from "vitest";
import { DevConsole } from "../stub";

describe("dev console stub", () => {
  it("renders nothing", () => {
    expect(DevConsole({ targetEnv: "local", locale: "pl" })).toBeNull();
  });

  it("carries the stub marker as its display name", () => {
    expect(DevConsole.displayName).toBe("__GATO_DEVTOOLS_STUB__");
  });
});
