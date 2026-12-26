import { auditActor } from "@/shared/lib/audit";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { OperationResult } from "@/shared/types/common";
import type {
  StatusTransition,
  TransitionInput,
} from "../contracts/transition.schemas";
import type { Workflow } from "../define-workflow";
import { commitTransition, type AnnounceTransition } from "./commit-transition";

export async function runTransition(
  workflow: Workflow,
  context: OrgContext,
  input: TransitionInput,
  announce: AnnounceTransition,
): Promise<OperationResult<StatusTransition>> {
  return commitTransition(
    workflow,
    context,
    auditActor(context),
    input,
    announce,
  );
}
