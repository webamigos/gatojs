// @vitest-environment node
import { BasicTracerProvider } from "@opentelemetry/sdk-trace-base";
import { describe, expect, it, vi } from "vitest";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { createClock, createHexRandom } from "./collector-helpers";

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

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function setup(failFirstInsert = false) {
  const { createCollector } = await import("../collector");
  const { createSink } = await import("../sink");
  const { createDevtoolsSpanProcessor } = await import("../telemetry");
  const clock = createClock();
  const real = createCollector({ now: clock.now, random: createHexRandom() });
  let failed = false;
  const collector = {
    ...real,
    insert: (...args: Parameters<typeof real.insert>) => {
      if (failFirstInsert && !failed && args[1].kind === "command") {
        failed = true;
        throw new Error("insert failed");
      }
      real.insert(...args);
    },
  };
  const session = real.openSession();
  const gate = deferred<Attribution>();
  const state: { attribute: () => Promise<Attribution> } = {
    attribute: async () => ({ session, page: null, requestId: null }),
  };
  const sink = createSink(collector, {
    secretValues: () => new Map(),
    attribute: () => state.attribute(),
    sqlParams: () => false,
    onUnknownKind: vi.fn(),
  });
  const provider = new BasicTracerProvider({
    spanProcessors: [createDevtoolsSpanProcessor(collector)],
  });
  return {
    collector: real,
    sink,
    session,
    gate,
    state,
    tracer: provider.getTracer("t"),
  };
}

function read(
  harness: Awaited<ReturnType<typeof setup>>,
): Array<[number, string]> {
  return harness.collector
    .entriesFor(harness.session, { since: 0, limit: 100, loopback: true })
    .entries.map((entry) => [entry.seq, entry.kind]);
}

describe("sink and request entries read in sequence order", () => {
  it("returns neither entry while the event's attribution is pending, then the event before the request", async () => {
    const harness = await setup();
    harness.state.attribute = () => harness.gate.promise;

    harness.sink.record("event", { name: "users.invited" });
    harness.tracer.startSpan("GET /en/users", { attributes: {} }).end();
    expect(read(harness)).toEqual([]);

    harness.gate.resolve({
      session: harness.session,
      page: null,
      requestId: null,
    });
    await harness.collector.settled();

    expect(read(harness)).toEqual([
      [1, "event"],
      [2, "request"],
    ]);
  });

  it("still returns later entries when the insert of a reserved seq throws", async () => {
    const harness = await setup(true);

    harness.sink.record("command", { n: 1 });
    await Promise.allSettled([harness.collector.settled()]);
    harness.sink.record("command", { n: 2 });
    await Promise.allSettled([harness.collector.settled()]);

    expect(read(harness)).toEqual([[2, "command"]]);
  });

  it("returns the request entry recorded after a failed sink insert", async () => {
    const harness = await setup(true);

    harness.sink.record("command", { n: 1 });
    harness.tracer.startSpan("GET /en/users", { attributes: {} }).end();
    await Promise.allSettled([harness.collector.settled()]);

    expect(read(harness)).toEqual([[2, "request"]]);
  });
});
