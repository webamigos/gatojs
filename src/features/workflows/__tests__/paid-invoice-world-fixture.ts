import type { OrgContext } from "@/shared/lib/auth/org-context";
import { emitEvent } from "@/shared/lib/events";
import type {
  EventName,
  EventPayload,
  OriginOf,
} from "@/shared/lib/events/define-events";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { createUser } from "@/test/integration/database";
import { runSystemTransition } from "../api";
import type {
  StatusTransition,
  TransitionInput,
} from "../contracts/transition.schemas";
import type { Workflow } from "../define-workflow";
import {
  createInvoice,
  createInvoiceWorld,
  type InvoiceWorld,
} from "./invoice-world-fixture";
import { paidInvoiceWorkflow } from "./paid-invoice-workflow-fixture";
import {
  contextOf,
  inJobOf,
  type RequestRow,
} from "./transition-world-fixture";

export interface PaidInvoiceWorld extends InvoiceWorld {
  pay: OrgContext;
  invoice: RequestRow;
}

export async function createPaidInvoiceWorld(): Promise<PaidInvoiceWorld> {
  const world = await createInvoiceWorld();
  const { id: userId } = await createUser({ email: "pay@example.com" });
  await prisma.member.create({
    data: { organizationId: world.orgA, userId, role: "payer" },
  });
  return {
    ...world,
    pay: contextOf(userId, world.orgA, {
      orgRole: "member",
      memberRole: "payer",
    }),
    invoice: await createInvoice(world.anna, "500", "approved"),
  };
}

export function paymentOf(
  { id }: RequestRow,
  values?: Record<string, unknown>,
): TransitionInput {
  return {
    recordId: id,
    transition: "mark-paid",
    from: "approved",
    ...(values !== undefined && { values }),
  } as TransitionInput;
}

export function storedInvoice({ id, organizationId }: RequestRow) {
  return prisma.invitation.findFirstOrThrow({
    where: { id, organizationId },
    select: { status: true, expiresAt: true },
  });
}

export function keptRowsOf({ id, organizationId }: RequestRow) {
  return prisma.statusChange.findMany({
    where: { organizationId, recordId: id },
    select: {
      transition: true,
      toStatus: true,
      source: true,
      actorUserId: true,
      keptValues: true,
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
}

export async function codeOf(started: Promise<unknown>): Promise<string> {
  try {
    await started;
    return "done";
  } catch (error) {
    return (error as { code?: string }).code ?? String(error);
  }
}

export function payInJob(
  ctx: OrganizationJobContext,
  input: TransitionInput,
  workflow: Workflow = paidInvoiceWorkflow,
): Promise<StatusTransition> {
  const { organizationId, actorUserId, serviceMode } = ctx;
  return inJobOf(ctx, () =>
    runSystemTransition(workflow, ctx, input, (tx, change) =>
      emitEvent(
        { organizationId, actorUserId, serviceMode } as OriginOf<EventName>,
        "requests.request-transitioned" as EventName,
        change as unknown as EventPayload<EventName>,
        { tx },
      ),
    ),
  );
}
