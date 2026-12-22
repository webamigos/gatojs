import { describe, expect, it } from "vitest";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import { outboundPolicy, outboundStartupWarning } from "../policy";

describe("outboundPolicy: allowHttp", () => {
  it.each(["local", "test"] as const)("%s allows http", (targetEnv) => {
    expect(outboundPolicy({}, targetEnv).allowHttp).toBe(true);
  });

  it.each(["e2e", "ci", "staging", "production"] as const)(
    "%s does not allow http",
    (targetEnv) => {
      expect(outboundPolicy({}, targetEnv).allowHttp).toBe(false);
    },
  );

  it("a config key named allowHttp does not open http in production", () => {
    const config = {
      security: { outbound: { allowHttp: true } },
    } as unknown as GatoConfig;

    expect(outboundPolicy(config, "production").allowHttp).toBe(false);
  });
});

describe("outboundStartupWarning", () => {
  it("warns when private networks are allowed", () => {
    expect(outboundStartupWarning({ allowPrivateNetworks: true })).toBe(
      "security.outbound.allowPrivateNetworks is on: outbound requests can reach private network addresses",
    );
  });

  it("is null for every other policy", () => {
    expect(outboundStartupWarning({})).toBeNull();
    expect(outboundStartupWarning({ allowPrivateNetworks: false })).toBeNull();
    expect(
      outboundStartupWarning({ allowHttp: true, allowedHosts: [] }),
    ).toBeNull();
  });
});

describe("outboundPolicy: security.outbound", () => {
  it("without the block every host is allowed and private networks are not", () => {
    const policy = outboundPolicy({}, "production");

    expect(policy.allowedHosts).toBeUndefined();
    expect(policy.allowPrivateNetworks).not.toBe(true);
  });

  it("a security block without outbound behaves like no block", () => {
    const policy = outboundPolicy({ security: {} }, "production");

    expect(policy.allowedHosts).toBeUndefined();
    expect(policy.allowPrivateNetworks).not.toBe(true);
  });

  it("local does not open private networks", () => {
    expect(outboundPolicy({}, "local").allowPrivateNetworks).not.toBe(true);
  });

  it("carries the allowed hosts and the private network switch", () => {
    expect(
      outboundPolicy(
        {
          security: {
            outbound: {
              allowedHosts: ["hooks.example.com", "*.partner.example"],
              allowPrivateNetworks: true,
            },
          },
        },
        "production",
      ),
    ).toEqual({
      allowedHosts: ["hooks.example.com", "*.partner.example"],
      allowPrivateNetworks: true,
      allowHttp: false,
    });
  });

  it("an empty allow list stays an empty list, not a missing one", () => {
    expect(
      outboundPolicy(
        { security: { outbound: { allowedHosts: [] } } },
        "production",
      ).allowedHosts,
    ).toEqual([]);
  });
});
