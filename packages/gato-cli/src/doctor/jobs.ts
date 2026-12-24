export const WORKER_STALE_AFTER_MS = 60_000;

export interface JobsDoctorInput {
  jobsInstalled: boolean;
  scheduleFiles: readonly string[];
  redisUrl: string | undefined;
  prefix: string;
  redis:
    | { status: "skipped" }
    | { status: "unreachable"; reason: string }
    | {
        status: "ok";
        heartbeats: readonly { id: string; lastBeatAt: number }[];
      };
  now: number;
}

const INVALID_URL_PLACEHOLDER = "redis://<invalid url>";

const COMMENTS_AND_STRINGS =
  /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/g;

const EXPORTED_SCHEDULES_CONST = /\bexport\s+const\s+schedules\b/;
const EXPORTED_SCHEDULES_LIST = /\bexport\s*\{[^}]*\bschedules\b[^}]*\}/;
const EXPORT_DEFAULT = /\bexport\s+default\b/;
const SCHEDULES_PROPERTY = /\bschedules\s*:/;

export function declaresSchedules(source: string): boolean {
  const code = source.replace(COMMENTS_AND_STRINGS, " ");
  return (
    EXPORTED_SCHEDULES_CONST.test(code) ||
    EXPORTED_SCHEDULES_LIST.test(code) ||
    (EXPORT_DEFAULT.test(code) && SCHEDULES_PROPERTY.test(code))
  );
}

export function redactRedisUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.host === "") {
      return INVALID_URL_PLACEHOLDER;
    }
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}${parsed.search}`;
  } catch {
    return INVALID_URL_PLACEHOLDER;
  }
}

function isBlank(value: string | undefined): boolean {
  return value === undefined || value.trim() === "";
}

function workerLines(input: JobsDoctorInput): string[] {
  if (isBlank(input.redisUrl)) {
    return ["jobs: REDIS_URL is not set, skipped the worker check"];
  }
  const { redis } = input;
  if (redis.status === "skipped") {
    return [];
  }
  if (redis.status === "unreachable") {
    return [
      `jobs: cannot reach Redis at ${redactRedisUrl(input.redisUrl as string)}: ${redis.reason}`,
    ];
  }
  const live = redis.heartbeats.filter(
    (heartbeat) => input.now - heartbeat.lastBeatAt <= WORKER_STALE_AFTER_MS,
  ).length;
  if (live === 0) {
    return [
      `jobs: no worker is running (no heartbeat under ${input.prefix}:workers:*): jobs are queued but nothing processes them`,
    ];
  }
  return [`jobs: ${live} ${live === 1 ? "worker" : "workers"} running`];
}

export function jobsDoctorLines(input: JobsDoctorInput): string[] {
  if (!input.jobsInstalled) {
    return input.scheduleFiles.map(
      (file) =>
        `jobs: ${file} declares schedules, but the jobs module is not installed (add it with npx gato add jobs)`,
    );
  }
  return workerLines(input);
}
