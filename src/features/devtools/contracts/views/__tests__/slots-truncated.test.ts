import { describe, expect, it } from "vitest";
import { slotRows } from "../slots";
import { entry } from "./test-entries";

const t = (key: string) => key;

const truncated = (preview: string) => ({
  truncated: true,
  bytes: 40_000,
  preview,
});

describe("slotRows with truncated data", () => {
  it("keeps a row for a truncated slot entry and for a truncated override entry", () => {
    const rows = slotRows(
      [
        entry(1, "slot", truncated('{"slot":"app.root"')),
        entry(2, "override", truncated('{"handle":"users.invite-dialog"')),
      ],
      t,
    );

    expect(rows.map((row) => row.key)).toEqual([1, 2]);
    expect(rows.map((row) => row.kind)).toEqual(["slot", "override"]);
  });

  it("keeps the truncated row next to the valid rows", () => {
    const rows = slotRows(
      [
        entry(1, "slot", truncated('{"slot":"app.root"')),
        entry(2, "slot", { slot: "app.root", contributions: [] }),
      ],
      t,
    );

    expect(rows.map((row) => row.key)).toEqual([1, 2]);
    expect(rows[1].title).toBe("app.root");
  });
});

describe("slotRows with several truncated entries", () => {
  it.each(["slot", "override"])(
    "keeps one row per truncated %s entry of the same request",
    (kind) => {
      const rows = slotRows(
        [
          entry(1, kind, truncated("p1"), { requestId: "r1" }),
          entry(2, kind, truncated("p2"), { requestId: "r1" }),
        ],
        t,
      );

      expect(rows.map((row) => row.title)).toEqual(["p1", "p2"]);
      expect(rows.map((row) => row.truncated)).toEqual([true, true]);
    },
  );

  it("ignores a truncated entry of another kind", () => {
    const rows = slotRows(
      [
        entry(1, "command", truncated("p1")),
        entry(2, "slot", { slot: "app.root", contributions: [] }),
      ],
      t,
    );

    expect(rows.map((row) => row.key)).toEqual([2]);
    expect(rows[0].title).toBe("app.root");
  });
});
