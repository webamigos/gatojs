import { describe, expect, it } from "vitest";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import { applyTransition, deleteStatusHistory, startWorkflow } from "../../api";
import type { WorkflowTransaction } from "../../define-workflow";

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

const basia: OrgContext = {
  ...anna,
  orgRole: "member",
  memberRole: "member",
};

const database = new Proxy(
  {},
  {
    get() {
      throw new Error("the database was reached");
    },
  },
) as WorkflowTransaction;

const badIds = [
  ["missing", undefined as unknown as string],
  ["empty", ""],
  ["not a UUID", "42"],
] as const;

const NOT_FOUND = { name: "DomainError", code: "workflows.record-not-found" };

describe.each(badIds)("a record id that is %s", (_problem, recordId) => {
  it("is refused by applyTransition before any query", async () => {
    await expect(
      applyTransition(database, requestWorkflow, anna, {
        recordId,
        transition: "approve",
        from: "submitted",
      }),
    ).rejects.toMatchObject(NOT_FOUND);
  });

  it("is refused by startWorkflow before any query", async () => {
    await expect(
      startWorkflow(database, requestWorkflow, anna, recordId),
    ).rejects.toMatchObject(NOT_FOUND);
  });

  it("is refused by deleteStatusHistory before any query", async () => {
    await expect(
      deleteStatusHistory(database, requestWorkflow, anna, recordId),
    ).rejects.toMatchObject(NOT_FOUND);
  });

  it.each([
    [
      "the permission",
      basia,
      { transition: "approve", from: "submitted" },
      "core.denied",
    ],
    [
      "the reason",
      anna,
      { transition: "cancel", from: "submitted" },
      "workflows.reason-required",
    ],
    [
      "the status",
      anna,
      { transition: "approve", from: "draft" },
      "workflows.transition-not-allowed",
    ],
  ])("is checked after %s", async (_rule, actor, input, code) => {
    await expect(
      applyTransition(database, requestWorkflow, actor, { recordId, ...input }),
    ).rejects.toMatchObject({ name: "DomainError", code });
  });
});
