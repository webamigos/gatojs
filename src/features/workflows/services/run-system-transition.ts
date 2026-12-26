import type { OrganizationJobContext } from "@/shared/lib/jobs";
import type { OperationResult } from "@/shared/types/common";
import type {
  StatusTransition,
  TransitionInput,
} from "../contracts/transition.schemas";
import type { Workflow } from "../define-workflow";
import { commitTransition, type AnnounceTransition } from "./commit-transition";

export async function runSystemTransition(
  workflow: Workflow,
  ctx: OrganizationJobContext,
  input: TransitionInput,
  announce: AnnounceTransition,
): Promise<OperationResult<StatusTransition>> {
  const { organizationId, actorUserId, serviceMode } = ctx;
  return commitTransition(
    workflow,
    ctx,
    { organizationId, actorUserId, serviceMode, channel: "SYSTEM" },
    input,
    announce,
  );
}
