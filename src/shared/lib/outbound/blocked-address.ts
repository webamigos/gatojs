import { BlockList, isIPv4, isIPv6 } from "node:net";

type Subnet = readonly [network: string, prefixLength: number];

const IPV4_MAPPED_PREFIX = "::ffff:";
const IPV4_EMBEDDING_PREFIXES = [IPV4_MAPPED_PREFIX, "64:ff9b::"];
const IPV4_OFFSET_IN_IPV6 = 96;

const NEVER_ALLOWED_IPV4: readonly Subnet[] = [
  ["0.0.0.0", 8],
  ["100.100.100.200", 32],
  ["127.0.0.0", 8],
  ["168.63.129.16", 32],
  ["169.254.0.0", 16],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
];

const NEVER_ALLOWED_IPV6: readonly Subnet[] = [
  ["2001::", 32],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
  ["fd00:ec2::", 32],
  ["fd20:ce::254", 128],
];

const PUBLIC_IPV4: readonly Subnet[] = [["0.0.0.0", 0]];

const PUBLIC_IPV6: readonly Subnet[] = [["2000::", 3]];

const PRIVATE_IPV4: readonly Subnet[] = [
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
];

const PRIVATE_IPV6: readonly Subnet[] = [["fc00::", 7]];

const LOOPBACK_IPV6: readonly Subnet[] = [
  ["::1", 128],
  ["::ffff:127.0.0.0", 104],
];

function embeddedInIpv6([network, prefixLength]: Subnet): Subnet[] {
  return IPV4_EMBEDDING_PREFIXES.map((prefix) => [
    `${prefix}${network}`,
    IPV4_OFFSET_IN_IPV6 + prefixLength,
  ]);
}

function addressListOf(
  ipv4Subnets: readonly Subnet[],
  ipv6Subnets: readonly Subnet[],
): BlockList {
  const addressList = new BlockList();
  const subnets = [...ipv4Subnets.flatMap(embeddedInIpv6), ...ipv6Subnets];
  subnets.forEach(([network, prefixLength]) =>
    addressList.addSubnet(network, prefixLength, "ipv6"),
  );
  return addressList;
}

const neverAllowed = addressListOf(NEVER_ALLOWED_IPV4, NEVER_ALLOWED_IPV6);
const loopback = addressListOf([], LOOPBACK_IPV6);
const publicNetworks = addressListOf(PUBLIC_IPV4, PUBLIC_IPV6);
const privateNetworks = addressListOf(PRIVATE_IPV4, PRIVATE_IPV6);

export function isBlockedAddress(
  address: string,
  options: { allowPrivateNetworks?: boolean; allowLoopback?: boolean } = {},
): boolean {
  const ipv6 = isIPv4(address) ? `${IPV4_MAPPED_PREFIX}${address}` : address;
  if (!isIPv6(ipv6)) {
    return true;
  }
  if (loopback.check(ipv6, "ipv6")) {
    return !options.allowLoopback;
  }
  if (neverAllowed.check(ipv6, "ipv6")) {
    return true;
  }
  if (privateNetworks.check(ipv6, "ipv6")) {
    return !options.allowPrivateNetworks;
  }
  return !publicNetworks.check(ipv6, "ipv6");
}
