// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect } from "vitest";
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
});
