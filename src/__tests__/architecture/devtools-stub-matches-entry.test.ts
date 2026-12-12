// @vitest-environment node
import { describe, expect, it } from "vitest";
import * as entry from "@/features/devtools/client";
import * as stub from "@/features/devtools/client/stub";

describe("dev console stub", () => {
  it("exports the same value names as the entry", () => {
    expect(Object.keys(stub).sort()).toEqual(Object.keys(entry).sort());
  });

  it("exports DevConsole from both", () => {
    expect(Object.keys(entry)).toEqual(["DevConsole", "DevConsolePopout"]);
    expect(typeof stub.DevConsole).toBe("function");
  });
});
