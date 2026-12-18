import { describe, expect, it } from "vitest";
import { inviteUserSchema } from "../user-account.schemas";

describe("inviteUserSchema name limit", () => {
  it("refuses a 101-character name on the name path", () => {
    const result = inviteUserSchema.safeParse({
      name: "a".repeat(101),
      email: "a@example.com",
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([["name"]]);
  });

  it("refuses a 150-character name that the invite accepted before", () => {
    expect(
      inviteUserSchema.safeParse({
        name: "a".repeat(150),
        email: "a@example.com",
      }).success,
    ).toBe(false);
  });

  it("refuses a name with a line break inside", () => {
    const result = inviteUserSchema.safeParse({
      name: "Anna\nNowak",
      email: "a@example.com",
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([["name"]]);
  });

  it("accepts a 100-character name", () => {
    const name = "a".repeat(100);

    expect(inviteUserSchema.parse({ name, email: "a@example.com" })).toEqual({
      name,
      email: "a@example.com",
      role: "member",
    });
  });

  it("trims the name", () => {
    expect(
      inviteUserSchema.parse({ name: "  Anna Nowak  ", email: "a@example.com" })
        .name,
    ).toBe("Anna Nowak");
  });
});
