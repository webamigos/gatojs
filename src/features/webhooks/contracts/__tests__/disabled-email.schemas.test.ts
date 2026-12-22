import { describe, expect, it } from "vitest";
import { mailedErrorSchema } from "../disabled-email.schemas";

describe("mailedErrorSchema", () => {
  it.each([
    "http-status",
    "redirect",
    "timeout",
    "connect",
    "tls",
    "response-too-large",
    "unreachable-address",
    "unknown",
  ])("keeps %s", (code) => {
    expect(mailedErrorSchema.parse(code)).toBe(code);
  });

  it.each(["secret-unreadable", "blocked-address", "dns", "", null, undefined])(
    "reads %j as unknown",
    (code) => {
      expect(mailedErrorSchema.parse(code)).toBe("unknown");
    },
  );
});
