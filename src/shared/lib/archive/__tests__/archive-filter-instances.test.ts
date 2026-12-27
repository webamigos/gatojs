// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { createArchiveFilter } from "../archive-filter";
import { ARCHIVE_DATA_MODEL } from "./archive-data-model.fixture";

const T = new Date("2027-01-05T10:00:00.000Z");
const filter = createArchiveFilter(ARCHIVE_DATA_MODEL);

class Dto {
  constructor(fields: object) {
    Object.assign(this, fields);
  }
}

function dto(fields: object): Dto {
  return new Dto(fields);
}

function at(value: unknown, ...path: string[]): unknown {
  return path.reduce<unknown>(
    (current, key) => (current as Record<string, unknown>)[key],
    value,
  );
}

describe("an instance of a class in a position of the query gets the filter and keeps its fields", () => {
  it.each<[string, string, unknown, unknown]>([
    [
      "the arguments",
      "Customer",
      dto({ where: { name: "x" }, take: 5 }),
      { where: { name: "x", archivedAt: null }, take: 5 },
    ],
    [
      "the arguments without a where",
      "Customer",
      dto({ take: 5 }),
      { where: { archivedAt: null }, take: 5 },
    ],
    [
      "the arguments of a model that is not archivable",
      "Deal",
      dto({
        where: { customer: { contacts: { some: {} } } },
        include: { customer: { include: { contacts: true } } },
      }),
      {
        where: { customer: { contacts: { some: { archivedAt: null } } } },
        include: {
          customer: {
            include: { contacts: { where: { archivedAt: null } } },
          },
        },
      },
    ],
    [
      "where",
      "Customer",
      { where: dto({ name: "x" }) },
      { where: { name: "x", archivedAt: null } },
    ],
    [
      "where with a relation filter",
      "Customer",
      { where: dto({ contacts: { some: { name: "x" } } }) },
      {
        where: {
          contacts: { some: { name: "x", archivedAt: null } },
          archivedAt: null,
        },
      },
    ],
    [
      "a member of AND",
      "Region",
      { where: { AND: [dto({ customers: { some: { name: "x" } } })] } },
      {
        where: {
          AND: [{ customers: { some: { name: "x", archivedAt: null } } }],
        },
      },
    ],
    [
      "a member of OR",
      "Region",
      {
        where: { OR: [{ name: "x" }, dto({ customers: { none: {} } })] },
      },
      {
        where: {
          OR: [{ name: "x" }, { customers: { none: { archivedAt: null } } }],
        },
      },
    ],
    [
      "NOT",
      "Region",
      { where: { NOT: dto({ customers: { some: {} } }) } },
      { where: { NOT: { customers: { some: { archivedAt: null } } } } },
    ],
    [
      "the filter of a list relation",
      "Region",
      { where: { customers: dto({ some: { name: "x" }, none: {} }) } },
      {
        where: {
          customers: {
            some: { name: "x", archivedAt: null },
            none: { archivedAt: null },
          },
        },
      },
    ],
    [
      "some",
      "Region",
      { where: { customers: { some: dto({ name: "x" }) } } },
      { where: { customers: { some: { name: "x", archivedAt: null } } } },
    ],
    [
      "none",
      "Region",
      { where: { customers: { none: dto({ name: "x" }) } } },
      { where: { customers: { none: { name: "x", archivedAt: null } } } },
    ],
    [
      "every",
      "Region",
      { where: { customers: { every: dto({ name: "x" }) } } },
      {
        where: {
          customers: {
            every: {
              OR: [
                { archivedAt: { not: null } },
                { AND: [{ archivedAt: null }, { name: "x" }] },
              ],
            },
          },
        },
      },
    ],
    [
      "some of a list that is not archivable",
      "Customer",
      {
        where: {
          archivedAt: null,
          deals: { some: dto({ customer: { contacts: { some: {} } } }) },
        },
      },
      {
        where: {
          archivedAt: null,
          deals: {
            some: { customer: { contacts: { some: { archivedAt: null } } } },
          },
        },
      },
    ],
    [
      "the filter of a single relation",
      "Deal",
      { where: { customer: dto({ name: "x", contacts: { some: {} } }) } },
      {
        where: {
          customer: { name: "x", contacts: { some: { archivedAt: null } } },
        },
      },
    ],
    [
      "is",
      "Deal",
      { where: { customer: { is: dto({ contacts: { some: {} } }) } } },
      {
        where: {
          customer: { is: { contacts: { some: { archivedAt: null } } } },
        },
      },
    ],
    [
      "isNot",
      "Deal",
      { where: { customer: { isNot: dto({ contacts: { some: {} } }) } } },
      {
        where: {
          customer: { isNot: { contacts: { some: { archivedAt: null } } } },
        },
      },
    ],
    [
      "archivedAt with only undefined operators",
      "Customer",
      { where: { archivedAt: dto({ lt: undefined }) } },
      { where: { archivedAt: null } },
    ],
    [
      "not of archivedAt with only undefined operators",
      "Customer",
      { where: { archivedAt: { not: dto({ lt: undefined }) } } },
      { where: { archivedAt: null } },
    ],
  ])("%s", (_label, model, args, expected) => {
    expect(filter.apply(model, "findMany", args)).toEqual(expected);
  });

  it.each(["include", "select"])("%s, its entries and their where", (key) => {
    const filtered = {
      where: { archivedAt: null },
      [key]: { contacts: { where: { name: "x", archivedAt: null }, take: 5 } },
    };
    const args = (selection: unknown) => ({
      where: { archivedAt: null },
      [key]: selection,
    });
    const entry = { where: { name: "x" }, take: 5 };

    expect(
      filter.apply("Customer", "findMany", args(dto({ contacts: entry }))),
    ).toEqual(filtered);
    expect(
      filter.apply("Customer", "findMany", args({ contacts: dto(entry) })),
    ).toEqual(filtered);
    expect(
      filter.apply(
        "Customer",
        "findMany",
        args({ contacts: { where: dto({ name: "x" }), take: 5 } }),
      ),
    ).toEqual(filtered);
  });

  it.each([
    ["_count", dto({ select: { contacts: true } })],
    ["select of _count", { select: dto({ contacts: true }) }],
    ["an entry of _count", { select: { contacts: dto({}) } }],
  ])("%s", (_label, count) => {
    expect(
      filter.apply("Customer", "findMany", {
        where: { archivedAt: null },
        include: { _count: count },
      }),
    ).toEqual({
      where: { archivedAt: null },
      include: {
        _count: { select: { contacts: { where: { archivedAt: null } } } },
      },
    });
  });

  it("the where of a nested update of a list", () => {
    expect(
      filter.apply("Customer", "update", {
        where: { id: "c-1", archivedAt: null },
        data: {
          contacts: {
            updateMany: { where: dto({ name: "x" }), data: { name: "y" } },
          },
        },
      }),
    ).toEqual({
      where: { id: "c-1", archivedAt: null },
      data: {
        contacts: {
          updateMany: {
            where: { name: "x", archivedAt: null },
            data: { name: "y" },
          },
        },
      },
    });
  });

  it("without a change of the instance itself", () => {
    const where = dto({ name: "x", contacts: { some: {} } });

    expect(filter.apply("Customer", "findMany", { where })).toEqual({
      where: {
        name: "x",
        contacts: { some: { archivedAt: null } },
        archivedAt: null,
      },
    });
    expect(where).toBeInstanceOf(Dto);
    expect(where).toEqual({ name: "x", contacts: { some: {} } });
  });
});

describe("an instance of a class that mentions archivedAt", () => {
  it.each([
    ["null", null],
    ["a date", T],
    ["an operator", dto({ not: null })],
    ["an operator with a date", dto({ gte: T, lt: undefined })],
    ["anyArchiveState", {}],
  ])("keeps its own choice: %s", (_label, archivedAt) => {
    const args = { where: dto({ name: "x", archivedAt }) };

    expect(filter.apply("Customer", "findMany", args)).toEqual({
      where: { name: "x", archivedAt },
    });
    expect(filter.apply("Customer", "deleteMany", args)).toEqual({
      where: { name: "x", archivedAt },
    });
  });
});

describe("a delete with an instance of a class that is silent about archived rows is refused", () => {
  it.each([
    ["the arguments", dto({ where: { name: "x" } })],
    ["where", { where: dto({ name: "x" }) }],
    ["archivedAt", { where: { archivedAt: dto({ lt: undefined }) } }],
  ])("%s", (_label, args) => {
    expect(() => filter.apply("Customer", "deleteMany", args)).toThrow(
      "Customer.deleteMany does not say what to do with archived rows.",
    );
  });

  it("the filter of a relation", () => {
    expect(() =>
      filter.apply("Region", "deleteMany", {
        where: dto({ customers: dto({ none: dto({ name: "x" }) }) }),
      }),
    ).toThrow(
      "Region.deleteMany does not say what to do with archived rows of customers.",
    );
  });
});

const fieldReference = new (class FieldReference {
  modelName = "Customer";
  name = "name";
})();

describe("the value of a scalar field in where is handed over itself", () => {
  it.each<[string, unknown]>([
    ["a date", T],
    ["a decimal", new Prisma.Decimal("12.50")],
    ["bytes", new Uint8Array([1, 2, 3])],
    ["Prisma.DbNull", Prisma.DbNull],
    ["Prisma.JsonNull", Prisma.JsonNull],
    ["Prisma.AnyNull", Prisma.AnyNull],
    ["a field reference", fieldReference],
  ])("%s", (_label, value) => {
    for (const where of [
      { name: value, AND: [{ name: { equals: value } }] },
      dto({ name: value, AND: [dto({ name: { equals: value } })] }),
    ]) {
      const result = filter.apply("Customer", "findMany", { where });

      expect(at(result, "where", "name")).toBe(value);
      expect(at(result, "where", "AND", "0", "name", "equals")).toBe(value);
    }
  });
});
