import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: {} }));

import type { OrgContext } from "@/shared/lib/auth/org-context";
import {
  RECORD_LOCK_SQL,
  recordingLock,
} from "../../__tests__/record-lock-fixture";
import { applyTransition } from "../../api";
import {
  defineWorkflow,
  type WorkflowTransaction,
} from "../../define-workflow";

const ORGANIZATION_ID = "01a27925-0900-7000-8000-00000000000a";
const RECORD_ID = "01a27925-0900-7000-8000-000000000001";
const MISSING_ID = "01a27925-0900-7000-8000-00000000dead";
const ANNA_ID = "01a27925-0900-7000-8000-0000000000a1";

const anna: OrgContext = {
  userId: ANNA_ID,
  organizationId: ORGANIZATION_ID,
  orgRole: "owner",
  memberRole: "owner",
  userRole: "user",
  serviceMode: false,
  impersonatedBy: null,
  timezone: "Europe/Warsaw",
};

type Row = Record<string, unknown>;

const table = {
  row: {} as Row,
  calls: [] as string[],
  history: [] as unknown[],
  changedByOthers: {} as Row,
};

function matches(where: Row): boolean {
  return Object.entries(where).every(
    ([field, value]) => table.row[field] === value,
  );
}

function selected(select: Row | undefined): Row {
  if (select === undefined) {
    return { ...table.row };
  }
  return Object.fromEntries(
    Object.keys(select).map((field) => {
      if (!(field in table.row)) {
        throw new Error(`the model has no field ${field}`);
      }
      return [field, table.row[field]];
    }),
  );
}

const lock = recordingLock(() => table.calls.push("lock"));

// WHY: like Prisma, updateMany sets the @updatedAt field, and like Postgres it waits for a
// transaction that changed the row, so it sees the changes of other people.
const transaction = {
  $executeRaw: lock.$executeRaw,
  invitation: {
    findFirst: async ({ where, select }: { where: Row; select?: Row }) => {
      table.calls.push("read");
      return matches(where) ? selected(select) : null;
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      table.calls.push("update");
      Object.assign(table.row, table.changedByOthers);
      if (!matches(where)) {
        return { count: 0 };
      }
      Object.assign(table.row, data);
      if ("updatedAt" in table.row) {
        table.row.updatedAt = new Date("2027-03-01T12:00:00.000Z");
      }
      return { count: 1 };
    },
  },
  statusChange: {
    create: async ({ data }: { data: Row }) => {
      table.history.push(data);
      return {
        id: "01a27925-0900-7000-8000-0000000000c1",
        actorUserId: data.actorUserId,
      };
    },
  },
} as unknown as WorkflowTransaction;

const refuse = vi.fn<(record: object) => string | null>(() => null);

const workflow = defineWorkflow({
  key: "requests.dated",
  model: "Invitation",
  field: "status",
  initial: "submitted",
  statuses: {
    submitted: { labelKey: "status-submitted", badge: "info" },
    approved: { labelKey: "status-approved", badge: "success" },
  },
  transitions: {
    approve: {
      from: ["submitted"],
      to: "approved",
      permission: null,
      labelKey: "transition-approve",
      refuse,
    },
    accept: {
      from: ["submitted"],
      to: "approved",
      permission: null,
      labelKey: "transition-accept",
    },
  },
});

function apply(transition: "approve" | "accept", recordId = RECORD_ID) {
  return applyTransition(transaction, workflow, anna, {
    recordId,
    transition,
    from: "submitted",
  });
}

beforeEach(() => {
  table.row = {
    id: RECORD_ID,
    organizationId: ORGANIZATION_ID,
    status: "submitted",
    email: "before@example.com",
    updatedAt: new Date("2027-01-05T10:00:00.000Z"),
  };
  table.calls = [];
  table.history = [];
  table.changedByOthers = {};
  lock.taken.length = 0;
  refuse.mockReset();
  refuse.mockReturnValue(null);
});

describe("the record that refuse gets", () => {
  it("has the date of the last change before this transition", async () => {
    await apply("approve");

    expect(refuse.mock.calls).toStrictEqual([
      [
        {
          id: "01a27925-0900-7000-8000-000000000001",
          organizationId: "01a27925-0900-7000-8000-00000000000a",
          status: "submitted",
          email: "before@example.com",
          updatedAt: new Date("2027-01-05T10:00:00.000Z"),
        },
        { userId: "01a27925-0900-7000-8000-0000000000a1" },
      ],
    ]);
    expect(table.row).toMatchObject({
      status: "approved",
      updatedAt: new Date("2027-03-01T12:00:00.000Z"),
    });
  });

  it("has the other fields as they are once the row is locked", async () => {
    table.changedByOthers = { email: "after@example.com" };

    await apply("approve");

    expect(refuse).toHaveBeenCalledTimes(1);
    expect(refuse.mock.calls[0]?.[0]).toStrictEqual({
      id: "01a27925-0900-7000-8000-000000000001",
      organizationId: "01a27925-0900-7000-8000-00000000000a",
      status: "submitted",
      email: "after@example.com",
      updatedAt: new Date("2027-01-05T10:00:00.000Z"),
    });
  });

  it("gets no updatedAt when the model has none", async () => {
    delete table.row.updatedAt;

    await apply("approve");

    expect(refuse).toHaveBeenCalledTimes(1);
    expect(refuse.mock.calls[0]?.[0]).toStrictEqual({
      id: "01a27925-0900-7000-8000-000000000001",
      organizationId: "01a27925-0900-7000-8000-00000000000a",
      status: "submitted",
      email: "before@example.com",
    });
  });

  it("can refuse a record that nobody touched for a month", async () => {
    refuse.mockImplementation((record) =>
      "updatedAt" in record &&
      record.updatedAt instanceof Date &&
      record.updatedAt < new Date("2027-02-01T00:00:00.000Z")
        ? "requests.too-old"
        : null,
    );

    await expect(apply("approve")).rejects.toMatchObject({
      name: "DomainError",
      code: "requests.too-old",
    });
    expect(table.history).toEqual([]);
  });
});

describe("the reads of the record", () => {
  it("are one before and one after the update when the transition has refuse", async () => {
    await apply("approve");

    expect(table.calls).toEqual(["lock", "read", "update", "read"]);
  });

  it("do not start before the update without refuse", async () => {
    await apply("accept");

    expect(table.calls).toEqual(["lock", "update", "read"]);
    expect(table.row.status).toBe("approved");
    expect(table.history).toHaveLength(1);
  });
});

describe("a record that cannot be changed", () => {
  it.each(["approve", "accept"] as const)(
    "is not found by %s when it does not exist",
    async (transition) => {
      await expect(apply(transition, MISSING_ID)).rejects.toMatchObject({
        name: "DomainError",
        code: "workflows.record-not-found",
      });
      expect(lock.taken).toEqual([
        {
          sql: RECORD_LOCK_SQL,
          values: [
            "workflow:requests.dated:01a27925-0900-7000-8000-00000000dead",
            "01a27925-0900-7000-8000-00000000000a",
          ],
        },
      ]);
      expect(refuse).not.toHaveBeenCalled();
      expect(table.history).toEqual([]);
    },
  );

  it.each(["approve", "accept"] as const)(
    "is refused by %s when its status changed before or during the call",
    async (transition) => {
      table.changedByOthers = { status: "approved" };
      await expect(apply(transition)).rejects.toMatchObject({
        name: "DomainError",
        code: "workflows.status-changed",
      });

      await expect(apply(transition)).rejects.toMatchObject({
        name: "DomainError",
        code: "workflows.status-changed",
      });
      expect(refuse).not.toHaveBeenCalled();
      expect(table.history).toEqual([]);
    },
  );
});
