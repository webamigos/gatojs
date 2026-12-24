import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { buildCheckMode } from "@/shared/lib/env-check/build-check-mode";

describe("buildCheckMode", () => {
  it.each([undefined, "", "  ", "false", " FALSE "])("%j is off", (value) => {
    expect(buildCheckMode(value)).toBe("off");
  });

  it.each(["true", " True "])("%j is tolerant", (value) => {
    expect(buildCheckMode(value)).toBe("tolerant");
  });

  it.each(["strict", "STRICT"])("%j is strict", (value) => {
    expect(buildCheckMode(value)).toBe("strict");
  });

  it.each(["yes", "1", "strictly", "off", "tolerant"])(
    "%j is unknown",
    (value) => {
      expect(buildCheckMode(value)).toBeNull();
    },
  );

  test.prop([
    fc
      .string({ minLength: 1 })
      .filter((value) => !/^\s*(true|strict|false)?\s*$/i.test(value)),
  ])("any other text is unknown, never off", (value) => {
    expect(buildCheckMode(value)).toBeNull();
  });
});
