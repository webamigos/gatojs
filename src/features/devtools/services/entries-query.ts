const DEFAULT_LIMIT = 200;
const MAX_LIMIT = 1000;
const INTEGER = /^-?\d+$/;

export interface EntriesParams {
  since: number;
  limit: number;
}

export function parseEntriesParams(
  params: URLSearchParams,
): EntriesParams | null {
  const since = params.get("since") ?? "0";
  const limit = params.get("limit") ?? String(DEFAULT_LIMIT);
  if (!INTEGER.test(since) || !INTEGER.test(limit) || Number(limit) < 1) {
    return null;
  }
  return {
    since: Math.max(0, Number(since)),
    limit: Math.min(Number(limit), MAX_LIMIT),
  };
}
