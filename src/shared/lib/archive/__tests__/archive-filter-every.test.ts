// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createArchiveFilter } from "../archive-filter";
import { ARCHIVE_DATA_MODEL } from "./archive-data-model.fixture";

const filter = createArchiveFilter(ARCHIVE_DATA_MODEL);

function regionsWhereEvery(condition: unknown): unknown {
  return filter.apply("Region", "findMany", {
    where: { customers: { every: condition } },
  });
}

describe("every without an OR list becomes archived, or active and matching", () => {
  it.each<[string, unknown]>([
    ["one condition", { name: "x" }],
    ["two conditions", { name: "x", organizationId: "org-a" }],
    ["no condition", {}],
    ["an undefined value", { name: undefined }],
    ["an undefined operator", { name: { contains: undefined } }],
    ["an empty AND", { AND: [] }],
    ["an empty NOT", { NOT: {} }],
    ["an empty OR inside AND", { AND: [{ OR: [] }] }],
    ["an empty OR inside NOT", { NOT: { OR: [] } }],
    ["an OR inside AND", { AND: [{ OR: [{ name: "x" }, { name: "y" }] }] }],
    ["an OR inside NOT", { NOT: { OR: [{ name: "x" }, { name: "y" }] } }],
  ])("with %s", (_label, condition) => {
    expect(regionsWhereEvery(condition)).toStrictEqual({
      where: {
        customers: {
          every: {
            OR: [
              { archivedAt: { not: null } },
              { AND: [{ archivedAt: null }, condition] },
            ],
          },
        },
      },
    });
  });
});

// WHY: Prisma reads an empty OR as "nothing" only at the top of a condition and drops it inside
// AND or OR, so its alternatives stand beside the archived rows in a list that is never empty.
describe("every with an OR list keeps its alternatives in a group of their own", () => {
  it("with two alternatives", () => {
    expect(
      regionsWhereEvery({ OR: [{ name: "x" }, { name: "y" }] }),
    ).toStrictEqual({
      where: {
        customers: {
          every: {
            AND: [
              {
                OR: [
                  { archivedAt: { not: null } },
                  { AND: [{ archivedAt: null }, {}] },
                ],
              },
              {
                OR: [
                  { archivedAt: { not: null } },
                  { name: "x" },
                  { name: "y" },
                ],
              },
            ],
          },
        },
      },
    });
  });

  it("with an empty list", () => {
    expect(regionsWhereEvery({ OR: [] })).toStrictEqual({
      where: {
        customers: {
          every: {
            AND: [
              {
                OR: [
                  { archivedAt: { not: null } },
                  { AND: [{ archivedAt: null }, {}] },
                ],
              },
              { OR: [{ archivedAt: { not: null } }] },
            ],
          },
        },
      },
    });
  });

  it("with an empty list next to another condition", () => {
    expect(regionsWhereEvery({ name: "x", OR: [] })).toStrictEqual({
      where: {
        customers: {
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
    });
  });

  it.each([
    ["an empty alternative", {}],
    ["an undefined alternative", { name: undefined }],
  ])("with %s", (_label, alternative) => {
    expect(regionsWhereEvery({ OR: [alternative] })).toStrictEqual({
      where: {
        customers: {
          every: {
            AND: [
              {
                OR: [
                  { archivedAt: { not: null } },
                  { AND: [{ archivedAt: null }, {}] },
                ],
              },
              { OR: [{ archivedAt: { not: null } }, alternative] },
            ],
          },
        },
      },
    });
  });

  it("and fills in the lists inside its alternatives", () => {
    expect(
      regionsWhereEvery({
        name: "x",
        OR: [{ contacts: { some: {} } }, { name: "y" }],
      }),
    ).toStrictEqual({
      where: {
        customers: {
          every: {
            AND: [
              {
                OR: [
                  { archivedAt: { not: null } },
                  { AND: [{ archivedAt: null }, { name: "x" }] },
                ],
              },
              {
                OR: [
                  { archivedAt: { not: null } },
                  { contacts: { some: { archivedAt: null } } },
                  { name: "y" },
                ],
              },
            ],
          },
        },
      },
    });
  });

  it("but stays as it is when an alternative mentions archivedAt", () => {
    expect(
      regionsWhereEvery({ OR: [{ name: "x" }, { archivedAt: {} }] }),
    ).toStrictEqual({
      where: {
        customers: { every: { OR: [{ name: "x" }, { archivedAt: {} }] } },
      },
    });
  });
});

describe("every inside every", () => {
  it("is rewritten on both levels", () => {
    expect(
      regionsWhereEvery({ contacts: { every: { name: "x" } } }),
    ).toStrictEqual({
      where: {
        customers: {
          every: {
            OR: [
              { archivedAt: { not: null } },
              {
                AND: [
                  { archivedAt: null },
                  {
                    contacts: {
                      every: {
                        OR: [
                          { archivedAt: { not: null } },
                          { AND: [{ archivedAt: null }, { name: "x" }] },
                        ],
                      },
                    },
                  },
                ],
              },
            ],
          },
        },
      },
    });
  });

  it("is rewritten with an empty OR list at the bottom", () => {
    expect(
      regionsWhereEvery({ contacts: { every: { OR: [] } } }),
    ).toStrictEqual({
      where: {
        customers: {
          every: {
            OR: [
              { archivedAt: { not: null } },
              {
                AND: [
                  { archivedAt: null },
                  {
                    contacts: {
                      every: {
                        AND: [
                          {
                            OR: [
                              { archivedAt: { not: null } },
                              { AND: [{ archivedAt: null }, {}] },
                            ],
                          },
                          { OR: [{ archivedAt: { not: null } }] },
                        ],
                      },
                    },
                  },
                ],
              },
            ],
          },
        },
      },
    });
  });
});
