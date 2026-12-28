import { vi } from "vitest";
import { createTestJobContext } from "@/shared/lib/jobs/testing";
import { prisma } from "@/shared/lib/prisma";
import type { Workflow } from "../define-workflow";
import type { RegisteredWorkflow } from "../register";
import { withExpiry } from "./expiring-workflow-fixture";
import { inJobOf } from "./transition-world-fixture";
import { invoices } from "./waiting-registry-fixture";

interface ExpiryRun {
  organizationId: string;
  at: string;
  timezone?: string;
  enqueuedAt?: string;
  signal?: AbortSignal;
  actorUserId?: string | null;
}

export async function runExpiry({
  organizationId,
  at,
  timezone = "Europe/Warsaw",
  enqueuedAt = at,
  signal = new AbortController().signal,
  actorUserId = null,
}: ExpiryRun): Promise<{ expired: number; refused: number }> {
  const { expireOverdue } = await import("../services/jobs/expire-overdue");
  vi.setSystemTime(new Date(at));
  const context = {
    ...createTestJobContext({
      organizationId,
      actorUserId,
      timezone,
      enqueuedAt: new Date(enqueuedAt),
    }),
    organizationId,
    signal,
  };
  return inJobOf({ organizationId }, () => expireOverdue({}, context));
}

export function expiringInvoices(
  workflow: Workflow<"Invitation"> = withExpiry(),
  overrides: Parameters<typeof invoices>[0] = {},
): RegisteredWorkflow {
  return invoices({
    workflow,
    event: "invoices.invoice-transitioned" as never,
    ...overrides,
  });
}

export async function statusesIn(
  organizationId: string,
): Promise<Record<string, string>> {
  const records = await prisma.invitation.findMany({
    where: { organizationId },
    select: { role: true, status: true },
    orderBy: { role: "asc" },
  });
  return Object.fromEntries(records.map(({ role, status }) => [role, status]));
}

export function countIn(
  organizationId: string,
  status: string,
): Promise<number> {
  return prisma.invitation.count({ where: { organizationId, status } });
}

export function orderedId(index: number): string {
  return `01a27925-0900-7000-8000-${String(index).padStart(12, "0")}`;
}
