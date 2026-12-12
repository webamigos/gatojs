import { describe, expect, it } from "vitest";
import { slotRows } from "../slots";
import { entry } from "./test-entries";

const t = (key: string) => key;

const slotData = (slot: string, contributionId = "c") => ({
  slot,
  contributions: [{ id: contributionId, rendered: true, reason: null }],
});

const overrideData = (handle: string, outcome = "core") => ({
  handle,
  source: null,
  outcome,
});

const inRequest = (requestId: string | null, page: string | null = null) => ({
  requestId,
  page,
});

describe("slotRows dedupes repeated renders", () => {
  it("collapses three slot entries of one slot in one request into one row built from the latest", () => {
    const rows = slotRows(
      [
        entry(
          1,
          "slot",
          slotData("users.table.actions", "first"),
          inRequest("r1"),
        ),
        entry(
          2,
          "slot",
          slotData("users.table.actions", "second"),
          inRequest("r1"),
        ),
        entry(
          3,
          "slot",
          slotData("users.table.actions", "third"),
          inRequest("r1"),
        ),
      ],
      t,
    );

    expect(rows).toHaveLength(1);
    expect(rows[0].key).toBe(3);
    expect(rows[0].contributions.map((item) => item.id)).toEqual(["third"]);
  });

  it("builds the row from the highest seq even when it is not last in the input", () => {
    const rows = slotRows(
      [
        entry(
          3,
          "slot",
          slotData("users.table.actions", "third"),
          inRequest("r1"),
        ),
        entry(
          1,
          "slot",
          slotData("users.table.actions", "first"),
          inRequest("r1"),
        ),
      ],
      t,
    );

    expect(rows.map((row) => row.key)).toEqual([3]);
    expect(rows[0].contributions.map((item) => item.id)).toEqual(["third"]);
  });

  it("keeps one row per request for the same slot", () => {
    const rows = slotRows(
      [
        entry(1, "slot", slotData("users.table.actions"), inRequest("r1")),
        entry(2, "slot", slotData("users.table.actions"), inRequest("r2")),
      ],
      t,
    );

    expect(rows.map((row) => row.key)).toEqual([1, 2]);
  });

  it("keeps one row per slot inside one request", () => {
    const rows = slotRows(
      [
        entry(1, "slot", slotData("users.table.actions"), inRequest("r1")),
        entry(2, "slot", slotData("users.header"), inRequest("r1")),
      ],
      t,
    );

    expect(rows.map((row) => row.title)).toEqual([
      "users.table.actions",
      "users.header",
    ]);
  });

  it("keeps the kept rows in seq order when an earlier slot renders again later", () => {
    const rows = slotRows(
      [
        entry(1, "slot", slotData("users.table.actions"), inRequest("r1")),
        entry(2, "slot", slotData("users.header"), inRequest("r1")),
        entry(3, "slot", slotData("users.table.actions"), inRequest("r1")),
      ],
      t,
    );

    expect(rows.map((row) => row.key)).toEqual([2, 3]);
  });

  it("dedupes entries without a request id by page", () => {
    const rows = slotRows(
      [
        entry(
          1,
          "slot",
          slotData("users.table.actions"),
          inRequest(null, "/en/users"),
        ),
        entry(
          2,
          "slot",
          slotData("users.table.actions"),
          inRequest(null, "/en/users"),
        ),
      ],
      t,
    );

    expect(rows.map((row) => row.key)).toEqual([2]);
  });

  it("keeps one row per page when there is no request id", () => {
    const rows = slotRows(
      [
        entry(
          1,
          "slot",
          slotData("users.table.actions"),
          inRequest(null, "/en/users"),
        ),
        entry(
          2,
          "slot",
          slotData("users.table.actions"),
          inRequest(null, "/en/account"),
        ),
      ],
      t,
    );

    expect(rows.map((row) => row.key)).toEqual([1, 2]);
  });

  it("prefers the request id over the page", () => {
    const rows = slotRows(
      [
        entry(
          1,
          "slot",
          slotData("users.table.actions"),
          inRequest("r1", "/en/users"),
        ),
        entry(
          2,
          "slot",
          slotData("users.table.actions"),
          inRequest("r1", "/en/account"),
        ),
      ],
      t,
    );

    expect(rows.map((row) => row.key)).toEqual([2]);
  });

  it("does not merge an entry with a request id into an entry with only a page", () => {
    const rows = slotRows(
      [
        entry(
          1,
          "slot",
          slotData("users.table.actions"),
          inRequest("r1", "/en/users"),
        ),
        entry(
          2,
          "slot",
          slotData("users.table.actions"),
          inRequest(null, "/en/users"),
        ),
      ],
      t,
    );

    expect(rows.map((row) => row.key)).toEqual([1, 2]);
  });

  it("collapses two override entries of one handle in one request into the latest", () => {
    const rows = slotRows(
      [
        entry(
          1,
          "override",
          overrideData("users.invite-dialog", "fallback"),
          inRequest("r1"),
        ),
        entry(
          2,
          "override",
          overrideData("users.invite-dialog", "core"),
          inRequest("r1"),
        ),
      ],
      t,
    );

    expect(rows).toHaveLength(1);
    expect(rows[0].key).toBe(2);
    expect(rows[0].status).toBe("core");
  });

  it("keeps one override row per request", () => {
    const rows = slotRows(
      [
        entry(
          1,
          "override",
          overrideData("users.invite-dialog"),
          inRequest("r1"),
        ),
        entry(
          2,
          "override",
          overrideData("users.invite-dialog"),
          inRequest("r2"),
        ),
      ],
      t,
    );

    expect(rows.map((row) => row.key)).toEqual([1, 2]);
  });

  it("never merges an override with a slot that has the same name", () => {
    const rows = slotRows(
      [
        entry(1, "slot", slotData("users.invite-dialog"), inRequest("r1")),
        entry(
          2,
          "override",
          overrideData("users.invite-dialog"),
          inRequest("r1"),
        ),
      ],
      t,
    );

    expect(rows.map((row) => row.kind)).toEqual(["slot", "override"]);
  });
});
