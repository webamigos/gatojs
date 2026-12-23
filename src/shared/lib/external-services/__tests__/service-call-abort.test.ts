import { getEventListeners } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  JobTimeoutError,
  type OrganizationJobContext,
} from "@/shared/lib/jobs";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  CALLER,
  endingOf,
  endWorld,
  freezeTime,
  ORG_1,
  pass,
  passWait,
  reportsAt,
  startService,
  timerDelays,
  until,
  USER_1,
} from "./service-world";

const LIST = {
  method: "GET",
  path: "/v1/reports",
  response: z.object({ id: z.string() }),
} as const;
const FOUND = { status: 200, body: '{"id":"r-1"}' };

function jobContext(signal: AbortSignal): OrganizationJobContext {
  return {
    organizationId: ORG_1,
    actorUserId: USER_1,
    serviceMode: false,
    timezone: "Europe/Warsaw",
    enqueuedAt: new Date("2026-12-22T09:00:00Z"),
    jobId: "job-1",
    attempt: 1,
    maxAttempts: 3,
    signal,
    log: {} as OrganizationJobContext["log"],
    progress: async () => undefined,
    enqueue: async () => ({ outboxId: "outbox-1", duplicate: false }),
  };
}

let logs: LogCapture;
let controller: AbortController;
const reason = new JobTimeoutError("job timed out");

beforeEach(() => {
  freezeTime();
  logs = captureLogs();
  controller = new AbortController();
});

afterEach(async () => {
  logs.restore();
  await endWorld();
});

async function errorOf(call: Promise<unknown>): Promise<unknown> {
  const ending = await endingOf(call);
  return "error" in ending ? ending.error : ending;
}

describe("an abort during a request", () => {
  const idle = new AbortController().signal;

  it.each<[string, (url: string, signal: AbortSignal) => Promise<unknown>]>([
    [
      "the signal of an organization job",
      (url, signal) => reportsAt(url).call(jobContext(signal), LIST),
    ],
    [
      "the job's signal when the request has its own",
      (url, signal) =>
        reportsAt(url).call(jobContext(signal), { ...LIST, signal: idle }),
    ],
    [
      "the request's signal in a job",
      (url, signal) =>
        reportsAt(url).call(jobContext(idle), { ...LIST, signal }),
    ],
    [
      "the request's signal of a session call",
      (url, signal) => reportsAt(url).call(CALLER, { ...LIST, signal }),
    ],
    [
      "the request's signal of a system call",
      (url, signal) =>
        reportsAt(url).callAsSystem("nightly cleanup", { ...LIST, signal }),
    ],
  ])(
    "through %s rejects with that reason and closes the socket",
    async (_label, start) => {
      const server = await startService("never");
      const failure = errorOf(start(server.url, controller.signal));
      await server.arrived(1);

      controller.abort(reason);

      expect(await failure).toBe(reason);
      await until(
        () => server.openSockets() === 0,
        () => "the socket is still open",
      );
      await pass(60_000);
      expect(server.arrivals).toHaveLength(1);
      expect(logs.records).toEqual([]);
    },
  );
});

describe("an abort outside a request", () => {
  it("during a wait stops the call without another request", async () => {
    const server = await startService({ status: 503 }, FOUND);
    const failure = errorOf(
      reportsAt(server.url).call(CALLER, {
        ...LIST,
        signal: controller.signal,
      }),
    );
    await until(
      () => timerDelays().includes(200),
      () => "the client is not waiting",
    );

    controller.abort(reason);

    expect(await failure).toBe(reason);
    expect(vi.getTimerCount()).toBe(0);
    expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
    await pass(60_000);
    expect(server.arrivals).toHaveLength(1);
    expect(logs.records).toEqual([]);
  });

  it("between a 503 and the wait stops the call without waiting", async () => {
    const server = await startService({ status: 503 }, FOUND);
    // WHY: the client draws the jitter after the answer and before the wait, the only moment between the two.
    const jitter = vi.spyOn(Math, "random").mockImplementation(() => {
      controller.abort(reason);
      return 0.5;
    });

    const ending = endingOf(
      reportsAt(server.url).call(CALLER, {
        ...LIST,
        signal: controller.signal,
      }),
    );
    await until(
      () => jitter.mock.calls.length > 0,
      () => "the client did not plan a wait",
    );
    await pass(60_000);

    const ended = await ending;
    expect(ended).toHaveProperty("error", reason);
    expect(ended.atMs).toBe(0);
    expect(timerDelays()).not.toContain(200);
    expect(server.arrivals).toHaveLength(1);
    expect(logs.records).toEqual([]);
  });

  it("after a good answer arrived does not take the result away", async () => {
    const server = await startService(FOUND);

    const ending = await endingOf(
      reportsAt(server.url).call(CALLER, {
        ...LIST,
        response: LIST.response.transform(async (report) => {
          controller.abort(reason);
          return report;
        }),
        signal: controller.signal,
      }),
    );

    expect(ending).toEqual({ value: { id: "r-1" }, atMs: 0 });
  });

  it("before the call sends nothing", async () => {
    const server = await startService(FOUND);

    const failure = await errorOf(
      reportsAt(server.url).call(jobContext(AbortSignal.abort(reason)), LIST),
    );

    expect(failure).toBe(reason);
    expect(server.arrivals).toHaveLength(0);
    expect(logs.records).toEqual([]);
  });
});

describe("a signal that outlives the call", () => {
  it("keeps no listener of a call that waited and succeeded", async () => {
    const server = await startService({ status: 503 }, FOUND);

    const ending = endingOf(
      reportsAt(server.url).call(CALLER, {
        ...LIST,
        signal: controller.signal,
      }),
    );
    await passWait(200);

    expect(await ending).toEqual({ value: { id: "r-1" }, atMs: 200 });
    expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
  });
});
