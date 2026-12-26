import { describe, expect, it } from "vitest";
import { defineProxyHooks, type ProxyHooks } from "../proxy-hooks";

describe("defineProxyHooks", () => {
  it("returns the hooks it was given", () => {
    const hooks: ProxyHooks = {
      before: () => undefined,
      after: () => undefined,
    };

    expect(defineProxyHooks(hooks)).toBe(hooks);
  });

  it("accepts an empty hook set", () => {
    expect(defineProxyHooks({})).toEqual({});
  });
});
