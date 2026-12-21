import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  assignableRoles,
  decideRoleAssignment,
  type RoleAssignmentActor,
} from "../role-assignment";
import organizationsModule from "@/features/organizations/module";
import { buildRoleCatalog, type RoleCatalog } from "../role-catalog";
import type { UserRole } from "../roles";
import {
  catalogUnderF,
  catalogWithoutRoles,
  ROLE_NAMES_OF_F,
} from "./role-assignment-fixture";

const ADMIN: RoleAssignmentActor = { userRole: "user", memberRole: "admin" };
const OWNER: RoleAssignmentActor = { userRole: "user", memberRole: "owner" };
const MEMBER: RoleAssignmentActor = { userRole: "user", memberRole: "member" };
const FILES_ADMIN: RoleAssignmentActor = {
  userRole: "user",
  memberRole: "files-admin",
};
const OFFICE_ADMIN: RoleAssignmentActor = {
  userRole: "user",
  memberRole: "office-admin",
};
const TRUSTED_ADMIN: RoleAssignmentActor = {
  userRole: "user",
  memberRole: "trusted-admin",
};
const GLOBAL_ADMIN: RoleAssignmentActor = {
  userRole: "admin",
  memberRole: null,
};
const SUPERADMIN: RoleAssignmentActor = {
  userRole: "superadmin",
  memberRole: null,
};

const ALLOWED = { allowed: true };
const NOT_ASSIGNABLE = { allowed: false, code: "ROLE_NOT_ASSIGNABLE" };
const INVALID = { allowed: false, code: "INVALID_ORGANIZATION_ROLE" };

function decide(
  actor: RoleAssignmentActor,
  requestedRole: unknown,
  targetCurrentRole: string | null = null,
  catalog: RoleCatalog = catalogUnderF(),
) {
  return decideRoleAssignment({
    catalog,
    actor,
    targetCurrentRole,
    requestedRole,
  });
}

function assignable(
  actor: RoleAssignmentActor,
  targetCurrentRole: string | null = null,
  catalog: RoleCatalog = catalogUnderF(),
) {
  return assignableRoles({ catalog, actor, targetCurrentRole });
}

describe("decideRoleAssignment: an organization admin under F", () => {
  it.each(["office-admin", "member", "admin"])(
    "may assign %s, whose permissions the admin has",
    (requested) => {
      expect(decide(ADMIN, requested)).toEqual(ALLOWED);
    },
  );

  it.each(["accountant", "files-admin"])(
    "may not assign %s, which can delete other people's files",
    (requested) => {
      expect(decide(ADMIN, requested)).toEqual(NOT_ASSIGNABLE);
    },
  );

  it("may not assign the owner-only trusted-admin although its permissions are a subset", () => {
    expect(decide(ADMIN, "trusted-admin")).toEqual(NOT_ASSIGNABLE);
  });

  it("may not assign owner", () => {
    expect(decide(ADMIN, "owner")).toEqual(NOT_ASSIGNABLE);
  });

  it("may not change a files-admin, who can do more, even to member", () => {
    expect(decide(ADMIN, "member", "files-admin")).toEqual(NOT_ASSIGNABLE);
  });

  it("may not change an accountant, who can do something the admin cannot", () => {
    expect(decide(ADMIN, "member", "accountant")).toEqual(NOT_ASSIGNABLE);
  });

  it("may not change an owner", () => {
    expect(decide(ADMIN, "member", "owner")).toEqual(NOT_ASSIGNABLE);
    expect(decide(ADMIN, "admin", "owner")).toEqual(NOT_ASSIGNABLE);
  });

  it("may change an office-admin, who can do no more than the admin", () => {
    expect(decide(ADMIN, "member", "office-admin")).toEqual(ALLOWED);
  });

  it("may change another admin and a member", () => {
    expect(decide(ADMIN, "office-admin", "admin")).toEqual(ALLOWED);
    expect(decide(ADMIN, "admin", "member")).toEqual(ALLOWED);
  });

  it("may change a trusted-admin, whose permissions the admin has, to member", () => {
    expect(decide(ADMIN, "member", "trusted-admin")).toEqual(ALLOWED);
  });

  it.each(["gone", "admin,member", ""])(
    "may change a member whose stored role %j is undeclared and acts as member",
    (stored) => {
      expect(decide(ADMIN, "member", stored)).toEqual(ALLOWED);
    },
  );

  it("still refuses accountant when the target is a plain member", () => {
    expect(decide(ADMIN, "accountant", "member")).toEqual(NOT_ASSIGNABLE);
  });
});

describe("decideRoleAssignment: an organization owner under F", () => {
  it.each([
    "trusted-admin",
    "accountant",
    "files-admin",
    "office-admin",
    "admin",
    "member",
  ])("may assign %s", (requested) => {
    expect(decide(OWNER, requested)).toEqual(ALLOWED);
  });

  it("may assign the owner-only trusted-admin to a current member", () => {
    expect(decide(OWNER, "trusted-admin", "member")).toEqual(ALLOWED);
  });

  it("may not assign owner to a new invitee", () => {
    expect(decide(OWNER, "owner")).toEqual(NOT_ASSIGNABLE);
  });

  it("may not assign owner to a current member", () => {
    expect(decide(OWNER, "owner", "member")).toEqual(NOT_ASSIGNABLE);
  });

  it("may not assign owner to a current files-admin or owner", () => {
    expect(decide(OWNER, "owner", "files-admin")).toEqual(NOT_ASSIGNABLE);
    expect(decide(OWNER, "owner", "owner")).toEqual(NOT_ASSIGNABLE);
  });

  it("may change a files-admin, who can do as much as the owner", () => {
    expect(decide(OWNER, "member", "files-admin")).toEqual(ALLOWED);
  });

  it("may change another owner to admin, since the owner branch decides before the target check", () => {
    expect(decide(OWNER, "admin", "owner")).toEqual(ALLOWED);
  });
});

describe("decideRoleAssignment: custom admin-based actors under F", () => {
  it("a files-admin may assign accountant, whose permissions it has", () => {
    expect(decide(FILES_ADMIN, "accountant")).toEqual(ALLOWED);
  });

  it("a files-admin may assign files-admin, an equal permission set", () => {
    expect(decide(FILES_ADMIN, "files-admin")).toEqual(ALLOWED);
  });

  it("a files-admin may change an accountant to member", () => {
    expect(decide(FILES_ADMIN, "member", "accountant")).toEqual(ALLOWED);
  });

  it("a files-admin may not assign the owner-only trusted-admin", () => {
    expect(decide(FILES_ADMIN, "trusted-admin")).toEqual(NOT_ASSIGNABLE);
  });

  it("a files-admin may not assign owner", () => {
    expect(decide(FILES_ADMIN, "owner")).toEqual(NOT_ASSIGNABLE);
  });

  it("a files-admin may not change an owner", () => {
    expect(decide(FILES_ADMIN, "member", "owner")).toEqual(NOT_ASSIGNABLE);
  });

  it("an office-admin may assign admin but not files-admin or accountant", () => {
    expect(decide(OFFICE_ADMIN, "admin")).toEqual(ALLOWED);
    expect(decide(OFFICE_ADMIN, "files-admin")).toEqual(NOT_ASSIGNABLE);
    expect(decide(OFFICE_ADMIN, "accountant")).toEqual(NOT_ASSIGNABLE);
  });

  it("an office-admin may not change a files-admin", () => {
    expect(decide(OFFICE_ADMIN, "member", "files-admin")).toEqual(
      NOT_ASSIGNABLE,
    );
  });

  it("a trusted-admin may assign office-admin but not trusted-admin itself", () => {
    expect(decide(TRUSTED_ADMIN, "office-admin")).toEqual(ALLOWED);
    expect(decide(TRUSTED_ADMIN, "trusted-admin")).toEqual(NOT_ASSIGNABLE);
  });
});

describe("decideRoleAssignment: actors without an admin base under F", () => {
  it.each([
    ["member", "member"],
    ["member", "accountant"],
    ["accountant", "member"],
    ["accountant", "accountant"],
    ["gone", "member"],
    ["admin,member", "member"],
    ["", "member"],
    ["constructor", "member"],
    ["Admin", "member"],
  ])(
    "a user whose member role is %j may not assign %s",
    (memberRole, requested) => {
      expect(decide({ userRole: "user", memberRole }, requested)).toEqual(
        NOT_ASSIGNABLE,
      );
    },
  );

  it("a user with no membership may not assign member", () => {
    expect(decide({ userRole: "user", memberRole: null }, "member")).toEqual(
      NOT_ASSIGNABLE,
    );
  });

  it("a member may not change another member", () => {
    expect(decide(MEMBER, "member", "member")).toEqual(NOT_ASSIGNABLE);
  });
});

describe("decideRoleAssignment: global admins under F", () => {
  it.each<[string, RoleAssignmentActor]>([
    ["admin", GLOBAL_ADMIN],
    ["superadmin", SUPERADMIN],
  ])("a global %s may assign the owner-only trusted-admin", (_label, actor) => {
    expect(decide(actor, "trusted-admin")).toEqual(ALLOWED);
  });

  it.each<[string, RoleAssignmentActor]>([
    ["admin", GLOBAL_ADMIN],
    ["superadmin", SUPERADMIN],
  ])("a global %s may assign accountant and files-admin", (_label, actor) => {
    expect(decide(actor, "accountant")).toEqual(ALLOWED);
    expect(decide(actor, "files-admin")).toEqual(ALLOWED);
  });

  it.each<[string, RoleAssignmentActor]>([
    ["admin", GLOBAL_ADMIN],
    ["superadmin", SUPERADMIN],
  ])("a global %s may not assign owner", (_label, actor) => {
    expect(decide(actor, "owner")).toEqual(NOT_ASSIGNABLE);
    expect(decide(actor, "owner", "member")).toEqual(NOT_ASSIGNABLE);
  });

  it.each<[string, RoleAssignmentActor]>([
    ["admin", GLOBAL_ADMIN],
    ["superadmin", SUPERADMIN],
  ])("a global %s may not change an owner", (_label, actor) => {
    expect(decide(actor, "member", "owner")).toEqual(NOT_ASSIGNABLE);
    expect(decide(actor, "trusted-admin", "owner")).toEqual(NOT_ASSIGNABLE);
  });

  it.each<[string, RoleAssignmentActor]>([
    ["admin", GLOBAL_ADMIN],
    ["superadmin", SUPERADMIN],
  ])("a global %s may change a files-admin to member", (_label, actor) => {
    expect(decide(actor, "member", "files-admin")).toEqual(ALLOWED);
  });

  it("a global admin who is a plain member of the organization still decides as a global admin", () => {
    expect(
      decide({ userRole: "admin", memberRole: "member" }, "files-admin"),
    ).toEqual(ALLOWED);
  });
});

describe("decideRoleAssignment: undeclared requested roles", () => {
  const actors: Array<[string, RoleAssignmentActor]> = [
    ["owner", OWNER],
    ["admin", ADMIN],
    ["member", MEMBER],
    ["global admin", GLOBAL_ADMIN],
    ["superadmin", SUPERADMIN],
  ];

  const undeclared: Array<[string, unknown]> = [
    ["boss", "boss"],
    ["the comma string admin,member", "admin,member"],
    ["the comma string member,member", "member,member"],
    ["the comma string owner,admin", "owner,admin"],
    ["the list admin", ["admin"]],
    ["the list admin+member", ["admin", "member"]],
    ["an empty list", []],
    ["undefined", undefined],
    ["null", null],
    ["an empty string", ""],
    ["a number", 1],
    ["an object", { name: "admin" }],
    ["Admin", "Admin"],
    ["OWNER", "OWNER"],
    ["Accountant", "Accountant"],
    ["admin with a trailing space", "admin "],
    ["office-admin with a leading space", " office-admin"],
    ["member with a newline", "member\n"],
    ["superadmin", "superadmin"],
    ["user", "user"],
    ["constructor", "constructor"],
    ["__proto__", "__proto__"],
    ["toString", "toString"],
  ];

  for (const [actorLabel, actor] of actors) {
    it.each(undeclared)(
      `refuses %s as an invalid organization role for the ${actorLabel}`,
      (_label, requested) => {
        expect(decide(actor, requested)).toEqual(INVALID);
      },
    );
  }

  it("refuses an undeclared role as invalid even when the target is an owner", () => {
    expect(decide(GLOBAL_ADMIN, "boss", "owner")).toEqual(INVALID);
  });

  test.prop([
    fc
      .string()
      .filter(
        (value) => !(ROLE_NAMES_OF_F as readonly string[]).includes(value),
      ),
    fc.constantFrom<UserRole>("user", "admin", "superadmin"),
    fc.constantFrom<string | null>(...ROLE_NAMES_OF_F, "gone", null),
    fc.constantFrom<string | null>(...ROLE_NAMES_OF_F, "gone", null),
  ])(
    "any string that is not exactly a declared name is an invalid organization role",
    (requested, userRole, memberRole, target) => {
      expect(decide({ userRole, memberRole }, requested, target)).toEqual(
        INVALID,
      );
    },
  );
});

describe("decideRoleAssignment without organizationRoles", () => {
  it("lets an admin assign admin and member", () => {
    const catalog = catalogWithoutRoles();

    expect(decide(ADMIN, "admin", null, catalog)).toEqual(ALLOWED);
    expect(decide(ADMIN, "member", null, catalog)).toEqual(ALLOWED);
  });

  it("refuses owner for the owner and the admin", () => {
    const catalog = catalogWithoutRoles();

    expect(decide(OWNER, "owner", "member", catalog)).toEqual(NOT_ASSIGNABLE);
    expect(decide(ADMIN, "owner", "member", catalog)).toEqual(NOT_ASSIGNABLE);
  });

  it("treats a custom name of F as undeclared", () => {
    expect(decide(OWNER, "accountant", null, catalogWithoutRoles())).toEqual(
      INVALID,
    );
  });
});

describe("assignableRoles under F", () => {
  it("lists admin, member and office-admin for an organization admin", () => {
    expect(assignable(ADMIN)).toEqual(["admin", "member", "office-admin"]);
  });

  it("lists every declared role except owner for an organization owner", () => {
    expect(assignable(OWNER)).toEqual([
      "admin",
      "member",
      "accountant",
      "office-admin",
      "files-admin",
      "trusted-admin",
    ]);
  });

  it.each<[string, RoleAssignmentActor]>([
    ["admin", GLOBAL_ADMIN],
    ["superadmin", SUPERADMIN],
  ])("lists every declared role except owner for a global %s", (_l, actor) => {
    expect(assignable(actor)).toEqual([
      "admin",
      "member",
      "accountant",
      "office-admin",
      "files-admin",
      "trusted-admin",
    ]);
  });

  it("lists nothing for a member", () => {
    expect(assignable(MEMBER)).toEqual([]);
  });

  it("lists nothing for an accountant or an undeclared member role", () => {
    expect(assignable({ userRole: "user", memberRole: "accountant" })).toEqual(
      [],
    );
    expect(assignable({ userRole: "user", memberRole: "gone" })).toEqual([]);
    expect(assignable({ userRole: "user", memberRole: null })).toEqual([]);
  });

  it("lists nothing for an admin changing a files-admin", () => {
    expect(assignable(ADMIN, "files-admin")).toEqual([]);
  });

  it("lists nothing for an admin or a global admin changing an owner", () => {
    expect(assignable(ADMIN, "owner")).toEqual([]);
    expect(assignable(GLOBAL_ADMIN, "owner")).toEqual([]);
  });

  it("lists every role a files-admin has the permissions of, except owner-only ones", () => {
    expect(assignable(FILES_ADMIN)).toEqual([
      "admin",
      "member",
      "accountant",
      "office-admin",
      "files-admin",
    ]);
  });

  it("lists the same three roles for an admin changing an office-admin", () => {
    expect(assignable(ADMIN, "office-admin")).toEqual([
      "admin",
      "member",
      "office-admin",
    ]);
  });
});

describe("assignableRoles without organizationRoles", () => {
  it("lists admin and member for an organization admin", () => {
    expect(assignable(ADMIN, null, catalogWithoutRoles())).toEqual([
      "admin",
      "member",
    ]);
  });

  it("lists admin and member for an organization owner, never owner", () => {
    expect(assignable(OWNER, null, catalogWithoutRoles())).toEqual([
      "admin",
      "member",
    ]);
  });

  it("lists nothing for a member", () => {
    expect(assignable(MEMBER, null, catalogWithoutRoles())).toEqual([]);
  });
});

describe("decideRoleAssignment and assignableRoles agree", () => {
  const nameOrGone = fc.constantFrom<string>(...ROLE_NAMES_OF_F, "gone");
  const nameGoneOrNull = fc.constantFrom<string | null>(
    ...ROLE_NAMES_OF_F,
    "gone",
    null,
  );
  const userRole = fc.constantFrom<UserRole>("user", "admin", "superadmin");

  test.prop([userRole, nameGoneOrNull, nameGoneOrNull, nameOrGone])(
    "a role is allowed exactly when it is listed as assignable",
    (actorUserRole, memberRole, target, requested) => {
      const actor = { userRole: actorUserRole, memberRole };
      const decision = decide(actor, requested, target);
      const listed = assignable(actor, target);

      expect(decision.allowed).toBe(listed.includes(requested));
    },
  );

  test.prop([userRole, nameGoneOrNull, nameGoneOrNull])(
    "owner is never allowed and never listed, for any actor and target",
    (actorUserRole, memberRole, target) => {
      const actor = { userRole: actorUserRole, memberRole };

      expect(decide(actor, "owner", target)).toEqual(NOT_ASSIGNABLE);
      expect(assignable(actor, target)).not.toContain("owner");
    },
  );

  test.prop([nameGoneOrNull, fc.constantFrom<string>(...ROLE_NAMES_OF_F)])(
    "a user whose member role is not admin-based or owner is never allowed a declared role",
    (target, requested) => {
      for (const memberRole of ["member", "accountant", "gone", null]) {
        const decision = decide(
          { userRole: "user", memberRole },
          requested,
          target,
        );

        expect(decision).toEqual(NOT_ASSIGNABLE);
      }
    },
  );

  test.prop([nameGoneOrNull])(
    "an organization admin is never allowed accountant, files-admin or trusted-admin",
    (target) => {
      for (const requested of ["accountant", "files-admin", "trusted-admin"]) {
        expect(decide(ADMIN, requested, target)).toEqual(NOT_ASSIGNABLE);
      }
    },
  );
});

function catalogWhereMemberHoldsMore(): RoleCatalog {
  return buildRoleCatalog({
    config: {},
    modules: [
      organizationsModule,
      {
        key: "notes",
        nav: [],
        routePrefixes: [],
        permissions: {
          "notes.write-own": {
            defaultRoles: ["member"],
            labelKey: "permission-write-own",
          },
        },
      },
    ],
  });
}

describe("decideRoleAssignment when member holds a permission admin lacks", () => {
  it("lets an organization admin invite as admin", () => {
    expect(decide(ADMIN, "admin", null, catalogWhereMemberHoldsMore())).toEqual(
      ALLOWED,
    );
  });

  it("lists admin as assignable for an organization admin inviting", () => {
    expect(assignable(ADMIN, null, catalogWhereMemberHoldsMore())).toContain(
      "admin",
    );
  });

  it("still refuses owner for the owner", () => {
    expect(decide(OWNER, "owner", null, catalogWhereMemberHoldsMore())).toEqual(
      NOT_ASSIGNABLE,
    );
  });
});

describe("a target whose stored role list contains owner counts as owner", () => {
  const refusingActors: Array<[string, RoleAssignmentActor]> = [
    ["an organization admin", ADMIN],
    ["a global admin", GLOBAL_ADMIN],
  ];
  const ownerLists = ["owner,member", "member, owner"];
  const OWNER_LIST = [
    "admin",
    "member",
    "accountant",
    "office-admin",
    "files-admin",
    "trusted-admin",
  ];

  for (const [label, actor] of refusingActors) {
    it.each(ownerLists)(
      `${label} may not change the target %j to member`,
      (stored) => {
        expect(decide(actor, "member", stored)).toEqual(NOT_ASSIGNABLE);
      },
    );

    it.each(ownerLists)(
      `${label} gets no assignable roles for %j`,
      (stored) => {
        expect(assignable(actor, stored)).toEqual([]);
      },
    );
  }

  it.each(ownerLists)(
    "an organization owner may change the target %j to member, as it may change another owner",
    (stored) => {
      expect(decide(OWNER, "member", stored)).toEqual(ALLOWED);
    },
  );

  it.each(ownerLists)(
    "an organization owner gets its normal list without owner for %j",
    (stored) => {
      expect(assignable(OWNER, stored)).toEqual(OWNER_LIST);
    },
  );

  it("an organization owner may still change the target owner", () => {
    expect(decide(OWNER, "member", "owner")).toEqual(ALLOWED);
    expect(assignable(OWNER, "owner")).toEqual(OWNER_LIST);
  });

  it.each<[string, RoleAssignmentActor]>([
    ["an organization admin", ADMIN],
    ["a global admin", GLOBAL_ADMIN],
  ])("%s may still not change the target owner", (_label, actor) => {
    expect(decide(actor, "member", "owner")).toEqual(NOT_ASSIGNABLE);
    expect(assignable(actor, "owner")).toEqual([]);
  });

  it.each<[string, RoleAssignmentActor]>([
    ["an organization owner", OWNER],
    ["an organization admin", ADMIN],
    ["a global admin", GLOBAL_ADMIN],
  ])(
    "%s may change the target Owner, an undeclared role acting as member, because the match is case-sensitive",
    (_label, actor) => {
      expect(decide(actor, "member", "Owner")).toEqual(ALLOWED);
    },
  );

  const spaces = fc.stringMatching(/^ {0,3}$/);
  const otherPart = fc.oneof(
    fc.constantFrom("member", "admin", "accountant", "gone", ""),
    fc.string().filter((value) => !value.includes(",")),
  );
  const ownerList = fc
    .tuple(
      fc.array(otherPart, { maxLength: 3 }),
      fc.array(otherPart, { maxLength: 3 }),
      spaces,
      spaces,
    )
    .filter(([before, after]) => before.length + after.length > 0)
    .map(([before, after, leading, trailing]) =>
      [...before, `${leading}owner${trailing}`, ...after].join(","),
    );
  const nonOwnerActor = fc.constantFrom<RoleAssignmentActor>(
    ADMIN,
    MEMBER,
    FILES_ADMIN,
    OFFICE_ADMIN,
    TRUSTED_ADMIN,
    GLOBAL_ADMIN,
    SUPERADMIN,
  );
  const requested = fc.constantFrom(
    "admin",
    "member",
    "accountant",
    "office-admin",
    "files-admin",
    "trusted-admin",
  );

  test.prop([ownerList, nonOwnerActor, requested])(
    "any comma list with an owner part is refused and lists nothing for every actor except an organization owner",
    (stored, who, role) => {
      expect(decide(who, role, stored)).toEqual(NOT_ASSIGNABLE);
      expect(assignable(who, stored)).toEqual([]);
    },
  );

  test.prop([ownerList, requested])(
    "an organization owner may change any comma list with an owner part",
    (stored, role) => {
      expect(decide(OWNER, role, stored)).toEqual(ALLOWED);
      expect(assignable(OWNER, stored)).toEqual(OWNER_LIST);
    },
  );
});
