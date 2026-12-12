import { describe, expect, it } from "vitest";
import { databaseRows, queryRow } from "../database";
import { logRow } from "../logs";
import { requestChildRow } from "../requests";
import { entry, queryEntry } from "./test-entries";

describe("requestChildRow labels", () => {
  it("labels a query with its SQL", () => {
    expect(requestChildRow(queryEntry(1, 'SELECT * FROM "User"', 3))).toEqual({
      seq: 1,
      kind: "query",
      label: 'SELECT * FROM "User"',
    });
  });

  it("labels a log with its message", () => {
    expect(
      requestChildRow(
        entry(2, "log", { level: "info", message: "hello", attributes: {} }),
      ),
    ).toEqual({ seq: 2, kind: "log", label: "hello" });
  });

  it("labels a tenant-scope entry with model and operation", () => {
    expect(
      requestChildRow(
        entry(3, "tenant-scope", {
          model: "Member",
          operation: "findMany",
          outcome: "refused",
          reason: null,
        }),
      ),
    ).toEqual({ seq: 3, kind: "tenant-scope", label: "Member.findMany" });
  });

  it("labels a command and a permission with the key and an event with the name", () => {
    expect(
      requestChildRow(entry(4, "command", { key: "users.ban" })).label,
    ).toBe("users.ban");
    expect(
      requestChildRow(entry(5, "permission", { key: "users.manage" })).label,
    ).toBe("users.manage");
    expect(
      requestChildRow(entry(6, "event", { name: "user.banned" })).label,
    ).toBe("user.banned");
  });

  it("labels an unknown kind with the kind itself", () => {
    expect(requestChildRow(entry(7, "custom", { slot: "x" }))).toEqual({
      seq: 7,
      kind: "custom",
      label: "custom",
    });
  });
});

describe("logRow tone and attributes text", () => {
  const log = (level: string, attributes?: Record<string, unknown>) =>
    entry(1, "log", { level, message: "m", attributes });

  it("maps levels to tones", () => {
    expect(logRow(log("error")).tone).toBe("error");
    expect(logRow(log("warn")).tone).toBe("warning");
    expect(logRow(log("info")).tone).toBe("default");
    expect(logRow(log("debug")).tone).toBe("default");
  });

  it("has no attributes text for empty attributes", () => {
    expect(logRow(log("info", {})).attributesText).toBeNull();
  });

  it("has no attributes text when attributes are missing", () => {
    expect(logRow(log("info")).attributesText).toBeNull();
  });

  it("shows non-empty attributes as JSON text", () => {
    expect(logRow(log("info", { userId: "u1" })).attributesText).toBe(
      '{"userId":"u1"}',
    );
  });

  it("shows redacted attributes in the text", () => {
    const text = logRow(log("error", { password: "hunter2" })).attributesText;

    expect(text).toBe('{"password":"[REDACTED]"}');
  });
});

describe("databaseRows with tenant-scope entries mixed in", () => {
  const refusal = (seq: number, requestId: string, durationMs: number | null) =>
    entry(
      seq,
      "tenant-scope",
      {
        model: "Member",
        operation: "findMany",
        outcome: "refused",
        reason: null,
      },
      { requestId, durationMs },
    );

  it("does not count tenant-scope entries toward an N+1 group", () => {
    const rows = databaseRows([
      ...[1, 2, 3, 4].map((n) =>
        queryEntry(n, `SELECT * FROM "User" WHERE "id" = ${n}`, 2, "r1"),
      ),
      refusal(5, "r1", null),
      refusal(6, "r1", null),
    ]);

    expect(rows).toHaveLength(6);
    for (const row of rows) {
      expect(row.badges).not.toContain("possible-n-plus-one");
    }
  });

  it("keeps the N+1 badge on exactly the five queries beside refusals", () => {
    const rows = databaseRows([
      ...[1, 2, 3, 4, 5].map((n) =>
        queryEntry(n, `SELECT * FROM "User" WHERE "id" = ${n}`, 2, "r1"),
      ),
      refusal(6, "r1", null),
    ]);

    expect(rows.find((row) => row.seq === 6)?.badges).toEqual(["refused"]);
    expect(
      rows.filter((row) => row.badges.includes("possible-n-plus-one")),
    ).toHaveLength(5);
  });

  it("never marks a tenant-scope entry slow whatever its duration", () => {
    const rows = databaseRows([refusal(1, "r1", 500)]);

    expect(rows[0].badges).toEqual(["refused"]);
    expect(rows[0].duration).toBeNull();
  });
});

describe("row optional fields", () => {
  it("has a duration and no detail for a query", () => {
    const row = queryRow(queryEntry(1, "SELECT 1", 3), []);

    expect(row.duration).toBe("3 ms");
    expect(row.detail).toBeNull();
  });

  it("has a detail and no duration for a bypass with a reason", () => {
    const row = queryRow(
      entry(2, "tenant-scope", {
        model: "Organization",
        operation: "findMany",
        outcome: "bypass",
        reason: "admin overview",
      }),
      [],
    );

    expect(row.detail).toBe("admin overview");
    expect(row.duration).toBeNull();
  });

  it("has no detail for a refusal with no reason", () => {
    const row = queryRow(
      entry(3, "tenant-scope", {
        model: "Member",
        operation: "findMany",
        outcome: "refused",
        reason: null,
      }),
      [],
    );

    expect(row.detail).toBeNull();
  });
});
