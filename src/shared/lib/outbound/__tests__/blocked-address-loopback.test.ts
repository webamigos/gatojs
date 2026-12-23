import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { isBlockedAddress } from "../blocked-address";

const octet = fc.integer({ min: 0, max: 255 });

describe("isBlockedAddress: allowPrivateNetworks and allowLoopback together", () => {
  it.each([
    "127.0.0.1",
    "127.255.255.255",
    "::1",
    "::ffff:127.0.0.1",
    "10.0.0.5",
    "172.18.0.2",
    "fd12::1",
    "93.184.216.34",
  ])("allows %s", (address) => {
    expect(
      isBlockedAddress(address, {
        allowPrivateNetworks: true,
        allowLoopback: true,
      }),
    ).toBe(false);
  });

  it.each([
    "169.254.169.254",
    "::ffff:169.254.169.254",
    "100.100.100.200",
    "168.63.129.16",
    "fd00:ec2::254",
    "fd20:ce::254",
    "fe80::1",
    "0.0.0.0",
    "::",
    "::2",
    "::7f00:1",
    "224.0.0.1",
    "255.255.255.255",
    "64:ff9b::7f00:1",
    "localhost",
    "abc",
    "",
  ])("still blocks '%s'", (address) => {
    expect(
      isBlockedAddress(address, {
        allowPrivateNetworks: true,
        allowLoopback: true,
      }),
    ).toBe(true);
  });
});

describe("isBlockedAddress: one option at a time", () => {
  it.each(["127.0.0.1", "127.255.255.255", "::1", "::ffff:127.0.0.1"])(
    "allowLoopback alone allows %s",
    (address) => {
      expect(isBlockedAddress(address, { allowLoopback: true })).toBe(false);
    },
  );

  it.each([
    "10.0.0.5",
    "172.18.0.2",
    "192.168.0.1",
    "100.64.0.1",
    "fd12::1",
    "169.254.169.254",
    "64:ff9b::7f00:1",
  ])("allowLoopback alone keeps %s blocked", (address) => {
    expect(isBlockedAddress(address, { allowLoopback: true })).toBe(true);
  });

  it.each(["127.0.0.1", "::1", "::ffff:127.0.0.1"])(
    "allowPrivateNetworks alone keeps %s blocked",
    (address) => {
      expect(isBlockedAddress(address, { allowPrivateNetworks: true })).toBe(
        true,
      );
    },
  );

  it("allowLoopback: false keeps loopback blocked", () => {
    expect(isBlockedAddress("127.0.0.1", { allowLoopback: false })).toBe(true);
    expect(isBlockedAddress("::1", { allowLoopback: false })).toBe(true);
  });
});

describe("isBlockedAddress: the whole loopback range", () => {
  test.prop([octet, octet, octet])(
    "allowLoopback allows 127.0.0.0/8 and its mapped form, not its NAT64 form",
    (second, third, fourth) => {
      const address = `127.${second}.${third}.${fourth}`;

      expect(isBlockedAddress(address, { allowLoopback: true })).toBe(false);
      expect(
        isBlockedAddress(`::ffff:${address}`, { allowLoopback: true }),
      ).toBe(false);
      expect(
        isBlockedAddress(`64:ff9b::${address}`, { allowLoopback: true }),
      ).toBe(true);
    },
  );
});
