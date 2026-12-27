// @vitest-environment node
import { describe, expect, it } from "vitest";
import type {
  ScopeDataModel,
  ScopeField,
} from "@/shared/lib/tenant-scope/tenant-scope";
import { createArchiveFilter } from "../archive-filter";
import { ArchiveFilterError } from "../archive-filter-error";
import { ARCHIVE_DATA_MODEL } from "./archive-data-model.fixture";

const ORGANIZATION: ScopeField = {
  name: "organizationId",
  kind: "scalar",
  type: "String",
};
const ARCHIVED_AT: ScopeField = {
  name: "archivedAt",
  kind: "scalar",
  type: "DateTime",
  isOptional: true,
};
const ARCHIVED_BY: ScopeField = {
  name: "archivedById",
  kind: "scalar",
  type: "String",
  isOptional: true,
};
const listOf = (name: string, type: string): ScopeField => ({
  name,
  type,
  kind: "object",
  isList: true,
});

const LOOKALIKES: [string, ScopeField[]][] = [
  ["without archivedById", [ORGANIZATION, ARCHIVED_AT]],
  ["without organizationId", [ARCHIVED_AT, ARCHIVED_BY]],
  [
    "whose archivedAt is a Boolean",
    [ORGANIZATION, { ...ARCHIVED_AT, type: "Boolean" }, ARCHIVED_BY],
  ],
  [
    "whose archivedAt is a String",
    [ORGANIZATION, { ...ARCHIVED_AT, type: "String" }, ARCHIVED_BY],
  ],
  [
    "whose archivedById is a relation",
    [
      ORGANIZATION,
      ARCHIVED_AT,
      { name: "archivedById", kind: "object", type: "Customer", isList: false },
    ],
  ],
];

function modelWithLogs(logFields: ScopeField[]): ScopeDataModel {
  return {
    Log: { fields: logFields },
    Customer: {
      fields: [
        ORGANIZATION,
        ARCHIVED_AT,
        ARCHIVED_BY,
        listOf("logs", "Log"),
        listOf("contacts", "Contact"),
      ],
    },
    Contact: { fields: [ORGANIZATION, ARCHIVED_AT, ARCHIVED_BY] },
  };
}

describe.each(LOOKALIKES)("a model %s", (_label, fields) => {
  const filter = createArchiveFilter(modelWithLogs(fields));

  it("is not archivable", () => {
    expect(filter.isArchivable("Log")).toBe(false);
  });

  it.each([
    ["findMany", { where: { archivedAt: null } }],
    ["findMany", { where: { name: "x" } }],
    ["update", { where: { id: "l-1" }, data: { name: "x" } }],
    ["delete", { where: { id: "l-1" } }],
    ["deleteMany", undefined],
    ["upsert", { where: { id: "l-1" }, create: {}, update: {} }],
  ])("keeps %s with %j", (operation, args) => {
    expect(filter.apply("Log", operation, args)).toStrictEqual(args);
  });

  it.each([
    ["some", { some: {} }],
    ["none", { none: { name: "x" } }],
    ["every", { every: { name: "x" } }],
    ["some with its own archivedAt", { some: { archivedAt: { not: null } } }],
  ])(
    "gets no filter as a relation under %s, and its archivedAt is no mention",
    (_operator, logs) => {
      expect(
        filter.apply("Customer", "findMany", { where: { logs } }),
      ).toStrictEqual({ where: { logs, archivedAt: null } });
      expect(() =>
        filter.apply("Customer", "deleteMany", { where: { logs } }),
      ).toThrow(ArchiveFilterError);
    },
  );

  it("does not stop a delete that asks for its rows", () => {
    const args = { where: { archivedAt: {}, logs: { none: {} } } };

    expect(filter.apply("Customer", "deleteMany", args)).toStrictEqual(args);
  });

  it("keeps its projection, its count and its nested writes", () => {
    expect(
      filter.apply("Customer", "update", {
        where: { archivedAt: null },
        data: { logs: { deleteMany: {}, updateMany: { where: {}, data: {} } } },
        include: { logs: true, _count: true },
      }),
    ).toStrictEqual({
      where: { archivedAt: null },
      data: { logs: { deleteMany: {}, updateMany: { where: {}, data: {} } } },
      include: {
        logs: true,
        _count: {
          select: { logs: true, contacts: { where: { archivedAt: null } } },
        },
      },
    });
  });
});

describe("a list of members with the columns of an archive", () => {
  const filter = createArchiveFilter({
    ...modelWithLogs([ORGANIZATION]),
    Member: { fields: [ORGANIZATION, ARCHIVED_AT, ARCHIVED_BY] },
    Team: {
      fields: [listOf("members", "Member"), listOf("customers", "Customer")],
    },
  });

  it("is never filtered", () => {
    expect(
      filter.apply("Team", "findMany", {
        where: { members: { none: {} } },
        include: { members: true, _count: true },
      }),
    ).toStrictEqual({
      where: { members: { none: {} } },
      include: {
        members: true,
        _count: {
          select: {
            members: true,
            customers: { where: { archivedAt: null } },
          },
        },
      },
    });
  });

  it("does not stop a delete", () => {
    const args = { where: { members: { none: {} } } };

    expect(filter.apply("Team", "deleteMany", args)).toStrictEqual(args);
  });
});

describe("_count: true on a model without a list of archivable rows", () => {
  it.each(["include", "select"])("stays as it is written in %s", (key) => {
    const filter = createArchiveFilter({
      ...modelWithLogs([ORGANIZATION]),
      Visit: {
        fields: [
          listOf("logs", "Log"),
          { name: "customer", kind: "object", type: "Customer", isList: false },
        ],
      },
    });
    const args = { [key]: { _count: true, customer: true } };

    expect(filter.apply("Visit", "findMany", args)).toStrictEqual(args);
  });

  it("stays as it is written on an archivable model, which still gets its own filter", () => {
    const filter = createArchiveFilter(modelWithLogs([ORGANIZATION]));

    expect(
      filter.apply("Contact", "findMany", { include: { _count: true } }),
    ).toStrictEqual({
      where: { archivedAt: null },
      include: { _count: true },
    });
  });
});

describe("a model that reaches archivable rows only after several relations", () => {
  const chain = createArchiveFilter({
    First: { fields: [listOf("seconds", "Second")] },
    Second: { fields: [listOf("thirds", "Third")] },
    Third: { fields: [listOf("customers", "Customer")] },
    ...modelWithLogs([ORGANIZATION]),
  });

  it("is still filled in", () => {
    expect(
      chain.apply("First", "findMany", {
        where: {
          seconds: { every: { thirds: { some: { customers: { some: {} } } } } },
        },
      }),
    ).toStrictEqual({
      where: {
        seconds: {
          every: {
            thirds: {
              some: { customers: { some: { archivedAt: null } } },
            },
          },
        },
      },
    });
  });

  it("is still refused in a delete", () => {
    expect(() =>
      chain.apply("First", "deleteMany", {
        where: {
          seconds: { none: { thirds: { some: { customers: { some: {} } } } } },
        },
      }),
    ).toThrow(
      "First.deleteMany does not say what to do with archived rows of customers.",
    );
  });
});

describe("arguments that are not objects", () => {
  const filter = createArchiveFilter(ARCHIVE_DATA_MODEL);

  it.each([
    ["null", null],
    ["a text", "x"],
    ["a list", [{ name: "x" }]],
  ])("passes a where on that is %s, so Prisma refuses it", (_label, where) => {
    expect(filter.apply("Customer", "findMany", { where })).toStrictEqual({
      where,
    });
    expect(
      filter.apply("Region", "findMany", {
        where,
        include: { customers: { where } },
      }),
    ).toStrictEqual({ where, include: { customers: { where } } });
  });

  it.each([
    ["null", null],
    ["a text", "x"],
    ["a list", [{ archivedAt: null }]],
  ])("does not take a where for a mention that is %s", (_label, where) => {
    expect(() => filter.apply("Customer", "deleteMany", { where })).toThrow(
      ArchiveFilterError,
    );
  });

  it("passes arguments on that are a text", () => {
    expect(filter.apply("Customer", "findMany", "x")).toBe("x");
  });

  it("passes data on that is not an object", () => {
    const args = {
      where: { archivedAt: null },
      data: { contacts: null, name: "x" },
    };

    expect(filter.apply("Customer", "update", args)).toStrictEqual(args);
    expect(filter.apply("Customer", "create", { data: null })).toStrictEqual({
      data: null,
    });
  });
});

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

describe("arguments the caller has frozen", () => {
  const filter = createArchiveFilter(ARCHIVE_DATA_MODEL);

  it("are read and not changed by an upsert with nested writes", () => {
    const build = () => ({
      where: {
        id: "c-1",
        archivedAt: {},
        NOT: [{ contacts: { every: { name: "x", OR: [] } } }],
      },
      create: { contacts: { create: [{ name: "x" }] } },
      update: {
        contacts: {
          update: [{ where: { id: "k-1" }, data: { name: "x" } }],
          upsert: {
            where: { id: "k-2", archivedAt: {} },
            create: {},
            update: { notes: { updateMany: { where: {}, data: {} } } },
          },
        },
      },
      select: { _count: { select: { contacts: true } }, deals: true },
    });
    const args = deepFreeze(build());

    expect(filter.apply("Customer", "upsert", args)).toStrictEqual({
      where: {
        id: "c-1",
        archivedAt: {},
        NOT: [
          {
            contacts: {
              every: {
                AND: [
                  {
                    OR: [
                      { archivedAt: { not: null } },
                      { AND: [{ archivedAt: null }, { name: "x" }] },
                    ],
                  },
                  { OR: [{ archivedAt: { not: null } }] },
                ],
              },
            },
          },
        ],
      },
      create: { contacts: { create: [{ name: "x" }] } },
      update: {
        contacts: {
          update: [
            { where: { id: "k-1", archivedAt: null }, data: { name: "x" } },
          ],
          upsert: {
            where: { id: "k-2", archivedAt: {} },
            create: {},
            update: {
              notes: { updateMany: { where: { archivedAt: null }, data: {} } },
            },
          },
        },
      },
      select: {
        _count: { select: { contacts: { where: { archivedAt: null } } } },
        deals: true,
      },
    });
    expect(args).toStrictEqual(build());
  });

  it("are read and not changed by a delete", () => {
    const args = deepFreeze({
      where: { archivedAt: {}, contacts: { none: { archivedAt: null } } },
      include: { contacts: true },
    });

    expect(filter.apply("Customer", "delete", args)).toStrictEqual({
      where: { archivedAt: {}, contacts: { none: { archivedAt: null } } },
      include: { contacts: { where: { archivedAt: null } } },
    });
    expect(args).toStrictEqual({
      where: { archivedAt: {}, contacts: { none: { archivedAt: null } } },
      include: { contacts: true },
    });
  });

  it("are not changed by a delete that is refused", () => {
    const args = deepFreeze({ where: { contacts: { none: {} } } });

    expect(() => filter.apply("Customer", "deleteMany", args)).toThrow(
      ArchiveFilterError,
    );
    expect(args).toStrictEqual({ where: { contacts: { none: {} } } });
  });
});
