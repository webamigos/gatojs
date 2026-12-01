// @vitest-environment node
import type { TargetEnv } from "@gatojs/env";
import { describe, expect, it } from "vitest";
import { assertSeedAllowed } from "../assert-seed-allowed";

describe("assertSeedAllowed", () => {
  it("refuses production with the exact message", () => {
    expect(() => assertSeedAllowed("production")).toThrow(
      new Error("seeding is not allowed in TARGET_ENV=production"),
    );
  });

  it.each(["local", "test", "e2e", "ci", "staging"] as const)(
    "lets %s through",
    (targetEnv) => {
      expect(assertSeedAllowed(targetEnv)).toBeUndefined();
    },
  );

  it.each(["prod", "", "Production", "development"])(
    "refuses a value outside the allowed list (%j) instead of letting it through",
    (targetEnv) => {
      expect(() => assertSeedAllowed(targetEnv as TargetEnv)).toThrow(
        /^seeding is not allowed in TARGET_ENV=/,
      );
    },
  );
});
