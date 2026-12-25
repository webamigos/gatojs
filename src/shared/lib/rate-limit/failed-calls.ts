import { logger } from "@/shared/lib/logger";
import { setNewestEntry } from "@/shared/lib/newest-entries";
import { addressLimiter } from "./api-limiters";

const FAILURE_RULE = { windowSeconds: 60, max: 60 };
const LOG_INTERVAL_MS = 60_000;

export type FailedCallReason = "missing" | "invalid";

export interface FailedCallLimit {
  blockedAddressSeconds(address: string | null): Promise<number | null>;
  countFailedCall(
    address: string | null,
    reason: FailedCallReason,
  ): Promise<void>;
}

interface Options {
  module: string;
  counter: string;
  label: string;
  credential: string;
}

type LoggedCaller = { loggedAt: number; unlogged: number };

// WHY: the production build can hold several copies of this module; globalThis makes them
// share one log interval and one warning for each module that counts its failed calls.
const holder = globalThis as {
  [key: symbol]: unknown;
};

export function createFailedCallLimit({
  module,
  counter,
  label,
  credential,
}: Options): FailedCallLimit {
  const failureLogKey = Symbol.for(`gatojs.${module}.failure-log`);
  const noAddressWarnedKey = Symbol.for(`gatojs.${module}.no-address-warned`);

  function counterKey(address: string): string {
    return `address:${address}:${counter}`;
  }

  function warnOnceWithoutAddress(): void {
    if (holder[noAddressWarnedKey]) {
      return;
    }
    holder[noAddressWarnedKey] = true;
    logger.warn(
      `[${label}] No trusted client address, the failure limit per address is off`,
    );
  }

  function logFailedCall(
    address: string | null,
    reason: FailedCallReason,
  ): void {
    const callers = (holder[failureLogKey] ??= new Map()) as Map<
      string | null,
      LoggedCaller
    >;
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
    logger.warn(`[${label}] Calls without a valid ${credential}`, {
      address,
      reason,
      count,
    });
  }

  return {
    async blockedAddressSeconds(address) {
      if (address === null) {
        warnOnceWithoutAddress();
        return null;
      }
      const { allowed, resetSeconds } = await addressLimiter().peek(
        counterKey(address),
        FAILURE_RULE,
      );
      return allowed ? null : resetSeconds;
    },
    async countFailedCall(address, reason) {
      logFailedCall(address, reason);
      if (address === null) {
        return;
      }
      await addressLimiter().consume(counterKey(address), FAILURE_RULE);
    },
  };
}
