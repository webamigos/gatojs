import { describe, expect, it } from "vitest";
import { accountActionRefusal } from "../account-action-policy";

describe("accountActionRefusal", () => {
  it("refuses an admin acting on their own account as self", () => {
    expect(
      accountActionRefusal({
        actorId: "a1",
        actorRole: "admin",
        targetId: "a1",
        targetRole: "admin",
      }),
    ).toBe("self");
  });

  it("refuses an admin acting on a superadmin as superadmin-target", () => {
    expect(
      accountActionRefusal({
        actorId: "a1",
        actorRole: "admin",
        targetId: "s1",
        targetRole: "superadmin",
      }),
    ).toBe("superadmin-target");
  });

  it("allows an admin acting on another admin", () => {
    expect(
      accountActionRefusal({
        actorId: "a1",
        actorRole: "admin",
        targetId: "a2",
        targetRole: "admin",
      }),
    ).toBeNull();
  });

  it("allows an admin acting on a regular user", () => {
    expect(
      accountActionRefusal({
        actorId: "a1",
        actorRole: "admin",
        targetId: "u1",
        targetRole: "user",
      }),
    ).toBeNull();
  });

  it("allows a superadmin acting on another superadmin", () => {
    expect(
      accountActionRefusal({
        actorId: "s1",
        actorRole: "superadmin",
        targetId: "s2",
        targetRole: "superadmin",
      }),
    ).toBeNull();
  });

  it("refuses a superadmin acting on their own account as self", () => {
    expect(
      accountActionRefusal({
        actorId: "s1",
        actorRole: "superadmin",
        targetId: "s1",
        targetRole: "superadmin",
      }),
    ).toBe("self");
  });

  it("allows a superadmin acting on a regular user", () => {
    expect(
      accountActionRefusal({
        actorId: "s1",
        actorRole: "superadmin",
        targetId: "u1",
        targetRole: "user",
      }),
    ).toBeNull();
  });
});
