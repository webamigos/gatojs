import { describe, expect, it } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { slotRows } from "../slots";
import { translatorFor } from "./fixtures";

function entry(kind: string, data: unknown, seq = 1): DevtoolsEntry {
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

const appliedWithoutSource = entry("override", {
  handle: "users.invite-dialog",
  source: null,
  outcome: "applied",
});

describe("slotRows edges", () => {
  it("names an unknown source of an applied override in English", () => {
    const rows = slotRows([appliedWithoutSource], translatorFor("en", "slots"));

    expect(rows[0].status).toBe("applied: unknown");
  });

  it("names an unknown source of an applied override in Polish", () => {
    const rows = slotRows([appliedWithoutSource], translatorFor("pl", "slots"));

    expect(rows[0].status).toBe("zastosowano: nieznane");
  });

  it("shows a hidden contribution without a reason as an empty reason", () => {
    const rows = slotRows(
      [
        entry("slot", {
          slot: "app.root",
          contributions: [{ id: "a.b", rendered: false, reason: null }],
        }),
      ],
      translatorFor("en", "slots"),
    );

    expect(rows[0].contributions).toEqual([{ id: "a.b", status: "hidden: " }]);
  });

  it("gives override rows no contributions and slot rows no status", () => {
    const rows = slotRows(
      [
        appliedWithoutSource,
        entry("slot", { slot: "app.root", contributions: [] }),
      ],
      translatorFor("en", "slots"),
    );

    expect(rows[0].contributions).toEqual([]);
    expect(rows[1]).toEqual({
      key: 1,
      kind: "slot",
      title: "app.root",
      slotId: "app.root",
      status: null,
      contributions: [],
    });
  });

  it("keys each row by the seq of its entry", () => {
    const rows = slotRows(
      [
        entry("slot", { slot: "app.root", contributions: [] }, 41),
        entry(
          "override",
          { handle: "h.one", source: null, outcome: "core" },
          42,
        ),
      ],
      translatorFor("en", "slots"),
    );

    expect(rows.map((row) => row.key)).toEqual([41, 42]);
  });
});
