import { BlockList, isIPv4, isIPv6 } from "node:net";

type Subnet = readonly [network: string, prefixLength: number];

const IPV4_MAPPED_PREFIX = "::ffff:";
const IPV4_EMBEDDING_PREFIXES = [IPV4_MAPPED_PREFIX, "::", "64:ff9b::"];
const IPV4_OFFSET_IN_IPV6 = 96;

const NEVER_ALLOWED_IPV4: readonly Subnet[] = [
  ["0.0.0.0", 8],
  ["100.100.100.200", 32],
  ["127.0.0.0", 8],
  ["168.63.129.16", 32],
  ["169.254.0.0", 16],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
];

const NEVER_ALLOWED_IPV6: readonly Subnet[] = [
  ["::ffff:0:0:0", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 32],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fd00:ec2::254", 128],
  ["fe80::", 9],
  ["ff00::", 8],
];

const PRIVATE_IPV4: readonly Subnet[] = [
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
];

const PRIVATE_IPV6: readonly Subnet[] = [["fc00::", 7]];

function embeddedInIpv6([network, prefixLength]: Subnet): Subnet[] {
  return IPV4_EMBEDDING_PREFIXES.map((prefix) => [
    `${prefix}${network}`,
    IPV4_OFFSET_IN_IPV6 + prefixLength,
  ]);
}

function blockListOf(
  ipv4Subnets: readonly Subnet[],
  ipv6Subnets: readonly Subnet[],
): BlockList {
  const blockList = new BlockList();
  const subnets = [...ipv4Subnets.flatMap(embeddedInIpv6), ...ipv6Subnets];
  subnets.forEach(([network, prefixLength]) =>
    blockList.addSubnet(network, prefixLength, "ipv6"),
  );
  return blockList;
}

const neverAllowed = blockListOf(NEVER_ALLOWED_IPV4, NEVER_ALLOWED_IPV6);
const privateNetworks = blockListOf(PRIVATE_IPV4, PRIVATE_IPV6);

export function isBlockedAddress(
  address: string,
  options: { allowPrivateNetworks?: boolean } = {},
): boolean {
  const ipv6 = isIPv4(address) ? `${IPV4_MAPPED_PREFIX}${address}` : address;
  if (!isIPv6(ipv6) || neverAllowed.check(ipv6, "ipv6")) {
    return true;
  }
  return !options.allowPrivateNetworks && privateNetworks.check(ipv6, "ipv6");
}
