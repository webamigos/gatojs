import { describe, expect, it } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { slotRows } from "../slots";
import { translatorFor } from "./fixtures";

const en = translatorFor("en", "slots");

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

function slotEntry(
  contributions: {
    id: string;
    rendered: boolean;
    reason: string | null;
  }[],
) {
  return entry("slot", { slot: "app.root", contributions });
}

describe("slotRows", () => {
  it("shows a hidden contribution with its reason", () => {
    const rows = slotRows(
      [
        slotEntry([
          { id: "legal.cookie-banner", rendered: true, reason: null },
          { id: "admin.panel", rendered: false, reason: "not-visible" },
        ]),
      ],
      en,
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "slot",
      title: "app.root",
      slotId: "app.root",
    });
    expect(rows[0].contributions).toEqual([
      { id: "legal.cookie-banner", status: "rendered" },
      { id: "admin.panel", status: "hidden: not-visible" },
    ]);
  });

  it("keeps every reason distinct", () => {
    const rows = slotRows(
      [
        slotEntry([
          { id: "a", rendered: false, reason: "module-disabled" },
          { id: "b", rendered: false, reason: "not-visible" },
          { id: "c", rendered: false, reason: "roles" },
          { id: "d", rendered: false, reason: "load-failed" },
        ]),
      ],
      en,
    );

    expect(rows[0].contributions.map((item) => item.status)).toEqual([
      "hidden: module-disabled",
      "hidden: not-visible",
      "hidden: roles",
      "hidden: load-failed",
    ]);
  });

  it("shows a fallback override as fell back to core", () => {
    const rows = slotRows(
      [
        entry("override", {
          handle: "users.invite-dialog",
          source: "acme",
          outcome: "fallback",
        }),
      ],
      en,
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "override",
      title: "users.invite-dialog",
      slotId: null,
      status: "fell back to core",
    });
  });

  it("shows an applied override with its source", () => {
    const rows = slotRows(
      [
        entry("override", {
          handle: "users.invite-dialog",
          source: "acme",
          outcome: "applied",
        }),
      ],
      en,
    );

    expect(rows[0].status).toBe("applied: acme");
  });

  it("shows an override with no override as core", () => {
    const rows = slotRows(
      [
        entry("override", {
          handle: "users.invite-dialog",
          source: null,
          outcome: "core",
        }),
      ],
      en,
    );

    expect(rows[0].status).toBe("core");
  });

  it("ignores entries of other kinds and keeps the order", () => {
    const rows = slotRows(
      [
        entry("command", { key: "uploads.delete" }, 1),
        entry(
          "override",
          { handle: "h.one", source: null, outcome: "core" },
          2,
        ),
        slotEntry([]),
        entry("log", { level: "info", message: "x", attributes: {} }, 4),
      ],
      en,
    );

    expect(rows.map((row) => row.title)).toEqual(["h.one", "app.root"]);
  });

  it("returns nothing for no entries", () => {
    expect(slotRows([], en)).toEqual([]);
  });

  it("translates statuses into Polish", () => {
    const pl = translatorFor("pl", "slots");
    const rows = slotRows(
      [
        slotEntry([{ id: "x", rendered: false, reason: "not-visible" }]),
        entry("override", { handle: "h", source: "acme", outcome: "fallback" }),
      ],
      pl,
    );

    expect(rows[0].contributions[0].status).toBe("ukryte: not-visible");
    expect(rows[1].status).toBe("wrócono do rdzenia");
  });
});
