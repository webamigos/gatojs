import { describe, expect, it } from "vitest";
import { initials } from "../initials";

describe("initials", () => {
  it.each([
    ["Ada Maria Lovelace", "AM"],
    ["  acme   demo ", "AD"],
    ["Acme", "A"],
    ["🚀 Rocket", "🚀R"],
    ["", ""],
    ["   ", ""],
  ])("of %j are %j", (name, expected) => {
    expect(initials(name)).toBe(expected);
  });
});
