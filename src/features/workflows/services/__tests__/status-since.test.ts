import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: {} }));

import type { OrgContext } from "@/shared/lib/auth/org-context";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import { setupWorkflow } from "../../__tests__/setup-workflow-fixture";
import { applyTransition, restartWaiting } from "../../api";
import type { Workflow, WorkflowTransaction } from "../../define-workflow";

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

const model = {
  findFirst: async () => ({ id: RECORD_ID }),
  updateMany: async (args: unknown) => {
    written.push(args);
    return { count: 1 };
  },
};

const transaction = {
  invitation: model,
  organizationModuleSetup: model,
  statusChange: {
    create: async () => ({ id: "change-1", actorUserId: anna.userId }),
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

  it("writes the status and its date in one update when the workflow has since", async () => {
    await submit(setupWorkflow);

    expect(written).toStrictEqual([
      {
        where: {
          id: "01a27925-0900-7000-8000-000000000001",
          organizationId: "01a27925-0900-7000-8000-00000000000a",
          moduleVersion: "draft",
        },
        data: {
          moduleVersion: "submitted",
          finishedAt: new Date("2027-03-01T10:00:00.000Z"),
        },
      },
    ]);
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
        restartWaiting(closedDatabase, setupWorkflow, anna, recordId))(),
    ).rejects.toMatchObject({
      name: "DomainError",
      code: "workflows.record-not-found",
    });
  });

  it("throws for a workflow without since", async () => {
    await expect(
      (async () =>
        restartWaiting(closedDatabase, requestWorkflow, anna, RECORD_ID))(),
    ).rejects.toThrow("workflow requests.sample: restartWaiting needs since");
  });
});
