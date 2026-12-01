import { describe, expect, it } from "vitest";
import { commandPrefix } from "../cli.js";

describe("commandPrefix follows the project layout", () => {
  it("runs the bundle through npm run gato -- in a gato project", () => {
    expect(commandPrefix("wa", "gato")).toBe("npm run gato --");
  });

  it("runs the bundle through npm run wa -- in a wa project", () => {
    expect(commandPrefix("wa", "wa")).toBe("npm run wa --");
  });

  it("runs the gato binary as gato in a gato project", () => {
    expect(commandPrefix("gato", "gato")).toBe("gato");
  });

  it("runs the gato binary as gato in a wa project", () => {
    expect(commandPrefix("gato", "wa")).toBe("gato");
  });
});
