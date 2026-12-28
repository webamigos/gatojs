// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { ScopeDataModel } from "@/shared/lib/tenant-scope/tenant-scope";
import { createArchiveFilter } from "../archive-filter";
import { ARCHIVE_DATA_MODEL } from "./archive-data-model.fixture";

const T = new Date("2027-01-05T10:00:00.000Z");
const filter = createArchiveFilter(ARCHIVE_DATA_MODEL);

function customers(where: unknown): unknown {
  return filter.apply("Customer", "findMany", { where });
}

describe("which models are archivable", () => {
  const modelWith = (...fields: ScopeDataModel[string]["fields"]) => ({
    Thing: { fields },
    Member: { fields },
    Invitation: { fields },
  });
  const ORGANIZATION = {
    name: "organizationId",
    kind: "scalar",
    type: "String",
  };
  const ARCHIVED_AT = {
    name: "archivedAt",
    kind: "scalar",
    type: "DateTime",
    isOptional: true,
  };
  const ARCHIVED_BY = {
    name: "archivedById",
    kind: "scalar",
    type: "String",
    isOptional: true,
  };

  it("a model with the three columns is", () => {
    expect(
      createArchiveFilter(
        modelWith(ORGANIZATION, ARCHIVED_AT, ARCHIVED_BY),
      ).isArchivable("Thing"),
    ).toBe(true);
  });

  it.each([
    ["without organizationId", [ARCHIVED_AT, ARCHIVED_BY]],
    ["without archivedById", [ORGANIZATION, ARCHIVED_AT]],
    ["without archivedAt", [ORGANIZATION, ARCHIVED_BY]],
    [
      "with a required archivedAt",
      [ORGANIZATION, { ...ARCHIVED_AT, isOptional: false }, ARCHIVED_BY],
    ],
    [
      "with an archivedAt that is not known to be nullable",
      [
        ORGANIZATION,
        { name: "archivedAt", kind: "scalar", type: "DateTime" },
        ARCHIVED_BY,
      ],
    ],
  ])(
    "a model %s is not, and its queries stay as they are",
    (_label, fields) => {
      const other = createArchiveFilter(modelWith(...fields));

      expect(other.isArchivable("Thing")).toBe(false);
      expect(
        other.apply("Thing", "findMany", { where: { name: "x" } }),
      ).toStrictEqual({ where: { name: "x" } });
      expect(other.apply("Thing", "deleteMany", {})).toStrictEqual({});
    },
  );

  it.each(["Member", "Invitation"])(
    "%s never is, also with the three columns",
    (model) => {
      const other = createArchiveFilter(
        modelWith(ORGANIZATION, ARCHIVED_AT, ARCHIVED_BY),
      );

      expect(other.isArchivable(model)).toBe(false);
      expect(other.apply(model, "deleteMany", {})).toStrictEqual({});
    },
  );

  it.each([
    "Unknown",
    "constructor",
    "toString",
    "hasOwnProperty",
    "__proto__",
  ])("the unknown name %s is not, and its query passes", (model) => {
    expect(filter.isArchivable(model)).toBe(false);
    expect(
      filter.apply(model, "findMany", { where: { name: "x" } }),
    ).toStrictEqual({ where: { name: "x" } });
  });

  it("tells the models of the test data apart", () => {
    expect(filter.isArchivable("Customer")).toBe(true);
    expect(filter.isArchivable("Contact")).toBe(true);
    expect(filter.isArchivable("Deal")).toBe(false);
    expect(filter.isArchivable("Region")).toBe(false);
  });
});

describe("a query that does not mention archivedAt", () => {
  it.each([
    "findUnique",
    "findUniqueOrThrow",
    "findFirst",
    "findFirstOrThrow",
    "findMany",
    "count",
    "aggregate",
    "groupBy",
    "update",
    "updateMany",
    "updateManyAndReturn",
  ])("%s gets archivedAt: null next to its own conditions", (operation) => {
    expect(
      filter.apply("Customer", operation, {
        where: { organizationId: "org-a" },
      }),
    ).toStrictEqual({ where: { organizationId: "org-a", archivedAt: null } });
  });

  it.each([
    ["undefined", undefined],
    ["an empty object", {}],
    ["where: undefined", { where: undefined }],
    ["an empty where", { where: {} }],
  ])("gets a where when the arguments are %s", (_label, args) => {
    expect(filter.apply("Customer", "findMany", args)).toStrictEqual({
      where: { archivedAt: null },
    });
  });

  it("gets it next to a compound key", () => {
    expect(
      filter.apply("Customer", "findUnique", {
        where: {
          organizationId_name: { organizationId: "org-a", name: "x" },
        },
      }),
    ).toStrictEqual({
      where: {
        organizationId_name: { organizationId: "org-a", name: "x" },
        archivedAt: null,
      },
    });
  });

  it("treats archivedAt: undefined as not written", () => {
    expect(
      customers({ organizationId: "org-a", archivedAt: undefined }),
    ).toStrictEqual({ where: { organizationId: "org-a", archivedAt: null } });
  });

  it.each([
    ["AND", { AND: [{ archivedAt: undefined }] }],
    ["OR", { OR: [{ name: "x" }, { archivedAt: undefined }] }],
    ["NOT", { NOT: { archivedAt: undefined } }],
  ])("treats archivedAt: undefined inside %s as not written", (_key, where) => {
    expect(customers(where)).toHaveProperty("where.archivedAt", null);
  });

  it.each([
    [
      "in the data of the write",
      "updateMany",
      { data: { archivedAt: T, archivedById: "u-1" } },
      {
        where: { archivedAt: null },
        data: { archivedAt: T, archivedById: "u-1" },
      },
    ],
    [
      "in select",
      "findMany",
      { select: { archivedAt: true } },
      { where: { archivedAt: null }, select: { archivedAt: true } },
    ],
    [
      "in orderBy",
      "findMany",
      { orderBy: { archivedAt: "desc" } },
      { where: { archivedAt: null }, orderBy: { archivedAt: "desc" } },
    ],
    [
      "in by and having",
      "groupBy",
      { by: ["archivedAt"], having: { archivedAt: { not: null } } },
      {
        where: { archivedAt: null },
        by: ["archivedAt"],
        having: { archivedAt: { not: null } },
      },
    ],
  ])(
    "is filled in although the name stands %s",
    (_place, operation, args, expected) => {
      expect(filter.apply("Customer", operation, args)).toStrictEqual(expected);
    },
  );

  it("keeps cursor, orderBy, distinct, take and skip", () => {
    expect(
      filter.apply("Customer", "findMany", {
        cursor: { id: "c-1" },
        orderBy: [{ contacts: { _count: "desc" } }, { id: "asc" }],
        distinct: ["name"],
        take: 5,
        skip: 1,
      }),
    ).toStrictEqual({
      where: { archivedAt: null },
      cursor: { id: "c-1" },
      orderBy: [{ contacts: { _count: "desc" } }, { id: "asc" }],
      distinct: ["name"],
      take: 5,
      skip: 1,
    });
  });
});

describe("a query that mentions archivedAt", () => {
  it.each([
    ["null", null],
    ["archivedOnly", { not: null }],
    ["anyArchiveState", {}],
    ["a date", T],
    ["a range", { gte: T }],
  ])("stays as it is with %s", (_label, archivedAt) => {
    expect(customers({ organizationId: "org-a", archivedAt })).toStrictEqual({
      where: { organizationId: "org-a", archivedAt },
    });
  });

  it.each([
    ["AND as a list", { AND: [{ archivedAt: { not: null } }] }],
    ["AND as an object", { AND: { archivedAt: { not: null } } }],
    ["OR", { OR: [{ name: "x" }, { archivedAt: { not: null } }] }],
    ["NOT as a list", { NOT: [{ archivedAt: { not: null } }] }],
    ["NOT as an object", { NOT: { archivedAt: null } }],
    [
      "OR in NOT in AND",
      { AND: [{ name: "x" }, { NOT: { OR: [{ archivedAt: null }] } }] },
    ],
    [
      "AND next to an undefined archivedAt",
      { archivedAt: undefined, AND: [{ archivedAt: {} }] },
    ],
  ])("stays as it is with the mention in %s", (_label, where) => {
    expect(customers(where)).toStrictEqual({ where });
  });
});

describe("a mention in a relation belongs to the related model", () => {
  it.each([
    [
      "a list relation",
      "Customer",
      { contacts: { some: { archivedAt: null } } },
      { contacts: { some: { archivedAt: null } }, archivedAt: null },
    ],
    [
      "a list relation inside AND",
      "Customer",
      { AND: [{ contacts: { some: { archivedAt: {} } } }] },
      { AND: [{ contacts: { some: { archivedAt: {} } } }], archivedAt: null },
    ],
    [
      "a list of a model that is not archivable",
      "Customer",
      { deals: { some: { customer: { archivedAt: { not: null } } } } },
      {
        deals: { some: { customer: { archivedAt: { not: null } } } },
        archivedAt: null,
      },
    ],
    [
      "a single relation",
      "Contact",
      { customer: { archivedAt: { not: null } } },
      { customer: { archivedAt: { not: null } }, archivedAt: null },
    ],
    [
      "a single relation of the model to itself",
      "Folder",
      { parent: { archivedAt: { not: null } } },
      { parent: { archivedAt: { not: null } }, archivedAt: null },
    ],
  ])(
    "so %s does not count for the outer model",
    (_label, model, where, expected) => {
      expect(filter.apply(model, "findMany", { where })).toStrictEqual({
        where: expected,
      });
    },
  );

  it("and the outer mention does not count for the relation", () => {
    expect(
      filter.apply("Customer", "findMany", {
        where: { archivedAt: {}, contacts: { some: { name: "x" } } },
        include: { contacts: true },
      }),
    ).toStrictEqual({
      where: {
        archivedAt: {},
        contacts: { some: { name: "x", archivedAt: null } },
      },
      include: { contacts: { where: { archivedAt: null } } },
    });
  });
});

describe("a model that is not archivable", () => {
  it.each([
    "findMany",
    "findUnique",
    "count",
    "updateMany",
    "deleteMany",
    "delete",
  ])("%s stays as it is", (operation) => {
    expect(
      filter.apply("Deal", operation, { where: { organizationId: "org-a" } }),
    ).toStrictEqual({ where: { organizationId: "org-a" } });
  });

  it("stays without arguments when it has none", () => {
    expect(filter.apply("Deal", "findMany", undefined)).toBeUndefined();
  });
});

describe("values that only look like conditions", () => {
  it("keeps own keys named like members of an object", () => {
    const where: unknown = JSON.parse(
      '{"constructor":{"archivedAt":null},"__proto__":{"archivedAt":null},"toString":"x"}',
    );
    const { where: filled } = customers(where) as { where: object };

    expect(Object.keys(filled).sort()).toStrictEqual([
      "__proto__",
      "archivedAt",
      "constructor",
      "toString",
    ]);
    expect(
      Object.getOwnPropertyDescriptor(filled, "__proto__")?.value,
    ).toStrictEqual({ archivedAt: null });
    expect(filled).toHaveProperty("archivedAt", null);
    expect(Object.getPrototypeOf(filled)).toBe(Object.prototype);
  });

  it("ignores include keys that are no relation", () => {
    expect(
      filter.apply("Deal", "findMany", {
        include: { constructor: true, toString: true, unknown: true },
      }),
    ).toStrictEqual({
      include: { constructor: true, toString: true, unknown: true },
    });
  });

  it("hands over dates and instances of classes themselves", () => {
    class Amount {
      constructor(readonly cents: number) {}
    }
    const amount = new Amount(100);
    const result = filter.apply("Customer", "update", {
      where: { id: "c-1", createdAt: { gte: T }, limit: amount },
      data: {
        limit: amount,
        since: T,
        contacts: { create: { limit: amount } },
      },
    }) as {
      where: { createdAt: { gte: unknown }; limit: unknown };
      data: {
        limit: unknown;
        since: unknown;
        contacts: { create: { limit: unknown } };
      };
    };

    expect(result.where.createdAt.gte).toBe(T);
    expect(result.where.limit).toBe(amount);
    expect(result.data.limit).toBe(amount);
    expect(result.data.since).toBe(T);
    expect(result.data.contacts.create.limit).toBe(amount);
  });
});
