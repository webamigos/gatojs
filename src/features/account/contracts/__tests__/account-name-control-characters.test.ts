import { describe, expect, it } from "vitest";
import { accountNameSchema } from "../account.schemas";

describe("accountNameSchema control characters", () => {
  it.each([
    ["a line break", "Jan\nKowalski"],
    ["a bell character", "Jan\u0007"],
    ["a delete character", "Jan\u007fKowalski"],
  ])("refuses a name with %s inside", (_label, name) => {
    expect(accountNameSchema.safeParse({ name }).success).toBe(false);
  });
});
