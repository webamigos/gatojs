import dns from "node:dns/promises";
import { isBlockedAddress } from "./blocked-address";
import type { LookupAll } from "./resolve-host";
import type { AddressPolicy } from "./transport";

// WHY: localhost can resolve to ::1 while a development server listens only on 127.0.0.1.
const systemLookup: LookupAll = (hostname) =>
  dns.lookup(hostname, { all: true, order: "ipv4first" });

function isPublicAddress(address: string): boolean {
  return !isBlockedAddress(address);
}

export function operatorAddressPolicy(
  lookup: LookupAll = systemLookup,
): AddressPolicy {
  return {
    lookup,
    isBlocked: (address, url) =>
      isBlockedAddress(address, {
        allowPrivateNetworks: true,
        allowLoopback: true,
      }) ||
      (url.protocol !== "https:" && isPublicAddress(address)),
  };
}
