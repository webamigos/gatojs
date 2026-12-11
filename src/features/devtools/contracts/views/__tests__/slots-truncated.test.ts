import { describe, expect, it } from "vitest";
import { slotRows } from "../slots";
import { entry } from "./test-entries";

const t = (key: string) => key;

describe("slotRows with truncated data", () => {
  it("skips slot and override entries whose data is the truncation marker", () => {
    const rows = slotRows(
      [entry(1, "slot", "[TRUNCATED]"), entry(2, "override", "[TRUNCATED]")],
      t,
    );

    expect(rows).toEqual([]);
  });

  it("keeps the valid rows around a truncated one", () => {
    const rows = slotRows(
      [
        entry(1, "slot", "[TRUNCATED]"),
        entry(2, "slot", { slot: "app.root", contributions: [] }),
      ],
      t,
    );

    expect(rows.map((row) => row.key)).toEqual([2]);
    expect(rows[0].title).toBe("app.root");
  });
});
