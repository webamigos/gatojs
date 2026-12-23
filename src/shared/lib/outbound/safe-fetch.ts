import { isBlockedAddress } from "./blocked-address";
import { checkOutboundUrl } from "./check-url";
import type { OutboundPolicy } from "./policy";
import { hostResolver, type LookupAll } from "./resolve-host";
import { SafeFetchError } from "./safe-fetch-error";
import {
  sendOutbound,
  type AddressPolicy,
  type OutboundIo,
  type OutboundLimits,
} from "./transport";

export { SafeFetchError, type SafeFetchErrorCode } from "./safe-fetch-error";

export interface SafeFetchInit {
  method: "POST";
  headers: Record<string, string>;
  body: string;
  signal?: AbortSignal;
}

export interface SafeFetchResult {
  status: number;
  headers: Record<string, string>;
  bodySnippet: string;
  durationMs: number;
}

export interface SafeFetchIo extends OutboundIo {
  lookup?: LookupAll;
}

const SAFE_FETCH_LIMITS: OutboundLimits = {
  connectTimeoutMs: 5_000,
  totalTimeoutMs: 15_000,
  maxResponseBytes: 65_536,
};
const BODY_SNIPPET_CHARACTERS = 1_024;

function addressPolicyOf(
  policy: OutboundPolicy,
  lookup: LookupAll = hostResolver(policy),
): AddressPolicy {
  const { allowPrivateNetworks } = policy;
  return {
    lookup,
    isBlocked: (address) => isBlockedAddress(address, { allowPrivateNetworks }),
  };
}

export async function safeFetch(
  url: string,
  init: SafeFetchInit,
  policy: OutboundPolicy,
  io: SafeFetchIo = {},
): Promise<SafeFetchResult> {
  const startedAt = performance.now();
  init.signal?.throwIfAborted();
  const checked = checkOutboundUrl(url, policy);
  if (!checked.ok) {
    throw new SafeFetchError("blocked-address", checked.problem);
  }

  const { status, headers, body } = await sendOutbound(
    { ...init, url: checked.url },
    SAFE_FETCH_LIMITS,
    addressPolicyOf(policy, io.lookup),
    io,
  );
  return {
    status,
    headers,
    bodySnippet: body.toString("utf8").slice(0, BODY_SNIPPET_CHARACTERS),
    durationMs: Math.round(performance.now() - startedAt),
  };
}
