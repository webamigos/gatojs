// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { createClock, createHexRandom } from "./collector-helpers";

vi.mock("@/modules.data.generated", () => {
  const modules: ModuleDef[] = [
    { key: "dashboard", nav: [], routePrefixes: ["/dashboard"] },
  ];
  return { modules };
});

type Attribution = {
  session: string | null;
  page: string | null;
  requestId: string | null;
};

async function setup(attribute: (session: string) => Promise<Attribution>) {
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
    attribute: () => attribute(session),
    sqlParams: () => false,
    onUnknownKind: vi.fn(),
  });
  return { collector, sink, session };
}

function read(harness: Awaited<ReturnType<typeof setup>>, loopback: boolean) {
  return harness.collector.entriesFor(harness.session, {
    since: 0,
    limit: 100,
    loopback,
  }).entries;
}

describe("sink with a query entry whose data is not an object", () => {
  it("stores null data as null", async () => {
    const harness = await setup(async (session) => ({
      session,
      page: null,
      requestId: null,
    }));

    harness.sink.record("query", null);
    await harness.collector.settled();

    expect(read(harness, false).map((entry) => entry.data)).toEqual([null]);
  });

  it("stores string data as it is", async () => {
    const harness = await setup(async (session) => ({
      session,
      page: null,
      requestId: null,
    }));

    harness.sink.record("query", "select 1");
    await harness.collector.settled();

    expect(read(harness, false).map((entry) => entry.data)).toEqual([
      "select 1",
    ]);
  });
});

describe("sink when attribution fails", () => {
  it("stores the entry unattributed: a loopback reader sees it, a session reader does not", async () => {
    const harness = await setup(async () => {
      throw new Error("headers unavailable");
    });

    harness.sink.record("command", { n: 1 });
    await harness.collector.settled();

    expect(
      read(harness, true).map((entry) => [
        entry.seq,
        entry.data,
        entry.session,
      ]),
    ).toEqual([[1, { n: 1 }, null]]);
    expect(read(harness, false)).toEqual([]);
  });

  it("stores session, page and request id all as null", async () => {
    const harness = await setup(async () => {
      throw new Error("headers unavailable");
    });

    harness.sink.record("command", { n: 1 });
    await harness.collector.settled();

    const [entry] = read(harness, true);
    expect(entry.session).toBeNull();
    expect(entry.page).toBeNull();
    expect(entry.requestId).toBeNull();
    expect(entry.kind).toBe("command");
  });

  it("does the same when attribute throws synchronously", async () => {
    const harness = await setup(() => {
      throw new Error("sync failure");
    });

    harness.sink.record("command", { n: 1 });
    await harness.collector.settled();

    const [entry] = read(harness, true);
    expect([entry.session, entry.page, entry.requestId]).toEqual([
      null,
      null,
      null,
    ]);
    expect(read(harness, false)).toEqual([]);
  });
});
