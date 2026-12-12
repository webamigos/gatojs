import { describe, expect, it } from "vitest";
import { test, fc } from "@fast-check/vitest";
import {
  N_PLUS_ONE_THRESHOLD,
  SLOW_QUERY_MS,
  normalizeSqlShape,
  queryHints,
} from "../query-hints";

const SHAPE_SQL = 'SELECT "id" FROM "user" WHERE "id" = $1';
const SHAPE_NORMALIZED = 'SELECT "id" FROM "user" WHERE "id" = ?';

function entries(
  count: number,
  requestId: string | null,
  sql: string = SHAPE_SQL,
  durationMs = 1,
) {
  return Array.from({ length: count }, () => ({ requestId, sql, durationMs }));
}

describe("thresholds", () => {
  it("flags five repeated queries and a query slower than 100 ms", () => {
    expect(N_PLUS_ONE_THRESHOLD).toBe(5);
    expect(SLOW_QUERY_MS).toBe(100);
  });
});

describe("normalizeSqlShape", () => {
  it("replaces parameters, string literals and numbers with placeholders", () => {
    expect(
      normalizeSqlShape(
        'SELECT "id" FROM "user" WHERE "id" = $1 AND "name" = \'Ann\' LIMIT 5',
      ),
    ).toBe('SELECT "id" FROM "user" WHERE "id" = ? AND "name" = ? LIMIT ?');
  });

  it("collapses whitespace and the case of keywords", () => {
    expect(normalizeSqlShape("select  1")).toBe(normalizeSqlShape("SELECT 1"));
    expect(normalizeSqlShape("SELECT\n  1")).toBe(
      normalizeSqlShape("SELECT 1"),
    );
  });

  it("ignores surrounding whitespace", () => {
    expect(normalizeSqlShape("  SELECT 1  ")).toBe("SELECT ?");
    expect(normalizeSqlShape("\n\nSELECT 1\n")).toBe("SELECT ?");
    expect(normalizeSqlShape("\n\nSELECT 1\n")).toBe(
      normalizeSqlShape("SELECT 1"),
    );
  });

  it("replaces a decimal literal with one placeholder", () => {
    expect(normalizeSqlShape("SELECT 1.25")).toBe("SELECT ?");
    expect(normalizeSqlShape("SELECT * FROM T WHERE X > 10.125")).toBe(
      "SELECT * FROM T WHERE X > ?",
    );
  });

  it("gives two queries differing only in literals the same shape", () => {
    expect(
      normalizeSqlShape('SELECT * FROM "a" WHERE "x" = \'one\' AND "y" = 7'),
    ).toBe(
      normalizeSqlShape('SELECT * FROM "a" WHERE "x" = \'two\' AND "y" = 912'),
    );
  });

  it("keeps different tables as different shapes", () => {
    expect(normalizeSqlShape('SELECT 1 FROM "a"')).not.toBe(
      normalizeSqlShape('SELECT 1 FROM "b"'),
    );
  });

  it("does not turn digits inside a quoted identifier into a placeholder", () => {
    expect(normalizeSqlShape('SELECT 1 FROM "table2"')).toBe(
      'SELECT ? FROM "table2"',
    );
  });

  it("keeps an apostrophe-escaped literal as one placeholder", () => {
    expect(normalizeSqlShape("SELECT 'it''s' FROM \"a\"")).toBe(
      'SELECT ? FROM "a"',
    );
  });

  test.prop([fc.stringMatching(/^[a-z ]{1,12}$/)])(
    "ignores the content of a string literal",
    (text) => {
      expect(normalizeSqlShape(`SELECT '${text}' FROM "a"`)).toBe(
        'SELECT ? FROM "a"',
      );
    },
  );

  test.prop([fc.integer({ min: 0, max: 1_000_000 })])(
    "ignores the value of a numeric literal",
    (n) => {
      expect(normalizeSqlShape(`SELECT "a" FROM "t" LIMIT ${n}`)).toBe(
        'SELECT "a" FROM "t" LIMIT ?',
      );
    },
  );

  test.prop([fc.integer({ min: 1, max: 99 })])(
    "ignores the number of a positional parameter",
    (n) => {
      expect(normalizeSqlShape(`SELECT "a" FROM "t" WHERE "b" = $${n}`)).toBe(
        'SELECT "a" FROM "t" WHERE "b" = ?',
      );
    },
  );

  test.prop([fc.stringMatching(/^[A-Za-z0-9_ ,'$="()*]{0,40}$/)])(
    "is idempotent",
    (sql) => {
      const once = normalizeSqlShape(sql);
      expect(normalizeSqlShape(once)).toBe(once);
    },
  );
});

describe("queryHints possible-n-plus-one", () => {
  it("reports five entries of one shape in one request", () => {
    expect(queryHints(entries(5, "req-1"))).toEqual([
      {
        kind: "possible-n-plus-one",
        requestId: "req-1",
        shape: SHAPE_NORMALIZED,
        count: 5,
      },
    ]);
  });

  it("reports nothing for four entries", () => {
    expect(queryHints(entries(4, "req-1"))).toEqual([]);
  });

  it("reports one hint with the full count for six entries", () => {
    expect(queryHints(entries(6, "req-1"))).toEqual([
      {
        kind: "possible-n-plus-one",
        requestId: "req-1",
        shape: SHAPE_NORMALIZED,
        count: 6,
      },
    ]);
  });

  it("does not add up the same shape across two requests", () => {
    expect(
      queryHints([...entries(3, "req-1"), ...entries(3, "req-2")]),
    ).toEqual([]);
  });

  it("counts entries whose literals differ as one shape", () => {
    const sqls = [1, 2, 3, 4, 5].map(
      (n) => `SELECT "id" FROM "user" WHERE "id" = ${n}`,
    );
    const result = queryHints(
      sqls.map((sql) => ({ requestId: "req-1", sql, durationMs: 1 })),
    );

    expect(result).toEqual([
      {
        kind: "possible-n-plus-one",
        requestId: "req-1",
        shape: 'SELECT "id" FROM "user" WHERE "id" = ?',
        count: 5,
      },
    ]);
  });

  it("does not add up different shapes in one request", () => {
    expect(
      queryHints([
        ...entries(3, "req-1", 'SELECT 1 FROM "a"'),
        ...entries(3, "req-1", 'SELECT 1 FROM "b"'),
      ]),
    ).toEqual([]);
  });

  it("reports one hint per request when two requests each repeat a shape", () => {
    expect(
      queryHints([...entries(5, "req-1"), ...entries(6, "req-2")]),
    ).toEqual([
      {
        kind: "possible-n-plus-one",
        requestId: "req-1",
        shape: SHAPE_NORMALIZED,
        count: 5,
      },
      {
        kind: "possible-n-plus-one",
        requestId: "req-2",
        shape: SHAPE_NORMALIZED,
        count: 6,
      },
    ]);
  });

  it("does not report entries without a request id as n plus one", () => {
    expect(queryHints(entries(8, null))).toEqual([]);
  });
});

describe("queryHints slow-query", () => {
  it("reports a 101 ms query", () => {
    expect(
      queryHints([{ requestId: "req-1", sql: SHAPE_SQL, durationMs: 101 }]),
    ).toEqual([
      {
        kind: "slow-query",
        requestId: "req-1",
        shape: SHAPE_NORMALIZED,
        durationMs: 101,
      },
    ]);
  });

  it("reports nothing for exactly 100 ms", () => {
    expect(
      queryHints([{ requestId: "req-1", sql: SHAPE_SQL, durationMs: 100 }]),
    ).toEqual([]);
  });

  it("reports a slow query without a request id", () => {
    expect(
      queryHints([{ requestId: null, sql: SHAPE_SQL, durationMs: 250 }]),
    ).toEqual([
      {
        kind: "slow-query",
        requestId: null,
        shape: SHAPE_NORMALIZED,
        durationMs: 250,
      },
    ]);
  });

  it("reports each slow query separately", () => {
    const result = queryHints([
      { requestId: "req-1", sql: SHAPE_SQL, durationMs: 150 },
      { requestId: "req-1", sql: 'SELECT 1 FROM "a"', durationMs: 5 },
      { requestId: "req-1", sql: 'SELECT 2 FROM "b"', durationMs: 300 },
    ]);

    expect(result).toEqual([
      {
        kind: "slow-query",
        requestId: "req-1",
        shape: SHAPE_NORMALIZED,
        durationMs: 150,
      },
      {
        kind: "slow-query",
        requestId: "req-1",
        shape: 'SELECT ? FROM "b"',
        durationMs: 300,
      },
    ]);
  });

  it("gives both hints for five slow queries of one shape", () => {
    const result = queryHints(entries(5, "req-1", SHAPE_SQL, 200));

    expect(
      result.filter((hint) => hint.kind === "possible-n-plus-one"),
    ).toEqual([
      {
        kind: "possible-n-plus-one",
        requestId: "req-1",
        shape: SHAPE_NORMALIZED,
        count: 5,
      },
    ]);
    expect(result.filter((hint) => hint.kind === "slow-query")).toHaveLength(5);
  });

  it("returns no hints for no entries", () => {
    expect(queryHints([])).toEqual([]);
  });
});
