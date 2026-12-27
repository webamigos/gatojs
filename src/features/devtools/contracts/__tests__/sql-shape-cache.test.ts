import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";

const freshModules = async () => {
  vi.resetModules();
  const hints = await import("../query-hints");
  const database = await import("../views/database");
  return { ...hints, ...database };
};

const timesNormalized = (sql: string) =>
  vi
    .mocked(String.prototype.replace)
    .mock.contexts.filter((text) => String(text) === sql).length;

const numbered = (count: number) =>
  Array.from({ length: count }, (_, index) => `select ${index + 1} from cache`);

beforeEach(() => {
  vi.spyOn(String.prototype, "replace");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("sql shape cache", () => {
  it("normalizes one sql text once and keeps the result", async () => {
    const { normalizeSqlShape } = await freshModules();
    const sql = 'select "id" from "user" where "id" = $1';

    const first = normalizeSqlShape(sql);
    const second = normalizeSqlShape(sql);

    expect(first).toBe('SELECT "id" FROM "user" WHERE "id" = ?');
    expect(second).toBe('SELECT "id" FROM "user" WHERE "id" = ?');
    expect(timesNormalized(sql)).toBe(1);
  });

  it("normalizes a sql text once for the hints and the database rows", async () => {
    const { queryHints, databaseRows } = await freshModules();
    const sql = "select 7 from repeated";
    const entries = [1, 2, 3, 4, 5].map((seq): DevtoolsEntry => ({
      seq,
      at: "2026-12-11T10:00:00.000Z",
      session: "s1",
      requestId: "r1",
      page: null,
      kind: "query",
      module: null,
      durationMs: 150,
      data: { sql, durationMs: 150, target: null },
    }));

    const hints = queryHints(
      entries.map(() => ({ requestId: "r1", sql, durationMs: 1 })),
    );
    const rows = databaseRows(entries);

    expect(hints).toEqual([
      {
        kind: "possible-n-plus-one",
        requestId: "r1",
        shape: "SELECT ? FROM REPEATED",
        count: 5,
      },
    ]);
    expect(rows[0].badges).toEqual(["possible-n-plus-one", "slow"]);
    expect(timesNormalized(sql)).toBe(1);
  });

  it("keeps the shape of each sql text apart", async () => {
    const { normalizeSqlShape } = await freshModules();

    normalizeSqlShape('select 1 from "a"');
    normalizeSqlShape('select 1 from "b"');

    expect(normalizeSqlShape('select 1 from "a"')).toBe('SELECT ? FROM "a"');
    expect(normalizeSqlShape('select 1 from "b"')).toBe('SELECT ? FROM "b"');
  });

  it("keeps an empty shape too", async () => {
    const { normalizeSqlShape } = await freshModules();

    expect(normalizeSqlShape("\n \n")).toBe("");
    expect(normalizeSqlShape("\n \n")).toBe("");
    expect(timesNormalized("\n \n")).toBe(1);
  });

  it.each([
    ["constructor", "CONSTRUCTOR"],
    ["__proto__", "__PROTO__"],
  ])("treats the text %s like any other", async (sql, shape) => {
    const { normalizeSqlShape } = await freshModules();

    expect(normalizeSqlShape(sql)).toBe(shape);
    expect(normalizeSqlShape(sql)).toBe(shape);
  });

  it("still holds the first of 500 texts", async () => {
    const { normalizeSqlShape } = await freshModules();
    numbered(500).forEach(normalizeSqlShape);

    expect(normalizeSqlShape("select 1 from cache")).toBe(
      "SELECT ? FROM CACHE",
    );

    expect(timesNormalized("select 1 from cache")).toBe(1);
  });

  it("drops the oldest text for the 501st", async () => {
    const { normalizeSqlShape } = await freshModules();
    numbered(501).forEach(normalizeSqlShape);

    expect(normalizeSqlShape("select 1 from cache")).toBe(
      "SELECT ? FROM CACHE",
    );

    expect(timesNormalized("select 1 from cache")).toBe(2);
  });

  it("drops only the oldest text for the 501st", async () => {
    const { normalizeSqlShape } = await freshModules();
    numbered(501).forEach(normalizeSqlShape);

    normalizeSqlShape("select 2 from cache");
    normalizeSqlShape("select 501 from cache");

    expect(timesNormalized("select 2 from cache")).toBe(1);
    expect(timesNormalized("select 501 from cache")).toBe(1);
  });
});
