import { describe, expect, it } from "vitest";
import { commandPrefix } from "../cli.js";

describe("commandPrefix always names gato", () => {
  it("runs the bundle through npm run gato --", () => {
    expect(commandPrefix("wa")).toBe("npm run gato --");
  });

  it("runs the gato binary as gato", () => {
    expect(commandPrefix("gato")).toBe("gato");
  });
});
