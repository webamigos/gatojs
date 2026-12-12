import { describe, expect, it } from "vitest";
import { requestChildRow, requestRows } from "../requests";
import { entry } from "./test-entries";

const requestData = (overrides: Record<string, unknown> = {}) => ({
  method: "POST",
  path: "/en/users",
  route: null,
  status: 200,
  type: "action",
  actionId: "4003abc",
  ...overrides,
});

const command = (seq: number, key: string, requestId: string | null) =>
  entry(seq, "command", { key, success: true }, { requestId });

describe("requestRows titles of server actions", () => {
  it("appends the key of the command recorded in the same request", () => {
    const rows = requestRows([
      entry(1, "request", requestData(), { requestId: "r1" }),
      command(2, "users.create", "r1"),
    ]);

    expect(rows.map((row) => row.title)).toEqual([
      "POST /en/users · users.create",
    ]);
  });

  it("keeps the plain title when the request recorded no command", () => {
    const rows = requestRows([
      entry(1, "request", requestData(), { requestId: "r1" }),
    ]);

    expect(rows.map((row) => row.title)).toEqual(["POST /en/users"]);
  });

  it("never takes a command from another request", () => {
    const rows = requestRows([
      entry(1, "request", requestData(), { requestId: "r1" }),
      command(2, "users.create", "r2"),
    ]);

    expect(rows.map((row) => row.title)).toEqual(["POST /en/users"]);
  });

  it("never takes a command that has no request id", () => {
    const rows = requestRows([
      entry(1, "request", requestData(), { requestId: null }),
      command(2, "users.create", null),
    ]);

    expect(rows.map((row) => row.title)).toEqual(["POST /en/users"]);
  });

  it("takes the first command by seq when the request recorded two", () => {
    const rows = requestRows([
      entry(1, "request", requestData(), { requestId: "r1" }),
      command(2, "users.create", "r1"),
      command(3, "audit.track", "r1"),
    ]);

    expect(rows.map((row) => row.title)).toEqual([
      "POST /en/users · users.create",
    ]);
  });

  it("takes the first command by seq even when the input lists the later one first", () => {
    const rows = requestRows([
      command(3, "audit.track", "r1"),
      entry(1, "request", requestData(), { requestId: "r1" }),
      command(2, "users.create", "r1"),
    ]);

    expect(rows.map((row) => row.title)).toEqual([
      "POST /en/users · users.create",
    ]);
  });

  it("titles each action with the command of its own request", () => {
    const rows = requestRows([
      entry(1, "request", requestData(), { requestId: "r1" }),
      entry(2, "request", requestData({ path: "/en/account" }), {
        requestId: "r2",
      }),
      command(3, "users.create", "r1"),
      command(4, "account.update", "r2"),
    ]);

    expect(rows.map((row) => row.title)).toEqual([
      "POST /en/account · account.update",
      "POST /en/users · users.create",
    ]);
  });

  it("leaves a page request with a command titled as before", () => {
    const rows = requestRows([
      entry(
        1,
        "request",
        requestData({ method: "GET", type: "page", actionId: null }),
        {
          requestId: "r1",
        },
      ),
      command(2, "users.create", "r1"),
    ]);

    expect(rows.map((row) => row.title)).toEqual(["GET /en/users"]);
  });

  it("leaves a route handler request with a command titled as before", () => {
    const rows = requestRows([
      entry(
        1,
        "request",
        requestData({ type: "route-handler", actionId: null }),
        {
          requestId: "r1",
        },
      ),
      command(2, "users.create", "r1"),
    ]);

    expect(rows.map((row) => row.title)).toEqual(["POST /en/users"]);
  });

  it("still shows the action id as the detail", () => {
    const rows = requestRows([
      entry(1, "request", requestData(), { requestId: "r1" }),
      command(2, "users.create", "r1"),
    ]);

    expect(rows[0].detail).toEqual({ kind: "action", id: "4003abc" });
  });
});

describe("requestRows with a truncated request entry", () => {
  it("keeps one row for it instead of dropping it", () => {
    const rows = requestRows([
      entry(
        1,
        "request",
        { truncated: true, bytes: 40_000, preview: '{"method":"POST"' },
        { requestId: "r1" },
      ),
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0].seq).toBe(1);
    expect(rows[0].title).not.toContain("undefined");
  });
});

describe("requestChildRow labels", () => {
  it("labels a context entry with its outcome", () => {
    expect(
      requestChildRow(
        entry(1, "context", { outcome: "ok", organizationId: "org-1" }),
      ),
    ).toEqual({ seq: 1, kind: "context", label: "ok" });
  });

  it("labels a context entry without outcome with the organization id", () => {
    expect(
      requestChildRow(entry(2, "context", { organizationId: "org-1" })).label,
    ).toBe("org-1");
  });

  it("labels a slot entry with its slot id", () => {
    expect(
      requestChildRow(
        entry(3, "slot", { slot: "users.table.actions", contributions: [] }),
      ),
    ).toEqual({ seq: 3, kind: "slot", label: "users.table.actions" });
  });

  it("labels an override entry with its handle", () => {
    expect(
      requestChildRow(
        entry(4, "override", {
          handle: "users.invite-dialog",
          source: null,
          outcome: "core",
        }),
      ),
    ).toEqual({ seq: 4, kind: "override", label: "users.invite-dialog" });
  });

  it("labels a truncated child with its preview", () => {
    expect(
      requestChildRow(
        entry(5, "command", {
          truncated: true,
          bytes: 40_000,
          preview: '{"key":"users.create"',
        }),
      ),
    ).toEqual({ seq: 5, kind: "command", label: '{"key":"users.create"' });
  });
});
