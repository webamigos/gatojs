// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { checkEnv, verifyEnvOnStartup } from "@gatojs/env";
import { afterEach, describe, expect, it, vi } from "vitest";
import { project } from "@/shared/config/project";
import { envSchema, readJobsEnv, type JobsEnv } from "../env";

const REDIS_URL = "redis://localhost:6379";
const REQUIRED_MESSAGE =
  "REDIS_URL is required when the jobs module is enabled";
const SCHEME_MESSAGE = "must be a redis:// or rediss:// URL";
const DOUBLE_PASSWORD_MESSAGE = "must not be set when REDIS_URL has a password";
const POSITIVE_INTEGER_MESSAGE = "must be a positive integer";
const PORT_MESSAGE = "must be a port number from 1 to 65535";
const PREFIX_MESSAGE = "must match ^[a-z0-9_-]+$";
const SHORT_PASSWORD_MESSAGE = "must be at least 16 characters";
const MISSING_PASSWORD_MESSAGE =
  "the worker dashboard is half-configured: JOBS_DASHBOARD_USER, JOBS_DASHBOARD_PASSWORD must all be set or all be omitted (missing: JOBS_DASHBOARD_PASSWORD)";
const MISSING_USER_MESSAGE =
  "the worker dashboard is half-configured: JOBS_DASHBOARD_USER, JOBS_DASHBOARD_PASSWORD must all be set or all be omitted (missing: JOBS_DASHBOARD_USER)";

const DEFAULTS: JobsEnv = {
  REDIS_URL,
  REDIS_PASSWORD: undefined,
  JOBS_CONCURRENCY: 5,
  JOBS_PREFIX: project.slug,
  JOBS_SHUTDOWN_TIMEOUT_MS: 25000,
  JOBS_WORKER_PORT: 3100,
  JOBS_DB_POOL_MAX: 20,
  JOBS_DASHBOARD_USER: undefined,
  JOBS_DASHBOARD_PASSWORD: undefined,
  JOBS_DASHBOARD_READ_ONLY: true,
  JOBS_MAX_ENVELOPE_BYTES: 65536,
};

const validCore = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/wa",
  BETTER_AUTH_SECRET: "s".repeat(32),
  APP_URL: "http://localhost:3000",
  EMAIL_FROM: "Gato Project <noreply@example.com>",
};

function parse(input: Record<string, string | undefined>) {
  return envSchema.safeParse({ REDIS_URL, ...input });
}

function issuesOf(result: ReturnType<typeof parse>) {
  expect(result.success).toBe(false);
  return (result.error?.issues ?? []).map(({ path, message }) => ({
    path,
    message,
  }));
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("jobs envSchema defaults", () => {
  it("defaults JOBS_PREFIX to the project slug, which is a valid prefix", () => {
    expect(project.slug).toMatch(/^[a-z0-9_-]+$/);
    expect(envSchema.parse({ REDIS_URL }).JOBS_PREFIX).toBe(project.slug);
  });

  it("fills every default when only REDIS_URL is set", () => {
    expect(envSchema.safeParse({ REDIS_URL })).toStrictEqual({
      success: true,
      data: DEFAULTS,
    });
  });

  it("treats blank strings as unset for every optional variable", () => {
    expect(
      parse({
        REDIS_PASSWORD: "",
        JOBS_CONCURRENCY: "",
        JOBS_PREFIX: "",
        JOBS_SHUTDOWN_TIMEOUT_MS: "  ",
        JOBS_WORKER_PORT: "",
        JOBS_DB_POOL_MAX: "",
        JOBS_DASHBOARD_USER: "",
        JOBS_DASHBOARD_PASSWORD: "",
        JOBS_DASHBOARD_READ_ONLY: "",
        JOBS_MAX_ENVELOPE_BYTES: "",
      }).data,
    ).toStrictEqual(DEFAULTS);
  });

  it("returns only the jobs variables, without unrelated keys", () => {
    expect(
      envSchema.parse({ REDIS_URL, NODE_ENV: "production", OTHER: "x" }),
    ).toStrictEqual(DEFAULTS);
  });
});

describe("REDIS_URL", () => {
  it.each([
    ["unset", undefined],
    ["empty", ""],
    ["blank", "   "],
  ])("is required when it is %s", (_label, value) => {
    expect(issuesOf(parse({ REDIS_URL: value }))).toEqual([
      { path: ["REDIS_URL"], message: REQUIRED_MESSAGE },
    ]);
  });

  it.each(["http://localhost:6379", "localhost:6379"])(
    "rejects %j with the scheme message",
    (value) => {
      expect(issuesOf(parse({ REDIS_URL: value }))).toEqual([
        { path: ["REDIS_URL"], message: SCHEME_MESSAGE },
      ]);
    },
  );

  it("accepts a TLS rediss:// URL", () => {
    expect(
      parse({ REDIS_URL: "rediss://cache.example.com:6380" }).data,
    ).toEqual({ ...DEFAULTS, REDIS_URL: "rediss://cache.example.com:6380" });
  });
});

describe("REDIS_PASSWORD", () => {
  it.each(["other", "pw"])(
    "rejects REDIS_PASSWORD %j when the URL has its own password",
    (password) => {
      expect(
        issuesOf(
          parse({
            REDIS_URL: "redis://:pw@localhost:6379",
            REDIS_PASSWORD: password,
          }),
        ),
      ).toEqual([
        { path: ["REDIS_PASSWORD"], message: DOUBLE_PASSWORD_MESSAGE },
      ]);
    },
  );

  it("accepts a URL with a password when REDIS_PASSWORD is blank", () => {
    expect(
      parse({ REDIS_URL: "redis://:pw@localhost:6379", REDIS_PASSWORD: "" })
        .data,
    ).toStrictEqual({
      ...DEFAULTS,
      REDIS_URL: "redis://:pw@localhost:6379",
      REDIS_PASSWORD: undefined,
    });
  });

  it("accepts REDIS_PASSWORD with a URL that has none", () => {
    expect(parse({ REDIS_PASSWORD: "secret" }).data).toStrictEqual({
      ...DEFAULTS,
      REDIS_PASSWORD: "secret",
    });
  });
});

describe("REDIS_URL that cannot be used, with and without REDIS_PASSWORD", () => {
  it.each([
    ["cannot be read", "redis://user:fake#part@host:6379", "pw"],
    ["is plain text", "not a url", "pw"],
    ["has another scheme", "http://host", "pw"],
    ["cannot be read", "redis://user:fake#part@host:6379", undefined],
    ["is plain text", "not a url", undefined],
  ])(
    "names only REDIS_URL when the address %s (%j, REDIS_PASSWORD %j)",
    (_label, url, password) => {
      expect(
        issuesOf(parse({ REDIS_URL: url, REDIS_PASSWORD: password })),
      ).toEqual([{ path: ["REDIS_URL"], message: SCHEME_MESSAGE }]);
    },
  );

  it("does not repeat an address that cannot be read in the result", () => {
    const result = parse({
      REDIS_URL: "redis://user:fake#part@host:6379",
      REDIS_PASSWORD: "pw",
    });

    expect(result.success).toBe(false);
    const report = JSON.stringify(result.error?.issues);
    expect(report).not.toContain("fake");
    expect(report).not.toContain("part@host");
  });

  it("names REDIS_URL and REDIS_PASSWORD when an http:// address has its own password", () => {
    expect(
      issuesOf(parse({ REDIS_URL: "http://u:p@host", REDIS_PASSWORD: "pw" })),
    ).toEqual([
      { path: ["REDIS_URL"], message: SCHEME_MESSAGE },
      { path: ["REDIS_PASSWORD"], message: DOUBLE_PASSWORD_MESSAGE },
    ]);
  });
});

describe.each([
  ["JOBS_CONCURRENCY"],
  ["JOBS_DB_POOL_MAX"],
  ["JOBS_SHUTDOWN_TIMEOUT_MS"],
  ["JOBS_MAX_ENVELOPE_BYTES"],
])("%s", (key) => {
  it.each(["0", "1.5", "abc", "-3"])(
    "rejects %j as not a positive integer",
    (value) => {
      expect(issuesOf(parse({ [key]: value }))).toEqual([
        { path: [key], message: POSITIVE_INTEGER_MESSAGE },
      ]);
    },
  );

  it('reads "8" as the number 8', () => {
    expect(parse({ [key]: "8" }).data).toStrictEqual({ ...DEFAULTS, [key]: 8 });
  });

  it('trims surrounding whitespace, reading " 8 " as the number 8', () => {
    expect(parse({ [key]: " 8 " }).data).toStrictEqual({
      ...DEFAULTS,
      [key]: 8,
    });
  });

  it("accepts 1 as the smallest value", () => {
    expect(parse({ [key]: "1" }).data).toStrictEqual({ ...DEFAULTS, [key]: 1 });
  });
});

test.prop([fc.integer({ min: 1, max: 1_000_000 })])(
  "reads any positive integer JOBS_CONCURRENCY written as text as that number",
  (concurrency) => {
    expect(
      parse({ JOBS_CONCURRENCY: String(concurrency) }).data?.JOBS_CONCURRENCY,
    ).toBe(concurrency);
  },
);

describe("JOBS_MAX_ENVELOPE_BYTES", () => {
  it("defaults to 65536 when absent", () => {
    expect(envSchema.parse({ REDIS_URL }).JOBS_MAX_ENVELOPE_BYTES).toBe(65536);
  });

  it('reads " 1024 " as the number 1024', () => {
    expect(parse({ JOBS_MAX_ENVELOPE_BYTES: " 1024 " }).data).toStrictEqual({
      ...DEFAULTS,
      JOBS_MAX_ENVELOPE_BYTES: 1024,
    });
  });

  it.each(["0", "-1", "abc"])("rejects %j", (value) => {
    expect(issuesOf(parse({ JOBS_MAX_ENVELOPE_BYTES: value }))).toEqual([
      { path: ["JOBS_MAX_ENVELOPE_BYTES"], message: POSITIVE_INTEGER_MESSAGE },
    ]);
  });
});

describe("JOBS_WORKER_PORT", () => {
  it.each(["0", "65536"])("rejects %j", (value) => {
    expect(issuesOf(parse({ JOBS_WORKER_PORT: value }))).toEqual([
      { path: ["JOBS_WORKER_PORT"], message: PORT_MESSAGE },
    ]);
  });

  it.each([
    ["65535", 65535],
    ["1", 1],
  ])("accepts %j", (value, expected) => {
    expect(parse({ JOBS_WORKER_PORT: value }).data).toStrictEqual({
      ...DEFAULTS,
      JOBS_WORKER_PORT: expected,
    });
  });

  it.each(["1.5", "3100.5"])("rejects the fractional port %j", (value) => {
    expect(issuesOf(parse({ JOBS_WORKER_PORT: value }))).toEqual([
      { path: ["JOBS_WORKER_PORT"], message: PORT_MESSAGE },
    ]);
  });

  test.prop([fc.integer({ min: 1, max: 65535 })])(
    "reads any port from 1 to 65535 written as text as that number",
    (port) => {
      expect(
        parse({ JOBS_WORKER_PORT: String(port) }).data?.JOBS_WORKER_PORT,
      ).toBe(port);
    },
  );

  it('trims surrounding whitespace, reading " 3100 " as the number 3100', () => {
    expect(parse({ JOBS_WORKER_PORT: " 3100 " }).data).toStrictEqual({
      ...DEFAULTS,
      JOBS_WORKER_PORT: 3100,
    });
  });

  it("rejects a value that is not a number on JOBS_WORKER_PORT", () => {
    expect(
      issuesOf(parse({ JOBS_WORKER_PORT: "abc" })).map(({ path }) => path),
    ).toEqual([["JOBS_WORKER_PORT"]]);
  });
});

describe("JOBS_PREFIX", () => {
  it.each(["My_App", "a:b"])("rejects %j", (value) => {
    expect(issuesOf(parse({ JOBS_PREFIX: value }))).toEqual([
      { path: ["JOBS_PREFIX"], message: PREFIX_MESSAGE },
    ]);
  });

  it("accepts acme_2-x", () => {
    expect(parse({ JOBS_PREFIX: "acme_2-x" }).data).toStrictEqual({
      ...DEFAULTS,
      JOBS_PREFIX: "acme_2-x",
    });
  });
});

describe("worker dashboard credentials", () => {
  it("rejects a user without a password", () => {
    expect(issuesOf(parse({ JOBS_DASHBOARD_USER: "admin" }))).toEqual([
      { path: ["JOBS_DASHBOARD_USER"], message: MISSING_PASSWORD_MESSAGE },
    ]);
  });

  it("rejects a password without a user", () => {
    expect(
      issuesOf(parse({ JOBS_DASHBOARD_PASSWORD: "p".repeat(16) })),
    ).toEqual([
      { path: ["JOBS_DASHBOARD_USER"], message: MISSING_USER_MESSAGE },
    ]);
  });

  it("rejects a 15-character password", () => {
    expect(
      issuesOf(
        parse({
          JOBS_DASHBOARD_USER: "admin",
          JOBS_DASHBOARD_PASSWORD: "x".repeat(15),
        }),
      ),
    ).toEqual([
      { path: ["JOBS_DASHBOARD_PASSWORD"], message: SHORT_PASSWORD_MESSAGE },
    ]);
  });

  it("accepts a 16-character password with a user", () => {
    expect(
      parse({
        JOBS_DASHBOARD_USER: "admin",
        JOBS_DASHBOARD_PASSWORD: "x".repeat(16),
      }).data,
    ).toStrictEqual({
      ...DEFAULTS,
      JOBS_DASHBOARD_USER: "admin",
      JOBS_DASHBOARD_PASSWORD: "xxxxxxxxxxxxxxxx",
    });
  });
});

describe("JOBS_DASHBOARD_READ_ONLY", () => {
  it.each([
    ["false", false],
    ["true", true],
    ["", true],
    [undefined, true],
  ] as const)("%j → %s", (value, expected) => {
    expect(parse({ JOBS_DASHBOARD_READ_ONLY: value }).data).toStrictEqual({
      ...DEFAULTS,
      JOBS_DASHBOARD_READ_ONLY: expected,
    });
  });

  it('rejects "no" on JOBS_DASHBOARD_READ_ONLY', () => {
    expect(
      issuesOf(parse({ JOBS_DASHBOARD_READ_ONLY: "no" })).map(
        ({ path }) => path,
      ),
    ).toEqual([["JOBS_DASHBOARD_READ_ONLY"]]);
  });
});

describe("readJobsEnv", () => {
  it("parses the given source", () => {
    expect(
      readJobsEnv({ REDIS_URL: "redis://cache:6379", JOBS_CONCURRENCY: "2" }),
    ).toStrictEqual({
      ...DEFAULTS,
      REDIS_URL: "redis://cache:6379",
      JOBS_CONCURRENCY: 2,
    });
  });

  it("throws when the given source has no REDIS_URL", () => {
    expect(() => readJobsEnv({})).toThrow(REQUIRED_MESSAGE);
  });

  it("reads process.env when no source is given", () => {
    vi.stubEnv("REDIS_URL", "redis://from-process:6379");
    vi.stubEnv("JOBS_PREFIX", "from-process");

    expect(readJobsEnv()).toMatchObject({
      REDIS_URL: "redis://from-process:6379",
      JOBS_PREFIX: "from-process",
    });
  });
});

describe("startup report with the jobs module", () => {
  it("names REDIS_URL when it is missing", () => {
    expect(checkEnv(validCore, [envSchema])).toEqual({
      ok: false,
      issues: [{ name: "REDIS_URL", message: REQUIRED_MESSAGE }],
    });
  });

  it("names REDIS_URL when the address cannot be read and REDIS_PASSWORD is set", () => {
    const errors: string[] = [];
    const exitCodes: number[] = [];

    verifyEnvOnStartup(
      {
        ...validCore,
        REDIS_URL: "redis://user:fake#part@host:6379",
        REDIS_PASSWORD: "pw",
      },
      {
        error: (message) => errors.push(message),
        warn: () => undefined,
        exit: (code) => exitCodes.push(code),
      },
      [envSchema],
    );

    expect(errors).toEqual([
      "Invalid environment variables (1):\n- REDIS_URL: must be a redis:// or rediss:// URL",
    ]);
    expect(exitCodes).toEqual([1]);
  });

  it("passes with REDIS_URL set", () => {
    expect(checkEnv({ ...validCore, REDIS_URL }, [envSchema])).toMatchObject({
      ok: true,
    });
  });
});

describe("REDIS_URL shared with the core schema", () => {
  const core = {
    DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/wa",
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    EMAIL_FROM: "Gato Project <noreply@example.com>",
  };

  it("jobs still requires REDIS_URL although core treats it as optional", () => {
    const result = checkEnv(core, [envSchema]);

    expect(result).toEqual({
      ok: false,
      issues: [{ name: "REDIS_URL", message: REQUIRED_MESSAGE }],
    });
  });

  it("an empty REDIS_URL still gives the single jobs required message", () => {
    const result = checkEnv({ ...core, REDIS_URL: "" }, [envSchema]);

    expect(result).toEqual({
      ok: false,
      issues: [{ name: "REDIS_URL", message: REQUIRED_MESSAGE }],
    });
  });

  it("an http:// REDIS_URL is rejected with the scheme message and nothing else", () => {
    const result = checkEnv({ ...core, REDIS_URL: "http://x" }, [envSchema]);

    expect(result.ok).toBe(false);
    const issues = result.ok ? [] : result.issues;
    expect(issues.length).toBeGreaterThan(0);
    for (const issue of issues) {
      expect(issue).toEqual({ name: "REDIS_URL", message: SCHEME_MESSAGE });
    }
  });

  it("a valid REDIS_URL passes with core and jobs together", () => {
    const result = checkEnv({ ...core, REDIS_URL }, [envSchema]);

    expect(result.ok).toBe(true);
  });
});
