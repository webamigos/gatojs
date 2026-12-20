import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  formatSql,
  mainTable,
  shortenSql,
  tokenizeSql,
  type SqlToken,
} from "../sql-format";

const KEYWORDS = [
  "SELECT",
  "FROM",
  "WHERE",
  "AND",
  "OR",
  "NOT",
  "IN",
  "IS",
  "NULL",
  "AS",
  "ON",
  "JOIN",
  "LEFT",
  "RIGHT",
  "INNER",
  "OUTER",
  "FULL",
  "CROSS",
  "GROUP",
  "BY",
  "ORDER",
  "ASC",
  "DESC",
  "LIMIT",
  "OFFSET",
  "INSERT",
  "INTO",
  "VALUES",
  "UPDATE",
  "SET",
  "DELETE",
  "RETURNING",
  "DISTINCT",
  "COUNT",
  "HAVING",
  "LIKE",
  "ILIKE",
  "BETWEEN",
  "EXISTS",
  "CASE",
  "WHEN",
  "THEN",
  "ELSE",
  "END",
  "BEGIN",
  "COMMIT",
  "ROLLBACK",
  "WITH",
  "UNION",
  "ALL",
  "CONFLICT",
  "DO",
  "NOTHING",
  "TRUE",
  "FALSE",
];

const SQL_FRAGMENTS = [
  "SELECT",
  "select",
  "FROM",
  "from",
  "WHERE",
  "ORDER BY",
  "GROUP BY",
  "HAVING",
  "LIMIT",
  "OFFSET",
  "RETURNING",
  "VALUES",
  "SET",
  "LEFT JOIN",
  "JOIN",
  "INSERT INTO",
  "UPDATE",
  '"public"',
  '"users"',
  '"User"',
  '"order"',
  '"a""b"',
  ".",
  ",",
  "'",
  '"',
  "''",
  "'it''s'",
  "'a FROM b'",
  "(",
  ")",
  "$1",
  "$",
  "12",
  "3.5",
  "x",
  "_y",
  " ",
  "  ",
  "\n",
  "\t",
  "=",
];

const sqlLike = fc
  .array(fc.constantFrom(...SQL_FRAGMENTS), { maxLength: 40 })
  .map((parts) => parts.join(""));

const anySql = fc.oneof(fc.string(), sqlLike);

const kinds = (tokens: SqlToken[]) => tokens.map((token) => token.kind);

const stringTexts = (sql: string) =>
  tokenizeSql(sql)
    .filter((token) => token.kind === "string")
    .map((token) => token.text);

describe("tokenizeSql", () => {
  it("splits a query with an identifier, a parameter, an escaped string and a number", () => {
    expect(
      tokenizeSql("SELECT \"a\" FROM t WHERE x = $1 AND y = 'it''s' LIMIT 10"),
    ).toEqual([
      { kind: "keyword", text: "SELECT" },
      { kind: "space", text: " " },
      { kind: "identifier", text: '"a"' },
      { kind: "space", text: " " },
      { kind: "keyword", text: "FROM" },
      { kind: "space", text: " " },
      { kind: "identifier", text: "t" },
      { kind: "space", text: " " },
      { kind: "keyword", text: "WHERE" },
      { kind: "space", text: " " },
      { kind: "identifier", text: "x" },
      { kind: "space", text: " " },
      { kind: "punctuation", text: "=" },
      { kind: "space", text: " " },
      { kind: "parameter", text: "$1" },
      { kind: "space", text: " " },
      { kind: "keyword", text: "AND" },
      { kind: "space", text: " " },
      { kind: "identifier", text: "y" },
      { kind: "space", text: " " },
      { kind: "punctuation", text: "=" },
      { kind: "space", text: " " },
      { kind: "string", text: "'it''s'" },
      { kind: "space", text: " " },
      { kind: "keyword", text: "LIMIT" },
      { kind: "space", text: " " },
      { kind: "number", text: "10" },
    ]);
  });

  it("runs an unterminated quoted identifier to the end of the input", () => {
    expect(tokenizeSql('select "x')).toEqual([
      { kind: "keyword", text: "select" },
      { kind: "space", text: " " },
      { kind: "identifier", text: '"x' },
    ]);
  });

  it("runs an unterminated string to the end of the input", () => {
    expect(tokenizeSql("x = 'ab c")).toEqual([
      { kind: "identifier", text: "x" },
      { kind: "space", text: " " },
      { kind: "punctuation", text: "=" },
      { kind: "space", text: " " },
      { kind: "string", text: "'ab c" },
    ]);
  });

  it("does not end a string on a doubled quote", () => {
    expect(tokenizeSql("'a''b' c")).toEqual([
      { kind: "string", text: "'a''b'" },
      { kind: "space", text: " " },
      { kind: "identifier", text: "c" },
    ]);
  });

  it("keeps a string that ends in a doubled quote open to the end of the input", () => {
    expect(tokenizeSql("'a'' b")).toEqual([{ kind: "string", text: "'a'' b" }]);
  });

  it("reads an empty string as one string token", () => {
    expect(tokenizeSql("''")).toEqual([{ kind: "string", text: "''" }]);
  });

  it("does not end a quoted identifier on a doubled double quote", () => {
    expect(tokenizeSql('"a""b".c')).toEqual([
      { kind: "identifier", text: '"a""b"' },
      { kind: "punctuation", text: "." },
      { kind: "identifier", text: "c" },
    ]);
  });

  it("keeps a single quote inside a quoted identifier and a double quote inside a string", () => {
    expect(tokenizeSql('"it\'s" \'say "hi"\'')).toEqual([
      { kind: "identifier", text: '"it\'s"' },
      { kind: "space", text: " " },
      { kind: "string", text: "'say \"hi\"'" },
    ]);
  });

  it("reads a decimal number as one token", () => {
    expect(tokenizeSql("3.14")).toEqual([{ kind: "number", text: "3.14" }]);
  });

  it("leaves a trailing dot after a number as punctuation", () => {
    expect(tokenizeSql("3.")).toEqual([
      { kind: "number", text: "3" },
      { kind: "punctuation", text: "." },
    ]);
  });

  it("reads a multi-digit parameter as one token and a lone dollar as punctuation", () => {
    expect(tokenizeSql("$12 $a")).toEqual([
      { kind: "parameter", text: "$12" },
      { kind: "space", text: " " },
      { kind: "punctuation", text: "$" },
      { kind: "identifier", text: "a" },
    ]);
  });

  it("reads words with digits and underscores as one identifier", () => {
    expect(tokenizeSql("_x a1_b")).toEqual([
      { kind: "identifier", text: "_x" },
      { kind: "space", text: " " },
      { kind: "identifier", text: "a1_b" },
    ]);
  });

  it("does not read a keyword prefix of a longer word as a keyword", () => {
    expect(tokenizeSql("fromage selected")).toEqual([
      { kind: "identifier", text: "fromage" },
      { kind: "space", text: " " },
      { kind: "identifier", text: "selected" },
    ]);
  });

  it("joins a run of mixed whitespace into one space token", () => {
    expect(tokenizeSql("a \n\t b")).toEqual([
      { kind: "identifier", text: "a" },
      { kind: "space", text: " \n\t " },
      { kind: "identifier", text: "b" },
    ]);
  });

  it("reads every other character as a single punctuation token", () => {
    expect(tokenizeSql("<>::")).toEqual([
      { kind: "punctuation", text: "<" },
      { kind: "punctuation", text: ">" },
      { kind: "punctuation", text: ":" },
      { kind: "punctuation", text: ":" },
    ]);
  });

  it("returns no tokens for an empty input", () => {
    expect(tokenizeSql("")).toEqual([]);
  });

  it.each(KEYWORDS)("reads %s as a keyword", (keyword) => {
    expect(kinds(tokenizeSql(keyword))).toEqual(["keyword"]);
  });

  it("reads keywords case-insensitively", () => {
    expect(kinds(tokenizeSql("Select from wHeRe returning"))).toEqual([
      "keyword",
      "space",
      "keyword",
      "space",
      "keyword",
      "space",
      "keyword",
    ]);
  });

  it("reads a word outside the keyword list as an identifier", () => {
    expect(tokenizeSql("users")).toEqual([
      { kind: "identifier", text: "users" },
    ]);
  });

  test.prop([anySql])("joins the token texts back into the input", (sql) => {
    expect(
      tokenizeSql(sql)
        .map((token) => token.text)
        .join(""),
    ).toBe(sql);
  });
});

describe("shortenSql", () => {
  it("drops the public schema and unquotes lower-case names", () => {
    expect(
      shortenSql(
        'SELECT "public"."users"."id", "public"."users"."name" FROM "public"."users" WHERE "public"."users"."id" = $1',
      ),
    ).toBe("SELECT users.id, users.name FROM users WHERE users.id = $1");
  });

  it("keeps an upper-case name quoted", () => {
    expect(shortenSql('SELECT "public"."User"."id" FROM "public"."User"')).toBe(
      'SELECT "User".id FROM "User"',
    );
  });

  it("keeps a schema other than public and unquotes it", () => {
    expect(shortenSql('SELECT "audit"."log"."at" FROM "audit"."log"')).toBe(
      "SELECT audit.log.at FROM audit.log",
    );
  });

  it("keeps a keyword name quoted", () => {
    expect(shortenSql('SELECT "public"."t"."order" FROM "public"."t"')).toBe(
      'SELECT t."order" FROM t',
    );
  });

  it("keeps a lower-case keyword name quoted whatever the case of the list", () => {
    expect(shortenSql('SELECT "select", "count" FROM t')).toBe(
      'SELECT "select", "count" FROM t',
    );
  });

  it("leaves the text inside a string unchanged", () => {
    expect(shortenSql('SELECT \'"public"."x"\' FROM t')).toBe(
      'SELECT \'"public"."x"\' FROM t',
    );
  });

  it("keeps a name with a space, a leading digit, an escaped quote or no content quoted", () => {
    expect(shortenSql('SELECT "a b", "1a", "a""b", "" FROM t')).toBe(
      'SELECT "a b", "1a", "a""b", "" FROM t',
    );
  });

  it("keeps a mixed-case or upper-case name quoted", () => {
    expect(shortenSql('SELECT "organizationId", "ID" FROM t')).toBe(
      'SELECT "organizationId", "ID" FROM t',
    );
  });

  it("unquotes names with digits and underscores", () => {
    expect(shortenSql('SELECT "_x", "a1_b" FROM t')).toBe(
      "SELECT _x, a1_b FROM t",
    );
  });

  it("keeps a schema whose name only starts with public", () => {
    expect(shortenSql('SELECT "publicx"."t"."id" FROM "publicx"."t"')).toBe(
      "SELECT publicx.t.id FROM publicx.t",
    );
  });

  it("leaves SQL without quoted names unchanged", () => {
    expect(shortenSql("SELECT a FROM t WHERE x = $1")).toBe(
      "SELECT a FROM t WHERE x = $1",
    );
  });

  test.prop([anySql])("never changes the text of strings", (sql) => {
    expect(stringTexts(shortenSql(sql))).toEqual(stringTexts(sql));
  });

  it.each([
    ['SELECT "public"', "SELECT public"],
    ['SELECT "public".id', "SELECT public.id"],
    ['SELECT "public".', "SELECT public."],
    ['SELECT "public","x"', "SELECT public,x"],
  ])("keeps public when no quoted name follows it in %s", (sql, expected) => {
    expect(shortenSql(sql)).toBe(expected);
  });
});

describe("formatSql", () => {
  it("puts FROM, WHERE, ORDER BY, LIMIT and OFFSET on their own lines", () => {
    expect(
      formatSql(
        "SELECT users.id, users.name FROM users WHERE users.id = $1 ORDER BY users.id ASC LIMIT $2 OFFSET $3",
      ),
    ).toBe(
      "SELECT users.id, users.name\nFROM users\nWHERE users.id = $1\nORDER BY users.id ASC\nLIMIT $2\nOFFSET $3",
    );
  });

  it("keeps LEFT with its JOIN on one new line", () => {
    expect(formatSql("SELECT a FROM t LEFT JOIN u ON u.id = t.u_id")).toBe(
      "SELECT a\nFROM t\nLEFT JOIN u ON u.id = t.u_id",
    );
  });

  it.each([
    [
      "RIGHT JOIN",
      "SELECT a FROM t RIGHT JOIN u ON u.id = t.id",
      "SELECT a\nFROM t\nRIGHT JOIN u ON u.id = t.id",
    ],
    [
      "INNER JOIN",
      "SELECT a FROM t INNER JOIN u ON u.id = t.id",
      "SELECT a\nFROM t\nINNER JOIN u ON u.id = t.id",
    ],
    [
      "CROSS JOIN",
      "SELECT a FROM t CROSS JOIN u",
      "SELECT a\nFROM t\nCROSS JOIN u",
    ],
    [
      "FULL OUTER JOIN",
      "SELECT a FROM t FULL OUTER JOIN u ON u.id = t.id",
      "SELECT a\nFROM t\nFULL OUTER JOIN u ON u.id = t.id",
    ],
    [
      "LEFT OUTER JOIN",
      "SELECT a FROM t LEFT OUTER JOIN u ON u.id = t.id",
      "SELECT a\nFROM t\nLEFT OUTER JOIN u ON u.id = t.id",
    ],
    [
      "OUTER JOIN",
      "SELECT a FROM t OUTER JOIN u ON u.id = t.id",
      "SELECT a\nFROM t\nOUTER JOIN u ON u.id = t.id",
    ],
    [
      "JOIN",
      "SELECT a FROM t JOIN u ON u.id = t.id",
      "SELECT a\nFROM t\nJOIN u ON u.id = t.id",
    ],
  ])("puts %s on its own line", (_name, sql, expected) => {
    expect(formatSql(sql)).toBe(expected);
  });

  it("keeps a subquery inside parentheses inline", () => {
    expect(
      formatSql(
        "SELECT a FROM t WHERE t.id IN (SELECT b FROM u WHERE u.x = $1)",
      ),
    ).toBe("SELECT a\nFROM t\nWHERE t.id IN (SELECT b FROM u WHERE u.x = $1)");
  });

  it("breaks again after a closed parenthesis", () => {
    expect(formatSql("SELECT (a) FROM t WHERE (x) = $1")).toBe(
      "SELECT (a)\nFROM t\nWHERE (x) = $1",
    );
  });

  it("keeps a nested subquery inline at every depth", () => {
    expect(
      formatSql(
        "SELECT a FROM t WHERE x IN (SELECT b FROM (SELECT c FROM v) WHERE y = 1) LIMIT 1",
      ),
    ).toBe(
      "SELECT a\nFROM t\nWHERE x IN (SELECT b FROM (SELECT c FROM v) WHERE y = 1)\nLIMIT 1",
    );
  });

  it("does not break inside a string", () => {
    expect(formatSql("SELECT 'a FROM b' FROM t")).toBe(
      "SELECT 'a FROM b'\nFROM t",
    );
  });

  it("does not count a parenthesis inside a string", () => {
    expect(formatSql("SELECT '(' FROM t WHERE x = ')'")).toBe(
      "SELECT '('\nFROM t\nWHERE x = ')'",
    );
  });

  it("does not break inside a string with an escaped quote", () => {
    expect(formatSql("SELECT 'it''s FROM here' FROM t")).toBe(
      "SELECT 'it''s FROM here'\nFROM t",
    );
  });

  it("does not break inside a quoted identifier", () => {
    expect(formatSql('SELECT "a FROM b" FROM t')).toBe(
      'SELECT "a FROM b"\nFROM t',
    );
  });

  it("puts VALUES and RETURNING on their own lines", () => {
    expect(
      formatSql(
        'INSERT INTO "public"."sessions" ("id") VALUES ($1) RETURNING "id"',
      ),
    ).toBe(
      'INSERT INTO "public"."sessions" ("id")\nVALUES ($1)\nRETURNING "id"',
    );
  });

  it("puts SET and WHERE of an update on their own lines", () => {
    expect(formatSql("UPDATE t SET a = $1 WHERE id = $2")).toBe(
      "UPDATE t\nSET a = $1\nWHERE id = $2",
    );
  });

  it("puts GROUP BY and HAVING on their own lines", () => {
    expect(
      formatSql(
        "SELECT a, COUNT(b) FROM t GROUP BY a HAVING COUNT(b) > 1 ORDER BY a DESC",
      ),
    ).toBe(
      "SELECT a, COUNT(b)\nFROM t\nGROUP BY a\nHAVING COUNT(b) > 1\nORDER BY a DESC",
    );
  });

  it("puts RETURNING of a delete on its own line", () => {
    expect(formatSql('DELETE FROM t WHERE id = $1 RETURNING "id"')).toBe(
      'DELETE\nFROM t\nWHERE id = $1\nRETURNING "id"',
    );
  });

  it("does not break before other keywords", () => {
    expect(
      formatSql(
        "SELECT DISTINCT a AS b FROM t WHERE a IS NOT NULL AND b IN (1) OR c LIKE $1",
      ),
    ).toBe(
      "SELECT DISTINCT a AS b\nFROM t\nWHERE a IS NOT NULL AND b IN (1) OR c LIKE $1",
    );
  });

  it("does not break before BY without GROUP or ORDER", () => {
    expect(formatSql("SELECT by FROM t")).toBe("SELECT by\nFROM t");
  });

  it("breaks before lower-case clause keywords", () => {
    expect(formatSql("select a from t where x = 1 order by a")).toBe(
      "select a\nfrom t\nwhere x = 1\norder by a",
    );
  });

  it("turns any whitespace before a clause into one newline", () => {
    expect(formatSql("SELECT a  \n\t FROM t\n\nWHERE x = 1")).toBe(
      "SELECT a\nFROM t\nWHERE x = 1",
    );
  });

  it("keeps whitespace that is not before a clause", () => {
    expect(formatSql("SELECT  a,\n b FROM t")).toBe("SELECT  a,\n b\nFROM t");
  });

  it("does not start with a newline when the input starts with a clause", () => {
    expect(formatSql("FROM t WHERE x = 1")).toBe("FROM t\nWHERE x = 1");
  });

  it("does not break a word that only contains a clause keyword", () => {
    expect(formatSql("SELECT fromage, wherever FROM t")).toBe(
      "SELECT fromage, wherever\nFROM t",
    );
  });

  it("leaves a statement without clauses unchanged", () => {
    expect(formatSql("BEGIN")).toBe("BEGIN");
  });

  test.prop([anySql])("changes nothing but whitespace", (sql) => {
    expect(formatSql(sql).replace(/\s/g, "")).toBe(sql.replace(/\s/g, ""));
  });

  test.prop([anySql])("is idempotent", (sql) => {
    const once = formatSql(sql);
    expect(formatSql(once)).toBe(once);
  });

  it.each([
    ["SELECT LEFT(a, 2) FROM t", "SELECT LEFT(a, 2)\nFROM t"],
    [
      "SELECT a FROM t WHERE x IN (SELECT u.b FROM u)",
      "SELECT a\nFROM t\nWHERE x IN (SELECT u.b FROM u)",
    ],
    [" SELECT a FROM t", " SELECT a\nFROM t"],
    ["SELECT a FROM t GROUP x", "SELECT a\nFROM t GROUP x"],
    ["SELECT a FROM t LEFT JOIN", "SELECT a\nFROM t\nLEFT JOIN"],
    ["SELECT (a)ORDER BY a", "SELECT (a)\nORDER BY a"],
    ["SELECT a FROM t ORDER", "SELECT a\nFROM t ORDER"],
    ["SELECT a FROM t ORDER,BY a", "SELECT a\nFROM t ORDER,BY a"],
    ["SELECT (a)LEFT OUTER JOIN u", "SELECT (a)\nLEFT OUTER JOIN u"],
  ])("formats the edge case %j", (sql, expected) => {
    expect(formatSql(sql)).toBe(expected);
  });
});

describe("mainTable", () => {
  it("reads the shortened table after FROM", () => {
    expect(
      mainTable(
        'SELECT "public"."users"."id", "public"."users"."name" FROM "public"."users" WHERE "public"."users"."id" = $1',
      ),
    ).toBe("users");
  });

  it("reads the table after INTO", () => {
    expect(
      mainTable(
        'INSERT INTO "public"."sessions" ("id") VALUES ($1) RETURNING "id"',
      ),
    ).toBe("sessions");
  });

  it("reads the table after UPDATE", () => {
    expect(mainTable('UPDATE "public"."users" SET a = 1')).toBe("users");
  });

  it("returns null for a statement without a table", () => {
    expect(mainTable("BEGIN")).toBeNull();
  });

  it("returns null for a select without FROM", () => {
    expect(mainTable("SELECT 1")).toBeNull();
  });

  it("returns null for an empty input", () => {
    expect(mainTable("")).toBeNull();
  });

  it("reads the outer table and not the one of a subquery", () => {
    expect(
      mainTable(
        "SELECT a FROM t WHERE t.id IN (SELECT b FROM u WHERE u.x = $1)",
      ),
    ).toBe("t");
  });

  it("skips a FROM inside parentheses before the outer FROM", () => {
    expect(mainTable("SELECT (SELECT b FROM u) FROM t")).toBe("t");
  });

  it("returns null when the only FROM is inside parentheses", () => {
    expect(mainTable("SELECT (SELECT b FROM u)")).toBeNull();
  });

  it("skips a FROM inside a string", () => {
    expect(mainTable("SELECT 'x FROM u' FROM t")).toBe("t");
  });

  it("keeps a schema other than public", () => {
    expect(mainTable('SELECT "audit"."log"."at" FROM "audit"."log"')).toBe(
      "audit.log",
    );
  });

  it("keeps an upper-case table quoted", () => {
    expect(mainTable('SELECT "public"."User"."id" FROM "public"."User"')).toBe(
      '"User"',
    );
  });

  it("reads a plain unquoted table", () => {
    expect(mainTable("delete from sessions where id = $1")).toBe("sessions");
  });

  it.each([
    ["SELECT u.id FROM users u WHERE u.id = 1", "users"],
    ["SELECT a FROM t,u", "t"],
    ["SELECT a FROM (SELECT b FROM u) s", null],
    ['SELECT a FROM"users"', "users"],
    ["SELECT a FROM", null],
    ["SELECT a FROM ", null],
    ["SELECT a FROM t.", "t"],
  ])("reads the main table of the edge case %j as %j", (sql, expected) => {
    expect(mainTable(sql)).toBe(expected);
  });
});
