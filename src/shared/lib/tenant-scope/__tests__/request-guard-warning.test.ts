// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearSharedStores } from "./shared-stores.fixture";

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));

const TEXT = "[TENANT] Query outside the organization of the request";

function loadWarning() {
  return vi.importActual<typeof import("../request-guard-warning")>(
    "../request-guard-warning",
  );
}

beforeEach(() => {
  clearSharedStores();
  mockLogger.warn.mockReset();
});

afterEach(clearSharedStores);

describe("warnOutsideRequest", () => {
  it("logs the code, the query, the rule and the call site", async () => {
    const { warnOutsideRequest } = await loadWarning();

    warnOutsideRequest({
      model: "Member",
      operation: "findMany",
      rule: "outside-request-organization",
      callSite: "/app/src/x.ts:7",
    });

    expect(mockLogger.warn.mock.calls).toEqual([
      [
        TEXT,
        {
          code: "TENANT_GUARD_WARNING",
          model: "Member",
          operation: "findMany",
          rule: "outside-request-organization",
          callSite: "/app/src/x.ts:7",
        },
      ],
    ]);
  });

  it("logs one model, operation and rule once, also from another call site", async () => {
    const { warnOutsideRequest } = await loadWarning();
    const query = {
      model: "Member",
      operation: "findMany",
      rule: "outside-request-organization",
    } as const;

    warnOutsideRequest({ ...query, callSite: null });
    warnOutsideRequest({ ...query, callSite: null });
    warnOutsideRequest({ ...query, callSite: "/app/src/y.ts:9" });

    expect(mockLogger.warn).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      "model",
      {
        model: "Invitation",
        operation: "findMany",
        rule: "outside-request-organization",
      },
    ],
    [
      "operation",
      {
        model: "Member",
        operation: "count",
        rule: "outside-request-organization",
      },
    ],
    [
      "rule",
      {
        model: "Member",
        operation: "findMany",
        rule: "raw-query-in-request",
      },
    ],
  ] as const)("logs again for another %s", async (_label, other) => {
    const { warnOutsideRequest } = await loadWarning();

    warnOutsideRequest({
      model: "Member",
      operation: "findMany",
      rule: "outside-request-organization",
      callSite: null,
    });
    warnOutsideRequest({ ...other, callSite: null });

    expect(mockLogger.warn).toHaveBeenCalledTimes(2);
    expect(mockLogger.warn).toHaveBeenLastCalledWith(TEXT, {
      code: "TENANT_GUARD_WARNING",
      ...other,
      callSite: null,
    });
  });

  it("does not mix up two queries whose joined names are equal", async () => {
    const { warnOutsideRequest } = await loadWarning();
    const rule = "outside-request-organization";

    warnOutsideRequest({
      model: "Team",
      operation: "MemberfindMany",
      rule,
      callSite: null,
    });
    warnOutsideRequest({
      model: "TeamMember",
      operation: "findMany",
      rule,
      callSite: null,
    });

    expect(mockLogger.warn).toHaveBeenCalledTimes(2);
  });
});

describe("readCallSite", () => {
  const paramsWith = (getLocation: unknown) => ({
    __internalParams: { callsite: { getLocation } },
  });

  it("gives the file and the line", async () => {
    const { readCallSite } = await loadWarning();

    expect(
      readCallSite(
        paramsWith(() => ({
          fileName: "/app/src/x.ts",
          lineNumber: 7,
          columnNumber: 3,
        })),
      ),
    ).toBe("/app/src/x.ts:7");
  });

  it("calls getLocation as a method of the call site", async () => {
    const { readCallSite } = await loadWarning();
    class CallSite {
      private readonly line = 12;
      getLocation() {
        return {
          fileName: "/app/src/y.ts",
          lineNumber: this.line,
          columnNumber: 1,
        };
      }
    }

    expect(
      readCallSite({ __internalParams: { callsite: new CallSite() } }),
    ).toBe("/app/src/y.ts:12");
  });

  it.each<[string, unknown]>([
    ["undefined", undefined],
    ["null", null],
    ["a string", "callsite"],
    ["an empty object", {}],
    ["null internal params", { __internalParams: null }],
    ["no call site", { __internalParams: {} }],
    ["an undefined call site", { __internalParams: { callsite: undefined } }],
    ["a call site without getLocation", { __internalParams: { callsite: {} } }],
    ["getLocation that is not a function", paramsWith("/app/src/x.ts:7")],
    ["a null location", paramsWith(() => null)],
    ["an undefined location", paramsWith(() => undefined)],
    ["a location that is a string", paramsWith(() => "/app/src/x.ts:7")],
    ["a location without a file", paramsWith(() => ({ lineNumber: 7 }))],
    [
      "a location with a null file",
      paramsWith(() => ({ fileName: null, lineNumber: 7, columnNumber: 3 })),
    ],
    [
      "a location without a line",
      paramsWith(() => ({ fileName: "/app/src/x.ts" })),
    ],
    [
      "a location with a null line",
      paramsWith(() => ({ fileName: "/app/src/x.ts", lineNumber: null })),
    ],
    [
      "a location inside Node",
      paramsWith(() => ({
        fileName: "node:internal/process/task_queues",
        lineNumber: 103,
        columnNumber: 5,
      })),
    ],
    [
      "getLocation that throws",
      paramsWith(() => {
        throw new Error("no stack");
      }),
    ],
    [
      "a call site that throws when read",
      {
        get __internalParams(): unknown {
          throw new Error("no params");
        },
      },
    ],
  ])("is null for %s", async (_label, params) => {
    const { readCallSite } = await loadWarning();

    expect(readCallSite(params)).toBeNull();
  });

  test.prop([fc.anything()])(
    "never throws and is null for any other shape",
    async (value) => {
      const { readCallSite } = await loadWarning();

      expect(readCallSite(value)).toBeNull();
      expect(readCallSite({ __internalParams: value })).toBeNull();
      expect(
        readCallSite({ __internalParams: { callsite: value } }),
      ).toBeNull();
      expect(readCallSite(paramsWith(() => value))).toBeNull();
    },
  );
});
