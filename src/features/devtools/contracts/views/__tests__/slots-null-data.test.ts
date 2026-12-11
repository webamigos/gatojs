import { describe, expect, it } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { slotRows } from "../slots";
import { translatorFor } from "./fixtures";

const en = translatorFor("en", "slots");

function entry(kind: string, data: unknown, seq: number): DevtoolsEntry {
  return {
    seq,
    at: "2026-12-11T10:00:00.000Z",
    session: null,
    requestId: null,
    page: "/dashboard",
    kind,
    module: null,
    durationMs: null,
    data,
  };
}

describe("slotRows with null data", () => {
  it("skips a slot entry with null data without throwing", () => {
    expect(slotRows([entry("slot", null, 1)], en)).toEqual([]);
  });

  it("keeps well-formed neighbours of a null-data slot entry", () => {
    const rows = slotRows(
      [
        entry("slot", null, 1),
        entry("slot", { slot: "app.root", contributions: [] }, 2),
      ],
      en,
    );

    expect(rows).toEqual([
      {
        key: 2,
        kind: "slot",
        title: "app.root",
        slotId: "app.root",
        status: null,
        contributions: [],
      },
    ]);
  });
});
