// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => ({
  default: (await import("./data-scope-fixture")).requestsConfig,
}));
vi.mock("@/server-registry.generated", async () => ({
  gatoConfig: (await import("./data-scope-fixture")).requestsConfig,
}));
vi.mock("@/modules.data.generated", async () => {
  const { applyGatoConfig } = await import("@/shared/lib/modules/gato-config");
  const { requestsConfig, requestsModules } =
    await import("./data-scope-fixture");
  return { modules: applyGatoConfig(requestsModules, requestsConfig) };
});

import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { prisma } from "@/shared/lib/prisma";
import { DomainError } from "@/shared/utils/error-handling";
import { defineDataScope, type PersonContext } from "../data-scope";
import type { OrgContext } from "../org-context";
import { UnknownPermissionError } from "../permissions";
import { fakeDatabase, resetStore, store } from "./data-scope-store.fixture";

const ORG_A = "0190a000-0000-7000-8000-00000000000a";
const ORG_B = "0190a000-0000-7000-8000-00000000000b";
const ANNA = "0190a000-0000-7000-8000-0000000000a1";
const MAREK = "0190a000-0000-7000-8000-0000000000a2";
const CELINA = "0190a000-0000-7000-8000-0000000000b1";
const REQUEST_1 = "0190a000-0000-7000-8000-000000000001";
const REQUEST_2 = "0190a000-0000-7000-8000-000000000002";
const REQUEST_3 = "0190a000-0000-7000-8000-000000000003";
const UNKNOWN_REQUEST = "0190a000-0000-7000-8000-000000000099";

const anna: PersonContext = {
  userId: ANNA,
  organizationId: ORG_A,
  userRole: "user",
  orgRole: "owner",
  memberRole: "owner",
};
const marek: PersonContext = {
  userId: MAREK,
  organizationId: ORG_A,
  userRole: "user",
  orgRole: "member",
  memberRole: "member",
};
const globalAdmin: PersonContext = {
  userId: MAREK,
  organizationId: ORG_A,
  userRole: "admin",
  orgRole: "member",
  memberRole: "member",
};
const support: OrgContext = {
  userId: CELINA,
  organizationId: ORG_A,
  userRole: "superadmin",
  orgRole: "owner",
  memberRole: "owner",
  serviceMode: true,
  impersonatedBy: null,
  timezone: "Europe/Warsaw",
};
const apiKey = {
  organizationId: ORG_A,
  apiKeyId: "0190a000-0000-7000-8000-0000000000c1",
  scopes: ["requests:read"],
};
const nightlyJob = { organizationId: ORG_A, jobId: "nightly-report" };

const database = fakeDatabase as unknown as typeof prisma;

const requestScope = defineDataScope({
  model: "Invitation",
  everyRecord: "requests.view-all",
  own: ({ userId }) => ({ inviterId: userId }),
});

function scopeWithOwn(own: () => unknown) {
  return defineDataScope({
    model: "Invitation",
    everyRecord: "requests.view-all",
    own: own as () => Prisma.InvitationWhereInput,
  });
}

const NO_PERSON = {
  name: "DataScopeContextError",
  message:
    'The data scope of Invitation needs a person. A job or an API key uses every("<reason>").',
};
const NO_REASON = {
  name: "DataScopeReasonError",
  message: "every() of the data scope of Invitation needs a reason.",
};
const NO_CONDITION = {
  name: "DataScopeConditionError",
  message: "own of the data scope of Invitation returned no condition.",
};
const OTHER_ORGANIZATION = {
  name: "DataScopeOrganizationError",
  message:
    "The filters of the data scope of Invitation name another organization.",
};
const NOT_FOUND = { name: "DomainError", code: "core.record-not-found" };

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

async function rejectionOf(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  return undefined;
}

beforeEach(() => {
  resetStore([
    { id: REQUEST_1, organizationId: ORG_A, inviterId: ANNA, status: "open" },
    { id: REQUEST_2, organizationId: ORG_A, inviterId: MAREK, status: "paid" },
    { id: REQUEST_3, organizationId: ORG_B, inviterId: CELINA, status: "open" },
  ]);
});

describe("defineDataScope", () => {
  it("names its model", () => {
    expect(requestScope.model).toBe("Invitation");
  });

  it.each(["requests.nope", "", "view-all", "toString", "requests"])(
    "refuses the unknown permission %j when the definition loads",
    (everyRecord) => {
      const error = thrownBy(() =>
        defineDataScope({
          model: "Invitation",
          everyRecord,
          own: ({ userId }) => ({ inviterId: userId }),
        }),
      );

      expect(error).toBeInstanceOf(UnknownPermissionError);
      expect(error).toMatchObject({
        name: "UnknownPermissionError",
        message: `unknown permission: ${everyRecord}`,
      });
    },
  );

  it("does not ask own when the definition loads", () => {
    const own = vi.fn(() => ({ inviterId: MAREK }));

    scopeWithOwn(own);

    expect(own).not.toHaveBeenCalled();
  });
});

describe("where of a person without the permission", () => {
  it("joins the filters and the own records with AND", () => {
    expect(
      requestScope.where(marek, { organizationId: ORG_A, status: "open" }),
    ).toStrictEqual({
      AND: [
        {
          organizationId: "0190a000-0000-7000-8000-00000000000a",
          status: "open",
        },
        { inviterId: "0190a000-0000-7000-8000-0000000000a2" },
      ],
    });
  });

  it("keeps the OR of the search apart from the OR of own", () => {
    const scope = defineDataScope({
      model: "Invitation",
      everyRecord: "requests.view-all",
      own: ({ userId }) => ({
        OR: [{ inviterId: userId }, { status: "shared" }],
      }),
    });

    expect(
      scope.where(marek, {
        organizationId: ORG_A,
        OR: [{ email: "x" }, { role: "1" }],
      }),
    ).toStrictEqual({
      AND: [
        {
          organizationId: "0190a000-0000-7000-8000-00000000000a",
          OR: [{ email: "x" }, { role: "1" }],
        },
        {
          OR: [
            { inviterId: "0190a000-0000-7000-8000-0000000000a2" },
            { status: "shared" },
          ],
        },
      ],
    });
  });

  it("keeps a filter for the records of another person next to the own condition", () => {
    expect(
      requestScope.where(marek, { organizationId: ORG_A, inviterId: ANNA }),
    ).toStrictEqual({
      AND: [
        {
          organizationId: "0190a000-0000-7000-8000-00000000000a",
          inviterId: "0190a000-0000-7000-8000-0000000000a1",
        },
        { inviterId: "0190a000-0000-7000-8000-0000000000a2" },
      ],
    });
  });

  it("makes own from the whole context of the person", () => {
    const scope = defineDataScope({
      model: "Invitation",
      everyRecord: "requests.view-all",
      own: ({ userId, organizationId, memberRole }) => ({
        inviter: { members: { some: { organizationId, userId } } },
        role: memberRole,
      }),
    });

    expect(scope.where(marek, { organizationId: ORG_A }).AND[1]).toStrictEqual({
      inviter: {
        members: {
          some: {
            organizationId: "0190a000-0000-7000-8000-00000000000a",
            userId: "0190a000-0000-7000-8000-0000000000a2",
          },
        },
      },
      role: "member",
    });
  });

  it("leaves the filters of the caller as they were", () => {
    const filters = Object.freeze({ organizationId: ORG_A, status: "open" });

    requestScope.where(marek, filters);

    expect(filters).toStrictEqual({
      organizationId: "0190a000-0000-7000-8000-00000000000a",
      status: "open",
    });
  });

  it.each([
    ["an administrator of the organization", "admin", "admin"],
    ["a custom role that grants another permission", "member", "clerk"],
    ["a role that is not declared", "member", "gone"],
    ["a custom role on another base role", "admin", "auditor"],
    ["no role name", "member", undefined],
  ] as const)("holds for %s", (_name, orgRole, memberRole) => {
    expect(
      requestScope.where(
        { ...marek, orgRole, memberRole },
        { organizationId: ORG_A },
      ),
    ).toStrictEqual({
      AND: [
        { organizationId: "0190a000-0000-7000-8000-00000000000a" },
        { inviterId: "0190a000-0000-7000-8000-0000000000a2" },
      ],
    });
  });
});

describe("where of a person with the permission", () => {
  it.each([
    ["an owner", anna],
    ["an administrator of the app", globalAdmin],
    ["service mode", support],
    ["a custom role that grants it", { ...marek, memberRole: "auditor" }],
  ])("has only the filters for %s", (_name, context) => {
    expect(
      requestScope.where(context, { organizationId: ORG_A, status: "open" }),
    ).toStrictEqual({
      AND: [
        {
          organizationId: "0190a000-0000-7000-8000-00000000000a",
          status: "open",
        },
      ],
    });
  });

  it("is decided again for the next person", () => {
    const filters = { organizationId: ORG_A };

    expect(requestScope.where(anna, filters).AND).toHaveLength(1);
    expect(requestScope.where(marek, filters).AND).toHaveLength(2);
    expect(requestScope.where(anna, filters).AND).toHaveLength(1);
  });

  it("follows the permission of its own scope", () => {
    const approvals = defineDataScope({
      model: "Invitation",
      everyRecord: "requests.approve",
      own: ({ userId }) => ({ inviterId: userId }),
    });
    const clerk = { ...marek, memberRole: "clerk" };
    const auditor = { ...marek, memberRole: "auditor" };

    expect(approvals.where(clerk, { organizationId: ORG_A }).AND).toHaveLength(
      1,
    );
    expect(
      approvals.where(auditor, { organizationId: ORG_A }).AND,
    ).toHaveLength(2);
  });
});

const WITHOUT_A_PERSON: [string, unknown][] = [
  ["an API key", apiKey],
  ["a scheduled job", nightlyJob],
  ["an owner without a user id", { ...anna, userId: undefined }],
  ["an owner with the user id null", { ...anna, userId: null }],
  ["an owner with an empty user id", { ...anna, userId: "" }],
  [
    "an administrator of the app with an empty user id",
    { ...globalAdmin, userId: "" },
  ],
  ["service mode without a user id", { ...support, userId: undefined }],
  ["a member with an empty user id", { ...marek, userId: "" }],
];

describe("a context without a person", () => {
  it.each(WITHOUT_A_PERSON)("in where is refused for %s", (_name, context) => {
    const error = thrownBy(() =>
      requestScope.where(context as PersonContext, { organizationId: ORG_A }),
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject(NO_PERSON);
  });

  it.each(WITHOUT_A_PERSON)(
    "in assertVisible is refused for %s, before a query",
    async (_name, context) => {
      const error = await rejectionOf(() =>
        requestScope.assertVisible(
          database,
          context as PersonContext,
          REQUEST_1,
        ),
      );

      expect(error).toBeInstanceOf(Error);
      expect(error).toMatchObject(NO_PERSON);
      expect(store.queries).toEqual([]);
    },
  );
});

describe("every", () => {
  it("gives no condition for a reason", () => {
    expect(requestScope.every("nightly report")).toStrictEqual({});
  });

  it.each(["", "  ", "\n\t"])("refuses the reason %j", (reason) => {
    const error = thrownBy(() => requestScope.every(reason));

    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject(NO_REASON);
  });

  test.prop([fc.string().filter((reason) => reason.trim() !== "")])(
    "never adds a condition, whatever the reason says",
    (reason) => {
      expect(requestScope.every(reason)).toStrictEqual({});
    },
  );
});

class Holder {
  constructor(public userId?: string) {}
}

const { fields } = new PrismaClient({
  adapter: new PrismaPg({ connectionString: "postgresql://localhost/unused" }),
}).invitation;

const NO_OWN_CONDITION: [string, () => unknown][] = [
  ["undefined", () => undefined],
  ["an empty object", () => ({})],
  ["an undefined value", () => ({ inviterId: undefined })],
  [
    "an undefined value next to a condition",
    () => ({ status: "open", inviterId: undefined }),
  ],
  ["a promise", async () => ({ inviterId: MAREK })],
  [
    "an undefined value under a relation",
    () => ({ inviter: { members: { some: { userId: undefined } } } }),
  ],
  ["an undefined relation filter", () => ({ inviter: { is: undefined } })],
  ["an undefined operator", () => ({ inviterId: { equals: undefined } })],
  [
    "an undefined value in one part of AND",
    () => ({ AND: [{ status: "open" }, { inviterId: undefined }] }),
  ],
  [
    "an undefined value in one part of OR",
    () => ({ OR: [{ status: "open" }, { inviterId: undefined }] }),
  ],
  ["an undefined part of OR", () => ({ OR: [{ status: "open" }, undefined] })],
  ["an undefined value in NOT", () => ({ NOT: { inviterId: undefined } })],
  ["an undefined value in a list", () => ({ inviterId: { in: [undefined] } })],
  ["an empty AND", () => ({ AND: [] })],
  ["an empty AND next to a condition", () => ({ status: "open", AND: [] })],
  ["an empty object as AND", () => ({ AND: {} })],
  ["an empty NOT", () => ({ NOT: [] })],
  ["an empty object as NOT", () => ({ NOT: {} })],
  ["an empty object in AND", () => ({ AND: [{ inviterId: MAREK }, {}] })],
  ["an empty object in OR", () => ({ OR: [{ inviterId: MAREK }, {}] })],
  ["an empty object in NOT", () => ({ NOT: [{}] })],
  ["an empty object for a column", () => ({ inviterId: {} })],
  ["an empty object for a relation", () => ({ inviter: {} })],
  [
    "an empty object deeper than an allowed one",
    () => ({ inviter: { members: { some: { user: {} } } } }),
  ],
  [
    "an empty AND under a relation",
    () => ({ inviter: { members: { some: { AND: [] } } } }),
  ],
  [
    "an empty NOT in an OR",
    () => ({ OR: [{ inviterId: MAREK }, { NOT: [] }] }),
  ],
  ["an empty OR", () => ({ OR: [] })],
  ["an empty OR next to a condition", () => ({ status: "open", OR: [] })],
  ["an empty OR in AND", () => ({ AND: [{ OR: [] }] })],
  ["an empty OR under a relation", () => ({ inviter: { is: { OR: [] } } })],
  ["an empty notIn", () => ({ inviterId: { notIn: [] } })],
  ["an empty hasEvery", () => ({ labels: { hasEvery: [] } })],
  ["an empty hasSome", () => ({ labels: { hasSome: [] } })],
  ["is with an empty object", () => ({ inviter: { is: {} } })],
  [
    "every with an empty object",
    () => ({ inviter: { members: { every: {} } } }),
  ],
  ["an empty in inside NOT", () => ({ NOT: { inviterId: { in: [] } } })],
  [
    "an empty in inside a list of NOT",
    () => ({ NOT: [{ status: "open" }, { inviterId: { in: [] } }] }),
  ],
  ["an empty in inside not", () => ({ inviterId: { not: { in: [] } } })],
  [
    "an empty in inside none",
    () => ({ inviter: { members: { none: { role: { in: [] } } } } }),
  ],
  [
    "an empty in inside isNot",
    () => ({ inviter: { isNot: { name: { in: [] } } } }),
  ],
  [
    "an empty in inside every",
    () => ({ inviter: { members: { every: { role: { in: [] } } } } }),
  ],
  [
    "none with an empty object inside NOT",
    () => ({ NOT: { inviter: { members: { none: {} } } } }),
  ],
  [
    "some with an empty object inside NOT",
    () => ({ NOT: { inviter: { members: { some: {} } } } }),
  ],
  [
    "isNot with an empty object inside NOT",
    () => ({ NOT: { inviter: { isNot: {} } } }),
  ],
  [
    "some with an empty object inside every",
    () => ({
      inviter: { members: { every: { user: { members: { some: {} } } } } },
    }),
  ],
  [
    "none with an empty object inside none",
    () => ({
      inviter: { members: { none: { user: { members: { none: {} } } } } },
    }),
  ],
  [
    "an empty in deep inside NOT",
    () => ({
      NOT: {
        AND: [{ OR: [{ inviter: { is: { name: { in: [] } } } }] }],
      },
    }),
  ],
  [
    "an empty in inside two negations",
    () => ({ NOT: { NOT: { inviterId: { in: [] } } } }),
  ],
  ["only a mode", () => ({ email: { mode: "insensitive" } })],
  ["only the default mode", () => ({ email: { mode: "default" } })],
  [
    "only a mode next to a condition",
    () => ({ status: "open", email: { mode: "insensitive" } }),
  ],
  ["only a mode in NOT", () => ({ NOT: { email: { mode: "insensitive" } } })],
  ["only a mode in not", () => ({ email: { not: { mode: "insensitive" } } })],
  [
    "only a mode under a relation",
    () => ({ inviter: { email: { mode: "insensitive" } } }),
  ],
  [
    "only a mode under some",
    () => ({
      inviter: { members: { some: { role: { mode: "insensitive" } } } },
    }),
  ],
  ["only a mode for a relation", () => ({ inviter: { mode: "x" } })],
  [
    "only a mode for a relation inside is",
    () => ({ inviter: { is: { team: { mode: "x" } } } }),
  ],
  [
    "only a mode for a column named mode",
    () => ({ mode: { mode: "insensitive" } }),
  ],
  [
    "string_contains with an empty text",
    () => ({ details: { string_contains: "" } }),
  ],
  [
    "string_starts_with with an empty text",
    () => ({ details: { string_starts_with: "" } }),
  ],
  [
    "string_ends_with with an empty text",
    () => ({ details: { string_ends_with: "" } }),
  ],
  [
    "string_contains with an empty text at a path",
    () => ({ details: { path: ["owner"], string_contains: "" } }),
  ],
  ["contains with an empty text", () => ({ email: { contains: "" } })],
  ["startsWith with an empty text", () => ({ email: { startsWith: "" } })],
  ["endsWith with an empty text", () => ({ email: { endsWith: "" } })],
  [
    "contains with an empty text and a mode",
    () => ({ email: { contains: "", mode: "insensitive" } }),
  ],
  [
    "endsWith with an empty text next to a condition",
    () => ({ email: { startsWith: "a", endsWith: "" } }),
  ],
  [
    "endsWith with an empty text under a relation",
    () => ({ inviter: { is: { email: { endsWith: "" } } } }),
  ],
  [
    "contains with an empty text in NOT",
    () => ({ NOT: { email: { contains: "" } } }),
  ],
  ["a promise for a column", () => ({ inviterId: Promise.resolve(MAREK) })],
  ["a function for a column", () => ({ inviterId: () => MAREK })],
  ["a class for a column", () => ({ inviterId: Holder })],
  ["a Map", () => ({ inviterId: new Map([["equals", MAREK]]) })],
  ["a Set in place of a list", () => ({ inviterId: { in: new Set([MAREK]) } })],
  ["a text object", () => ({ inviterId: Object(MAREK) })],
  [
    "an instance of a class without its value",
    () => ({ inviter: { members: { some: new Holder() } } }),
  ],
  [
    "an instance of a class with its value",
    () => ({ inviter: { members: { some: new Holder(MAREK) } } }),
  ],
  ["an instance of a class for a column", () => ({ inviterId: new Holder() })],
  ["an instance of a class in AND", () => ({ AND: [new Holder(MAREK)] })],
  ["an instance of a class in NOT", () => ({ NOT: new Holder(MAREK) })],
  ["an instance of a class as the condition", () => new Holder(MAREK)],
];

const OWN_CONDITIONS: [string, object][] = [
  ["some with an empty object", { inviter: { members: { some: {} } } }],
  ["none with an empty object", { inviter: { members: { none: {} } } }],
  ["isNot with an empty object", { inviter: { isNot: {} } }],
  ["an empty in", { inviterId: { in: [] } }],
  [
    "an empty in next to another way to match",
    { OR: [{ inviterId: MAREK }, { inviterId: { in: [] } }] },
  ],
  [
    "an empty in under a relation",
    { inviter: { is: { members: { some: { role: { in: [] } } } } } },
  ],
  [
    "an empty in after a negation that has ended",
    { NOT: { status: "closed" }, inviterId: { in: [] } },
  ],
  ["null", { expiresAt: null }],
  ["null in an operator", { expiresAt: { not: null } }],
  ["is with null", { inviter: { is: null } }],
  ["an empty text", { status: "" }],
  ["a date", { expiresAt: new Date("2026-12-01T10:00:00.000Z") }],
  [
    "a date in an operator",
    { createdAt: { lt: new Date("2026-12-01T10:00:00.000Z") } },
  ],
  [
    "AND, OR and NOT with conditions",
    { AND: [{ status: "open" }], OR: [{ role: "1" }], NOT: { role: "2" } },
  ],
  ["a text and its mode", { email: { equals: "a@b.c", mode: "insensitive" } }],
  ["a column named mode", { mode: "x" }],
  ["a column named mode in a list of AND", { AND: [{ mode: "x" }] }],
  ["a column named mode in AND", { AND: { mode: "x" } }],
  ["a column named mode in OR", { OR: [{ mode: "x" }, { status: "open" }] }],
  ["a column named mode in a list of NOT", { NOT: [{ mode: "x" }] }],
  ["a column named mode in NOT", { NOT: { mode: "x" } }],
  ["a column named mode in is", { inviter: { is: { mode: "x" } } }],
  ["a column named mode in isNot", { inviter: { isNot: { mode: "x" } } }],
  ["a column named mode in some", { members: { some: { mode: "x" } } }],
  ["a column named mode in none", { members: { none: { mode: "x" } } }],
  ["a column named mode in every", { members: { every: { mode: "x" } } }],
  ["string_contains with a text", { details: { string_contains: "a" } }],
  ["an empty text in equals", { email: { equals: "" } }],
  ["contains with a text", { email: { contains: "a" } }],
  ["startsWith with a space", { email: { startsWith: " " } }],
  ["endsWith with a text", { email: { endsWith: "@a.example" } }],
  [
    "a record without a prototype",
    Object.assign(Object.create(null), { inviterId: MAREK }),
  ],
  ["the database null of JSON", { keptValues: { equals: Prisma.DbNull } }],
  ["the JSON null", { keptValues: { equals: Prisma.JsonNull } }],
  ["any null of JSON", { keptValues: { equals: Prisma.AnyNull } }],
  ["a null of JSON in NOT", { NOT: { keptValues: Prisma.DbNull } }],
  ["a decimal", { total: { gt: new Prisma.Decimal("10.5") } }],
  ["the decimal zero in a list", { total: { in: [new Prisma.Decimal(0)] } }],
  ["empty bytes", { digest: new Uint8Array(0) }],
  ["a buffer", { digest: { equals: Buffer.from("a") } }],
  ["a field reference", { email: { equals: fields.role } }],
  ["a field reference in NOT", { NOT: { email: { equals: fields.role } } }],
];

const WRAPPINGS: Record<string, (condition: object) => object> = {
  and: (condition) => ({ AND: [{ status: "open" }, condition] }),
  or: (condition) => ({ OR: [condition, { status: "open" }] }),
  some: (condition) => ({ inviter: { members: { some: condition } } }),
  is: (condition) => ({ inviter: { is: condition } }),
  not: (condition) => ({ NOT: condition }),
  none: (condition) => ({ inviter: { members: { none: condition } } }),
  every: (condition) => ({ inviter: { members: { every: condition } } }),
  isNot: (condition) => ({ inviter: { isNot: condition } }),
};
const wrapped = (wrappings: string[], condition: object) =>
  wrappings.reduce((inner, name) => WRAPPINGS[name]!(inner), condition);
const plainWrappings = fc.array(fc.constantFrom("and", "or", "some", "is"), {
  maxLength: 4,
});
const negation = fc.constantFrom("not", "none", "every", "isNot");
const anyWrappings = fc.array(
  fc.constantFrom("and", "or", "some", "is", "not", "none", "every", "isNot"),
  { maxLength: 6 },
);
const allowedEmpty = fc.constantFrom<object>(
  { inviterId: { in: [] } },
  { inviter: { members: { some: {} } } },
  { inviter: { members: { none: {} } } },
  { inviter: { isNot: {} } },
);

describe("own without a condition", () => {
  it.each(NO_OWN_CONDITION)("in where is refused for %s", (_name, own) => {
    const error = thrownBy(() =>
      scopeWithOwn(own).where(marek, { organizationId: ORG_A }),
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject(NO_CONDITION);
  });

  it.each(NO_OWN_CONDITION)(
    "in assertVisible is refused for %s, before a query",
    async (_name, own) => {
      const error = await rejectionOf(() =>
        scopeWithOwn(own).assertVisible(database, marek, REQUEST_1),
      );

      expect(error).toBeInstanceOf(Error);
      expect(error).toMatchObject(NO_CONDITION);
      expect(store.queries).toEqual([]);
    },
  );

  it.each(OWN_CONDITIONS)("does not mean %s", (_name, condition) => {
    expect(
      scopeWithOwn(() => condition).where(marek, { organizationId: ORG_A }),
    ).toStrictEqual({
      AND: [
        { organizationId: "0190a000-0000-7000-8000-00000000000a" },
        condition,
      ],
    });
  });

  test.prop([
    anyWrappings,
    fc.constantFrom<object>(
      { inviterId: undefined },
      { inviterId: {} },
      { AND: [] },
      { NOT: [] },
      { OR: [] },
      { inviterId: { notIn: [] } },
      { inviter: { is: {} } },
      { inviter: { members: { every: {} } } },
      { email: { mode: "insensitive" } },
      { email: { contains: "" } },
      { inviterId: new Holder(MAREK) },
    ),
  ])("is refused at any depth", (wrappings, hole) => {
    expect(
      thrownBy(() =>
        scopeWithOwn(() => wrapped(wrappings, hole)).where(marek, {
          organizationId: ORG_A,
        }),
      ),
    ).toMatchObject(NO_CONDITION);
  });

  test.prop([anyWrappings])(
    "does not mean a condition at any depth",
    (wrappings) => {
      const condition = wrapped(wrappings, { inviterId: MAREK });

      expect(
        scopeWithOwn(() => condition).where(marek, { organizationId: ORG_A })
          .AND[1],
      ).toStrictEqual(condition);
    },
  );

  test.prop([plainWrappings, allowedEmpty])(
    "does not mean an allowed empty value at any depth outside a negation",
    (wrappings, condition) => {
      const own = wrapped(wrappings, condition);

      expect(
        scopeWithOwn(() => own).where(marek, { organizationId: ORG_A }).AND[1],
      ).toStrictEqual(own);
    },
  );

  test.prop([plainWrappings, negation, plainWrappings, allowedEmpty])(
    "is an allowed empty value at any depth inside a negation",
    (inside, negated, outside, condition) => {
      expect(
        thrownBy(() =>
          scopeWithOwn(() =>
            wrapped([...inside, negated, ...outside], condition),
          ).where(marek, { organizationId: ORG_A }),
        ),
      ).toMatchObject(NO_CONDITION);
    },
  );
});

describe("filters for another organization than the one of the person", () => {
  it.each([
    ["a member", marek],
    ["an owner", anna],
    ["an administrator of the app", globalAdmin],
    ["service mode", support],
    [
      "a custom role that grants every record",
      { ...marek, memberRole: "auditor" },
    ],
  ])("are refused for %s, without the id", (_name, context) => {
    const error = thrownBy(() =>
      requestScope.where(context, { organizationId: ORG_B, status: "open" }),
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject(OTHER_ORGANIZATION);
    expect(String(error)).not.toContain(ORG_A);
    expect(String(error)).not.toContain(ORG_B);
  });

  it.each([
    ["a list with both organizations", { in: [ORG_A, ORG_B] }],
    ["no value", undefined],
  ])("are refused for %s in place of the id", (_name, organizationId) => {
    expect(
      thrownBy(() =>
        requestScope.where(anna, {
          organizationId: organizationId as unknown as string,
        }),
      ),
    ).toMatchObject(OTHER_ORGANIZATION);
  });
});

describe("assertVisible", () => {
  it.each([
    ["an own record", marek, REQUEST_2],
    ["a record of another person with the permission", anna, REQUEST_2],
    ["an administrator of the app", globalAdmin, REQUEST_1],
    ["service mode", support, REQUEST_1],
    [
      "a custom role that grants it",
      { ...marek, memberRole: "auditor" },
      REQUEST_1,
    ],
  ])("passes for %s", async (_name, context, id) => {
    await expect(
      requestScope.assertVisible(database, context, id),
    ).resolves.toBeUndefined();
    expect(store.queries).toHaveLength(1);
  });

  it.each([
    ["a record of another person", marek, REQUEST_1],
    ["an unknown record", marek, UNKNOWN_REQUEST],
    ["an unknown record, for an owner", anna, UNKNOWN_REQUEST],
    ["a record of another organization, for an owner", anna, REQUEST_3],
    [
      "a record of another organization, for an administrator of the app",
      globalAdmin,
      REQUEST_3,
    ],
    [
      "an own record in another organization",
      { ...marek, userId: CELINA },
      REQUEST_3,
    ],
  ])("answers not found for %s", async (_name, context, id) => {
    const error = await rejectionOf(() =>
      requestScope.assertVisible(database, context, id),
    );

    expect(error).toBeInstanceOf(DomainError);
    expect(error).toMatchObject(NOT_FOUND);
    expect(store.queries).toHaveLength(1);
  });

  it("reads nothing but the id", async () => {
    await requestScope.assertVisible(database, marek, REQUEST_2);

    expect(store.queries.map(({ select }) => select)).toStrictEqual([
      { id: true },
    ]);
  });

  it("holds the filters of the caller too", async () => {
    await expect(
      requestScope.assertVisible(database, marek, REQUEST_2, {
        status: "paid",
      }),
    ).resolves.toBeUndefined();
    expect(
      await rejectionOf(() =>
        requestScope.assertVisible(database, anna, REQUEST_2, {
          status: "open",
        }),
      ),
    ).toMatchObject(NOT_FOUND);
  });

  it.each([
    ["the id of an own record", marek, REQUEST_1, { id: REQUEST_2 }],
    ["the own user id", marek, REQUEST_1, { inviterId: MAREK }],
    ["the other person", marek, REQUEST_1, { inviterId: ANNA }],
    ["the other organization", anna, REQUEST_3, { organizationId: ORG_B }],
    ["another way to match", marek, REQUEST_1, { OR: [{ id: REQUEST_1 }] }],
  ])(
    "is not widened by a filter with %s",
    async (_name, context, id, filters) => {
      expect(
        await rejectionOf(() =>
          requestScope.assertVisible(database, context, id, filters),
        ),
      ).toMatchObject(NOT_FOUND);
    },
  );

  it.each([
    "",
    "1",
    "nope",
    "0190a000-0000-7000-8000-00000000000",
    " 0190a000-0000-7000-8000-000000000002",
    "0190a000-0000-7000-8000-000000000002; --",
    undefined,
    null,
    {},
    { not: "0190a000-0000-7000-8000-000000000099" },
  ])("answers not found for the id %j, without a query", async (id) => {
    const error = await rejectionOf(() =>
      requestScope.assertVisible(database, marek, id as string),
    );

    expect(error).toBeInstanceOf(DomainError);
    expect(error).toMatchObject(NOT_FOUND);
    expect(store.queries).toEqual([]);
  });

  test.prop([fc.string({ maxLength: 35 })])(
    "never asks the database about an id shorter than a UUID",
    async (id) => {
      store.queries = [];

      expect(
        await rejectionOf(() => requestScope.assertVisible(database, anna, id)),
      ).toMatchObject(NOT_FOUND);
      expect(store.queries).toEqual([]);
    },
  );

  it("passes on the error of the database", async () => {
    store.failure = new Error("the database is gone");

    expect(
      await rejectionOf(() =>
        requestScope.assertVisible(database, marek, REQUEST_2),
      ),
    ).toBe(store.failure);
  });
});

describe("the types of a data scope", () => {
  it("fit the queries of its model and refuse a scope without its rules", () => {
    const readings = {
      list: (db: typeof prisma, context: OrgContext) =>
        db.invitation.findMany({
          where: requestScope.where(context, { organizationId: ORG_A }),
        }),
      inTransaction: (db: typeof prisma, context: OrgContext) =>
        db.$transaction((tx) =>
          requestScope.assertVisible(tx, context, REQUEST_1),
        ),
      report: (db: typeof prisma) =>
        db.invitation.findMany({
          where: {
            organizationId: ORG_A,
            ...requestScope.every("nightly report"),
          },
        }),
      withoutOrganization: (context: OrgContext) =>
        // @ts-expect-error the filters must name organizationId
        requestScope.where(context, { status: "open" }),
      withUnknownColumn: (context: OrgContext) =>
        requestScope.where(context, {
          organizationId: ORG_A,
          // @ts-expect-error the model has no such column
          nope: 1,
        }),
      forAnApiKey: () =>
        // @ts-expect-error an API key is not a person
        requestScope.where(apiKey, { organizationId: ORG_A }),
      withoutOrganizationColumn: () =>
        defineDataScope({
          // @ts-expect-error the model has no organizationId
          model: "User",
          everyRecord: "requests.view-all",
          own: () => ({ id: MAREK }),
        }),
      withAsynchronousOwn: () =>
        defineDataScope({
          model: "Invitation",
          everyRecord: "requests.view-all",
          // @ts-expect-error own is synchronous
          own: async ({ userId }) => ({ inviterId: userId }),
        }),
    };

    expect(Object.keys(readings)).toHaveLength(8);
  });
});
