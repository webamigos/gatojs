import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: {} }));

import type { OrgContext } from "@/shared/lib/auth/org-context";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import {
  RECORD_LOCK_SQL,
  recordingLock,
} from "../../__tests__/record-lock-fixture";
import { setupWorkflow } from "../../__tests__/setup-workflow-fixture";
import { applyTransition, restartWaiting } from "../../api";
import {
  defineWorkflow,
  type Workflow,
  type WorkflowTransaction,
} from "../../define-workflow";

const RECORD_ID = "01a27925-0900-7000-8000-000000000001";

const anna: OrgContext = {
  userId: "01a27925-0900-7000-8000-0000000000a1",
  organizationId: "01a27925-0900-7000-8000-00000000000a",
  orgRole: "owner",
  memberRole: "owner",
  userRole: "user",
  serviceMode: false,
  impersonatedBy: null,
  timezone: "Europe/Warsaw",
};

const written: unknown[] = [];

const updated = { count: 1 };

function modelWith(record: object) {
  return {
    findFirst: async () => record,
    updateMany: async (args: unknown) => {
      written.push(args);
      return { count: updated.count };
    },
  };
}

const history = { count: 0 };

const lock = recordingLock();

const transaction = {
  $executeRaw: lock.$executeRaw,
  invitation: modelWith({ id: RECORD_ID, status: "draft" }),
  organizationModuleSetup: modelWith({
    id: RECORD_ID,
    moduleVersion: "draft",
    finishedAt: new Date("2027-01-05T08:00:00.000Z"),
  }),
  statusChange: {
    create: async () => {
      history.count += 1;
      return { id: "change-1", actorUserId: anna.userId };
    },
  },
} as unknown as WorkflowTransaction;

const closedDatabase = new Proxy(
  {},
  {
    get() {
      throw new Error("the database was reached");
    },
  },
) as WorkflowTransaction;

beforeEach(() => {
  written.length = 0;
  updated.count = 1;
  history.count = 0;
  lock.taken.length = 0;
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2027-03-01T10:00:00.000Z"),
  });
});

afterEach(() => {
  vi.useRealTimers();
});

function submit(workflow: Workflow) {
  return applyTransition(transaction, workflow, anna, {
    recordId: RECORD_ID,
    transition: "submit",
    from: "draft",
  });
}

describe("the update of the status", () => {
  it("writes only the status when the workflow has no since", async () => {
    await submit(requestWorkflow);

    expect(lock.taken).toEqual([
      {
        sql: RECORD_LOCK_SQL,
        values: [
          "workflow:requests.sample:01a27925-0900-7000-8000-000000000001",
          "01a27925-0900-7000-8000-00000000000a",
        ],
      },
    ]);
    expect(written).toStrictEqual([
      {
        where: {
          id: "01a27925-0900-7000-8000-000000000001",
          organizationId: "01a27925-0900-7000-8000-00000000000a",
          status: "draft",
        },
        data: { status: "submitted" },
      },
    ]);
  });

  it("requires the date that was read and writes the new one in one update when the workflow has since", async () => {
    await submit(setupWorkflow);

    expect(written).toStrictEqual([
      {
        where: {
          id: "01a27925-0900-7000-8000-000000000001",
          organizationId: "01a27925-0900-7000-8000-00000000000a",
          moduleVersion: "draft",
          finishedAt: {
            gte: new Date("2027-01-05T08:00:00.000Z"),
            lt: new Date("2027-01-05T08:00:00.001Z"),
          },
        },
        data: {
          moduleVersion: "submitted",
          finishedAt: new Date("2027-03-01T10:00:00.000Z"),
        },
      },
    ]);
  });
});

describe("a transition whose update matches no record", () => {
  it("is refused as changed when the record is still in the old status", async () => {
    updated.count = 0;

    await expect(submit(setupWorkflow)).rejects.toMatchObject({
      name: "DomainError",
      code: "workflows.status-changed",
    });
    expect(written).toHaveLength(1);
    expect(history.count).toBe(0);
  });
});

describe("the dates that refuse gets", () => {
  const row = {
    id: RECORD_ID,
    organizationId: "01a27925-0900-7000-8000-00000000000a",
    moduleKey: "before",
    moduleVersion: "submitted",
    finishedAt: new Date("2027-01-05T08:00:00.000Z"),
    updatedAt: new Date("2027-01-06T08:00:00.000Z"),
  };

  function tableOf(stored: Record<string, unknown>): WorkflowTransaction {
    return {
      ...transaction,
      organizationModuleSetup: {
        findFirst: async () => ({ ...stored }),
        updateMany: async ({ data }: { data: object }) => {
          Object.assign(stored, data, {
            moduleKey: "after",
            updatedAt: new Date(),
          });
          return { count: 1 };
        },
      },
    } as unknown as WorkflowTransaction;
  }

  it("are from before the change, and the rest is the locked record", async () => {
    const stored = { ...row };
    const seen: unknown[] = [];
    const workflow = defineWorkflow({
      key: "requests.checked-setup",
      model: "OrganizationModuleSetup",
      field: "moduleVersion",
      since: "finishedAt",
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
          refuse: (record) => {
            seen.push(record);
            return null;
          },
        },
      },
    });

    await applyTransition(tableOf(stored), workflow, anna, {
      recordId: RECORD_ID,
      transition: "approve",
      from: "submitted",
    });

    expect(seen).toStrictEqual([
      {
        id: "01a27925-0900-7000-8000-000000000001",
        organizationId: "01a27925-0900-7000-8000-00000000000a",
        moduleKey: "after",
        moduleVersion: "submitted",
        finishedAt: new Date("2027-01-05T08:00:00.000Z"),
        updatedAt: new Date("2027-01-06T08:00:00.000Z"),
      },
    ]);
    expect(stored).toMatchObject({
      moduleVersion: "approved",
      finishedAt: new Date("2027-03-01T10:00:00.000Z"),
    });
  });
});

describe("the update of restartWaiting", () => {
  it("writes only the date and requires the status, also for a member, because the command checks the permission", async () => {
    const basia: OrgContext = {
      ...anna,
      orgRole: "member",
      memberRole: "member",
    };

    await restartWaiting(transaction, setupWorkflow, basia, {
      recordId: RECORD_ID,
      from: "draft",
    });

    expect(written).toStrictEqual([
      {
        where: {
          id: "01a27925-0900-7000-8000-000000000001",
          organizationId: "01a27925-0900-7000-8000-00000000000a",
          moduleVersion: "draft",
        },
        data: { finishedAt: new Date("2027-03-01T10:00:00.000Z") },
      },
    ]);
  });
});

describe("restartWaiting that updates no record", () => {
  const gone = {
    ...transaction,
    organizationModuleSetup: {
      ...modelWith({}),
      findFirst: async () => null,
    },
  } as unknown as WorkflowTransaction;

  it.each([
    ["the record is there", transaction, "workflows.status-changed"],
    ["the record is not there", gone, "workflows.record-not-found"],
  ])("is refused when %s", async (_what, tx, code) => {
    updated.count = 0;

    await expect(
      restartWaiting(tx, setupWorkflow, anna, {
        recordId: RECORD_ID,
        from: "draft",
      }),
    ).rejects.toMatchObject({ name: "DomainError", code });
  });
});

describe("restartWaiting before any query", () => {
  it.each([
    ["missing", undefined as unknown as string],
    ["empty", ""],
    ["not a UUID", "42"],
  ])("refuses a record id that is %s", async (_problem, recordId) => {
    await expect(
      (async () =>
        restartWaiting(closedDatabase, setupWorkflow, anna, {
          recordId,
          from: "draft",
        }))(),
    ).rejects.toMatchObject({
      name: "DomainError",
      code: "workflows.record-not-found",
    });
  });

  it.each([
    ["a good record id", RECORD_ID],
    ["a bad record id", "42"],
  ])("throws for a workflow without since and %s", async (_id, recordId) => {
    await expect(
      (async () =>
        restartWaiting(closedDatabase, requestWorkflow, anna, {
          recordId,
          from: "draft",
        }))(),
    ).rejects.toThrow("workflow requests.sample: restartWaiting needs since");
  });
});
