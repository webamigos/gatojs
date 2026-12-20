# Dev console: readability pass (DEV-1076)

Status: in progress (branch `feat/dev-1076-console-readability`, one PR to main). Task mode: strict.
Source: owner feedback 2026-12-19 (ClickUp DEV-1076): the Database tab shows Prisma SQL as one long line of
quoted identifiers (`SELECT "public"."users"."id", … FROM "public"."users" WHERE …`); request methods and
entry kinds all look the same.

**Versions:** `core` patch (the dev console files belong to the core manifest).
**No new dependency:** a small tokenizer in `contracts/` is enough; `sql-formatter` would add ~300 kB for
three functions. The console stays dev-only (`build/strip-client.ts` unchanged).
**Parameters:** the probe already records `params` (shown in the details as before); no new recording.

## T1. SQL formatting (pure, `src/features/devtools/contracts/sql-format.ts`)

```ts
export type SqlTokenKind =
  "keyword" | "identifier" | "parameter" | "string" | "number" | "punctuation" | "space";
export interface SqlToken { kind: SqlTokenKind; text: string }
export function tokenizeSql(sql: string): SqlToken[];
export function shortenSql(sql: string): string;
export function formatSql(sql: string): string;
export function mainTable(sql: string): string | null;
```

- `tokenizeSql`: `"…"` (with `""` escapes) is one `identifier` token; `'…'` (with `''` escapes) one
  `string`; `$<digits>` a `parameter`; digits (with an optional `.digits`) a `number`; a word
  (`[A-Za-z_][A-Za-z0-9_]*`) a `keyword` when it is in the keyword list (case-insensitive: SELECT, FROM,
  WHERE, AND, OR, NOT, IN, IS, NULL, AS, ON, JOIN, LEFT, RIGHT, INNER, OUTER, FULL, CROSS, GROUP, BY,
  ORDER, ASC, DESC, LIMIT, OFFSET, INSERT, INTO, VALUES, UPDATE, SET, DELETE, RETURNING, DISTINCT, COUNT,
  HAVING, LIKE, ILIKE, BETWEEN, EXISTS, CASE, WHEN, THEN, ELSE, END, BEGIN, COMMIT, ROLLBACK, WITH,
  UNION, ALL, CONFLICT, DO, NOTHING, TRUE, FALSE), else an `identifier`; a whitespace run `space`;
  any other single character `punctuation`. An unterminated quote runs to the end of the input.
- `shortenSql`: drops a `"public".` schema prefix before a quoted identifier, then unquotes a quoted
  identifier whose content matches `^[a-z_][a-z0-9_]*$` and is not in the keyword list. Strings and
  other schemas' names keep their text apart from the same unquoting.
- `formatSql`: puts each main clause at paren depth 0 on its own line: `FROM`, `WHERE`, `GROUP BY`,
  `ORDER BY`, `HAVING`, `LIMIT`, `OFFSET`, `RETURNING`, `VALUES`, `SET`, and a `JOIN` together with its
  `LEFT`/`RIGHT`/`INNER`/`FULL`/`CROSS`/`OUTER` prefix. The whitespace before such a clause becomes one
  `\n`; no leading newline; everything else is unchanged.
- `mainTable`: the shortened name of the first identifier (with an optional `schema.` part) after the first
  `FROM`, `INTO` or `UPDATE` at depth 0, only when that identifier comes right after the keyword (a
  subquery after `FROM` gives `null`); `null` when there is none.

### Behaviors

1. `tokenizeSql('SELECT "a" FROM t WHERE x = $1 AND y = \'it\'\'s\' LIMIT 10')` → kinds in order:
   keyword, space, identifier `"a"`, space, keyword, space, identifier `t`, space, keyword, space,
   identifier `x`, space, punctuation `=`, space, parameter `$1`, space, keyword `AND`, space, identifier
   `y`, space, punctuation, space, string `'it''s'`, space, keyword `LIMIT`, space, number `10`.
2. `tokenizeSql('select "x')` → keyword `select`, space, identifier `"x` (unterminated).
3. `shortenSql('SELECT "public"."users"."id", "public"."users"."name" FROM "public"."users" WHERE "public"."users"."id" = $1')`
   → `SELECT users.id, users.name FROM users WHERE users.id = $1`.
4. `shortenSql('SELECT "public"."User"."id" FROM "public"."User"')` → `SELECT "User".id FROM "User"`.
5. `shortenSql('SELECT "audit"."log"."at" FROM "audit"."log"')` → `SELECT audit.log.at FROM audit.log`.
6. `shortenSql('SELECT "public"."t"."order" FROM "public"."t"')` → `SELECT t."order" FROM t` (keyword stays quoted).
7. `shortenSql("SELECT '\"public\".\"x\"' FROM t")` → unchanged.
8. `formatSql('SELECT users.id, users.name FROM users WHERE users.id = $1 ORDER BY users.id ASC LIMIT $2 OFFSET $3')`
   → `SELECT users.id, users.name\nFROM users\nWHERE users.id = $1\nORDER BY users.id ASC\nLIMIT $2\nOFFSET $3`.
9. `formatSql('SELECT a FROM t LEFT JOIN u ON u.id = t.u_id')` → `SELECT a\nFROM t\nLEFT JOIN u ON u.id = t.u_id`.
10. `formatSql('SELECT a FROM t WHERE t.id IN (SELECT b FROM u WHERE u.x = $1)')` →
    `SELECT a\nFROM t\nWHERE t.id IN (SELECT b FROM u WHERE u.x = $1)` (the subquery stays inline).
11. `formatSql("SELECT 'a FROM b' FROM t")` → `SELECT 'a FROM b'\nFROM t`.
12. `formatSql('INSERT INTO "public"."sessions" ("id") VALUES ($1) RETURNING "id"')` →
    `INSERT INTO "public"."sessions" ("id")\nVALUES ($1)\nRETURNING "id"`.
13. `formatSql('UPDATE t SET a = $1 WHERE id = $2')` → `UPDATE t\nSET a = $1\nWHERE id = $2`.
14. `mainTable` → `users` for behavior 3's input; `sessions` for behavior 12's input; `users` for
    `UPDATE "public"."users" SET a = 1`; `null` for `BEGIN`; `t` for behavior 10's input.
15. Properties (`test.prop`, any string): tokens' texts joined equal the input; `formatSql(s)` with all
    whitespace removed equals `s` with all whitespace removed; `formatSql(formatSql(s)) === formatSql(s)`;
    `shortenSql` never changes the text of `string` tokens (their sequence is equal before and after).

### Mutations to kill

A keyword missing from the clause list (e.g. `OFFSET` not broken); breaking inside parentheses or inside a
string; `public` dropped from a non-public schema; unquoting an uppercase or keyword identifier; the
tokenizer treating `''` as the end of a string; `mainTable` skipping `INTO`/`UPDATE`.

## T2. UI: Database tab, request methods and entry kinds

- **Database list:** a query row shows `shortenSql(sql)` as tokens: keywords in the violet tone and
  uppercase-bold, the `mainTable` identifier bold, parameters cyan, strings and numbers in the success and
  warning tones. Tenant-scope rows are unchanged.
- **Database details:** `formatSql(shortenSql(sql))` with the same colours in a `<pre>`; a toggle button
  "Raw" / "Formatted" (`aria-pressed`) shows the original `sql` exactly; a "Copy SQL" button copies the
  original `sql` exactly (`navigator.clipboard.writeText`) and says "Copied" for 2 s. en and pl strings.
- **Requests:** the HTTP method is a badge coloured by `methodTone`: `GET` → `info`, `POST` → `success`,
  `PUT`/`PATCH` → `warning`, `DELETE` → `destructive`, anything else → `secondary`; the path follows.
  A request child's kind badge is coloured by `kindTone`: `query` → `cyan`, `command` → `violet`,
  `event` → `info`, `permission` → `success`, `tenant-scope` → `warning`, `log` → `secondary`,
  anything else → `outline`. A truncated request row has `method: ""`, `path: ""`, `commandKey: null`. Both functions live in `contracts/views/requests.ts`; `RequestRow` gets
  `method: string` and `path: string` next to the unchanged `title`.

### Behaviors

1. Database list for `SELECT "public"."users"."id" FROM "public"."users" WHERE "public"."users"."id" = $1`
   shows the text `SELECT users.id FROM users WHERE users.id = $1`; `SELECT` is inside an element with
   `data-sql="keyword"`, `users` after `FROM` inside `data-sql="table"`, `$1` inside `data-sql="parameter"`.
2. Selecting it shows the formatted text `SELECT users.id\nFROM users\nWHERE users.id = $1` in the details.
3. Pressing "Raw" shows the original SQL exactly; pressing it again ("Formatted") shows the formatted text.
4. "Copy SQL" calls `navigator.clipboard.writeText` with the original SQL exactly (also after "Raw") and
   the button then reads "Copied" (en) / "Skopiowano" (pl).
5. `methodTone`: `GET` → `info`, `get` → `info`, `POST` → `success`, `PATCH` → `warning`, `PUT` →
   `warning`, `DELETE` → `destructive`, `OPTIONS` → `secondary`.
6. `kindTone`: `query` → `cyan`, `command` → `violet`, `event` → `info`, `permission` → `success`,
   `tenant-scope` → `warning`, `log` → `secondary`, `jobs.run` → `outline`.
7. A request row for `GET /dashboard` shows a badge `GET` with `data-tone="info"` and the path `/dashboard`.
8. Existing database and requests tests keep their checks (badges, N+1, refused, the action key); the ones that
   matched the raw SQL or `GET /path` as one text node now match the shortened/formatted text and the method badge plus path.
9. The Raw/Formatted control is one toggle whose label switches; `aria-pressed="false"` before the first click.

### Mutations to kill

Copy writing the formatted text instead of the original; "Raw" showing the shortened text; a method or kind
mapped to the wrong tone; the main table not marked.

## Open question

"Left-aligned tabs" in the ticket title: the tab strip is already left-aligned (`flex` from the start). To be
confirmed with the owner on the PR screenshots; no change in this plan.

## Gates

`npm run verify`; `npm run test:mutation:task` on `contracts/sql-format.ts` and `contracts/views/requests.ts`;
screenshots (skill `gato-ui-screenshots`) of the Database and Requests tabs, en and pl, light and dark.
