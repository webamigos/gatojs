import { describe, expect, it, vi } from "vitest";
import { SafeFetchError } from "../index";
import { operatorAddressPolicy } from "../operator-policy";
import type { LookupAll } from "../resolve-host";
import { sendOutbound } from "../transport";
import { fakeHttps } from "./fake-https";

const LIMITS = {
  connectTimeoutMs: 10_000,
  totalTimeoutMs: 10_000,
  maxResponseBytes: 1_048_576,
};

function answering(...addresses: string[]) {
  return vi.fn<LookupAll>(async () =>
    addresses.map((address) => ({
      address,
      family: address.includes(":") ? 6 : 4,
    })),
  );
}

function get(url: string, lookup: LookupAll) {
  const target = new URL(url);
  const fake = fakeHttps({ status: 204, tls: target.protocol === "https:" });
  const sent = sendOutbound(
    { url: target, method: "GET", headers: {} },
    LIMITS,
    operatorAddressPolicy(lookup),
    { request: fake.request },
  );
  return { ...fake, sent };
}

describe("operator policy: addresses that are reached", () => {
  it.each([
    ["http://reports:8000/x", "172.18.0.2"],
    ["http://reports:8000/x", "10.0.0.5"],
    ["http://reports:8000/x", "fd12::1"],
    ["http://localhost:8000/x", "127.0.0.1"],
    ["http://localhost:8000/x", "::1"],
    ["https://reports.example.com/x", "93.184.216.34"],
    ["https://reports.example.com/x", "2606:4700::1111"],
    ["https://reports.internal/x", "172.18.0.2"],
    ["https://localhost:8443/x", "127.0.0.1"],
  ])("%s with the answer %s is sent there", async (url, address) => {
    const { sent, connectedAddresses } = get(url, answering(address));

    await expect(sent).resolves.toHaveProperty("status", 204);
    expect(connectedAddresses).toEqual([address]);
  });

  it("https accepts a private and a public answer together", async () => {
    const { sent, connectedAddresses } = get(
      "https://reports.example.com/x",
      answering("172.18.0.2", "93.184.216.34"),
    );

    await expect(sent).resolves.toHaveProperty("status", 204);
    expect(connectedAddresses).toEqual(["172.18.0.2"]);
  });
});

describe("operator policy: addresses that are refused", () => {
  it.each([
    ["http://reports:8000/x", ["93.184.216.34"]],
    ["http://reports:8000/x", ["2606:4700::1111"]],
    ["http://reports:8000/x", ["172.18.0.2", "93.184.216.34"]],
    ["http://reports:8000/x", ["93.184.216.34", "172.18.0.2"]],
    ["http://reports:8000/x", ["169.254.169.254"]],
    ["https://reports.example.com/x", ["169.254.169.254"]],
    ["https://reports.example.com/x", ["93.184.216.34", "169.254.169.254"]],
    ["https://reports.example.com/x", ["169.254.169.254", "93.184.216.34"]],
    ["http://reports:8000/x", ["172.18.0.2", "169.254.169.254"]],
    ["http://reports:8000/x", ["100.100.100.200"]],
    ["https://reports.example.com/x", ["168.63.129.16"]],
    ["http://reports:8000/x", ["fd00:ec2::254"]],
    ["https://reports.example.com/x", ["fe80::1"]],
    ["http://reports:8000/x", ["0.0.0.0"]],
    ["https://reports.example.com/x", ["224.0.0.1"]],
    ["https://reports.example.com/x", ["240.0.0.1"]],
  ])("%s with the answers %j sends nothing", async (url, addresses) => {
    const { sent, requests } = get(url, answering(...addresses));

    const error: unknown = await sent.catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(SafeFetchError);
    expect(error).toHaveProperty("code", "blocked-address");
    expect(requests).toHaveLength(0);
  });
});

describe("operator policy: DNS rebinding", () => {
  it("resolves the host once and connects to the checked address", async () => {
    const lookup = answering("169.254.169.254").mockResolvedValueOnce([
      { address: "172.18.0.2", family: 4 },
    ]);
    const { sent, connectedAddresses } = get("http://reports:8000/x", lookup);

    await expect(sent).resolves.toHaveProperty("status", 204);
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup.mock.calls[0]?.[0]).toBe("reports");
    expect(connectedAddresses).toEqual(["172.18.0.2"]);
  });
});
