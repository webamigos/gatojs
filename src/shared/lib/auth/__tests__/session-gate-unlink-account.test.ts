import { describe, expect, it } from "vitest";
import { requiresAuthoritativeSession } from "../session-gate";

describe("requiresAuthoritativeSession for /unlink-account", () => {
  it("requires the authoritative session for /unlink-account", () => {
    expect(requiresAuthoritativeSession("/unlink-account")).toBe(true);
  });

  it.each([
    "/unlink-accounts",
    "/unlink-account/x",
    "/unlink",
    "/link-social",
    "/Unlink-Account",
    "/unlink-account ",
  ])("does not require it for %s", (path) => {
    expect(requiresAuthoritativeSession(path)).toBe(false);
  });

  it.each(["/update-user", "/list-accounts"])(
    "still requires it for %s",
    (path) => {
      expect(requiresAuthoritativeSession(path)).toBe(true);
    },
  );
});
