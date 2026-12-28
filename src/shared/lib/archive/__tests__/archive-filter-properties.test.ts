// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { createArchiveFilter } from "../archive-filter";
import { ARCHIVE_DATA_MODEL } from "./archive-data-model.fixture";

const filter = createArchiveFilter(ARCHIVE_DATA_MODEL);

type Condition = Record<string, unknown>;

const leaf: fc.Arbitrary<Condition> = fc.oneof(
  fc.string().map((name) => ({ name })),
  fc.constantFrom("org-a", "org-b").map((organizationId) => ({
    organizationId,
  })),
  fc
    .array(fc.string(), { maxLength: 3 })
    .map((values) => ({ id: { in: values } })),
  fc.constantFrom<Condition>(
    {},
    { archivedAt: undefined },
    { customer: { archivedAt: null } },
    { customer: { is: { archivedAt: { not: null } } } },
  ),
);

function nest(condition: fc.Arbitrary<Condition>): fc.Arbitrary<Condition> {
  return fc
    .tuple(
      fc.constantFrom("AND", "OR", "NOT"),
      fc.oneof(condition, fc.array(condition, { maxLength: 3 })),
      fc.constantFrom<Condition>({}, { name: "beside" }),
    )
    .map(([key, value, beside]) => ({ ...beside, [key]: value }));
}

const silentCondition = fc.letrec<{ node: Condition }>((tie) => ({
  node: fc.oneof({ maxDepth: 4 }, leaf, nest(tie("node"))),
})).node;

const mentionedCondition = fc
  .tuple(
    fc.constantFrom<unknown>(null, {}, { not: null }),
    fc.array(fc.tuple(fc.constantFrom("AND", "OR", "NOT"), silentCondition), {
      maxLength: 4,
    }),
  )
  .map(([archivedAt, steps]) =>
    steps.reduce<Condition>(
      (inner, [key, sibling]) => ({ [key]: [sibling, inner] }),
      { archivedAt },
    ),
  );

class Money {
  constructor(readonly cents: number) {}
}

const written = fc.oneof(
  fc.date(),
  fc.uint8Array({ maxLength: 4 }),
  fc.integer().map((cents) => new Money(cents)),
  fc.integer().map((value) => new Prisma.Decimal(value)),
  fc.constantFrom<unknown>(Prisma.DbNull, Prisma.JsonNull, null, "x", 1),
  fc.constantFrom<unknown>(
    { contacts: { deleteMany: {} } },
    { data: { contacts: { delete: { id: "k-1" } } } },
    [{ archivedAt: undefined }],
  ),
);

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

describe("the archive filter of any condition", () => {
  test.prop([silentCondition])(
    "adds archivedAt: null at the top and changes nothing else when nothing mentions it",
    (where) => {
      const result = filter.apply("Contact", "findMany", {
        where,
        take: 5,
      }) as {
        where: Condition;
      };
      const { archivedAt, ...rest } = result.where;
      const { archivedAt: _unwritten, ...written } = where;

      expect(Object.keys(result).sort()).toStrictEqual(["take", "where"]);
      expect(archivedAt).toBeNull();
      expect(rest).toStrictEqual(written);
    },
  );

  test.prop([mentionedCondition])(
    "changes nothing when archivedAt is mentioned at any depth of AND, OR and NOT",
    (where) => {
      expect(filter.apply("Contact", "findMany", { where })).toStrictEqual({
        where,
      });
    },
  );

  test.prop([silentCondition])(
    "refuses a delete when nothing mentions archivedAt",
    (where) => {
      expect(() => filter.apply("Contact", "deleteMany", { where })).toThrow(
        "Contact.deleteMany does not say what to do with archived rows.",
      );
    },
  );

  test.prop([silentCondition, fc.constantFrom("some", "none", "every")])(
    "changes nothing more when it runs a second time",
    (condition, operator) => {
      const once = filter.apply("Customer", "findMany", {
        where: { ...condition, contacts: { [operator]: condition } },
        include: { _count: true, contacts: { where: condition } },
      });

      expect(filter.apply("Customer", "findMany", once)).toStrictEqual(once);
    },
  );

  test.prop([
    fc.oneof(silentCondition, mentionedCondition),
    fc.constantFrom("some", "none", "every"),
  ])("never changes its input", (condition, operator) => {
    const build = () => ({
      where: { ...condition, contacts: { [operator]: condition } },
      data: {
        contacts: {
          update: [{ where: condition, data: { name: "x" } }],
          updateMany: { where: condition, data: { name: "x" } },
        },
      },
      include: {
        _count: true,
        contacts: { where: condition, include: { notes: true } },
      },
    });
    const args = deepFreeze(structuredClone(build()));

    filter.apply("Customer", "update", args);

    expect(args).toStrictEqual(build());
  });

  test.prop([
    fc.dictionary(fc.constantFrom("data", "meta", "since", "where"), written, {
      minKeys: 1,
    }),
  ])("hands over every written value itself, at any depth", (row) => {
    const args = {
      data: {
        ...row,
        contacts: {
          create: [row],
          update: { where: { id: "k-1" }, data: row },
          upsert: {
            where: { id: "k-2", archivedAt: null },
            create: row,
            update: row,
          },
        },
      },
    };
    const { data } = filter.apply("Customer", "update", args) as typeof args;

    for (const [key, value] of Object.entries(row)) {
      expect(data[key as keyof typeof data]).toBe(value);
      expect(data.contacts.create[0]![key]).toBe(value);
      expect(data.contacts.update.data[key]).toBe(value);
      expect(data.contacts.upsert.create[key]).toBe(value);
      expect(data.contacts.upsert.update[key]).toBe(value);
    }
  });

  test.prop([written])(
    "hands over every value written through a single relation itself",
    (value) => {
      const args = { data: { customer: { update: { meta: value } } } };
      const { data } = filter.apply("Deal", "update", args) as typeof args;

      expect(data.customer.update.meta).toBe(value);
    },
  );
});
