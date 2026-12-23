import { describe, expect, it, vi } from "vitest";
import { operatorAddressPolicy } from "../operator-policy";
import { sendOutbound } from "../transport";
import { fakeHttps } from "./fake-https";

const dnsIo = vi.hoisted(() => ({
  lookup: vi.fn<(host: string, options: object) => Promise<object[]>>(),
  createResolver: vi.fn(),
}));

vi.mock("node:dns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:dns")>();
  const lookup = (
    host: string,
    options: object,
    done: (error: Error | null, answers?: unknown) => void,
  ) => {
    dnsIo.lookup(host, options).then((answers) => done(null, answers), done);
  };
  class Resolver {
    constructor() {
      dnsIo.createResolver();
    }
  }
  const promises = { ...actual.promises, lookup: dnsIo.lookup, Resolver };
  return {
    ...actual,
    lookup,
    promises,
    Resolver,
    default: { ...actual, lookup, promises, Resolver },
  };
});

vi.mock("node:dns/promises", async () => {
  const { promises } = await import("node:dns");
  return { ...promises, default: promises };
});

describe("operatorAddressPolicy without a lookup", () => {
  it("asks the system for every address, IPv4 first, and creates no DNS resolver", async () => {
    dnsIo.lookup.mockResolvedValue([
      { address: "127.0.0.1", family: 4 },
      { address: "::1", family: 6 },
    ]);
    const fake = fakeHttps({ status: 204, tls: false });

    const answer = await sendOutbound(
      { url: new URL("http://localhost:8000/x"), method: "GET", headers: {} },
      {
        connectTimeoutMs: 10_000,
        totalTimeoutMs: 10_000,
        maxResponseBytes: 1_024,
      },
      operatorAddressPolicy(),
      { request: fake.request },
    );

    expect(answer.status).toBe(204);
    expect(fake.connectedAddresses).toEqual(["127.0.0.1"]);
    expect(dnsIo.lookup.mock.calls).toEqual([
      ["localhost", { all: true, order: "ipv4first" }],
    ]);
    expect(dnsIo.createResolver).not.toHaveBeenCalled();
  });

  it("reports dns when the system lookup fails", async () => {
    dnsIo.lookup.mockRejectedValue(new Error("getaddrinfo ENOTFOUND"));
    const fake = fakeHttps({ status: 204, tls: false });

    await expect(
      sendOutbound(
        { url: new URL("http://reports:8000/x"), method: "GET", headers: {} },
        {
          connectTimeoutMs: 10_000,
          totalTimeoutMs: 10_000,
          maxResponseBytes: 1_024,
        },
        operatorAddressPolicy(),
        { request: fake.request },
      ),
    ).rejects.toHaveProperty("code", "dns");
    expect(fake.requests).toHaveLength(0);
  });
});
