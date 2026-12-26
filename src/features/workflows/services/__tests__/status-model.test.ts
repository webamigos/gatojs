import { describe, expect, it } from "vitest";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import { startWorkflow } from "../../api";
import type { WorkflowTransaction } from "../../define-workflow";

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

describe("the Prisma delegate of a model", () => {
  it("has the name of the model with a small first letter", async () => {
    const written: unknown[] = [];
    const tx = {
      invitation: { findFirst: async () => ({ status: "draft" }) },
      statusChange: {
        create: async ({ data }: { data: unknown }) => {
          written.push(data);
          return { id: "change-1", actorUserId: anna.userId };
        },
      },
    } as unknown as WorkflowTransaction;

    await startWorkflow(tx, requestWorkflow, anna, RECORD_ID);

    expect(written).toEqual([
      expect.objectContaining({ recordId: RECORD_ID, toStatus: "draft" }),
    ]);
  });
});
