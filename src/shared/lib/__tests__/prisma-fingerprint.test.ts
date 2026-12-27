// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { prismaFingerprint } from "../prisma-fingerprint";

describe("prismaFingerprint", () => {
  it("changes when a model gets a column", () => {
    const before = prismaFingerprint({
      ModelName: { Item: "Item" },
      ItemScalarFieldEnum: { id: "id" },
    });
    const after = prismaFingerprint({
      ModelName: { Item: "Item" },
      ItemScalarFieldEnum: { id: "id", name: "name" },
    });

    expect(after).not.toBe(before);
  });

  it("changes when a model is added", () => {
    const before = prismaFingerprint({
      ModelName: { Item: "Item" },
      ItemScalarFieldEnum: { id: "id" },
    });
    const after = prismaFingerprint({
      ModelName: { Item: "Item", Loan: "Loan" },
      ItemScalarFieldEnum: { id: "id" },
      LoanScalarFieldEnum: { id: "id" },
    });

    expect(after).not.toBe(before);
  });

  it("changes when a column moves to another model", () => {
    const before = prismaFingerprint({
      ModelName: { Item: "Item", Loan: "Loan" },
      ItemScalarFieldEnum: { id: "id", number: "number" },
      LoanScalarFieldEnum: { id: "id" },
    });
    const after = prismaFingerprint({
      ModelName: { Item: "Item", Loan: "Loan" },
      ItemScalarFieldEnum: { id: "id" },
      LoanScalarFieldEnum: { id: "id", number: "number" },
    });

    expect(after).not.toBe(before);
  });

  it("is the same when the models and the columns come in another order", () => {
    expect(
      prismaFingerprint({
        LoanScalarFieldEnum: { title: "title", id: "id" },
        ItemScalarFieldEnum: { name: "name", id: "id" },
        ModelName: { Loan: "Loan", Item: "Item" },
      }),
    ).toBe(
      prismaFingerprint({
        ModelName: { Item: "Item", Loan: "Loan" },
        ItemScalarFieldEnum: { id: "id", name: "name" },
        LoanScalarFieldEnum: { id: "id", title: "title" },
      }),
    );
  });

  it("ignores the exports that describe no model", () => {
    const item = {
      ModelName: { Item: "Item" },
      ItemScalarFieldEnum: { id: "id" },
    };

    expect(
      prismaFingerprint({
        ...item,
        SortOrder: { asc: "asc", desc: "desc" },
        defineExtension: () => "one",
      }),
    ).toBe(
      prismaFingerprint({
        ...item,
        SortOrder: { asc: "asc" },
        defineExtension: () => "two",
      }),
    );
  });

  it("reads the models and the columns of the real generated client", () => {
    const today = prismaFingerprint(Prisma);

    expect(
      prismaFingerprint({
        ...Prisma,
        ModelName: { ...Prisma.ModelName, Loan: "Loan" },
      }),
    ).not.toBe(today);
    expect(
      prismaFingerprint({
        ...Prisma,
        UserScalarFieldEnum: {
          ...Prisma.UserScalarFieldEnum,
          number: "number",
        },
      }),
    ).not.toBe(today);
  });

  test.prop([
    fc.uniqueArray(fc.stringMatching(/^[a-z][A-Za-z0-9_]{0,8}$/), {
      minLength: 1,
      maxLength: 8,
    }),
  ])("depends on which columns there are, never on their order", (columns) => {
    const fingerprintOf = (names: string[]) =>
      prismaFingerprint({
        ModelName: { Item: "Item" },
        ItemScalarFieldEnum: Object.fromEntries(
          names.map((name) => [name, name]),
        ),
      });

    expect(fingerprintOf(columns.toReversed())).toBe(fingerprintOf(columns));
    expect(fingerprintOf(columns.slice(1))).not.toBe(fingerprintOf(columns));
  });
});
