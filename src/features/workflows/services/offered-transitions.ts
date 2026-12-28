import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { Workflow, WorkflowTransition } from "../define-workflow";
import { approvalBy, approvalRefusal } from "./approval-places";
import type { GivenApprovals, RecordApprovals } from "./load-approvals";
import type { WorkflowRecord } from "./status-model";
import { actorRefusal, recordRefusal, startsFrom } from "./transition-rules";

export interface OfferedTransition {
  name: string;
  transition: WorkflowTransition;
  approval: GivenApprovals | null;
}

function isAvailable(
  transition: WorkflowTransition,
  status: unknown,
  context: OrgContext,
  record: WorkflowRecord,
): boolean {
  return (
    startsFrom(transition, status) &&
    actorRefusal(transition, context) === null &&
    recordRefusal(transition, record, context) === null
  );
}

function canApprove(
  context: OrgContext,
  { needs, given }: GivenApprovals,
): boolean {
  return approvalRefusal(needs, given, approvalBy(context, needs)) === null;
}

export function offeredTransitions(
  { field, transitions }: Workflow,
  context: OrgContext,
  record: WorkflowRecord,
  approvals: RecordApprovals,
): OfferedTransition[] {
  return Object.entries(transitions)
    .filter(([, transition]) =>
      isAvailable(transition, record[field], context, record),
    )
    .flatMap(([name, transition]): OfferedTransition[] => {
      if (transition.approvals === undefined) {
        return [{ name, transition, approval: null }];
      }
      const approval = approvals.get(name);
      return approval && canApprove(context, approval)
        ? [{ name, transition, approval }]
        : [];
    });
}
