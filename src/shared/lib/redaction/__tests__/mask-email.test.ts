import { describe, expect, it } from "vitest";
import { maskEmail } from "@/shared/lib/redaction/mask-email";

describe("maskEmail from redaction/mask-email", () => {
  it.each([
    ["john@example.com", "jo**@example.com"],
    ["@x.io", "***@x.io"],
    ["nope", "***"],
    ["a@b.co", "*@b.co"],
    ["ab@b.co", "a*@b.co"],
  ])("masks %s as %s", (email, masked) => {
    expect(maskEmail(email)).toBe(masked);
  });
});
