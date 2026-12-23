// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import type {
  DevtoolsEntry,
  ServiceCallEntryData,
} from "@/shared/lib/devtools/kinds";
import { buildServiceRows } from "../services";

const DATA: ServiceCallEntryData = {
  service: "reports",
  method: "GET",
  path: "/v1/reports/{reportId}",
  status: 200,
  code: null,
  problem: null,
  attempts: 1,
  durationMs: 12,
  requestId: "0190a000-0000-7000-8000-00000000000a",
  organizationId: "0190a000-0000-7000-8000-000000000001",
  actorUserId: "0190a000-0000-7000-8000-000000000002",
};

function serviceEntry(seq: number, data: unknown = DATA): DevtoolsEntry {
  return {
    seq,
    at: "2026-12-22T09:00:00.000Z",
    session: "s1",
    requestId: "r1",
    page: "/en/dashboard",
    kind: "devtools.service-call",
    module: "devtools",
    durationMs: null,
    data,
  };
}

describe("buildServiceRows", () => {
  it("lists the newest entry first, with the data of each call", () => {
    const rows = buildServiceRows([
      serviceEntry(1),
      serviceEntry(2, {
        ...DATA,
        method: "POST",
        path: "/v1/reports",
        status: 429,
        code: "core.external-busy",
        attempts: 3,
        durationMs: 1200,
      }),
    ]);

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      seq: 2,
      service: "reports",
      method: "POST",
      path: "/v1/reports",
      status: 429,
      code: "core.external-busy",
      attempts: 3,
      durationMs: 1200,
    });
    expect(rows[1]).toMatchObject({
      seq: 1,
      service: "reports",
      method: "GET",
      path: "/v1/reports/{reportId}",
      status: 200,
      code: null,
      problem: null,
      attempts: 1,
      durationMs: 12,
      requestId: "0190a000-0000-7000-8000-00000000000a",
      organizationId: "0190a000-0000-7000-8000-000000000001",
      actorUserId: "0190a000-0000-7000-8000-000000000002",
    });
  });

  it("orders rows newest first whatever the input order", () => {
    const rows = buildServiceRows([
      serviceEntry(5),
      serviceEntry(9),
      serviceEntry(7),
    ]);

    expect(rows.map((row) => row.seq)).toEqual([9, 7, 5]);
  });

  it("does not reorder the entries it is given", () => {
    const entries = [serviceEntry(1), serviceEntry(2)];

    buildServiceRows(entries);

    expect(entries.map((entry) => entry.seq)).toEqual([1, 2]);
  });

  it("returns no rows for no entries", () => {
    expect(buildServiceRows([])).toEqual([]);
  });

  it("keeps a system call that got no answer", () => {
    const rows = buildServiceRows([
      serviceEntry(1, {
        ...DATA,
        status: null,
        code: "core.external-unavailable",
        problem: "not-configured",
        attempts: 0,
        durationMs: 0,
        requestId: null,
        organizationId: null,
        actorUserId: null,
      }),
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      seq: 1,
      status: null,
      code: "core.external-unavailable",
      problem: "not-configured",
      attempts: 0,
      durationMs: 0,
      requestId: null,
      organizationId: null,
      actorUserId: null,
    });
  });

  it.each([
    ["null", null],
    ["a string", "x"],
    ["a number", 42],
    ["an empty array", []],
    ["an array that carries every field", Object.assign([], DATA)],
    ["an empty object", {}],
    ["cut by the collector", { truncated: true, bytes: 40_000, preview: "{" }],
  ])("skips an entry whose data is %s and keeps the others", (_name, data) => {
    const rows = buildServiceRows([serviceEntry(1, data), serviceEntry(2)]);

    expect(rows.map((row) => row.seq)).toEqual([2]);
  });

  it.each([
    "service",
    "method",
    "path",
    "status",
    "code",
    "problem",
    "attempts",
    "durationMs",
    "requestId",
    "organizationId",
    "actorUserId",
  ])("skips an entry without %s", (field) => {
    const data = Object.fromEntries(
      Object.entries(DATA).filter(([name]) => name !== field),
    );

    expect(buildServiceRows([serviceEntry(1, data)])).toEqual([]);
  });

  it.each([
    ["service", 5],
    ["service", null],
    ["method", 5],
    ["method", null],
    ["path", 5],
    ["path", null],
    ["status", "200"],
    ["code", 5],
    ["problem", 5],
    ["attempts", "1"],
    ["attempts", null],
    ["durationMs", "12"],
    ["durationMs", null],
    ["requestId", 5],
    ["organizationId", 5],
    ["actorUserId", 5],
  ])("skips an entry whose %s is %j", (field, value) => {
    expect(
      buildServiceRows([serviceEntry(1, { ...DATA, [field]: value })]),
    ).toEqual([]);
  });

  test.prop([fc.uniqueArray(fc.integer({ min: 1, max: 10_000 }))])(
    "returns one row per service call with strictly descending seq",
    (seqs) => {
      const rows = buildServiceRows(seqs.map((seq) => serviceEntry(seq)));

      expect(rows).toHaveLength(seqs.length);
      rows.slice(1).forEach((row, index) => {
        expect(rows[index].seq).toBeGreaterThan(row.seq);
      });
    },
  );
});
