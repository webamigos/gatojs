import { describe, expect, it } from "vitest";
import { signUpSchema } from "../auth.schemas";

const VALID = { email: "jan@example.com", password: "password123" };

describe("signUpSchema name limit", () => {
  it("refuses a 101-character name on the name path", () => {
    const result = signUpSchema.safeParse({ ...VALID, name: "a".repeat(101) });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([["name"]]);
  });

  it("refuses a name with a control character", () => {
    expect(
      signUpSchema.safeParse({ ...VALID, name: "Jan\u0007" }).success,
    ).toBe(false);
  });

  it("refuses a name made only of spaces", () => {
    expect(signUpSchema.safeParse({ ...VALID, name: "   " }).success).toBe(
      false,
    );
  });

  it("accepts a 100-character name", () => {
    const name = "a".repeat(100);

    expect(signUpSchema.parse({ ...VALID, name })).toEqual({ ...VALID, name });
  });
});
