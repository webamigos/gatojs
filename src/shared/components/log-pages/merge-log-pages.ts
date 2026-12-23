export interface LogPage<Row extends { id: string }> {
  items: Row[];
  nextCursor: string | null;
}

// WHY: a refresh reads only the newest page; without a shared row there could be a gap between
// it and the rows loaded before, so the older ones are dropped and can be loaded again.
export function mergeLogPages<Row extends { id: string }>(
  newest: LogPage<Row>,
  loaded: LogPage<Row> | null,
): LogPage<Row> {
  if (loaded === null || newest.nextCursor === null) {
    return newest;
  }
  const newestIds = new Set(newest.items.map(({ id }) => id));
  const older = loaded.items.filter(({ id }) => !newestIds.has(id));
  if (older.length === loaded.items.length) {
    return newest;
  }
  return {
    items: [...newest.items, ...older],
    nextCursor: loaded.nextCursor,
  };
}
