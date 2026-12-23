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
