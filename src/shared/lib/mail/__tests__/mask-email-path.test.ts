import { describe, expect, it } from "vitest";
import { maskEmail as fromMail } from "@/shared/lib/mail/mask-email";
import { maskEmail as fromRedaction } from "@/shared/lib/redaction/mask-email";

describe("mail/mask-email path", () => {
  it.each([
    ["john@example.com", "jo**@example.com"],
    ["@x.io", "***@x.io"],
    ["nope", "***"],
  ])("still masks %s as %s", (email, masked) => {
    expect(fromMail(email)).toBe(masked);
  });

  it("re-exports the very same function", () => {
    expect(fromMail).toBe(fromRedaction);
  });
});
