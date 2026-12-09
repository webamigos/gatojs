// @vitest-environment node
import { describe, expect, it } from "vitest";
import { test, fc } from "@fast-check/vitest";

function requestHeaders(
  host: string | null,
  forwardedFor: string | null,
): Headers {
  const headers = new Headers();
  if (host !== null) {
    headers.set("host", host);
  }
  if (forwardedFor !== null) {
    headers.set("x-forwarded-for", forwardedFor);
  }
  return headers;
}

async function check(host: string | null, forwardedFor: string | null) {
  const { isLoopbackRequest } = await import("../loopback");
  return isLoopbackRequest(requestHeaders(host, forwardedFor));
}

describe("isLoopbackRequest accepts", () => {
  it.each([
    ["localhost:3000", "127.0.0.1"],
    ["127.0.0.1:3000", "127.0.0.1"],
    ["[::1]:3000", "::1"],
    ["localhost:3000", "::ffff:127.0.0.1"],
    ["localhost:3000", "::1"],
    ["localhost", "127.0.0.1"],
    ["127.0.0.1", "::ffff:127.0.0.1"],
    ["[::1]", "::1"],
  ])("host %s with x-forwarded-for %s", async (host, forwardedFor) => {
    expect(await check(host, forwardedFor)).toBe(true);
  });
});

describe("isLoopbackRequest refuses", () => {
  it.each([
    ["localhost:3000", null],
    ["localhost:3000", "203.0.113.5"],
    ["localhost:3000", "127.0.0.1, 203.0.113.5"],
    ["localhost:3000", "203.0.113.5, 127.0.0.1"],
    ["localhost:3000", "127.0.0.1, 127.0.0.1"],
    ["192.168.1.20:3000", "127.0.0.1"],
    ["localhost.evil.example", "127.0.0.1"],
    ["localhost.evil.example:3000", "127.0.0.1"],
    ["evil-localhost", "127.0.0.1"],
    ["127.0.0.1.evil.example", "127.0.0.1"],
    ["evil.example", "127.0.0.1"],
    ["", "127.0.0.1"],
    [null, "127.0.0.1"],
    [null, null],
    ["localhost:3000", ""],
    ["localhost:3000", "127.0.0.2"],
    ["localhost:3000", "10.0.0.1"],
    ["localhost:3000", "192.168.1.20"],
    ["localhost:3000", "::ffff:10.0.0.1"],
    ["127.0.0.2:3000", "127.0.0.1"],
    ["10.0.0.5:3000", "10.0.0.5"],
  ])("host %s with x-forwarded-for %s", async (host, forwardedFor) => {
    expect(await check(host, forwardedFor)).toBe(false);
  });

  test.prop([fc.domain()])(
    "any generated hostname other than the loopback names, even with a loopback peer",
    async (domain) => {
      expect(await check(`${domain}:3000`, "127.0.0.1")).toBe(false);
    },
  );

  test.prop([fc.ipV4().filter((address) => address !== "127.0.0.1")])(
    "any peer address other than loopback, even with a loopback host",
    async (address) => {
      expect(await check("localhost:3000", address)).toBe(false);
    },
  );
});
