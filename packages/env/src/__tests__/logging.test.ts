import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";
import {
  checkEnv,
  LOG_FORMATS,
  LOG_LEVELS,
  loggingWarnings,
  verifyEnvOnStartup,
  type EnvIssue,
  type EnvSource,
} from "../index";

const validCore = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/wa",
  BETTER_AUTH_SECRET: "s".repeat(32),
  APP_URL: "http://localhost:3000",
  EMAIL_FROM: "Gato Project <noreply@example.com>",
};

const LOG_LEVEL_MESSAGE = "must be one of debug, info, warn, error, silent";
const LOG_FORMAT_MESSAGE = "must be one of pretty, json, none";
const NONE_WITHOUT_ENDPOINT =
  "LOG_FORMAT=none without OTEL_EXPORTER_OTLP_ENDPOINT: logger output is dropped";

function parsed(source: EnvSource) {
  const result = checkEnv({ ...validCore, ...source }, []);
  if (!result.ok) {
    throw new Error(JSON.stringify(result.issues));
  }
  return result.env;
}

function issuesOf(source: EnvSource): EnvIssue[] {
  const result = checkEnv({ ...validCore, ...source }, []);
  return result.ok ? [] : result.issues;
}

function startupWarnings(source: EnvSource): string[] {
  const warn = vi.fn<(message: string) => void>();
  verifyEnvOnStartup(
    { ...validCore, ...source },
    { error: vi.fn(), warn, exit: vi.fn() },
    [],
  );
  return warn.mock.calls.map(([message]) => message);
}

describe("LOG_LEVELS and LOG_FORMATS", () => {
  it("list the allowed values in severity order", () => {
    expect([...LOG_LEVELS]).toEqual([
      "debug",
      "info",
      "warn",
      "error",
      "silent",
    ]);
    expect([...LOG_FORMATS]).toEqual(["pretty", "json", "none"]);
  });
});

describe("LOG_LEVEL in the core env schema", () => {
  it('" WARN " parses to "warn"', () => {
    expect(parsed({ LOG_LEVEL: " WARN " }).LOG_LEVEL).toBe("warn");
  });

  it('"silent" parses to "silent"', () => {
    expect(parsed({ LOG_LEVEL: "silent" }).LOG_LEVEL).toBe("silent");
  });

  it.each(["debug", "info", "warn", "error", "silent"])(
    "%s is accepted unchanged",
    (level) => {
      expect(parsed({ LOG_LEVEL: level }).LOG_LEVEL).toBe(level);
    },
  );

  it('"verbose" is rejected with the allowed values', () => {
    expect(issuesOf({ LOG_LEVEL: "verbose" })).toEqual([
      { name: "LOG_LEVEL", message: LOG_LEVEL_MESSAGE },
    ]);
  });

  it('"trace" is rejected', () => {
    expect(issuesOf({ LOG_LEVEL: "trace" })).toEqual([
      { name: "LOG_LEVEL", message: LOG_LEVEL_MESSAGE },
    ]);
  });

  it("an empty value parses to undefined without an issue", () => {
    expect(issuesOf({ LOG_LEVEL: "" })).toEqual([]);
    expect(parsed({ LOG_LEVEL: "" }).LOG_LEVEL).toBeUndefined();
  });

  it("a blank value parses to undefined without an issue", () => {
    expect(issuesOf({ LOG_LEVEL: "   " })).toEqual([]);
    expect(parsed({ LOG_LEVEL: "   " }).LOG_LEVEL).toBeUndefined();
  });

  it("an unset value parses to undefined", () => {
    expect(parsed({}).LOG_LEVEL).toBeUndefined();
  });

  test.prop([
    fc.constantFrom("debug", "info", "warn", "error", "silent"),
    fc.string({ unit: fc.constantFrom(" ", "\t") }),
    fc.string({ unit: fc.constantFrom(" ", "\t") }),
    fc.boolean(),
  ])(
    "any padding and letter case of an allowed level parses to the lower-case level",
    (level, left, right, upper) => {
      const raw = `${left}${upper ? level.toUpperCase() : level}${right}`;
      const expected = raw.trim() === "" ? undefined : level;
      expect(parsed({ LOG_LEVEL: raw }).LOG_LEVEL).toBe(expected);
    },
  );

  test.prop([fc.string()])(
    "a value outside the allowed set is rejected unless it is blank",
    (raw) => {
      const normalized = raw.trim().toLowerCase();
      fc.pre(
        normalized !== "" &&
          !["debug", "info", "warn", "error", "silent"].includes(normalized),
      );
      expect(issuesOf({ LOG_LEVEL: raw })).toEqual([
        { name: "LOG_LEVEL", message: LOG_LEVEL_MESSAGE },
      ]);
    },
  );
});

describe("LOG_FORMAT in the core env schema", () => {
  it('"json" parses to "json"', () => {
    expect(parsed({ LOG_FORMAT: "json" }).LOG_FORMAT).toBe("json");
  });

  it.each(["pretty", "json", "none"])("%s is accepted unchanged", (format) => {
    expect(parsed({ LOG_FORMAT: format }).LOG_FORMAT).toBe(format);
  });

  it('" None " parses to "none"', () => {
    expect(parsed({ LOG_FORMAT: " None " }).LOG_FORMAT).toBe("none");
  });

  it('"xml" is rejected with the allowed values', () => {
    expect(issuesOf({ LOG_FORMAT: "xml" })).toEqual([
      { name: "LOG_FORMAT", message: LOG_FORMAT_MESSAGE },
    ]);
  });

  it("an empty or blank value parses to undefined without an issue", () => {
    expect(issuesOf({ LOG_FORMAT: "" })).toEqual([]);
    expect(issuesOf({ LOG_FORMAT: "  " })).toEqual([]);
    expect(parsed({ LOG_FORMAT: "" }).LOG_FORMAT).toBeUndefined();
    expect(parsed({ LOG_FORMAT: "  " }).LOG_FORMAT).toBeUndefined();
  });

  it("an unset value parses to undefined", () => {
    expect(parsed({}).LOG_FORMAT).toBeUndefined();
  });

  it("a bad LOG_LEVEL and a bad LOG_FORMAT are both reported", () => {
    expect(issuesOf({ LOG_LEVEL: "loud", LOG_FORMAT: "xml" })).toEqual([
      { name: "LOG_LEVEL", message: LOG_LEVEL_MESSAGE },
      { name: "LOG_FORMAT", message: LOG_FORMAT_MESSAGE },
    ]);
  });

  test.prop([
    fc.constantFrom("pretty", "json", "none"),
    fc.string({ unit: fc.constantFrom(" ", "\t") }),
    fc.boolean(),
  ])(
    "any padding and letter case of an allowed format parses to the lower-case format",
    (format, padding, upper) => {
      const raw = `${padding}${upper ? format.toUpperCase() : format}${padding}`;
      expect(parsed({ LOG_FORMAT: raw }).LOG_FORMAT).toBe(format);
    },
  );

  test.prop([fc.string()])(
    "a value outside the allowed set is rejected unless it is blank",
    (raw) => {
      const normalized = raw.trim().toLowerCase();
      fc.pre(
        normalized !== "" && !["pretty", "json", "none"].includes(normalized),
      );
      expect(issuesOf({ LOG_FORMAT: raw })).toEqual([
        { name: "LOG_FORMAT", message: LOG_FORMAT_MESSAGE },
      ]);
    },
  );
});

describe("loggingWarnings", () => {
  it("LOG_FORMAT=none without an endpoint warns that output is dropped", () => {
    expect(loggingWarnings({ LOG_FORMAT: "none" })).toEqual([
      NONE_WITHOUT_ENDPOINT,
    ]);
  });

  it("LOG_FORMAT=none with an endpoint does not warn", () => {
    expect(
      loggingWarnings({
        LOG_FORMAT: "none",
        OTEL_EXPORTER_OTLP_ENDPOINT: "http://127.0.0.1:4318",
      }),
    ).toEqual([]);
  });

  it("an unset LOG_FORMAT does not warn, with or without an endpoint", () => {
    expect(loggingWarnings({})).toEqual([]);
    expect(
      loggingWarnings({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://127.0.0.1:4318" }),
    ).toEqual([]);
  });

  it.each(["pretty", "json"])(
    "LOG_FORMAT=%s without an endpoint does not warn",
    (format) => {
      expect(loggingWarnings({ LOG_FORMAT: format })).toEqual([]);
    },
  );

  it("an empty endpoint counts as no endpoint", () => {
    expect(
      loggingWarnings({ LOG_FORMAT: "none", OTEL_EXPORTER_OTLP_ENDPOINT: "" }),
    ).toEqual([NONE_WITHOUT_ENDPOINT]);
  });

  test.prop([fc.webUrl()])(
    "LOG_FORMAT=none with any endpoint never warns",
    (endpoint) => {
      expect(
        loggingWarnings({
          LOG_FORMAT: "none",
          OTEL_EXPORTER_OTLP_ENDPOINT: endpoint,
        }),
      ).toEqual([]);
    },
  );
});

describe("verifyEnvOnStartup: logging warnings", () => {
  it("LOG_FORMAT=none without an endpoint warns once and does not exit", () => {
    const warn = vi.fn<(message: string) => void>();
    const exit = vi.fn<(code: number) => void>();
    verifyEnvOnStartup(
      { ...validCore, LOG_FORMAT: "none" },
      { error: vi.fn(), warn, exit },
      [],
    );
    expect(warn.mock.calls).toEqual([[NONE_WITHOUT_ENDPOINT]]);
    expect(exit).not.toHaveBeenCalled();
  });

  it("LOG_FORMAT=none with an endpoint prints no warning", () => {
    expect(
      startupWarnings({
        LOG_FORMAT: "none",
        OTEL_EXPORTER_OTLP_ENDPOINT: "http://127.0.0.1:4318",
      }),
    ).toEqual([]);
  });

  it("an unset LOG_FORMAT prints no warning", () => {
    expect(startupWarnings({})).toEqual([]);
  });

  it("the staging mail warning and the logging warning are both printed", () => {
    expect(
      startupWarnings({ TARGET_ENV: "staging", LOG_FORMAT: "none" }),
    ).toEqual([
      "no mail provider configured for staging: mail is only logged",
      NONE_WITHOUT_ENDPOINT,
    ]);
  });
});
