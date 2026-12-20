import { fc, test } from "@fast-check/vitest";
import { APIError } from "better-auth/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => ({
  default: (await import("./member-role-fixture")).F,
}));
vi.mock("@/modules.data.generated", async () => {
  const { applyGatoConfig } = await import("@/shared/lib/modules/gato-config");
  const { F, fixtureModules } = await import("./member-role-fixture");
  return { modules: applyGatoConfig(fixtureModules, F) };
});
vi.mock("@/server-registry.generated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server-registry.generated")>()),
  gatoConfig: (await import("./member-role-fixture")).F,
}));
vi.mock("@/shared/lib/prisma", async () => ({
  prisma: (await import("./org-role-guard-harness")).fakePrisma,
}));

import { testId } from "@/test/ids";
import {
  guardDatabase,
  guardRejection,
  INVITE,
  resetGuardDatabase,
  runGuard,
  sessionOf,
  UPDATE_ROLE,
  type StoredMember,
} from "./org-role-guard-harness";

const ORG_A = testId("guard-org-a");
const ORG_B = testId("guard-org-b");

const USERS = {
  ownerA: testId("guard-user-owner-a"),
  adminA: testId("guard-user-admin-a"),
  memberA: testId("guard-user-member-a"),
  filesAdminA: testId("guard-user-files-admin-a"),
  accountantA: testId("guard-user-accountant-a"),
  officeAdminA: testId("guard-user-office-admin-a"),
  secondOwnerA: testId("guard-user-second-owner-a"),
  adminB: testId("guard-user-admin-b"),
  memberB: testId("guard-user-member-b"),
  adminInBMemberInA: testId("guard-user-split"),
  globalAdmin: testId("guard-user-global-admin"),
  outsider: testId("guard-user-outsider"),
};

const MEMBERS = {
  ownerA: testId("guard-member-owner-a"),
  adminA: testId("guard-member-admin-a"),
  memberA: testId("guard-member-member-a"),
  filesAdminA: testId("guard-member-files-admin-a"),
  accountantA: testId("guard-member-accountant-a"),
  officeAdminA: testId("guard-member-office-admin-a"),
  secondOwnerA: testId("guard-member-second-owner-a"),
  adminB: testId("guard-member-admin-b"),
  memberB: testId("guard-member-member-b"),
  splitInB: testId("guard-member-split-b"),
  splitInA: testId("guard-member-split-a"),
};

function seed(): void {
  const rows: StoredMember[] = [
    {
      id: MEMBERS.splitInB,
      organizationId: ORG_B,
      userId: USERS.adminInBMemberInA,
      role: "admin",
    },
    {
      id: MEMBERS.ownerA,
      organizationId: ORG_A,
      userId: USERS.ownerA,
      role: "owner",
    },
    {
      id: MEMBERS.adminA,
      organizationId: ORG_A,
      userId: USERS.adminA,
      role: "admin",
    },
    {
      id: MEMBERS.memberA,
      organizationId: ORG_A,
      userId: USERS.memberA,
      role: "member",
    },
    {
      id: MEMBERS.filesAdminA,
      organizationId: ORG_A,
      userId: USERS.filesAdminA,
      role: "files-admin",
    },
    {
      id: MEMBERS.accountantA,
      organizationId: ORG_A,
      userId: USERS.accountantA,
      role: "accountant",
    },
    {
      id: MEMBERS.officeAdminA,
      organizationId: ORG_A,
      userId: USERS.officeAdminA,
      role: "office-admin",
    },
    {
      id: MEMBERS.secondOwnerA,
      organizationId: ORG_A,
      userId: USERS.secondOwnerA,
      role: "owner",
    },
    {
      id: MEMBERS.adminB,
      organizationId: ORG_B,
      userId: USERS.adminB,
      role: "admin",
    },
    {
      id: MEMBERS.memberB,
      organizationId: ORG_B,
      userId: USERS.memberB,
      role: "member",
    },
    {
      id: MEMBERS.splitInA,
      organizationId: ORG_A,
      userId: USERS.adminInBMemberInA,
      role: "member",
    },
  ];
  guardDatabase.members = rows;
  guardDatabase.organizations = [
    { id: ORG_A, name: "Org A", slug: "org-a" },
    { id: ORG_B, name: "Org B", slug: "org-b" },
  ];
}

const inA = (userId: string, userRole = "user") =>
  sessionOf(userId, ORG_A, userRole);

function invite(role: unknown, extra: Record<string, unknown> = {}) {
  return { email: "new@example.com", role, ...extra };
}

function update(
  memberId: string,
  role: unknown,
  extra: Record<string, unknown> = {},
) {
  return { memberId, role, ...extra };
}

async function expectNotAssignable(
  path: string,
  body: unknown,
  session: ReturnType<typeof sessionOf>,
): Promise<void> {
  const error = await guardRejection(path, body, session);

  expect(error).toBeInstanceOf(APIError);
  expect(error).toMatchObject({
    status: "FORBIDDEN",
    statusCode: 403,
    body: {
      code: "ROLE_NOT_ASSIGNABLE",
      message: "You cannot assign this role",
    },
  });
}

async function expectInvalid(
  path: string,
  body: unknown,
  session: ReturnType<typeof sessionOf>,
): Promise<void> {
  const error = await guardRejection(path, body, session);

  expect(error).toBeInstanceOf(APIError);
  expect(error).toMatchObject({
    status: "BAD_REQUEST",
    statusCode: 400,
    body: {
      code: "INVALID_ORGANIZATION_ROLE",
      message: "Invalid organization role",
    },
  });
}

async function expectPasses(
  path: string,
  body: unknown,
  session: ReturnType<typeof sessionOf> | null,
): Promise<void> {
  await expect(runGuard(path, body, session)).resolves.toBeUndefined();
}

beforeEach(() => {
  resetGuardDatabase();
  seed();
});

describe("orgRoleGuardPlugin under F: invite-member", () => {
  it("lets an organization admin invite as office-admin", async () => {
    await expectPasses(INVITE, invite("office-admin"), inA(USERS.adminA));
  });

  it.each(["admin", "member"])(
    "lets an organization admin invite as %s",
    async (role) => {
      await expectPasses(INVITE, invite(role), inA(USERS.adminA));
    },
  );

  it.each(["accountant", "files-admin", "trusted-admin", "owner"])(
    "refuses an organization admin inviting as %s with 403 ROLE_NOT_ASSIGNABLE",
    async (role) => {
      await expectNotAssignable(INVITE, invite(role), inA(USERS.adminA));
    },
  );

  it("lets the owner invite as the owner-only trusted-admin and as accountant", async () => {
    await expectPasses(INVITE, invite("trusted-admin"), inA(USERS.ownerA));
    await expectPasses(INVITE, invite("accountant"), inA(USERS.ownerA));
  });

  it("refuses the owner inviting as owner", async () => {
    await expectNotAssignable(INVITE, invite("owner"), inA(USERS.ownerA));
  });

  it("lets a files-admin invite as accountant", async () => {
    await expectPasses(INVITE, invite("accountant"), inA(USERS.filesAdminA));
  });

  it.each([
    ["a member", USERS.memberA],
    ["an accountant", USERS.accountantA],
  ])("refuses %s inviting as member", async (_label, userId) => {
    await expectNotAssignable(INVITE, invite("member"), inA(userId));
  });

  it("refuses a user who is not a member of the active organization", async () => {
    await expectNotAssignable(INVITE, invite("member"), inA(USERS.outsider));
  });

  it("decides with the actor's role in the active organization, not in another one", async () => {
    await expectNotAssignable(
      INVITE,
      invite("member"),
      inA(USERS.adminInBMemberInA),
    );
  });

  it("decides with the actor's role in the organization named in the body", async () => {
    await expectPasses(
      INVITE,
      invite("office-admin", { organizationId: ORG_B }),
      inA(USERS.adminInBMemberInA),
    );
  });

  it("refuses an admin of A inviting into organization B named in the body", async () => {
    await expectNotAssignable(
      INVITE,
      invite("member", { organizationId: ORG_B }),
      inA(USERS.adminA),
    );
  });

  it("lets a global admin who is not a member invite as trusted-admin", async () => {
    await expectPasses(
      INVITE,
      invite("trusted-admin"),
      inA(USERS.globalAdmin, "admin"),
    );
  });

  it("refuses a global superadmin inviting as owner", async () => {
    await expectNotAssignable(
      INVITE,
      invite("owner"),
      inA(USERS.globalAdmin, "superadmin"),
    );
  });

  it("refuses the same invitation twice the same way", async () => {
    await expectNotAssignable(INVITE, invite("accountant"), inA(USERS.adminA));
    await expectNotAssignable(INVITE, invite("accountant"), inA(USERS.adminA));
  });
});

describe("orgRoleGuardPlugin under F: update-member-role", () => {
  it("lets an organization admin set a member to office-admin", async () => {
    await expectPasses(
      UPDATE_ROLE,
      update(MEMBERS.memberA, "office-admin"),
      inA(USERS.adminA),
    );
  });

  it("refuses an organization admin setting a member to accountant", async () => {
    await expectNotAssignable(
      UPDATE_ROLE,
      update(MEMBERS.memberA, "accountant"),
      inA(USERS.adminA),
    );
  });

  it("refuses an organization admin changing a files-admin to member", async () => {
    await expectNotAssignable(
      UPDATE_ROLE,
      update(MEMBERS.filesAdminA, "member"),
      inA(USERS.adminA),
    );
  });

  it("refuses an organization admin changing an accountant to member", async () => {
    await expectNotAssignable(
      UPDATE_ROLE,
      update(MEMBERS.accountantA, "member"),
      inA(USERS.adminA),
    );
  });

  it("refuses an organization admin changing the owner", async () => {
    await expectNotAssignable(
      UPDATE_ROLE,
      update(MEMBERS.ownerA, "admin"),
      inA(USERS.adminA),
    );
  });

  it("lets an organization admin change an office-admin to member", async () => {
    await expectPasses(
      UPDATE_ROLE,
      update(MEMBERS.officeAdminA, "member"),
      inA(USERS.adminA),
    );
  });

  it("lets the owner set a member to files-admin and to trusted-admin", async () => {
    await expectPasses(
      UPDATE_ROLE,
      update(MEMBERS.memberA, "files-admin"),
      inA(USERS.ownerA),
    );
    await expectPasses(
      UPDATE_ROLE,
      update(MEMBERS.memberA, "trusted-admin"),
      inA(USERS.ownerA),
    );
  });

  it("refuses the owner setting a member to owner", async () => {
    await expectNotAssignable(
      UPDATE_ROLE,
      update(MEMBERS.memberA, "owner"),
      inA(USERS.ownerA),
    );
  });

  it("lets a files-admin set a member to accountant", async () => {
    await expectPasses(
      UPDATE_ROLE,
      update(MEMBERS.memberA, "accountant"),
      inA(USERS.filesAdminA),
    );
  });

  it("refuses a member changing another member", async () => {
    await expectNotAssignable(
      UPDATE_ROLE,
      update(MEMBERS.accountantA, "member"),
      inA(USERS.memberA),
    );
  });

  it("refuses an admin of A changing a member of B by id", async () => {
    await expectNotAssignable(
      UPDATE_ROLE,
      update(MEMBERS.memberB, "office-admin"),
      inA(USERS.adminA),
    );
  });

  it("refuses an admin of A changing a member of B with B named in the body", async () => {
    await expectNotAssignable(
      UPDATE_ROLE,
      update(MEMBERS.memberB, "member", { organizationId: ORG_B }),
      inA(USERS.adminA),
    );
  });

  it("refuses an admin of B changing a member of A while B is named in the body", async () => {
    await expectNotAssignable(
      UPDATE_ROLE,
      update(MEMBERS.memberA, "member", { organizationId: ORG_B }),
      sessionOf(USERS.adminB, ORG_B),
    );
  });

  it("refuses a member id that exists in no organization", async () => {
    await expectNotAssignable(
      UPDATE_ROLE,
      update(testId("guard-member-missing"), "member"),
      inA(USERS.ownerA),
    );
  });

  it("refuses a global admin changing an owner", async () => {
    await expectNotAssignable(
      UPDATE_ROLE,
      update(MEMBERS.secondOwnerA, "member"),
      inA(USERS.globalAdmin, "admin"),
    );
  });

  it("lets a global admin set a member to files-admin", async () => {
    await expectPasses(
      UPDATE_ROLE,
      update(MEMBERS.memberA, "files-admin"),
      inA(USERS.globalAdmin, "admin"),
    );
  });
});

describe("orgRoleGuardPlugin under F: undeclared roles", () => {
  const undeclared: Array<[string, unknown]> = [
    ["boss", "boss"],
    ["the comma string admin,member", "admin,member"],
    ["the comma string office-admin,member", "office-admin,member"],
    ["the list admin+member", ["admin", "member"]],
    ["the list office-admin", ["office-admin"]],
    ["Accountant", "Accountant"],
    ["OFFICE-ADMIN", "OFFICE-ADMIN"],
    ["office-admin with a trailing space", "office-admin "],
    ["member with a leading space", " member"],
    ["an empty string", ""],
    ["a number", 1],
    ["null", null],
    ["constructor", "constructor"],
  ];

  it.each(undeclared)(
    "refuses %s on invite-member with 400 for the owner",
    async (_label, role) => {
      await expectInvalid(INVITE, invite(role), inA(USERS.ownerA));
    },
  );

  it.each(undeclared)(
    "refuses %s on update-member-role with 400 for the owner",
    async (_label, role) => {
      await expectInvalid(
        UPDATE_ROLE,
        update(MEMBERS.memberA, role),
        inA(USERS.ownerA),
      );
    },
  );

  it("refuses a missing role with 400", async () => {
    await expectInvalid(
      INVITE,
      { email: "new@example.com" },
      inA(USERS.ownerA),
    );
  });

  it("refuses an undeclared role with 400 for a global admin", async () => {
    await expectInvalid(
      INVITE,
      invite("boss"),
      inA(USERS.globalAdmin, "admin"),
    );
  });

  test.prop([
    fc
      .string()
      .filter(
        (value) =>
          ![
            "owner",
            "admin",
            "member",
            "accountant",
            "office-admin",
            "files-admin",
            "trusted-admin",
          ].includes(value),
      ),
    fc.constantFrom(INVITE, UPDATE_ROLE),
  ])("refuses every undeclared string with 400", async (role, path) => {
    const body = path === INVITE ? invite(role) : update(MEMBERS.memberA, role);

    await expectInvalid(path, body, inA(USERS.ownerA));
  });
});

describe("orgRoleGuardPlugin under F: session and database", () => {
  it("leaves a request without a session to better-auth", async () => {
    await expectPasses(INVITE, invite("member"), null);
  });

  it("does not let a failing membership read through", async () => {
    guardDatabase.failing = true;

    await expect(
      runGuard(INVITE, invite("member"), inA(USERS.adminA)),
    ).rejects.toThrow();
  });

  it("does not let a failing target read through", async () => {
    guardDatabase.failing = true;

    await expect(
      runGuard(
        UPDATE_ROLE,
        update(MEMBERS.memberA, "member"),
        inA(USERS.ownerA),
      ),
    ).rejects.toThrow();
  });
});
