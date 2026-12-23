export const STANDARD_RETRY_SCHEDULE_MS: readonly number[] = [
  5_000, 300_000, 1_800_000, 7_200_000, 18_000_000, 36_000_000, 50_400_000,
  72_000_000, 86_400_000,
];

const JITTER_RATIO = 0.1;
const MAX_RETRY_AFTER_SECONDS = 86_400;
const WHOLE_SECONDS = /^\d+$/;
const IMF_FIXDATE =
  /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/;
const RFC_850_DATE =
  /^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day, \d{2}-[A-Z][a-z]{2}-\d{2} \d{2}:\d{2}:\d{2} GMT$/;
const ASCTIME_DATE =
  /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) [A-Z][a-z]{2} [ \d]\d \d{2}:\d{2}:\d{2} \d{4}$/;

function secondsUntil(time: number, now: Date): number {
  return Math.max(0, Math.ceil((time - now.getTime()) / 1000));
}

// WHY: Date.parse also reads texts such as "1.5" and "-5" as dates, and an asctime date, which
// names no zone but is in UTC, in the timezone of the server.
function parseHttpDate(text: string): number {
  if (ASCTIME_DATE.test(text)) {
    return Date.parse(`${text} GMT`);
  }
  return IMF_FIXDATE.test(text) || RFC_850_DATE.test(text)
    ? Date.parse(text)
    : Number.NaN;
}

export function parseRetryAfter(
  value: string | undefined,
  now: Date,
): number | undefined {
  const text = String(value);
  if (WHOLE_SECONDS.test(text)) {
    return Math.min(Number(text), Number.MAX_SAFE_INTEGER);
  }
  const time = parseHttpDate(text);
  const writtenDay = Number(text.split(/\D+/)[1]);
  // WHY: Date.parse moves 31 February and the hour 24 to a later day instead of refusing them.
  return new Date(time).getUTCDate() === writtenDay
    ? secondsUntil(time, now)
    : undefined;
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
