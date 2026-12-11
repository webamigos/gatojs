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

async function recordCommand(data: unknown) {
  const { createCollector } = await import("../collector");
  const { createSink } = await import("../sink");
  const collector = createCollector({
    now: createClock().now,
    random: createHexRandom(),
  });
  const sink = createSink(collector, {
    secretValues: () => new Map(),
    attribute: async () => ({ session: null, page: null, requestId: null }),
    sqlParams: () => false,
    onUnknownKind: vi.fn(),
  });
  const session = collector.openSession();
  const attributed = createSink(collector, {
    secretValues: () => new Map(),
    attribute: async () => ({ session, page: null, requestId: null }),
    sqlParams: () => false,
    onUnknownKind: vi.fn(),
  });
  void sink;
  attributed.record("command", data);
  await collector.settled();
  return collector.entriesFor(session, {
    since: 0,
    limit: 100,
    loopback: true,
  }).entries;
}

describe("command entry duration", () => {
  it("is the total of the recorded step durations", async () => {
    const [entry] = await recordCommand({
      key: "acme.rename",
      steps: [
        { name: "parse", durationMs: 10 },
        { name: "run", durationMs: 2.5 },
      ],
      success: true,
    });

    expect(entry.durationMs).toBe(12.5);
  });

  it("is a number even when a command recorded no steps", async () => {
    const [entry] = await recordCommand({
      key: "acme.rename",
      steps: [],
      success: false,
    });

    expect(entry.durationMs).toBe(0);
  });
});
