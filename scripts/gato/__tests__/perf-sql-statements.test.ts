import { describe, expect, it } from "vitest";
import { countStatements } from "../perf/sql-statements";

describe("countStatements", () => {
  it("counts a prepared query once, on its execute line", () => {
    const log = [
      '2026-12-23 14:19:26.079 UTC [15613] LOG:  duration: 0.469 ms  parse <unnamed>: SELECT 1 AS "one" WHERE $1::text IS NOT NULL',
      '2026-12-23 14:19:26.079 UTC [15613] LOG:  duration: 0.123 ms  bind <unnamed>: SELECT 1 AS "one" WHERE $1::text IS NOT NULL',
      "2026-12-23 14:19:26.079 UTC [15613] DETAIL:  parameters: $1 = 'a'",
      '2026-12-23 14:19:26.079 UTC [15613] LOG:  duration: 0.007 ms  execute <unnamed>: SELECT 1 AS "one" WHERE $1::text IS NOT NULL',
      "2026-12-23 14:19:26.079 UTC [15613] DETAIL:  parameters: $1 = 'a'",
    ].join("\n");

    expect(countStatements(log)).toBe(1);
  });

  it("counts a named prepared query", () => {
    expect(
      countStatements(
        "2026-12-23 14:19:26.080 UTC [15613] LOG:  duration: 0.001 ms  execute s1: SELECT 3 WHERE $1::int > 0",
      ),
    ).toBe(1);
  });

  it("counts a query sent as plain text once, also over several lines", () => {
    const log = [
      "2026-12-23 14:19:26.081 UTC [15613] LOG:  duration: 0.012 ms  statement: SELECT 4;",
      "\tSELECT 5",
    ].join("\n");

    expect(countStatements(log)).toBe(1);
  });

  it("does not count log text inside a multi-line query or its parameters", () => {
    const log = [
      "2026-12-23 14:19:26.080 UTC [15613] LOG:  duration: 0.001 ms  execute <unnamed>: ",
      "\t  SELECT 2",
      "\t  WHERE $1::text = 'x",
      "\tLOG:  duration: 0.1 ms  statement: SELECT 9'",
      "2026-12-23 14:19:26.080 UTC [15613] DETAIL:  parameters: $1 = 'line",
      "\t2026-12-23 14:19:26.080 UTC [15613] LOG:  duration: 1 ms  statement: SELECT 3'",
    ].join("\n");

    expect(countStatements(log)).toBe(1);
  });

  it("counts one query whose text quotes a log line", () => {
    expect(
      countStatements(
        "2026-12-23 14:19:26.081 UTC [15613] LOG:  duration: 0.012 ms  statement: SELECT 'LOG:  duration: 1 ms  statement: SELECT 3'",
      ),
    ).toBe(1);
  });

  it("does not count transaction control", () => {
    const log = [
      "2026-12-23 14:19:26.078 UTC [15613] LOG:  duration: 0.062 ms  statement: BEGIN",
      "2026-12-23 14:19:26.079 UTC [15613] LOG:  duration: 0.010 ms  statement: SAVEPOINT s1",
      "2026-12-23 14:19:26.080 UTC [15613] LOG:  duration: 0.007 ms  execute <unnamed>: UPDATE sessions SET token = $1",
      "2026-12-23 14:19:26.080 UTC [15613] LOG:  duration: 0.010 ms  statement: RELEASE SAVEPOINT s1",
      "2026-12-23 14:19:26.081 UTC [15613] LOG:  duration: 0.005 ms  statement: ROLLBACK",
      "2026-12-23 14:19:26.082 UTC [15613] LOG:  duration: 0.034 ms  statement: COMMIT",
      "2026-12-23 14:19:26.082 UTC [15613] LOG:  duration: 0.010 ms  execute <unnamed>: COMMIT",
    ].join("\n");

    expect(countStatements(log)).toBe(1);
  });

  it("counts a query that only mentions a transaction word", () => {
    expect(
      countStatements(
        "2026-12-23 14:19:26.081 UTC [15613] LOG:  duration: 0.012 ms  statement: SELECT 'COMMIT'",
      ),
    ).toBe(1);
  });

  it("does not count other server messages", () => {
    const log = [
      "2026-12-23 14:19:26.081 UTC [15613] ERROR:  division by zero",
      "2026-12-23 14:19:26.081 UTC [15613] STATEMENT:  SELECT 1/0",
      "2026-12-23 14:19:26.082 UTC [15613] WARNING:  there is no transaction in progress",
      "2026-12-23 14:20:00.000 UTC [27] LOG:  checkpoint starting: time",
      "",
    ].join("\n");

    expect(countStatements(log)).toBe(0);
  });

  it("counts every query of a page", () => {
    const log = [
      "2026-12-23 14:19:26.079 UTC [15613] LOG:  duration: 0.007 ms  execute <unnamed>: SELECT id FROM sessions",
      "2026-12-23 14:19:26.079 UTC [15614] LOG:  duration: 12.5 ms  execute <unnamed>: SELECT id FROM users",
      "2026-12-23 14:19:26.080 UTC [15613] LOG:  duration: 1300.007 ms  statement: SELECT id FROM members",
      "",
    ].join("\n");

    expect(countStatements(log)).toBe(3);
  });

  it("counts nothing in an empty log", () => {
    expect(countStatements("")).toBe(0);
  });
});
