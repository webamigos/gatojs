export const STANDARD_RETRY_SCHEDULE_MS: readonly number[] = [
  5_000, 300_000, 1_800_000, 7_200_000, 18_000_000, 36_000_000, 50_400_000,
  72_000_000, 86_400_000,
];

const JITTER_RATIO = 0.1;
const MAX_RETRY_AFTER_SECONDS = 86_400;

export function retryDelayMs(input: {
  attempt: number;
  schedule?: readonly number[];
  retryAfterSeconds?: number;
  random?: () => number;
}): number | null {
  const {
    attempt,
    schedule = STANDARD_RETRY_SCHEDULE_MS,
    retryAfterSeconds = 0,
    random = Math.random,
  } = input;
  const scheduledMs = schedule[attempt - 1];

  if (scheduledMs === undefined) {
    return null;
  }

  const jitter = (random() * 2 - 1) * JITTER_RATIO;
  const delayMs = Math.round(scheduledMs * (1 + jitter));
  const retryAfterMs =
    Math.min(retryAfterSeconds, MAX_RETRY_AFTER_SECONDS) * 1000;

  // WHY: Math.max would return NaN for an unparsable Retry-After; the comparison keeps the schedule delay.
  return retryAfterMs > delayMs ? retryAfterMs : delayMs;
}
