import type { prisma } from "@/shared/lib/prisma";

type TransactionClient = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

// WHY: a new membership takes a key share lock on its user, which only FOR UPDATE blocks.
export async function lockUser(
  tx: TransactionClient,
  userId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
}

export async function lockOrganizationAgainstDelete(
  tx: TransactionClient,
  organizationId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId}::uuid FOR KEY SHARE`;
}

export async function lockOrganizationsOfUserAgainstDelete(
  tx: TransactionClient,
  userId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM organizations WHERE id IN (SELECT organization_id FROM members WHERE user_id = ${userId}::uuid) ORDER BY id FOR KEY SHARE`;
}

export async function lockMembershipsOfUser(
  tx: TransactionClient,
  userId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM members WHERE user_id = ${userId}::uuid ORDER BY id FOR UPDATE`;
}
