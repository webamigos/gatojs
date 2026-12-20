export type SqlTokenKind =
  | "keyword"
  | "identifier"
  | "parameter"
  | "string"
  | "number"
  | "punctuation"
  | "space";

export interface SqlToken {
  kind: SqlTokenKind;
  text: string;
}

const KEYWORDS = new Set([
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
]);

const SINGLE_CLAUSES = new Set([
  "FROM",
  "WHERE",
  "HAVING",
  "LIMIT",
  "OFFSET",
  "RETURNING",
  "VALUES",
  "SET",
]);

const BY_CLAUSES = new Set(["GROUP", "ORDER"]);

const JOIN_PREFIXES = new Set([
  "LEFT",
  "RIGHT",
  "INNER",
  "FULL",
  "CROSS",
  "OUTER",
]);

const TABLE_KEYWORDS = new Set(["FROM", "INTO", "UPDATE"]);

const PUBLIC_SCHEMA = '"public"';

const UNQUOTABLE_NAME = /^"([a-z_][a-z0-9_]*)"$/;

const TOKEN_PATTERNS: [SqlTokenKind, RegExp][] = [
  ["space", /\s+/y],
  ["identifier", /"(?:[^"]|"")*"?/y],
  ["string", /'(?:[^']|'')*'?/y],
  ["parameter", /\$\d+/y],
  ["number", /\d+(?:\.\d+)?/y],
  ["identifier", /[A-Za-z_][A-Za-z0-9_]*/y],
];

function isKeyword(word: string): boolean {
  return KEYWORDS.has(word.toUpperCase());
}

function readToken(sql: string, start: number): SqlToken {
  for (const [kind, pattern] of TOKEN_PATTERNS) {
    pattern.lastIndex = start;
    const match = pattern.exec(sql);
    if (match !== null) {
      const text = match[0];
      const isWordKeyword = kind === "identifier" && isKeyword(text);
      return { kind: isWordKeyword ? "keyword" : kind, text };
    }
  }
  return { kind: "punctuation", text: sql.charAt(start) };
}

export function tokenizeSql(sql: string): SqlToken[] {
  const tokens: SqlToken[] = [];
  let position = 0;
  while (position < sql.length) {
    const token = readToken(sql, position);
    tokens.push(token);
    position += token.text.length;
  }
  return tokens;
}

function isQuotedIdentifier(token: SqlToken | undefined): boolean {
  return token?.kind === "identifier" && token.text.startsWith('"');
}

function isPublicSchemaPrefix(tokens: SqlToken[], index: number): boolean {
  return (
    tokens[index].kind === "identifier" &&
    tokens[index].text === PUBLIC_SCHEMA &&
    tokens[index + 1]?.text === "." &&
    tokens[index + 1].kind === "punctuation" &&
    isQuotedIdentifier(tokens[index + 2])
  );
}

function unquotedName(token: SqlToken): string {
  if (token.kind !== "identifier") {
    return token.text;
  }
  const match = UNQUOTABLE_NAME.exec(token.text);
  if (match === null || isKeyword(match[1])) {
    return token.text;
  }
  return match[1];
}

function shortenTokens(tokens: SqlToken[]): string {
  const parts: string[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    if (isPublicSchemaPrefix(tokens, index)) {
      index += 1;
      continue;
    }
    parts.push(unquotedName(tokens[index]));
  }
  return parts.join("");
}

export function shortenSql(sql: string): string {
  return shortenTokens(tokenizeSql(sql));
}

function keywordAt(tokens: SqlToken[], index: number): string | null {
  const token = tokens[index];
  return token?.kind === "keyword" ? token.text.toUpperCase() : null;
}

function keywordAfterSpace(tokens: SqlToken[], index: number): string | null {
  return tokens[index + 1]?.kind === "space"
    ? keywordAt(tokens, index + 2)
    : null;
}

function keywordBeforeSpace(tokens: SqlToken[], index: number): string | null {
  return tokens[index - 1]?.kind === "space"
    ? keywordAt(tokens, index - 2)
    : null;
}

function isJoinPrefix(keyword: string | null): boolean {
  return keyword !== null && JOIN_PREFIXES.has(keyword);
}

function joinChainEndsInJoin(tokens: SqlToken[], index: number): boolean {
  let next = keywordAfterSpace(tokens, index);
  let position = index + 2;
  while (isJoinPrefix(next)) {
    next = keywordAfterSpace(tokens, position);
    position += 2;
  }
  return next === "JOIN";
}

function startsClause(tokens: SqlToken[], index: number): boolean {
  const keyword = keywordAt(tokens, index);
  if (keyword === null) {
    return false;
  }
  if (SINGLE_CLAUSES.has(keyword)) {
    return true;
  }
  if (BY_CLAUSES.has(keyword)) {
    return keywordAfterSpace(tokens, index) === "BY";
  }
  if (isJoinPrefix(keywordBeforeSpace(tokens, index))) {
    return false;
  }
  if (keyword === "JOIN") {
    return true;
  }
  return isJoinPrefix(keyword) && joinChainEndsInJoin(tokens, index);
}

function nextDepth(token: SqlToken, depth: number): number {
  if (token.kind !== "punctuation") {
    return depth;
  }
  if (token.text === "(") {
    return depth + 1;
  }
  return token.text === ")" ? Math.max(0, depth - 1) : depth;
}

function topLevelIndexes(tokens: SqlToken[]): number[] {
  const indexes: number[] = [];
  let depth = 0;
  tokens.forEach((token, index) => {
    if (depth === 0) {
      indexes.push(index);
    }
    depth = nextDepth(token, depth);
  });
  return indexes;
}

export function formatSql(sql: string): string {
  const tokens = tokenizeSql(sql);
  const breaks = new Set(
    topLevelIndexes(tokens).filter((index) => startsClause(tokens, index)),
  );
  const parts: string[] = [];
  tokens.forEach((token, index) => {
    if (token.kind === "space" && breaks.has(index + 1)) {
      return;
    }
    if (breaks.has(index) && parts.length > 0) {
      parts.push("\n");
    }
    parts.push(token.text);
  });
  return parts.join("");
}

export interface TokenRange {
  start: number;
  end: number;
}

function tableRangeAfter(tokens: SqlToken[], index: number): TokenRange | null {
  const start = tokens[index + 1]?.kind === "space" ? index + 2 : index + 1;
  if (tokens[start]?.kind !== "identifier") {
    return null;
  }
  const hasSchema =
    tokens[start + 1]?.kind === "punctuation" &&
    tokens[start + 1].text === "." &&
    tokens[start + 2]?.kind === "identifier";
  return { start, end: hasSchema ? start + 3 : start + 1 };
}

export function mainTableRange(tokens: SqlToken[]): TokenRange | null {
  const index = topLevelIndexes(tokens).find((candidate) => {
    const keyword = keywordAt(tokens, candidate);
    return keyword !== null && TABLE_KEYWORDS.has(keyword);
  });
  return index === undefined ? null : tableRangeAfter(tokens, index);
}

export function mainTable(sql: string): string | null {
  const tokens = tokenizeSql(sql);
  const range = mainTableRange(tokens);
  return range === null
    ? null
    : shortenTokens(tokens.slice(range.start, range.end));
}
