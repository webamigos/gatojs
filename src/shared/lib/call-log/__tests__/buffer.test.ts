import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCallLogBuffer } from "../buffer";
import type { CallRow } from "../call-record";
import { pendingWork, rowOf, rowsOf } from "./call-log.fixture";

interface OpenWrite {
  rows: CallRow[];
  resolve: (failed: readonly CallRow[]) => void;
  reject: (error: Error) => void;
}

function callsOf(rows: readonly CallRow[]): number {
  return rows.reduce((sum, { count }) => sum + count, 0);
}

function openBuffer({
  whenDropped = () => undefined,
}: { whenDropped?: () => void } = {}) {
  const started: CallRow[][] = [];
  const open: OpenWrite[] = [];
  const dropped: number[] = [];
  const timers: { at: number; run: () => void }[] = [];
  let now = 0;
  let mostOpen = 0;
  let stored = 0;

  const buffer = createCallLogBuffer({
    write: (rows) =>
      new Promise((resolve, reject) => {
        started.push([...rows]);
        open.push({ rows: [...rows], resolve, reject });
        mostOpen = Math.max(mostOpen, open.length);
      }),
    schedule: (run, ms) => {
      timers.push({ at: now + ms, run });
    },
    onDropped: (count) => {
      dropped.push(count);
      whenDropped();
    },
  });

  async function advance(ms: number) {
    now += ms;
    const due = timers.filter(({ at }) => at <= now);
    timers.splice(0, timers.length, ...timers.filter(({ at }) => at > now));
    due.forEach(({ run }) => run());
    await pendingWork();
  }

  function takeOpen(): OpenWrite {
    const write = open.shift();
    if (write === undefined) {
      throw new Error("no write is open");
    }
    return write;
  }

  async function finish(failed: readonly CallRow[] = []) {
    const write = takeOpen();
    stored += callsOf(write.rows) - callsOf(failed);
    write.resolve(failed);
    await pendingWork();
  }

  async function fail() {
    takeOpen().reject(new Error("database is down"));
    await pendingWork();
  }

  async function finishAll() {
    while (open.length > 0 || timers.length > 0) {
      if (open.length > 0) {
        await finish();
      } else {
        await advance(1000);
      }
    }
  }

  async function add(rows: readonly CallRow[]) {
    rows.forEach((row) => buffer.add(row));
    await pendingWork();
  }

  return {
    buffer,
    started,
    dropped,
    add,
    advance,
    finish,
    fail,
    finishAll,
    openCount: () => open.length,
    mostOpen: () => mostOpen,
    stored: () => stored,
  };
}

async function isDone(promise: Promise<unknown>): Promise<boolean> {
  let done = false;
  void promise.then(() => {
    done = true;
  });
  await pendingWork();
  return done;
}

describe("when the buffer writes", () => {
  it("waits with 99 rows and writes all 100 in one go with the 100th", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 99));
    expect(log.started).toHaveLength(0);

    await log.add([rowOf(100)]);
    expect(log.started).toHaveLength(1);
    expect(log.started[0]).toHaveLength(100);
    expect(log.started[0]?.[0]).toEqual(rowOf(1));
    expect(log.started[0]?.[99]).toEqual(rowOf(100));
  });

  it("writes one row after 1,000 ms and not before", async () => {
    const log = openBuffer();

    await log.add([rowOf(1)]);
    await log.advance(999);
    expect(log.started).toEqual([]);

    await log.advance(1);
    expect(log.started).toEqual([[rowOf(1)]]);
  });

  it("does not write again when time passes with nothing waiting", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 100));
    await log.finish();
    await log.advance(5000);

    expect(log.started).toHaveLength(1);
  });

  it("starts a new second for a row that comes after a full batch", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 100));
    await log.finish();
    await log.advance(1000);
    await log.add([rowOf(101)]);
    await log.advance(1000);

    expect(log.started).toHaveLength(2);
    expect(log.started[1]).toEqual([rowOf(101)]);
  });

  it("starts a new second after an earlier timed write", async () => {
    const log = openBuffer();

    await log.add([rowOf(1)]);
    await log.advance(1000);
    await log.finish();
    await log.add([rowOf(2)]);
    await log.advance(1000);

    expect(log.started).toEqual([[rowOf(1)], [rowOf(2)]]);
  });
});

describe("one write at a time", () => {
  it("keeps one write open with 250 rows and writes the other 150 when it ends", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 250));
    expect(log.openCount()).toBe(1);
    expect(log.started).toHaveLength(1);

    await log.finishAll();
    expect(log.mostOpen()).toBe(1);
    expect(log.started.flat()).toEqual(rowsOf(1, 250));
  });

  it("writes all 150 waiting rows in one go as soon as the open write ends, without a timer", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 250));
    await log.finish();
    expect(log.started).toHaveLength(2);
    expect(log.started[1]).toEqual(rowsOf(101, 250));

    await log.finishAll();
    expect(log.started).toHaveLength(2);
  });

  it("writes 10,000 held rows in two writes, of 100 and of 9,900", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 10_000));
    await log.finishAll();

    expect(log.started.map((rows) => rows.length)).toEqual([100, 9900]);
  });

  it("writes a row whose 1,000 ms passed during the open write when that write ends", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 101));
    await log.advance(1000);
    await log.finish();

    expect(log.started[1]).toEqual([rowOf(101)]);
  });

  it("waits for 100 rows or 1,000 ms again after the waiting rows are written", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 250));
    await log.finish();
    await log.finish();
    await log.add(rowsOf(251, 349));
    expect(log.started).toHaveLength(2);

    await log.add([rowOf(350)]);
    expect(log.started).toHaveLength(3);
    expect(log.started[2]).toEqual(rowsOf(251, 350));
  });

  it("gives a row its own 1,000 ms, not the rest of the time of rows that are already written", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 250));
    await log.finish();
    await log.finish();
    await log.advance(600);
    await log.add([rowOf(251)]);
    await log.advance(999);
    expect(log.started).toHaveLength(2);

    await log.advance(1);
    expect(log.started[2]).toEqual([rowOf(251)]);
  });

  it("does not open a second write when the time runs out during a write, and keeps the row", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 100));
    await log.add([rowOf(101)]);
    await log.advance(1000);
    expect(log.openCount()).toBe(1);
    expect(log.started).toHaveLength(1);

    await log.finish();
    await log.advance(1000);
    expect(log.started[1]).toEqual([rowOf(101)]);
  });

  it("does not open a second write for two flush calls", async () => {
    const log = openBuffer();

    await log.add([rowOf(1)]);
    const flushes = Promise.all([log.buffer.flush(), log.buffer.flush()]);
    await pendingWork();
    expect(log.started).toEqual([[rowOf(1)]]);

    await log.finish();
    expect(await isDone(flushes)).toBe(true);
    expect(log.started).toHaveLength(1);
  });

  it("ends flush after the rows that waited behind the open write", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 100));
    await log.add([rowOf(101)]);
    const flush = log.buffer.flush();
    await log.finish();
    expect(log.started[1]).toEqual([rowOf(101)]);
    expect(await isDone(flush)).toBe(false);

    await log.finish();
    expect(await isDone(flush)).toBe(true);
  });

  it("does not make flush wait for a row that comes after it", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 101));
    const flush = log.buffer.flush();
    await log.finish();
    await log.add([rowOf(102)]);
    expect(await isDone(flush)).toBe(false);

    await log.finish();
    expect(await isDone(flush)).toBe(true);
  });

  it("makes flush wait for the open write when nothing waits behind it", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 100));
    const flush = log.buffer.flush();
    expect(await isDone(flush)).toBe(false);

    await log.finish();
    expect(await isDone(flush)).toBe(true);
  });

  it("ends flush only after the retry of the rows that waited", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 101));
    const flush = log.buffer.flush();
    await log.finish();
    await log.fail();
    expect(await isDone(flush)).toBe(false);

    await log.finish();
    expect(await isDone(flush)).toBe(true);
  });

  it("does not write for a flush with nothing waiting", async () => {
    const log = openBuffer();

    await log.buffer.flush();

    expect(log.started).toEqual([]);
  });
});

describe("a write that fails", () => {
  it("repeats only the 3 rows that failed out of 5", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 5));
    await log.advance(1000);
    await log.finish(rowsOf(3, 5));
    expect(log.started).toEqual([rowsOf(1, 5), rowsOf(3, 5)]);

    await log.finish();
    expect(log.dropped).toEqual([]);
    await log.advance(5000);
    expect(log.started).toHaveLength(2);
  });

  it("drops the 3 rows after the second failure and takes the next row", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 5));
    await log.advance(1000);
    await log.finish(rowsOf(3, 5));
    await log.finish(rowsOf(3, 5));
    expect(log.dropped).toEqual([3]);
    expect(log.started).toHaveLength(2);

    await log.add([rowOf(6)]);
    await log.advance(1000);
    expect(log.started[2]).toEqual([rowOf(6)]);
    await log.finish();
    expect(log.dropped).toEqual([3]);
  });

  it("counts only the row that also failed the second time", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 5));
    await log.advance(1000);
    await log.finish(rowsOf(3, 5));
    await log.finish([rowOf(4)]);

    expect(log.dropped).toEqual([1]);
  });

  it("treats a rejected write as all rows failed", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 2));
    await log.advance(1000);
    await log.fail();
    expect(log.started).toEqual([rowsOf(1, 2), rowsOf(1, 2)]);

    await log.fail();
    expect(log.dropped).toEqual([2]);

    await log.add([rowOf(3)]);
    await log.advance(1000);
    expect(log.started[2]).toEqual([rowOf(3)]);
  });

  it("survives a write that throws before it returns a promise", async () => {
    const onDropped = vi.fn();
    const write = vi.fn((): Promise<readonly CallRow[]> => {
      throw new Error("no client");
    });
    const buffer = createCallLogBuffer({
      write,
      schedule: () => undefined,
      onDropped,
    });

    expect(() =>
      rowsOf(1, 100).forEach((row) => buffer.add(row)),
    ).not.toThrow();
    await pendingWork();
    expect(write).toHaveBeenCalledTimes(2);
    expect(onDropped.mock.calls).toEqual([[100]]);

    write.mockResolvedValue([]);
    buffer.add(rowOf(101));
    await buffer.flush();
    expect(write).toHaveBeenLastCalledWith([rowOf(101)]);
    expect(onDropped).toHaveBeenCalledTimes(1);
  });
});

describe("a full buffer", () => {
  it("keeps 10,000 rows while the write hangs", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 10_000));
    await log.finishAll();

    expect(log.dropped).toEqual([]);
    expect(log.started.flat()).toHaveLength(10_000);
  });

  it("drops one of 10,001 rows and takes rows again after the flush", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 10_001));
    await log.finishAll();
    expect(log.dropped).toEqual([1]);
    expect(log.started.flat()).toHaveLength(10_000);

    await log.add([rowOf(10_002)]);
    await log.finishAll();
    expect(log.started.at(-1)).toEqual([rowOf(10_002)]);
    expect(log.dropped).toEqual([1]);
  });

  it("reports 3 dropped rows once, not three times", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 10_003));
    await log.finishAll();

    expect(log.dropped).toEqual([3]);
  });

  it("adds up the rows over the limit and the rows that failed in the same flush", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 10_002));
    await log.finish(rowsOf(1, 3));
    await log.finish(rowsOf(1, 3));
    await log.finishAll();

    expect(log.dropped).toEqual([5]);
  });
});

describe("rows that stand for more than one call", () => {
  it("are reported as 1,000 calls when a merged row of 999 and a normal row are lost", async () => {
    const log = openBuffer();

    await log.add([rowOf(1, { count: 999 }), rowOf(2)]);
    await log.advance(1000);
    await log.fail();
    await log.fail();

    expect(log.dropped).toEqual([1000]);
  });

  it("are reported as 1,000 calls when a full buffer refuses them", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 10_000));
    await log.add([rowOf(10_001, { count: 999 }), rowOf(10_002)]);
    await log.finish();
    expect(log.dropped).toEqual([1000]);

    await log.finishAll();
    expect(log.dropped).toEqual([1000]);
  });

  it("take one place each: 10,000 rows of 2 calls fit and the next one does not", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 10_000, { count: 2 }));
    await log.add([rowOf(10_001, { count: 2 })]);
    await log.finishAll();

    expect(log.started.flat()).toHaveLength(10_000);
    expect(log.dropped).toEqual([2]);
  });
});

describe("held", () => {
  it("is 0 before the first call", () => {
    expect(openBuffer().buffer.held()).toBe(0);
  });

  it("counts the calls of waiting rows and of rows being written, and is 0 when they are written", async () => {
    const log = openBuffer();

    await log.add([rowOf(1, { count: 999 }), rowOf(2)]);
    expect(log.buffer.held()).toBe(1000);

    await log.advance(1000);
    expect(log.openCount()).toBe(1);
    expect(log.buffer.held()).toBe(1000);

    await log.add([rowOf(3, { count: 7 })]);
    expect(log.buffer.held()).toBe(1007);

    await log.finishAll();
    expect(log.buffer.held()).toBe(0);
  });

  it("counts only the 3 rows that are tried again out of 5", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 5));
    await log.advance(1000);
    await log.finish(rowsOf(3, 5));

    expect(log.buffer.held()).toBe(3);
  });

  it("counts refused calls until they are reported", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 10_000));
    await log.add([rowOf(10_001, { count: 999 }), rowOf(10_002)]);
    expect(log.buffer.held()).toBe(11_000);

    await log.finish();
    expect(log.dropped).toEqual([1000]);
    expect(log.buffer.held()).toBe(9900);
  });

  it("is 0 after lost rows are reported", async () => {
    const log = openBuffer();

    await log.add([rowOf(1, { count: 999 })]);
    await log.advance(1000);
    await log.fail();
    await log.fail();

    expect(log.dropped).toEqual([999]);
    expect(log.buffer.held()).toBe(0);
  });

  it("is already 0 while the lost rows are being reported", async () => {
    const heldInReport: number[] = [];
    const log = openBuffer({
      whenDropped: () => {
        heldInReport.push(log.buffer.held());
      },
    });

    await log.add([rowOf(1, { count: 999 })]);
    await log.advance(1000);
    await log.fail();
    await log.fail();

    expect(heldInReport).toEqual([0]);
  });
});

describe("onDropped that throws", () => {
  const unhandled: unknown[] = [];
  const recordUnhandled = (reason: unknown) => {
    unhandled.push(reason);
  };

  beforeEach(() => {
    unhandled.length = 0;
    process.on("unhandledRejection", recordUnhandled);
  });

  afterEach(() => {
    process.off("unhandledRejection", recordUnhandled);
  });

  function brokenBuffer() {
    return openBuffer({
      whenDropped: () => {
        throw new Error("the log is broken");
      },
    });
  }

  it("does not stop the next row, and flush still ends", async () => {
    const log = brokenBuffer();
    await log.add([rowOf(1)]);
    await log.advance(1000);
    await log.fail();
    await log.fail();
    expect(log.dropped).toEqual([1]);

    await log.add([rowOf(2)]);
    const flush = log.buffer.flush();
    await pendingWork();
    expect(log.started[2]).toEqual([rowOf(2)]);
    await log.finish();

    expect(await isDone(flush)).toBe(true);
    expect(unhandled).toEqual([]);
  });

  it("does not stop the rows that wait behind the lost ones, nor settled", async () => {
    const log = brokenBuffer();
    await log.add(rowsOf(1, 250));
    const settled = log.buffer.settled();
    await log.fail();
    await log.fail();
    expect(log.dropped).toEqual([100]);
    expect(log.started[2]).toEqual(rowsOf(101, 250));
    await log.finish();

    expect(await isDone(settled)).toBe(true);
    expect(unhandled).toEqual([]);
  });
});

describe("settled", () => {
  it("ends at once with nothing waiting", async () => {
    const log = openBuffer();

    expect(await isDone(log.buffer.settled())).toBe(true);
    expect(log.started).toEqual([]);
  });

  it("waits for the scheduled write of a row and starts none itself", async () => {
    const log = openBuffer();

    await log.add([rowOf(1)]);
    const settled = log.buffer.settled();
    expect(await isDone(settled)).toBe(false);
    expect(log.started).toEqual([]);

    await log.advance(1000);
    expect(log.started).toEqual([[rowOf(1)]]);
    expect(await isDone(settled)).toBe(false);

    await log.finish();
    expect(await isDone(settled)).toBe(true);
  });

  it("waits for the rows behind the open write", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 250));
    const settled = log.buffer.settled();
    await log.finish();
    expect(await isDone(settled)).toBe(false);

    await log.finishAll();
    expect(await isDone(settled)).toBe(true);
  });

  it("ends with the write of a row that waited behind a hanging write, not with that write or a later one", async () => {
    const log = openBuffer();

    await log.add(rowsOf(1, 101));
    const settled = log.buffer.settled();
    await log.advance(1000);
    await log.finish();
    expect(log.started[1]).toEqual([rowOf(101)]);
    await log.add([rowOf(102)]);
    expect(await isDone(settled)).toBe(false);

    await log.finish();
    expect(await isDone(settled)).toBe(true);
  });

  it("ends when the write and its retry fail", async () => {
    const log = openBuffer();

    await log.add([rowOf(1)]);
    const settled = log.buffer.settled();
    await log.advance(1000);
    await log.fail();
    expect(await isDone(settled)).toBe(false);

    await log.fail();
    expect(await isDone(settled)).toBe(true);
  });

  it("does not wait for a row that came later", async () => {
    const log = openBuffer();

    await log.add([rowOf(1)]);
    const settled = log.buffer.settled();
    await log.advance(1000);
    await log.add([rowOf(2)]);
    await log.finish();

    expect(await isDone(settled)).toBe(true);
  });

  it("ends at once again after everything is written", async () => {
    const log = openBuffer();

    await log.add([rowOf(1)]);
    await log.advance(1000);
    await log.finish();

    expect(await isDone(log.buffer.settled())).toBe(true);
  });
});

const steps = fc.array(
  fc.oneof(
    fc.record({
      kind: fc.constant("add" as const),
      rows: fc.integer({ min: 1, max: 130 }),
    }),
    fc.record({
      kind: fc.constant("wait" as const),
      ms: fc.integer({ min: 1, max: 1500 }),
    }),
    fc.record({ kind: fc.constant("finish" as const) }),
  ),
  { maxLength: 20 },
);

describe("any order of calls, time and writes", () => {
  test.prop([steps])(
    "writes every row once, in order, one write at a time",
    async (sequence) => {
      const log = openBuffer();
      const added: CallRow[] = [];
      for (const step of sequence) {
        if (step.kind === "add") {
          const rows = rowsOf(added.length + 1, added.length + step.rows);
          added.push(...rows);
          await log.add(rows);
        } else if (step.kind === "wait") {
          await log.advance(step.ms);
        } else if (log.openCount() > 0) {
          await log.finish();
        }
      }
      await log.finishAll();

      expect(log.started.flat().map(({ id }) => id)).toEqual(
        added.map(({ id }) => id),
      );
      expect(log.mostOpen()).toBeLessThanOrEqual(1);
      expect(log.started.every((rows) => rows.length > 0)).toBe(true);
      expect(log.dropped).toEqual([]);
    },
  );
});

const failingSteps = fc.array(
  fc.oneof(
    fc.record({
      kind: fc.constant("add" as const),
      rows: fc.integer({ min: 1, max: 130 }),
      count: fc.integer({ min: 1, max: 1000 }),
    }),
    fc.record({ kind: fc.constant("wait" as const) }),
    fc.record({ kind: fc.constant("finish" as const) }),
    fc.record({ kind: fc.constant("fail" as const) }),
  ),
  { maxLength: 20 },
);

describe("any order of calls and failing writes", () => {
  test.prop([failingSteps])(
    "every call is held, stored or reported as dropped, exactly once",
    async (sequence) => {
      const log = openBuffer();
      let added = 0;
      let rowNumber = 0;
      for (const step of sequence) {
        if (step.kind === "add") {
          const first = rowNumber + 1;
          rowNumber += step.rows;
          added += step.rows * step.count;
          await log.add(rowsOf(first, rowNumber, { count: step.count }));
        } else if (step.kind === "wait") {
          await log.advance(1000);
        } else if (log.openCount() > 0) {
          await (step.kind === "finish" ? log.finish() : log.fail());
        }
        const lost = log.dropped.reduce((sum, count) => sum + count, 0);
        expect(log.stored() + lost + log.buffer.held()).toBe(added);
      }
      await log.finishAll();
      expect(log.buffer.held()).toBe(0);
    },
  );
});
