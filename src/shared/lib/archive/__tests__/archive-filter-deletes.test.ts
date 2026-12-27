// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createArchiveFilter } from "../archive-filter";
import { ArchiveFilterError } from "../archive-filter-error";
import { ARCHIVE_DATA_MODEL } from "./archive-data-model.fixture";

const filter = createArchiveFilter(ARCHIVE_DATA_MODEL);

function refusalOf(model: string, operation: string, args: unknown): unknown {
  try {
    filter.apply(model, operation, args);
  } catch (error) {
    return error;
  }
  return "not refused";
}

function expectRefused(
  error: unknown,
  model: string,
  operation: string,
  relation: string,
): void {
  expect(error).toBeInstanceOf(ArchiveFilterError);
  expect(error).toMatchObject({ model, operation, relation });
}

const SILENT_CONDITIONS: [string, unknown, string][] = [
  ["some", { customers: { some: {} } }, "customers"],
  ["none", { customers: { none: {} } }, "customers"],
  ["every", { customers: { every: { name: "x" } } }, "customers"],
  [
    "an undefined mention",
    { customers: { none: { archivedAt: undefined } } },
    "customers",
  ],
  [
    "a mention only next to it",
    { customers: { some: { archivedAt: {} }, none: { name: "x" } } },
    "customers",
  ],
  ["NOT with some", { NOT: { customers: { some: {} } } }, "customers"],
  [
    "a list of NOT with some",
    { NOT: [{ customers: { some: {} } }] },
    "customers",
  ],
  ["AND", { AND: [{ name: "x" }, { customers: { none: {} } }] }, "customers"],
  ["OR", { OR: [{ name: "x" }, { customers: { none: {} } }] }, "customers"],
  [
    "NOT in OR in AND",
    { AND: [{ OR: [{ NOT: { customers: { some: {} } } }] }] },
    "customers",
  ],
  [
    "a list two levels deep",
    { customers: { some: { archivedAt: {}, contacts: { none: {} } } } },
    "contacts",
  ],
  [
    "a list behind a list of a model that is not archivable",
    {
      customers: {
        some: {
          archivedAt: {},
          deals: { some: { customer: { contacts: { some: {} } } } },
        },
      },
    },
    "contacts",
  ],
];

const SPOKEN_CONDITIONS: [string, unknown][] = [
  ["some", { customers: { some: { archivedAt: null } } }],
  ["none", { customers: { none: { archivedAt: {} } } }],
  ["every", { customers: { every: { archivedAt: { not: null } } } }],
  ["NOT with some", { NOT: { customers: { some: { archivedAt: {} } } } }],
  [
    "a mention inside OR",
    {
      customers: { none: { OR: [{ name: "x" }, { archivedAt: null }] } },
    },
  ],
  [
    "a mention on both levels",
    {
      customers: {
        none: { archivedAt: {}, contacts: { some: { archivedAt: null } } },
      },
    },
  ],
];

const PLAIN_CONDITIONS: [string, unknown][] = [
  ["its own fields", { organizationId: "org-a", name: "x" }],
  ["an undefined operator", { customers: { none: undefined } }],
  ["an undefined relation", { customers: undefined }],
];

describe.each(["delete", "deleteMany"])(
  "%s of a model that is not archivable",
  (operation) => {
    it.each(SILENT_CONDITIONS)(
      "is refused when a list of archivable rows says nothing about them: %s",
      (_label, where, relation) => {
        expectRefused(
          refusalOf("Region", operation, { where }),
          "Region",
          operation,
          relation,
        );
      },
    );

    it.each([...SPOKEN_CONDITIONS, ...PLAIN_CONDITIONS])(
      "stays as it is with %s",
      (_label, where) => {
        expect(filter.apply("Region", operation, { where })).toStrictEqual({
          where,
        });
      },
    );
  },
);

describe("a delete that does not mention archivedAt itself either", () => {
  it("is refused without the name of a relation", () => {
    const error = refusalOf("Customer", "deleteMany", {
      where: { contacts: { none: {} } },
    });

    expect(error).toMatchObject({ model: "Customer", operation: "deleteMany" });
    expect((error as ArchiveFilterError).relation).toBeUndefined();
  });
});

describe("a delete with a condition on a single relation", () => {
  it.each([
    ["the short form", { customer: { contacts: { some: {} } } }],
    ["is", { customer: { is: { contacts: { none: {} } } } }],
    ["isNot", { customer: { isNot: { contacts: { some: {} } } } }],
  ])("is refused for a silent list behind %s", (_label, where) => {
    expectRefused(
      refusalOf("Deal", "deleteMany", { where }),
      "Deal",
      "deleteMany",
      "contacts",
    );
  });

  it.each([
    ["the short form", { customer: { name: "x" } }],
    ["is", { customer: { is: { name: "x" } } }],
    ["isNot", { customer: { isNot: { name: "x" } } }],
    [
      "a list behind it that mentions archivedAt",
      { customer: { contacts: { some: { archivedAt: {} } } } },
    ],
  ])("stays as it is with %s", (_label, where) => {
    expect(filter.apply("Deal", "deleteMany", { where })).toStrictEqual({
      where,
    });
  });
});

describe("a delete of an archivable model that mentions archivedAt", () => {
  it.each(["some", "none", "every"])(
    "is refused when %s of an archivable list does not",
    (operator) => {
      expectRefused(
        refusalOf("Customer", "deleteMany", {
          where: { archivedAt: {}, contacts: { [operator]: { name: "x" } } },
        }),
        "Customer",
        "deleteMany",
        "contacts",
      );
    },
  );

  it.each([
    [
      "an archivable list that mentions it",
      { contacts: { none: { archivedAt: {} } } },
    ],
    ["a list of a model that is not archivable", { deals: { none: {} } }],
  ])("stays as it is with %s", (_label, condition) => {
    const args = { where: { archivedAt: {}, ...condition } };

    expect(filter.apply("Customer", "deleteMany", args)).toStrictEqual(args);
  });

  it("is refused for a silent list of the model itself", () => {
    expectRefused(
      refusalOf("Folder", "deleteMany", {
        where: { archivedAt: {}, children: { none: {} } },
      }),
      "Folder",
      "deleteMany",
      "children",
    );
  });
});

describe("a nested delete with a condition on a list of archivable rows", () => {
  const SILENT = { customer: { contacts: { some: {} } } };
  const SPOKEN = { customer: { contacts: { some: { archivedAt: {} } } } };

  it.each([
    [
      "Customer",
      { deals: { deleteMany: SILENT } },
      "Deal",
      "deleteMany",
      "contacts",
    ],
    [
      "Customer",
      { deals: { deleteMany: [SPOKEN, SILENT] } },
      "Deal",
      "deleteMany",
      "contacts",
    ],
    [
      "Customer",
      { deals: { delete: { id: "d-1", ...SILENT } } },
      "Deal",
      "delete",
      "contacts",
    ],
    [
      "Region",
      { customers: { deleteMany: { archivedAt: {}, contacts: { none: {} } } } },
      "Customer",
      "deleteMany",
      "contacts",
    ],
    [
      "Customer",
      { region: { delete: { customers: { none: {} } } } },
      "Region",
      "delete",
      "customers",
    ],
  ])(
    "in %s is refused under its own model: %j",
    (model, data, deleted, operation, relation) => {
      expectRefused(
        refusalOf(model, "update", { data }),
        deleted,
        operation,
        relation,
      );
    },
  );

  it.each([
    ["deleteMany", { deals: { deleteMany: SPOKEN } }],
    ["delete", { deals: { delete: { id: "d-1", ...SPOKEN } } }],
    ["a delete without a relation", { deals: { deleteMany: { name: "x" } } }],
    [
      "a delete of a single relation",
      { region: { delete: { customers: { none: { archivedAt: {} } } } } },
    ],
  ])(
    "stays as it is when the list mentions archivedAt or is absent: %s",
    (_label, data) => {
      const args = { where: { archivedAt: null }, data };

      expect(filter.apply("Customer", "update", args)).toStrictEqual(args);
    },
  );
});

describe("the same condition outside a delete", () => {
  it.each(["findMany", "count", "updateMany"])(
    "is filled in for %s",
    (operation) => {
      expect(
        filter.apply("Region", operation, {
          where: { NOT: { customers: { some: {} } }, customers: { none: {} } },
        }),
      ).toStrictEqual({
        where: {
          NOT: { customers: { some: { archivedAt: null } } },
          customers: { none: { archivedAt: null } },
        },
      });
    },
  );

  it("is filled in for an upsert that mentions archivedAt itself", () => {
    expect(
      filter.apply("Customer", "upsert", {
        where: { id: "c-1", archivedAt: {}, contacts: { none: {} } },
        create: { name: "x" },
        update: { name: "y" },
      }),
    ).toStrictEqual({
      where: {
        id: "c-1",
        archivedAt: {},
        contacts: { none: { archivedAt: null } },
      },
      create: { name: "x" },
      update: { name: "y" },
    });
  });

  it("is filled in for a nested connectOrCreate that mentions archivedAt itself", () => {
    expect(
      filter.apply("Region", "update", {
        data: {
          customers: {
            connectOrCreate: {
              where: { id: "c-1", archivedAt: {}, contacts: { some: {} } },
              create: { name: "x" },
            },
          },
        },
      }),
    ).toStrictEqual({
      data: {
        customers: {
          connectOrCreate: {
            where: {
              id: "c-1",
              archivedAt: {},
              contacts: { some: { archivedAt: null } },
            },
            create: { name: "x" },
          },
        },
      },
    });
  });
});
