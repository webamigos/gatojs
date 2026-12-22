import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";
import { isBlockedAddress } from "../blocked-address";

const octet = fc.integer({ min: 0, max: 255 });
const hextet = fc
  .integer({ min: 0, max: 0xffff })
  .map((value) => value.toString(16));

describe("isBlockedAddress: IPv4 ranges", () => {
  it.each([
    ["this network 0.0.0.0/8", "0.0.0.0"],
    ["this network 0.0.0.0/8", "0.255.255.255"],
    ["private 10.0.0.0/8", "10.0.0.0"],
    ["private 10.0.0.0/8", "10.1.2.3"],
    ["private 10.0.0.0/8", "10.255.255.255"],
    ["shared 100.64.0.0/10", "100.64.0.0"],
    ["shared 100.64.0.0/10", "100.64.0.1"],
    ["shared 100.64.0.0/10", "100.127.255.255"],
    ["loopback 127.0.0.0/8", "127.0.0.0"],
    ["loopback 127.0.0.0/8", "127.0.0.1"],
    ["loopback 127.0.0.0/8", "127.255.255.255"],
    ["link-local 169.254.0.0/16", "169.254.0.0"],
    ["cloud metadata in 169.254.0.0/16", "169.254.169.254"],
    ["link-local 169.254.0.0/16", "169.254.255.255"],
    ["private 172.16.0.0/12", "172.16.0.0"],
    ["private 172.16.0.0/12", "172.31.255.255"],
    ["protocol assignments 192.0.0.0/24", "192.0.0.0"],
    ["protocol assignments 192.0.0.0/24", "192.0.0.255"],
    ["documentation 192.0.2.0/24", "192.0.2.0"],
    ["documentation 192.0.2.0/24", "192.0.2.255"],
    ["6to4 relay 192.88.99.0/24", "192.88.99.0"],
    ["6to4 relay 192.88.99.0/24", "192.88.99.1"],
    ["6to4 relay 192.88.99.0/24", "192.88.99.255"],
    ["private 192.168.0.0/16", "192.168.0.0"],
    ["private 192.168.0.0/16", "192.168.0.1"],
    ["private 192.168.0.0/16", "192.168.255.255"],
    ["benchmarking 198.18.0.0/15", "198.18.0.0"],
    ["benchmarking 198.18.0.0/15", "198.19.255.255"],
    ["documentation 198.51.100.0/24", "198.51.100.0"],
    ["documentation 198.51.100.0/24", "198.51.100.255"],
    ["documentation 203.0.113.0/24", "203.0.113.0"],
    ["documentation 203.0.113.0/24", "203.0.113.255"],
    ["multicast 224.0.0.0/4", "224.0.0.0"],
    ["multicast 224.0.0.0/4", "224.0.0.1"],
    ["multicast 224.0.0.0/4", "239.255.255.255"],
    ["reserved 240.0.0.0/4", "240.0.0.0"],
    ["broadcast in 240.0.0.0/4", "255.255.255.255"],
  ])("%s blocks %s", (_range, address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  it.each([
    ["after 0.0.0.0/8", "1.0.0.0"],
    ["before 10.0.0.0/8", "9.255.255.255"],
    ["after 10.0.0.0/8", "11.0.0.0"],
    ["before 100.64.0.0/10", "100.63.255.255"],
    ["after 100.64.0.0/10", "100.128.0.0"],
    ["before 127.0.0.0/8", "126.255.255.255"],
    ["after 127.0.0.0/8", "128.0.0.0"],
    ["before 169.254.0.0/16", "169.253.255.255"],
    ["after 169.254.0.0/16", "169.255.0.0"],
    ["before 172.16.0.0/12", "172.15.255.255"],
    ["after 172.16.0.0/12", "172.32.0.0"],
    ["after 172.16.0.0/12", "172.32.0.1"],
    ["before 192.0.0.0/24", "191.255.255.255"],
    ["after 192.0.0.0/24", "192.0.1.0"],
    ["before 192.0.2.0/24", "192.0.1.255"],
    ["after 192.0.2.0/24", "192.0.3.0"],
    ["before 192.88.99.0/24", "192.88.98.255"],
    ["after 192.88.99.0/24", "192.88.100.0"],
    ["before 192.168.0.0/16", "192.167.255.255"],
    ["after 192.168.0.0/16", "192.169.0.0"],
    ["before 198.18.0.0/15", "198.17.255.255"],
    ["after 198.18.0.0/15", "198.20.0.0"],
    ["before 198.51.100.0/24", "198.51.99.255"],
    ["after 198.51.100.0/24", "198.51.101.0"],
    ["before 203.0.113.0/24", "203.0.112.255"],
    ["after 203.0.113.0/24", "203.0.114.0"],
    ["before 224.0.0.0/4", "223.255.255.255"],
    ["a public address", "93.184.215.14"],
    ["another public address", "93.184.216.34"],
  ])("%s, %s is allowed", (_position, address) => {
    expect(isBlockedAddress(address)).toBe(false);
  });
});

describe("isBlockedAddress: IPv6 ranges", () => {
  it.each([
    ["unspecified", "::"],
    ["loopback", "::1"],
    ["loopback written in full", "0:0:0:0:0:0:0:1"],
    ["loopback with leading zeros", "0000:0000:0000:0000:0000:0000:0000:0001"],
    ["first of unique local fc00::/7", "fc00::"],
    ["unique local fc00::/7", "fd00::1"],
    ["uppercase unique local", "FD00::1"],
    [
      "last of unique local fc00::/7",
      "fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
    ],
    ["first of link-local fe80::/10", "fe80::"],
    ["link-local fe80::/10", "fe80::1"],
    ["uppercase link-local", "FE80::1"],
    ["last of link-local fe80::/10", "febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff"],
    ["first of multicast ff00::/8", "ff00::"],
    ["multicast all nodes", "ff02::1"],
    ["last of multicast ff00::/8", "ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff"],
    ["first of documentation 2001:db8::/32", "2001:db8::"],
    [
      "last of documentation 2001:db8::/32",
      "2001:db8:ffff:ffff:ffff:ffff:ffff:ffff",
    ],
    ["first of discard 100::/64", "100::"],
    ["last of discard 100::/64", "100::ffff:ffff:ffff:ffff"],
  ])("%s, %s is blocked", (_range, address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  it.each([
    ["a public address", "2606:4700::1111"],
    ["a public address in uppercase", "2606:4700::ABCD"],
    ["before 2001:db8::/32", "2001:db7:ffff:ffff:ffff:ffff:ffff:ffff"],
    ["after 2001:db8::/32", "2001:db9::"],
    ["before 2001::/32", "2000:ffff:ffff:ffff:ffff:ffff:ffff:ffff"],
    ["after 2001::/32", "2001:1::"],
    ["before 2002::/16", "2001:ffff:ffff:ffff:ffff:ffff:ffff:ffff"],
    ["after 2002::/16", "2003::"],
    ["first of 2000::/3", "2000::"],
    ["last of 2000::/3", "3fff:ffff:ffff:ffff:ffff:ffff:ffff:ffff"],
    ["before 3fff::/20", "3ffe:ffff:ffff:ffff:ffff:ffff:ffff:ffff"],
    ["after 3fff::/20", "3fff:1000::"],
    ["a public address", "2606:2800:220:1::1"],
  ])("%s, %s is allowed", (_position, address) => {
    expect(isBlockedAddress(address)).toBe(false);
  });
});

describe("isBlockedAddress: always blocked", () => {
  it.each([
    ["first of the AWS services fd00:ec2::/32", "fd00:ec2::"],
    ["AWS pod identity", "fd00:ec2::23"],
    ["AWS time service", "fd00:ec2::123"],
    ["AWS DNS", "fd00:ec2::253"],
    [
      "last of the AWS services fd00:ec2::/32",
      "fd00:ec2:ffff:ffff:ffff:ffff:ffff:ffff",
    ],
    ["Google Cloud metadata over IPv6", "fd20:ce::254"],
    ["Google Cloud metadata over IPv6 in uppercase", "FD20:CE::254"],
    ["6to4 relay", "192.88.99.1"],
    ["mapped 6to4 relay", "::ffff:192.88.99.1"],
    ["NAT64 6to4 relay", "64:ff9b::c058:6301"],
    ["first of documentation 3fff::/20", "3fff::"],
    ["documentation 3fff::/20", "3fff::1"],
    [
      "last of documentation 3fff::/20",
      "3fff:fff:ffff:ffff:ffff:ffff:ffff:ffff",
    ],
    ["AWS metadata over IPv6", "fd00:ec2::254"],
    ["AWS metadata over IPv6 in uppercase", "FD00:EC2::254"],
    ["AWS metadata over IPv6 in full", "fd00:0ec2:0:0:0:0:0:0254"],
    ["Alibaba metadata", "100.100.100.200"],
    ["mapped Alibaba metadata", "::ffff:100.100.100.200"],
    ["mapped Alibaba metadata in hex", "::ffff:6464:64c8"],
    ["NAT64 Alibaba metadata", "64:ff9b::6464:64c8"],
    ["compatible Alibaba metadata", "::6464:64c8"],
    ["Azure platform address", "168.63.129.16"],
    ["mapped Azure platform address", "::ffff:168.63.129.16"],
    ["NAT64 Azure platform address", "64:ff9b::a83f:8110"],
    ["first of site-local fec0::/10", "fec0::"],
    ["last of site-local fec0::/10", "feff:ffff:ffff:ffff:ffff:ffff:ffff:ffff"],
    ["first of local NAT64 64:ff9b:1::/48", "64:ff9b:1::"],
    ["local NAT64 with a public IPv4", "64:ff9b:1::5db8:d70e"],
    [
      "last of local NAT64 64:ff9b:1::/48",
      "64:ff9b:1:ffff:ffff:ffff:ffff:ffff",
    ],
    ["first of 6to4 2002::/16", "2002::"],
    ["6to4 with a public IPv4", "2002:5db8:d70e::1"],
    ["last of 6to4 2002::/16", "2002:ffff:ffff:ffff:ffff:ffff:ffff:ffff"],
    ["first of Teredo 2001::/32", "2001::"],
    ["last of Teredo 2001::/32", "2001:0:ffff:ffff:ffff:ffff:ffff:ffff"],
    ["first of translated ::ffff:0:0:0/96", "::ffff:0:0:0"],
    ["translated with a public IPv4", "::ffff:0:5db8:d70e"],
    ["last of translated ::ffff:0:0:0/96", "::ffff:0:ffff:ffff"],
  ])("%s, %s, with and without private networks", (_range, address) => {
    expect(isBlockedAddress(address)).toBe(true);
    expect(isBlockedAddress(address, { allowPrivateNetworks: true })).toBe(
      true,
    );
  });

  it.each([
    ["next to Alibaba metadata", "100.100.100.199"],
    ["next to Alibaba metadata", "100.100.100.201"],
    ["before the AWS services", "fd00:ec1:ffff:ffff:ffff:ffff:ffff:ffff"],
    ["after the AWS services", "fd00:ec3::"],
    ["outside the AWS services", "fd00:1::1"],
    ["next to Google Cloud metadata", "fd20:ce::253"],
    ["next to Google Cloud metadata", "fd20:ce::255"],
  ])("%s, %s stays a liftable private address", (_position, address) => {
    expect(isBlockedAddress(address)).toBe(true);
    expect(isBlockedAddress(address, { allowPrivateNetworks: true })).toBe(
      false,
    );
  });

  it.each([["168.63.129.15"], ["168.63.129.17"]])(
    "%s, next to the Azure platform address, is allowed",
    (address) => {
      expect(isBlockedAddress(address)).toBe(false);
    },
  );
});

describe("isBlockedAddress: IPv6 outside 2000::/3 and 64:ff9b::/96", () => {
  it.each([
    ["before 2000::/3", "1fff:ffff:ffff:ffff:ffff:ffff:ffff:ffff"],
    ["after 2000::/3", "4000::"],
    ["unassigned 4000::/3", "4000::1"],
    ["segment routing 5f00::/16", "5f00::1"],
    ["before fc00::/7", "fbff:ffff:ffff:ffff:ffff:ffff:ffff:ffff"],
    ["after fc00::/7", "fe00::"],
    ["before fe80::/10", "fe7f:ffff:ffff:ffff:ffff:ffff:ffff:ffff"],
    ["before 100::/64", "ff:ffff:ffff:ffff:ffff:ffff:ffff:ffff"],
    ["after 100::/64", "100:0:0:1::"],
    ["before 64:ff9b:1::/48", "64:ff9b:0:ffff:ffff:ffff:ffff:ffff"],
    ["after 64:ff9b:1::/48", "64:ff9b:2::"],
    ["before ::ffff:0:0:0/96", "::fffe:ffff:ffff:ffff"],
    ["after ::ffff:0:0:0/96", "::ffff:1:0:0"],
    [
      "a public IPv4 before 64:ff9b::/96",
      "64:ff9a:ffff:ffff:ffff:ffff:5db8:d822",
    ],
    ["a public IPv4 after 64:ff9b::/96", "64:ff9b::1:5db8:d822"],
    ["compatible public", "::5db8:d70e"],
  ])(
    "%s, %s is blocked, with and without private networks",
    (_position, address) => {
      expect(isBlockedAddress(address)).toBe(true);
      expect(isBlockedAddress(address, { allowPrivateNetworks: true })).toBe(
        true,
      );
    },
  );
});

describe("isBlockedAddress: IPv4 embedded in IPv6", () => {
  it.each([
    ["mapped loopback", "::ffff:127.0.0.1"],
    ["mapped loopback in hex", "::ffff:7f00:1"],
    ["mapped loopback in uppercase", "::FFFF:7F00:1"],
    ["mapped metadata", "::ffff:a9fe:a9fe"],
    ["mapped metadata, dotted", "::ffff:169.254.169.254"],
    ["mapped private written in full", "0:0:0:0:0:ffff:10.0.0.5"],
    ["mapped unspecified", "::ffff:0.0.0.0"],
    ["mapped broadcast", "::ffff:255.255.255.255"],
    ["NAT64 metadata", "64:ff9b::a9fe:a9fe"],
    ["NAT64 metadata, dotted", "64:ff9b::169.254.169.254"],
    ["NAT64 metadata in uppercase", "64:FF9B::A9FE:A9FE"],
    ["NAT64 private", "64:ff9b::a00:5"],
    ["NAT64 private", "64:ff9b::a00:1"],
    ["compatible loopback", "::127.0.0.1"],
    ["compatible private in hex", "::a00:5"],
    ["compatible metadata", "::a9fe:a9fe"],
  ])("%s, %s is blocked", (_form, address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  it.each([
    ["mapped public", "::ffff:93.184.215.14"],
    ["mapped public in hex", "::ffff:5db8:d70e"],
    ["mapped public, dotted", "::ffff:93.184.216.34"],
    ["NAT64 public", "64:ff9b::5db8:d70e"],
    ["NAT64 public", "64:ff9b::5db8:d822"],
    ["first public NAT64", "64:ff9b::100:0"],
    ["last public NAT64", "64:ff9b::dfff:ffff"],
  ])("%s, %s is allowed", (_form, address) => {
    expect(isBlockedAddress(address)).toBe(false);
  });
});

describe("isBlockedAddress: allowPrivateNetworks", () => {
  it.each([
    ["10.0.0.0/8", "10.1.2.3"],
    ["10.0.0.0/8", "10.255.255.255"],
    ["172.16.0.0/12", "172.16.0.0"],
    ["172.16.0.0/12", "172.31.255.255"],
    ["192.168.0.0/16", "192.168.0.1"],
    ["192.168.0.0/16", "192.168.255.255"],
    ["100.64.0.0/10", "100.64.0.1"],
    ["100.64.0.0/10", "100.127.255.255"],
    ["fc00::/7", "fc00::1"],
    ["fc00::/7", "fdff::1"],
    ["10.0.0.0/8 mapped to IPv6", "::ffff:10.1.2.3"],
  ])("true lifts %s for %s", (_range, address) => {
    expect(isBlockedAddress(address, { allowPrivateNetworks: true })).toBe(
      false,
    );
  });

  it.each([
    ["metadata", "169.254.169.254"],
    ["link-local", "169.254.0.1"],
    ["loopback", "127.0.0.1"],
    ["this network", "0.0.0.0"],
    ["protocol assignments", "192.0.0.1"],
    ["documentation 192.0.2.0/24", "192.0.2.1"],
    ["benchmarking", "198.18.0.1"],
    ["documentation 198.51.100.0/24", "198.51.100.1"],
    ["documentation 203.0.113.0/24", "203.0.113.1"],
    ["multicast", "224.0.0.1"],
    ["reserved", "240.0.0.1"],
    ["broadcast", "255.255.255.255"],
    ["IPv6 unspecified", "::"],
    ["IPv6 loopback", "::1"],
    ["IPv6 link-local", "fe80::1"],
    ["IPv6 multicast", "ff02::1"],
    ["IPv6 documentation", "2001:db8::1"],
    ["IPv6 discard", "100::1"],
    ["mapped loopback", "::ffff:127.0.0.1"],
    ["mapped metadata", "::ffff:a9fe:a9fe"],
    ["NAT64 metadata", "64:ff9b::a9fe:a9fe"],
    ["an unparsable address", "not-an-address"],
  ])("true keeps %s, %s blocked", (_range, address) => {
    expect(isBlockedAddress(address, { allowPrivateNetworks: true })).toBe(
      true,
    );
  });

  it("true leaves a public address allowed", () => {
    expect(
      isBlockedAddress("93.184.215.14", { allowPrivateNetworks: true }),
    ).toBe(false);
  });

  it("false and an empty options object keep private addresses blocked", () => {
    expect(isBlockedAddress("10.1.2.3", { allowPrivateNetworks: false })).toBe(
      true,
    );
    expect(isBlockedAddress("fd00::1", { allowPrivateNetworks: false })).toBe(
      true,
    );
    expect(isBlockedAddress("192.168.0.1", {})).toBe(true);
  });
});

describe("isBlockedAddress: unparsable input", () => {
  it.each([
    [""],
    [" "],
    ["not-an-address"],
    ["hooks.example.com"],
    ["999.1.1.1"],
    ["93.184.215.256"],
    ["93.184.215.14.1"],
    ["93.184.215.14/24"],
    ["93.184.215.14:443"],
    ["2606:4700::1111::1"],
    ["2606:4700:0:0:0:0:0:0:1111"],
    ["2606:4700::gggg"],
    ["::ffff:999.1.1.1"],
  ])("%j is blocked", (address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });
});

describe("isBlockedAddress: lists built when the module loads", () => {
  it("cover the cloud ranges, the public ranges and the deny list", async () => {
    vi.resetModules();
    const { isBlockedAddress: isBlocked } = await import("../blocked-address");
    const privateAllowed = { allowPrivateNetworks: true };

    expect(isBlocked("fd00:ec2::23", privateAllowed)).toBe(true);
    expect(isBlocked("fd20:ce::254", privateAllowed)).toBe(true);
    expect(isBlocked("fd00:1::1", privateAllowed)).toBe(false);
    expect(isBlocked("10.0.0.1", privateAllowed)).toBe(false);
    expect(isBlocked("10.0.0.1")).toBe(true);
    expect(isBlocked("192.88.99.1")).toBe(true);
    expect(isBlocked("3fff::1")).toBe(true);
    expect(isBlocked("4000::1")).toBe(true);
    expect(isBlocked("2606:2800:220:1::1")).toBe(false);
    expect(isBlocked("64:ff9b::5db8:d822")).toBe(false);
    expect(isBlocked("64:ff9b::a00:1")).toBe(true);
    expect(isBlocked("::ffff:93.184.216.34")).toBe(false);
  });
});

describe("isBlockedAddress: properties", () => {
  test.prop([octet, octet, octet])(
    "every address of 10.0.0.0/8 and its IPv4-mapped IPv6 form are blocked",
    (b, c, d) => {
      expect(isBlockedAddress(`10.${b}.${c}.${d}`)).toBe(true);
      expect(isBlockedAddress(`::ffff:10.${b}.${c}.${d}`)).toBe(true);
    },
  );

  test.prop([octet, octet, octet])(
    "every loopback address stays blocked when private networks are allowed",
    (b, c, d) => {
      const options = { allowPrivateNetworks: true };

      expect(isBlockedAddress(`127.${b}.${c}.${d}`, options)).toBe(true);
      expect(isBlockedAddress(`::ffff:127.${b}.${c}.${d}`, options)).toBe(true);
      expect(isBlockedAddress(`64:ff9b::127.${b}.${c}.${d}`, options)).toBe(
        true,
      );
    },
  );

  test.prop([hextet, hextet, hextet])(
    "every sampled address of fd00::/16 and fe80::/16 is blocked",
    (a, b, c) => {
      expect(isBlockedAddress(`fd00:${a}::${b}:${c}`)).toBe(true);
      expect(isBlockedAddress(`fe80:${a}::${b}:${c}`)).toBe(true);
    },
  );

  test.prop([fc.integer({ min: 0x4000, max: 0xfbff }), hextet, hextet])(
    "every sampled address between 2000::/3 and fc00::/7 is blocked",
    (first, a, b) => {
      const address = `${first.toString(16)}:${a}::${b}`;

      expect(isBlockedAddress(address)).toBe(true);
      expect(isBlockedAddress(address, { allowPrivateNetworks: true })).toBe(
        true,
      );
    },
  );
});
