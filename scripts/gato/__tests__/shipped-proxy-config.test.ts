import { describe, expect, it } from "vitest";
import projectProxyHooks from "@/gato.proxy";

describe("src/gato.proxy.ts as GatoJS ships it", () => {
  it("exports an empty hook set, so the proxy behaves as GatoJS ships it", () => {
    expect(projectProxyHooks).toEqual({});
  });
});
