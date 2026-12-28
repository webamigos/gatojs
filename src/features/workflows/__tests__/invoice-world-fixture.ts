import type { Prisma } from "@/generated/prisma/client";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { runTransition } from "../api";
import type {
  StatusTransition,
  TransitionInput,
} from "../contracts/transition.schemas";
import type { Workflow } from "../define-workflow";
import { approvalRound } from "../services/approval-round";
import { invoiceWorkflow } from "./invoice-workflow-fixture";
import {
  contextOf,
  inRequestOf,
  type RequestRow,
} from "./transition-world-fixture";

export const SUBMITTED_AT = new Date("2027-03-01T10:00:00.000Z");

export interface InvoiceWorld {
  orgA: string;
  orgB: string;
  anna: OrgContext;
  head: OrgContext;
  head2: OrgContext;
  fin: OrgContext;
  ola: OrgContext;
  neighbour: OrgContext;
  support: string;
}

async function memberWithRole(
  organizationId: string,
  name: string,
  role: string,
): Promise<OrgContext> {
  const { id: userId } = await createUser({ email: `${name}@example.com` });
  await prisma.member.create({ data: { organizationId, userId, role } });
  const orgRole = role === "owner" ? "owner" : "member";
  return contextOf(userId, organizationId, { orgRole, memberRole: role });
}

export async function createInvoiceWorld(): Promise<InvoiceWorld> {
  await resetDatabase();
  const { id: orgA } = await createOrganization({
    name: "Acme",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [],
  });
  const { id: orgB } = await createOrganization({
    name: "Beta",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [],
  });
  const { id: support } = await createUser({
    email: "support@example.com",
    role: "superadmin",
  });
  return {
    orgA,
    orgB,
    support,
    anna: await memberWithRole(orgA, "anna", "member"),
    head: await memberWithRole(orgA, "head", "head"),
    head2: await memberWithRole(orgA, "head2", "head"),
    fin: await memberWithRole(orgA, "fin", "finance"),
    ola: await memberWithRole(orgA, "ola", "owner"),
    neighbour: await memberWithRole(orgB, "neighbour", "owner"),
  };
}

export async function createInvoice(
  author: OrgContext,
  amount: string,
  status = "submitted",
): Promise<RequestRow> {
  return prisma.invitation.create({
    data: {
      organizationId: author.organizationId,
      inviterId: author.userId,
      status,
      role: amount,
      email: "supplier@example.com",
      createdAt: SUBMITTED_AT,
    },
    select: { id: true, organizationId: true },
  });
}

export async function changeInvoice(
  { id, organizationId }: RequestRow,
  data: Prisma.InvitationUncheckedUpdateManyInput,
): Promise<void> {
  await prisma.invitation.updateMany({ where: { id, organizationId }, data });
}

export async function roundOf(
  { id, organizationId }: RequestRow,
  workflow: Workflow = invoiceWorkflow,
): Promise<string> {
  const record = await prisma.invitation.findFirstOrThrow({
    where: { id, organizationId },
  });
  return approvalRound(workflow, "approve", record).round;
}

export async function approvalOf(
  invoice: RequestRow,
  workflow: Workflow = invoiceWorkflow,
): Promise<TransitionInput> {
  return {
    recordId: invoice.id,
    transition: "approve",
    from: "submitted",
    round: await roundOf(invoice, workflow),
  };
}

export function rejectionOf({ id }: RequestRow): TransitionInput {
  return {
    recordId: id,
    transition: "reject",
    from: "submitted",
    reason: "Wrong supplier",
  };
}

export const announced: StatusTransition[] = [];

export async function resultOf(
  actor: OrgContext,
  input: TransitionInput,
  workflow: Workflow = invoiceWorkflow,
): Promise<StatusTransition | undefined> {
  const { data } = await inRequestOf(actor, () =>
    runTransition(workflow, actor, input, async (_tx, change) => {
      announced.push(change);
    }),
  );
  return data;
}

export async function outcomeOf(
  actor: OrgContext,
  input: TransitionInput,
  workflow: Workflow = invoiceWorkflow,
): Promise<string> {
  try {
    const change = await resultOf(actor, input, workflow);
    return `${change?.from} -> ${change?.to}`;
  } catch (error) {
    return (error as { code?: string }).code ?? String(error);
  }
}

export async function approve(
  actor: OrgContext,
  invoice: RequestRow,
  workflow: Workflow = invoiceWorkflow,
): Promise<string> {
  return outcomeOf(actor, await approvalOf(invoice, workflow), workflow);
}

export function rowsOf({ id, organizationId }: RequestRow) {
  return prisma.statusChange.findMany({
    where: { organizationId, recordId: id },
    select: {
      transition: true,
      fromStatus: true,
      toStatus: true,
      actorUserId: true,
      approvalFor: true,
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
}
