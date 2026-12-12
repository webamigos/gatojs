// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { createClock, createHexRandom, entryInput } from "./collector-helpers";

vi.mock("@/modules.data.generated", () => {
  const modules: ModuleDef[] = [
    { key: "dashboard", nav: [], routePrefixes: ["/dashboard"] },
  ];
  return { modules };
});

vi.mock("next/headers", () => ({
  headers: () => {
    throw new Error("headers was called outside a request scope");
  },
}));

type Attribution = {
  session: string | null;
  page: string | null;
  requestId: string | null;
};

type Deps = {
  secretValues: () => ReadonlyMap<string, string>;
  attribute: () => Promise<Attribution>;
  sqlParams: () => boolean;
};

async function setup(overrides: Partial<Deps> = {}) {
  const { createCollector } = await import("../collector");
  const { createSink } = await import("../sink");
  const clock = createClock();
  const collector = createCollector({
    now: clock.now,
    random: createHexRandom(),
  });
  const session = collector.openSession();
  const sink = createSink(collector, {
    secretValues: () => new Map(),
    attribute: async () => ({ session, page: null, requestId: null }),
    sqlParams: () => false,
    onUnknownKind: vi.fn(),
    ...overrides,
  });
  return { collector, sink, session };
}

async function recordIgnoringFailure(
  run: () => void,
): Promise<PromiseSettledResult<void>> {
  const [result] = await Promise.allSettled([
    Promise.resolve().then(() => run()),
  ]);
  return result;
}

function read(
  harness: Awaited<ReturnType<typeof setup>>,
  loopback: boolean,
): Array<[number, string]> {
  return harness.collector
    .entriesFor(harness.session, { since: 0, limit: 100, loopback })
    .entries.map((entry) => [entry.seq, entry.kind]);
}

describe("sink releases its reserved seq when a synchronous dependency throws", () => {
  it("returns later event and telemetry entries after secretValues threw on one record", async () => {
    let broken = true;
    const harness = await setup({
      secretValues: () => {
        if (broken) {
          throw new Error("secret values unavailable");
        }
        return new Map();
      },
    });

    await recordIgnoringFailure(() =>
      harness.sink.record("event", { name: "users.invited" }),
    );
    broken = false;
    harness.sink.record("event", { name: "users.removed" });
    harness.collector.insert(
      harness.collector.reserve(),
      entryInput(harness.session, { n: 3 }, { kind: "request" }),
    );
    await harness.collector.settled();

    expect(read(harness, false)).toEqual([
      [2, "event"],
      [3, "request"],
    ]);
  });

  it("returns later entries after sqlParams threw on one query record", async () => {
    let broken = true;
    const harness = await setup({
      sqlParams: () => {
        if (broken) {
          throw new Error("sql params unavailable");
        }
        return false;
      },
    });

    await recordIgnoringFailure(() =>
      harness.sink.record("query", { sql: "select 1", params: "[1]" }),
    );
    broken = false;
    harness.sink.record("event", { name: "users.removed" });
    await harness.collector.settled();

    expect(read(harness, false)).toEqual([[2, "event"]]);
  });

  it("stores the entry unattributed and still returns later entries when attribute rejects", async () => {
    let failing = true;
    const harness = await setup({
      attribute: async () => {
        if (failing) {
          throw new Error("attribution failed");
        }
        return { session: harness.session, page: null, requestId: null };
      },
    });

    harness.sink.record("event", { name: "users.invited" });
    await harness.collector.settled();
    failing = false;
    harness.sink.record("event", { name: "users.removed" });
    await harness.collector.settled();

    expect(read(harness, true)).toEqual([
      [1, "event"],
      [2, "event"],
    ]);
    expect(read(harness, false)).toEqual([[2, "event"]]);
  });
});
