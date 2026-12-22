import { createSocket } from "node:dgram";
import { once } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hostResolver } from "../resolve-host";
import { FakeResolver, type FakeZone } from "./fake-resolver";
import { flush, track } from "./fake-https";

const io = vi.hoisted(() => ({
  lookup: vi.fn<(host: string, options: object) => Promise<object[]>>(),
  createResolver: vi.fn<(options: unknown) => object>(),
}));

vi.mock("node:dns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:dns")>();
  const promises = {
    ...actual.promises,
    lookup: io.lookup,
    Resolver: class {
      constructor(options: unknown) {
        return io.createResolver(options);
      }
    },
  };
  return { ...actual, promises, default: { ...actual, promises } };
});

vi.mock("node:dns/promises", async () => {
  const { promises } = await import("node:dns");
  return { ...promises, default: promises };
});

const HOST = "hooks.example.com";
const V4_ANSWER = { address: "93.184.216.34", family: 4 };
const V6_ANSWER = { address: "2606:2800:220:1::1", family: 6 };

function resolverFor(zone: FakeZone) {
  const resolver = new FakeResolver(zone);
  const createResolver = vi.fn(() => resolver.asResolver());
  return { resolver, createResolver, lookup: hostResolver({}, createResolver) };
}

beforeEach(() => {
  io.lookup.mockRejectedValue(new Error("unexpected system lookup"));
  io.createResolver.mockImplementation(() => {
    throw new Error("unexpected default resolver");
  });
});

describe("hostResolver: public policy", () => {
  it("returns the IPv4 and the IPv6 answers of the host", async () => {
    const { lookup, resolver } = resolverFor({
      resolve4: ["93.184.216.34"],
      resolve6: ["2606:2800:220:1::1"],
    });

    await expect(lookup(HOST, { all: true })).resolves.toEqual([
      { address: "93.184.216.34", family: 4 },
      { address: "2606:2800:220:1::1", family: 6 },
    ]);
    expect(resolver.questions).toHaveLength(2);
    expect(io.lookup).not.toHaveBeenCalled();
  });

  it("returns every address of both families in the order of the answers", async () => {
    const { lookup } = resolverFor({
      resolve4: ["93.184.216.35", "93.184.216.34"],
      resolve6: ["2606:2800:220:1::2", "2606:2800:220:1::1"],
    });

    await expect(lookup(HOST, { all: true })).resolves.toEqual([
      { address: "93.184.216.35", family: 4 },
      { address: "93.184.216.34", family: 4 },
      { address: "2606:2800:220:1::2", family: 6 },
      { address: "2606:2800:220:1::1", family: 6 },
    ]);
  });

  it("asks for both families at once and lists IPv4 first when it answers last", async () => {
    let answerIpv4: (addresses: string[]) => void = () => undefined;
    const { lookup, resolver } = resolverFor({
      resolve4: new Promise((resolve) => {
        answerIpv4 = resolve;
      }),
      resolve6: ["2606:2800:220:1::1"],
    });
    const outcome = track(lookup(HOST, { all: true }));
    await flush();

    expect([...resolver.questions].sort()).toEqual([
      "A hooks.example.com",
      "AAAA hooks.example.com",
    ]);
    expect(outcome.settled).toBe(false);
    answerIpv4(["93.184.216.34"]);
    await flush();

    expect(outcome.value).toEqual([V4_ANSWER, V6_ANSWER]);
  });

  it.each<[string, FakeZone, object[]]>([
    [
      "a failed IPv6 query leaves the IPv4 answer",
      { resolve4: ["93.184.216.34"], resolve6: { code: "ENODATA" } },
      [V4_ANSWER],
    ],
    [
      "a failed IPv4 query leaves the IPv6 answer",
      { resolve4: { code: "ENODATA" }, resolve6: ["2606:2800:220:1::1"] },
      [V6_ANSWER],
    ],
    [
      "an IPv4 server failure leaves the IPv6 answer",
      { resolve4: { code: "ESERVFAIL" }, resolve6: ["2606:2800:220:1::1"] },
      [V6_ANSWER],
    ],
    [
      "an empty IPv6 answer leaves the IPv4 answer",
      { resolve4: ["93.184.216.34"], resolve6: [] },
      [V4_ANSWER],
    ],
  ])("%s", async (_case, zone, expected) => {
    const { lookup } = resolverFor(zone);

    await expect(lookup(HOST, { all: true })).resolves.toEqual(expected);
  });

  it.each<[string, FakeZone]>([
    [
      "both queries fail",
      { resolve4: { code: "ENOTFOUND" }, resolve6: { code: "ENOTFOUND" } },
    ],
    ["both answers are empty", { resolve4: [], resolve6: [] }],
    [
      "one query fails and the other answer is empty",
      { resolve4: { code: "ENODATA" }, resolve6: [] },
    ],
  ])("rejects when %s", async (_case, zone) => {
    const { lookup, createResolver } = resolverFor(zone);

    await expect(lookup(HOST, { all: true })).rejects.toBeInstanceOf(Error);
    expect(createResolver).toHaveBeenCalledTimes(1);
  });
});

describe("hostResolver: IP literals", () => {
  it.each([
    ["93.184.216.34", [{ address: "93.184.216.34", family: 4 }]],
    ["2606:2800:220:1::1", [{ address: "2606:2800:220:1::1", family: 6 }]],
  ])("%s answers itself without DNS", async (host, expected) => {
    const { lookup, createResolver } = resolverFor({
      host,
      resolve4: ["198.41.0.4"],
      resolve6: [],
    });

    await expect(lookup(host, { all: true })).resolves.toEqual(expected);
    expect(createResolver).not.toHaveBeenCalled();
    expect(io.lookup).not.toHaveBeenCalled();
  });
});

describe("hostResolver: allowPrivateNetworks", () => {
  it("asks the system lookup and never creates a resolver", async () => {
    io.lookup.mockResolvedValue([{ address: "10.0.0.5", family: 4 }]);
    const createResolver = vi.fn(() =>
      new FakeResolver({
        host: "crm.corp.example",
        resolve4: ["93.184.216.34"],
        resolve6: [],
      }).asResolver(),
    );
    const lookup = hostResolver({ allowPrivateNetworks: true }, createResolver);

    await expect(lookup("crm.corp.example", { all: true })).resolves.toEqual([
      { address: "10.0.0.5", family: 4 },
    ]);
    expect(io.lookup.mock.calls).toEqual([
      ["crm.corp.example", expect.objectContaining({ all: true })],
    ]);
    expect(createResolver).not.toHaveBeenCalled();
  });

  it("false keeps the resolver", async () => {
    const resolver = new FakeResolver({
      resolve4: ["93.184.216.34"],
      resolve6: [],
    });
    const lookup = hostResolver({ allowPrivateNetworks: false }, () =>
      resolver.asResolver(),
    );

    await expect(lookup(HOST, { all: true })).resolves.toEqual([V4_ANSWER]);
    expect(io.lookup).not.toHaveBeenCalled();
  });
});

describe("hostResolver: abort", () => {
  it("cancels the pending queries once", async () => {
    const controller = new AbortController();
    const { lookup, resolver } = resolverFor({
      resolve4: "hangs",
      resolve6: "hangs",
    });
    const outcome = track(
      lookup(HOST, { all: true, signal: controller.signal }),
    );
    await flush();
    expect(resolver.cancelCalls).toBe(0);
    expect(outcome.settled).toBe(false);
    controller.abort();
    await flush();

    expect(resolver.cancelCalls).toBe(1);
    expect(outcome.error).toBeInstanceOf(Error);
  });

  it("leaves the queries of another lookup alone", async () => {
    const controller = new AbortController();
    const first = new FakeResolver({ resolve4: "hangs", resolve6: "hangs" });
    const second = new FakeResolver({ resolve4: "hangs", resolve6: "hangs" });
    const createResolver = vi
      .fn(() => second.asResolver())
      .mockImplementationOnce(() => first.asResolver());
    const lookup = hostResolver({}, createResolver);
    const aborted = track(
      lookup(HOST, { all: true, signal: controller.signal }),
    );
    const waiting = track(
      lookup(HOST, { all: true, signal: new AbortController().signal }),
    );
    await flush();
    controller.abort();
    await flush();

    expect(aborted.settled).toBe(true);
    expect(waiting.settled).toBe(false);
    expect(first.cancelCalls).toBe(1);
    expect(second.cancelCalls).toBe(0);
  });

  it("frees a real resolver whose server never answers", async () => {
    const { Resolver } =
      await vi.importActual<typeof import("node:dns/promises")>(
        "node:dns/promises",
      );
    const silentServer = createSocket("udp4");
    silentServer.bind(0, "127.0.0.1");
    await once(silentServer, "listening");
    const { port } = silentServer.address();
    const controller = new AbortController();
    const lookup = hostResolver({}, () => {
      const resolver = new Resolver({ timeout: 60_000, tries: 1 });
      resolver.setServers([`127.0.0.1:${port}`]);
      return resolver;
    });

    try {
      const outcome = track(
        lookup(HOST, { all: true, signal: controller.signal }),
      );
      await once(silentServer, "message");
      expect(outcome.settled).toBe(false);
      controller.abort();

      await vi.waitFor(() => expect(outcome.settled).toBe(true), 2_000);
      expect(outcome.error).toBeInstanceOf(Error);
    } finally {
      silentServer.close();
    }
  });
});

describe("hostResolver: default resolver", () => {
  it("gives every query 2,000 ms and two tries", async () => {
    vi.resetModules();
    const fresh = await import("../resolve-host");
    io.createResolver.mockImplementation(
      () =>
        new FakeResolver({
          resolve4: ["93.184.216.34"],
          resolve6: ["2606:2800:220:1::1"],
        }),
    );

    await expect(fresh.hostResolver({})(HOST, { all: true })).resolves.toEqual([
      V4_ANSWER,
      V6_ANSWER,
    ]);
    expect(io.createResolver.mock.calls).toEqual([
      [{ timeout: 2_000, tries: 2 }],
    ]);
  });

  it("is new for every lookup", async () => {
    io.createResolver.mockImplementation(
      () => new FakeResolver({ resolve4: ["93.184.216.34"], resolve6: [] }),
    );
    const lookup = hostResolver({});
    await lookup(HOST, { all: true });
    await lookup(HOST, { all: true });

    expect(io.createResolver).toHaveBeenCalledTimes(2);
  });
});
