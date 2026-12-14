import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  formatJsonLine,
  resolveLogFormat,
  resolveLogThreshold,
  type LogRecord,
} from "../index";

const baseRecord: LogRecord = {
  time: "2026-12-14T10:00:00.000Z",
  level: "info",
  message: "hello",
  service: "acme",
  attributes: {},
};

describe("resolveLogThreshold", () => {
  it.each([
    ["debug", "debug"],
    ["info", "info"],
    ["warn", "warn"],
    ["error", "error"],
    ["silent", "silent"],
    [" WARN ", "warn"],
    ["Silent", "silent"],
    ["\tDebug\n", "debug"],
    [undefined, "info"],
    ["", "info"],
    ["   ", "info"],
    ["verbose", "info"],
    ["warning", "info"],
    ["toString", "info"],
    ["__proto__", "info"],
  ])("%j -> %s", (value, expected) => {
    expect(resolveLogThreshold(value)).toBe(expected);
  });

  test.prop([
    fc
      .string()
      .filter(
        (value) =>
          !["debug", "info", "warn", "error", "silent"].includes(
            value.trim().toLowerCase(),
          ),
      ),
  ])("any unknown value resolves to info", (value) => {
    expect(resolveLogThreshold(value)).toBe("info");
  });

  test.prop([
    fc.constantFrom("debug", "info", "warn", "error", "silent"),
    fc.constantFrom("", " ", "\t", "\n "),
    fc.constantFrom("", " ", "\t", "\n "),
    fc.boolean(),
  ])(
    "known names survive padding and case changes",
    (name, left, right, upper) => {
      const decorated = `${left}${upper ? name.toUpperCase() : name}${right}`;
      expect(resolveLogThreshold(decorated)).toBe(name);
    },
  );
});

describe("resolveLogFormat", () => {
  it.each([
    [{ NODE_ENV: "development" }, "pretty"],
    [{ NODE_ENV: "test" }, "pretty"],
    [{}, "pretty"],
    [{ NODE_ENV: "production" }, "json"],
    [
      {
        NODE_ENV: "production",
        OTEL_EXPORTER_OTLP_ENDPOINT: "http://x:4318",
      },
      "none",
    ],
    [{ NODE_ENV: "production", OTEL_EXPORTER_OTLP_ENDPOINT: "" }, "json"],
    [{ NODE_ENV: "production", TARGET_ENV: "local" }, "pretty"],
    [{ NODE_ENV: "production", TARGET_ENV: "test" }, "pretty"],
    [{ NODE_ENV: "production", TARGET_ENV: "staging" }, "json"],
    [{ NODE_ENV: "production", TARGET_ENV: "production" }, "json"],
    [{ NODE_ENV: "development", LOG_FORMAT: " JSON " }, "json"],
    [{ NODE_ENV: "production", LOG_FORMAT: "pretty" }, "pretty"],
    [{ NODE_ENV: "production", LOG_FORMAT: "none" }, "none"],
    [{ NODE_ENV: "development", LOG_FORMAT: "none" }, "none"],
    [
      {
        NODE_ENV: "production",
        LOG_FORMAT: "json",
        OTEL_EXPORTER_OTLP_ENDPOINT: "http://x:4318",
      },
      "json",
    ],
    [{ NODE_ENV: "production", LOG_FORMAT: "xml" }, "json"],
    [{ NODE_ENV: "production", LOG_FORMAT: "" }, "json"],
    [
      {
        NODE_ENV: "development",
        OTEL_EXPORTER_OTLP_ENDPOINT: "http://x:4318",
      },
      "pretty",
    ],
  ])("%j -> %s", (env, expected) => {
    expect(resolveLogFormat(env)).toBe(expected);
  });
});

describe("formatJsonLine", () => {
  it("serializes the fixed fields in order and ends with one newline", () => {
    expect(formatJsonLine(baseRecord)).toBe(
      '{"time":"2026-12-14T10:00:00.000Z","level":"info","msg":"hello","service":"acme"}\n',
    );
  });

  it("flattens attributes after the fixed fields", () => {
    expect(
      formatJsonLine({
        ...baseRecord,
        attributes: { queue: "mail", attempt: 2, ok: true },
      }),
    ).toBe(
      '{"time":"2026-12-14T10:00:00.000Z","level":"info","msg":"hello","service":"acme","queue":"mail","attempt":2,"ok":true}\n',
    );
  });

  it("prefixes attributes that collide with reserved keys", () => {
    expect(
      formatJsonLine({
        ...baseRecord,
        attributes: { msg: "x", level: "y", time: "z", service: "w" },
      }),
    ).toBe(
      '{"time":"2026-12-14T10:00:00.000Z","level":"info","msg":"hello","service":"acme","attr.msg":"x","attr.level":"y","attr.time":"z","attr.service":"w"}\n',
    );
  });

  it("appends trace_id and span_id last when present", () => {
    expect(
      formatJsonLine({
        ...baseRecord,
        attributes: { a: 1 },
        traceId: "0af7651916cd43dd8448eb211c80319c",
        spanId: "b7ad6b7169203331",
      }),
    ).toBe(
      '{"time":"2026-12-14T10:00:00.000Z","level":"info","msg":"hello","service":"acme","a":1,"trace_id":"0af7651916cd43dd8448eb211c80319c","span_id":"b7ad6b7169203331"}\n',
    );
  });

  it("omits trace fields when absent", () => {
    expect(formatJsonLine(baseRecord)).not.toContain("trace_id");
    expect(formatJsonLine(baseRecord)).not.toContain("span_id");
  });

  it("escapes newlines inside the message", () => {
    expect(formatJsonLine({ ...baseRecord, message: "a\nb" })).toBe(
      '{"time":"2026-12-14T10:00:00.000Z","level":"info","msg":"a\\nb","service":"acme"}\n',
    );
  });

  test.prop([
    fc.string(),
    fc.dictionary(
      fc.string().filter((key) => key !== "__proto__"),
      fc.string(),
    ),
  ])(
    "one line ending in a single newline and the message survives a parse",
    (message, attributes) => {
      const line = formatJsonLine({ ...baseRecord, message, attributes });

      expect(line.endsWith("\n")).toBe(true);
      expect(line.split("\n")).toHaveLength(2);
      expect(JSON.parse(line).msg).toBe(message);
    },
  );
});
