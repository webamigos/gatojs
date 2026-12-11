import { describe, expect, it } from "vitest";
import { databaseRows, refusalCount } from "../database";
import { logRows } from "../logs";
import { entry, queryEntry } from "./test-entries";

describe("refusalCount counts only tenant-scope entries", () => {
  it("ignores other kinds whose data says refused", () => {
    expect(
      refusalCount([
        entry(1, "query", {
          sql: "SELECT 1",
          durationMs: 1,
          outcome: "refused",
        }),
        entry(2, "command", { key: "x", outcome: "refused" }),
        entry(3, "log", { level: "info", message: "m", outcome: "refused" }),
      ]),
    ).toBe(0);
  });

  it("counts a tenant-scope refusal beside them", () => {
    expect(
      refusalCount([
        entry(1, "command", { outcome: "refused" }),
        entry(2, "tenant-scope", {
          model: "Member",
          operation: "findMany",
          outcome: "refused",
          reason: null,
        }),
      ]),
    ).toBe(1);
  });
});

describe("malformed field shapes", () => {
  it.each([{ a: 1 }, 42, null, ["x"]])(
    "logRows skips a log whose message is %j",
    (message) => {
      const rows = logRows(
        [
          entry(1, "log", { level: "info", message, attributes: {} }),
          entry(2, "log", { level: "info", message: "fine", attributes: {} }),
        ],
        "debug",
      );

      expect(rows.map((row) => row.seq)).toEqual([2]);
    },
  );

  it.each([42, null, { a: 1 }, ["x"]])(
    "databaseRows skips a query whose sql is %j",
    (sql) => {
      const rows = databaseRows([
        entry(1, "query", { sql, durationMs: 1, target: null }),
        queryEntry(2, "SELECT 1", 3),
      ]);

      expect(rows.map((row) => row.seq)).toEqual([2]);
    },
  );
});
