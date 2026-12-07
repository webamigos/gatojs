import { describe, expect, it } from "vitest";
import { stateSchema } from "../schema.js";

const manifest = {
  name: "crm",
  version: "0.1.0",
  description: "crm",
  requiresCore: "not a range",
};

describe("stateSchema: project module requiresCore", () => {
  it("rejects an invalid requiresCore naming the field", () => {
    const result = stateSchema.safeParse({
      kitVersion: "0.1.0",
      kitRepo: "x",
      kitFormat: 13,
      modules: {},
      projectModules: { crm: { manifest } },
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual([
      "projectModules",
      "crm",
      "manifest",
      "requiresCore",
    ]);
  });
});
