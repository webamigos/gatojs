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

async function recordEntry(kind: string, data: unknown) {
  const { createCollector } = await import("../collector");
  const { createSink } = await import("../sink");
  const collector = createCollector({
    now: createClock().now,
    random: createHexRandom(),
  });
  const session = collector.openSession();
  const sink = createSink(collector, {
    secretValues: () => new Map(),
    attribute: async () => ({ session, page: null, requestId: null }),
    sqlParams: () => false,
    onUnknownKind: vi.fn(),
  });
  sink.record(kind, data);
  await collector.settled();
  return collector.entriesFor(session, {
    since: 0,
    limit: 100,
    loopback: true,
  }).entries;
}

const recordCommand = (data: unknown) => recordEntry("command", data);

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

  it.each([null, undefined, "text", 42, true, []])(
    "is 0 and does not throw for command data %j",
    async (data) => {
      const [entry] = await recordCommand(data);

      expect(entry.durationMs).toBe(0);
    },
  );

  it("counts only numeric durations of well-formed steps", async () => {
    const [entry] = await recordCommand({
      key: "acme.rename",
      steps: [
        null,
        "run",
        7,
        { name: "no-duration" },
        { name: "string-duration", durationMs: "5" },
        { name: "parse", durationMs: 4 },
        { name: "run", durationMs: 1.5 },
      ],
      success: true,
    });

    expect(entry.durationMs).toBe(5.5);
  });

  it("is 0 when steps is not an array", async () => {
    const [entry] = await recordCommand({ steps: "nope" });

    expect(entry.durationMs).toBe(0);
  });

  it("stays null for an entry of another kind that happens to have steps", async () => {
    const [entry] = await recordEntry("event", {
      name: "acme.renamed",
      steps: [{ name: "x", durationMs: 3 }],
      subscribers: [],
    });

    expect(entry.durationMs).toBeNull();
  });
});
