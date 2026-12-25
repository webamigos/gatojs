import { newId } from "@/shared/lib/ids";
import type { CallRow } from "./call-record";

const MINUTE_MS = 60_000;

export interface RefusalMerger {
  accept(row: CallRow): CallRow | null;
  due(): CallRow[];
  drain(): CallRow[];
}

interface RefusalMinute {
  endsAt: number;
  last: CallRow;
  mergedCount: number;
}

function keyOf(row: CallRow): string {
  return JSON.stringify([
    row.organizationId,
    row.credentialType,
    row.credentialId,
    row.userId,
    row.operation,
    row.outcome,
    row.reason,
  ]);
}

// WHY: performance.now() cannot be set back like the clock of the server, so a minute always
// ends.
export function createRefusalMerger(
  now: () => number = () => performance.now(),
): RefusalMerger {
  const minutes = new Map<string, RefusalMinute>();
  let endedSums: CallRow[] = [];

  function start(key: string, row: CallRow): void {
    minutes.set(key, { endsAt: now() + MINUTE_MS, last: row, mergedCount: 0 });
  }

  function end(key: string, { last, mergedCount }: RefusalMinute): void {
    minutes.delete(key);
    if (mergedCount > 0) {
      endedSums.push({
        ...last,
        id: newId(),
        durationMs: null,
        count: mergedCount,
      });
    }
  }

  function takeEndedSums(): CallRow[] {
    const taken = endedSums;
    endedSums = [];
    return taken;
  }

  return {
    accept(row) {
      const key = keyOf(row);
      const minute = minutes.get(key);
      if (minute === undefined) {
        start(key, row);
        return row;
      }
      if (now() < minute.endsAt) {
        minute.last = row;
        minute.mergedCount += 1;
        return null;
      }
      end(key, minute);
      start(key, row);
      return row;
    },
    due() {
      for (const [key, minute] of minutes) {
        if (now() >= minute.endsAt) {
          end(key, minute);
        }
      }
      return takeEndedSums();
    },
    drain() {
      for (const [key, minute] of minutes) {
        end(key, minute);
      }
      return takeEndedSums();
    },
  };
}
