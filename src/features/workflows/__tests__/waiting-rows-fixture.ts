import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import type { RequestRow } from "./transition-world-fixture";

export interface SeededRecord {
  id?: string;
  amount: string;
  since: string;
  status?: string;
  email?: string;
}

function rowOf(
  { userId, organizationId }: OrgContext,
  {
    id,
    amount,
    since,
    status = "submitted",
    email = "supplier@example.com",
  }: SeededRecord,
) {
  return {
    id,
    organizationId,
    inviterId: userId,
    role: amount,
    createdAt: new Date(since),
    status,
    email,
  };
}

export function seedRecord(
  author: OrgContext,
  record: SeededRecord,
): Promise<RequestRow> {
  return prisma.invitation.create({
    data: rowOf(author, record),
    select: { id: true, organizationId: true },
  });
}

export async function seedMany(
  author: OrgContext,
  count: number,
  record: (index: number) => SeededRecord,
): Promise<void> {
  await prisma.invitation.createMany({
    data: Array.from({ length: count }, (_, index) =>
      rowOf(author, record(index)),
    ),
  });
}

export function minuteOf(day: string, minute: number): string {
  return new Date(
    Date.parse(`${day}T00:00:00.000Z`) + minute * 60_000,
  ).toISOString();
}
