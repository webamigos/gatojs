// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createArchiveFilter } from "../archive-filter";
import { ARCHIVE_DATA_MODEL } from "./archive-data-model.fixture";

const filter = createArchiveFilter(ARCHIVE_DATA_MODEL);

function read(model: string, args: unknown): unknown {
  return filter.apply(model, "findMany", args);
}

function customersWhere(where: Record<string, unknown>): unknown {
  return read("Customer", { where: { ...where, archivedAt: {} } });
}

describe.each(["include", "select"])("a relation in %s", (key) => {
  it.each([
    ["true", true, { where: { archivedAt: null } }],
    ["an empty object", {}, { where: { archivedAt: null } }],
    [
      "a where and a take",
      { where: { organizationId: "org-a" }, take: 5 },
      { where: { organizationId: "org-a", archivedAt: null }, take: 5 },
    ],
    [
      "an undefined archivedAt",
      { where: { archivedAt: undefined } },
      { where: { archivedAt: null } },
    ],
    [
      "its own order",
      { orderBy: { archivedAt: "asc" }, cursor: { id: "k-1" } },
      {
        where: { archivedAt: null },
        orderBy: { archivedAt: "asc" },
        cursor: { id: "k-1" },
      },
    ],
  ])("that is a list and has %s gets the filter", (_label, value, expected) => {
    expect(
      read("Customer", {
        where: { archivedAt: {} },
        [key]: { contacts: value },
      }),
    ).toStrictEqual({
      where: { archivedAt: {} },
      [key]: { contacts: expected },
    });
  });

  it.each([
    ["false", false],
    ["undefined", undefined],
    ["its own mention", { where: { archivedAt: { not: null } } }],
    ["a mention inside OR", { where: { OR: [{ archivedAt: {} }] } }],
  ])("that is a list and has %s stays as it is", (_label, value) => {
    expect(
      read("Customer", {
        where: { archivedAt: {} },
        [key]: { contacts: value },
      }),
    ).toStrictEqual({
      where: { archivedAt: {} },
      [key]: { contacts: value },
    });
  });

  it("stays as it is for a list of a model that is not archivable", () => {
    expect(
      read("Customer", { where: { archivedAt: {} }, [key]: { deals: true } }),
    ).toStrictEqual({ where: { archivedAt: {} }, [key]: { deals: true } });
  });

  it("stays as it is for a single relation", () => {
    expect(read("Deal", { [key]: { customer: true } })).toStrictEqual({
      [key]: { customer: true },
    });
  });

  it("gets the filter below a single relation, which gets no where", () => {
    expect(
      read("Deal", {
        [key]: { customer: { [key]: { contacts: true } } },
      }),
    ).toStrictEqual({
      [key]: {
        customer: { [key]: { contacts: { where: { archivedAt: null } } } },
      },
    });
  });
});

describe("relations at any depth of a read", () => {
  it("are filtered under a model that is not archivable", () => {
    expect(
      read("Region", {
        where: { organizationId: "org-a" },
        include: { customers: { include: { contacts: true, deals: true } } },
      }),
    ).toStrictEqual({
      where: { organizationId: "org-a" },
      include: {
        customers: {
          where: { archivedAt: null },
          include: { contacts: { where: { archivedAt: null } }, deals: true },
        },
      },
    });
  });

  it("are filtered through a list of a model that is not archivable", () => {
    expect(
      read("Customer", {
        select: {
          name: true,
          deals: { select: { customer: { select: { contacts: true } } } },
        },
      }),
    ).toStrictEqual({
      where: { archivedAt: null },
      select: {
        name: true,
        deals: {
          select: {
            customer: {
              select: { contacts: { where: { archivedAt: null } } },
            },
          },
        },
      },
    });
  });

  it("need their own mention on every level", () => {
    expect(
      read("Region", {
        include: {
          customers: {
            where: { archivedAt: { not: null } },
            include: { contacts: { include: { notes: true } } },
          },
        },
      }),
    ).toStrictEqual({
      include: {
        customers: {
          where: { archivedAt: { not: null } },
          include: {
            contacts: {
              where: { archivedAt: null },
              include: { notes: { where: { archivedAt: null } } },
            },
          },
        },
      },
    });
  });

  it("of a model to itself hide archived children and show the parent", () => {
    expect(
      read("Folder", {
        include: {
          parent: { include: { children: true } },
          children: { include: { children: true, parent: true } },
        },
      }),
    ).toStrictEqual({
      where: { archivedAt: null },
      include: {
        parent: { include: { children: { where: { archivedAt: null } } } },
        children: {
          where: { archivedAt: null },
          include: { children: { where: { archivedAt: null } }, parent: true },
        },
      },
    });
  });

  it("filter the conditions inside the where of an included list", () => {
    expect(
      read("Region", {
        include: { customers: { where: { contacts: { some: {} } } } },
      }),
    ).toStrictEqual({
      include: {
        customers: {
          where: {
            contacts: { some: { archivedAt: null } },
            archivedAt: null,
          },
        },
      },
    });
  });
});

describe("_count", () => {
  it.each(["include", "select"])(
    "true in %s becomes a list of the list relations, filtered where the model is archivable",
    (key) => {
      expect(
        read("Customer", {
          where: { archivedAt: {} },
          [key]: { _count: true },
        }),
      ).toStrictEqual({
        where: { archivedAt: {} },
        [key]: {
          _count: {
            select: { contacts: { where: { archivedAt: null } }, deals: true },
          },
        },
      });
    },
  );

  it("is filtered on a model that is not archivable", () => {
    expect(read("Region", { include: { _count: true } })).toStrictEqual({
      include: {
        _count: { select: { customers: { where: { archivedAt: null } } } },
      },
    });
  });

  it("leaves out the parent of a relation of a model to itself", () => {
    expect(
      read("Folder", { where: { archivedAt: {} }, include: { _count: true } }),
    ).toStrictEqual({
      where: { archivedAt: {} },
      include: {
        _count: { select: { children: { where: { archivedAt: null } } } },
      },
    });
  });

  it("is filtered inside an included relation", () => {
    expect(
      read("Deal", {
        include: { customer: { include: { _count: true } } },
      }),
    ).toStrictEqual({
      include: {
        customer: {
          include: {
            _count: {
              select: {
                contacts: { where: { archivedAt: null } },
                deals: true,
              },
            },
          },
        },
      },
    });
  });

  it.each([
    ["true", true, { where: { archivedAt: null } }],
    [
      "a where",
      { where: { name: "x" } },
      { where: { name: "x", archivedAt: null } },
    ],
    [
      "a mention",
      { where: { archivedAt: { not: null } } },
      { where: { archivedAt: { not: null } } },
    ],
    ["false", false, false],
  ])(
    "with a written list of relations handles %s",
    (_label, value, expected) => {
      expect(
        read("Region", {
          include: { _count: { select: { customers: value } } },
        }),
      ).toStrictEqual({
        include: { _count: { select: { customers: expected } } },
      });
    },
  );

  it.each([false, undefined])("stays as it is with %s", (value) => {
    expect(read("Region", { include: { _count: value } })).toStrictEqual({
      include: { _count: value },
    });
  });

  it.each([
    ["aggregate", { _count: true }],
    ["aggregate", { _count: { _all: true, name: true }, _max: { name: true } }],
    ["groupBy", { by: ["name"], _count: true }],
    ["groupBy", { by: ["name"], _count: { _all: true } }],
    ["count", { select: { _all: true, name: true } }],
  ])("that counts rows in %s keeps its shape: %j", (operation, args) => {
    expect(filter.apply("Customer", operation, args)).toStrictEqual({
      ...args,
      where: { archivedAt: null },
    });
  });
});

describe("a filter on a list relation", () => {
  it.each([
    ["some without a condition", { some: {} }, { some: { archivedAt: null } }],
    [
      "some with a condition",
      { some: { name: "x" } },
      { some: { name: "x", archivedAt: null } },
    ],
    ["none without a condition", { none: {} }, { none: { archivedAt: null } }],
    [
      "none with a condition",
      { none: { name: "x" } },
      { none: { name: "x", archivedAt: null } },
    ],
    [
      "every, which becomes archived or matches",
      { every: { name: "x" } },
      { every: { OR: [{ archivedAt: { not: null } }, { name: "x" }] } },
    ],
    [
      "every with two conditions",
      { every: { name: "x", organizationId: "org-a" } },
      {
        every: {
          OR: [
            { archivedAt: { not: null } },
            { name: "x", organizationId: "org-a" },
          ],
        },
      },
    ],
    [
      "every with its own OR",
      { every: { OR: [{ name: "x" }, { name: "y" }] } },
      {
        every: {
          OR: [
            { archivedAt: { not: null } },
            { OR: [{ name: "x" }, { name: "y" }] },
          ],
        },
      },
    ],
    [
      "all three at once",
      { some: { name: "x" }, none: { name: "y" }, every: { name: "z" } },
      {
        some: { name: "x", archivedAt: null },
        none: { name: "y", archivedAt: null },
        every: { OR: [{ archivedAt: { not: null } }, { name: "z" }] },
      },
    ],
  ])("handles %s", (_label, contacts, expected) => {
    expect(customersWhere({ contacts })).toStrictEqual({
      where: { contacts: expected, archivedAt: {} },
    });
  });

  it.each([
    ["some with a mention", { some: { archivedAt: { not: null } } }],
    ["none with a mention", { none: { archivedAt: {} } }],
    ["every with a mention", { every: { archivedAt: null } }],
    [
      "every with a mention inside AND",
      { every: { AND: [{ name: "x" }, { archivedAt: {} }] } },
    ],
    ["some that is undefined", { some: undefined }],
    ["none that is undefined", { none: undefined }],
    ["every that is undefined", { every: undefined }],
  ])("leaves %s as it is", (_label, contacts) => {
    expect(customersWhere({ contacts })).toStrictEqual({
      where: { contacts, archivedAt: {} },
    });
  });

  it.each([
    ["AND", { AND: [{ contacts: { some: { name: "x" } } }] }],
    ["OR", { OR: [{ contacts: { some: { name: "x" } } }] }],
    ["NOT", { NOT: [{ contacts: { some: { name: "x" } } }] }],
  ])("is filled in inside a list of %s", (key, where) => {
    expect(read("Customer", { where })).toStrictEqual({
      where: {
        [key]: [{ contacts: { some: { name: "x", archivedAt: null } } }],
        archivedAt: null,
      },
    });
  });

  it("is filled in inside NOT that is an object", () => {
    expect(
      read("Customer", { where: { NOT: { contacts: { some: {} } } } }),
    ).toStrictEqual({
      where: {
        NOT: { contacts: { some: { archivedAt: null } } },
        archivedAt: null,
      },
    });
  });

  it.each(["some", "none", "every"])(
    "leaves %s of a model that is not archivable as it is",
    (operator) => {
      expect(
        customersWhere({ deals: { [operator]: { name: "x" } } }),
      ).toStrictEqual({
        where: { deals: { [operator]: { name: "x" } }, archivedAt: {} },
      });
    },
  );

  it("is filled in on every level of a nested some", () => {
    expect(
      read("Region", {
        where: {
          customers: { some: { contacts: { some: { notes: { none: {} } } } } },
        },
      }),
    ).toStrictEqual({
      where: {
        customers: {
          some: {
            contacts: {
              some: {
                notes: { none: { archivedAt: null } },
                archivedAt: null,
              },
            },
            archivedAt: null,
          },
        },
      },
    });
  });

  it("is filled in inside the condition of every", () => {
    expect(
      read("Region", {
        where: { customers: { every: { contacts: { some: {} } } } },
      }),
    ).toStrictEqual({
      where: {
        customers: {
          every: {
            OR: [
              { archivedAt: { not: null } },
              { contacts: { some: { archivedAt: null } } },
            ],
          },
        },
      },
    });
  });

  it("is filled in below a level with its own mention", () => {
    expect(
      read("Region", {
        where: {
          customers: { every: { archivedAt: {}, contacts: { some: {} } } },
        },
      }),
    ).toStrictEqual({
      where: {
        customers: {
          every: {
            archivedAt: {},
            contacts: { some: { archivedAt: null } },
          },
        },
      },
    });
  });

  it("of a model to itself is filled in", () => {
    expect(
      read("Folder", {
        where: { children: { some: { children: { none: {} } } } },
      }),
    ).toStrictEqual({
      where: {
        children: {
          some: { children: { none: { archivedAt: null } }, archivedAt: null },
        },
        archivedAt: null,
      },
    });
  });
});

describe("a filter on a single relation", () => {
  it.each([
    ["the short form", { customer: { name: "x" } }],
    ["is", { customer: { is: { name: "x" } } }],
    ["isNot", { customer: { isNot: { name: "x" } } }],
  ])("stays as it is in %s", (_label, where) => {
    expect(read("Deal", { where })).toStrictEqual({ where });
  });

  it.each([
    ["null", { region: null }],
    ["is: null", { region: { is: null } }],
  ])("stays as it is with %s", (_label, where) => {
    expect(customersWhere(where)).toStrictEqual({
      where: { ...where, archivedAt: {} },
    });
  });

  it.each([
    [
      "the short form",
      { customer: { contacts: { some: {} } } },
      { customer: { contacts: { some: { archivedAt: null } } } },
    ],
    [
      "is",
      { customer: { is: { contacts: { some: {} } } } },
      { customer: { is: { contacts: { some: { archivedAt: null } } } } },
    ],
    [
      "isNot",
      { customer: { isNot: { contacts: { some: {} } } } },
      { customer: { isNot: { contacts: { some: { archivedAt: null } } } } },
    ],
  ])(
    "gets the filter for a list inside %s and nothing for itself",
    (_label, where, expected) => {
      expect(read("Deal", { where })).toStrictEqual({ where: expected });
    },
  );
});
