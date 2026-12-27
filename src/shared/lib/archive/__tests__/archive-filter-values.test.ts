// @vitest-environment node
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import type {
  ScopeDataModel,
  ScopeField,
} from "@/shared/lib/tenant-scope/tenant-scope";
import { createArchiveFilter } from "../archive-filter";
import { ArchiveFilterError } from "../archive-filter-error";
import { ARCHIVE_DATA_MODEL } from "./archive-data-model.fixture";

const T = new Date("2027-01-05T10:00:00.000Z");
const filter = createArchiveFilter(ARCHIVE_DATA_MODEL);

const withDataField = createArchiveFilter({
  ...ARCHIVE_DATA_MODEL,
  Customer: {
    fields: [
      ...ARCHIVE_DATA_MODEL.Customer!.fields,
      { name: "data", kind: "scalar", type: "Json", isOptional: true },
      { name: "meta", kind: "scalar", type: "Json", isOptional: true },
    ],
  },
});

class Money {
  contacts = { deleteMany: {} };
}

const VALUES: [string, unknown][] = [
  ["a date", T],
  ["Prisma.DbNull", Prisma.DbNull],
  ["Prisma.JsonNull", Prisma.JsonNull],
  ["a decimal", new Prisma.Decimal("12.50")],
  ["bytes", new Uint8Array([1, 2, 3])],
  ["an instance of a class", new Money()],
  ["JSON", { a: [1, { b: null }] }],
  ["JSON with a key named like a relation", { contacts: { deleteMany: {} } }],
  ["JSON with the keys where and data", { where: {}, data: { contacts: 1 } }],
];

function at(value: unknown, ...path: string[]): unknown {
  return path.reduce<unknown>(
    (current, key) => (current as Record<string, unknown>)[key],
    value,
  );
}

describe("a written value that is no part of the query is handed over itself", () => {
  it.each(VALUES)(
    "%s in a field named data of a single relation, next to another field",
    (_label, value) => {
      const result = withDataField.apply("Deal", "update", {
        where: { id: "d-1" },
        data: { customer: { update: { name: "x", data: value } } },
      });

      expect(at(result, "data", "customer", "update", "data")).toBe(value);
    },
  );

  it.each(VALUES)(
    "%s in a field named data inside the wrapper data of a single relation",
    (_label, value) => {
      const result = withDataField.apply("Deal", "update", {
        data: { customer: { update: { data: { data: value } } } },
      });

      expect(at(result, "data", "customer", "update", "data", "data")).toBe(
        value,
      );
    },
  );

  it.each(VALUES)(
    "%s in another field of a single relation",
    (_label, value) => {
      const result = withDataField.apply("Deal", "update", {
        data: { customer: { update: { meta: value } } },
      });

      expect(at(result, "data", "customer", "update", "meta")).toBe(value);
    },
  );

  it.each(VALUES)(
    "%s in the fields data and meta of the model itself",
    (_label, value) => {
      const result = withDataField.apply("Customer", "update", {
        data: { data: value, meta: value },
      });

      expect(at(result, "data", "data")).toBe(value);
      expect(at(result, "data", "meta")).toBe(value);
    },
  );

  it.each(VALUES)(
    "%s in a nested create and in a nested update of a list",
    (_label, value) => {
      const result = withDataField.apply("Region", "update", {
        data: {
          customers: {
            create: { data: value },
            update: { where: { id: "c-1" }, data: { data: value } },
          },
        },
      });

      expect(at(result, "data", "customers", "create", "data")).toBe(value);
      expect(at(result, "data", "customers", "update", "data", "data")).toBe(
        value,
      );
      expect(at(result, "data", "customers", "update", "where")).toStrictEqual({
        id: "c-1",
        archivedAt: null,
      });
    },
  );

  it.each([
    ["a date", T],
    ["Prisma.DbNull", Prisma.DbNull],
    ["an instance of a class", new Money()],
  ])("%s where an object of the query is expected", (_label, value) => {
    const update = filter.apply("Deal", "update", {
      data: { customer: { update: { data: value } } },
    });
    const write = filter.apply("Customer", "create", {
      data: { contacts: value },
    });
    const row = filter.apply("Customer", "create", { data: value });

    expect(at(update, "data", "customer", "update", "data")).toBe(value);
    expect(at(write, "data", "contacts")).toBe(value);
    expect(at(row, "data")).toBe(value);
  });
});

describe("a related model with a field named data", () => {
  it("still gets the filter in the relations beside that field", () => {
    expect(
      withDataField.apply("Deal", "update", {
        data: {
          customer: {
            update: {
              data: { contacts: { deleteMany: {} } },
              contacts: { updateMany: { where: {}, data: { name: "x" } } },
            },
          },
        },
      }),
    ).toStrictEqual({
      data: {
        customer: {
          update: {
            data: { contacts: { deleteMany: {} } },
            contacts: {
              updateMany: { where: { archivedAt: null }, data: { name: "x" } },
            },
          },
        },
      },
    });
  });

  it("still has data as the written row in an update of a list", () => {
    expect(() =>
      withDataField.apply("Region", "update", {
        data: {
          customers: {
            update: {
              where: { id: "c-1" },
              data: { data: T, contacts: { deleteMany: {} } },
            },
          },
        },
      }),
    ).toThrow("Contact.deleteMany does not say what to do with archived rows.");
  });
});

const DATE_FIELD: ScopeField = {
  name: "data",
  kind: "scalar",
  type: "DateTime",
  isOptional: true,
};
const JSON_FIELD: ScopeField = { name: "data", kind: "scalar", type: "Json" };

function withCustomerFields(...fields: ScopeField[]) {
  return createArchiveFilter({
    ...ARCHIVE_DATA_MODEL,
    Customer: { fields: [...ARCHIVE_DATA_MODEL.Customer!.fields, ...fields] },
  });
}

function updateThroughDeal(update: unknown): unknown {
  return { data: { customer: { update } } };
}

describe("data in an update of a single relation is the wrapper", () => {
  it.each<[string, ScopeField[], object]>([
    ["when the model has no field data", [], {}],
    ["when the field data is a date", [DATE_FIELD], {}],
    ["when the field data is a text", [{ ...DATE_FIELD, type: "String" }], {}],
    [
      "when the field data is an enum",
      [{ ...DATE_FIELD, kind: "enum", type: "Color" }],
      {},
    ],
    ["when the field data is JSON", [JSON_FIELD], {}],
    [
      "when the field data is JSON and where stands beside it",
      [JSON_FIELD],
      { where: {} },
    ],
    [
      "when a field beside it is undefined",
      [JSON_FIELD],
      { name: undefined, where: undefined },
    ],
  ])("%s", (_label, fields, beside) => {
    const filter = withCustomerFields(...fields);

    expect(() =>
      filter.apply(
        "Deal",
        "update",
        updateThroughDeal({
          ...beside,
          data: { contacts: { deleteMany: {} } },
        }),
      ),
    ).toThrow("Contact.deleteMany does not say what to do with archived rows.");
    expect(
      filter.apply(
        "Deal",
        "update",
        updateThroughDeal({
          ...beside,
          data: { contacts: { updateMany: { where: {}, data: {} } } },
        }),
      ),
    ).toStrictEqual(
      updateThroughDeal({
        ...beside,
        data: {
          contacts: { updateMany: { where: { archivedAt: null }, data: {} } },
        },
      }),
    );
  });

  it("but not when the date field data is written with set or a date", () => {
    const filter = withCustomerFields(DATE_FIELD);

    expect(
      filter.apply("Deal", "update", updateThroughDeal({ data: { set: T } })),
    ).toStrictEqual(updateThroughDeal({ data: { set: T } }));
    expect(
      at(
        filter.apply("Deal", "update", updateThroughDeal({ data: T })),
        "data",
        "customer",
        "update",
        "data",
      ),
    ).toBe(T);
  });

  it("but not when another field stands beside it", () => {
    const json = { contacts: { deleteMany: {} } };
    const result = withCustomerFields(JSON_FIELD).apply(
      "Deal",
      "update",
      updateThroughDeal({ where: {}, name: "x", data: json }),
    );

    expect(at(result, "data", "customer", "update", "data")).toBe(json);
  });

  it("but not when the field data is a relation, which gets its own filter", () => {
    expect(
      withCustomerFields({
        name: "data",
        kind: "object",
        type: "Contact",
        isList: true,
      }).apply(
        "Deal",
        "update",
        updateThroughDeal({ data: { updateMany: { where: {}, data: {} } } }),
      ),
    ).toStrictEqual(
      updateThroughDeal({
        data: { updateMany: { where: { archivedAt: null }, data: {} } },
      }),
    );
  });
});

describe("a plain object of another kind is still a part of the query", () => {
  it.each([
    [
      "without a prototype",
      Object.assign(Object.create(null) as object, { contacts: { some: {} } }),
    ],
    [
      "from another JavaScript realm",
      runInNewContext("({ contacts: { some: {} } })") as unknown,
    ],
  ])("%s", (_label, where) => {
    expect(filter.apply("Customer", "findMany", { where })).toEqual({
      where: { contacts: { some: { archivedAt: null } }, archivedAt: null },
    });
    expect(() => filter.apply("Customer", "deleteMany", { where })).toThrow(
      ArchiveFilterError,
    );
  });
});

const EMPTY_MENTIONS: [string, unknown][] = [
  ["lt: undefined", { lt: undefined }],
  ["not: undefined", { not: undefined }],
  ["in: undefined", { in: undefined }],
  ["two undefined operators", { gte: undefined, lt: undefined }],
  ["not: {}", { not: {} }],
  ["not: { lt: undefined }", { not: { lt: undefined } }],
  ["not: { not: { lt: undefined } }", { not: { not: { lt: undefined } } }],
  ["not: {} and lt: undefined", { not: {}, lt: undefined }],
];

describe("archivedAt with only undefined operators is not a mention", () => {
  it.each(EMPTY_MENTIONS)(
    "so a read is filled in: %s",
    (_label, archivedAt) => {
      expect(
        filter.apply("Customer", "findMany", {
          where: { name: "x", archivedAt },
          include: { contacts: { where: { archivedAt } } },
        }),
      ).toStrictEqual({
        where: { name: "x", archivedAt: null },
        include: { contacts: { where: { archivedAt: null } } },
      });
    },
  );

  it.each(EMPTY_MENTIONS)(
    "also inside AND, OR and NOT: %s",
    (_label, archivedAt) => {
      for (const key of ["AND", "OR", "NOT"]) {
        expect(
          filter.apply("Customer", "findMany", {
            where: { [key]: [{ archivedAt }] },
          }),
        ).toHaveProperty("where.archivedAt", null);
      }
    },
  );

  it.each(EMPTY_MENTIONS)(
    "so a delete and an upsert are refused: %s",
    (_label, archivedAt) => {
      for (const operation of ["delete", "deleteMany", "upsert"]) {
        expect(() =>
          filter.apply("Customer", operation, {
            where: { id: "c-1", archivedAt },
            create: {},
            update: {},
          }),
        ).toThrow(
          `Customer.${operation} does not say what to do with archived rows.`,
        );
      }
    },
  );

  it.each(EMPTY_MENTIONS)(
    "so a delete is refused for a relation: %s",
    (_label, archivedAt) => {
      expect(() =>
        filter.apply("Region", "deleteMany", {
          where: { customers: { none: { archivedAt } } },
        }),
      ).toThrow(
        "Region.deleteMany does not say what to do with archived rows of customers.",
      );
      expect(() =>
        filter.apply("Customer", "update", {
          data: { contacts: { deleteMany: { archivedAt } } },
        }),
      ).toThrow(
        "Contact.deleteMany does not say what to do with archived rows.",
      );
    },
  );

  it.each([
    ["a defined operator beside it", { gte: T, lt: undefined }],
    ["not: null beside it", { not: null, in: undefined }],
    ["not with a defined operator", { not: { gte: T, lt: undefined } }],
    ["not: { not: null }", { not: { not: null } }],
    ["not with a date", { not: T }],
    ["a defined operator beside not: {}", { not: {}, lt: T }],
    ["no operator at all, which is anyArchiveState", {}],
    ["a date", T],
    ["null", null],
  ])("but it is one with %s", (_label, archivedAt) => {
    const args = { where: { archivedAt } };

    expect(filter.apply("Customer", "findMany", args)).toStrictEqual(args);
    expect(filter.apply("Customer", "deleteMany", args)).toStrictEqual(args);
  });
});

describe("a required archivedAt next to another optional date", () => {
  it("does not make the model archivable", () => {
    const fields: ScopeField[] = [
      { name: "organizationId", kind: "scalar", type: "String" },
      { name: "archivedAt", kind: "scalar", type: "DateTime" },
      { name: "closedAt", kind: "scalar", type: "DateTime", isOptional: true },
      {
        name: "archivedById",
        kind: "scalar",
        type: "String",
        isOptional: true,
      },
    ];

    expect(
      createArchiveFilter({ Thing: { fields } }).isArchivable("Thing"),
    ).toBe(false);
  });
});

describe("models with relations but without any archivable model", () => {
  const dataModel: ScopeDataModel = {
    Order: {
      fields: [
        { name: "organizationId", kind: "scalar", type: "String" },
        { name: "lines", kind: "object", type: "OrderLine", isList: true },
      ],
    },
    OrderLine: { fields: [{ name: "id", kind: "scalar", type: "String" }] },
  };

  it.each([
    ["findMany", { where: { lines: { some: {} } }, include: { lines: true } }],
    ["update", { where: {}, data: { lines: { deleteMany: {} } } }],
    ["deleteMany", { where: { lines: { none: {} } } }],
  ])("%s gets back the very same arguments", (operation, args) => {
    expect(createArchiveFilter(dataModel).apply("Order", operation, args)).toBe(
      args,
    );
  });
});
