import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => ({
  default: {
    ...(await import("./data-scope-fixture")).requestsConfig,
    security: { requestTenantGuard: "error" },
  },
}));
vi.mock("@/server-registry.generated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server-registry.generated")>()),
  gatoConfig: {
    ...(await import("./data-scope-fixture")).requestsConfig,
    security: { requestTenantGuard: "error" },
  },
}));
vi.mock("@/modules.data.generated", async () => {
  const { applyGatoConfig } = await import("@/shared/lib/modules/gato-config");
  const { requestsConfig, requestsModules } =
    await import("./data-scope-fixture");
  return { modules: applyGatoConfig(requestsModules, requestsConfig) };
});

import type { Prisma } from "@/generated/prisma/client";
import { createArchiveFilter } from "@/shared/lib/archive/archive-filter";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { defineDataScope, type PersonContext } from "../data-scope";
import type { OrgContext } from "../org-context";

const REQUEST_1 = "0190a000-0000-7000-8000-000000000001";
const REQUEST_2 = "0190a000-0000-7000-8000-000000000002";
const REQUEST_3 = "0190a000-0000-7000-8000-000000000003";
const REQUEST_4 = "0190a000-0000-7000-8000-000000000004";
const REQUEST_5 = "0190a000-0000-7000-8000-000000000005";
const UNKNOWN_REQUEST = "0190a000-0000-7000-8000-000000000099";

const NOT_FOUND = { name: "DomainError", code: "core.record-not-found" };
const NO_PERSON = {
  name: "DataScopeContextError",
  message:
    'The data scope of Invitation needs a person. A job or an API key uses every("<reason>").',
};

const requestScope = defineDataScope({
  model: "Invitation",
  everyRecord: "requests.view-all",
  own: ({ userId }) => ({ inviterId: userId }),
});

type RequestFilters = Omit<Prisma.InvitationWhereInput, "organizationId">;

let anna: OrgContext;
let marek: OrgContext;
let celina: OrgContext;
let globalAdmin: OrgContext;
let support: OrgContext;

function contextOf(
  userId: string,
  organizationId: string,
  role: Partial<OrgContext>,
): OrgContext {
  return {
    userId,
    organizationId,
    userRole: "user",
    orgRole: "member",
    memberRole: "member",
    serviceMode: false,
    impersonatedBy: null,
    timezone: "Europe/Warsaw",
    ...role,
  };
}

async function storeRequest(
  id: string,
  { userId, organizationId }: OrgContext,
  title: string,
  number: string,
): Promise<void> {
  await prisma.invitation.create({
    data: {
      id,
      organizationId,
      inviterId: userId,
      email: title,
      role: number,
      status: "open",
    },
  });
}

function listed(
  context: OrgContext,
  filters: RequestFilters = {},
  scope = requestScope,
): Promise<string[]> {
  const { organizationId } = context;
  return runInRequestOrganization(context, async () => {
    const rows = await prisma.invitation.findMany({
      where: scope.where(context, { organizationId, ...filters }),
      orderBy: { id: "asc" },
      select: { id: true },
    });
    return rows.map(({ id }) => id);
  });
}

function opened(
  context: OrgContext,
  id: string,
  filters?: Prisma.InvitationWhereInput,
): Promise<void> {
  return runInRequestOrganization(context, async () =>
    requestScope.assertVisible(prisma, context, id, filters),
  );
}

beforeEach(async () => {
  await resetDatabase();
  const { id: annaId } = await createUser({ email: "anna@a.example" });
  const { id: marekId } = await createUser({ email: "marek@a.example" });
  const { id: celinaId } = await createUser({ email: "celina@b.example" });
  const { id: adminId } = await createUser({
    email: "admin@app.example",
    role: "admin",
  });
  const { id: supportId } = await createUser({
    email: "support@app.example",
    role: "superadmin",
  });
  const createdAt = new Date("2026-01-01T00:00:00.000Z");
  const { id: orgA } = await createOrganization({
    name: "Org A",
    createdAt,
    members: [
      { userId: annaId, role: "owner" },
      { userId: marekId, role: "member" },
      { userId: adminId, role: "member" },
    ],
  });
  const { id: orgB } = await createOrganization({
    name: "Org B",
    createdAt,
    members: [{ userId: celinaId, role: "owner" }],
  });
  anna = contextOf(annaId, orgA, { orgRole: "owner", memberRole: "owner" });
  marek = contextOf(marekId, orgA, {});
  celina = contextOf(celinaId, orgB, { orgRole: "owner", memberRole: "owner" });
  globalAdmin = contextOf(adminId, orgA, { userRole: "admin" });
  support = contextOf(supportId, orgA, {
    userRole: "superadmin",
    orgRole: "owner",
    memberRole: "owner",
    serviceMode: true,
  });
  await storeRequest(REQUEST_1, anna, "x", "1");
  await storeRequest(REQUEST_2, marek, "y", "2");
  await storeRequest(REQUEST_3, celina, "x", "3");
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the list of requests", () => {
  it("has for a member the own requests only", async () => {
    expect(await listed(marek)).toEqual([REQUEST_2]);
  });

  it("has for the owner of an organization all of its requests and no others", async () => {
    expect(await listed(anna)).toEqual([REQUEST_1, REQUEST_2]);
    expect(await listed(celina)).toEqual([REQUEST_3]);
  });

  it("has every request of the organization in service mode and for an administrator of the app", async () => {
    expect(await listed(support)).toEqual([REQUEST_1, REQUEST_2]);
    expect(await listed(globalAdmin)).toEqual([REQUEST_1, REQUEST_2]);
  });

  it("does not follow a person into another organization", async () => {
    const marekInB = { ...marek, organizationId: celina.organizationId };
    await storeRequest(REQUEST_4, marekInB, "z", "4");

    expect(await listed(marek)).toEqual([REQUEST_2]);
    expect(await listed(marekInB)).toEqual([REQUEST_4]);
  });

  it("is not widened by a search", async () => {
    const search = { OR: [{ email: "x" }, { role: "1" }] };

    expect(await listed(marek, search)).toEqual([]);
    expect(await listed(anna, search)).toEqual([REQUEST_1]);
  });

  it("is not widened by a filter for the requests of another person", async () => {
    expect(await listed(marek, { inviterId: anna.userId })).toEqual([]);
    expect(await listed(anna, { inviterId: marek.userId })).toEqual([
      REQUEST_2,
    ]);
  });

  it("is refused for the id of another organization", async () => {
    const { organizationId } = celina;

    await expect(
      runInRequestOrganization(anna, async () =>
        prisma.invitation.findMany({
          where: requestScope.where(anna, { organizationId }),
        }),
      ),
    ).rejects.toMatchObject({
      name: "DataScopeOrganizationError",
      message:
        "The filters of the data scope of Invitation name another organization.",
    });
  });

  it("counts for a member the own requests only", async () => {
    const count = (context: OrgContext) =>
      runInRequestOrganization(context, async () =>
        prisma.invitation.count({
          where: requestScope.where(context, {
            organizationId: context.organizationId,
          }),
        }),
      );

    expect(await count(marek)).toBe(1);
    expect(await count(anna)).toBe(2);
    expect(await count(celina)).toBe(1);
  });
});

describe("the own requests with an OR", () => {
  const sharedScope = defineDataScope({
    model: "Invitation",
    everyRecord: "requests.view-all",
    own: ({ userId }) => ({
      OR: [{ inviterId: userId }, { status: "shared" }],
    }),
  });

  beforeEach(async () => {
    await storeRequest(REQUEST_4, anna, "shared by anna", "4");
    await prisma.invitation.updateMany({
      where: { id: REQUEST_4, organizationId: anna.organizationId },
      data: { status: "shared" },
    });
  });

  it("are the ones that fit one of its conditions", async () => {
    expect(await listed(marek, {}, sharedScope)).toEqual([
      REQUEST_2,
      REQUEST_4,
    ]);
  });

  it("hold together with the OR of a search", async () => {
    const search = (...titles: string[]) => ({
      OR: titles.map((email) => ({ email })),
    });

    expect(await listed(marek, search("x", "y"), sharedScope)).toEqual([
      REQUEST_2,
    ]);
    expect(
      await listed(marek, search("x", "shared by anna"), sharedScope),
    ).toEqual([REQUEST_4]);
    expect(await listed(marek, search("x"), sharedScope)).toEqual([]);
  });
});

describe("the own requests of a person without a team", () => {
  const NO_CONDITION = {
    name: "DataScopeConditionError",
    message: "own of the data scope of Invitation returned no condition.",
  };
  const teamsScope = defineDataScope({
    model: "Invitation",
    everyRecord: "requests.view-all",
    own: () => ({ OR: [] }),
  });

  it("are an error for an empty OR and never every request of the organization", async () => {
    await expect(listed(marek, {}, teamsScope)).rejects.toMatchObject(
      NO_CONDITION,
    );
    await expect(
      runInRequestOrganization(marek, async () =>
        teamsScope.assertVisible(prisma, marek, REQUEST_1),
      ),
    ).rejects.toMatchObject(NO_CONDITION);
  });

  it("are none for an empty list of teams", async () => {
    const listScope = defineDataScope({
      model: "Invitation",
      everyRecord: "requests.view-all",
      own: () => ({ role: { in: [] } }),
    });

    expect(await listed(marek, {}, listScope)).toEqual([]);
  });
});

describe("the own requests with a condition that Prisma drops", () => {
  class Holder {
    constructor(public inviterId?: string) {}
  }

  it.each([
    ["only a mode", { email: { mode: "insensitive" } }],
    ["an empty text", { email: { endsWith: "" } }],
    ["an instance of a class without its value", { AND: [new Holder()] }],
  ] as [string, Prisma.InvitationWhereInput][])(
    "are an error for %s and never the requests of another person",
    async (_name, condition) => {
      const droppedScope = defineDataScope({
        model: "Invitation",
        everyRecord: "requests.view-all",
        own: () => condition,
      });
      const noCondition = {
        name: "DataScopeConditionError",
        message: "own of the data scope of Invitation returned no condition.",
      };

      await expect(listed(marek, {}, droppedScope)).rejects.toMatchObject(
        noCondition,
      );
      await expect(
        runInRequestOrganization(marek, async () =>
          droppedScope.assertVisible(prisma, marek, REQUEST_1),
        ),
      ).rejects.toMatchObject(noCondition);
    },
  );

  it("may compare two columns", async () => {
    const columnScope = defineDataScope({
      model: "Invitation",
      everyRecord: "requests.view-all",
      own: () => ({ email: { equals: prisma.invitation.fields.role } }),
    });
    await storeRequest(REQUEST_4, anna, "same", "same");

    expect(await listed(marek, {}, columnScope)).toEqual([REQUEST_4]);
  });
});

describe("the own requests through a relation", () => {
  const teamScope = defineDataScope({
    model: "Invitation",
    everyRecord: "requests.view-all",
    own: ({ userId, organizationId }) => ({
      inviter: {
        members: {
          some: { organizationId, OR: [{ userId }, { role: "trainee" }] },
        },
      },
    }),
  });

  beforeEach(async () => {
    const { id: ola } = await createUser({ email: "ola@a.example" });
    const { id: piotr } = await createUser({ email: "piotr@a.example" });
    await prisma.member.createMany({
      data: [
        { userId: ola, organizationId: anna.organizationId, role: "trainee" },
        { userId: piotr, organizationId: anna.organizationId, role: "member" },
        {
          userId: piotr,
          organizationId: celina.organizationId,
          role: "trainee",
        },
      ],
    });
    await storeRequest(REQUEST_4, { ...marek, userId: ola }, "of ola", "4");
    await storeRequest(REQUEST_5, { ...marek, userId: piotr }, "of piotr", "5");
  });

  it("are the ones of the person and of the trainees of this organization", async () => {
    expect(await listed(marek, {}, teamScope)).toEqual([REQUEST_2, REQUEST_4]);
  });

  it("are not asked for a person who may see every request", async () => {
    expect(await listed(anna, {}, teamScope)).toEqual([
      REQUEST_1,
      REQUEST_2,
      REQUEST_4,
      REQUEST_5,
    ]);
  });

  it("decide about one request too", async () => {
    const open = (id: string) =>
      runInRequestOrganization(marek, async () =>
        teamScope.assertVisible(prisma, marek, id),
      );

    await expect(open(REQUEST_4)).resolves.toBeUndefined();
    await expect(open(REQUEST_5)).rejects.toMatchObject(NOT_FOUND);
  });
});

describe("one request", () => {
  it("is visible to the person who made it and to one who may see every request", async () => {
    await expect(opened(marek, REQUEST_2)).resolves.toBeUndefined();
    await expect(opened(anna, REQUEST_2)).resolves.toBeUndefined();
    await expect(opened(support, REQUEST_1)).resolves.toBeUndefined();
    await expect(opened(globalAdmin, REQUEST_1)).resolves.toBeUndefined();
  });

  it("of another person is not found, like an unknown one", async () => {
    await expect(opened(marek, REQUEST_1)).rejects.toMatchObject(NOT_FOUND);
    await expect(opened(marek, UNKNOWN_REQUEST)).rejects.toMatchObject(
      NOT_FOUND,
    );
  });

  it("of another organization is not found, whatever the role", async () => {
    await expect(opened(anna, REQUEST_3)).rejects.toMatchObject(NOT_FOUND);
    await expect(opened(support, REQUEST_3)).rejects.toMatchObject(NOT_FOUND);
    await expect(opened(globalAdmin, REQUEST_3)).rejects.toMatchObject(
      NOT_FOUND,
    );
  });

  it("is not found when a filter of the caller does not fit", async () => {
    await expect(
      opened(marek, REQUEST_2, { status: "open" }),
    ).resolves.toBeUndefined();
    await expect(
      opened(marek, REQUEST_2, { status: "closed" }),
    ).rejects.toMatchObject(NOT_FOUND);
    await expect(
      opened(marek, REQUEST_1, { id: REQUEST_2 }),
    ).rejects.toMatchObject(NOT_FOUND);
  });

  it("is read in the transaction of the caller", async () => {
    await runInRequestOrganization(marek, async () => {
      await prisma.$transaction(async (tx) => {
        await tx.invitation.create({
          data: {
            id: REQUEST_4,
            organizationId: marek.organizationId,
            inviterId: marek.userId,
            email: "not committed",
            role: "4",
          },
        });
        await expect(
          requestScope.assertVisible(tx, marek, REQUEST_4),
        ).resolves.toBeUndefined();
      });
    });
  });
});

describe("a caller without a person", () => {
  it.each([
    ["an API key", { apiKeyId: "0190a000-0000-7000-8000-0000000000c1" }],
    ["a scheduled job", { jobId: "nightly-report" }],
  ])("gets an error and no list for %s", async (_name, caller) => {
    const { organizationId } = anna;
    const context = {
      ...caller,
      organizationId,
    } as unknown as OrgContext & PersonContext;

    await expect(listed(context)).rejects.toMatchObject(NO_PERSON);
    await expect(opened(context, REQUEST_1)).rejects.toMatchObject(NO_PERSON);
  });

  it("reads every request of the organization with a reason", async () => {
    const { organizationId } = anna;

    const rows = await runInRequestOrganization(anna, async () =>
      prisma.invitation.findMany({
        where: { organizationId, ...requestScope.every("nightly report") },
        orderBy: { id: "asc" },
        select: { id: true },
      }),
    );

    expect(rows).toEqual([{ id: REQUEST_1 }, { id: REQUEST_2 }]);
  });
});

const archiveFilter = createArchiveFilter({
  Request: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "organizationId", kind: "scalar", type: "String" },
      {
        name: "archivedAt",
        kind: "scalar",
        type: "DateTime",
        isOptional: true,
      },
      {
        name: "archivedById",
        kind: "scalar",
        type: "String",
        isOptional: true,
      },
    ],
  },
});

function withStoredColumn(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(withStoredColumn);
  }
  if (typeof value !== "object" || value === null || value instanceof Date) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [
      key === "archivedAt" ? "expiresAt" : key,
      withStoredColumn(inner),
    ]),
  );
}

// WHY: no core model can be archived, so an invitation plays an archivable Request. The real
// archive filter reads the query of the scope, then archivedAt is renamed to expiresAt.
const archivePrisma = prisma.$extends({
  query: {
    invitation: {
      async $allOperations({ operation, args, query }) {
        return query(
          withStoredColumn(
            archiveFilter.apply("Request", operation, args),
          ) as typeof args,
        );
      },
    },
  },
}) as unknown as typeof prisma;

describe("an archived request", () => {
  const archivedOnly = {
    archivedAt: { not: null },
  } as unknown as RequestFilters;

  function archivedList(
    context: OrgContext,
    filters: RequestFilters = {},
  ): Promise<string[]> {
    const { organizationId } = context;
    return runInRequestOrganization(context, async () => {
      const rows = await archivePrisma.invitation.findMany({
        where: requestScope.where(context, { organizationId, ...filters }),
        orderBy: { id: "asc" },
        select: { id: true },
      });
      return rows.map(({ id }) => id);
    });
  }

  function openArchived(
    context: OrgContext,
    id: string,
    filters?: Prisma.InvitationWhereInput,
  ): Promise<void> {
    return runInRequestOrganization(context, async () =>
      requestScope.assertVisible(archivePrisma, context, id, filters),
    );
  }

  beforeEach(async () => {
    await storeRequest(REQUEST_4, anna, "archived by anna", "4");
    await storeRequest(REQUEST_5, marek, "archived by marek", "5");
    await prisma.invitation.updateMany({
      where: {
        id: { in: [REQUEST_4, REQUEST_5] },
        organizationId: anna.organizationId,
      },
      data: { expiresAt: new Date("2026-12-01T10:00:00.000Z") },
    });
  });

  it("is not in the list", async () => {
    expect(await archivedList(marek)).toEqual([REQUEST_2]);
    expect(await archivedList(anna)).toEqual([REQUEST_1, REQUEST_2]);
  });

  it("is in the list of archived requests of the person who made it", async () => {
    expect(await archivedList(marek, archivedOnly)).toEqual([REQUEST_5]);
    expect(await archivedList(anna, archivedOnly)).toEqual([
      REQUEST_4,
      REQUEST_5,
    ]);
  });

  it("is found by its id only when the caller asks for archived ones", async () => {
    await expect(openArchived(marek, REQUEST_5)).rejects.toMatchObject(
      NOT_FOUND,
    );
    await expect(
      openArchived(marek, REQUEST_5, archivedOnly),
    ).resolves.toBeUndefined();
  });

  it("of another person is never found by its id", async () => {
    await expect(
      openArchived(marek, REQUEST_4, archivedOnly),
    ).rejects.toMatchObject(NOT_FOUND);
    await expect(openArchived(marek, REQUEST_4)).rejects.toMatchObject(
      NOT_FOUND,
    );
  });
});
