import type { LookupAddress } from "node:dns";
import { getEventListeners } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LookupAll } from "../resolve-host";
import { sendOutbound, type OutboundLimits } from "../transport";
import {
  advance,
  fakeHttps,
  flush,
  track,
  useFakeClock,
  type FakeServer,
} from "./fake-https";

const LIMITS: OutboundLimits = {
  connectTimeoutMs: 5_000,
  totalTimeoutMs: 10_000,
  maxResponseBytes: 1_024,
};

interface Send {
  server?: FakeServer;
  limits?: Partial<OutboundLimits>;
  lookup?: LookupAll;
  isBlocked?: (address: string, url: URL) => boolean;
  signal?: AbortSignal;
}

function send({
  server,
  limits = {},
  lookup = async () => [{ address: "172.18.0.2", family: 4 }],
  isBlocked = () => false,
  signal,
}: Send) {
  const fake = fakeHttps({ tls: false, ...server });
  const outcome = track(
    sendOutbound(
      {
        url: new URL("http://reports:8000/x"),
        method: "GET",
        headers: {},
        ...(signal === undefined ? {} : { signal }),
      },
      { ...LIMITS, ...limits },
      { lookup, isBlocked },
      { request: fake.request },
    ),
  );
  return { ...fake, outcome };
}

const neverAnswers: LookupAll = () => new Promise(() => {});

beforeEach(() => {
  useFakeClock();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("sendOutbound: address policy", () => {
  it("asks the policy about every address, with the URL of the request", async () => {
    const isBlocked = vi.fn((address: string) => address === "10.0.0.9");
    const { outcome, requests } = send({
      isBlocked,
      lookup: async () => [
        { address: "10.0.0.5", family: 4 },
        { address: "10.0.0.9", family: 4 },
      ],
    });
    await flush();

    expect(outcome.error).toHaveProperty("code", "blocked-address");
    expect(requests).toHaveLength(0);
    expect(isBlocked).toHaveBeenCalledWith(
      "10.0.0.9",
      expect.objectContaining({ href: "http://reports:8000/x" }),
    );
  });

  it("an empty DNS answer has the code dns and sends nothing", async () => {
    const { outcome, requests } = send({ lookup: async () => [] });
    await flush();

    expect(outcome.error).toHaveProperty("code", "dns");
    expect(requests).toHaveLength(0);
  });
});

describe("sendOutbound: a host with addresses of both families", () => {
  type PinnedLookup = (
    hostname: string,
    options: { all?: boolean },
    callback: (...answer: unknown[]) => void,
  ) => void;

  const bothFamilies: LookupAll = async () => [
    { address: "fd00::2", family: 6 },
    { address: "172.18.0.2", family: 4 },
  ];

  it("a lookup without all gets the first address and its family", async () => {
    const { requests } = send({ lookup: bothFamilies });
    await flush();
    const single = vi.fn();
    (requests[0]?.lookup as unknown as PinnedLookup)("reports", {}, single);

    expect(single.mock.calls).toEqual([[null, "fd00::2", 6]]);
  });

  it("a lookup with all gets every address in the order of the resolver", async () => {
    const { requests } = send({ lookup: bothFamilies });
    await flush();
    const every = vi.fn();
    (requests[0]?.lookup as unknown as PinnedLookup)(
      "reports",
      { all: true },
      every,
    );

    expect(every.mock.calls).toEqual([
      [
        null,
        [
          { address: "fd00::2", family: 6 },
          { address: "172.18.0.2", family: 4 },
        ],
      ],
    ]);
  });

  it("no address that accepts the connection fails at connectTimeoutMs", async () => {
    const { outcome } = send({
      lookup: bothFamilies,
      server: { neverConnects: true },
      limits: { connectTimeoutMs: 200 },
    });
    await advance(199);
    expect(outcome.settled).toBe(false);
    await advance(1);

    expect(outcome.error).toHaveProperty("code", "connect");
  });
});

describe("sendOutbound: time for each address", () => {
  const first = { address: "172.18.0.2", family: 4 };
  const second = { address: "fd00::2", family: 6 };
  const third = { address: "172.18.0.3", family: 4 };

  it.each([
    ["the whole time for one address", 5_000, [first], 5_000],
    ["half for each of two", 5_000, [first, second], 2_500],
    ["a third, rounded down, for three", 5_000, [first, second, third], 1_666],
    ["a share just above the smallest", 22, [first, second], 11],
    ["a share equal to the smallest", 20, [first, second], 10],
    ["10 ms instead of a share of 9", 18, [first, second], 10],
    ["10 ms instead of a share of 0", 1, [first, second], 10],
  ])("gives %s", async (_label, connectTimeoutMs, addresses, expected) => {
    const { requests } = send({
      lookup: async () => addresses,
      limits: { connectTimeoutMs },
    });
    await flush();

    expect(requests).toHaveLength(1);
    expect(requests[0]).toHaveProperty(
      "autoSelectFamilyAttemptTimeout",
      expected,
    );
  });
});

describe("sendOutbound: at most four addresses", () => {
  type EveryAddress = (
    hostname: string,
    options: { all: true },
    callback: (error: null, addresses: LookupAddress[]) => void,
  ) => void;

  const v4 = (last: number): LookupAddress => ({
    address: `172.18.0.${last}`,
    family: 4,
  });
  const v6 = (last: number): LookupAddress => ({
    address: `fd00::${last}`,
    family: 6,
  });
  const fiveHundred = Array.from({ length: 500 }, (_, index) => ({
    address: `10.0.${Math.floor(index / 250)}.${index % 250}`,
    family: 4,
  }));

  function usedAddresses(requests: ReturnType<typeof send>["requests"]) {
    const answer = vi.fn();
    (requests[0]?.lookup as unknown as EveryAddress)(
      "reports",
      { all: true },
      answer,
    );
    return answer.mock.calls;
  }

  it.each<[string, LookupAddress[], LookupAddress[], number]>([
    [
      "three addresses as they are",
      [v4(1), v6(1), v4(2)],
      [v4(1), v6(1), v4(2)],
      1_666,
    ],
    [
      "four addresses as they are",
      [v4(1), v4(2), v4(3), v4(4)],
      [v4(1), v4(2), v4(3), v4(4)],
      1_250,
    ],
    [
      "the first four of six IPv4 addresses",
      [v4(1), v4(2), v4(3), v4(4), v4(5), v4(6)],
      [v4(1), v4(2), v4(3), v4(4)],
      1_250,
    ],
    [
      "the first four of five IPv6 addresses",
      [v6(1), v6(2), v6(3), v6(4), v6(5)],
      [v6(1), v6(2), v6(3), v6(4)],
      1_250,
    ],
    [
      "the IPv6 address after five IPv4 ones as the fourth",
      [v4(1), v4(2), v4(3), v4(4), v4(5), v6(1)],
      [v4(1), v4(2), v4(3), v6(1)],
      1_250,
    ],
    [
      "the first of two IPv6 addresses after four IPv4 ones as the fourth",
      [v4(1), v4(2), v4(3), v4(4), v6(1), v6(2)],
      [v4(1), v4(2), v4(3), v6(1)],
      1_250,
    ],
    [
      "the first IPv4 address after four IPv6 ones as the fourth",
      [v6(1), v6(2), v6(3), v6(4), v4(1), v4(2)],
      [v6(1), v6(2), v6(3), v4(1)],
      1_250,
    ],
    [
      "the first four when the second is of the other family",
      [v4(1), v6(1), v4(2), v4(3), v4(4), v6(2)],
      [v4(1), v6(1), v4(2), v4(3)],
      1_250,
    ],
    [
      "the first four when only the first is of the other family",
      [v6(1), v4(1), v4(2), v4(3), v4(4), v6(2)],
      [v6(1), v4(1), v4(2), v4(3)],
      1_250,
    ],
    [
      "the first four when only the fourth is of the other family",
      [v4(1), v4(2), v4(3), v6(1), v4(4), v6(2)],
      [v4(1), v4(2), v4(3), v6(1)],
      1_250,
    ],
  ])("uses %s", async (_label, resolved, used, share) => {
    const { requests } = send({ lookup: async () => resolved });
    await flush();

    expect(requests).toHaveLength(1);
    expect(usedAddresses(requests)).toEqual([[null, used]]);
    expect(requests[0]).toHaveProperty("autoSelectFamilyAttemptTimeout", share);
  });

  it("uses the first four of 500 allowed addresses", async () => {
    const { requests } = send({ lookup: async () => fiveHundred });
    await flush();

    expect(usedAddresses(requests)).toEqual([
      [
        null,
        [
          { address: "10.0.0.0", family: 4 },
          { address: "10.0.0.1", family: 4 },
          { address: "10.0.0.2", family: 4 },
          { address: "10.0.0.3", family: 4 },
        ],
      ],
    ]);
    expect(requests[0]).toHaveProperty("autoSelectFamilyAttemptTimeout", 1_250);
  });

  it.each([
    ["11 ms for each of the four used", 44, 11],
    ["10 ms when a quarter is less", 36, 10],
  ])("gives %s of six addresses", async (_label, connectTimeoutMs, share) => {
    const { requests } = send({
      lookup: async () => [v4(1), v4(2), v4(3), v4(4), v4(5), v4(6)],
      limits: { connectTimeoutMs },
    });
    await flush();

    expect(requests[0]).toHaveProperty("autoSelectFamilyAttemptTimeout", share);
  });

  it.each<[string, LookupAddress[], string]>([
    ["the last of 500", fiveHundred, "10.0.1.249"],
    [
      "the fifth of six",
      [v4(1), v4(2), v4(3), v4(4), v4(5), v4(6)],
      "172.18.0.5",
    ],
    [
      "the second address of the other family",
      [v4(1), v4(2), v4(3), v4(4), v6(1), v6(2)],
      "fd00::2",
    ],
  ])(
    "refuses the request when %s is blocked, although it would not be used",
    async (_label, resolved, blocked) => {
      const { outcome, requests } = send({
        lookup: async () => resolved,
        isBlocked: (address) => address === blocked,
      });
      await flush();

      expect(outcome.error).toHaveProperty("code", "blocked-address");
      expect(requests).toHaveLength(0);
    },
  );
});

describe("sendOutbound: timeouts of the given limits", () => {
  it("a server that never answers fails at totalTimeoutMs and the socket is closed", async () => {
    const { outcome, sockets } = send({
      server: { neverAnswers: true },
      limits: { totalTimeoutMs: 50 },
    });
    await advance(49);
    expect(outcome.settled).toBe(false);
    await advance(1);

    expect(outcome.error).toHaveProperty("code", "timeout");
    expect(sockets).toHaveLength(1);
    expect(sockets[0]?.destroyed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a lookup that never answers fails at totalTimeoutMs without a request", async () => {
    const { outcome, requests } = send({
      lookup: neverAnswers,
      limits: { totalTimeoutMs: 50 },
    });
    await advance(49);
    expect(outcome.settled).toBe(false);
    await advance(1);

    expect(outcome.error).toHaveProperty("code", "timeout");
    expect(requests).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a host that does not accept the connection fails at connectTimeoutMs", async () => {
    const { outcome } = send({
      server: { neverConnects: true },
      limits: { connectTimeoutMs: 200 },
    });
    await advance(199);
    expect(outcome.settled).toBe(false);
    await advance(1);

    expect(outcome.error).toHaveProperty("code", "connect");
  });
});

describe("sendOutbound: the caller's signal", () => {
  it("an abort during the lookup rejects with the same error and sends nothing", async () => {
    const controller = new AbortController();
    const reason = new Error("stop");
    const { outcome, requests } = send({
      lookup: neverAnswers,
      signal: controller.signal,
    });
    await flush();
    expect(outcome.settled).toBe(false);
    controller.abort(reason);
    await flush();

    expect(outcome.error).toBe(reason);
    expect(requests).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a signal aborted beforehand rejects with the same error and sends nothing", async () => {
    const reason = new Error("stop");
    const { outcome, requests } = send({ signal: AbortSignal.abort(reason) });
    await flush();

    expect(outcome.error).toBe(reason);
    expect(requests).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("sendOutbound: abort listeners", () => {
  function spyOnAbortSignals() {
    const added = vi.spyOn(EventTarget.prototype, "addEventListener");
    return () =>
      added.mock.contexts.filter(
        (target, call) =>
          target instanceof AbortSignal &&
          added.mock.calls[call]?.[0] === "abort",
      ) as AbortSignal[];
  }

  function listenersLeftOn(signals: AbortSignal[]) {
    return signals.flatMap((signal) => getEventListeners(signal, "abort"));
  }

  it.each<[string, Send, object]>([
    ["success", { server: { status: 204 } }, { status: 204 }],
    [
      "a refused connection",
      { server: { failure: { phase: "connect", code: "ECONNREFUSED" } } },
      { code: "connect" },
    ],
    [
      "a DNS failure",
      { lookup: () => Promise.reject(new Error("ENOTFOUND")) },
      { code: "dns" },
    ],
    [
      "a blocked address",
      { isBlocked: () => true },
      { code: "blocked-address" },
    ],
    ["a timeout", { server: { neverAnswers: true } }, { code: "timeout" }],
    ["a timeout of the lookup", { lookup: neverAnswers }, { code: "timeout" }],
  ])(
    "none is left after %s, for three calls that share one signal",
    async (_case, options, expected) => {
      const abortSignals = spyOnAbortSignals();
      const { signal } = new AbortController();
      const calls = [1, 2, 3].map(() => send({ ...options, signal }));
      await advance(10_000);

      calls.forEach(({ outcome }) => {
        expect(outcome.value ?? outcome.error).toMatchObject(expected);
      });
      expect(abortSignals().length).toBeGreaterThan(0);
      expect(listenersLeftOn(abortSignals())).toHaveLength(0);
      expect(getEventListeners(signal, "abort")).toHaveLength(0);
    },
  );

  it("none is left after the caller's abort", async () => {
    const abortSignals = spyOnAbortSignals();
    const controller = new AbortController();
    const reason = new Error("stop");
    const { outcome } = send({
      server: { neverAnswers: true },
      signal: controller.signal,
    });
    await flush();
    controller.abort(reason);
    await advance(0);

    expect(outcome.error).toBe(reason);
    expect(abortSignals().length).toBeGreaterThan(0);
    expect(listenersLeftOn(abortSignals())).toHaveLength(0);
    expect(getEventListeners(controller.signal, "abort")).toHaveLength(0);
  });
});
