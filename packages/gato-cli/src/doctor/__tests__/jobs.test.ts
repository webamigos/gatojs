import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  declaresSchedules,
  jobsDoctorLines,
  redactRedisUrl,
  WORKER_STALE_AFTER_MS,
  type JobsDoctorInput,
} from "../jobs.js";

const NOW = 1_000_000;
const SCHEDULE_FILE = "src/features/invoices/jobs.ts";
const NO_WORKER_LINE =
  "jobs: no worker is running (no heartbeat under app:workers:*): jobs are queued but nothing processes them";

function input(overrides: Partial<JobsDoctorInput> = {}): JobsDoctorInput {
  return {
    jobsInstalled: true,
    scheduleFiles: [],
    redisUrl: "redis://localhost:6379",
    prefix: "app",
    redis: { status: "ok", heartbeats: [] },
    now: NOW,
    ...overrides,
  };
}

function withHeartbeats(...lastBeatAt: number[]): Partial<JobsDoctorInput> {
  return {
    redis: {
      status: "ok",
      heartbeats: lastBeatAt.map((beat, index) => ({
        id: `worker-${index}`,
        lastBeatAt: beat,
      })),
    },
  };
}

describe("WORKER_STALE_AFTER_MS", () => {
  it("is 60 seconds", () => {
    expect(WORKER_STALE_AFTER_MS).toBe(60_000);
  });
});

describe("jobsDoctorLines: schedules without the jobs module", () => {
  it("reports one line for a schedule file when jobs is not installed", () => {
    expect(
      jobsDoctorLines(
        input({
          jobsInstalled: false,
          scheduleFiles: [SCHEDULE_FILE],
          redisUrl: undefined,
          redis: { status: "skipped" },
          now: 0,
        }),
      ),
    ).toEqual([
      "jobs: src/features/invoices/jobs.ts declares schedules, but the jobs module is not installed (add it with npx gato add jobs)",
    ]);
  });

  it("reports one line per file in the given order", () => {
    expect(
      jobsDoctorLines(
        input({
          jobsInstalled: false,
          scheduleFiles: ["src/gato.config.ts", "src/features/a/jobs.ts"],
          redis: { status: "skipped" },
        }),
      ),
    ).toEqual([
      "jobs: src/gato.config.ts declares schedules, but the jobs module is not installed (add it with npx gato add jobs)",
      "jobs: src/features/a/jobs.ts declares schedules, but the jobs module is not installed (add it with npx gato add jobs)",
    ]);
  });

  it("reports nothing about schedule files when jobs is installed", () => {
    const lines = jobsDoctorLines(
      input({
        scheduleFiles: [SCHEDULE_FILE],
        ...withHeartbeats(NOW),
      }),
    );

    expect(lines).toEqual(["jobs: 1 worker running"]);
  });

  it("reports nothing when jobs is not installed and there are no schedule files", () => {
    expect(
      jobsDoctorLines(
        input({ jobsInstalled: false, redis: { status: "skipped" } }),
      ),
    ).toEqual([]);
  });

  it("does not report Redis problems when jobs is not installed", () => {
    expect(
      jobsDoctorLines(
        input({
          jobsInstalled: false,
          redisUrl: undefined,
          redis: { status: "unreachable", reason: "boom" },
        }),
      ),
    ).toEqual([]);
  });
});

describe("jobsDoctorLines: REDIS_URL", () => {
  it("reports a missing URL and skips the worker check", () => {
    expect(
      jobsDoctorLines(
        input({ redisUrl: undefined, redis: { status: "skipped" } }),
      ),
    ).toEqual(["jobs: REDIS_URL is not set, skipped the worker check"]);
  });

  it("treats a blank URL as missing", () => {
    expect(
      jobsDoctorLines(input({ redisUrl: "  ", redis: { status: "skipped" } })),
    ).toEqual(["jobs: REDIS_URL is not set, skipped the worker check"]);
  });

  it("treats an empty URL as missing", () => {
    expect(
      jobsDoctorLines(input({ redisUrl: "", redis: { status: "skipped" } })),
    ).toEqual(["jobs: REDIS_URL is not set, skipped the worker check"]);
  });

  it("prints no Redis line for a skipped probe when a URL is set", () => {
    expect(jobsDoctorLines(input({ redis: { status: "skipped" } }))).toEqual(
      [],
    );
  });
});

describe("jobsDoctorLines: unreachable Redis", () => {
  it("prints the redacted URL and the reason", () => {
    const lines = jobsDoctorLines(
      input({
        redisUrl: "redis://:pw@localhost:6379",
        redis: {
          status: "unreachable",
          reason: "connect ECONNREFUSED 127.0.0.1:6379",
        },
      }),
    );

    expect(lines).toEqual([
      "jobs: cannot reach Redis at redis://localhost:6379: connect ECONNREFUSED 127.0.0.1:6379",
    ]);
    expect(lines.join("\n")).not.toContain("pw");
  });

  it("drops the user and the password together", () => {
    const lines = jobsDoctorLines(
      input({
        redisUrl: "redis://admin:hunter2@cache.internal:6380/2",
        redis: { status: "unreachable", reason: "timeout" },
      }),
    );

    expect(lines).toEqual([
      "jobs: cannot reach Redis at redis://cache.internal:6380/2: timeout",
    ]);
  });

  it("prints an invalid URL placeholder instead of the raw string", () => {
    expect(
      jobsDoctorLines(
        input({
          redisUrl: "not a url:secret",
          redis: { status: "unreachable", reason: "boom" },
        }),
      ),
    ).toEqual(["jobs: cannot reach Redis at redis://<invalid url>: boom"]);
  });
});

describe("jobsDoctorLines: worker heartbeats", () => {
  it("reports no worker when there are no heartbeats", () => {
    expect(jobsDoctorLines(input())).toEqual([NO_WORKER_LINE]);
  });

  it("names the configured prefix in the no-worker line", () => {
    expect(jobsDoctorLines(input({ prefix: "my-shop" }))).toEqual([
      "jobs: no worker is running (no heartbeat under my-shop:workers:*): jobs are queued but nothing processes them",
    ]);
  });

  it("counts a heartbeat exactly 60000 ms old as live", () => {
    expect(jobsDoctorLines(input(withHeartbeats(940_000)))).toEqual([
      "jobs: 1 worker running",
    ]);
  });

  it("counts a heartbeat 60001 ms old as stale", () => {
    expect(jobsDoctorLines(input(withHeartbeats(939_999)))).toEqual([
      NO_WORKER_LINE,
    ]);
  });

  it("reports no worker when every heartbeat is stale", () => {
    expect(jobsDoctorLines(input(withHeartbeats(1, 2, 500_000)))).toEqual([
      NO_WORKER_LINE,
    ]);
  });

  it("uses the singular for one worker and the plural for two", () => {
    expect(jobsDoctorLines(input(withHeartbeats(NOW)))).toEqual([
      "jobs: 1 worker running",
    ]);
    expect(jobsDoctorLines(input(withHeartbeats(NOW, NOW - 10)))).toEqual([
      "jobs: 2 workers running",
    ]);
  });

  it("counts only the live workers among a fresh and a stale one", () => {
    expect(jobsDoctorLines(input(withHeartbeats(NOW - 5, 10)))).toEqual([
      "jobs: 1 worker running",
    ]);
  });

  it("counts three live workers", () => {
    expect(jobsDoctorLines(input(withHeartbeats(NOW, NOW, NOW)))).toEqual([
      "jobs: 3 workers running",
    ]);
  });

  it("counts a heartbeat from the future as live", () => {
    expect(jobsDoctorLines(input(withHeartbeats(NOW + 5_000)))).toEqual([
      "jobs: 1 worker running",
    ]);
  });

  test.prop([fc.integer({ min: 0, max: 60_000 })])(
    "a heartbeat of age %i ms is live",
    (age) => {
      expect(jobsDoctorLines(input(withHeartbeats(NOW - age)))).toEqual([
        "jobs: 1 worker running",
      ]);
    },
  );

  test.prop([fc.integer({ min: 60_001, max: 5_000_000 })])(
    "a heartbeat of age %i ms is stale",
    (age) => {
      expect(jobsDoctorLines(input(withHeartbeats(NOW - age)))).toEqual([
        NO_WORKER_LINE,
      ]);
    },
  );
});

describe("redactRedisUrl", () => {
  it("drops the user and the password and keeps host, port and database", () => {
    expect(redactRedisUrl("redis://user:secret@cache.internal:6380/2")).toBe(
      "redis://cache.internal:6380/2",
    );
  });

  it("drops a password without a user", () => {
    expect(redactRedisUrl("redis://:pw@localhost:6379")).toBe(
      "redis://localhost:6379",
    );
  });

  it("drops a user without a password", () => {
    expect(redactRedisUrl("redis://user@localhost:6379")).toBe(
      "redis://localhost:6379",
    );
  });

  it("keeps the rediss scheme", () => {
    expect(redactRedisUrl("rediss://user:secret@cache.internal:6380/0")).toBe(
      "rediss://cache.internal:6380/0",
    );
  });

  it("returns a URL without credentials unchanged", () => {
    expect(redactRedisUrl("redis://localhost:6379")).toBe(
      "redis://localhost:6379",
    );
  });

  it("returns a URL with a database and no credentials unchanged", () => {
    expect(redactRedisUrl("redis://localhost:6379/15")).toBe(
      "redis://localhost:6379/15",
    );
  });

  it("drops a percent-encoded password", () => {
    expect(redactRedisUrl("redis://u:p%40ss%3Aword@localhost:6379/1")).toBe(
      "redis://localhost:6379/1",
    );
  });

  it.each(["", "not a url", "://nohost"])(
    "replaces the unparsable string %j with a placeholder",
    (raw) => {
      expect(redactRedisUrl(raw)).toBe("redis://<invalid url>");
    },
  );

  test.prop([
    fc.stringMatching(/^[a-z]{1,8}$/),
    fc.stringMatching(/^[A-Za-z0-9]{4,12}$/),
    fc.integer({ min: 1, max: 65_535 }),
    fc.integer({ min: 0, max: 15 }),
  ])("never prints the password of %s:%s", (user, secret, port, database) => {
    const redacted = redactRedisUrl(
      `redis://${user}:PW${secret}@cache.internal:${port}/${database}`,
    );

    expect(redacted).toBe(`redis://cache.internal:${port}/${database}`);
    expect(redacted).not.toContain(`PW${secret}`);
  });
});

describe("declaresSchedules", () => {
  it.each([
    "export const schedules = defineSchedules({})",
    "export const schedules: ScheduleMap = {};",
    "export { schedules };",
    "export { jobs, schedules };",
    "export default defineGatoConfig({ schedules: {} })",
    'import { x } from "y";\nexport default defineGatoConfig({\n  schedules: { a: {} },\n});',
  ])("is true for %j", (source) => {
    expect(declaresSchedules(source)).toBe(true);
  });

  it.each([
    "// schedules go here",
    "/* schedules */\nexport const jobs = {};",
    "// export const schedules = defineSchedules({})",
    'const label = "schedules"',
    'const code = "export const schedules = 1"',
    "export const scheduleLabel = 1",
    "export const schedulesCount = 1",
    "const schedules = {};",
    "",
  ])("is false for %j", (source) => {
    expect(declaresSchedules(source)).toBe(false);
  });

  it("is true when a comment is followed by a real declaration", () => {
    expect(
      declaresSchedules(
        "// schedules\nexport const schedules = defineSchedules({})",
      ),
    ).toBe(true);
  });

  test.prop([fc.stringMatching(/^[a-zA-Z0-9 ]{0,30}$/)])(
    "a line comment of %j never makes a source declare schedules",
    (text) => {
      expect(
        declaresSchedules(`// schedules ${text}\nexport const x = 1`),
      ).toBe(false);
    },
  );
});
