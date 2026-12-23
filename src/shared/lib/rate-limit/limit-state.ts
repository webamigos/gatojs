import type { RateLimitState } from "./types";

type CountedWindow = { count: number; max: number; resetMs: number };

function quotaOf({ count, max, resetMs }: CountedWindow) {
  return {
    remaining: Math.max(0, max - count),
    resetSeconds: Math.ceil(resetMs / 1000),
  };
}

export function stateOfCountedCall(window: CountedWindow): RateLimitState {
  return { allowed: window.count <= window.max, ...quotaOf(window) };
}

export function stateBeforeNextCall(window: CountedWindow): RateLimitState {
  return { allowed: window.count < window.max, ...quotaOf(window) };
}
