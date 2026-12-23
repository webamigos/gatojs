import { describe, expect, it } from "vitest";
import authModule from "../module";

describe("auth module routes", () => {
  it("owns the code page", () => {
    expect(authModule.routePrefixes).toContain("/two-factor");
  });

  it("stays open to a visitor without a session", () => {
    expect(authModule.public).toBe(true);
  });
});
