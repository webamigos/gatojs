import { describe, expect, it } from "vitest";
import { databaseRows, refusalCount } from "../database";
import { DEFAULT_LOG_LEVEL, logRows } from "../logs";
import { requestChildRow, requestChildren, requestRows } from "../requests";
import { entry, queryEntry } from "./test-entries";

const MALFORMED_DATA = [null, "boom", 42, true];

describe("default log level", () => {
  it("is debug", () => {
    expect(DEFAULT_LOG_LEVEL).toBe("debug");
  });
});

describe("malformed entries never throw", () => {
  const validLog = entry(10, "log", {
    level: "info",
    message: "fine",
    attributes: {},
  });

  it.each(MALFORMED_DATA)("logRows skips a log whose data is %j", (data) => {
    const rows = logRows([entry(1, "log", data), validLog], "debug");

    expect(rows.map((row) => row.seq)).toEqual([10]);
  });

  it.each(MALFORMED_DATA)(
    "databaseRows skips a query whose data is %j",
    (data) => {
      const rows = databaseRows([
        entry(1, "query", data, { requestId: "r1" }),
        queryEntry(2, "SELECT 1", 3),
      ]);

      expect(rows.map((row) => row.seq)).toEqual([2]);
    },
  );

  it.each(MALFORMED_DATA)(
    "databaseRows skips a tenant-scope entry whose data is %j",
    (data) => {
      const rows = databaseRows([
        entry(1, "tenant-scope", data),
        queryEntry(2, "SELECT 1", 3),
      ]);

      expect(rows.map((row) => row.seq)).toEqual([2]);
    },
  );

  it.each(MALFORMED_DATA)(
    "requestRows skips a request whose data is %j",
    (data) => {
      const rows = requestRows([
        entry(1, "request", data, { requestId: "r1" }),
        entry(
          2,
          "request",
          {
            method: "GET",
            path: "/ok",
            route: null,
            status: 200,
            type: "other",
            actionId: null,
          },
          { requestId: "r2", durationMs: 1 },
        ),
      ]);

      expect(rows.map((row) => row.title)).toEqual(["GET /ok"]);
    },
  );

  it.each(MALFORMED_DATA)(
    "refusalCount ignores an entry whose data is %j",
    (data) => {
      expect(refusalCount([entry(1, "tenant-scope", data)])).toBe(0);
    },
  );

  it.each(MALFORMED_DATA)(
    "requestChildren keeps a child whose data is %j without reading it",
    (data) => {
      const children = requestChildren(
        [entry(1, "command", data, { requestId: "r1" })],
        "r1",
      );

      expect(children.map((child) => child.seq)).toEqual([1]);
    },
  );

  it.each(MALFORMED_DATA)(
    "requestChildRow labels a command whose data is %j with its kind",
    (data) => {
      expect(requestChildRow(entry(1, "command", data))).toEqual({
        seq: 1,
        kind: "command",
        label: "command",
      });
    },
  );
});
