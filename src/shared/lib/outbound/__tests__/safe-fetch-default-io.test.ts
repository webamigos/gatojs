import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { safeFetch } from "../safe-fetch";
import { advance, fakeHttps, flush, track, useFakeClock } from "./fake-https";
import { FakeResolver, type FakeZone } from "./fake-resolver";

const io = vi.hoisted(() => ({
  lookup: vi.fn<(host: string, options: object) => Promise<object[]>>(),
  createResolver: vi.fn<(options: unknown) => object>(),
  httpsRequest: vi.fn(),
  httpRequest: vi.fn(),
}));

vi.mock("node:dns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:dns")>();
  const lookup = (
    host: string,
    options: object,
    done: (error: Error | null, answers?: unknown) => void,
  ) => {
    io.lookup(host, options).then((answers) => done(null, answers), done);
  };
  const promises = {
    ...actual.promises,
    lookup: io.lookup,
    Resolver: class {
      constructor(options: unknown) {
        return io.createResolver(options);
      }
    },
  };
  return {
    ...actual,
    lookup,
    promises,
    default: { ...actual, lookup, promises },
  };
});

vi.mock("node:dns/promises", async () => {
  const { promises } = await import("node:dns");
  return { ...promises, default: promises };
});

vi.mock("node:https", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:https")>();
  return {
    ...actual,
    request: io.httpsRequest,
    default: { ...actual, request: io.httpsRequest },
  };
});

vi.mock("node:http", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:http")>();
  return {
    ...actual,
    request: io.httpRequest,
    default: { ...actual, request: io.httpRequest },
  };
});

const INIT = { method: "POST" as const, headers: {}, body: "{}" };

const HTTPS_URL = "https://hooks.example.com/in";

function resolverAnswers(zone: FakeZone): FakeResolver {
  const resolver = new FakeResolver(zone);
  io.createResolver.mockReturnValue(resolver);
  return resolver;
}

beforeEach(() => {
  useFakeClock();
  io.lookup.mockRejectedValue(new Error("unexpected system lookup"));
  io.createResolver.mockImplementation(() => {
    throw new Error("unexpected resolver");
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("safeFetch without injected io", () => {
  it.each<[string, FakeZone]>([
    [
      "a private IPv4 answer",
      { resolve4: ["10.0.0.5"], resolve6: { code: "ENODATA" } },
    ],
    [
      "a private IPv6 answer next to a public IPv4",
      { resolve4: ["93.184.216.34"], resolve6: ["fc00::1"] },
    ],
    [
      "a private IPv4 answer next to a public IPv6",
      { resolve4: ["10.0.0.5"], resolve6: ["2606:2800:220:1::1"] },
    ],
  ])("refuses %s of the DNS resolver", async (_case, zone) => {
    resolverAnswers(zone);
    const outcome = track(safeFetch(HTTPS_URL, INIT, {}));
    await flush();

    expect(outcome.error).toHaveProperty("code", "blocked-address");
    expect(io.lookup).not.toHaveBeenCalled();
    expect(io.httpsRequest).not.toHaveBeenCalled();
    expect(io.httpRequest).not.toHaveBeenCalled();
  });

  it("reports dns when neither family resolves", async () => {
    const resolver = resolverAnswers({
      resolve4: { code: "ENOTFOUND" },
      resolve6: { code: "ENOTFOUND" },
    });
    const outcome = track(safeFetch(HTTPS_URL, INIT, {}));
    await flush();

    expect(outcome.error).toHaveProperty("code", "dns");
    expect(resolver.questions).toHaveLength(2);
    expect(io.httpsRequest).not.toHaveBeenCalled();
  });

  it("sends an https URL through node:https", async () => {
    const fake = fakeHttps({ status: 204 });
    resolverAnswers({
      resolve4: ["93.184.215.14"],
      resolve6: { code: "ENODATA" },
    });
    io.httpsRequest.mockImplementation(fake.request);
    const outcome = track(safeFetch(HTTPS_URL, INIT, {}));
    await flush();

    expect(outcome.value?.status).toBe(204);
    expect(fake.connectedAddresses).toEqual(["93.184.215.14"]);
    expect(io.httpRequest).not.toHaveBeenCalled();
  });

  it("sends an allowed http URL through node:http, which accepts that protocol", async () => {
    const fake = fakeHttps({ status: 204, tls: false });
    resolverAnswers({
      resolve4: ["93.184.215.14"],
      resolve6: { code: "ENODATA" },
    });
    io.httpRequest.mockImplementation(fake.request);
    const outcome = track(
      safeFetch("http://hooks.example.com/in", INIT, { allowHttp: true }),
    );
    await flush();

    expect(outcome.value?.status).toBe(204);
    expect(fake.connectedAddresses).toEqual(["93.184.215.14"]);
    expect(io.httpsRequest).not.toHaveBeenCalled();
  });

  it.each([
    ["https://93.184.216.34/in", "93.184.216.34"],
    ["https://[2606:2800:220:1::1]/in", "2606:2800:220:1::1"],
  ])("sends %s to that address without DNS", async (url, address) => {
    const fake = fakeHttps({ status: 204 });
    io.httpsRequest.mockImplementation(fake.request);
    const outcome = track(safeFetch(url, INIT, {}));
    await flush();

    expect(outcome.error).toBeUndefined();
    expect(outcome.value?.status).toBe(204);
    expect(fake.connectedAddresses).toEqual([address]);
    expect(io.createResolver).not.toHaveBeenCalled();
    expect(io.lookup).not.toHaveBeenCalled();
  });

  it("allowPrivateNetworks resolves the host with the system lookup", async () => {
    const fake = fakeHttps({ status: 204 });
    io.lookup.mockResolvedValue([{ address: "10.0.0.5", family: 4 }]);
    io.httpsRequest.mockImplementation(fake.request);
    const outcome = track(
      safeFetch(HTTPS_URL, INIT, { allowPrivateNetworks: true }),
    );
    await flush();

    expect(outcome.value?.status).toBe(204);
    expect(fake.connectedAddresses).toEqual(["10.0.0.5"]);
    expect(io.lookup.mock.calls).toEqual([
      ["hooks.example.com", expect.objectContaining({ all: true })],
    ]);
    expect(io.createResolver).not.toHaveBeenCalled();
  });

  it("cancels DNS queries that never answer and fails with timeout at 15,000 ms", async () => {
    const resolver = resolverAnswers({ resolve4: "hangs", resolve6: "hangs" });
    const outcome = track(safeFetch(HTTPS_URL, INIT, {}));
    await advance(14_999);
    expect(outcome.settled).toBe(false);
    expect(resolver.cancelCalls).toBe(0);
    await advance(1);

    expect(outcome.error).toHaveProperty("code", "timeout");
    expect(resolver.cancelCalls).toBe(1);
    expect(io.httpsRequest).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels DNS queries on the caller's abort and rejects with its reason", async () => {
    const resolver = resolverAnswers({ resolve4: "hangs", resolve6: "hangs" });
    const controller = new AbortController();
    const reason = new Error("worker shutdown");
    const outcome = track(
      safeFetch(HTTPS_URL, { ...INIT, signal: controller.signal }, {}),
    );
    await flush();
    expect(outcome.settled).toBe(false);
    controller.abort(reason);
    await flush();

    expect(outcome.error).toBe(reason);
    expect(resolver.cancelCalls).toBe(1);
    expect(io.httpsRequest).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
