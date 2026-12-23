import type { LookupAddress } from "node:dns";
import dns from "node:dns/promises";
import { isIP } from "node:net";
import type { OutboundPolicy } from "./policy";

export type LookupAll = (
  hostname: string,
  options: { all: true; signal?: AbortSignal },
) => Promise<LookupAddress[]>;

type HostResolver = Pick<dns.Resolver, "resolve4" | "resolve6" | "cancel">;

const QUERY_TIMEOUT_MS = 2_000;
const QUERY_TRIES = 2;

function createDnsResolver(): HostResolver {
  return new dns.Resolver({ timeout: QUERY_TIMEOUT_MS, tries: QUERY_TRIES });
}

async function addressesOf(
  query: Promise<string[]>,
  family: 4 | 6,
): Promise<LookupAddress[]> {
  return (await query).map((address) => ({ address, family }));
}

async function settledQueries(
  hostname: string,
  resolver: HostResolver,
  signal: AbortSignal | undefined,
): Promise<PromiseSettledResult<LookupAddress[]>[]> {
  const cancel = () => resolver.cancel();
  signal?.addEventListener("abort", cancel);
  try {
    return await Promise.allSettled([
      addressesOf(resolver.resolve4(hostname), 4),
      addressesOf(resolver.resolve6(hostname), 6),
    ]);
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}

async function resolveBothFamilies(
  hostname: string,
  resolver: HostResolver,
  signal: AbortSignal | undefined,
): Promise<LookupAddress[]> {
  const outcomes = await settledQueries(hostname, resolver, signal);
  const addresses = outcomes.flatMap((outcome) =>
    outcome.status === "fulfilled" ? outcome.value : [],
  );
  if (addresses.length === 0) {
    throw new AggregateError(outcomes, dns.NODATA);
  }
  return addresses;
}

export function hostResolver(
  policy: OutboundPolicy,
  createResolver: () => HostResolver = createDnsResolver,
): LookupAll {
  return async (hostname, { signal }) => {
    const literalFamily = isIP(hostname);
    if (literalFamily !== 0) {
      return [{ address: hostname, family: literalFamily }];
    }
    // WHY: an intranet name may live only in /etc/hosts, which a DNS resolver does not read.
    if (policy.allowPrivateNetworks) {
      return dns.lookup(hostname, { all: true });
    }
    return resolveBothFamilies(hostname, createResolver(), signal);
  };
}
