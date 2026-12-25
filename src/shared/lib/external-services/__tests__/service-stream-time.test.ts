import { getEventListeners } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JobTimeoutError } from "@/shared/lib/jobs";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  endingOf,
  endWorld,
  freezeTime,
  pass,
  reportsAt,
  startService,
  until,
} from "./service-world";
import {
  endStreams,
  jobContext,
  PROCESS,
  settle,
  startStreamService,
  STEP,
} from "./stream-world";

const TIMEOUT = {
  name: "ServiceCallError",
  service: "reports",
  code: "core.external-timeout",
  retryable: true,
  status: null,
};
const RESULT = '{"result":{"ok":true}}\n';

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

type Limits = {
  timeoutMs?: number;
  attemptTimeoutMs?: number;
  streamTimeoutMs?: number;
};

async function begin({
  service = {},
  call = {},
  idleTimeoutMs,
  signal,
}: {
  service?: Limits;
  call?: { timeoutMs?: number; signal?: AbortSignal };
  idleTimeoutMs?: number;
  signal?: AbortSignal;
} = {}) {
  const server = await startStreamService();
  const ending = endingOf(
    reportsAt(server.url, service).stream(
      jobContext(signal === undefined ? {} : { signal }),
      { ...PROCESS, ...call },
      {
        event: STEP,
        onEvent,
        ...(idleTimeoutMs === undefined ? {} : { idleTimeoutMs }),
      },
    ),
  );
  const work = await server.work();
  return { server, ending, work };
}

describe("a silent service", () => {
  it("is given up after 60 seconds without a status", async () => {
    const { server, ending, work } = await begin();

    await pass(200_000);

    expect(await ending).toMatchObject({ error: TIMEOUT, atMs: 60_000 });
    expect(await work.closesWithinOneSecond()).toBe(true);
    expect(server.arrivals).toHaveLength(1);
    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]?.attributes).toMatchObject({
      code: "core.external-timeout",
      problem: "timeout",
      attempts: 1,
      durationMs: 60_000,
    });
  });

  it("is given up 60 seconds after its last byte", async () => {
    const { server, ending, work } = await begin();
    await pass(10_000);
    await work.write('{"event":{"step":1}}\n');

    await pass(200_000);

    expect(await ending).toMatchObject({ error: TIMEOUT, atMs: 70_000 });
    expect(await work.closesWithinOneSecond()).toBe(true);
    expect(server.arrivals).toHaveLength(1);
  });

  it("is given up 60 seconds after its status when no byte follows", async () => {
    const { ending, work } = await begin();
    await pass(10_000);
    await work.openAnswer();

    await pass(200_000);

    expect(await ending).toMatchObject({ error: TIMEOUT, atMs: 70_000 });
    expect(await work.closesWithinOneSecond()).toBe(true);
  });

  it("is one that sends no line but some bytes only after the limit", async () => {
    const { ending, work } = await begin();
    await pass(40_000);
    await work.write('{"event":');
    await pass(40_000);
    await work.write('{"step":1}}\n');
    await pass(40_000);
    work.end(RESULT);

    expect(await ending).toEqual({ value: { ok: true }, atMs: 120_000 });
    expect(onEvent.mock.calls).toEqual([[{ step: 1 }]]);
  });

  it("is not one that sends an empty line every 15 seconds for 2 minutes", async () => {
    const { ending, work } = await begin();
    await pass(15_000);
    await work.write("\n");
    await pass(15_000);
    await work.write("\n");
    await pass(15_000);
    await work.write("\n");
    await pass(15_000);
    await work.write("\n");
    await pass(15_000);
    await work.write("\n");
    await pass(15_000);
    await work.write("\n");
    await pass(15_000);
    await work.write("\n");
    await pass(15_000);
    work.end(RESULT);

    expect(await ending).toEqual({ value: { ok: true }, atMs: 120_000 });
    expect(onEvent).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    expect(logs.records).toEqual([]);
  });
});

describe("idleTimeoutMs", () => {
  it.each([
    ["shorter", 2_000],
    ["longer", 90_000],
  ])("may be %s than 60 seconds", async (_name, idleTimeoutMs) => {
    const { ending } = await begin({ idleTimeoutMs });

    await pass(200_000);

    expect(await ending).toMatchObject({
      error: TIMEOUT,
      atMs: idleTimeoutMs,
    });
  });

  it.each([1, 2_147_483_647])("may be %d", async (idleTimeoutMs) => {
    const server = await startService({ status: 200, body: RESULT });

    const ending = await endingOf(
      reportsAt(server.url).stream(jobContext(), PROCESS, {
        event: STEP,
        onEvent,
        idleTimeoutMs,
      }),
    );

    expect(ending).toEqual({ value: { ok: true }, atMs: 0 });
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2_147_483_648])(
    "may not be %d, and then nothing is sent",
    async (idleTimeoutMs) => {
      const server = await startService({ status: 200, body: RESULT });

      const ending = await endingOf(
        reportsAt(server.url).stream(jobContext(), PROCESS, {
          event: STEP,
          onEvent,
          idleTimeoutMs,
        }),
      );

      expect(ending).toMatchObject({
        error: {
          name: "ServiceRequestError",
          message: "idleTimeoutMs must be a whole number from 1 to 2147483647",
        },
      });
      expect(server.arrivals).toHaveLength(0);
    },
  );
});

describe("the time limit of the whole stream", () => {
  it.each([
    ["of the service", { service: { streamTimeoutMs: 1_000 } }],
    ["of the request", { call: { timeoutMs: 1_000 } }],
  ])("%s does not start again with a line", async (_name, limits) => {
    const { server, ending, work } = await begin(limits);
    await pass(300);
    await work.write('{"event":{"step":1}}\n');
    await pass(300);
    await work.write("\n");
    await pass(300);
    await work.write('{"event":{"step":2}}\n');
    await pass(300);

    expect(await ending).toMatchObject({ error: TIMEOUT, atMs: 1_000 });
    expect(onEvent.mock.calls).toEqual([[{ step: 1 }], [{ step: 2 }]]);
    expect(await work.closesWithinOneSecond()).toBe(true);
    expect(server.arrivals).toHaveLength(1);
  });

  it.each([
    ["is 30 minutes by default", {}, {}, 1_800_000],
    [
      "is not the one of a call or of an attempt",
      { timeoutMs: 1_000, attemptTimeoutMs: 500 },
      {},
      1_800_000,
    ],
    ["is lowered by the service", { streamTimeoutMs: 20_000 }, {}, 20_000],
    ["is raised by the service", { streamTimeoutMs: 3_600_000 }, {}, 3_600_000],
    [
      "is lowered by the request",
      { streamTimeoutMs: 30_000 },
      { timeoutMs: 3_000 },
      3_000,
    ],
    [
      "is not raised by the request",
      { streamTimeoutMs: 4_000 },
      { timeoutMs: 5_000 },
      4_000,
    ],
    [
      "is not raised above the default by the request",
      {},
      { timeoutMs: 3_600_000 },
      1_800_000,
    ],
  ])("%s", async (_name, service, call, atMs) => {
    const { server, ending, work } = await begin({
      service,
      call,
      idleTimeoutMs: 5_000_000,
    });
    await work.openAnswer();

    await pass(4_000_000);

    expect(await ending).toMatchObject({ error: TIMEOUT, atMs });
    expect(server.arrivals).toHaveLength(1);
  });

  it("refuses a wrong limit of the request before it is sent", async () => {
    const server = await startService({ status: 200, body: RESULT });

    const ending = await endingOf(
      reportsAt(server.url).stream(
        jobContext(),
        { ...PROCESS, timeoutMs: 0 },
        { event: STEP, onEvent },
      ),
    );

    expect(ending).toMatchObject({
      error: {
        name: "ServiceRequestError",
        message: "timeoutMs must be a whole number from 1 to 2147483647",
      },
    });
    expect(server.arrivals).toHaveLength(0);
  });
});

describe("streamTimeoutMs", () => {
  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2_147_483_648])(
    "may not be %d in a declaration",
    (streamTimeoutMs) => {
      expect(() =>
        reportsAt("http://reports:8000", { streamTimeoutMs }),
      ).toThrow(
        /^streamTimeoutMs must be a whole number from 1 to 2147483647$/,
      );
    },
  );

  it.each([1, 2_147_483_647])("may be %d", (streamTimeoutMs) => {
    expect(reportsAt("http://reports:8000", { streamTimeoutMs }).id).toBe(
      "reports",
    );
  });

  it.each([1_000, 60_000])(
    "of %d does not change the limit of a normal call",
    async (streamTimeoutMs) => {
      const server = await startStreamService();
      const ending = endingOf(
        reportsAt(server.url, { streamTimeoutMs }).call(jobContext(), {
          ...PROCESS,
          idempotencyKey: null,
        }),
      );
      await server.work();

      await pass(100_000);

      expect(await ending).toMatchObject({
        error: { code: "core.external-timeout" },
        atMs: 10_000,
      });
    },
  );
});

describe("an abort", () => {
  const reason = new JobTimeoutError("job timed out");
  let controller: AbortController;

  beforeEach(() => {
    controller = new AbortController();
  });

  it.each([
    ["of the job", () => ({ signal: controller.signal })],
    ["of the request", () => ({ call: { signal: controller.signal } })],
  ])("%s before the call sends nothing", async (_name, signals) => {
    controller.abort(reason);
    const { signal, call } = {
      signal: undefined,
      call: {},
      ...signals(),
    };
    const server = await startService({ status: 200, body: RESULT });

    const ending = await endingOf(
      reportsAt(server.url).stream(
        jobContext(signal === undefined ? {} : { signal }),
        { ...PROCESS, ...call },
        { event: STEP, onEvent },
      ),
    );

    expect(ending).toEqual({ error: reason, atMs: 0 });
    expect(server.arrivals).toHaveLength(0);
    expect(logs.records).toEqual([]);
  });

  it.each([
    ["of the job", () => ({ signal: controller.signal })],
    ["of the request", () => ({ call: { signal: controller.signal } })],
  ])("%s before the status closes the connection", async (_name, signalsOf) => {
    const { server, ending, work } = await begin(signalsOf());

    controller.abort(reason);

    expect(await ending).toEqual({ error: reason, atMs: 0 });
    expect(await work.closesWithinOneSecond()).toBe(true);
    expect(server.arrivals).toHaveLength(1);
    expect(logs.records).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("after the status and before a line closes the connection", async () => {
    const { ending, work } = await begin({ signal: controller.signal });
    await work.openAnswer();

    controller.abort(reason);

    expect(await ending).toEqual({ error: reason, atMs: 0 });
    expect(await work.closesWithinOneSecond()).toBe(true);
    expect(logs.records).toEqual([]);
  });

  it.each([
    ["of the job", () => ({ signal: controller.signal })],
    ["of the request", () => ({ call: { signal: controller.signal } })],
  ])("%s between two lines closes the connection", async (_name, signalsOf) => {
    const { server, ending, work } = await begin(signalsOf());
    await work.write('{"event":{"step":1}}\n');

    controller.abort(reason);

    expect(await ending).toEqual({ error: reason, atMs: 0 });
    expect(await work.closesWithinOneSecond()).toBe(true);
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(server.arrivals).toHaveLength(1);
    expect(logs.records).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
  });

  it("does not wait for onEvent, and no event follows it", async () => {
    const saved = Promise.withResolvers<void>();
    onEvent.mockReturnValue(saved.promise);
    const { ending, work } = await begin({ signal: controller.signal });
    await work.write('{"event":{"step":1}}\n{"event":{"step":2}}\n');
    await until(
      () => onEvent.mock.calls.length === 1,
      () => "no event arrived",
    );

    controller.abort(reason);

    expect(await ending).toEqual({ error: reason, atMs: 0 });
    expect(await work.closesWithinOneSecond()).toBe(true);
    saved.resolve();
    await settle();
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(logs.records).toEqual([]);
  });

  it("while the schema of an event is parsing keeps that event from onEvent", async () => {
    const parsed = Promise.withResolvers<void>();
    let isParsing = false;
    const server = await startStreamService();
    const ending = endingOf(
      reportsAt(server.url).stream(
        jobContext({ signal: controller.signal }),
        PROCESS,
        {
          event: STEP.transform(async (event) => {
            isParsing = true;
            await parsed.promise;
            return event;
          }),
          onEvent,
        },
      ),
    );
    const work = await server.work();
    await work.write('{"event":{"step":1}}\n');
    await until(
      () => isParsing,
      () => "the event was not parsed",
    );

    controller.abort(reason);

    expect(await ending).toEqual({ error: reason, atMs: 0 });
    expect(await work.closesWithinOneSecond()).toBe(true);
    parsed.resolve();
    await settle();
    expect(onEvent).not.toHaveBeenCalled();
    expect(logs.records).toEqual([]);
  });
});

describe("a call that ended well", () => {
  it("leaves no timer and no listener on the signal of the job", async () => {
    const controller = new AbortController();
    const { ending, work } = await begin({ signal: controller.signal });
    await work.write('{"event":{"step":1}}\n');
    work.end(RESULT);

    expect(await ending).toEqual({ value: { ok: true }, atMs: 0 });
    expect(vi.getTimerCount()).toBe(0);
    expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
  });
});
