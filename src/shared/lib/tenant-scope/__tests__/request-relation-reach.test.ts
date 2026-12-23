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

import { runInOrganizationScope } from "../organization-scope";
import { runInRequestOrganization } from "../request-organization";
import { tenantScopeExtension } from "../tenant-scope-extension";
import { hooksOf } from "./extension-hooks.fixture";
import { SHOP_DATA_MODEL, SHOP_SCHEMA_TEXT } from "./shop-data-model.fixture";

const OUTSIDE_REQUEST =
  " is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).";

const own = { organizationId: "org-a" };

const inRequest = (fn: () => Promise<unknown>) =>
  runInRequestOrganization({ organizationId: "org-a" }, fn);
const inJob = (fn: () => Promise<unknown>) =>
  runInOrganizationScope("org-a", fn);

async function ask(
  model: string,
  operation: string,
  args: unknown,
  enter: (fn: () => Promise<unknown>) => Promise<unknown> = inRequest,
) {
  const query = vi.fn<(args: unknown) => Promise<unknown>>(async () => "rows");
  const outcome = await enter(() =>
    hooksOf(
      tenantScopeExtension,
      SHOP_SCHEMA_TEXT,
      SHOP_DATA_MODEL,
    ).$allModels.$allOperations({ model, operation, args, query }),
  ).catch((error: unknown) => error);
  return { outcome, query };
}

async function expectRuns(model: string, operation: string, args: unknown) {
  const { outcome, query } = await ask(model, operation, args);
  expect(outcome).toBe("rows");
  expect(query).toHaveBeenCalledTimes(1);
  expect(query.mock.calls[0]?.[0]).toBe(args);
}

async function expectRefused(model: string, operation: string, args: unknown) {
  const { outcome, query } = await ask(model, operation, args);
  expect(outcome).toMatchObject({
    name: "TenantScopeError",
    model,
    operation,
    message: expect.stringContaining(OUTSIDE_REQUEST),
  });
  expect(query).not.toHaveBeenCalled();
}

describe("the lists of an organization reached through a relation", () => {
  it.each([
    [
      "Invoice",
      "findMany",
      {
        where: own,
        select: {
          customer: {
            select: {
              organization: { select: { members: true, customers: true } },
            },
          },
        },
      },
    ],
    [
      "Invoice",
      "findMany",
      { where: own, include: { organization: { include: { members: true } } } },
    ],
    [
      "Invoice",
      "findMany",
      {
        where: own,
        include: {
          organization: { select: { _count: { select: { members: true } } } },
        },
      },
    ],
    [
      "PartnerLink",
      "findMany",
      { where: own, include: { partner: { include: { members: true } } } },
    ],
    [
      "PartnerLink",
      "findMany",
      { where: own, include: { partner: { include: { customers: true } } } },
    ],
    [
      "PartnerLink",
      "findMany",
      {
        where: own,
        include: {
          partner: { select: { _count: { select: { members: true } } } },
        },
      },
    ],
    [
      "PartnerLink",
      "create",
      {
        data: { organizationId: "org-a", partnerId: "org-b" },
        select: { partner: { select: { members: true } } },
      },
    ],
    [
      "Organization",
      "findUnique",
      {
        where: { id: "org-a" },
        include: {
          members: {
            include: { organization: { include: { members: true } } },
          },
        },
      },
    ],
  ])(
    "are refused without a filter: %s.%s with %j",
    async (model, operation, args) => {
      await expectRefused(model, operation, args);
    },
  );

  it.each([
    [
      "Invoice",
      {
        where: own,
        select: {
          customer: {
            select: {
              organization: {
                select: { members: { where: own }, customers: { where: own } },
              },
            },
          },
        },
      },
    ],
    [
      "PartnerLink",
      {
        where: own,
        include: { partner: { include: { members: { where: own } } } },
      },
    ],
    [
      "PartnerLink",
      {
        where: own,
        include: {
          partner: {
            select: { _count: { select: { members: { where: own } } } },
          },
        },
      },
    ],
    ["PartnerLink", { where: own, include: { partner: true } }],
    ["Invoice", { where: own, include: { organization: true } }],
  ])("run %s.findMany with %j", async (model, args) => {
    await expectRuns(model, "findMany", args);
  });
});

describe("the lists of the scope's own organization as the root row", () => {
  it.each([
    ["findUnique", { where: { id: "org-a" }, include: { members: true } }],
    [
      "findUnique",
      {
        where: { id: "org-a" },
        select: { members: { select: { role: true } }, customers: true },
      },
    ],
    [
      "findFirst",
      {
        where: { id: "org-a" },
        select: { _count: { select: { invoices: true } } },
      },
    ],
    ["findMany", { where: { id: "org-a" }, include: { invoices: true } }],
    [
      "findUnique",
      { where: { id: "org-a" }, include: { partnerOf: { where: own } } },
    ],
    [
      "findUnique",
      { where: { id: "org-a" }, include: { links: { where: own } } },
    ],
  ])("run organization.%s with %j", async (operation, args) => {
    await expectRuns("Organization", operation, args);
  });

  it.each([
    { where: { id: "org-a" }, include: { partnerOf: true } },
    { where: { id: "org-a" }, include: { links: true } },
    {
      where: { id: "org-a" },
      select: { _count: { select: { partnerOf: true } } },
    },
    {
      where: { id: "org-a" },
      include: { partnerOf: { where: { partnerId: "org-a" } } },
    },
    { where: { id: "org-b" }, include: { members: true } },
    { where: { slug: "acme" }, include: { members: true } },
    {
      where: { id: "org-a" },
      include: { members: { where: { organizationId: "org-b" } } },
    },
    {
      where: { id: "org-a" },
      include: { customers: { include: { invoices: true } } },
    },
  ])("refuse organization.findFirst with %j", async (args) => {
    await expectRefused("Organization", "findFirst", args);
  });

  it.each([
    [
      "Organization",
      "findUnique",
      { where: { id: "org-a" }, include: { partnerOf: true } },
    ],
    [
      "PartnerLink",
      "findMany",
      { where: own, include: { partner: { include: { members: true } } } },
    ],
  ])("are refused in a job too for %s.%s", async (model, operation, args) => {
    const { outcome, query } = await ask(model, operation, args, inJob);

    expect(outcome).toMatchObject({
      name: "TenantScopeError",
      model,
      operation,
      message: expect.stringContaining(" outside job organization"),
    });
    expect(query).not.toHaveBeenCalled();
  });
});

describe("a one-to-one relation written from a row without an organization", () => {
  const connect = { connect: { id: "p-1", organizationId: "org-a" } };
  const create = { create: { id: "p-1", organizationId: "org-a" } };
  const connectOrCreate = {
    connectOrCreate: {
      where: { id: "p-1", organizationId: "org-a" },
      create: { id: "p-1", organizationId: "org-a" },
    },
  };

  it.each([connect, create, connectOrCreate])(
    "refuses user.update with the profile %j",
    async (profile) => {
      await expectRefused("User", "update", {
        where: { id: "u-1" },
        data: { profile },
      });
    },
  );

  it.each([connect, create, connectOrCreate])(
    "refuses user.upsert that updates with the profile %j",
    async (profile) => {
      await expectRefused("User", "upsert", {
        where: { id: "u-1" },
        create: { name: "X" },
        update: { profile },
      });
    },
  );

  it.each([connect, create, connectOrCreate])(
    "refuses account.update that updates its user with the profile %j",
    async (profile) => {
      await expectRefused("Account", "update", {
        where: { id: "a-1" },
        data: { user: { update: { profile } } },
      });
    },
  );

  it.each([connect, create, connectOrCreate])(
    "runs user.create with the profile %j",
    async (profile) => {
      await expectRuns("User", "create", { data: { name: "X", profile } });
    },
  );

  it("runs user.upsert that creates the profile with a new user", async () => {
    await expectRuns("User", "upsert", {
      where: { id: "u-1" },
      create: { name: "X", profile: create },
      update: { name: "X" },
    });
  });

  it.each([connect, create, connectOrCreate])(
    "runs a list of user.update with %j",
    async (members) => {
      await expectRuns("User", "update", {
        where: { id: "u-1" },
        data: { members },
      });
    },
  );

  it("runs invoiceLine.update that connects an own invoice", async () => {
    await expectRuns("InvoiceLine", "update", {
      where: { id: "l-1", invoice: { organizationId: "org-a" } },
      data: { invoice: { connect: { id: "i-1", organizationId: "org-a" } } },
    });
  });
});

describe("a one-to-one relation written from the row with the foreign key", () => {
  const connect = { connect: { id: "u-1" } };
  const connectOrCreate = {
    connectOrCreate: { where: { id: "u-1" }, create: { name: "X" } },
  };

  it.each([connect, connectOrCreate])(
    "refuses profile.create and profile.update with the user %j",
    async (user) => {
      await expectRefused("Profile", "create", {
        data: { id: "p-1", organizationId: "org-a", user },
      });
      await expectRefused("Profile", "update", {
        where: { id: "p-1", organizationId: "org-a" },
        data: { user },
      });
    },
  );

  it.each([
    [
      "Profile",
      "create",
      { data: { id: "p-1", organizationId: "org-a", userId: "u-1" } },
    ],
    [
      "Profile",
      "update",
      {
        where: { id: "p-1", organizationId: "org-a" },
        data: { user: { create: { name: "X" } } },
      },
    ],
    [
      "Profile",
      "update",
      {
        where: { id: "p-1", organizationId: "org-a" },
        data: { userId: "u-1" },
      },
    ],
    [
      "Member",
      "update",
      {
        where: { id: "m-1", organizationId: "org-a" },
        data: { user: { connect: { id: "u-1" } } },
      },
    ],
  ])("runs %s.%s with %j", async (model, operation, args) => {
    await expectRuns(model, operation, args);
  });
});

describe("a one-to-one relation between two rows of the scope's organization", () => {
  it.each([
    ["Customer", { card: { connect: { id: "d-1", organizationId: "org-a" } } }],
    ["Customer", { card: { create: { id: "d-1", organizationId: "org-a" } } }],
    ["Card", { customer: { connect: { id: "c-1", organizationId: "org-a" } } }],
  ])("runs %s.update with %j", async (model, data) => {
    await expectRuns(model, "update", {
      where: { id: "x-1", organizationId: "org-a" },
      data,
    });
  });

  it("refuses to connect a card of another organization", async () => {
    await expectRefused("Customer", "update", {
      where: { id: "c-1", organizationId: "org-a" },
      data: { card: { connect: { id: "d-1", organizationId: "org-b" } } },
    });
  });
});

describe("a relation operator that is also a field name of the target", () => {
  it.each([
    ["Customer", { schedules: { every: { organizationId: "org-b" } } }],
    ["Customer", { schedules: { some: { organizationId: "org-b" } } }],
    ["Customer", { schedules: { none: { organizationId: "org-b" } } }],
    ["Invoice", { schedule: { is: { organizationId: "org-b" } } }],
    ["Invoice", { schedule: { isNot: { organizationId: "org-b" } } }],
    ["Invoice", { schedule: { isNot: { organizationId: "org-a" } } }],
    [
      "Customer",
      {
        schedules: {
          every: {
            customer: { invoices: { some: { organizationId: "org-b" } } },
          },
        },
      },
    ],
  ])("refuses %s.findMany with %j", async (model, filter) => {
    await expectRefused(model, "findMany", { where: { ...own, ...filter } });
  });

  it.each([
    ["Customer", { schedules: { every: { organizationId: "org-a" } } }],
    ["Customer", { schedules: { some: { organizationId: "org-a" } } }],
    ["Customer", { schedules: { none: { organizationId: "org-a" } } }],
    ["Customer", { schedules: { some: { every: 5 } } }],
    ["Invoice", { schedule: { is: { organizationId: "org-a" } } }],
    ["Invoice", { schedule: { is: { isNot: 5 } } }],
  ])("runs %s.findMany with %j", async (model, filter) => {
    await expectRuns(model, "findMany", { where: { ...own, ...filter } });
  });
});

describe("a list of organization rows in a projection", () => {
  interface Hop {
    field: string;
    target: string;
    isList: boolean;
  }

  const one = (field: string, target: string): Hop => ({
    field,
    target,
    isList: false,
  });
  const list = (field: string, target: string): Hop => ({
    field,
    target,
    isList: true,
  });

  const hops: Record<string, Hop[]> = {
    Organization: [
      list("members", "Member"),
      list("customers", "Customer"),
      list("invoices", "Invoice"),
      list("links", "PartnerLink"),
      list("partnerOf", "PartnerLink"),
    ],
    Customer: [
      one("card", "Card"),
      one("organization", "Organization"),
      list("invoices", "Invoice"),
      list("schedules", "Schedule"),
    ],
    Card: [one("customer", "Customer"), one("organization", "Organization")],
    Invoice: [
      one("customer", "Customer"),
      one("schedule", "Schedule"),
      one("organization", "Organization"),
    ],
    Schedule: [
      one("customer", "Customer"),
      one("organization", "Organization"),
      list("invoices", "Invoice"),
    ],
    Member: [one("user", "User"), one("organization", "Organization")],
    User: [list("members", "Member")],
    PartnerLink: [
      one("partner", "Organization"),
      one("organization", "Organization"),
    ],
  };

  const listOwners = ["Organization", "Customer", "Schedule", "User"];
  const listsOf = (model: string) =>
    (hops[model] ?? []).filter(({ isList }) => isList);

  function walkFrom(model: string, steps: number): fc.Arbitrary<Hop[]> {
    if (steps === 0) {
      return fc.constant([]);
    }
    return fc
      .constantFrom(...(hops[model] ?? []))
      .chain((hop) =>
        walkFrom(hop.target, steps - 1).map((rest) => [hop, ...rest]),
      );
  }

  function toListOwner(root: string, walk: Hop[]): Hop[] {
    const end = walk.at(-1)?.target ?? root;
    return listOwners.includes(end)
      ? walk
      : [...walk, one("organization", "Organization")];
  }

  const root = fc.constantFrom(
    "Invoice",
    "Customer",
    "Member",
    "PartnerLink",
    "Organization",
  );
  const style = fc.constantFrom("include", "select");

  function projectionOf(walk: Hop[], leaf: object, key: string): object {
    return walk.reduceRight<object>(
      (inner, { field, isList }) => ({
        [key]: { [field]: isList ? { where: own, ...inner } : inner },
      }),
      leaf,
    );
  }

  const argsOf = (model: string, projection: object) => ({
    where: model === "Organization" ? { id: "org-a" } : own,
    ...projection,
  });

  const unpinned = fc.constantFrom<unknown>(
    true,
    {},
    { where: {} },
    { where: { id: "x" } },
    { where: { OR: [{ organizationId: "org-a" }, { id: "x" }] } },
    { take: 1 },
  );

  const leak = fc.tuple(root, fc.nat({ max: 3 })).chain(([model, steps]) =>
    walkFrom(model, steps).chain((walk) => {
      const path = toListOwner(model, walk);
      const isRootOrganization = path.length === 0 && model === "Organization";
      const lists = isRootOrganization
        ? [list("links", "PartnerLink"), list("partnerOf", "PartnerLink")]
        : listsOf(path.at(-1)?.target ?? model);
      return fc.record({
        model: fc.constant(model),
        path: fc.constant(path),
        open: fc.constantFrom(...lists),
      });
    }),
  );

  test.prop([leak, unpinned, style, fc.boolean()])(
    "is never returned without a pinned filter",
    async ({ model, path, open }, value, key, counted) => {
      const leaf = counted
        ? { select: { _count: { select: { [open.field]: value } } } }
        : { [key]: { [open.field]: value } };
      const { outcome, query } = await ask(
        model,
        "findFirst",
        argsOf(model, projectionOf(path, leaf, key)),
      );

      expect(outcome).toMatchObject({ name: "TenantScopeError" });
      expect(query).not.toHaveBeenCalled();
    },
  );

  const pinnedWalk = fc
    .tuple(root, fc.integer({ min: 1, max: 5 }))
    .chain(([model, steps]) =>
      fc.record({ model: fc.constant(model), walk: walkFrom(model, steps) }),
    );

  test.prop([pinnedWalk, style])(
    "is returned when every list on the way is pinned",
    async ({ model, walk }, key) => {
      const { outcome } = await ask(
        model,
        "findFirst",
        argsOf(model, projectionOf(walk, {}, key)),
      );

      expect(outcome).toBe("rows");
    },
  );

  test.prop([
    fc.constantFrom("members", "customers", "invoices"),
    fc.constantFrom<unknown>(true, {}, { where: {} }, { take: 1 }),
    style,
  ])(
    "is returned without a filter from the root organization",
    async (field, value, key) => {
      const { outcome } = await ask("Organization", "findFirst", {
        where: { id: "org-a" },
        [key]: { [field]: value },
      });

      expect(outcome).toBe("rows");
    },
  );
});
