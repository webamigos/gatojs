import { fc, test as fcTest } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { requestChildren, requestRow } from "../requests";
import { entry } from "./test-entries";

function requestEntry(
  data: Record<string, unknown>,
  durationMs: number | null,
  seq = 1,
) {
  return entry(
    seq,
    "request",
    {
      method: "GET",
      path: "/pl/dashboard",
      route: null,
      status: 200,
      type: "other",
      actionId: null,
      ...data,
    },
    { durationMs, requestId: "r1" },
  );
}

describe("requestRow", () => {
  it("shows a page request with its method, path, status, duration and route", () => {
    const row = requestRow(
      requestEntry({ route: "/[locale]/dashboard", type: "page" }, 14),
    );

    expect(row).toMatchObject({
      title: "GET /pl/dashboard",
      status: "200",
      duration: "14 ms",
      detail: { kind: "route", route: "/[locale]/dashboard" },
    });
  });

  it("shows a server action as POST with the action id", () => {
    const row = requestRow(
      requestEntry(
        {
          method: "POST",
          type: "action",
          actionId: "4003abc",
          route: null,
        },
        9,
      ),
    );

    expect(row).toMatchObject({
      title: "POST /pl/dashboard",
      status: "200",
      duration: "9 ms",
      detail: { kind: "action", id: "4003abc" },
    });
  });

  it("shows the route of a route handler", () => {
    const row = requestRow(
      requestEntry(
        {
          path: "/api/health",
          route: "/api/health",
          type: "route-handler",
        },
        2,
      ),
    );

    expect(row).toMatchObject({
      title: "GET /api/health",
      detail: { kind: "route", route: "/api/health" },
    });
  });

  it("has no detail for a request with no route and no action", () => {
    expect(requestRow(requestEntry({}, 5)).detail).toBeNull();
  });

  it("rounds a fractional duration to whole milliseconds", () => {
    expect(requestRow(requestEntry({}, 14.4)).duration).toBe("14 ms");
  });

  it("has no status and no duration when the request did not record them", () => {
    const row = requestRow(requestEntry({ status: null }, null));

    expect(row.status).toBeNull();
    expect(row.duration).toBeNull();
  });

  it("shows a 500 status", () => {
    expect(requestRow(requestEntry({ status: 500 }, 3)).status).toBe("500");
  });
});

describe("requestChildren", () => {
  const command = entry(
    3,
    "command",
    { key: "users.ban" },
    { requestId: "r1" },
  );
  const event = entry(5, "event", { name: "user.banned" }, { requestId: "r1" });
  const permission = entry(
    4,
    "permission",
    { key: "users.ban" },
    { requestId: "r1" },
  );

  it("returns the command, event and permission entries of the request in seq order", () => {
    const children = requestChildren([event, command, permission], "r1");

    expect(children.map((child) => child.seq)).toEqual([3, 4, 5]);
  });

  it("returns nothing of other requests", () => {
    const children = requestChildren(
      [
        command,
        entry(6, "command", { key: "x" }, { requestId: "r2" }),
        entry(7, "event", { name: "y" }, { requestId: null }),
      ],
      "r1",
    );

    expect(children.map((child) => child.seq)).toEqual([3]);
  });

  it("does not group by path: two requests of one path keep their own children", () => {
    const dashboardA = entry(
      1,
      "request",
      { method: "GET", path: "/pl/dashboard" },
      { requestId: "ra", page: "/pl/dashboard" },
    );
    const dashboardB = entry(
      2,
      "request",
      { method: "GET", path: "/pl/dashboard" },
      { requestId: "rb", page: "/pl/dashboard" },
    );
    const childA = entry(
      3,
      "command",
      { key: "a" },
      { requestId: "ra", page: "/pl/dashboard" },
    );
    const childB = entry(
      4,
      "command",
      { key: "b" },
      { requestId: "rb", page: "/pl/dashboard" },
    );

    const children = requestChildren(
      [dashboardA, dashboardB, childA, childB],
      "ra",
    );

    expect(children.map((child) => child.seq)).toEqual([3]);
  });

  it("does not return the request entry itself", () => {
    const request = entry(
      1,
      "request",
      { method: "GET", path: "/" },
      { requestId: "r1" },
    );

    expect(requestChildren([request, command], "r1").map((c) => c.seq)).toEqual(
      [3],
    );
  });

  it("is empty when nothing carries the request id", () => {
    expect(requestChildren([command], "missing")).toEqual([]);
    expect(requestChildren([], "r1")).toEqual([]);
  });

  const entriesArbitrary = fc
    .uniqueArray(fc.integer({ min: 1, max: 500 }), { maxLength: 30 })
    .chain((seqs) =>
      fc.tuple(
        ...seqs.map((seq) =>
          fc
            .record({
              kind: fc.constantFrom(
                "request",
                "command",
                "event",
                "permission",
                "query",
                "log",
              ),
              requestId: fc.constantFrom("a", "b", null),
            })
            .map(({ kind, requestId }) => entry(seq, kind, {}, { requestId })),
        ),
      ),
    );

  fcTest.prop([entriesArbitrary, fc.constantFrom("a", "b")])(
    "returns only entries of that request id, never the request itself, ascending by seq",
    (entries, requestId) => {
      const children = requestChildren(entries, requestId);

      expect(children.every((child) => child.requestId === requestId)).toBe(
        true,
      );
      expect(children.some((child) => child.kind === "request")).toBe(false);
      const seqs = children.map((child) => child.seq);
      expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    },
  );
});
