import type { Collector } from "../collector";

export const START_MS = 1_700_000_000_000;
export const MINUTE_MS = 60_000;

export type EntryInput = Parameters<Collector["insert"]>[1];

export function createClock(startMs: number = START_MS) {
  const clock = {
    ms: startMs,
    now: () => new Date(clock.ms),
    advance: (deltaMs: number) => {
      clock.ms += deltaMs;
    },
  };
  return clock;
}

export function createHexRandom(): () => string {
  let counter = 0;
  return () => {
    counter += 1;
    return counter.toString(16).padStart(32, "0");
  };
}

export function entryInput(
  session: string | null,
  data: unknown = { n: 1 },
  overrides: Partial<EntryInput> = {},
): EntryInput {
  return {
    session,
    requestId: null,
    page: null,
    kind: "command",
    module: null,
    durationMs: null,
    data,
    ...overrides,
  } as EntryInput;
}

export function addEntry(
  collector: Collector,
  session: string | null,
  data: unknown = { n: 1 },
): number {
  const seq = collector.reserve();
  collector.insert(seq, entryInput(session, data));
  return seq;
}

export function seqsFor(
  collector: Collector,
  session: string,
  loopback = false,
): number[] {
  return collector
    .entriesFor(session, { since: 0, limit: 10_000, loopback })
    .entries.map((entry) => entry.seq);
}
