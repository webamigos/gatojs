import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/prisma", async () => ({
  prisma: (await import("./contract-store.fixture")).fakePrisma,
}));
vi.mock("@/server-registry.generated", async () => ({
  auditSinks: [(await import("./contract-store.fixture")).recordingSink],
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { runRestore } from "../run-archive";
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

type Definition = Parameters<typeof runRestore>[0];
type Within = Parameters<typeof runRestore>[3];

const ARCHIVED = "01a27925-0900-7000-8000-000000000001";
const NEIGHBOUR = "01a27925-0900-7000-8000-000000000002";
const ACTIVE = "01a27925-0900-7000-8000-000000000003";
const FOREIGN = "01a27925-0900-7000-8000-000000000004";
const FOREIGN_ACTIVE = "01a27925-0900-7000-8000-000000000005";
const UNKNOWN = "01a27925-0900-7000-8000-00000000dead";

const ROWS: ContractRow[] = [
  {
    id: ARCHIVED,
    organizationId: ORG_A,
    status: "submitted",
    archivedAt: "2027-01-04T10:00:00.123000Z",
    archivedById: BASIA,
    archiveReason: "Duplicate",
  },
  {
    id: NEIGHBOUR,
    organizationId: ORG_A,
    status: "draft",
    archivedAt: "2027-01-04T10:00:00.123000Z",
    archivedById: BASIA,
    archiveReason: "Older",
  },
  {
    id: ACTIVE,
    organizationId: ORG_A,
    status: "draft",
    archivedAt: null,
    archivedById: null,
    archiveReason: null,
  },
  {
    id: FOREIGN,
    organizationId: ORG_B,
    status: "draft",
    archivedAt: "2027-01-04T10:00:00.123000Z",
    archivedById: CELINA,
    archiveReason: "Secret of B",
  },
  {
    id: FOREIGN_ACTIVE,
    organizationId: ORG_B,
    status: "draft",
    archivedAt: null,
    archivedById: null,
    archiveReason: null,
  },
];

const within = vi.fn<Within>();

const withReason = {
  key: "contracts.contract",
  model: "Contract",
  reason: "optional",
} as unknown as Definition;

const withoutReason = {
  key: "contracts.contract",
  model: "Contract",
} as unknown as Definition;

function restore(
  input: { recordId: string; reason?: string },
  definition = withReason,
) {
  return runRestore(definition, annaInA, input, within);
}

function expectNothingHappened(): void {
  expect(store.rows).toEqual(ROWS);
  expect(within).not.toHaveBeenCalled();
  expect(store.audits).toEqual([]);
}

beforeEach(() => {
  resetStore(ROWS);
  within.mockReset();
  within.mockResolvedValue(undefined);
});

describe("runRestore", () => {
  it("empties the three columns of this record and of no other", async () => {
    expect(await restore({ recordId: ARCHIVED })).toEqual({
      success: true,
      data: { recordId: ARCHIVED },
    });

    expect(storedRow(ARCHIVED)).toEqual({
      id: ARCHIVED,
      organizationId: ORG_A,
      status: "submitted",
      archivedAt: null,
      archivedById: null,
      archiveReason: null,
    });
    expect(store.rows.slice(1)).toEqual(ROWS.slice(1));
  });

  it("gives the project the time and the reason of the archive that ends", async () => {
    let row: unknown;
    within.mockImplementation(async (tx) => {
      row = await readThrough(tx, ARCHIVED);
    });

    await restore({ recordId: ARCHIVED, reason: "of the restore" });

    expect(within).toHaveBeenCalledTimes(1);
    expect(within.mock.calls[0]?.[1]).toEqual({
      recordId: ARCHIVED,
      archivedAt: new Date("2027-01-04T10:00:00.123Z"),
      reason: "Duplicate",
    });
    expect(row).toEqual({ archivedAt: null, archivedById: null });
    await expect(
      readThrough(within.mock.calls[0]?.[0], ARCHIVED),
    ).rejects.toThrow("the transaction has ended");
  });

  it("writes one audit row without the reason, after the commit", async () => {
    await restore({ recordId: ARCHIVED });

    expect(store.audits).toEqual([
      {
        action: "record.restored",
        entityType: "contracts.contract",
        entityId: ARCHIVED,
        organizationId: ORG_A,
        actorUserId: ANNA,
        serviceMode: false,
        impersonatedBy: null,
      },
    ]);
    expect(JSON.stringify(store.audits)).not.toContain("Duplicate");
    expect(store.steps.slice(-2)).toEqual(["commit", "audit"]);
  });

  it.each([
    ["an active record", ACTIVE, "core.not-archived"],
    ["an unknown record", UNKNOWN, "core.record-not-found"],
    [
      "an archived record of another organization",
      FOREIGN,
      "core.record-not-found",
    ],
    [
      "an active record of another organization",
      FOREIGN_ACTIVE,
      "core.record-not-found",
    ],
  ])("refuses %s and changes nothing", async (_what, recordId, code) => {
    expect(await refusalCode(restore({ recordId }))).toBe(code);
    expectNothingHappened();
  });

  it.each([undefined, "", "not-a-uuid"])(
    "changes no record when the id is %j",
    async (recordId) => {
      const [attempt] = await Promise.allSettled([
        restore({ recordId: recordId as string }),
      ]);

      expect(attempt).not.toMatchObject({ value: { success: true } });
      expectNothingHappened();
    },
  );

  it.each([
    "2027-01-04T10:00:00.122999Z",
    "2027-01-04T10:00:00.124000Z",
    "2027-01-05T10:00:00.000000Z",
  ])(
    "leaves a record that somebody restored and archived again at %s",
    async (archivedAgainAt) => {
      store.changedByOthers = {
        archivedAt: archivedAgainAt,
        archiveReason: "Second",
      };

      expect(await refusalCode(restore({ recordId: ARCHIVED }))).toBe(
        "core.not-archived",
      );
      expect(storedRow(ARCHIVED)).toMatchObject({
        archivedAt: archivedAgainAt,
        archivedById: BASIA,
        archiveReason: "Second",
      });
      expect(within).not.toHaveBeenCalled();
      expect(store.audits).toEqual([]);
    },
  );

  it.each(["2027-01-04T10:00:00.123456Z", "2027-01-04T10:00:00.123999Z"])(
    "restores a record that SQL archived at %s",
    async (archivedAt) => {
      Object.assign(storedRow(ARCHIVED) ?? {}, { archivedAt });

      expect(await restore({ recordId: ARCHIVED })).toMatchObject({
        success: true,
      });
      expect(storedRow(ARCHIVED)).toMatchObject({ archivedAt: null });
    },
  );

  it("takes everything back when the project throws", async () => {
    within.mockRejectedValue(new Error("the callback failed"));

    await expect(restore({ recordId: ARCHIVED })).rejects.toThrow(
      "the callback failed",
    );
    expect(store.rows).toEqual(ROWS);
    expect(store.audits).toEqual([]);
  });

  it("does not name the reason when the definition has none", async () => {
    expect(await restore({ recordId: ARCHIVED }, withoutReason)).toMatchObject({
      success: true,
    });

    expect(store.queries.flatMap(({ data }) => (data ? [data] : []))).toEqual([
      { archivedAt: null, archivedById: null },
    ]);
    expect(JSON.stringify(store.queries)).not.toContain("archiveReason");
    expect(within.mock.calls[0]?.[1].reason).toBeNull();
  });
});
