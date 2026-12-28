import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/prisma", async () => ({
  prisma: (await import("./contract-store.fixture")).fakePrisma,
}));
vi.mock("@/server-registry.generated", async () => ({
  auditSinks: [(await import("./contract-store.fixture")).recordingSink],
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { logger } from "@/shared/lib/logger";
import { runArchive } from "../run-archive";
import {
  ANNA,
  annaInA,
  BASIA,
  CELINA,
  ORG_A,
  ORG_B,
  readThrough,
  resetStore,
  store,
  storedRow,
  type ContractRow,
} from "./contract-store.fixture";
import { refusalCode } from "./outcome.fixture";

type Definition = Parameters<typeof runArchive>[0];
type Within = Parameters<typeof runArchive>[3];
type Rule = "required" | "optional" | undefined;

const ACTIVE = "01a27925-0900-7000-8000-000000000001";
const NEIGHBOUR = "01a27925-0900-7000-8000-000000000002";
const ARCHIVED = "01a27925-0900-7000-8000-000000000003";
const FOREIGN = "01a27925-0900-7000-8000-000000000004";
const FOREIGN_ARCHIVED = "01a27925-0900-7000-8000-000000000005";
const UNKNOWN = "01a27925-0900-7000-8000-00000000dead";

const ROWS: ContractRow[] = [
  {
    id: ACTIVE,
    organizationId: ORG_A,
    status: "draft",
    archivedAt: null,
    archivedById: null,
    archiveReason: null,
  },
  {
    id: NEIGHBOUR,
    organizationId: ORG_A,
    status: "draft",
    archivedAt: null,
    archivedById: null,
    archiveReason: null,
  },
  {
    id: ARCHIVED,
    organizationId: ORG_A,
    status: "submitted",
    archivedAt: "2027-01-04T10:00:00.000000Z",
    archivedById: BASIA,
    archiveReason: "Older",
  },
  {
    id: FOREIGN,
    organizationId: ORG_B,
    status: "draft",
    archivedAt: null,
    archivedById: null,
    archiveReason: null,
  },
  {
    id: FOREIGN_ARCHIVED,
    organizationId: ORG_B,
    status: "draft",
    archivedAt: "2027-01-04T10:00:00.000000Z",
    archivedById: CELINA,
    archiveReason: "Secret of B",
  },
];

const within = vi.fn<Within>();

function contractArchive(reason?: Rule): Definition {
  return {
    key: "contracts.contract",
    model: "Contract",
    ...(reason === undefined ? {} : { reason }),
  } as unknown as Definition;
}

function archive(
  input: { recordId: string; reason?: string },
  rule?: Rule,
  context = annaInA,
) {
  return runArchive(contractArchive(rule), context, input, within);
}

function expectNothingHappened(): void {
  expect(store.rows).toEqual(ROWS);
  expect(within).not.toHaveBeenCalled();
  expect(store.audits).toEqual([]);
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2027-01-05T10:00:00.000Z"),
  });
  resetStore(ROWS);
  within.mockReset();
  within.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("runArchive", () => {
  it("archives the record with the time and the person, and leaves the rest", async () => {
    expect(await archive({ recordId: ACTIVE })).toEqual({
      success: true,
      data: { recordId: ACTIVE },
    });

    expect(storedRow(ACTIVE)).toEqual({
      id: ACTIVE,
      organizationId: ORG_A,
      status: "draft",
      archivedAt: "2027-01-05T10:00:00.000000Z",
      archivedById: ANNA,
      archiveReason: null,
    });
    expect(store.rows.slice(1)).toEqual(ROWS.slice(1));
  });

  it("calls the project once, in the transaction and after the change", async () => {
    let seen: unknown;
    within.mockImplementation(async (tx, change) => {
      seen = { change, row: await readThrough(tx, ACTIVE) };
    });

    await archive({ recordId: ACTIVE });

    expect(within).toHaveBeenCalledTimes(1);
    expect(seen).toEqual({
      change: {
        recordId: ACTIVE,
        archivedAt: new Date("2027-01-05T10:00:00.000Z"),
        reason: null,
      },
      row: {
        archivedAt: new Date("2027-01-05T10:00:00.000Z"),
        archivedById: ANNA,
      },
    });
    await expect(
      readThrough(within.mock.calls[0]?.[0], ACTIVE),
    ).rejects.toThrow("the transaction has ended");
  });

  it("writes one audit row, after the commit", async () => {
    await archive({ recordId: ACTIVE }, undefined, {
      ...annaInA,
      serviceMode: true,
      impersonatedBy: BASIA,
    });

    expect(store.audits).toEqual([
      {
        action: "record.archived",
        entityType: "contracts.contract",
        entityId: ACTIVE,
        organizationId: ORG_A,
        actorUserId: ANNA,
        serviceMode: true,
        impersonatedBy: BASIA,
      },
    ]);
    expect(store.steps.slice(-2)).toEqual(["commit", "audit"]);
  });

  it.each([
    ["an archived record", ARCHIVED, "core.already-archived"],
    ["an unknown record", UNKNOWN, "core.record-not-found"],
    ["a record of another organization", FOREIGN, "core.record-not-found"],
    [
      "an archived record of another organization",
      FOREIGN_ARCHIVED,
      "core.record-not-found",
    ],
  ])("refuses %s and changes nothing", async (_what, recordId, code) => {
    expect(
      await refusalCode(archive({ recordId, reason: "x" }, "optional")),
    ).toBe(code);
    expectNothingHappened();
  });

  it.each([undefined, "", "not-a-uuid"])(
    "finds no record when the id is %j",
    async (recordId) => {
      expect(await refusalCode(archive({ recordId: recordId as string }))).toBe(
        "core.record-not-found",
      );
      expectNothingHappened();
    },
  );

  it("takes everything back when the project throws", async () => {
    within.mockRejectedValue(new Error("the callback failed"));

    await expect(archive({ recordId: ACTIVE })).rejects.toThrow(
      "the callback failed",
    );
    expect(store.rows).toEqual(ROWS);
    expect(store.audits).toEqual([]);
  });

  it("writes no audit row when the commit fails", async () => {
    store.commitFails = true;

    await expect(archive({ recordId: ACTIVE })).rejects.toThrow(
      "the commit failed",
    );
    expect(store.rows).toEqual(ROWS);
    expect(store.audits).toEqual([]);
  });

  it("stays a success when the audit log is down, and logs no reason", async () => {
    store.auditFails = true;

    expect(
      await archive({ recordId: ACTIVE, reason: "Duplicate" }, "optional"),
    ).toEqual({ success: true, data: { recordId: ACTIVE } });
    expect(storedRow(ACTIVE)?.archiveReason).toBe("Duplicate");
    expect(JSON.stringify(vi.mocked(logger.error).mock.calls)).not.toContain(
      "Duplicate",
    );
  });
});

describe("the reason of an archive", () => {
  it("is stored with its invisible characters when it has visible text too", async () => {
    await archive({ recordId: ACTIVE, reason: "Dupli\u200bcate" }, "required");

    expect(storedRow(ACTIVE)?.archiveReason).toBe("Dupli\u200bcate");
  });

  it.each([undefined, "", "   ", "\u200b\u2060"])(
    "is asked for before the first query when it is required and the text is %j",
    async (reason) => {
      expect(
        await refusalCode(archive({ recordId: ACTIVE, reason }, "required")),
      ).toBe("core.archive-reason-required");
      expect(store.queries).toEqual([]);
      expectNothingHappened();
    },
  );

  it.each([undefined, "", "   ", "\u200b\u2060"])(
    "is stored as null when it is optional and the text is %j",
    async (reason) => {
      expect(
        await archive({ recordId: ACTIVE, reason }, "optional"),
      ).toMatchObject({ success: true });
      expect(storedRow(ACTIVE)).toMatchObject({
        archivedAt: "2027-01-05T10:00:00.000000Z",
        archiveReason: null,
      });
      expect(within.mock.calls[0]?.[1].reason).toBeNull();
      expect(store.audits[0]?.newData).toBeUndefined();
    },
  );

  it.each(["required", "optional"] as const)(
    "is trimmed, given to the project and written to the audit row when it is %s",
    async (rule) => {
      await archive(
        { recordId: ACTIVE, reason: "  Duplicate of REQ/1/01/2027  " },
        rule,
      );

      expect(storedRow(ACTIVE)?.archiveReason).toBe(
        "Duplicate of REQ/1/01/2027",
      );
      expect(within.mock.calls[0]?.[1]).toEqual({
        recordId: ACTIVE,
        archivedAt: new Date("2027-01-05T10:00:00.000Z"),
        reason: "Duplicate of REQ/1/01/2027",
      });
      expect(store.audits).toEqual([
        {
          action: "record.archived",
          entityType: "contracts.contract",
          entityId: ACTIVE,
          organizationId: ORG_A,
          actorUserId: ANNA,
          serviceMode: false,
          impersonatedBy: null,
          newData: { reason: "Duplicate of REQ/1/01/2027" },
        },
      ]);
    },
  );

  it.each(["required", "optional"] as const)(
    "has at most 1,000 characters after trimming when it is %s",
    async (rule) => {
      expect(
        await refusalCode(
          archive({ recordId: ACTIVE, reason: "x".repeat(1_001) }, rule),
        ),
      ).toBe("core.archive-reason-too-long");
      expect(store.queries).toEqual([]);
      expectNothingHappened();

      expect(
        await archive({ recordId: ACTIVE, reason: "x".repeat(1_000) }, rule),
      ).toMatchObject({ success: true });
      expect(storedRow(ACTIVE)?.archiveReason).toBe("x".repeat(1_000));

      expect(
        await archive(
          { recordId: NEIGHBOUR, reason: ` ${"y".repeat(1_000)} ` },
          rule,
        ),
      ).toMatchObject({ success: true });
      expect(storedRow(NEIGHBOUR)?.archiveReason).toBe("y".repeat(1_000));
    },
  );

  it.each(["Duplicate", "x".repeat(1_001)])(
    "is ignored everywhere when the definition has none",
    async (reason) => {
      expect(await archive({ recordId: ACTIVE, reason })).toEqual({
        success: true,
        data: { recordId: ACTIVE },
      });

      expect(store.queries.flatMap(({ data }) => (data ? [data] : []))).toEqual(
        [
          {
            archivedAt: new Date("2027-01-05T10:00:00.000Z"),
            archivedById: ANNA,
          },
        ],
      );
      expect(JSON.stringify(store.queries)).not.toContain("archiveReason");
      expect(within.mock.calls[0]?.[1].reason).toBeNull();
      expect(store.audits).toHaveLength(1);
      expect(store.audits[0]?.newData).toBeUndefined();
    },
  );
});
