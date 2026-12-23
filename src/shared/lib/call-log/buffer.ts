import type { CallRow } from "./call-record";

const ROWS_THAT_START_A_WRITE = 100;
const MAX_WAIT_MS = 1000;
const MAX_HELD_ROWS = 10_000;

interface CallLogBufferDeps {
  write(rows: readonly CallRow[]): Promise<readonly CallRow[]>;
  schedule(run: () => void, ms: number): void;
  onDropped(count: number): void;
}

export interface CallLogBuffer {
  add(row: CallRow): void;
  flush(): Promise<void>;
  settled(): Promise<void>;
  held(): number;
}

interface Batch {
  rows: readonly CallRow[];
  stored: Promise<void>;
  markStored(): void;
}

interface WaitingBatch extends Batch {
  rows: CallRow[];
}

function callsOf(rows: readonly CallRow[]): number {
  return rows.reduce((sum, { count }) => sum + count, 0);
}

export function createCallLogBuffer({
  write,
  schedule,
  onDropped,
}: CallLogBufferDeps): CallLogBuffer {
  let waiting: WaitingBatch | undefined;
  let writing: Batch | undefined;
  let unreportedCalls = 0;

  async function failedRowsOf(
    rows: readonly CallRow[],
  ): Promise<readonly CallRow[]> {
    try {
      return await write(rows);
    } catch {
      return rows;
    }
  }

  function reportDropped(): void {
    const dropped = unreportedCalls;
    unreportedCalls = 0;
    if (dropped === 0) {
      return;
    }
    try {
      onDropped(dropped);
    } catch {
      // WHY: onDropped is the only way to report a problem, and its failure must not stop the
      // writes that follow.
    }
  }

  async function store(batch: Batch): Promise<void> {
    batch.rows = await failedRowsOf(batch.rows);
    if (batch.rows.length > 0) {
      batch.rows = await failedRowsOf(batch.rows);
    }
    unreportedCalls += callsOf(batch.rows);
    batch.rows = [];
    reportDropped();
    batch.markStored();
  }

  async function writeUntilNothingWaits(): Promise<void> {
    while (waiting !== undefined) {
      writing = waiting;
      waiting = undefined;
      await store(writing);
    }
    writing = undefined;
  }

  function startWriting(): void {
    if (writing === undefined) {
      void writeUntilNothingWaits();
    }
  }

  function startBatch(): WaitingBatch {
    const { promise, resolve } = Promise.withResolvers<void>();
    const batch = { rows: [], stored: promise, markStored: resolve };
    schedule(() => {
      if (batch === waiting) {
        startWriting();
      }
    }, MAX_WAIT_MS);
    return batch;
  }

  function heldRows(): number {
    return (waiting?.rows.length ?? 0) + (writing?.rows.length ?? 0);
  }

  async function settled(): Promise<void> {
    await (waiting ?? writing)?.stored;
  }

  return {
    add(row) {
      if (heldRows() >= MAX_HELD_ROWS) {
        unreportedCalls += row.count;
        return;
      }
      waiting ??= startBatch();
      waiting.rows.push(row);
      if (waiting.rows.length >= ROWS_THAT_START_A_WRITE) {
        startWriting();
      }
    },
    async flush() {
      startWriting();
      await settled();
    },
    settled,
    held: () =>
      callsOf(waiting?.rows ?? []) +
      callsOf(writing?.rows ?? []) +
      unreportedCalls,
  };
}
