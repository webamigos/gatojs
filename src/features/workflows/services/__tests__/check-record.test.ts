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
  steps: [] as string[],
  changedByOthers: {} as Row,
};

function matches(where: Row): boolean {
  return Object.entries(where).every(
    ([field, value]) => table.row[field] === value,
  );
}

const lock = recordingLock(() => table.steps.push("lock"));

// WHY: like Prisma, updateMany sets the @updatedAt field, and like Postgres it waits for a
// transaction that changed the row. No core model has a status and @updatedAt.
const transaction = {
  $executeRaw: lock.$executeRaw,
  invitation: {
    findFirst: async ({ where }: { where: Row }) => {
      table.steps.push("read");
      return matches(where) ? { ...table.row } : null;
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      table.steps.push("update");
      Object.assign(table.row, table.changedByOthers);
      if (!matches(where)) {
        return { count: 0 };
      }
      Object.assign(table.row, data, {
        updatedAt: new Date("2027-03-01T12:00:00.000Z"),
      });
      return { count: 1 };
    },
  },
  statusChange: {
    create: async ({ data }: { data: Row }) => {
      table.steps.push("history");
      return {
        id: "01a27925-0900-7000-8000-0000000000c1",
        actorUserId: data.actorUserId,
      };
    },
  },
} as unknown as WorkflowTransaction;

const refuse = vi.fn((): string | null => null);
const check = vi.fn(
  async (_tx: unknown, _given: unknown): Promise<string | null> => null,
);
const onTransition = vi.fn(async (): Promise<void> => undefined);

const transition = {
  from: ["submitted"],
  to: "approved",
  permission: null,
  labelKey: "transition-approve",
} as const;

const workflow = defineWorkflow({
  key: "requests.checked",
  model: "Invitation",
  field: "status",
  initial: "submitted",
  statuses: {
    submitted: { labelKey: "status-submitted", badge: "info" },
    approved: { labelKey: "status-approved", badge: "success" },
  },
  transitions: {
    approve: { ...transition, refuse, check, onTransition },
    accept: { ...transition, check },
  },
});

function apply(name: "approve" | "accept") {
  return applyTransition(transaction, workflow, anna, {
    recordId: RECORD_ID,
    transition: name,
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
  table.steps = [];
  table.changedByOthers = {};
  lock.taken.length = 0;
  refuse.mockReset();
  refuse.mockImplementation(() => {
    table.steps.push("refuse");
    return null;
  });
  check.mockReset();
  check.mockImplementation(async () => {
    table.steps.push("check starts");
    await Promise.resolve();
    table.steps.push("check ends");
    return null;
  });
  onTransition.mockReset();
  onTransition.mockImplementation(async () => {
    table.steps.push("onTransition");
  });
});

describe("the place of check in a transition", () => {
  it("is after refuse and before the history row, and it is awaited", async () => {
    await apply("approve");

    expect(table.steps).toEqual([
      "lock",
      "read",
      "update",
      "read",
      "refuse",
      "check starts",
      "check ends",
      "history",
      "onTransition",
    ]);
    expect(lock.taken).toEqual([
      {
        sql: RECORD_LOCK_SQL,
        values: [
          "workflow:requests.checked:01a27925-0900-7000-8000-000000000001",
          "01a27925-0900-7000-8000-00000000000a",
        ],
      },
    ]);
  });
});

describe("the record that check gets", () => {
  it.each(["approve", "accept"] as const)(
    "is the one from before the change for %s, with and without refuse",
    async (name) => {
      await apply(name);

      expect(check).toHaveBeenCalledTimes(1);
      expect(check.mock.calls[0]?.[0]).toBe(transaction);
      expect(check.mock.calls[0]?.[1]).toStrictEqual({
        record: {
          id: "01a27925-0900-7000-8000-000000000001",
          organizationId: "01a27925-0900-7000-8000-00000000000a",
          status: "submitted",
          email: "before@example.com",
          updatedAt: new Date("2027-01-05T10:00:00.000Z"),
        },
        input: undefined,
        organizationId: "01a27925-0900-7000-8000-00000000000a",
        userId: "01a27925-0900-7000-8000-0000000000a1",
      });
      expect(table.row).toMatchObject({
        status: "approved",
        updatedAt: new Date("2027-03-01T12:00:00.000Z"),
      });
    },
  );

  it("has the other fields as they are once the row is locked", async () => {
    table.changedByOthers = { email: "after@example.com" };

    await apply("accept");

    expect(check).toHaveBeenCalledTimes(1);
    expect(check.mock.calls[0]?.[1]).toMatchObject({
      record: {
        status: "submitted",
        email: "after@example.com",
        updatedAt: new Date("2027-01-05T10:00:00.000Z"),
      },
    });
  });

  it("does not exist when somebody was first", async () => {
    table.changedByOthers = { status: "approved" };

    await expect(apply("accept")).rejects.toMatchObject({
      code: "workflows.status-changed",
    });
    expect(check).not.toHaveBeenCalled();
  });
});

describe("the answer of check", () => {
  it("stops the change with its code", async () => {
    check.mockResolvedValue("requests.over-budget");

    await expect(apply("approve")).rejects.toMatchObject({
      name: "DomainError",
      message: "requests.over-budget",
      code: "requests.over-budget",
    });
    expect(table.steps).toEqual(["lock", "read", "update", "read", "refuse"]);
  });

  it.each([
    [undefined],
    [true],
    [false],
    [""],
    [0],
    [7],
    [{}],
    [["requests.over-budget"]],
    ["Credit note for J. Smith is open"],
    ["over-budget"],
    ["requests."],
    ["requests.Over budget"],
  ])("is a mistake of the project when it is %j", async (answer) => {
    check.mockResolvedValue(answer as never);

    await expect(apply("approve")).rejects.toMatchObject({
      name: "Error",
      message:
        "workflow requests.checked: check of approve must return an error code or null",
    });
    expect(table.steps).toEqual(["lock", "read", "update", "read", "refuse"]);
  });
});
