import { logger } from "@/shared/lib/logger";
import { addressLimiter } from "@/shared/lib/rate-limit";
import { setNewestEntry } from "./newest-entries";

const FAILURE_RULE = { windowSeconds: 60, max: 60 };
const LOG_INTERVAL_MS = 60_000;

const FAILURE_LOG_KEY = Symbol.for("gatojs.api-keys.failure-log");
const NO_ADDRESS_WARNED_KEY = Symbol.for("gatojs.api-keys.no-address-warned");

export type FailedCallReason = "missing" | "invalid";

type LoggedCaller = { loggedAt: number; unlogged: number };

// WHY: the production build can hold several copies of this module; globalThis makes them
// share one log interval and one warning.
const holder = globalThis as {
  [FAILURE_LOG_KEY]?: Map<string | null, LoggedCaller>;
  [NO_ADDRESS_WARNED_KEY]?: boolean;
};

function counterKey(address: string): string {
  return `address:${address}:api-key-failures`;
}

function warnOnceWithoutAddress(): void {
  if (holder[NO_ADDRESS_WARNED_KEY]) {
    return;
  }
  holder[NO_ADDRESS_WARNED_KEY] = true;
  logger.warn(
    "[API] No trusted client address, the failure limit per address is off",
  );
}

function logFailedCall(address: string | null, reason: FailedCallReason): void {
  const callers = (holder[FAILURE_LOG_KEY] ??= new Map());
  const now = performance.now();
  const { loggedAt, unlogged } = callers.get(address) ?? {
    loggedAt: Number.NEGATIVE_INFINITY,
    unlogged: 0,
  };
  const count = unlogged + 1;
  if (now - loggedAt < LOG_INTERVAL_MS) {
    callers.set(address, { loggedAt, unlogged: count });
    return;
  }
  setNewestEntry(callers, address, { loggedAt: now, unlogged: 0 });
  logger.warn("[API] Calls without a valid key", { address, reason, count });
}

export async function blockedAddressSeconds(
  address: string | null,
): Promise<number | null> {
  if (address === null) {
    warnOnceWithoutAddress();
    return null;
  }
  const { allowed, resetSeconds } = await addressLimiter().peek(
    counterKey(address),
    FAILURE_RULE,
  );
  return allowed ? null : resetSeconds;
}

export async function countFailedCall(
  address: string | null,
  reason: FailedCallReason,
): Promise<void> {
  logFailedCall(address, reason);
  if (address === null) {
    return;
  }
  await addressLimiter().consume(counterKey(address), FAILURE_RULE);
}
