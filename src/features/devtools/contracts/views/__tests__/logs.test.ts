import { fc, test as fcTest } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { logRow, logRows } from "../logs";
import { entry } from "./test-entries";

function logEntry(
  seq: number,
  level: string,
  attributes: Record<string, unknown> = {},
  message = `m${seq}`,
) {
  return entry(seq, "log", { level, message, attributes });
}

const ALL_LEVELS = ["debug", "info", "warn", "error"] as const;

describe("logRow", () => {
  it("shows the level and message of a log entry", () => {
    expect(logRow(logEntry(7, "warn", {}, "disk almost full"))).toMatchObject({
      seq: 7,
      level: "warn",
      message: "disk almost full",
    });
  });

  it("shows a password attribute of an error entry as [REDACTED]", () => {
    const row = logRow(
      logEntry(1, "error", { password: "hunter2", userId: "u1" }),
    );

    expect(row.attributes).toEqual({ password: "[REDACTED]", userId: "u1" });
    expect(JSON.stringify(row)).not.toContain("hunter2");
  });

  it("redacts a sensitive attribute whatever its level", () => {
    const row = logRow(logEntry(1, "info", { token: "abcdefgh123" }));

    expect(JSON.stringify(row)).not.toContain("abcdefgh123");
  });
});

describe("logRows level filter", () => {
  const entries = ALL_LEVELS.map((level, index) => logEntry(index + 1, level));

  it("keeps warn and error for the warn level", () => {
    expect(
      logRows(entries, "warn")
        .map((row) => row.level)
        .sort(),
    ).toEqual(["error", "warn"]);
  });

  it("keeps only error for the error level", () => {
    expect(logRows(entries, "error").map((row) => row.level)).toEqual([
      "error",
    ]);
  });

  it("keeps info, warn and error for the info level", () => {
    expect(
      logRows(entries, "info")
        .map((row) => row.level)
        .sort(),
    ).toEqual(["error", "info", "warn"]);
  });

  it("keeps every level for the debug level", () => {
    expect(logRows(entries, "debug")).toHaveLength(4);
  });

  it("ignores entries that are not logs", () => {
    const rows = logRows(
      [entry(9, "command", { key: "x" }), logEntry(1, "error")],
      "debug",
    );

    expect(rows.map((row) => row.seq)).toEqual([1]);
  });

  it("is empty for no entries", () => {
    expect(logRows([], "debug")).toEqual([]);
  });

  const KEPT: Record<string, string[]> = {
    debug: ["debug", "info", "warn", "error"],
    info: ["info", "warn", "error"],
    warn: ["warn", "error"],
    error: ["error"],
  };

  fcTest.prop([
    fc.constantFrom(...ALL_LEVELS),
    fc.array(fc.constantFrom(...ALL_LEVELS), { maxLength: 30 }),
  ])(
    "keeps exactly the entries at or above the chosen level",
    (minimum, levels) => {
      const rows = logRows(
        levels.map((level, index) => logEntry(index + 1, level)),
        minimum,
      );

      expect(rows).toHaveLength(
        levels.filter((level) => KEPT[minimum].includes(level)).length,
      );
      expect(rows.every((row) => KEPT[minimum].includes(row.level))).toBe(true);
    },
  );
});
