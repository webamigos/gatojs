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
  LONG,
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

type Limits = { timeoutMs?: number; attemptTimeoutMs?: number };

async function begin({
  service = LONG,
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

  it("is given up also when it has sent the result and does not end", async () => {
    const { ending, work } = await begin();
    await work.write(RESULT);

    await pass(200_000);

    expect(await ending).toMatchObject({ error: TIMEOUT, atMs: 60_000 });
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

describe("the time limit of the whole call", () => {
  it("does not start again with a line", async () => {
    const { server, ending, work } = await begin({
      service: { timeoutMs: 1_000 },
    });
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
    ["is 10 seconds by default", {}, {}, 10_000],
    [
      "is lowered by the request",
      { timeoutMs: 30_000 },
      { timeoutMs: 3_000 },
      3_000,
    ],
    [
      "is not raised by the request",
      { timeoutMs: 4_000 },
      { timeoutMs: 5_000 },
      4_000,
    ],
    [
      "includes the limit for one attempt",
      { timeoutMs: 30_000, attemptTimeoutMs: 2_000 },
      {},
      2_000,
    ],
  ])("%s", async (_name, service, call, atMs) => {
    const { server, ending, work } = await begin({ service, call });
    await work.openAnswer();

    await pass(50_000);

    expect(await ending).toMatchObject({ error: TIMEOUT, atMs });
    expect(server.arrivals).toHaveLength(1);
  });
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
