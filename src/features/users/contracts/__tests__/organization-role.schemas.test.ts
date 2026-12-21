import { describe, expect, it, vi } from "vitest";
import { fc, test } from "@fast-check/vitest";

vi.mock("@/gato.config", async () => ({
  default: (await import("../../__tests__/organization-role-fixture"))
    .ROLES_OF_F,
}));

import {
  inviteUserSchema,
  setOrganizationRoleSchema,
} from "../user-account.schemas";
import { invalidInputCode } from "../user-suspension.messages";

const USER_ID = "3f2c8a51-6b7d-4e9f-8a1b-2c3d4e5f6a7b";

const DECLARED_NAMES = [
  "owner",
  "admin",
  "member",
  "accountant",
  "office-admin",
  "files-admin",
  "trusted-admin",
];

function invite(role?: unknown) {
  return inviteUserSchema.safeParse({
    name: "New User",
    email: "new@example.com",
    ...(role === undefined ? {} : { role }),
  });
}

function firstMessage(result: {
  success: boolean;
  error?: { issues: { message: string }[] };
}): string | undefined {
  return result.error?.issues[0]?.message;
}

describe("inviteUserSchema under fixture F: roles a global admin may grant", () => {
  it.each([
    "admin",
    "member",
    "accountant",
    "office-admin",
    "files-admin",
    "trusted-admin",
  ])("accepts %s and keeps it", (role) => {
    const result = invite(role);

    expect(result.success).toBe(true);
    expect(result.data?.role).toBe(role);
  });

  it("defaults a missing role to member", () => {
    const result = invite();

    expect(result.success).toBe(true);
    expect(result.data?.role).toBe("member");
  });

  it.each(["owner", "boss", "admin,member", "owner,member", "Accountant"])(
    "refuses %s with the message users.role-not-assignable",
    (role) => {
      const result = invite(role);

      expect(result.success).toBe(false);
      expect(firstMessage(result)).toBe("users.role-not-assignable");
    },
  );

  it("maps the refusal of owner to the code users.role-not-assignable", () => {
    const result = invite("owner");

    expect(result.success).toBe(false);
    expect(invalidInputCode(result.error ?? { issues: [] })).toBe(
      "users.role-not-assignable",
    );
  });

  it.each([[["admin"]], [7], [null]])(
    "refuses the non-string role %j",
    (role) => {
      expect(invite(role).success).toBe(false);
    },
  );

  test.prop([
    fc
      .string({ maxLength: 40 })
      .filter((role) => !DECLARED_NAMES.includes(role)),
  ])("refuses every undeclared role name as not assignable", (role) => {
    const result = invite(role);

    expect(result.success).toBe(false);
    expect(firstMessage(result)).toBe("users.role-not-assignable");
  });
});

describe("setOrganizationRoleSchema", () => {
  it("accepts a user id and a role name and keeps both", () => {
    const result = setOrganizationRoleSchema.safeParse({
      userId: USER_ID,
      role: "accountant",
    });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ userId: USER_ID, role: "accountant" });
  });

  it("lower-cases the user id like every other id", () => {
    const result = setOrganizationRoleSchema.safeParse({
      userId: USER_ID.toUpperCase(),
      role: "member",
    });

    expect(result.data).toEqual({ userId: USER_ID, role: "member" });
  });

  it("accepts a role of 64 characters and leaves the decision to the command", () => {
    const role = "r".repeat(64);

    expect(
      setOrganizationRoleSchema.safeParse({ userId: USER_ID, role }).data,
    ).toEqual({ userId: USER_ID, role });
  });

  it("accepts an undeclared name such as boss, refused later by the command", () => {
    expect(
      setOrganizationRoleSchema.safeParse({ userId: USER_ID, role: "boss" })
        .success,
    ).toBe(true);
  });

  it.each([
    ["an empty role", { userId: USER_ID, role: "" }],
    ["a role of 65 characters", { userId: USER_ID, role: "r".repeat(65) }],
    ["a missing role", { userId: USER_ID }],
    ["an array role", { userId: USER_ID, role: ["admin"] }],
    ["a numeric role", { userId: USER_ID, role: 7 }],
    ["a user id that is not an id", { userId: "u1", role: "member" }],
    ["an empty user id", { userId: "", role: "member" }],
    ["a missing user id", { role: "member" }],
    ["null", null],
  ])("refuses %s", (_label, input) => {
    expect(setOrganizationRoleSchema.safeParse(input).success).toBe(false);
  });

  test.prop([fc.string({ minLength: 1, maxLength: 64 })])(
    "accepts any role string of 1 to 64 characters unchanged",
    (role) => {
      expect(
        setOrganizationRoleSchema.safeParse({ userId: USER_ID, role }).data,
      ).toEqual({ userId: USER_ID, role });
    },
  );
});
