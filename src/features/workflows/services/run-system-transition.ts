import type { EmitResult } from "@/shared/lib/events/event-bus";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import { isInJobScope } from "@/shared/lib/jobs/job-scope";
import type {
  StatusTransition,
  TransitionInput,
} from "../contracts/transition.schemas";
import type { Workflow } from "../define-workflow";
import { commitTransition, type Announce } from "./commit-transition";

export async function runSystemTransition(
  workflow: Workflow,
  ctx: OrganizationJobContext,
  input: TransitionInput,
  announce: Announce<EmitResult>,
): Promise<StatusTransition> {
  // WHY: no permission is checked here, so a request must not get in with a made-up context.
  if (!isInJobScope()) {
    throw new Error("runSystemTransition works only inside a job");
  }
  return commitTransition(workflow, ctx, input, announce);
}
