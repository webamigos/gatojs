import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { filledPlaces } from "../filled-places";

const permission = fc.constantFrom("a", "b", "c", "d");
const needed = fc.array(permission, { maxLength: 5 });
const held = fc.array(permission, { maxLength: 4 });
const approvalsAndShuffled = fc
  .array(held, { maxLength: 6 })
  .chain((approvals) =>
    fc.tuple(
      fc.constant(approvals),
      fc.shuffledSubarray(approvals, {
        minLength: approvals.length,
        maxLength: approvals.length,
      }),
    ),
  );

describe("filledPlaces", () => {
  it.each([
    [["a", "b"], [["a", "b"], ["a"]], 2],
    [["a", "b"], [["a"], ["a", "b"]], 2],
    [["a", "b"], [["b", "a"], ["b"]], 2],
    [["a", "b"], [["a"], ["a"]], 1],
    [["a", "a"], [["a"], ["a"]], 2],
    [["a", "a"], [["a"]], 1],
    [["a", "a"], [["a", "a"]], 1],
    [["a", "b"], [["a", "b"]], 1],
    [["a"], [], 0],
    [[], [["a"]], 0],
    [["a", "b"], [["c"], []], 0],
    [["a"], [["a"], ["a"], ["a"]], 1],
    [["a", "b", "c"], [["a", "b"], ["b", "c"], ["a"]], 3],
    [["a", "b", "c", "d"], [["a", "b"], ["b", "c"], ["c", "d"], ["a"]], 4],
    [
      ["a", "b", "c"],
      [
        ["a", "b"],
        ["a", "b"],
        ["a", "b"],
      ],
      2,
    ],
    [["a", "a", "b"], [["a", "b"], ["b"], ["b"]], 2],
    [["b", "a", "a"], [["b"], ["a", "b"], ["b"]], 2],
  ])("for the places %j and the approvals %j is %i", (needs, given, filled) => {
    expect(filledPlaces(needs, given)).toBe(filled);
  });

  test.prop([needed, approvalsAndShuffled])(
    "does not depend on the order of the approvals",
    (needs, [approvals, shuffled]) => {
      expect(filledPlaces(needs, shuffled)).toBe(
        filledPlaces(needs, approvals),
      );
    },
  );

  test.prop([needed, fc.array(held, { maxLength: 6 }), held])(
    "does not fall with one more approval, and rises by one place at most",
    (needs, approvals, oneMore) => {
      const before = filledPlaces(needs, approvals);
      const after = filledPlaces(needs, [...approvals, oneMore]);

      expect([before, before + 1]).toContain(after);
    },
  );

  test.prop([
    fc
      .array(fc.tuple(permission, held), { minLength: 1, maxLength: 6 })
      .chain((people) =>
        fc.tuple(
          fc.constant(people.map(([place]) => place)),
          fc.shuffledSubarray(
            people.map(([place, others]) => [...others, place]),
            { minLength: people.length, maxLength: people.length },
          ),
        ),
      ),
    fc.nat({ max: 3 }),
  ])(
    "fills every place that has a person of its own, and none that nobody can take",
    ([places, approvals], impossible) => {
      const withImpossible = [
        ...places,
        ...Array.from({ length: impossible }, () => "nobody-holds-this"),
      ];

      expect(filledPlaces(withImpossible, approvals)).toBe(places.length);
    },
  );
});
