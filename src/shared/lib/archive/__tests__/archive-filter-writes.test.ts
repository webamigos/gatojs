// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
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

function expectRefused(error: unknown, model: string, operation: string): void {
  expect(error).toBeInstanceOf(ArchiveFilterError);
  expect(error).toMatchObject({ model, operation });
}

type Outcome = "filled" | "refused" | "untouched";

const TOP_LEVEL: Record<
  keyof Prisma.TypeMap["model"]["Organization"]["operations"],
  Outcome
> = {
  findUnique: "filled",
  findUniqueOrThrow: "filled",
  findFirst: "filled",
  findFirstOrThrow: "filled",
  findMany: "filled",
  aggregate: "filled",
  groupBy: "filled",
  count: "filled",
  update: "filled",
  updateMany: "filled",
  updateManyAndReturn: "filled",
  delete: "refused",
  deleteMany: "refused",
  upsert: "refused",
  create: "untouched",
  createMany: "untouched",
  createManyAndReturn: "untouched",
};

const NESTED: Record<
  keyof Prisma.MemberUpdateManyWithoutOrganizationNestedInput,
  { payload: unknown; outcome: Outcome; filled?: unknown }
> = {
  update: {
    payload: { where: { id: "k-1" }, data: { name: "x" } },
    outcome: "filled",
    filled: { where: { id: "k-1", archivedAt: null }, data: { name: "x" } },
  },
  updateMany: {
    payload: { where: {}, data: { name: "x" } },
    outcome: "filled",
    filled: { where: { archivedAt: null }, data: { name: "x" } },
  },
  delete: { payload: { id: "k-1" }, outcome: "refused" },
  deleteMany: { payload: {}, outcome: "refused" },
  upsert: {
    payload: {
      where: { id: "k-1" },
      create: { name: "x" },
      update: { name: "x" },
    },
    outcome: "refused",
  },
  connectOrCreate: {
    payload: { where: { id: "k-1" }, create: { name: "x" } },
    outcome: "refused",
  },
  create: { payload: { name: "x" }, outcome: "untouched" },
  createMany: { payload: { data: [{ name: "x" }] }, outcome: "untouched" },
  connect: { payload: { id: "k-1" }, outcome: "untouched" },
  set: { payload: [{ id: "k-1" }], outcome: "untouched" },
  disconnect: { payload: { id: "k-1" }, outcome: "untouched" },
};

function namesWith(outcome: Outcome): string[] {
  return Object.entries(TOP_LEVEL)
    .filter(([, value]) => value === outcome)
    .map(([operation]) => operation);
}

describe("every operation of Prisma on an archivable model", () => {
  it.each(namesWith("filled"))("%s is filled in", (operation) => {
    expect(
      filter.apply("Customer", operation, { where: { name: "x" } }),
    ).toStrictEqual({ where: { name: "x", archivedAt: null } });
  });

  it.each(namesWith("refused"))("%s is refused", (operation) => {
    expectRefused(
      refusalOf("Customer", operation, {
        where: { name: "x" },
        create: {},
        update: {},
      }),
      "Customer",
      operation,
    );
  });

  it.each(namesWith("untouched"))("%s is not touched", (operation) => {
    expect(
      filter.apply("Customer", operation, { data: { name: "x" } }),
    ).toStrictEqual({ data: { name: "x" } });
  });
});

describe("a delete or an upsert that does not mention archivedAt", () => {
  it("is refused with a text that says what to add", () => {
    expect(
      refusalOf("Customer", "deleteMany", {
        where: { organizationId: "org-a" },
      }),
    ).toHaveProperty(
      "message",
      "Customer.deleteMany does not say what to do with archived rows. Add archivedAt to its where: null, archivedOnly or anyArchiveState.",
    );
  });

  it.each([
    ["no arguments", undefined],
    ["an empty object", {}],
    ["an undefined archivedAt", { where: { archivedAt: undefined } }],
    [
      "a mention only in a relation",
      { where: { contacts: { some: { archivedAt: {} } } } },
    ],
  ])("is refused with %s", (_label, args) => {
    expectRefused(
      refusalOf("Customer", "deleteMany", args),
      "Customer",
      "deleteMany",
    );
  });

  it("is refused as an upsert with archivedAt only in the written data", () => {
    expectRefused(
      refusalOf("Customer", "upsert", {
        where: { id: "c-1" },
        create: { archivedAt: null },
        update: { archivedAt: null },
      }),
      "Customer",
      "upsert",
    );
  });
});

describe("a delete or an upsert that mentions archivedAt", () => {
  it.each([
    ["delete", { where: { id: "c-1", archivedAt: {} } }],
    ["deleteMany", { where: { organizationId: "org-a", archivedAt: {} } }],
    ["deleteMany", { where: { archivedAt: null } }],
    ["deleteMany", { where: { AND: [{ archivedAt: { not: null } }] } }],
    [
      "upsert",
      {
        where: { id: "c-1", archivedAt: {} },
        create: { name: "x" },
        update: { name: "y" },
      },
    ],
  ])("%s stays as it is with %j", (operation, args) => {
    expect(filter.apply("Customer", operation, args)).toStrictEqual(args);
  });

  it("still gets the filter in its projection and its nested writes", () => {
    expect(
      filter.apply("Customer", "upsert", {
        where: { id: "c-1", archivedAt: {} },
        create: { name: "x" },
        update: {
          contacts: { updateMany: { where: {}, data: { name: "x" } } },
        },
        include: { contacts: true },
      }),
    ).toStrictEqual({
      where: { id: "c-1", archivedAt: {} },
      create: { name: "x" },
      update: {
        contacts: {
          updateMany: { where: { archivedAt: null }, data: { name: "x" } },
        },
      },
      include: { contacts: { where: { archivedAt: null } } },
    });
  });
});

describe("the projection of a write", () => {
  it.each([
    ["create", { data: { name: "x" } }, { data: { name: "x" } }],
    [
      "update",
      { where: { id: "c-1" }, data: { name: "x" } },
      { where: { id: "c-1", archivedAt: null }, data: { name: "x" } },
    ],
    [
      "delete",
      { where: { id: "c-1", archivedAt: {} } },
      { where: { id: "c-1", archivedAt: {} } },
    ],
  ])("of %s hides archived rows of a list", (operation, args, expected) => {
    expect(
      filter.apply("Customer", operation, {
        ...args,
        include: { contacts: true },
      }),
    ).toStrictEqual({
      ...expected,
      include: { contacts: { where: { archivedAt: null } } },
    });
  });
});

function updateCustomer(contacts: unknown): unknown {
  return {
    where: { id: "c-1", archivedAt: null },
    data: { contacts },
  };
}

describe("every nested operation of Prisma on a list relation", () => {
  it.each(
    Object.entries(NESTED).filter(([, { outcome }]) => outcome === "filled"),
  )("%s is filled in", (operation, { payload, filled }) => {
    expect(
      filter.apply(
        "Customer",
        "update",
        updateCustomer({ [operation]: payload }),
      ),
    ).toStrictEqual(updateCustomer({ [operation]: filled }));
  });

  it.each(
    Object.entries(NESTED).filter(([, { outcome }]) => outcome === "refused"),
  )(
    "%s is refused under the name of the related model",
    (operation, { payload }) => {
      expectRefused(
        refusalOf(
          "Customer",
          "update",
          updateCustomer({ [operation]: payload }),
        ),
        "Contact",
        operation,
      );
    },
  );

  it.each(
    Object.entries(NESTED).filter(([, { outcome }]) => outcome === "untouched"),
  )("%s is not touched", (operation, { payload }) => {
    expect(
      filter.apply(
        "Customer",
        "update",
        updateCustomer({ [operation]: payload }),
      ),
    ).toStrictEqual(updateCustomer({ [operation]: payload }));
  });

  it.each(Object.entries(NESTED))(
    "%s of a model that is not archivable is not touched",
    (operation, { payload }) => {
      const args = {
        where: { id: "c-1", archivedAt: null },
        data: { deals: { [operation]: payload } },
      };

      expect(filter.apply("Customer", "update", args)).toStrictEqual(args);
    },
  );
});

describe("nested writes of a list relation", () => {
  it("fills in every entry of a list, except one with its own mention", () => {
    expect(
      filter.apply(
        "Customer",
        "update",
        updateCustomer({
          update: [
            { where: { id: "k-1" }, data: { name: "x" } },
            { where: { id: "k-2", archivedAt: {} }, data: { name: "y" } },
          ],
          updateMany: [
            { where: { archivedAt: undefined }, data: { archivedAt: null } },
            { where: { archivedAt: { not: null } }, data: { name: "z" } },
          ],
        }),
      ),
    ).toStrictEqual(
      updateCustomer({
        update: [
          { where: { id: "k-1", archivedAt: null }, data: { name: "x" } },
          { where: { id: "k-2", archivedAt: {} }, data: { name: "y" } },
        ],
        updateMany: [
          { where: { archivedAt: null }, data: { archivedAt: null } },
          { where: { archivedAt: { not: null } }, data: { name: "z" } },
        ],
      }),
    );
  });

  it.each([
    ["delete", [{ id: "k-1", archivedAt: {} }, { id: "k-2" }]],
    ["deleteMany", [{ archivedAt: null }, { name: "x" }]],
    ["deleteMany", { archivedAt: undefined }],
    [
      "upsert",
      [
        { where: { id: "k-1", archivedAt: {} }, create: {}, update: {} },
        { where: { id: "k-2" }, create: {}, update: {} },
      ],
    ],
    [
      "connectOrCreate",
      [
        { where: { id: "k-1", archivedAt: {} }, create: {} },
        { where: { id: "k-2" }, create: { archivedAt: null } },
      ],
    ],
  ])(
    "%s is refused when one entry has no mention: %j",
    (operation, payload) => {
      expectRefused(
        refusalOf(
          "Customer",
          "update",
          updateCustomer({ [operation]: payload }),
        ),
        "Contact",
        operation,
      );
    },
  );

  it.each([
    ["delete", { id: "k-1", archivedAt: {} }],
    ["deleteMany", { archivedAt: {} }],
    ["deleteMany", { AND: [{ archivedAt: { not: null } }] }],
    [
      "upsert",
      {
        where: { id: "k-1", archivedAt: {} },
        create: { name: "x" },
        update: { name: "y" },
      },
    ],
    [
      "connectOrCreate",
      { where: { id: "k-1", archivedAt: {} }, create: { name: "x" } },
    ],
    ["deleteMany", undefined],
    ["delete", undefined],
  ])("%s with %j stays as it is", (operation, payload) => {
    const args = updateCustomer({ [operation]: payload });

    expect(filter.apply("Customer", "update", args)).toStrictEqual(args);
  });

  it.each(["update", "updateMany", "updateManyAndReturn", "create"])(
    "are refused under %s",
    (operation) => {
      expectRefused(
        refusalOf("Customer", operation, {
          data: { contacts: { deleteMany: {} } },
        }),
        "Contact",
        "deleteMany",
      );
    },
  );

  it.each([
    ["create", { create: { contacts: { deleteMany: {} } }, update: {} }],
    ["update", { create: {}, update: { contacts: { deleteMany: {} } } }],
  ])("are refused in the %s of an upsert", (_part, data) => {
    expectRefused(
      refusalOf("Customer", "upsert", {
        where: { id: "c-1", archivedAt: {} },
        ...data,
      }),
      "Contact",
      "deleteMany",
    );
  });
});

describe("nested writes at any depth", () => {
  const REFUSED = {
    contacts: { connectOrCreate: { where: { id: "k-1" }, create: {} } },
  };

  it.each([
    ["create", { create: REFUSED }],
    ["a list of create", { create: [{ name: "x" }, REFUSED] }],
    ["update", { update: { where: { id: "c-1" }, data: REFUSED } }],
    [
      "the create of connectOrCreate",
      {
        connectOrCreate: {
          where: { id: "c-1", archivedAt: {} },
          create: REFUSED,
        },
      },
    ],
    [
      "the create of upsert",
      {
        upsert: {
          where: { id: "c-1", archivedAt: {} },
          create: REFUSED,
          update: {},
        },
      },
    ],
    [
      "the update of upsert",
      {
        upsert: {
          where: { id: "c-1", archivedAt: {} },
          create: {},
          update: REFUSED,
        },
      },
    ],
  ])("are refused inside %s of a list", (_label, customers) => {
    expectRefused(
      refusalOf("Region", "update", { data: { customers } }),
      "Contact",
      "connectOrCreate",
    );
  });

  it.each([
    ["create", { create: REFUSED }],
    ["the short update", { update: REFUSED }],
    ["update with data", { update: { where: {}, data: REFUSED } }],
    [
      "connectOrCreate",
      { connectOrCreate: { where: { id: "c-1" }, create: REFUSED } },
    ],
    ["the create of upsert", { upsert: { create: REFUSED, update: {} } }],
    ["the update of upsert", { upsert: { create: {}, update: REFUSED } }],
  ])("are refused inside %s of a single relation", (_label, customer) => {
    expectRefused(
      refusalOf("Deal", "update", { data: { customer } }),
      "Contact",
      "connectOrCreate",
    );
  });

  it("are filled in on every level", () => {
    expect(
      filter.apply("Region", "update", {
        where: { id: "r-1" },
        data: {
          customers: {
            update: {
              where: { id: "c-1" },
              data: {
                contacts: { updateMany: { where: {}, data: { name: "x" } } },
              },
            },
          },
        },
      }),
    ).toStrictEqual({
      where: { id: "r-1" },
      data: {
        customers: {
          update: {
            where: { id: "c-1", archivedAt: null },
            data: {
              contacts: {
                updateMany: {
                  where: { archivedAt: null },
                  data: { name: "x" },
                },
              },
            },
          },
        },
      },
    });
  });

  it("of a model to itself are filled in", () => {
    expect(
      filter.apply("Folder", "update", {
        where: { id: "f-1" },
        data: {
          parent: { update: { name: "p" } },
          children: { updateMany: { where: {}, data: { name: "x" } } },
        },
      }),
    ).toStrictEqual({
      where: { id: "f-1", archivedAt: null },
      data: {
        parent: { update: { name: "p" } },
        children: {
          updateMany: { where: { archivedAt: null }, data: { name: "x" } },
        },
      },
    });
  });
});

describe("a write of a single relation", () => {
  it.each([
    ["connect", { connect: { id: "c-1" } }],
    ["create", { create: { name: "x" } }],
    [
      "connectOrCreate",
      { connectOrCreate: { where: { id: "c-1" }, create: { name: "x" } } },
    ],
    ["update", { update: { name: "x" } }],
    ["update with a where", { update: { where: {}, data: { name: "x" } } }],
    ["upsert", { upsert: { create: { name: "x" }, update: { name: "x" } } }],
    ["delete", { delete: true }],
    ["disconnect", { disconnect: true }],
  ])("is not touched: %s", (_label, customer) => {
    const args = { where: { id: "d-1" }, data: { customer } };

    expect(filter.apply("Deal", "update", args)).toStrictEqual(args);
  });
});
