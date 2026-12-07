import { describe, expect, it } from "vitest";
import { moduleManifestSchema } from "../schema.js";

const base = { name: "api-keys", version: "0.8.0", description: "Api keys" };

describe("moduleManifestSchema: requiresCore", () => {
  it("keeps a valid range as written", () => {
    expect(
      moduleManifestSchema.parse({ ...base, requiresCore: ">=0.61.0" })
        .requiresCore,
    ).toBe(">=0.61.0");
  });

  it.each([">=0.61.0", "^1.2.0", "~0.60.8", "0.61.0", ">=0.61.0 <1.0.0"])(
    "accepts the range %s",
    (range) => {
      expect(
        moduleManifestSchema.safeParse({ ...base, requiresCore: range })
          .success,
      ).toBe(true);
    },
  );

  it("leaves requiresCore undefined when the field is absent", () => {
    expect(moduleManifestSchema.parse(base).requiresCore).toBeUndefined();
  });

  it("rejects a text that is not a range and names the field", () => {
    const result = moduleManifestSchema.safeParse({
      ...base,
      requiresCore: "not a range",
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["requiresCore"]);
  });

  it.each(["", ">=", "latest-ish", "1.2.3.4.5"])(
    "rejects the invalid range %j",
    (range) => {
      expect(
        moduleManifestSchema.safeParse({ ...base, requiresCore: range })
          .success,
      ).toBe(false);
    },
  );

  it("rejects a requiresCore that is not a string", () => {
    expect(
      moduleManifestSchema.safeParse({ ...base, requiresCore: 61 }).success,
    ).toBe(false);
  });
});
