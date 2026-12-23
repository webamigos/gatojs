import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { mergeLogPages } from "../merge-log-pages";

const row = fc.integer({ min: 1, max: 12 }).map((number) => ({
  id: `row-${number}`,
  createdAt: new Date("2026-12-19T10:00:00.000Z"),
}));
const page = fc.record({
  items: fc.uniqueArray(row, { selector: ({ id }) => id, maxLength: 12 }),
  nextCursor: fc.constantFrom(null, "cursor-1", "cursor-2"),
});

describe("mergeLogPages", () => {
  it("adds the older rows behind the newest page and keeps a shared row once", () => {
    expect(
      mergeLogPages(
        { items: [{ id: "3" }, { id: "2" }], nextCursor: "2" },
        { items: [{ id: "2" }, { id: "1" }], nextCursor: null },
      ),
    ).toEqual({
      items: [{ id: "3" }, { id: "2" }, { id: "1" }],
      nextCursor: null,
    });
  });

  it("goes on from the end of the loaded rows, not of the newest page", () => {
    expect(
      mergeLogPages(
        { items: [{ id: "5" }, { id: "4" }], nextCursor: "4" },
        { items: [{ id: "4" }, { id: "3" }, { id: "2" }], nextCursor: "2" },
      ),
    ).toEqual({
      items: [{ id: "5" }, { id: "4" }, { id: "3" }, { id: "2" }],
      nextCursor: "2",
    });
  });

  it("shows a shared row as the newest page has it", () => {
    expect(
      mergeLogPages(
        { items: [{ id: "2", status: "succeeded" }], nextCursor: "2" },
        {
          items: [
            { id: "2", status: "pending" },
            { id: "1", status: "failed" },
          ],
          nextCursor: null,
        },
      ),
    ).toEqual({
      items: [
        { id: "2", status: "succeeded" },
        { id: "1", status: "failed" },
      ],
      nextCursor: null,
    });
  });

  it("drops the loaded rows when no row is shared", () => {
    expect(
      mergeLogPages(
        { items: [{ id: "3" }, { id: "2" }], nextCursor: "2" },
        { items: [{ id: "1" }], nextCursor: null },
      ),
    ).toEqual({ items: [{ id: "3" }, { id: "2" }], nextCursor: "2" });
  });

  it("is the newest page when nothing was loaded", () => {
    expect(
      mergeLogPages(
        { items: [{ id: "3" }, { id: "2" }], nextCursor: "2" },
        null,
      ),
    ).toEqual({ items: [{ id: "3" }, { id: "2" }], nextCursor: "2" });
  });

  it("drops the loaded rows when the newest page is the complete log", () => {
    expect(
      mergeLogPages(
        { items: [{ id: "3" }, { id: "2" }], nextCursor: null },
        { items: [{ id: "2" }, { id: "1" }], nextCursor: "1" },
      ),
    ).toEqual({ items: [{ id: "3" }, { id: "2" }], nextCursor: null });
  });

  test.prop([page, fc.option(page)])(
    "starts with the whole newest page and has no row twice",
    (newest, loaded) => {
      const { items } = mergeLogPages(newest, loaded);
      const ids = items.map(({ id }) => id);

      expect(items.slice(0, newest.items.length)).toEqual(newest.items);
      expect(new Set(ids).size).toBe(ids.length);
    },
  );

  test.prop([page, fc.option(page)])(
    "adds nothing to a newest page that is the complete log",
    (newest, loaded) => {
      const complete = { items: newest.items, nextCursor: null };

      expect(mergeLogPages(complete, loaded)).toEqual(complete);
    },
  );
});
