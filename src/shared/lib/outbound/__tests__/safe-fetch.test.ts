import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OutboundPolicy } from "../policy";
import { safeFetch, SafeFetchError } from "../safe-fetch";
import {
  advance,
  fakeHttps,
  flush,
  track,
  useFakeClock,
  type FakeServer,
} from "./fake-https";

const URL_UNDER_TEST = "https://hooks.example.com/in";
const PUBLIC_V4 = { address: "93.184.215.14", family: 4 };
const OTHER_PUBLIC_V4 = { address: "93.184.215.15", family: 4 };
const PUBLIC_V6 = { address: "2606:4700::1111", family: 6 };

type Answer = { address: string; family: number };

function lookupReturning(...answers: Answer[]) {
  return vi.fn<(hostname: string, options: object) => Promise<Answer[]>>(
    async () => answers,
  );
}

function post(body = '{"id":1}') {
  return {
    method: "POST" as const,
    headers: { "content-type": "application/json", "webhook-id": "msg-1" },
    body,
  };
}

interface Send {
  url?: string;
  server?: FakeServer;
  lookup?: ReturnType<typeof lookupReturning>;
  policy?: OutboundPolicy;
  signal?: AbortSignal;
  body?: string;
  headers?: Record<string, string>;
}

function send({
  url = URL_UNDER_TEST,
  server,
  lookup = lookupReturning(PUBLIC_V4),
  policy = {},
  signal,
  body,
  headers = {},
}: Send = {}) {
  const init = post(body);
  const fake = fakeHttps(server);
  const outcome = track(
    safeFetch(
      url,
      {
        ...init,
        headers: { ...init.headers, ...headers },
        ...(signal === undefined ? {} : { signal }),
      },
      policy,
      { lookup, request: fake.request },
    ),
  );
  return { ...fake, lookup, outcome };
}

function expectFailure(outcome: { settled: boolean; error?: unknown }) {
  expect(outcome.settled).toBe(true);
  expect(outcome.error).toBeInstanceOf(SafeFetchError);
  expect(outcome.error).toBeInstanceOf(Error);
  expect(outcome.error).toHaveProperty("name", "SafeFetchError");
}

beforeEach(() => {
  useFakeClock();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("safeFetch: a delivered request", () => {
  it("returns the status, headers, body and duration", async () => {
    const { outcome } = send({
      server: {
        answerAfterMs: 120,
        status: 429,
        headers: { "Retry-After": "120" },
        body: ["slow down"],
      },
    });
    await advance(120);

    expect(outcome.error).toBeUndefined();
    expect(outcome.value?.status).toBe(429);
    expect(outcome.value?.headers["retry-after"]).toBe("120");
    expect(outcome.value?.bodySnippet).toBe("slow down");
    expect(outcome.value?.durationMs).toBe(120);
  });

  it("sends one POST with the path, query, headers and body it was given", async () => {
    const { outcome, requests, sentText } = send({
      url: "https://hooks.example.com/in/a?b=1&c=2",
      body: '{"name":"Zażółć"}',
      server: { status: 204 },
    });
    await flush();

    expect(outcome.value?.status).toBe(204);
    expect(outcome.value?.bodySnippet).toBe("");
    expect(requests).toHaveLength(1);
    expect(sentText()).toMatch(/^POST \/in\/a\?b=1&c=2 HTTP\/1\.1\r\n/);
    expect(sentText()).toMatch(/\r\ncontent-type: application\/json\r\n/i);
    expect(sentText()).toMatch(/\r\nwebhook-id: msg-1\r\n/i);
    expect(sentText()).toContain('{"name":"Zażółć"}');
  });

  it("keeps the TLS server name and certificate check of the host name", async () => {
    const { requests } = send();
    await flush();

    const [options] = requests;
    expect(options.servername ?? options.hostname ?? options.host).toBe(
      "hooks.example.com",
    );
    expect(options.rejectUnauthorized).not.toBe(false);
  });

  it("requires a valid certificate even when the process turns the check off", async () => {
    vi.stubEnv("NODE_TLS_REJECT_UNAUTHORIZED", "0");
    const { requests } = send();
    await flush();

    expect(requests).toHaveLength(1);
    expect(requests[0]).toHaveProperty("rejectUnauthorized", true);
  });

  it("sends the Host header and TLS server name without a trailing dot", async () => {
    const { outcome, requests, sentText } = send({
      url: "https://hooks.example.com./in",
      server: { status: 204 },
    });
    await flush();

    expect(outcome.value?.status).toBe(204);
    expect(sentText()).toMatch(/\r\nhost: hooks\.example\.com\r\n/i);
    const [options] = requests;
    expect(options.servername ?? options.hostname ?? options.host).toBe(
      "hooks.example.com",
    );
  });

  it("sends plain http when the policy allows it, without waiting for TLS", async () => {
    const { outcome } = send({
      url: "http://hooks.example.com/in",
      policy: { allowHttp: true },
      server: { tls: false, answerAfterMs: 6_000, status: 204 },
    });
    await advance(6_000);

    expect(outcome.error).toBeUndefined();
    expect(outcome.value?.status).toBe(204);
  });

  it("measures the duration from its own start, not from the clock's", async () => {
    await advance(1_000);
    const { outcome } = send({ server: { answerAfterMs: 120 } });
    await advance(120);

    expect(outcome.value?.durationMs).toBe(120);
  });

  it("leaves no timer behind", async () => {
    const { outcome } = send({ server: { status: 204 } });
    await flush();

    expect(outcome.value?.status).toBe(204);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("safeFetch: the URL check comes first", () => {
  it.each<[string, string, OutboundPolicy]>([
    ["http without allowHttp", "http://hooks.example.com/in", {}],
    ["a loopback literal", "https://127.0.0.1/in", {}],
    ["a metadata literal", "https://169.254.169.254/in", {}],
    [
      "a metadata literal with every switch on",
      "http://169.254.169.254/in",
      { allowHttp: true, allowPrivateNetworks: true },
    ],
    ["localhost", "https://localhost/in", {}],
    ["a refused port", "https://hooks.example.com:22/in", {}],
    ["an empty allow list", URL_UNDER_TEST, { allowedHosts: [] }],
    [
      "a host outside the allow list",
      URL_UNDER_TEST,
      { allowedHosts: ["*.partner.example"] },
    ],
    ["text that is not a URL", "not a url", {}],
  ])("%s is refused before any lookup", async (_case, url, policy) => {
    const { outcome, lookup, requests } = send({ url, policy });
    await flush();

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "blocked-address");
    expect(lookup).not.toHaveBeenCalled();
    expect(requests).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("SafeFetchError: cause", () => {
  it.each([
    ["port", "https://hooks.example.com:22/in"],
    ["scheme", "http://hooks.example.com/in"],
    ["host", "https://localhost/in"],
    ["invalid-url", "not a url"],
  ])("carries the problem %s of a refused URL", async (problem, url) => {
    const { outcome } = send({ url });
    await flush();

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "blocked-address");
    expect(outcome.error).toHaveProperty("cause", problem);
  });

  it("carries the original Node error of a failed connection", async () => {
    const { outcome, sockets } = send({
      server: { failure: { phase: "connect", code: "ECONNREFUSED" } },
    });
    await flush();

    expectFailure(outcome);
    const { cause } = outcome.error as SafeFetchError;
    expect(cause).toBeInstanceOf(Error);
    expect(cause).toHaveProperty("code", "ECONNREFUSED");
    expect(cause).toBe(sockets[0].errored);
  });
});

describe("safeFetch: DNS answers", () => {
  it("asks for every address of the host, once", async () => {
    const { lookup, outcome } = send();
    await flush();

    expect(outcome.value?.status).toBe(200);
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledWith(
      "hooks.example.com",
      expect.objectContaining({ all: true }),
    );
  });

  it.each<[string, Answer[]]>([
    [
      "a private address after a public one",
      [PUBLIC_V4, { address: "10.0.0.5", family: 4 }],
    ],
    [
      "a private address before a public one",
      [{ address: "10.0.0.5", family: 4 }, PUBLIC_V4],
    ],
    [
      "a loopback address between public ones",
      [PUBLIC_V4, { address: "127.0.0.1", family: 4 }, OTHER_PUBLIC_V4],
    ],
    ["only metadata", [{ address: "169.254.169.254", family: 4 }]],
    [
      "an IPv6 loopback next to a public IPv4",
      [PUBLIC_V4, { address: "::1", family: 6 }],
    ],
    ["mapped metadata", [{ address: "::ffff:a9fe:a9fe", family: 6 }]],
    ["an unparsable address", [{ address: "not-an-address", family: 4 }]],
  ])("%s refuses the send without a request", async (_case, answers) => {
    const { outcome, requests } = send({
      lookup: lookupReturning(...answers),
    });
    await flush();

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "blocked-address");
    expect(requests).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("allowPrivateNetworks reaches a private address", async () => {
    const { outcome, connectedAddresses } = send({
      policy: { allowPrivateNetworks: true },
      lookup: lookupReturning({ address: "10.0.0.5", family: 4 }),
      server: { status: 204 },
    });
    await flush();

    expect(outcome.value?.status).toBe(204);
    expect(connectedAddresses).toEqual(["10.0.0.5"]);
  });

  it.each([
    [{ address: "169.254.169.254", family: 4 }],
    [{ address: "127.0.0.1", family: 4 }],
    [{ address: "::1", family: 6 }],
  ])("allowPrivateNetworks still refuses %o", async (answer) => {
    const { outcome, requests } = send({
      policy: { allowPrivateNetworks: true, allowHttp: true },
      lookup: lookupReturning(answer),
    });
    await flush();

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "blocked-address");
    expect(requests).toHaveLength(0);
  });

  it.each([
    [{ address: "fd00:ec2::254", family: 6 }],
    [{ address: "100.100.100.200", family: 4 }],
    [{ address: "168.63.129.16", family: 4 }],
  ])("allowPrivateNetworks refuses the cloud address %o", async (answer) => {
    const { outcome, requests } = send({
      policy: { allowPrivateNetworks: true },
      lookup: lookupReturning(answer),
    });
    await flush();

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "blocked-address");
    expect(requests).toHaveLength(0);
  });

  it("an IPv6 literal is resolved without its brackets", async () => {
    const lookup = lookupReturning();
    lookup.mockImplementation(async (hostname) => {
      if (hostname !== "2606:4700::1111") {
        throw new Error("getaddrinfo ENOTFOUND");
      }
      return [PUBLIC_V6];
    });
    const { outcome, connectedAddresses } = send({
      url: "https://[2606:4700::1111]/in",
      lookup,
      server: { status: 204 },
    });
    await flush();

    expect(outcome.error).toBeUndefined();
    expect(outcome.value?.status).toBe(204);
    expect(connectedAddresses).toEqual(["2606:4700::1111"]);
  });

  it("an allow list entry does not lift the address check", async () => {
    const { outcome, requests } = send({
      policy: { allowedHosts: ["hooks.example.com"] },
      lookup: lookupReturning({ address: "10.0.0.5", family: 4 }),
    });
    await flush();

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "blocked-address");
    expect(requests).toHaveLength(0);
  });

  it("an empty answer refuses the send without a request", async () => {
    const { outcome, requests } = send({ lookup: lookupReturning() });
    await flush();

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "dns");
    expect(requests).toHaveLength(0);
  });

  it("a DNS error has the code dns", async () => {
    const lookup = lookupReturning();
    lookup.mockRejectedValue(
      Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" }),
    );
    const { outcome, requests } = send({ lookup });
    await flush();

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "dns");
    expect(requests).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("safeFetch: DNS rebinding", () => {
  function rebindingLookup() {
    return lookupReturning({
      address: "127.0.0.1",
      family: 4,
    }).mockResolvedValueOnce([PUBLIC_V4]);
  }

  it("connects to the checked address with a single lookup", async () => {
    const { lookup, connectedAddresses, outcome, sentText } = send({
      lookup: rebindingLookup(),
    });
    await flush();

    expect(outcome.value?.status).toBe(200);
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(connectedAddresses).toEqual(["93.184.215.14"]);
    expect(sentText()).toMatch(/\r\nhost: hooks\.example\.com\r\n/i);
  });

  it("the lookup option answers both forms Node asks for with the checked address", async () => {
    const { lookup, requests } = send({ lookup: rebindingLookup() });
    await flush();
    const pinned = requests[0].lookup as unknown as (
      hostname: string,
      options: object,
      callback: (...answer: unknown[]) => void,
    ) => void;
    const single = vi.fn();
    const every = vi.fn();
    pinned("hooks.example.com", {}, single);
    pinned("hooks.example.com", { all: true }, every);
    await flush();

    expect(single.mock.calls).toEqual([[null, "93.184.215.14", 4]]);
    expect(every.mock.calls[0][0]).toBeNull();
    expect(every.mock.calls[0][1]).toEqual([
      { address: "93.184.215.14", family: 4 },
    ]);
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it("two public answers are both offered to Node in their order, the first one first", async () => {
    const { connectedAddresses, requests } = send({
      lookup: lookupReturning(PUBLIC_V4, OTHER_PUBLIC_V4),
    });
    await flush();
    const every = vi.fn();
    (requests[0].lookup as unknown as (...args: unknown[]) => void)(
      "hooks.example.com",
      { all: true },
      every,
    );
    await flush();

    expect(connectedAddresses).toEqual(["93.184.215.14"]);
    expect(every.mock.calls[0][1]).toEqual([
      { address: "93.184.215.14", family: 4 },
      { address: "93.184.215.15", family: 4 },
    ]);
  });

  it("a public IPv6 answer connects over IPv6", async () => {
    const { connectedAddresses, outcome, requests } = send({
      lookup: lookupReturning(PUBLIC_V6),
    });
    await flush();
    const single = vi.fn();
    (requests[0].lookup as unknown as (...args: unknown[]) => void)(
      "hooks.example.com",
      {},
      single,
    );
    await flush();

    expect(outcome.value?.status).toBe(200);
    expect(connectedAddresses).toEqual(["2606:4700::1111"]);
    expect(single.mock.calls).toEqual([[null, "2606:4700::1111", 6]]);
  });

  it("every send resolves the host again", async () => {
    const lookup = rebindingLookup();
    const first = send({ lookup });
    await flush();
    const second = send({ lookup });
    await flush();

    expect(first.outcome.value?.status).toBe(200);
    expectFailure(second.outcome);
    expect(second.outcome.error).toHaveProperty("code", "blocked-address");
    expect(second.requests).toHaveLength(0);
  });
});

describe("safeFetch: redirects", () => {
  it.each([301, 302, 303, 307, 308])(
    "%i is returned, not followed",
    async (status) => {
      const { outcome, lookup, requests } = send({
        server: { status, headers: { Location: "http://169.254.169.254/" } },
      });
      await advance(15_000);

      expect(outcome.error).toBeUndefined();
      expect(outcome.value?.status).toBe(status);
      expect(requests).toHaveLength(1);
      expect(lookup).toHaveBeenCalledTimes(1);
    },
  );
});

describe("safeFetch: connection errors", () => {
  it.each(["ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH"])(
    "%s has the code connect",
    async (code) => {
      const { outcome } = send({
        server: { failure: { phase: "connect", code } },
      });
      await flush();

      expectFailure(outcome);
      expect(outcome.error).toHaveProperty("code", "connect");
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("a connection reset before the answer has the code connect", async () => {
    const { outcome } = send({
      server: { failure: { phase: "waiting", code: "ECONNRESET" } },
    });
    await flush();

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "connect");
  });

  it.each([
    "CERT_HAS_EXPIRED",
    "DEPTH_ZERO_SELF_SIGNED_CERT",
    "SELF_SIGNED_CERT_IN_CHAIN",
    "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
    "ERR_TLS_CERT_ALTNAME_INVALID",
    "ERR_SSL_WRONG_VERSION_NUMBER",
  ])("%s has the code tls", async (code) => {
    const { outcome } = send({
      server: { failure: { phase: "handshake", code } },
    });
    await flush();

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "tls");
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("safeFetch: protocol switch", () => {
  it.each<[string, Record<string, string>]>([
    ["with upgrade headers", { Connection: "Upgrade", Upgrade: "websocket" }],
    ["without upgrade headers", {}],
  ])("a 101 answer %s fails at once", async (_case, headers) => {
    const { outcome, sockets } = send({
      server: { status: 101, headers, neverEnds: true },
    });
    await flush();

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "connect");
    expect(sockets).toHaveLength(1);
    expect(sockets[0].destroyed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("safeFetch: a request that cannot be built", () => {
  it("a line break in a header value has the code connect and sends nothing", async () => {
    const { outcome, sockets, connectedAddresses } = send({
      headers: { "x-note": "a\nb" },
    });
    await flush();

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "connect");
    const { cause } = outcome.error as SafeFetchError;
    expect(cause).toBeInstanceOf(TypeError);
    expect(cause).toHaveProperty("code", "ERR_INVALID_CHAR");
    expect(sockets).toHaveLength(0);
    expect(connectedAddresses).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("safeFetch: connection lost in the body", () => {
  it.each<[string, FakeServer]>([
    [
      "a reset after the first bytes",
      { body: ["part"], failure: { phase: "body", code: "ECONNRESET" } },
    ],
    [
      "an end before the announced length",
      { body: ["part"], headers: { "Content-Length": "100" } },
    ],
  ])("%s has the code connect", async (_case, server) => {
    const { outcome } = send({ server });
    await flush();

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "connect");
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("safeFetch: connect timeout", () => {
  it("a host that does not accept the connection fails at 5,000 ms", async () => {
    const { outcome, sockets } = send({ server: { neverConnects: true } });
    await advance(4_999);
    expect(outcome.settled).toBe(false);
    await advance(1);

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "connect");
    expect(sockets).toHaveLength(1);
    expect(sockets[0].destroyed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a connection made at 4,999 ms is used, and the answer may come later", async () => {
    const { outcome } = send({
      server: { connectAfterMs: 4_999, answerAfterMs: 6_000, status: 204 },
    });
    await advance(4_999);
    await advance(6_000);

    expect(outcome.error).toBeUndefined();
    expect(outcome.value?.status).toBe(204);
  });
});

describe("safeFetch: total timeout", () => {
  it("a server that does not answer fails at 15,000 ms", async () => {
    const { outcome, sockets } = send({ server: { neverAnswers: true } });
    await advance(14_999);
    expect(outcome.settled).toBe(false);
    await advance(1);

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "timeout");
    expect(sockets).toHaveLength(1);
    expect(sockets[0].destroyed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("an answer at 14,999 ms is accepted", async () => {
    const { outcome } = send({
      server: { answerAfterMs: 14_999, status: 204 },
    });
    await advance(14_999);

    expect(outcome.error).toBeUndefined();
    expect(outcome.value?.status).toBe(204);
  });

  it("a body that drips one byte a second fails at 15,000 ms", async () => {
    const { outcome, sockets } = send({
      server: { body: Array(60).fill("x") as string[], chunkEveryMs: 1_000 },
    });
    await advance(14_999);
    expect(outcome.settled).toBe(false);
    await advance(1);

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "timeout");
    expect(sockets[0].destroyed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("the time spent on the DNS lookup counts", async () => {
    const lookup = lookupReturning();
    lookup.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve([PUBLIC_V4]), 4_000);
        }),
    );
    const { outcome } = send({ lookup, server: { neverAnswers: true } });
    await advance(4_000);
    await advance(10_999);
    expect(outcome.settled).toBe(false);
    await advance(1);

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "timeout");
  });

  it("a DNS answer after 6,000 ms is not cut off by the connect timeout", async () => {
    const lookup = lookupReturning();
    lookup.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve([PUBLIC_V4]), 6_000);
        }),
    );
    const { outcome } = send({ lookup, server: { status: 204 } });
    await advance(6_000);

    expect(outcome.error).toBeUndefined();
    expect(outcome.value?.status).toBe(204);
  });

  it("a DNS answer after the timeout starts no request", async () => {
    const lookup = lookupReturning();
    lookup.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve([PUBLIC_V4]), 16_000);
        }),
    );
    const { outcome, requests } = send({ lookup });
    await advance(16_000);

    expectFailure(outcome);
    expect(requests).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a DNS lookup that never answers fails at 15,000 ms without a request", async () => {
    const lookup = lookupReturning();
    lookup.mockImplementation(() => new Promise(() => undefined));
    const { outcome, requests } = send({ lookup });
    await advance(14_999);
    expect(outcome.settled).toBe(false);
    await advance(1);

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "timeout");
    expect(requests).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("safeFetch: response size", () => {
  it("a body of 65,536 bytes is accepted", async () => {
    const { outcome } = send({
      server: { body: ["a".repeat(65_535), "b"] },
    });
    await flush();

    expect(outcome.error).toBeUndefined();
    expect(outcome.value?.status).toBe(200);
  });

  it.each<[string, FakeServer]>([
    ["65,537 bytes in two chunks", { body: ["a".repeat(65_536), "b"] }],
    ["70,000 bytes in one chunk", { body: ["a".repeat(70_000)] }],
    [
      "70,000 bytes with a content length",
      {
        body: ["a".repeat(70_000)],
        headers: { "Content-Length": "70000" },
      },
    ],
    ["90,000 bytes in 30,000 characters", { body: ["€".repeat(30_000)] }],
  ])("a body of %s is too large", async (_case, server) => {
    const { outcome, sockets } = send({ server });
    await flush();

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "response-too-large");
    expect(sockets[0].destroyed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("an endless body is cut off at the limit, before the timeout", async () => {
    const { outcome, sockets } = send({
      server: { body: ["a".repeat(65_537)], neverEnds: true },
    });
    await flush();

    expectFailure(outcome);
    expect(outcome.error).toHaveProperty("code", "response-too-large");
    expect(sockets[0].destroyed).toBe(true);
  });
});

describe("safeFetch: body snippet", () => {
  it("a body of 2,000 characters keeps the first 1,024", async () => {
    const { outcome } = send({
      server: { body: ["a".repeat(1_024), "b".repeat(976)] },
    });
    await flush();

    expect(outcome.value?.bodySnippet).toHaveLength(1_024);
    expect(outcome.value?.bodySnippet).toMatch(/^a{1024}$/);
  });

  it("a body of exactly 1,024 characters is kept whole", async () => {
    const { outcome } = send({
      server: { body: ["a".repeat(1_023), "b"] },
    });
    await flush();

    expect(outcome.value?.bodySnippet).toMatch(/^a{1023}b$/);
  });

  it("the limit counts characters, not bytes", async () => {
    const { outcome } = send({ server: { body: ["€".repeat(1_025)] } });
    await flush();

    expect(outcome.value?.bodySnippet).toMatch(/^€{1024}$/);
  });

  it("a character split between two chunks is decoded", async () => {
    const { outcome } = send({
      server: {
        body: [Buffer.from([0x61, 0xe2, 0x82]), Buffer.from([0xac, 0x62])],
      },
    });
    await flush();

    expect(outcome.value?.bodySnippet).toBe("a€b");
  });
});

describe("safeFetch: signal", () => {
  function hangingLookup() {
    const lookup = lookupReturning();
    lookup.mockImplementation(() => new Promise(() => undefined));
    const signalOfLookup = () =>
      (lookup.mock.calls[0][1] as { signal?: AbortSignal }).signal;
    return { lookup, signalOfLookup };
  }

  it("the lookup is told to stop at the total timeout", async () => {
    const { lookup, signalOfLookup } = hangingLookup();
    send({ lookup });
    await advance(14_999);
    expect(signalOfLookup()?.aborted).toBe(false);
    await advance(1);

    expect(signalOfLookup()?.aborted).toBe(true);
  });

  it("the lookup is told to stop when the caller aborts", async () => {
    const { lookup, signalOfLookup } = hangingLookup();
    const controller = new AbortController();
    send({ lookup, signal: controller.signal });
    await flush();
    expect(signalOfLookup()?.aborted).toBe(false);
    controller.abort(new Error("worker shutdown"));
    await flush();

    expect(signalOfLookup()?.aborted).toBe(true);
  });

  it("an abort while waiting rejects and closes the connection", async () => {
    const controller = new AbortController();
    const { outcome, sockets } = send({
      signal: controller.signal,
      server: { neverAnswers: true },
    });
    await advance(1_000);
    expect(outcome.settled).toBe(false);
    const reason = new Error("worker shutdown");
    controller.abort(reason);
    await flush();

    expect(outcome.settled).toBe(true);
    expect(outcome.error).toBe(reason);
    expect(sockets).toHaveLength(1);
    expect(sockets[0].destroyed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a signal aborted beforehand rejects without connecting", async () => {
    const reason = new Error("worker shutdown");
    const { outcome, connectedAddresses } = send({
      signal: AbortSignal.abort(reason),
    });
    await flush();

    expect(outcome.settled).toBe(true);
    expect(outcome.error).toBe(reason);
    expect(connectedAddresses).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a signal aborted beforehand rejects at once and makes no lookup", async () => {
    const reason = new Error("worker shutdown");
    const lookup = lookupReturning();
    lookup.mockImplementation(() => new Promise(() => undefined));
    const { outcome, requests } = send({
      lookup,
      signal: AbortSignal.abort(reason),
    });
    await flush();

    expect(outcome.settled).toBe(true);
    expect(outcome.error).toBe(reason);
    expect(lookup).not.toHaveBeenCalled();
    expect(requests).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("an abort during the DNS lookup rejects and starts no request", async () => {
    const reason = new Error("worker shutdown");
    const controller = new AbortController();
    const lookup = lookupReturning();
    lookup.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve([PUBLIC_V4]), 2_000);
        }),
    );
    const { outcome, requests } = send({ lookup, signal: controller.signal });
    await advance(1_000);
    controller.abort(reason);
    await flush();
    expect(outcome.error).toBe(reason);
    await advance(1_000);

    expect(requests).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("an abort in the middle of the body rejects with its reason", async () => {
    const reason = new Error("worker shutdown");
    const controller = new AbortController();
    const { outcome, sockets } = send({
      signal: controller.signal,
      server: { body: ["part"], neverEnds: true },
    });
    await flush();
    expect(outcome.settled).toBe(false);
    controller.abort(reason);
    await flush();

    expect(outcome.error).toBe(reason);
    expect(sockets[0].destroyed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
