// @vitest-environment node
import { test as fcTest, fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  createClock,
  createHexRandom,
  entryInput,
  seqsFor,
} from "./collector-helpers";

async function makeCollector() {
  const { createCollector } = await import("../collector");
  const clock = createClock();
  const collector = createCollector({
    now: clock.now,
    random: createHexRandom(),
  });
  return { collector, session: collector.openSession() };
}

function read(
  collector: Awaited<ReturnType<typeof makeCollector>>["collector"],
  session: string,
  since: number,
) {
  return collector.entriesFor(session, { since, limit: 100, loopback: false });
}

describe("collector watermark of reserved but not inserted entries", () => {
  it("returns nothing while seq 1 is reserved and seq 2 is already inserted", async () => {
    const { collector, session } = await makeCollector();
    collector.reserve();
    const second = collector.reserve();

    collector.insert(second, entryInput(session, { n: 2 }));

    const result = read(collector, session, 0);
    expect(result.entries).toEqual([]);
    expect(result.lastSeq).toBe(0);
  });

  it("returns seqs 1 and 2 once seq 1 is inserted, and each only once across polls", async () => {
    const { collector, session } = await makeCollector();
    const first = collector.reserve();
    const second = collector.reserve();
    collector.insert(second, entryInput(session, { n: 2 }));
    expect(seqsFor(collector, session)).toEqual([]);

    collector.insert(first, entryInput(session, { n: 1 }));

    const result = read(collector, session, 0);
    expect(result.entries.map((entry) => entry.seq)).toEqual([1, 2]);
    expect(result.lastSeq).toBe(2);
    expect(read(collector, session, result.lastSeq).entries).toEqual([]);
  });

  it("returns an entry below the watermark and holds back the one above it", async () => {
    const { collector, session } = await makeCollector();
    const first = collector.reserve();
    collector.reserve();
    const third = collector.reserve();
    collector.insert(first, entryInput(session, { n: 1 }));
    collector.insert(third, entryInput(session, { n: 3 }));

    const result = read(collector, session, 0);

    expect(result.entries.map((entry) => entry.seq)).toEqual([1]);
    expect(result.lastSeq).toBe(1);
  });

  it("returns everything when nothing is pending", async () => {
    const { collector, session } = await makeCollector();
    const seqs = [
      collector.reserve(),
      collector.reserve(),
      collector.reserve(),
    ];
    collector.insert(seqs[2], entryInput(session, { n: 3 }));
    collector.insert(seqs[0], entryInput(session, { n: 1 }));
    collector.insert(seqs[1], entryInput(session, { n: 2 }));

    expect(seqsFor(collector, session)).toEqual([1, 2, 3]);
  });

  it("returns seq 2 after seq 1 is released without being inserted", async () => {
    const { collector, session } = await makeCollector();
    const first = collector.reserve();
    const second = collector.reserve();
    collector.insert(second, entryInput(session, { n: 2 }));
    expect(seqsFor(collector, session)).toEqual([]);

    collector.release(first);

    expect(seqsFor(collector, session)).toEqual([2]);
  });

  it("moves the watermark to the next pending seq after a release", async () => {
    const { collector, session } = await makeCollector();
    const first = collector.reserve();
    const second = collector.reserve();
    const third = collector.reserve();
    const fourth = collector.reserve();
    collector.insert(second, entryInput(session, { n: 2 }));
    collector.insert(fourth, entryInput(session, { n: 4 }));

    collector.release(first);

    expect(seqsFor(collector, session)).toEqual([2]);
    collector.insert(third, entryInput(session, { n: 3 }));
    expect(seqsFor(collector, session)).toEqual([2, 3, 4]);
  });

  it("keeps the watermark at a pending seq when a different seq is released", async () => {
    const { collector, session } = await makeCollector();
    const first = collector.reserve();
    const second = collector.reserve();
    const third = collector.reserve();
    collector.insert(third, entryInput(session, { n: 3 }));

    collector.release(second);

    expect(seqsFor(collector, session)).toEqual([]);
    collector.insert(first, entryInput(session, { n: 1 }));
    expect(seqsFor(collector, session)).toEqual([1, 3]);
  });

  it("holds back every session's reads while any seq is pending", async () => {
    const { collector, session } = await makeCollector();
    const other = collector.openSession();
    collector.reserve();
    const second = collector.reserve();
    collector.insert(second, entryInput(other, { n: 2 }));

    expect(seqsFor(collector, other)).toEqual([]);
    expect(seqsFor(collector, session)).toEqual([]);
  });

  it("releasing a seq that was already inserted keeps its entry", async () => {
    const { collector, session } = await makeCollector();
    const first = collector.reserve();
    collector.insert(first, entryInput(session, { n: 1 }));

    collector.release(first);

    expect(seqsFor(collector, session)).toEqual([1]);
  });

  it("holds back everything while seq 1 is pending even when only seq 2 of 1, 2, 3 is inserted, then returns all three", async () => {
    const { collector, session } = await makeCollector();
    const first = collector.reserve();
    const second = collector.reserve();
    const third = collector.reserve();
    collector.insert(second, entryInput(session, { n: 2 }));

    expect(read(collector, session, 0).entries).toEqual([]);

    collector.insert(first, entryInput(session, { n: 1 }));
    collector.insert(third, entryInput(session, { n: 3 }));
    expect(seqsFor(collector, session)).toEqual([1, 2, 3]);
  });
});

const OPERATIONS = 6;

describe("collector polling over random interleavings", () => {
  fcTest.prop(
    [
      fc.array(fc.constantFrom("insert", "release"), {
        minLength: OPERATIONS,
        maxLength: OPERATIONS,
      }),
      fc.shuffledSubarray([0, 1, 2, 3, 4, 5], {
        minLength: OPERATIONS,
        maxLength: OPERATIONS,
      }),
      fc.array(fc.boolean(), { minLength: OPERATIONS, maxLength: OPERATIONS }),
    ],
    { numRuns: 100 },
  )(
    "polling with the last lastSeq yields every inserted seq once, ascending, and no released seq",
    async (fates, order, pollAfter) => {
      const { collector, session } = await makeCollector();
      const seqs = fates.map(() => collector.reserve());
      const seen: number[] = [];
      let since = 0;
      const poll = () => {
        const result = read(collector, session, since);
        seen.push(...result.entries.map((entry) => entry.seq));
        since = result.lastSeq;
      };

      order.forEach((index, step) => {
        if (fates[index] === "insert") {
          collector.insert(seqs[index], entryInput(session, { n: index }));
        } else {
          collector.release(seqs[index]);
        }
        if (pollAfter[step]) {
          poll();
        }
      });
      poll();
      poll();

      const inserted = seqs.filter((_seq, index) => fates[index] === "insert");
      expect(seen).toEqual(inserted);
    },
  );
});
