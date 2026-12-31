// @vitest-environment node
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/generated/prisma/client", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/generated/prisma/client")>();
  const { ARCHIVE_RUNTIME_MODELS, ARCHIVE_SCHEMA_TEXT } =
    await import("@/shared/lib/archive/__tests__/archive-data-model.fixture");
  class ClientWithArchivableModels extends original.PrismaClient {
    constructor(
      options: ConstructorParameters<typeof original.PrismaClient>[0],
    ) {
      super(options);
      const internals = this as unknown as {
        _runtimeDataModel: object;
        _engineConfig: object;
      };
      internals._runtimeDataModel = {
        models: ARCHIVE_RUNTIME_MODELS,
        enums: {},
        types: {},
      };
      internals._engineConfig = {
        ...internals._engineConfig,
        inlineSchema: ARCHIVE_SCHEMA_TEXT,
      };
    }
  }
  return { ...original, PrismaClient: ClientWithArchivableModels };
});

import { authPrisma, prisma } from "@/shared/lib/prisma";
import {
  runInOrganizationScope,
  runInRequestOrganization,
} from "@/shared/lib/tenant-scope";

type Operation = (args?: unknown) => Promise<unknown> & {
  contacts: (args?: unknown) => Promise<unknown>;
};
type Models = Record<"customer" | "deal", Record<string, Operation>>;

const sent: unknown[] = [];

function recording(client: unknown): Models {
  const { $extends } = client as {
    $extends: (extension: unknown) => unknown;
  };
  return $extends.call(client, {
    query: {
      $allModels: {
        $allOperations: async ({ args }: { args: unknown }) => {
          sent.push(args);
          return null;
        },
      },
    },
  }) as Models;
}

const app = recording(prisma);
const auth = recording(authPrisma);
const ORG_A = { organizationId: "org-a" };

async function sentBy(run: () => Promise<unknown>): Promise<unknown[]> {
  sent.length = 0;
  await run();
  return [...sent];
}

const inRequestOfA = <T>(run: () => Promise<T>) =>
  runInRequestOrganization(ORG_A, async () => await run());

afterAll(async () => {
  await prisma.$disconnect();
});

describe("prisma, the client of the app, with an archivable model", () => {
  it("sends the archive filter, also in lists inside a record", async () => {
    expect(
      await sentBy(() =>
        app.customer.findMany!({
          where: { organizationId: "org-a" },
          include: { contacts: true },
        }),
      ),
    ).toStrictEqual([
      {
        where: { organizationId: "org-a", archivedAt: null },
        include: { contacts: { where: { archivedAt: null } } },
      },
    ]);
  });

  it("sends it when the parts of the query are instances of classes", async () => {
    class Part {
      constructor(fields: object) {
        Object.assign(this, fields);
      }
    }

    expect(
      await sentBy(() =>
        app.customer.findMany!(
          new Part({
            where: new Part({
              organizationId: "org-a",
              contacts: new Part({ some: new Part({}) }),
            }),
            include: new Part({ contacts: new Part({ take: 5 }) }),
          }),
        ),
      ),
    ).toStrictEqual([
      {
        where: {
          organizationId: "org-a",
          contacts: { some: { archivedAt: null } },
          archivedAt: null,
        },
        include: { contacts: { where: { archivedAt: null }, take: 5 } },
      },
    ]);
  });

  it("sends it for a list read through the record", async () => {
    expect(
      await sentBy(() =>
        app.customer.findUnique!({
          where: { id: "c-1", organizationId: "org-a" },
        }).contacts(),
      ),
    ).toStrictEqual([
      {
        where: { id: "c-1", organizationId: "org-a", archivedAt: null },
        select: { contacts: { where: { archivedAt: null } } },
      },
    ]);
  });

  it("refuses a delete that does not mention archived rows and sends nothing", async () => {
    sent.length = 0;

    await expect(
      app.customer.deleteMany!({ where: { organizationId: "org-a" } }),
    ).rejects.toMatchObject({
      name: "ArchiveFilterError",
      model: "Customer",
      operation: "deleteMany",
    });
    expect(sent).toStrictEqual([]);
  });

  it("refuses a delete of a record that is not archivable when its condition is silent about archived rows", async () => {
    sent.length = 0;

    await expect(
      app.deal.deleteMany!({
        where: {
          organizationId: "org-a",
          customer: { contacts: { none: {} } },
        },
      }),
    ).rejects.toMatchObject({
      name: "ArchiveFilterError",
      model: "Deal",
      operation: "deleteMany",
      relation: "contacts",
      message:
        "Deal.deleteMany does not say what to do with archived rows of contacts. Add archivedAt to the condition on contacts: null, archivedOnly or anyArchiveState.",
    });
    expect(sent).toStrictEqual([]);
  });

  it("sends a filled query that stays in the organization of the request", async () => {
    expect(
      await inRequestOfA(() =>
        sentBy(() =>
          app.customer.findMany!({
            where: {
              organizationId: "org-a",
              contacts: { every: { organizationId: "org-a", name: "x" } },
            },
            include: { contacts: { where: { organizationId: "org-a" } } },
          }),
        ),
      ),
    ).toStrictEqual([
      {
        where: {
          organizationId: "org-a",
          contacts: {
            every: {
              OR: [
                { archivedAt: { not: null } },
                {
                  AND: [
                    { archivedAt: null },
                    { organizationId: "org-a", name: "x" },
                  ],
                },
              ],
            },
          },
          archivedAt: null,
        },
        include: {
          contacts: { where: { organizationId: "org-a", archivedAt: null } },
        },
      },
    ]);
  });

  it.each([
    ["a query", { where: { organizationId: "org-b" } }],
    [
      "a list inside a record",
      {
        where: { organizationId: "org-a" },
        include: { contacts: { where: { organizationId: "org-b" } } },
      },
    ],
    [
      "the condition of every",
      {
        where: {
          organizationId: "org-a",
          contacts: { every: { organizationId: "org-b" } },
        },
      },
    ],
    [
      "a list without an organization",
      { where: { organizationId: "org-a" }, include: { contacts: true } },
    ],
  ])(
    "refuses %s of another organization in a request, as without archive",
    async (_label, args) => {
      sent.length = 0;

      await expect(
        inRequestOfA(() => app.customer.findMany!(args)),
      ).rejects.toMatchObject({
        name: "TenantScopeError",
        model: "Customer",
        operation: "findMany",
      });
      expect(sent).toStrictEqual([]);
    },
  );

  it("refuses a query of another organization in a job, and filters its own", async () => {
    await expect(
      runInOrganizationScope("org-a", () =>
        app.customer.count!({ where: { organizationId: "org-b" } }),
      ),
    ).rejects.toMatchObject({ name: "TenantScopeError" });

    expect(
      await runInOrganizationScope("org-a", () =>
        sentBy(() =>
          app.customer.count!({ where: { organizationId: "org-a" } }),
        ),
      ),
    ).toStrictEqual([{ where: { organizationId: "org-a", archivedAt: null } }]);
  });
});

describe("authPrisma, the client of better-auth, with an archivable model", () => {
  it.each([
    [
      "findMany",
      { where: { organizationId: "org-a" }, include: { contacts: true } },
    ],
    ["count", { where: { organizationId: "org-a" } }],
    ["updateMany", { where: { organizationId: "org-a" }, data: { name: "x" } }],
    ["deleteMany", { where: { organizationId: "org-a" } }],
  ])("sends %s as it is written", async (operation, args) => {
    expect(await sentBy(() => auth.customer[operation]!(args))).toStrictEqual([
      args,
    ]);
  });
});
