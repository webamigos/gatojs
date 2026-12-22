import { describe, expect, it } from "vitest";
import {
  applyGatoConfig,
  defineGatoConfig,
  GatoConfigError,
  type GatoConfig,
} from "../gato-config";
import { securityProblems } from "../gato-config-security";

function withAllowedHosts(allowedHosts: readonly string[]): GatoConfig {
  return { security: { outbound: { allowedHosts } } };
}

describe("securityProblems: outbound allowed hosts", () => {
  it.each([
    ["example.com"],
    ["*.example.com"],
    ["hooks.eu.example.com"],
    ["*.eu.example.com"],
    ["my-hooks.example.com"],
    ["1.example.com"],
    ["xn--bcher-kva.example"],
  ])("%s is accepted", (host) => {
    expect(securityProblems(withAllowedHosts([host]))).toEqual([]);
  });

  it.each([
    ["https://x.example"],
    ["//example.com"],
    ["example.com:443"],
    ["example.com/in"],
    ["example.com/"],
    ["example.com?a=1"],
    ["example.com#a"],
    ["user@example.com"],
    ["Example.com"],
    ["*.Example.com"],
    [""],
    [" "],
    [" example.com"],
    ["example.com "],
    ["example.com\n"],
    ["exam ple.com"],
    ["*"],
    ["*."],
    ["*example.com"],
    ["hooks.*.example.com"],
    ["*.*.example.com"],
    ["example.*"],
    [".example.com"],
    ["example..com"],
    ["*..example.com"],
    ["*.com"],
    ["*.example"],
    ["example.com."],
    ["*.example.com."],
    ["localhost"],
    ["intranet"],
    ["10.0.0.5"],
    ["93.184.215.14"],
    ["2130706433"],
    ["::1"],
    ["2606:4700::1111"],
    ["[2606:4700::1111]"],
  ])("%j is rejected", (host) => {
    expect(securityProblems(withAllowedHosts([host]))).toEqual([
      "security.outbound.allowedHosts[0]: use a host name such as example.com or *.example.com",
    ]);
  });

  it("each problem names the index of its host", () => {
    expect(
      securityProblems(
        withAllowedHosts([
          "example.com",
          "example.com:443",
          "*.ok.example",
          "*",
        ]),
      ),
    ).toEqual([
      "security.outbound.allowedHosts[1]: use a host name such as example.com or *.example.com",
      "security.outbound.allowedHosts[3]: use a host name such as example.com or *.example.com",
    ]);
  });

  it("an empty list, an empty block and a private network switch have no problems", () => {
    expect(securityProblems(withAllowedHosts([]))).toEqual([]);
    expect(securityProblems({ security: { outbound: {} } })).toEqual([]);
    expect(
      securityProblems({
        security: { outbound: { allowPrivateNetworks: true } },
      }),
    ).toEqual([]);
  });

  it("is reported together with the header and csp problems", () => {
    const problems = securityProblems({
      security: {
        headers: { "Set-Cookie": "a" },
        csp: { reportUri: "http://x" },
        outbound: { allowedHosts: ["*"] },
      },
    });

    expect(problems).toHaveLength(3);
    expect(problems).toEqual(
      expect.arrayContaining([
        "security.headers.Set-Cookie: not allowed",
        'security.csp.reportUri: must be an https:// URL or start with a single "/": http://x',
        "security.outbound.allowedHosts[0]: use a host name such as example.com or *.example.com",
      ]),
    );
  });
});

describe("applyGatoConfig: security.outbound", () => {
  it("a host with a scheme stops the app with GatoConfigError", () => {
    const config = defineGatoConfig({
      security: { outbound: { allowedHosts: ["https://x.example"] } },
    });

    expect(() => applyGatoConfig([], config)).toThrow(GatoConfigError);
    expect(() => applyGatoConfig([], config)).toThrow(
      "security.outbound.allowedHosts[0]: use a host name such as example.com or *.example.com",
    );
  });

  it("a valid block passes", () => {
    const config = defineGatoConfig({
      security: {
        outbound: {
          allowedHosts: ["*.example.com"],
          allowPrivateNetworks: true,
        },
      },
    });

    expect(applyGatoConfig([], config)).toEqual([]);
  });
});
