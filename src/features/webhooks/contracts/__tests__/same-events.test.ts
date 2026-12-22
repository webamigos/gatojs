import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { hasSameEvents } from "../same-events";

const eventNames = fc.uniqueArray(
  fc.stringMatching(/^[a-z]{1,8}\.[a-z]{1,8}$/),
  {
    minLength: 1,
    maxLength: 8,
  },
);

describe("hasSameEvents", () => {
  it.each([
    [["uploads.deleted", "users.invited"], ["users.invited"], false],
    [["users.invited"], ["uploads.deleted", "users.invited"], false],
    [
      ["uploads.deleted", "users.invited"],
      ["users.invited", "users.invitation-canceled"],
      false,
    ],
    [
      ["uploads.deleted", "users.invited"],
      ["users.invited", "uploads.deleted"],
      true,
    ],
  ])("%j and %j: %s", (left, right, same) => {
    expect(hasSameEvents(left, right)).toBe(same);
  });

  test.prop([
    eventNames.chain((names) =>
      fc.tuple(
        fc.constant(names),
        fc.shuffledSubarray(names, { minLength: names.length }),
      ),
    ),
  ])("does not depend on the order", ([names, shuffled]) => {
    expect(hasSameEvents(names, shuffled)).toBe(true);
  });

  test.prop([eventNames, fc.nat()])(
    "sees one replaced name, whichever it is",
    (names, position) => {
      const changed = names.with(position % names.length, "replaced-event");

      expect(hasSameEvents(names, changed)).toBe(false);
      expect(hasSameEvents(changed, names)).toBe(false);
    },
  );
});
