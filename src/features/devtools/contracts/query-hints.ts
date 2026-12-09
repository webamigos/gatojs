export const N_PLUS_ONE_THRESHOLD = 5;
export const SLOW_QUERY_MS = 100;

export interface QueryEntry {
  requestId: string | null;
  sql: string;
  durationMs: number;
}

export type QueryHint =
  | {
      kind: "possible-n-plus-one";
      requestId: string;
      shape: string;
      count: number;
    }
  | {
      kind: "slow-query";
      requestId: string | null;
      shape: string;
      durationMs: number;
    };

const SQL_TOKEN =
  /("(?:[^"]|"")*")|('(?:[^']|'')*'|\$\d+|\b\d+(?:\.\d+)?\b)|(\s+)|([^"'\s$\d]+)|[\s\S]/g;

export function normalizeSqlShape(sql: string): string {
  return sql
    .replace(
      SQL_TOKEN,
      (
        token: string,
        _identifier: string | undefined,
        literal: string | undefined,
        space: string | undefined,
        text: string | undefined,
      ) => {
        if (literal !== undefined) {
          return "?";
        }
        if (space !== undefined) {
          return " ";
        }
        if (text !== undefined) {
          return token.toUpperCase();
        }
        return token;
      },
    )
    .trim();
}

function repeatedShapeHints(entries: QueryEntry[]): QueryHint[] {
  const counts = new Map<
    string,
    { requestId: string; shape: string; count: number }
  >();
  for (const entry of entries) {
    if (entry.requestId === null) {
      continue;
    }
    const shape = normalizeSqlShape(entry.sql);
    const key = `${entry.requestId}\u0000${shape}`;
    const current = counts.get(key);
    if (current) {
      current.count += 1;
    } else {
      counts.set(key, { requestId: entry.requestId, shape, count: 1 });
    }
  }
  return [...counts.values()]
    .filter(({ count }) => count >= N_PLUS_ONE_THRESHOLD)
    .map((repeated) => ({ kind: "possible-n-plus-one", ...repeated }));
}

function slowQueryHints(entries: QueryEntry[]): QueryHint[] {
  return entries
    .filter((entry) => entry.durationMs > SLOW_QUERY_MS)
    .map((entry) => ({
      kind: "slow-query",
      requestId: entry.requestId,
      shape: normalizeSqlShape(entry.sql),
      durationMs: entry.durationMs,
    }));
}

export function queryHints(entries: QueryEntry[]): QueryHint[] {
  return [...repeatedShapeHints(entries), ...slowQueryHints(entries)];
}
