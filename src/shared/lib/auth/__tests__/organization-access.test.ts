import {
  adminAc,
  memberAc,
  ownerAc,
} from "better-auth/plugins/organization/access";
import { describe, expect, it } from "vitest";
import { betterAuthOrganizationRoles } from "../organization-access";
import { catalogUnderF, catalogWithoutRoles } from "./role-assignment-fixture";

const MEMBER_STATEMENTS = {
  organization: [],
  member: [],
  invitation: [],
  team: [],
  ac: ["read"],
};

const ADMIN_STATEMENTS = {
  organization: ["update"],
  invitation: ["create", "cancel"],
  member: ["create", "update", "delete"],
  team: ["create", "update", "delete"],
  ac: ["create", "read", "update", "delete"],
};

describe("betterAuthOrganizationRoles under F", () => {
  it("has the built-in roles first, then the custom roles in config order", () => {
    expect(Object.keys(betterAuthOrganizationRoles(catalogUnderF()))).toEqual([
      "owner",
      "admin",
      "member",
      "accountant",
      "office-admin",
      "files-admin",
      "trusted-admin",
    ]);
  });

  it("uses better-auth's own owner, admin and member roles", () => {
    const roles = betterAuthOrganizationRoles(catalogUnderF());

    expect(roles.owner).toBe(ownerAc);
    expect(roles.admin).toBe(adminAc);
    expect(roles.member).toBe(memberAc);
  });

  it("gives the member-based accountant the member statements", () => {
    expect(
      betterAuthOrganizationRoles(catalogUnderF()).accountant.statements,
    ).toEqual(MEMBER_STATEMENTS);
  });

  it.each(["office-admin", "files-admin", "trusted-admin"])(
    "gives the admin-based %s the admin statements",
    (name) => {
      const roles = betterAuthOrganizationRoles(catalogUnderF());

      expect(roles[name].statements).toEqual(ADMIN_STATEMENTS);
      expect(roles[name].statements).toEqual(adminAc.statements);
    },
  );

  it("lets an admin-based custom role update members and invite, like admin", () => {
    const filesAdmin =
      betterAuthOrganizationRoles(catalogUnderF())["files-admin"];

    expect(filesAdmin.authorize({ member: ["update"] }).success).toBe(true);
    expect(filesAdmin.authorize({ invitation: ["create"] }).success).toBe(true);
    expect(filesAdmin.authorize({ organization: ["delete"] }).success).toBe(
      false,
    );
  });

  it("does not let a member-based custom role update members or invite", () => {
    const accountant = betterAuthOrganizationRoles(catalogUnderF()).accountant;

    expect(accountant.authorize({ member: ["update"] }).success).toBe(false);
    expect(accountant.authorize({ invitation: ["create"] }).success).toBe(
      false,
    );
  });

  it("adds no GatoJS permission to better-auth statements", () => {
    const roles = betterAuthOrganizationRoles(catalogUnderF());

    for (const role of Object.values(roles)) {
      expect(Object.keys(role.statements)).not.toContain("uploads");
      expect(Object.keys(role.statements)).not.toContain("organizations");
    }
  });
});

describe("betterAuthOrganizationRoles without organizationRoles", () => {
  it("has exactly owner, admin and member", () => {
    expect(
      Object.keys(betterAuthOrganizationRoles(catalogWithoutRoles())),
    ).toEqual(["owner", "admin", "member"]);
  });

  it("uses better-auth's own role objects", () => {
    const roles = betterAuthOrganizationRoles(catalogWithoutRoles());

    expect(roles.owner).toBe(ownerAc);
    expect(roles.admin).toBe(adminAc);
    expect(roles.member).toBe(memberAc);
  });
});
