// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { fc, test } from "@fast-check/vitest";

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { runInRequestOrganization } from "../request-organization";
import {
  TenantScopeError,
  isModelQueryWithinOrganization,
} from "../tenant-scope";
import {
  guardTenantQuery,
  tenantScopeExtension,
} from "../tenant-scope-extension";
import type { ScopeDataModel } from "../tenant-scope";
import { hooksOf } from "./extension-hooks.fixture";
import {
  REQUEST_DATA_MODEL,
  REQUEST_SCHEMA_TEXT,
  UNREAD_DATA_MODEL,
} from "./request-data-model.fixture";

const OUTSIDE_REQUEST =
  " is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).";

const TODAY_SCOPED_MODELS = ["Customer", "Invoice"];

async function ask(
  model: string,
  operation: string,
  args: unknown,
  dataModel: ScopeDataModel = REQUEST_DATA_MODEL,
) {
  const query = vi.fn<(args: unknown) => Promise<unknown>>(async () => "rows");
  const outcome = await runInRequestOrganization(
    { organizationId: "org-a" },
    () =>
      guardTenantQuery(
        { model, operation, args, query },
        (name) => TODAY_SCOPED_MODELS.includes(name),
        undefined,
        dataModel,
      ),
  ).catch((error: unknown) => error);
  return { outcome, query };
}

async function expectRuns(model: string, operation: string, args: unknown) {
  const { outcome, query } = await ask(model, operation, args);
  expect(outcome).toBe("rows");
  expect(query).toHaveBeenCalledTimes(1);
  expect(query.mock.calls[0]?.[0]).toBe(args);
}

async function expectRefused(
  model: string,
  operation: string,
  args: unknown,
  message: unknown = expect.stringContaining(OUTSIDE_REQUEST),
) {
  const { outcome, query } = await ask(model, operation, args);
  expect(outcome).toBeInstanceOf(TenantScopeError);
  expect(outcome).toMatchObject({ model, operation, message });
  expect(query).not.toHaveBeenCalled();
}

describe("the organization filter of a query in a request scope", () => {
  it("runs invoice.findMany of the scope's organization", async () => {
    await expectRuns("Invoice", "findMany", {
      where: { organizationId: "org-a" },
    });
  });

  it("refuses invoice.findMany of another organization with the request text", async () => {
    await expectRefused(
      "Invoice",
      "findMany",
      { where: { organizationId: "org-b" } },
      "invoice.findMany is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).",
    );
  });

  it.each([
    [
      "findMany",
      {},
      "Query Invoice.findMany has no organizationId filter. Add an organization filter or use withoutTenantScope(reason, …).",
    ],
    [
      "delete",
      { where: { id: "i-1" } },
      "Query Invoice.delete has no organizationId filter. Add an organization filter or use withoutTenantScope(reason, …).",
    ],
    [
      "create",
      { data: { number: "1" } },
      "Query Invoice.create has no organizationId filter. Add an organization filter or use withoutTenantScope(reason, …).",
    ],
  ])(
    "keeps today's text for invoice.%s without a filter",
    async (operation, args, message) => {
      await expectRefused("Invoice", operation, args, message);
    },
  );

  it("refuses invoice.create for another organization", async () => {
    await expectRefused(
      "Invoice",
      "create",
      { data: { organizationId: "org-b", number: "1" } },
      "invoice.create is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).",
    );
  });

  it.each(["createMany", "createManyAndReturn"])(
    "refuses invoice.%s when one row belongs to another organization",
    async (operation) => {
      await expectRefused("Invoice", operation, {
        data: [{ organizationId: "org-a" }, { organizationId: "org-b" }],
      });
    },
  );

  it("refuses a move of an own invoice to another organization", async () => {
    await expectRefused("Invoice", "update", {
      where: { id: "i-1", organizationId: "org-a" },
      data: { organizationId: "org-b" },
    });
  });

  it.each([
    ["create", { data: { organizationId: "org-a" } }],
    ["createMany", { data: [{ organizationId: "org-a" }] }],
    [
      "update",
      { where: { id: "i-1", organizationId: "org-a" }, data: { number: "2" } },
    ],
    ["deleteMany", { where: { organizationId: "org-a" } }],
  ])("runs invoice.%s of the scope's organization", async (operation, args) => {
    await expectRuns("Invoice", operation, args);
  });

  it("refuses even an own query when the client gives no data model", async () => {
    const query = vi.fn(async () => []);

    await expect(
      runInRequestOrganization({ organizationId: "org-a" }, () =>
        guardTenantQuery(
          {
            model: "Invoice",
            operation: "findMany",
            args: { where: { organizationId: "org-a" } },
            query,
          },
          () => true,
        ),
      ),
    ).rejects.toBeInstanceOf(TenantScopeError);
    expect(query).not.toHaveBeenCalled();
  });
});

describe("relations read in a request scope", () => {
  const own = { organizationId: "org-a" };

  it.each([
    ["include customer", { include: { customer: true } }],
    ["select customer", { select: { customer: { select: { name: true } } } }],
    [
      "include customer with its own invoices",
      {
        include: {
          customer: {
            include: { invoices: { where: { organizationId: "org-a" } } },
          },
        },
      },
    ],
    [
      "include customer with the organization",
      { include: { customer: { include: { organization: true } } } },
    ],
    ["include lines", { include: { lines: true } }],
  ])("runs invoice.findMany with %s", async (_label, projection) => {
    await expectRuns("Invoice", "findMany", { where: own, ...projection });
  });

  it.each([
    [
      "all invoices of the customer",
      { include: { customer: { include: { invoices: true } } } },
    ],
    [
      "the customer's invoices of another organization",
      {
        include: {
          customer: {
            include: { invoices: { where: { organizationId: "org-b" } } },
          },
        },
      },
    ],
    [
      "selected invoices of the customer",
      { select: { customer: { select: { invoices: true } } } },
    ],
    [
      "a count of all invoices of the customer",
      {
        include: {
          customer: { select: { _count: { select: { invoices: true } } } },
        },
      },
    ],
    [
      "a line that reaches back to its invoice",
      { include: { lines: { include: { invoice: true } } } },
    ],
  ])("refuses invoice.findMany with %s", async (_label, projection) => {
    await expectRefused("Invoice", "findMany", { where: own, ...projection });
  });

  it("refuses customer.findMany with all invoices", async () => {
    await expectRefused("Customer", "findMany", {
      where: own,
      include: { invoices: true },
    });
  });

  it("refuses customer.create that returns all invoices", async () => {
    await expectRefused("Customer", "create", {
      data: { organizationId: "org-a", name: "Acme" },
      include: { invoices: true },
    });
  });

  it("refuses a relation whose cardinality is unknown", async () => {
    const { outcome, query } = await ask(
      "Invoice",
      "findMany",
      { where: own, include: { customer: true } },
      UNREAD_DATA_MODEL,
    );

    expect(outcome).toBeInstanceOf(TenantScopeError);
    expect(query).not.toHaveBeenCalled();
  });

  it("runs invoiceLine.findMany filtered by its invoice's organization", async () => {
    await expectRuns("InvoiceLine", "findMany", {
      where: { invoice: { organizationId: "org-a" } },
    });
  });

  it("refuses invoiceLine.findMany that includes the invoice", async () => {
    await expectRefused("InvoiceLine", "findMany", {
      where: { invoice: { organizationId: "org-a" } },
      include: { invoice: true },
    });
  });

  it("keeps a connect to a customer without its organization refused", async () => {
    await expectRefused("Invoice", "create", {
      data: { organizationId: "org-a", customer: { connect: { id: "c-1" } } },
    });
    await expectRuns("Invoice", "create", {
      data: {
        organizationId: "org-a",
        customer: { connect: { id: "c-1", organizationId: "org-a" } },
      },
    });
  });
});

describe("the extension reads the cardinality from the client's schema text", () => {
  const args = {
    where: { organizationId: "org-a" },
    include: { customer: true },
  };

  function findInvoices(inlineSchema: string, query: () => Promise<unknown>) {
    return runInRequestOrganization({ organizationId: "org-a" }, () =>
      hooksOf(tenantScopeExtension, inlineSchema).$allModels.$allOperations({
        model: "Invoice",
        operation: "findMany",
        args,
        query,
      }),
    );
  }

  it("runs a to-one include", async () => {
    await expect(
      findInvoices(REQUEST_SCHEMA_TEXT, async () => "rows"),
    ).resolves.toBe("rows");
  });

  it.each([
    [
      "before",
      "model Invoice {\n  /*\n  customer Customer[]\n  */\n  customer Customer?\n}\n",
    ],
    [
      "after",
      "model Invoice {\n  customer Customer?\n  /*\n  customer Customer[]\n  */\n}\n",
    ],
  ])(
    "runs the same include when a block comment %s the field declares a list",
    async (_label, inlineSchema) => {
      const query = vi.fn(async () => "rows");

      await expect(findInvoices(inlineSchema, query)).resolves.toBe("rows");
      expect(query).toHaveBeenCalledTimes(1);
    },
  );

  it("refuses the same include when the schema text does not name the relation", async () => {
    const query = vi.fn(async () => "rows");

    await expect(
      findInvoices("model Invoice {\n  id String @id\n}\n", query),
    ).rejects.toMatchObject({
      name: "TenantScopeError",
      message:
        "invoice.findMany is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).",
    });
    expect(query).not.toHaveBeenCalled();
  });
});

describe("accounts, members and invitations in a request scope", () => {
  it.each([
    ["User", "update", { where: { id: "u-1" }, data: { name: "X" } }],
    ["Session", "deleteMany", { where: { userId: "u-1" } }],
    ["Account", "create", { data: { userId: "u-1" } }],
    [
      "User",
      "create",
      { data: { name: "X", accounts: { create: { providerId: "p" } } } },
    ],
    [
      "User",
      "update",
      {
        where: { id: "u-1" },
        data: { members: { deleteMany: { organizationId: "org-a" } } },
      },
    ],
    [
      "User",
      "findUnique",
      {
        where: { id: "u-1" },
        include: { members: { where: { organizationId: "org-a" } } },
      },
    ],
    [
      "Member",
      "findMany",
      { where: { userId: "u-1", organizationId: "org-a" } },
    ],
    ["Invitation", "delete", { where: { id: "i-1", organizationId: "org-a" } }],
    [
      "Member",
      "findMany",
      { where: { organizationId: "org-a" }, include: { user: true } },
    ],
  ])("runs %s.%s with %j", async (model, operation, args) => {
    await expectRuns(model, operation, args);
  });

  it.each([
    [
      "User",
      "update",
      {
        where: { id: "u-1" },
        data: {
          members: { create: { organizationId: "org-b", role: "member" } },
        },
      },
    ],
    [
      "User",
      "update",
      { where: { id: "u-1" }, data: { members: { deleteMany: {} } } },
    ],
    [
      "User",
      "create",
      { data: { members: { create: { organizationId: "org-b" } } } },
    ],
    [
      "Account",
      "update",
      {
        where: { id: "a-1" },
        data: { user: { update: { members: { deleteMany: {} } } } },
      },
    ],
    [
      "Session",
      "update",
      {
        where: { id: "s-1" },
        data: { userId: "u-1" },
        include: { user: { include: { members: true } } },
      },
    ],
    [
      "Invitation",
      "update",
      {
        where: { id: "i-1", organizationId: "org-a" },
        data: { inviter: { update: { members: { deleteMany: {} } } } },
      },
    ],
    [
      "User",
      "findUnique",
      { where: { id: "u-1" }, include: { members: true } },
    ],
    [
      "User",
      "findUnique",
      {
        where: { id: "u-1" },
        select: { _count: { select: { members: true } } },
      },
    ],
    [
      "Member",
      "findMany",
      {
        where: { organizationId: "org-a" },
        include: { user: { include: { members: true } } },
      },
    ],
    ["Member", "findMany", { where: { organizationId: "org-b" } }],
  ])("refuses %s.%s with %j", async (model, operation, args) => {
    await expectRefused(model, operation, args);
  });

  it("refuses member.findMany by user with the request text", async () => {
    await expectRefused(
      "Member",
      "findMany",
      { where: { userId: "u-1" } },
      "member.findMany is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).",
    );
  });

  it("refuses invitation.delete by id with the request text", async () => {
    await expectRefused(
      "Invitation",
      "delete",
      { where: { id: "i-1" } },
      "invitation.delete is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).",
    );
  });
});

describe("relation filters next to the scope's organization", () => {
  it.each([
    { customer: { organizationId: "org-b" } },
    { customer: { is: { organizationId: "org-b" } } },
    { customer: { isNot: { organizationId: "org-b" } } },
    { AND: [{ customer: { organizationId: "org-b" } }] },
    { AND: { customer: { organizationId: "org-b" } } },
    { OR: [{ customer: { organizationId: "org-b" } }] },
    { OR: [{ number: "1" }, { customer: { organizationId: "org-b" } }] },
    { NOT: { customer: { organizationId: "org-b" } } },
    { NOT: [{ customer: { organizationId: "org-b" } }] },
    { customer: { organizationId: { not: "org-a" } } },
    { customer: { organizationId: { in: ["org-a", "org-b"] } } },
    { customer: { organizationId: { notIn: ["org-a"] } } },
    { customer: { AND: [{ organizationId: "org-b" }] } },
    {
      customer: {
        OR: [{ organizationId: "org-a" }, { organizationId: "org-b" }],
      },
    },
    { customer: { NOT: { organizationId: "org-b" } } },
    { customer: { invoices: { some: { organizationId: "org-b" } } } },
    { customer: { invoices: { every: { organizationId: "org-b" } } } },
    { customer: { invoices: { none: { organizationId: "org-b" } } } },
    { lines: { some: { invoice: { organizationId: "org-b" } } } },
    { organization: { id: "org-b" } },
    { organization: { is: { id: "org-b" } } },
    { organization: { id: { not: "org-a" } } },
    { customer: { organization: { id: "org-b" } } },
    { organization: { members: { some: { organizationId: "org-b" } } } },
  ])("refuses invoice.findMany with %j", async (filter) => {
    await expectRefused("Invoice", "findMany", {
      where: { organizationId: "org-a", ...filter },
    });
  });

  it.each([
    { customer: { organizationId: "org-a" } },
    { customer: { organizationId: { in: ["org-a"] } } },
    { customer: { name: "Acme" } },
    { customer: { is: null } },
    { customer: null },
    { customer: { isNot: null } },
    { organization: { id: "org-a" } },
    { organization: { name: "Acme" } },
    { NOT: { customer: { name: "Acme" } } },
    { lines: { some: {} } },
    { customer: { invoices: { some: { organizationId: "org-a" } } } },
  ])("runs invoice.findMany with %j", async (filter) => {
    await expectRuns("Invoice", "findMany", {
      where: { organizationId: "org-a", ...filter },
    });
  });

  it.each([
    [
      "Member",
      "findMany",
      {
        where: {
          organizationId: "org-a",
          user: { members: { some: { organizationId: "org-b" } } },
        },
      },
    ],
    [
      "InvoiceLine",
      "findMany",
      { where: { invoice: { organizationId: "org-b" } } },
    ],
    [
      "InvoiceLine",
      "deleteMany",
      { where: { OR: [{ invoice: { organizationId: "org-b" } }] } },
    ],
    [
      "User",
      "findMany",
      { where: { members: { some: { organizationId: "org-b" } } } },
    ],
    [
      "Session",
      "deleteMany",
      { where: { user: { members: { some: { organizationId: "org-b" } } } } },
    ],
    [
      "Organization",
      "findMany",
      {
        where: {
          id: "org-a",
          members: { some: { organizationId: "org-b" } },
        },
      },
    ],
  ])("refuses %s.%s with %j", async (model, operation, args) => {
    await expectRefused(model, operation, args);
  });

  it.each(["count", "updateMany", "deleteMany", "groupBy", "aggregate"])(
    "refuses invoice.%s through a customer of another organization",
    async (operation) => {
      await expectRefused("Invoice", operation, {
        where: {
          organizationId: "org-a",
          customer: { organizationId: "org-b" },
        },
      });
    },
  );

  describe.each([
    ["another organization", { organizationId: "org-b" }],
    ["a negated own organization", { NOT: { organizationId: "org-a" } }],
    ["isNot the own organization", { isNot: { organizationId: "org-a" } }],
  ])("that name %s", (_label, customer) => {
    const filter = { organizationId: "org-a", customer };

    it.each([
      ["include", { include: { invoices: { where: filter } } }],
      ["select", { select: { invoices: { where: filter } } }],
      [
        "_count",
        {
          select: {
            _count: { select: { invoices: { where: filter } } },
          },
        },
      ],
    ])(
      "refuses a relation filter inside a nested %s",
      async (_label, projection) => {
        await expectRefused("Customer", "findMany", {
          where: { organizationId: "org-a" },
          ...projection,
        });
      },
    );

    it.each([
      ["updateMany", { updateMany: { where: filter, data: {} } }],
      ["update", { update: { where: filter, data: {} } }],
      ["deleteMany", { deleteMany: filter }],
      ["delete", { delete: filter }],
      ["connect", { connect: filter }],
      ["disconnect", { disconnect: filter }],
      ["set", { set: [filter] }],
      [
        "upsert",
        {
          upsert: {
            where: filter,
            create: { organizationId: "org-a" },
            update: {},
          },
        },
      ],
      [
        "connectOrCreate",
        {
          connectOrCreate: {
            where: filter,
            create: { organizationId: "org-a" },
          },
        },
      ],
    ])(
      "refuses a relation filter inside a nested %s",
      async (_operation, invoices) => {
        await expectRefused("Customer", "update", {
          where: { id: "c-1", organizationId: "org-a" },
          data: { invoices },
        });
      },
    );
  });
});

describe("filters whose fields need the data model", () => {
  it("runs a filter object on a scalar field", async () => {
    await expectRuns("Invoice", "findMany", {
      where: { organizationId: "org-a", number: { in: ["1"] } },
    });
  });

  it("refuses a filter through a relation to a model the client does not know", async () => {
    const { outcome, query } = await ask(
      "Invoice",
      "findMany",
      { where: { organizationId: "org-a", ghost: { id: "g-1" } } },
      {
        ...REQUEST_DATA_MODEL,
        Invoice: {
          fields: [
            { name: "id", kind: "scalar", type: "String" },
            { name: "organizationId", kind: "scalar", type: "String" },
            { name: "ghost", kind: "object", type: "Ghost", isList: false },
          ],
        },
      },
    );

    expect(outcome).toMatchObject({
      name: "TenantScopeError",
      message:
        "invoice.findMany is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).",
    });
    expect(query).not.toHaveBeenCalled();
  });

  it("refuses a connect of the own organization that filters by members of another one", async () => {
    await expectRefused("Invoice", "update", {
      where: { id: "i-1", organizationId: "org-a" },
      data: {
        organization: {
          connect: {
            id: "org-a",
            members: { some: { organizationId: "org-b" } },
          },
        },
      },
    });
  });
});

describe("a negated relation filter on the scope's own organization", () => {
  it.each([
    { customer: { NOT: { organizationId: "org-a" } } },
    { customer: { NOT: [{ organizationId: "org-a" }] } },
    { customer: { isNot: { organizationId: "org-a" } } },
    { customer: { is: { NOT: { organizationId: "org-a" } } } },
    { customer: { NOT: { organizationId: { in: ["org-a"] } } } },
    { NOT: { customer: { organizationId: "org-a" } } },
    { NOT: [{ customer: { organizationId: "org-a" } }] },
    { NOT: { OR: [{ customer: { is: { organizationId: "org-a" } } }] } },
    {
      OR: [{ number: "1" }, { NOT: { customer: { organizationId: "org-a" } } }],
    },
    { NOT: { organization: { id: "org-a" } } },
    { organization: { isNot: { id: "org-a" } } },
    { organization: { NOT: { id: "org-a" } } },
  ])("refuses invoice.findMany with %j", async (filter) => {
    await expectRefused("Invoice", "findMany", {
      where: { organizationId: "org-a", ...filter },
    });
  });

  it.each(["findMany", "deleteMany"])(
    "refuses invoiceLine.%s of every other organization",
    async (operation) => {
      await expectRefused("InvoiceLine", operation, {
        where: { NOT: { invoice: { organizationId: "org-a" } } },
      });
    },
  );

  it.each([
    { NOT: { customer: { name: "Acme" } } },
    { customer: { isNot: { name: "Acme" } } },
    { customer: { organizationId: "org-a", NOT: { name: "Acme" } } },
    { customer: { organizationId: "org-a" }, NOT: { number: "1" } },
  ])("runs invoice.findMany with %j", async (filter) => {
    await expectRuns("Invoice", "findMany", {
      where: { organizationId: "org-a", ...filter },
    });
  });

  it("runs customer.findMany without own invoices", async () => {
    await expectRuns("Customer", "findMany", {
      where: {
        organizationId: "org-a",
        invoices: { none: { organizationId: "org-a" } },
      },
    });
  });
});

describe("a relation filter with an alternative that names no organization", () => {
  it("runs with the scope's own organization", async () => {
    await expectRuns("Invoice", "findMany", {
      where: {
        organizationId: "org-a",
        customer: { OR: [{ organizationId: "org-a" }, { name: "x" }] },
      },
    });
  });

  it.each([
    { OR: [{ organizationId: "org-b" }, { name: "x" }] },
    { OR: [{ name: "x" }, { organizationId: "org-b" }] },
  ])("refuses another organization in %j", async (customer) => {
    await expectRefused("Invoice", "findMany", {
      where: { organizationId: "org-a", customer },
    });
  });
});

describe("a condition on the organization next to a valid one", () => {
  it.each([
    { NOT: { organizationId: "org-b" } },
    { NOT: [{ organizationId: "org-b" }] },
    { NOT: { organizationId: { in: ["org-b"] } } },
    { NOT: { organizationId: "org-a" } },
    { AND: [{ NOT: { organizationId: "org-b" } }] },
    { OR: [{ number: "1" }, { NOT: { organizationId: "org-b" } }] },
  ])("refuses invoice.findMany with the negated %j", async (filter) => {
    await expectRefused(
      "Invoice",
      "findMany",
      { where: { organizationId: "org-a", ...filter } },
      "invoice.findMany is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).",
    );
  });

  it.each([
    ["Invoice", "deleteMany"],
    ["Member", "findMany"],
    ["Invitation", "updateMany"],
  ])("refuses %s.%s with a negated organization", async (model, operation) => {
    await expectRefused(model, operation, {
      where: { organizationId: "org-a", NOT: { organizationId: "org-b" } },
      data: {},
    });
  });

  it("refuses organization.findMany with a negated id", async () => {
    await expectRefused("Organization", "findMany", {
      where: { id: "org-a", NOT: { id: "org-b" } },
    });
  });

  it("refuses a nested read with a negated organization", async () => {
    await expectRefused("Customer", "findMany", {
      where: { organizationId: "org-a" },
      include: {
        invoices: {
          where: { organizationId: "org-a", NOT: { organizationId: "org-b" } },
        },
      },
    });
  });
});

describe("a doubly negated or negated list condition on the own organization", () => {
  it.each([
    { NOT: { NOT: { organizationId: "org-a" } } },
    { NOT: [{ NOT: [{ organizationId: "org-a" }] }] },
    { customer: { NOT: { NOT: { organizationId: "org-a" } } } },
    { NOT: { customer: { isNot: { organizationId: "org-a" } } } },
  ])("refuses invoice.findMany with %j", async (filter) => {
    await expectRefused("Invoice", "findMany", {
      where: { organizationId: "org-a", ...filter },
    });
  });

  it("refuses a double negation that is the only filter", async () => {
    const where = { NOT: { NOT: { organizationId: "org-a" } } };

    await expectRefused(
      "Invoice",
      "findMany",
      { where },
      "Query Invoice.findMany has no organizationId filter. Add an organization filter or use withoutTenantScope(reason, …).",
    );
    await expectRefused("Member", "findMany", { where });
  });

  it("refuses a double negation around a relation of invoiceLine", async () => {
    await expectRefused("InvoiceLine", "findMany", {
      where: { NOT: { NOT: { invoice: { organizationId: "org-a" } } } },
    });
  });

  it.each([
    { NOT: { invoices: { some: { organizationId: "org-a" } } } },
    { NOT: [{ invoices: { some: { organizationId: "org-a" } } }] },
    { NOT: { invoices: { every: { organizationId: "org-a" } } } },
    { NOT: { invoices: { none: { organizationId: "org-a" } } } },
  ])("refuses customer.findMany with %j", async (filter) => {
    await expectRefused("Customer", "findMany", {
      where: { organizationId: "org-a", ...filter },
    });
  });
});

describe("a nested set of organization rows in a request scope", () => {
  it.each([
    [
      "User",
      { where: { id: "u-1" }, data: { auditLogs: { set: [] } } },
      "user.update is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).",
    ],
    [
      "User",
      {
        where: { id: "u-1" },
        data: { auditLogs: { set: [{ id: "l-1", organizationId: "org-a" }] } },
      },
      "user.update is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).",
    ],
    [
      "Account",
      {
        where: { id: "a-1" },
        data: { user: { update: { members: { set: [] } } } },
      },
      "account.update is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).",
    ],
  ])(
    "refuses %s.update from a row without an organization with %j",
    async (model, args, message) => {
      await expectRefused(model, "update", args, message);
    },
  );

  it.each([
    [
      "Customer",
      {
        where: { id: "c-1", organizationId: "org-a" },
        data: { invoices: { set: [] } },
      },
    ],
    [
      "Customer",
      {
        where: { id: "c-1", organizationId: "org-a" },
        data: { invoices: { set: [{ id: "i-1", organizationId: "org-a" }] } },
      },
    ],
    ["User", { where: { id: "u-1" }, data: { accounts: { set: [] } } }],
  ])("runs %s.update with %j", async (model, args) => {
    await expectRuns(model, "update", args);
  });

  it("is refused by the request rules only", () => {
    const dataModel: ScopeDataModel = {
      ...REQUEST_DATA_MODEL,
      Tag: {
        fields: [
          { name: "id", kind: "scalar", type: "String" },
          { name: "customers", kind: "object", type: "Customer", isList: true },
        ],
      },
    };
    const check = (rules: "job" | "request") =>
      isModelQueryWithinOrganization(
        dataModel,
        "Tag",
        "update",
        { where: { id: "t-1" }, data: { customers: { set: [] } } },
        "org-a",
        rules,
      );

    expect(check("job")).toBe(true);
    expect(check("request")).toBe(false);
  });
});

describe("the rules argument of isModelQueryWithinOrganization", () => {
  const userUpdate = { where: { id: "u-1" }, data: { name: "X" } };
  const customerInclude = {
    where: { organizationId: "org-a" },
    include: { customer: true },
  };
  const foreignFilter = {
    where: { organizationId: "org-a", customer: { organizationId: "org-b" } },
  };

  it.each([
    ["User", "update", userUpdate, false, true],
    ["Invoice", "findMany", customerInclude, false, true],
    ["Invoice", "findMany", foreignFilter, true, false],
  ])(
    "%s.%s with %j is %s in a job and %s in a request",
    (model, operation, args, inJob, inRequest) => {
      const check = (...rules: ["job" | "request"] | []) =>
        isModelQueryWithinOrganization(
          REQUEST_DATA_MODEL,
          model,
          operation,
          args,
          "org-a",
          ...rules,
        );

      expect(check()).toBe(inJob);
      expect(check("job")).toBe(inJob);
      expect(check("request")).toBe(inRequest);
    },
  );
});

describe("no query that names another organization runs in a scope", () => {
  const foreignId = fc.string({ minLength: 1 }).filter((id) => id !== "org-a");
  const foreignPin = foreignId.chain((id) =>
    fc.constantFrom<unknown>(
      id,
      { equals: id },
      { in: [id] },
      { in: ["org-a", id] },
      { in: [id, "org-a"] },
      { not: id },
      { notIn: [id] },
    ),
  );
  const whereOperation = fc.constantFrom(
    "findUnique",
    "findUniqueOrThrow",
    "findFirst",
    "findFirstOrThrow",
    "findMany",
    "update",
    "updateMany",
    "updateManyAndReturn",
    "delete",
    "deleteMany",
    "count",
    "aggregate",
    "groupBy",
  );
  const anyModel = fc.constantFrom(
    "Invoice",
    "Customer",
    "Member",
    "Invitation",
  );

  test.prop([anyModel, whereOperation, foreignPin])(
    "with the id in its own filter",
    async (model, operation, organizationId) => {
      const { outcome, query } = await ask(model, operation, {
        where: { organizationId },
        data: {},
      });

      expect(outcome).toBeInstanceOf(TenantScopeError);
      expect(query).not.toHaveBeenCalled();
    },
  );

  test.prop([anyModel, foreignId])(
    "with the id in a created row",
    async (model, organizationId) => {
      const single = await ask(model, "create", { data: { organizationId } });
      const many = await ask(model, "createMany", {
        data: [{ organizationId: "org-a" }, { organizationId }],
      });

      expect(single.query).not.toHaveBeenCalled();
      expect(many.query).not.toHaveBeenCalled();
    },
  );

  type Wrap = (where: object) => object;
  const plainLogic: Wrap[] = [
    (where) => ({ AND: [where] }),
    (where) => ({ AND: where }),
    (where) => ({ OR: [where] }),
  ];
  const anyLogic: Wrap[] = [
    ...plainLogic,
    (where) => ({ OR: [{ id: "x" }, where] }),
    (where) => ({ NOT: where }),
    (where) => ({ NOT: [where] }),
  ];
  const plainHops: Wrap[] = [
    (where) => ({ customer: where }),
    (where) => ({ customer: { is: where } }),
  ];
  const anyHop: Wrap[] = [
    ...plainHops,
    (where) => ({ customer: { isNot: where } }),
  ];
  const plainBackHops: Wrap[] = [
    (where) => ({ invoices: { some: where } }),
    (where) => ({ invoices: { every: where } }),
  ];
  const anyBackHop: Wrap[] = [
    ...plainBackHops,
    (where) => ({ invoices: { none: where } }),
  ];

  function filterPath(logic: Wrap[], hops: Wrap[], backHops: Wrap[]) {
    const logicSteps = fc.array(fc.constantFrom(...logic), { maxLength: 3 });
    const hop = fc
      .tuple(logicSteps, fc.constantFrom(...hops), logicSteps)
      .map(([inner, step, outer]) => [...inner, step, ...outer]);
    const detour = fc
      .tuple(fc.constantFrom(...backHops), hop)
      .map(([back, forward]) => [back, ...forward]);
    return fc
      .tuple(hop, fc.array(detour, { maxLength: 2 }))
      .map(([first, detours]) => [...first, ...detours.flat()]);
  }

  function buried(path: Wrap[], organizationId: unknown): object {
    return path.reduce<object>((where, wrap) => wrap(where), {
      organizationId,
    });
  }

  test.prop([filterPath(anyLogic, anyHop, anyBackHop), foreignPin])(
    "with the id anywhere in a relation filter",
    async (path, organizationId) => {
      const { outcome, query } = await ask("Invoice", "findMany", {
        where: { organizationId: "org-a", AND: [buried(path, organizationId)] },
      });

      expect(outcome).toBeInstanceOf(TenantScopeError);
      expect(query).not.toHaveBeenCalled();
    },
  );

  const plainLogicSteps = fc.array(fc.constantFrom(...plainLogic), {
    maxLength: 3,
  });
  const negatedCustomer = fc
    .tuple(
      plainLogicSteps,
      fc.constantFrom<Wrap[]>(
        [(where) => ({ NOT: where }), (where) => ({ customer: where })],
        [(where) => ({ NOT: [where] }), (where) => ({ customer: where })],
        [(where) => ({ NOT: where }), (where) => ({ customer: { is: where } })],
        [(where) => ({ customer: { isNot: where } })],
        [(where) => ({ customer: where }), (where) => ({ NOT: where })],
        [
          (where) => ({ customer: { is: where } }),
          (where) => ({ NOT: [where] }),
        ],
      ),
      plainLogicSteps,
    )
    .map(([inner, negation, outer]) => [...inner, ...negation, ...outer]);

  test.prop([
    negatedCustomer,
    fc.constantFrom<unknown>("org-a", { equals: "org-a" }, { in: ["org-a"] }),
  ])(
    "with the scope's own id in a negated relation filter",
    async (path, organizationId) => {
      const filter = buried(path, organizationId);
      const read = await ask("Invoice", "findMany", {
        where: { organizationId: "org-a", AND: [filter] },
      });
      const nestedRead = await ask("Customer", "findMany", {
        where: { organizationId: "org-a" },
        include: {
          invoices: { where: { organizationId: "org-a", AND: [filter] } },
        },
      });
      const nestedWrite = await ask("Customer", "update", {
        where: { organizationId: "org-a" },
        data: {
          invoices: { deleteMany: { organizationId: "org-a", AND: [filter] } },
        },
      });

      expect(read.outcome).toBeInstanceOf(TenantScopeError);
      expect(nestedRead.outcome).toBeInstanceOf(TenantScopeError);
      expect(nestedWrite.outcome).toBeInstanceOf(TenantScopeError);
      expect(read.query).not.toHaveBeenCalled();
      expect(nestedRead.query).not.toHaveBeenCalled();
      expect(nestedWrite.query).not.toHaveBeenCalled();
    },
  );

  test.prop([filterPath(plainLogic, plainHops, plainBackHops)])(
    "while the scope's own id at the same places does run",
    async (path) => {
      const { outcome } = await ask("Invoice", "findMany", {
        where: { organizationId: "org-a", AND: [buried(path, "org-a")] },
      });

      expect(outcome).toBe("rows");
    },
  );
});
