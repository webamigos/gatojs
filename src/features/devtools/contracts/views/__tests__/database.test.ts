import { describe, expect, it } from "vitest";
import { databaseRows, queryRow, refusalCount } from "../database";
import { entry, queryEntry } from "./test-entries";

const USER_BY_ID = 'SELECT * FROM "User" WHERE "id" = $1';
const USER_BY_ID_SHAPE = 'SELECT * FROM "User" WHERE "id" = ?';

function fiveLookups(requestId: string) {
  return [1, 2, 3, 4, 5].map((n) =>
    queryEntry(n, `SELECT * FROM "User" WHERE "id" = ${n}`, 2, requestId),
  );
}

describe("queryRow", () => {
  it("shows the SQL and the duration of a query with no hints", () => {
    const row = queryRow(queryEntry(1, USER_BY_ID, 3), []);

    expect(row).toMatchObject({
      seq: 1,
      title: USER_BY_ID,
      duration: "3 ms",
      badges: [],
      tone: "default",
    });
  });

  it("adds the possible N+1 badge when a hint names its request and shape", () => {
    const row = queryRow(queryEntry(1, USER_BY_ID, 3, "r1"), [
      {
        kind: "possible-n-plus-one",
        requestId: "r1",
        shape: USER_BY_ID_SHAPE,
        count: 5,
      },
    ]);

    expect(row.badges).toEqual(["possible-n-plus-one"]);
  });

  it("ignores an N+1 hint of another request", () => {
    const row = queryRow(queryEntry(1, USER_BY_ID, 3, "r2"), [
      {
        kind: "possible-n-plus-one",
        requestId: "r1",
        shape: USER_BY_ID_SHAPE,
        count: 5,
      },
    ]);

    expect(row.badges).toEqual([]);
  });

  it("ignores an N+1 hint of another shape", () => {
    const row = queryRow(queryEntry(1, 'SELECT * FROM "Post"', 3, "r1"), [
      {
        kind: "possible-n-plus-one",
        requestId: "r1",
        shape: USER_BY_ID_SHAPE,
        count: 5,
      },
    ]);

    expect(row.badges).toEqual([]);
  });

  it("shows a tenant-scope refusal as refused in the error tone with its target", () => {
    const row = queryRow(
      entry(4, "tenant-scope", {
        model: "Member",
        operation: "findMany",
        outcome: "refused",
        reason: null,
      }),
      [],
    );

    expect(row).toMatchObject({
      seq: 4,
      title: "Member.findMany",
      badges: ["refused"],
      tone: "error",
    });
  });

  it("shows a tenant-scope bypass with its reason and not in the error tone", () => {
    const row = queryRow(
      entry(5, "tenant-scope", {
        model: "Organization",
        operation: "findMany",
        outcome: "bypass",
        reason: "admin overview",
      }),
      [],
    );

    expect(row).toMatchObject({
      title: "Organization.findMany",
      badges: ["bypass"],
      detail: "admin overview",
      tone: "default",
    });
  });

  it("shows a tenant-scope warning with its rule and not in the error tone", () => {
    const row = queryRow(
      entry(6, "tenant-scope", {
        model: "Member",
        operation: "findMany",
        outcome: "warned",
        reason: "outside-request-organization",
      }),
      [],
    );

    expect(row).toMatchObject({
      seq: 6,
      title: "Member.findMany",
      badges: ["warned"],
      detail: "outside-request-organization",
      tone: "default",
    });
  });
});

describe("databaseRows", () => {
  it("marks each of five queries of one shape in one request with the badge once", () => {
    const rows = databaseRows(fiveLookups("r1"));

    expect(rows).toHaveLength(5);
    for (const row of rows) {
      expect(row.badges).toEqual(["possible-n-plus-one"]);
    }
  });

  it("does not mark four queries of one shape", () => {
    const rows = databaseRows(fiveLookups("r1").slice(0, 4));

    for (const row of rows) {
      expect(row.badges).toEqual([]);
    }
  });

  it("does not mark queries of another shape in the same request", () => {
    const rows = databaseRows([
      ...fiveLookups("r1"),
      queryEntry(6, 'SELECT * FROM "Post" WHERE "authorId" = $1', 2, "r1"),
    ]);

    expect(rows.find((row) => row.seq === 6)?.badges).toEqual([]);
    expect(rows.filter((row) => row.badges.length > 0)).toHaveLength(5);
  });

  it("does not count five queries of one shape spread over five requests", () => {
    const rows = databaseRows(
      [1, 2, 3, 4, 5].map((n) => queryEntry(n, USER_BY_ID, 2, `r${n}`)),
    );

    for (const row of rows) {
      expect(row.badges).toEqual([]);
    }
  });

  it("marks a 150 ms query slow", () => {
    const [row] = databaseRows([queryEntry(1, USER_BY_ID, 150)]);

    expect(row.badges).toEqual(["slow"]);
    expect(row.duration).toBe("150 ms");
  });

  it("marks a 101 ms query slow and a 100 ms query not slow", () => {
    const rows = databaseRows([
      queryEntry(1, "SELECT 1", 100),
      queryEntry(2, "SELECT 2", 101),
    ]);

    expect(rows.find((row) => row.seq === 1)?.badges).toEqual([]);
    expect(rows.find((row) => row.seq === 2)?.badges).toEqual(["slow"]);
  });

  it("lists query and tenant-scope entries and nothing else", () => {
    const rows = databaseRows([
      queryEntry(1, USER_BY_ID, 3),
      entry(2, "command", { key: "users.ban" }),
      entry(3, "tenant-scope", {
        model: "Member",
        operation: "findMany",
        outcome: "refused",
        reason: null,
      }),
      entry(4, "log", { level: "info", message: "x", attributes: {} }),
    ]);

    expect(rows.map((row) => row.seq).sort()).toEqual([1, 3]);
  });

  it("is empty for no entries", () => {
    expect(databaseRows([])).toEqual([]);
  });
});

describe("refusalCount", () => {
  it("counts refusals and ignores bypasses and queries", () => {
    const refused = (seq: number) =>
      entry(seq, "tenant-scope", {
        model: "Member",
        operation: "findMany",
        outcome: "refused",
        reason: null,
      });

    expect(
      refusalCount([
        refused(1),
        refused(2),
        entry(3, "tenant-scope", {
          model: "Member",
          operation: "findMany",
          outcome: "bypass",
          reason: "why",
        }),
        queryEntry(4, USER_BY_ID, 3),
      ]),
    ).toBe(2);
  });

  it("does not count warnings", () => {
    expect(
      refusalCount([
        entry(1, "tenant-scope", {
          model: "Member",
          operation: "findMany",
          outcome: "warned",
          reason: "outside-request-organization",
        }),
      ]),
    ).toBe(0);
  });

  it("is zero for no entries", () => {
    expect(refusalCount([])).toBe(0);
  });
});
