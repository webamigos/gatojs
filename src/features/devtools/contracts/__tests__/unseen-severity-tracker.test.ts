import { describe, expect, it } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { trackUnseenSeverity } from "../entry-store";

const entry = (
  seq: number,
  overrides: Partial<DevtoolsEntry>,
): DevtoolsEntry => ({
  seq,
  at: `2026-12-11T10:00:0${seq}.000Z`,
  session: "s1",
  requestId: null,
  page: null,
  kind: "command",
  module: null,
  durationMs: null,
  data: {},
  ...overrides,
});

const command = (seq: number, success: boolean) =>
  entry(seq, { data: { key: "users.ban", success } });

const query = (seq: number, durationMs = 1) =>
  entry(seq, {
    kind: "query",
    requestId: "r1",
    durationMs,
    data: { sql: `select ${seq} from users`, durationMs, target: null },
  });

describe("one severity tracker over a changing list", () => {
  it("forgets a failure that left the list", () => {
    const severityOf = trackUnseenSeverity(null);
    const failed = command(1, false);
    const ok = command(2, true);

    expect(severityOf([failed])).toBe("error");
    expect(severityOf([failed, ok])).toBe("error");
    expect(severityOf([ok])).toBeNull();
  });

  it("keeps the error while one of two failures stays", () => {
    const severityOf = trackUnseenSeverity(null);
    const first = command(1, false);
    const second = command(2, false);

    expect(severityOf([first, second])).toBe("error");
    expect(severityOf([second])).toBe("error");
    expect(severityOf([])).toBeNull();
  });

  it("forgets a slow query that left the list", () => {
    const severityOf = trackUnseenSeverity(null);
    const slow = query(1, 101);
    const ok = command(2, true);

    expect(severityOf([slow, ok])).toBe("hint");
    expect(severityOf([ok])).toBeNull();
  });

  it("drops the hint when five repeats become four and shows it at five again", () => {
    const severityOf = trackUnseenSeverity(null);
    const [one, two, three, four, five, six] = [1, 2, 3, 4, 5, 6].map((seq) =>
      query(seq),
    );

    expect(severityOf([one, two, three, four])).toBeNull();
    expect(severityOf([one, two, three, four, five])).toBe("hint");
    expect(severityOf([two, three, four, five])).toBeNull();
    expect(severityOf([two, three, four, five, six])).toBe("hint");
  });

  it("keeps the hint when six repeats become five", () => {
    const severityOf = trackUnseenSeverity(null);
    const [one, two, three, four, five, six] = [1, 2, 3, 4, 5, 6].map((seq) =>
      query(seq),
    );

    expect(severityOf([one, two, three, four, five, six])).toBe("hint");
    expect(severityOf([two, three, four, five, six])).toBe("hint");
    expect(severityOf([three, four, five, six])).toBeNull();
  });

  it("does not add repeats from before a cleared list", () => {
    const severityOf = trackUnseenSeverity(null);
    const [one, two, three, four, five] = [1, 2, 3, 4, 5].map((seq) =>
      query(seq),
    );

    expect(severityOf([one, two, three, four])).toBeNull();
    expect(severityOf([])).toBeNull();
    expect(severityOf([five])).toBeNull();
  });

  it("changes nothing when it gets the same list twice", () => {
    const severityOf = trackUnseenSeverity(null);
    const three = [query(1), query(2), query(3)];
    const five = [...three, query(4), query(5)];

    expect(severityOf(three)).toBeNull();
    expect(severityOf(three)).toBeNull();
    expect(severityOf([...three])).toBeNull();
    expect(severityOf(five)).toBe("hint");
    expect(severityOf(five)).toBe("hint");
    expect(severityOf(three)).toBeNull();
  });

  it("gives error for a slow query and a failure, then what is left", () => {
    const severityOf = trackUnseenSeverity(null);
    const failed = command(1, false);
    const slow = query(2, 101);

    expect(severityOf([slow])).toBe("hint");
    expect(severityOf([failed, slow])).toBe("error");
    expect(severityOf([slow])).toBe("hint");
    expect(severityOf([])).toBeNull();
  });

  it("never counts what was seen, whether it stays or leaves", () => {
    const severityOf = trackUnseenSeverity("2026-12-11T10:00:04.000Z");
    const seen = [command(1, false), query(2), query(3), query(4)];

    expect(severityOf([...seen, query(5)])).toBeNull();
    expect(severityOf([query(5), command(6, false)])).toBe("error");
  });
});

describe("queries the tracker cannot group", () => {
  it("gives no hint for five equal queries without a request", () => {
    const equal = [1, 2, 3, 4, 5].map((seq) =>
      entry(seq, {
        kind: "query",
        requestId: null,
        data: { sql: "select 1", durationMs: 1, target: null },
      }),
    );

    expect(trackUnseenSeverity(null)(equal)).toBeNull();
  });

  it("accepts a query without data", () => {
    const empty = entry(1, { kind: "query", requestId: "r1", data: null });

    expect(trackUnseenSeverity(null)([empty])).toBeNull();
  });
});
