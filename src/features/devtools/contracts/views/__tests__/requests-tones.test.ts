import { describe, expect, it } from "vitest";
import { kindTone, methodTone, requestRow, requestRows } from "../requests";
import { entry } from "./test-entries";

const request = (seq: number, data: Record<string, unknown>) =>
  entry(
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
    { durationMs: 4, requestId: `r${seq}` },
  );

describe("methodTone", () => {
  it.each([
    ["GET", "info"],
    ["get", "info"],
    ["POST", "success"],
    ["post", "success"],
    ["PATCH", "warning"],
    ["PUT", "warning"],
    ["patch", "warning"],
    ["DELETE", "destructive"],
    ["delete", "destructive"],
    ["OPTIONS", "secondary"],
    ["HEAD", "secondary"],
    ["", "secondary"],
  ])("colours %s as %s", (method, tone) => {
    expect(methodTone(method)).toBe(tone);
  });
});

describe("kindTone", () => {
  it.each([
    ["query", "cyan"],
    ["command", "violet"],
    ["event", "info"],
    ["permission", "success"],
    ["tenant-scope", "warning"],
    ["log", "secondary"],
    ["jobs.run", "outline"],
    ["context", "outline"],
    ["Query", "outline"],
    ["", "outline"],
  ])("colours %s as %s", (kind, tone) => {
    expect(kindTone(kind)).toBe(tone);
  });
});

describe("requestRow method and path", () => {
  it("exposes the method and the path next to the unchanged title", () => {
    expect(requestRow(request(1, {}))).toMatchObject({
      method: "GET",
      path: "/pl/dashboard",
      title: "GET /pl/dashboard",
    });
  });

  it("keeps the path without the command key of a server action", () => {
    const rows = requestRows([
      request(1, {
        method: "POST",
        path: "/en/users",
        type: "action",
        actionId: "4003abc",
      }),
      entry(2, "command", { key: "users.create" }, { requestId: "r1" }),
    ]);

    expect(rows[0]).toMatchObject({
      method: "POST",
      path: "/en/users",
      title: "POST /en/users · users.create",
    });
  });

  it("keeps a lower-case method as recorded", () => {
    expect(
      requestRow(request(1, { method: "delete", path: "/api/x" })),
    ).toMatchObject({ method: "delete", path: "/api/x" });
  });

  it("gives a truncated request an empty method and path and no command key", () => {
    expect(
      requestRow(
        entry(
          7,
          "request",
          { truncated: true, bytes: 40_000, preview: '{"method":"POST"' },
          { requestId: "r7", durationMs: 3 },
        ),
      ),
    ).toEqual({
      seq: 7,
      requestId: "r7",
      method: "",
      path: "",
      commandKey: null,
      title: '{"method":"POST"',
      status: null,
      duration: "3 ms",
      detail: null,
      truncated: true,
    });
  });
});
