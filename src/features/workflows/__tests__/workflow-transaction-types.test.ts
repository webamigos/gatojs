import { describe, expectTypeOf, it } from "vitest";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { prisma } from "@/shared/lib/prisma";
import type * as workflowsApi from "../api";
import type { TransitionInput } from "../contracts/transition.schemas";
import type { Workflow } from "../define-workflow";

type Root = typeof prisma;
type Transaction = Parameters<Parameters<Root["$transaction"]>[0]>[0];
type Api = typeof workflowsApi;

const RECORD_ID = "01a27925-0900-7000-8000-000000000001";

const input: TransitionInput = {
  recordId: RECORD_ID,
  transition: "approve",
  from: "submitted",
};

describe("the client the transition engine accepts at compile time", () => {
  it("is the transaction of prisma.$transaction", () => {
    expectTypeOf(
      (api: Api, tx: Transaction, workflow: Workflow, context: OrgContext) => [
        api.applyTransition(tx, workflow, context, input),
        api.startWorkflow(tx, workflow, context, RECORD_ID),
        api.deleteStatusHistory(tx, workflow, context, RECORD_ID),
      ],
    ).toBeFunction();
    expectTypeOf(
      (api: Api, root: Root, workflow: Workflow, context: OrgContext) =>
        root.$transaction((tx) =>
          api.applyTransition(tx, workflow, context, input),
        ),
    ).toBeFunction();
  });

  it("is not the root client for applyTransition", () => {
    expectTypeOf(
      (api: Api, root: Root, workflow: Workflow, context: OrgContext) =>
        // @ts-expect-error with the root client a refusal would not undo the new status
        api.applyTransition(root, workflow, context, input),
    ).toBeFunction();
  });

  it("is not the root client for startWorkflow", () => {
    expectTypeOf(
      (api: Api, root: Root, workflow: Workflow, context: OrgContext) =>
        // @ts-expect-error with the root client the first row would outlive a failed create
        api.startWorkflow(root, workflow, context, RECORD_ID),
    ).toBeFunction();
  });

  it("is not the root client for deleteStatusHistory", () => {
    expectTypeOf(
      (api: Api, root: Root, workflow: Workflow, context: OrgContext) =>
        // @ts-expect-error with the root client the history would be lost when the delete fails
        api.deleteStatusHistory(root, workflow, context, RECORD_ID),
    ).toBeFunction();
  });
});
