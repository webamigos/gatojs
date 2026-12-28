const LIMIT = 10;

export function shortList(items: readonly string[]): string {
  const named = items.slice(0, LIMIT).join(", ");
  return items.length > LIMIT
    ? `${named} and ${items.length - LIMIT} more`
    : named;
}
