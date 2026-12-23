import { describe, expect, it, vi } from "vitest";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import { checkOutboundUrl } from "../check-url";
import * as outbound from "../index";
import { outboundPolicy, type OutboundPolicy } from "../policy";
import { safeFetch } from "../safe-fetch";
import { fakeHttps } from "./fake-https";

const POLICY_CARRYING_LOOPBACK = {
  allowPrivateNetworks: true,
  allowLoopback: true,
} as OutboundPolicy;

describe("outboundPolicy: unknown keys of security.outbound", () => {
  it("drops them and keeps the known ones", () => {
    const config = {
      security: {
        outbound: {
          allowedHosts: ["hooks.example.com"],
          allowPrivateNetworks: true,
          allowLoopback: true,
          somethingElse: "x",
        },
      },
    } as unknown as GatoConfig;

    const policy = outboundPolicy(config, "local");

    expect(policy).not.toHaveProperty("allowLoopback");
    expect(policy).not.toHaveProperty("somethingElse");
    expect(policy).toEqual({
      allowedHosts: ["hooks.example.com"],
      allowPrivateNetworks: true,
      allowHttp: true,
    });
  });
});

describe("a policy object that carries allowLoopback", () => {
  it.each(["127.0.0.1", "::1"])(
    "safeFetch still refuses a host that resolves to %s",
    async (address) => {
      const fake = fakeHttps({ status: 204 });
      const lookup = vi.fn(async () => [{ address, family: 4 }]);

      await expect(
        safeFetch(
          "https://hooks.example.com/x",
          { method: "POST", headers: {}, body: "{}" },
          POLICY_CARRYING_LOOPBACK,
          { lookup, request: fake.request },
        ),
      ).rejects.toHaveProperty("code", "blocked-address");
      expect(lookup).toHaveBeenCalledTimes(1);
      expect(fake.requests).toHaveLength(0);
    },
  );

  it.each(["https://127.0.0.1/x", "https://[::1]/x"])(
    "checkOutboundUrl still refuses %s",
    (url) => {
      expect(checkOutboundUrl(url, POLICY_CARRYING_LOOPBACK)).toEqual({
        ok: false,
        problem: "host",
      });
    },
  );
});

describe("outbound index", () => {
  it("exports exactly the public names, without the transport and the operator policy", () => {
    expect(Object.keys(outbound).sort()).toEqual([
      "SafeFetchError",
      "checkOutboundUrl",
      "isBlockedAddress",
      "outboundPolicy",
      "outboundStartupWarning",
      "safeFetch",
    ]);
  });
});
