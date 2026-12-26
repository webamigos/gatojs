import type { LookupAddress } from "node:dns";
import { networkInterfaces } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { operatorAddressPolicy } from "../operator-policy";
import type { LookupAll } from "../resolve-host";
import { SafeFetchError } from "../safe-fetch-error";
import { sendOutbound } from "../transport";
import { startLocalServer, type LocalServer } from "./local-server";

const IPV4_LOOPBACK: LookupAddress = { address: "127.0.0.1", family: 4 };
const IPV6_LOOPBACK: LookupAddress = { address: "::1", family: 6 };
const METADATA: LookupAddress = { address: "169.254.169.254", family: 4 };

const machineHasIpv6Loopback = Object.values(networkInterfaces())
  .flat()
  .some((entry) => entry?.address === "::1");

const running: LocalServer[] = [];

async function serveOn(host: string): Promise<LocalServer> {
  const server = await startLocalServer((response) => response.end("ok"), host);
  running.push(server);
  return server;
}

function resolverOf(...addresses: LookupAddress[]) {
  return vi.fn<LookupAll>(async () => addresses);
}

function send(port: number, lookup: LookupAll, connectTimeoutMs = 5_000) {
  return sendOutbound(
    { url: new URL(`http://reports:${port}/x`), method: "GET", headers: {} },
    { connectTimeoutMs, totalTimeoutMs: 10_000, maxResponseBytes: 1_024 },
    operatorAddressPolicy(lookup),
  );
}

afterEach(async () => {
  await Promise.all(running.splice(0).map((server) => server.stop()));
});

describe("sendOutbound to a host with an IPv4 and an IPv6 address", () => {
  it("reaches a server that listens only on IPv4 when the IPv6 address comes first", async () => {
    const { port } = await serveOn("127.0.0.1");

    const { status } = await send(
      port,
      resolverOf(IPV6_LOOPBACK, IPV4_LOOPBACK),
    );

    expect(status).toBe(200);
  });

  it.skipIf(!machineHasIpv6Loopback)(
    "reaches a server that listens only on IPv6 when the IPv4 address comes first",
    async () => {
      const { port } = await serveOn("::1");

      const { status } = await send(
        port,
        resolverOf(IPV4_LOOPBACK, IPV6_LOOPBACK),
      );

      expect(status).toBe(200);
    },
  );

  it("asks the resolver once per request, also when the first address refuses", async () => {
    const { port } = await serveOn("127.0.0.1");
    const lookup = resolverOf(IPV6_LOOPBACK, IPV4_LOOPBACK);

    await send(port, lookup);
    expect(lookup).toHaveBeenCalledTimes(1);
    await send(port, lookup);
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["after", [IPV4_LOOPBACK, METADATA]],
    ["before", [METADATA, IPV4_LOOPBACK]],
  ])(
    "a blocked address %s an allowed one refuses the request without a connection",
    async (_order, addresses) => {
      const server = await serveOn("127.0.0.1");

      const failure = await send(server.port, resolverOf(...addresses)).catch(
        (error: unknown) => error,
      );

      expect(failure).toBeInstanceOf(SafeFetchError);
      expect(failure).toHaveProperty("code", "blocked-address");
      expect(server.connectionCount()).toBe(0);
    },
  );

  it("ends with connect before connectTimeoutMs when every address refuses", async () => {
    const closed = await startLocalServer((response) => response.end());
    await closed.stop();
    const startedAt = performance.now();

    const failure = await send(
      closed.port,
      resolverOf(IPV6_LOOPBACK, IPV4_LOOPBACK),
      5_000,
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(SafeFetchError);
    expect(failure).toHaveProperty("code", "connect");
    expect(performance.now() - startedAt).toBeLessThan(5_000);
  });
});
