import { setNewestEntry } from "@/shared/lib/newest-entries";

const UPDATE_INTERVAL_MS = 60_000;

const CLAIMS_KEY = Symbol.for("gatojs.api-keys.last-used-claims");

// WHY: the production build can hold several copies of this module; globalThis makes them
// share one map.
const holder = globalThis as { [CLAIMS_KEY]?: Map<string, number> };

export function claimLastUsedUpdate(apiKeyId: string): boolean {
  const claims = (holder[CLAIMS_KEY] ??= new Map());
  const now = performance.now();
  const claimedAt = claims.get(apiKeyId) ?? Number.NEGATIVE_INFINITY;
  if (now - claimedAt < UPDATE_INTERVAL_MS) {
    return false;
  }
  setNewestEntry(claims, apiKeyId, now);
  return true;
}
