import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  endingOf,
  endWorld,
  freezeTime,
  pass,
  reportsAt,
} from "./service-world";
import {
  endStreams,
  jobContext,
  PROCESS,
  settle,
  startStreamService,
  STEP,
  type Work,
} from "./stream-world";

const EVENT = '{"event":{"step":1}}\n';
const RESULT = '{"result":{"ok":true}}\n';
const LOST = {
  name: "ServiceCallError",
  service: "reports",
  code: "core.external-unavailable",
  retryable: true,
  status: null,
};
const BAD_RESPONSE = {
  name: "ServiceCallError",
  service: "reports",
  code: "core.external-bad-response",
  retryable: false,
  status: 200,
};

const onEvent = vi.fn<(event: unknown) => unknown>();
let logs: LogCapture;

beforeEach(() => {
  freezeTime();
  onEvent.mockReset();
  logs = captureLogs();
});

afterEach(async () => {
  logs.restore();
  await endStreams();
  await endWorld();
});

async function begin(signal?: AbortSignal) {
  const server = await startStreamService();
  const ending = endingOf(
    reportsAt(server.url, { streamTimeoutMs: 5_000 }).stream(
      jobContext(signal === undefined ? {} : { signal }),
      {
        ...PROCESS,
        errors: { "input-too-large": "reports.input-too-large" },
      },
      { event: STEP, onEvent, idleTimeoutMs: 2_000 },
    ),
  );
  const work = await server.work();
  return { server, ending, work };
}

const LOSSES: [string, (work: Work) => Promise<void>][] = [
  ["is closed", async (work) => work.cut()],
  ["is reset", async (work) => work.reset()],
  ["is silent past the idle limit", async () => pass(2_000)],
  [
    "stays open past the total limit",
    async (work) => {
      await pass(1_500);
      await work.write("\n");
      await pass(1_500);
      await work.write("\n");
      await pass(1_500);
      await work.write("\n");
      await pass(500);
    },
  ],
];

describe("a connection lost while onEvent works", () => {
  beforeEach(() => {
    onEvent.mockImplementation(() => settle(300));
  });

  it("does not spoil an answer that was complete", async () => {
    const { server, ending, work } = await begin();
    await work.write(EVENT);
    await settle(50);
    work.endWithoutClosing(RESULT);
    await settle(50);

    work.reset();

    expect(await ending).toEqual({ value: { ok: true }, atMs: 0 });
    expect(onEvent.mock.calls).toEqual([[{ step: 1 }]]);
    expect(server.arrivals).toHaveLength(1);
    expect(logs.records).toEqual([]);
  });

  it("does not spoil a result that came together with the event", async () => {
    const { server, ending, work } = await begin();
    await work.write(EVENT + RESULT);
    await settle(50);

    work.reset();

    expect(await ending).toEqual({ value: { ok: true }, atMs: 0 });
    expect(onEvent.mock.calls).toEqual([[{ step: 1 }]]);
    expect(server.arrivals).toHaveLength(1);
  });

  it.each([
    ["in chunks", (work: Work) => work.openAnswer()],
    ["without a length", (work: Work) => work.openAnswerWithoutLength()],
  ])("breaks an answer %s that has no result", async (_name, openAnswer) => {
    const { server, ending, work } = await begin();
    await openAnswer(work);
    await work.write(EVENT);
    await settle(50);

    work.reset();

    expect(await ending).toMatchObject({ error: LOST });
    expect(onEvent.mock.calls).toEqual([[{ step: 1 }]]);
    expect(server.arrivals).toHaveLength(1);
  });
});

describe("after the result line", () => {
  it.each(LOSSES)(
    "the result counts when the connection %s",
    async (_name, lose) => {
      const { server, ending, work } = await begin();
      await work.write(EVENT);
      await work.write(RESULT);

      await lose(work);

      expect(await ending).toMatchObject({ value: { ok: true } });
      expect(await work.closesWithinOneSecond()).toBe(true);
      expect(onEvent.mock.calls).toEqual([[{ step: 1 }]]);
      expect(server.arrivals).toHaveLength(1);
      expect(logs.records).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it.each(LOSSES)(
    "a result that does not fit its schema is refused when the connection %s",
    async (_name, lose) => {
      const { ending, work } = await begin();
      await work.write('{"result":{"ok":"planted-text"}}\n');

      await lose(work);

      expect(await ending).toMatchObject({ error: BAD_RESPONSE });
      expect(logs.records).toHaveLength(1);
      expect(logs.records[0]?.attributes?.problem).toBe("schema-mismatch");
    },
  );

  it("another line is refused although the connection is then lost", async () => {
    const { ending, work } = await begin();
    await work.write(RESULT);
    await work.write(RESULT);

    work.cut();

    expect(await ending).toMatchObject({ error: BAD_RESPONSE });
    expect(logs.records[0]?.attributes?.problem).toBe("schema-mismatch");
  });

  it("a line that is too long is refused, not taken for a lost connection", async () => {
    const { ending, work } = await begin();
    await work.write(RESULT);

    work.pour("a".repeat(65_537));

    expect(await ending).toMatchObject({
      error: { code: "core.external-bad-response", retryable: false },
    });
    expect(await work.closesWithinOneSecond()).toBe(true);
    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]?.attributes?.problem).toBe("response-too-large");
  });

  it("an abort of the caller wins", async () => {
    const controller = new AbortController();
    const reason = new Error("stop");
    const { server, ending, work } = await begin(controller.signal);
    await work.write(RESULT);

    controller.abort(reason);

    expect(await ending).toEqual({ error: reason, atMs: 0 });
    expect(await work.closesWithinOneSecond()).toBe(true);
    expect(server.arrivals).toHaveLength(1);
    expect(logs.records).toEqual([]);
  });
});

describe("after an error line", () => {
  it.each(LOSSES)(
    "its error counts when the connection %s",
    async (_name, lose) => {
      const { server, ending, work } = await begin();
      await work.write('{"error":{"code":"input-too-large"}}\n');

      await lose(work);

      expect(await ending).toMatchObject({
        error: {
          name: "ServiceCallError",
          code: "reports.input-too-large",
          retryable: false,
          status: 200,
        },
      });
      expect(server.arrivals).toHaveLength(1);
      expect(logs.records).toHaveLength(1);
      expect(logs.records[0]?.attributes?.code).toBe("reports.input-too-large");
    },
  );

  it("the code internal keeps the status when the connection is closed", async () => {
    const { ending, work } = await begin();
    await work.write('{"error":{"code":"internal"}}\n');

    work.cut();

    expect(await ending).toMatchObject({
      error: {
        code: "core.external-unavailable",
        retryable: true,
        status: 200,
      },
    });
  });
});

describe("before the result line has its end", () => {
  it.each([
    ["is closed", (work: Work) => work.cut()],
    ["is reset", (work: Work) => work.reset()],
  ])("half of a result is lost when the connection %s", async (_name, lose) => {
    const { ending, work } = await begin();
    await work.write('{"result":{"ok":tr');

    lose(work);

    expect(await ending).toMatchObject({ error: LOST });
  });
});
