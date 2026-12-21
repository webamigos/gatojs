import { describe, expect, it } from "vitest";
import { isDeclaredRole, roleNames } from "../role-catalog";
import { roleCatalog } from "../project-roles";

describe("project roleCatalog", () => {
  it("lists the built-in roles first in order", () => {
    expect(roleNames(roleCatalog).slice(0, 3)).toEqual([
      "owner",
      "admin",
      "member",
    ]);
  });

  it("declares the owner role", () => {
    expect(isDeclaredRole(roleCatalog, "owner")).toBe(true);
  });
});
