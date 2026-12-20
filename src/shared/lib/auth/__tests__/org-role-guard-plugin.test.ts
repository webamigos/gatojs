import { fc, test } from "@fast-check/vitest";
import { APIError } from "better-auth/api";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/shared/lib/prisma", async () => ({
  prisma: (await import("./org-role-guard-harness")).fakePrisma,
}));

import { testId } from "@/test/ids";
import { orgRoleGuardPlugin } from "../org-role-guard-plugin";
import {
  guardDatabase,
  guardHooksOf,
  guardRejection,
  INVITE,
  matchingGuardHooks,
  resetGuardDatabase,
  runGuard as runGuardAs,
  sessionOf,
  UPDATE_ROLE,
} from "./org-role-guard-harness";

const ORG = testId("guard-plugin-org");
const OWNER_USER = testId("guard-plugin-owner");
const MEMBER_ID = testId("guard-plugin-member");

const OWNER_SESSION = sessionOf(OWNER_USER, ORG);

beforeEach(() => {
  resetGuardDatabase();
  guardDatabase.organizations = [{ id: ORG, name: "Org", slug: "org" }];
  guardDatabase.members = [
    {
      id: testId("guard-plugin-owner-member"),
      organizationId: ORG,
      userId: OWNER_USER,
      role: "owner",
    },
    {
      id: MEMBER_ID,
      organizationId: ORG,
      userId: testId("guard-plugin-member-user"),
      role: "member",
    },
  ];
});

const hooksOf = guardHooksOf;
const matching = matchingGuardHooks;

async function runGuard(path: string, body: unknown): Promise<void> {
  expect(matching("before", path)).toHaveLength(1);
  await runGuardAs(path, body, OWNER_SESSION);
}

function rejection(path: string, body: unknown): Promise<unknown> {
  return guardRejection(path, body, OWNER_SESSION);
}

describe("orgRoleGuardPlugin: identity and matchers", () => {
  it("has the id gato-org-role-guard", () => {
    expect(orgRoleGuardPlugin.id).toBe("gato-org-role-guard");
  });

  it.each([INVITE, UPDATE_ROLE])(
    "has exactly one before hook for %s",
    (path) => {
      expect(matching("before", path)).toHaveLength(1);
    },
  );

  it.each([
    "/organization/create",
    "/organization/remove-member",
    "/organization/leave",
    "/organization/accept-invitation",
    "/organization/add-member",
    "/organization/cancel-invitation",
    "/organization/update",
    "/organization/invite-member/",
    "/organization/update-member-role/x",
    "/admin/set-role",
    "/sign-up/email",
    "",
    undefined,
  ])("has no before hook for %j", (path) => {
    expect(matching("before", path)).toHaveLength(0);
  });

  it("has no after hooks", () => {
    expect(hooksOf("after")).toHaveLength(0);
  });

  test.prop([
    fc.string().filter((path) => path !== INVITE && path !== UPDATE_ROLE),
  ])("no other path matches a before hook", (path) => {
    expect(matching("before", path)).toHaveLength(0);
  });
});

describe("orgRoleGuardPlugin: the owner assigns a built-in role", () => {
  it.each([
    [INVITE, "admin"],
    [INVITE, "member"],
    [UPDATE_ROLE, "admin"],
    [UPDATE_ROLE, "member"],
  ])("%s with role %j resolves without throwing", async (path, role) => {
    await expect(
      runGuard(path, { email: "nowy@a.example", memberId: MEMBER_ID, role }),
    ).resolves.toBeUndefined();
  });

  it.each([INVITE, UPDATE_ROLE])(
    "%s with role owner is refused with 403 ROLE_NOT_ASSIGNABLE",
    async (path) => {
      const error = await rejection(path, {
        email: "nowy@a.example",
        memberId: MEMBER_ID,
        role: "owner",
      });

      expect(error).toBeInstanceOf(APIError);
      expect(error).toMatchObject({
        status: "FORBIDDEN",
        statusCode: 403,
        body: {
          code: "ROLE_NOT_ASSIGNABLE",
          message: "You cannot assign this role",
        },
      });
    },
  );
});

describe("orgRoleGuardPlugin: a request without a session", () => {
  it.each([
    [INVITE, "member"],
    [UPDATE_ROLE, "member"],
  ])(
    "%s with role %j is refused with 401 before any database read",
    async (path, role) => {
      guardDatabase.reads = 0;

      const error = await guardRejection(
        path,
        { email: "nowy@a.example", memberId: MEMBER_ID, role },
        null,
      );

      expect(error).toBeInstanceOf(APIError);
      expect(error).toMatchObject({ statusCode: 401 });
      expect(guardDatabase.reads).toBe(0);
    },
  );
});

describe("orgRoleGuardPlugin: any other role is rejected with 400", () => {
  it.each([
    ["the list admin+member", { role: ["admin", "member"] }],
    ["the one-element list member", { role: ["member"] }],
    ["the one-element list admin", { role: ["admin"] }],
    ["an empty list", { role: [] }],
    ["the comma string member,member", { role: "member,member" }],
    ["the comma string admin,member", { role: "admin,member" }],
    ["superadmin", { role: "superadmin" }],
    ["user", { role: "user" }],
    ["Admin", { role: "Admin" }],
    ["admin with a trailing space", { role: "admin " }],
    ["an empty string", { role: "" }],
    ["a number", { role: 1 }],
    ["a null role", { role: null }],
    ["a missing role", { email: "nowy@a.example" }],
    ["a null body", null],
    ["no body", undefined],
  ])("%s", async (_label, body) => {
    for (const path of [INVITE, UPDATE_ROLE]) {
      const error = await rejection(
        path,
        typeof body === "object" && body !== null
          ? { memberId: MEMBER_ID, ...body }
          : body,
      );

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
  });

  it("rejects without writing to the database", async () => {
    await expect(
      runGuardAs(
        INVITE,
        { email: "nowy@a.example", role: ["admin", "member"] },
        OWNER_SESSION,
      ),
    ).rejects.toBeInstanceOf(APIError);
  });

  it.each([
    [INVITE, ["admin", "member"]],
    [INVITE, "boss"],
    [UPDATE_ROLE, "admin,member"],
    [UPDATE_ROLE, "boss"],
  ])(
    "%s with the undeclared role %j is rejected before any database read",
    async (path, role) => {
      guardDatabase.reads = 0;

      const error = await rejection(path, {
        email: "nowy@a.example",
        memberId: MEMBER_ID,
        role,
      });

      expect(error).toMatchObject({
        statusCode: 400,
        body: { code: "INVALID_ORGANIZATION_ROLE" },
      });
      expect(guardDatabase.reads).toBe(0);
    },
  );

  test.prop([
    fc.oneof(
      fc
        .string()
        .filter((role) => !["owner", "admin", "member"].includes(role)),
      fc.array(fc.constantFrom("owner", "admin", "member"), { minLength: 1 }),
    ),
    fc.constantFrom(INVITE, UPDATE_ROLE),
  ])(
    "rejects every role that is not one of the three strings",
    async (role, path) => {
      const error = await rejection(path, { memberId: MEMBER_ID, role });

      expect(error).toBeInstanceOf(APIError);
      expect(error).toMatchObject({ statusCode: 400 });
    },
  );
});
