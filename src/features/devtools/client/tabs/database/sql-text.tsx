"use client";

import { useMemo } from "react";
import {
  mainTableRange,
  tokenizeSql,
  type SqlToken,
  type TokenRange,
} from "../../../contracts/sql-format";

type SqlRole = "keyword" | "table" | "parameter" | "string" | "number";

const ROLE_CLASS: Record<SqlRole, string> = {
  keyword: "font-semibold uppercase text-[var(--violet)]",
  table: "font-semibold",
  parameter: "text-[var(--cyan)]",
  string: "text-success",
  number: "text-warning",
};

const ROLE_BY_KIND: Partial<Record<SqlToken["kind"], SqlRole>> = {
  keyword: "keyword",
  parameter: "parameter",
  string: "string",
  number: "number",
};

function isInRange(range: TokenRange | null, index: number): boolean {
  return range !== null && index >= range.start && index < range.end;
}

function roleOf(
  token: SqlToken,
  index: number,
  table: TokenRange | null,
): SqlRole | undefined {
  return isInRange(table, index) ? "table" : ROLE_BY_KIND[token.kind];
}

export function SqlText({ sql }: { sql: string }) {
  const tokens = useMemo(() => tokenizeSql(sql), [sql]);
  const table = useMemo(() => mainTableRange(tokens), [tokens]);
  return tokens.map((token, index) => {
    const role = roleOf(token, index, table);
    return role === undefined ? (
      token.text
    ) : (
      <span key={index} data-sql={role} className={ROLE_CLASS[role]}>
        {token.text}
      </span>
    );
  });
}
