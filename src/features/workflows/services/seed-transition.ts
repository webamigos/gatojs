import { resolveTargetEnv } from "@gatojs/env";
import gatoConfig from "@/gato.config";
import { activeUserWhere } from "@/shared/lib/auth/account-status-where";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { EmitResult } from "@/shared/lib/events/event-bus";
import { isInJobScope } from "@/shared/lib/jobs/job-scope";
import { prisma } from "@/shared/lib/prisma";
import { assertSeedAllowed } from "@/shared/lib/seed/assert-seed-allowed";
import {
  currentOrganizationScope,
  runInOrganizationScope,
} from "@/shared/lib/tenant-scope";
import { currentRequestOrganization } from "@/shared/lib/tenant-scope/request-organization";
import { resolveTimezone } from "@/shared/lib/timezone";
import type {
  StatusTransition,
  TransitionInput,
} from "../contracts/transition.schemas";
import type { Workflow } from "../define-workflow";
import { approvalRound } from "./approval-round";
import { commitTransition, type Announce } from "./commit-transition";
import { memberContext } from "./member-context";
import { refusal } from "./refusal";
import { readRecord, recordKey } from "./status-model";

export interface SeedMember {
  organizationId: string;
  userId: string;
}

export type SeedTransitionInput = Omit<TransitionInput, "round">;

function assertOutsideRequestsAndJobs(): void {
  if (
    isInJobScope() ||
    currentOrganizationScope() !== undefined ||
    currentRequestOrganization() !== undefined
  ) {
    throw new Error(
      "seedTransition runs only in a script, outside a request, a command and a job",
    );
  }
}

async function seedActor({
  organizationId,
  userId,
}: SeedMember): Promise<OrgContext> {
  const member = await prisma.member.findFirst({
    where: { organizationId, userId, user: activeUserWhere(new Date()) },
    select: { role: true, organization: { select: { timezone: true } } },
  });
  if (member === null) {
    throw refusal("core.denied");
  }
  const timezone = resolveTimezone(
    member.organization.timezone,
    gatoConfig.timezone,
  );
  return memberContext(
    { organizationId, timezone },
    { userId, role: member.role },
  );
}

async function roundOf(
  workflow: Workflow,
  actor: OrgContext,
  { recordId, transition }: SeedTransitionInput,
): Promise<string | undefined> {
  if (workflow.transitions[transition]?.approvals === undefined) {
    return undefined;
  }
  const key = recordKey(actor, recordId);
  const record = await prisma.$transaction((tx) =>
    readRecord(tx, workflow, key),
  );
  return approvalRound(workflow, transition, record).round;
}

export async function seedTransition(
  workflow: Workflow,
  member: SeedMember,
  input: SeedTransitionInput,
  announce: Announce<void> | Announce<EmitResult>,
): Promise<StatusTransition> {
  assertSeedAllowed(resolveTargetEnv(process.env));
  assertOutsideRequestsAndJobs();
  return runInOrganizationScope(member.organizationId, async () => {
    const actor = await seedActor(member);
    const round = await roundOf(workflow, actor, input);
    return commitTransition(
      workflow,
      actor,
      { ...input, round },
      announce,
      {},
      { auditChannel: "SYSTEM" },
    );
  });
}
