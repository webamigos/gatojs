import type { ParsedImportedChange } from "../contracts/imported-change.schemas";

export interface DatedChange extends ParsedImportedChange {
  storedAt: Date;
}

// WHY: changes of one day often share a date without a time, so each later one gets a
// millisecond more and the history keeps its order.
export function datedChanges(
  changes: readonly ParsedImportedChange[],
): DatedChange[] {
  const dated: DatedChange[] = [];
  for (const change of changes) {
    const previous =
      dated.at(-1)?.storedAt.getTime() ?? Number.NEGATIVE_INFINITY;
    const at = change.at.getTime();
    const storedAt = at <= previous ? new Date(previous + 1) : change.at;
    dated.push({ ...change, storedAt });
  }
  return dated;
}
