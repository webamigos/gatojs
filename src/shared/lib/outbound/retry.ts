export const STANDARD_RETRY_SCHEDULE_MS: readonly number[] = [
  5_000, 300_000, 1_800_000, 7_200_000, 18_000_000, 36_000_000, 50_400_000,
  72_000_000, 86_400_000,
];

const JITTER_RATIO = 0.1;
const MAX_RETRY_AFTER_SECONDS = 86_400;
const WHOLE_SECONDS = /^\d+$/;
const HTTP_DATE =
  /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/;

function secondsUntil(httpDate: string, now: Date): number | undefined {
  const milliseconds = Date.parse(httpDate) - now.getTime();
  return Number.isNaN(milliseconds)
    ? undefined
    : Math.max(0, Math.ceil(milliseconds / 1000));
}

export function parseRetryAfter(
  value: string | undefined,
  now: Date,
): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (WHOLE_SECONDS.test(value)) {
    return Math.min(Number(value), Number.MAX_SAFE_INTEGER);
  }
  // WHY: Date.parse also reads texts such as "1.5" and "-5" as dates.
  return HTTP_DATE.test(value) ? secondsUntil(value, now) : undefined;
}

export function withJitter(
  delayMs: number,
  random: () => number = Math.random,
): number {
  const jitter = (random() * 2 - 1) * JITTER_RATIO;
  return Math.round(delayMs * (1 + jitter));
}

export function retryDelayMs(input: {
  attempt: number;
  schedule?: readonly number[];
  retryAfterSeconds?: number;
  random?: () => number;
}): number | null {
  const { attempt, schedule = STANDARD_RETRY_SCHEDULE_MS, random } = input;
  const scheduledMs = schedule[attempt - 1];

  if (scheduledMs === undefined) {
    return null;
  }

  const delayMs = withJitter(scheduledMs, random);
  // WHY: a Retry-After that did not parse is NaN, and Math.max would return NaN for it.
  const retryAfterSeconds = input.retryAfterSeconds || 0;
  const retryAfterMs =
    Math.min(retryAfterSeconds, MAX_RETRY_AFTER_SECONDS) * 1000;

  return Math.max(delayMs, retryAfterMs);
}
