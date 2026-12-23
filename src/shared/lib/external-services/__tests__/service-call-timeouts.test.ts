import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  CALLER,
  endingOf,
  endWorld,
  freezeTime,
  pass,
  passWait,
  reportsAt,
  startService,
  timerDelays,
} from "./service-world";

const LIST = {
  method: "GET",
  path: "/v1/reports",
  response: z.object({ id: z.string() }),
} as const;
const TIMEOUT = {
  code: "core.external-timeout",
  retryable: true,
  status: null,
};

beforeEach(() => freezeTime());
afterEach(endWorld);

describe("a service that never answers", () => {
  it("ends the call after 10,000 ms and one request by default", async () => {
    const server = await startService("never");

    const ending = endingOf(reportsAt(server.url).call(CALLER, LIST));
    await server.arrived(1);
    await pass(60_000);

    expect(await ending).toMatchObject({ error: TIMEOUT, atMs: 10_000 });
    expect(server.arrivals).toHaveLength(1);
    expect(timerDelays()).toContain(5_000);
  });

  it.each([
    ["lowers it", 10_000, 3_000, 3_000],
    ["cannot raise it", 10_000, 20_000, 10_000],
    ["cannot raise a lower limit of the service", 4_000, 5_000, 4_000],
  ])(
    "a limit in the call %s",
    async (_label, serviceLimit, callLimit, atMs) => {
      const server = await startService("never");

      const ending = endingOf(
        reportsAt(server.url, { timeoutMs: serviceLimit }).call(CALLER, {
          ...LIST,
          timeoutMs: callLimit,
        }),
      );
      await server.arrived(1);
      await pass(60_000);

      expect(await ending).toMatchObject({ error: TIMEOUT, atMs });
    },
  );

  it("the declaration can raise the limit above the default", async () => {
    const server = await startService("never");

    const ending = endingOf(
      reportsAt(server.url, { timeoutMs: 25_000 }).call(CALLER, LIST),
    );
    await server.arrived(1);
    await pass(60_000);

    expect(await ending).toMatchObject({ error: TIMEOUT, atMs: 25_000 });
  });
});

describe("a limit for one attempt", () => {
  it("leaves time for two more requests", async () => {
    const server = await startService("never");

    const ending = endingOf(
      reportsAt(server.url, { attemptTimeoutMs: 2000 }).call(CALLER, LIST),
    );
    await server.arrived(1);
    await pass(2000);
    await passWait(200);
    await server.arrived(2);
    await pass(2000);
    await passWait(1000);
    await server.arrived(3);
    await pass(60_000);

    expect(await ending).toMatchObject({ error: TIMEOUT, atMs: 7200 });
    expect(server.arrivals.map(({ atMs }) => atMs)).toEqual([0, 2200, 5200]);
  });

  it("never moves the end of the whole call", async () => {
    const server = await startService("never");

    const ending = endingOf(
      reportsAt(server.url, { attemptTimeoutMs: 2000 }).call(CALLER, {
        ...LIST,
        timeoutMs: 3000,
      }),
    );
    await server.arrived(1);
    await pass(2000);
    await passWait(200);
    await server.arrived(2);
    await pass(60_000);

    expect(await ending).toMatchObject({ error: TIMEOUT, atMs: 3000 });
    expect(server.arrivals).toHaveLength(2);
  });

  it("is not used up by a call that succeeds, and leaves no timer behind", async () => {
    const server = await startService({ status: 200, body: '{"id":"r-1"}' });

    await reportsAt(server.url, { attemptTimeoutMs: 2000 }).call(CALLER, LIST);

    expect(vi.getTimerCount()).toBe(0);
  });
});
