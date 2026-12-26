import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { EmitResult } from "@/shared/lib/events/event-bus";
import type { OperationResult } from "@/shared/types/common";
import type {
  StatusTransition,
  TransitionInput,
} from "../contracts/transition.schemas";
import type { Workflow } from "../define-workflow";
import { commitTransition, type Announce } from "./commit-transition";

export async function runTransition(
  workflow: Workflow,
  context: OrgContext,
  input: TransitionInput,
  announce: Announce<void> | Announce<EmitResult>,
): Promise<OperationResult<StatusTransition>> {
  const data = await commitTransition(workflow, context, input, announce);
  return { success: true, data };
}
