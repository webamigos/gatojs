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
